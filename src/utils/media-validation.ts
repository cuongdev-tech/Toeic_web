/**
 * Validate file media upload (audio/ảnh cho nhóm câu hỏi).
 * Vấn đề: multer fileFilter + `file.originalname` đều do client gửi lên nên giả được.
 * Attacker gửi `x.svg` khai `image/png` sẽ qua filter, lưu thành `.svg` rồi
 * express.static serve `image/svg+xml` -> script chạy trong origin app (stored XSS).
 * Chặn 2 lớp: extension suy ra từ MIME trong allowlist (bỏ originalname),
 * rồi đối chiếu magic bytes thực tế của buffer.
 */

export type MediaKind = 'audio' | 'image';

interface MediaType {
  mime: string;
  extension: string;
  kind: MediaKind;
}

const KNOWN_TYPES: MediaType[] = [
  { mime: 'audio/mpeg', extension: '.mp3', kind: 'audio' },
  { mime: 'audio/wav', extension: '.wav', kind: 'audio' },
  { mime: 'audio/ogg', extension: '.ogg', kind: 'audio' },
  { mime: 'image/jpeg', extension: '.jpg', kind: 'image' },
  { mime: 'image/png', extension: '.png', kind: 'image' },
  { mime: 'image/webp', extension: '.webp', kind: 'image' },
];

export function mediaTypeForMime(mime: unknown): MediaType | null {
  if (typeof mime !== 'string') return null;
  return KNOWN_TYPES.find((t) => t.mime === mime.trim().toLowerCase()) ?? null;
}

/** Magic bytes có khớp với MIME đã khai báo không (buffer rỗng coi như sai). */
export function matchesMagicBytes(buffer: Buffer, mime: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  const head = buffer.subarray(0, 12);
  switch (mime) {
    case 'image/png':
      return (
        head.length >= 8 &&
        head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
        head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
      );
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/webp':
      return (
        head.length >= 12 &&
        head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP'
      );
    case 'audio/wav':
      return (
        head.length >= 12 &&
        head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WAVE'
      );
    case 'audio/ogg':
      return head.toString('ascii', 0, 4) === 'OggS';
    case 'audio/mpeg':
      // MP3: header ID3 hoặc frame-sync (11 bit 1: 0xFF + 3 bit cao của byte kế).
      if (head.toString('ascii', 0, 3) === 'ID3') return true;
      return head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
    default:
      return false;
  }
}

export function validateMediaFile(
  file: { mimetype?: unknown; buffer?: Buffer; size?: number } | undefined,
): { ok: true; type: MediaType } | { ok: false; message: string } {
  if (!file?.buffer || !file.buffer.length) {
    return { ok: false, message: 'File trống.' };
  }
  const type = mediaTypeForMime(file.mimetype);
  if (!type) {
    return { ok: false, message: 'Định dạng file không hỗ trợ. Chỉ chấp nhận audio (mp3/wav/ogg) và ảnh (jpeg/png/webp).' };
  }
  if (!matchesMagicBytes(file.buffer, type.mime)) {
    return { ok: false, message: 'Nội dung file không khớp định dạng đã khai báo.' };
  }
  return { ok: true, type };
}
