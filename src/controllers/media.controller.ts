import { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../config/prisma';
import { cloudinaryPublicIdFromUrl, deleteFromCloudinary, isCloudinaryConfigured, uploadToCloudinary } from '../config/cloudinary';
import { validateMediaFile } from '../utils/media-validation';

async function removeOldMediaUrl(url: string | null, field: 'audioUrl' | 'imageUrl'): Promise<void> {
  if (!url) return;
  try {
    const [otherGroup, snapshot, versions, clips] = await Promise.all([
      prisma.questionGroup.findFirst({ where: { OR: [{ audioUrl: url }, { imageUrl: url }] }, select: { id: true } }),
      prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "test_attempts"
        WHERE jsonb_path_exists("examSnapshot",
          '$.questions[*].group ? (@.audioUrl == $url || @.imageUrl == $url)',
          jsonb_build_object('url', ${url}::text))
        LIMIT 1
      `,
      prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "test_versions" WHERE jsonb_path_exists("snapshot",
          '$.questions[*].group ? (@.audioUrl == $url || @.imageUrl == $url)',
          jsonb_build_object('url', ${url}::text)) LIMIT 1
      `,
      prisma.studyRecord.findFirst({ where: { kind: 'LISTENING_CLIP', value: { path: ['audioUrl'], equals: url } }, select: { key: true } }),
    ]);
    if (otherGroup || snapshot.length || versions.length || clips) return;
    if (url.startsWith('/uploads/')) {
      const safeName = path.basename(url.slice('/uploads/'.length).replace(/^\/+/, ''));
      if (safeName) {
        await fs.unlink(path.join(process.cwd(), 'public', 'uploads', safeName)).catch(() => undefined);
      }
    } else if (isCloudinaryConfigured()) {
      const publicId = cloudinaryPublicIdFromUrl(url);
      if (publicId) await deleteFromCloudinary(publicId, field === 'audioUrl' ? 'video' : 'image').catch(() => undefined);
    }
  } catch {
    // Xóa file cũ thất bại không chặn upload mới (tránh 500 vì rác storage).
  }
}

export const uploadGroupMedia = async (req: Request, res: Response): Promise<void> => {
  const updates: { audioUrl?: string; imageUrl?: string } = {};
  try {
    const groupId = String(req.params.groupId);
    const group = await prisma.questionGroup.findUnique({ where: { id: groupId }, select: { id: true, audioUrl: true, imageUrl: true } });
    if (!group) { res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' }); return; }

    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const fileEntries = Object.entries(files || {});
    // Field lạ (video, file, ...) bị từ chối rõ ràng thay vì im lặng bỏ qua gây khó debug.
    const unknownFields = fileEntries.map(([field]) => field).filter((field) => field !== 'audio' && field !== 'image');
    if (unknownFields.length) {
      res.status(400).json({ success: false, message: `Field file không hợp lệ: ${unknownFields.join(', ')}. Chỉ nhận audio hoặc image.` });
      return;
    }
    // Whitelist field: field lạ (video, file, ...) bị từ chối rõ ràng thay vì
    // im lặng bỏ qua (khó debug) hoặc update({}) rỗng gây 500.
    const validEntries = fileEntries.filter(([field, entries]) => (field === 'audio' || field === 'image') && entries?.[0]);
    if (!validEntries.length) { res.status(400).json({ success: false, message: 'Chưa chọn file audio hoặc image hợp lệ.' }); return; }

    // Validate TOÀN BỘ buffer (MIME + magic bytes) trước khi upload dòng nào:
    // file sau fail thì file trước đã lên Cloudinary thành mồ côi.
    const checkedEntries: Array<{ field: string; file: Express.Multer.File; type: { extension: string; kind: 'audio' | 'image' } }> = [];
    for (const [field, entries] of validEntries) {
      const file = entries[0];
      if (!file) continue;
      const checked = validateMediaFile(file);
      if (!checked.ok) {
        res.status(400).json({ success: false, message: checked.message });
        return;
      }
      checkedEntries.push({ field, file, type: checked.type });
    }

    const uploadDir = path.join(process.cwd(), 'public', 'uploads');
    if (!isCloudinaryConfigured()) await fs.mkdir(uploadDir, { recursive: true });
    for (const { field, file, type } of checkedEntries) {
      // Extension suy từ MIME đã validate + magic bytes (không dùng originalname giả được).
      let url: string;
      if (isCloudinaryConfigured()) {
        const uploaded = await uploadToCloudinary(file.buffer, { folder: `toeic/question-groups/${groupId}`, resourceType: type.kind === 'audio' ? 'video' : 'image' });
        url = uploaded.secure_url;
      } else {
        const filename = `${crypto.randomUUID()}${type.extension}`;
        await fs.writeFile(path.join(uploadDir, filename), file.buffer);
        url = `/uploads/${filename}`;
      }
      if (field === 'audio') updates.audioUrl = url;
      if (field === 'image') updates.imageUrl = url;
    }
    const { previous, updatedGroup } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "question_groups" WHERE "id" = ${groupId} FOR UPDATE`;
      const previous = await tx.questionGroup.findUniqueOrThrow({ where: { id: groupId } });
      const updatedGroup = await tx.questionGroup.update({ where: { id: groupId }, data: updates });
      await tx.auditLog.create({
        data: { actorId: req.user!.id, action: 'QUESTION_GROUP_MEDIA_UPLOADED', entity: 'QuestionGroup', entityId: groupId, metadata: { fields: Object.keys(updates) } },
      });
      return { previous, updatedGroup };
    });
    await Promise.all([
      updates.audioUrl === undefined ? undefined : removeOldMediaUrl(previous.audioUrl, 'audioUrl'),
      updates.imageUrl === undefined ? undefined : removeOldMediaUrl(previous.imageUrl, 'imageUrl'),
    ]);
    res.status(200).json({ success: true, data: { group: updatedGroup } });
  } catch (e) {
    await Promise.all([
      removeOldMediaUrl(updates.audioUrl ?? null, 'audioUrl'),
      removeOldMediaUrl(updates.imageUrl ?? null, 'imageUrl'),
    ]);
    console.error('[Upload Group Media Error]:', e);
    res.status(500).json({ success: false, message: 'Không thể tải media lúc này.' });
  }
};

export const deleteGroupMedia = async (req: Request, res: Response): Promise<void> => {
  try {
    const groupId = String(req.params.groupId);
    const field: 'audioUrl' | 'imageUrl' = req.body.field;
    if (field !== 'audioUrl' && field !== 'imageUrl') { res.status(400).json({ success: false, message: 'Media field không hợp lệ.' }); return; }
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "question_groups" WHERE "id" = ${groupId} FOR UPDATE`;
      const group = await tx.questionGroup.findUnique({ where: { id: groupId }, select: { audioUrl: true, imageUrl: true } });
      if (!group) return null;
      const updatedGroup = await tx.questionGroup.update({ where: { id: groupId }, data: { [field]: null } });
      await tx.auditLog.create({
        data: { actorId: req.user!.id, action: 'QUESTION_GROUP_MEDIA_DELETED', entity: 'QuestionGroup', entityId: groupId, metadata: { field } },
      });
      return { url: group[field], updatedGroup };
    });
    if (!result) {
      res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' });
      return;
    }
    await removeOldMediaUrl(result.url, field);
    const { updatedGroup } = result;
    res.json({ success: true, data: { group: updatedGroup } });
  } catch (e) {
    console.error('[Delete Group Media Error]:', e);
    res.status(500).json({ success: false, message: 'Không thể xóa media lúc này.' });
  }
};
