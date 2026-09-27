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
    await fs.mkdir(uploadDir, { recursive: true });
    const updates: { audioUrl?: string; imageUrl?: string } = {};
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
    // Xóa file cũ sau khi đã có file mới (không rác storage local/Cloudinary).
    if (updates.audioUrl && group.audioUrl && group.audioUrl !== updates.audioUrl) {
      await removeOldMediaUrl(group.audioUrl, 'audioUrl');
    }
    if (updates.imageUrl && group.imageUrl && group.imageUrl !== updates.imageUrl) {
      await removeOldMediaUrl(group.imageUrl, 'imageUrl');
    }
    const updatedGroup = await prisma.questionGroup.update({ where: { id: groupId }, data: updates });
    // 200 (cập nhật group đã tồn tại), không phải 201 Created.
    res.status(200).json({ success: true, data: { group: updatedGroup } });
  } catch (e) {
    console.error('[Upload Group Media Error]:', e);
    res.status(500).json({ success: false, message: 'Không thể tải media lúc này.' });
  }
};

export const deleteGroupMedia = async (req: Request, res: Response): Promise<void> => {
  try {
    const groupId = String(req.params.groupId);
    const field: 'audioUrl' | 'imageUrl' = req.body.field;
    if (field !== 'audioUrl' && field !== 'imageUrl') { res.status(400).json({ success: false, message: 'Media field không hợp lệ.' }); return; }
    const group = await prisma.questionGroup.findUnique({ where: { id: groupId }, select: { audioUrl: true, imageUrl: true } });
    if (!group) { res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' }); return; }
    const url = group[field];
    // Chốt DB trước (set null), rồi mới xóa file cũ best-effort: DB lỗi thì file vẫn còn
    // nguyên chứ không rơi vào trạng thái URL trỏ file đã mất.
    const updatedGroup = await prisma.questionGroup.update({ where: { id: groupId }, data: { [field]: null } });
    if (url) await removeOldMediaUrl(url, field);
    res.json({ success: true, data: { group: updatedGroup } });
  } catch (e) {
    console.error('[Delete Group Media Error]:', e);
    res.status(500).json({ success: false, message: 'Không thể xóa media lúc này.' });
  }
};
