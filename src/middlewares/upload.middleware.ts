import multer from 'multer';

const allowedMimeTypes = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (allowedMimeTypes.has(file.mimetype)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Định dạng file không hỗ trợ: ${file.mimetype}. Chỉ chấp nhận audio (mp3/wav/ogg) và ảnh (jpeg/png/webp).`));
  },
});

export function questionImportFormat(file: Express.Multer.File): 'csv' | 'xlsx' | null {
  const extension = file.originalname.toLowerCase();
  if (extension.endsWith('.csv') && ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream'].includes(file.mimetype)) {
    return 'csv';
  }
  if (extension.endsWith('.xlsx') && ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'].includes(file.mimetype)) {
    return 'xlsx';
  }
  return null;
}

export const spreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter: (_req, file, callback) => {
    if (questionImportFormat(file)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Định dạng file không hỗ trợ: ${file.mimetype}. Chỉ chấp nhận Excel (.xlsx) hoặc CSV.`));
  },
});
