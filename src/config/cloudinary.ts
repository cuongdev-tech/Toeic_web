import { v2 as cloudinary } from 'cloudinary';

const hasCredentials = () => Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET,
);

const configure = () => {
  if (!hasCredentials()) return false;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return true;
};

export const isCloudinaryConfigured = () => configure();

export function uploadToCloudinary(buffer: Buffer, options: { folder: string; resourceType: 'image' | 'video' }) {
  return new Promise<{ secure_url: string; public_id: string; resource_type: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: options.folder, resource_type: options.resourceType },
      (error, result) => {
        if (error || !result) reject(error || new Error('Cloudinary upload failed'));
        else resolve({ secure_url: result.secure_url, public_id: result.public_id, resource_type: result.resource_type });
      },
    );
    stream.end(buffer);
  });
}

export function deleteFromCloudinary(publicId: string, resourceType: 'image' | 'video') {
  return cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
}

/**
 * Public-id từ URL Cloudinary để destroy file cũ.
 * URL có thể kèm transformation (VD /upload/w_300/v123/folder/x.jpg):
 * public-id là đoạn SAU /v<digits>/, không phải sau /upload/.
 */
export function cloudinaryPublicIdFromUrl(url: string) {
  const marker = '/upload/';
  const idx = url.indexOf(marker);
  if (idx < 0) return null;
  let rest = url.slice(idx + marker.length);
  const version = rest.match(/v\d+\//);
  if (version?.index !== undefined) {
    rest = rest.slice(version.index + version[0].length);
  } else {
    // Không có version: đoạn đầu có thể là transformation (w_300 / c_fill,w_100) thì bỏ.
    const parts = rest.split('/');
    if (parts.length > 1 && /[,_]/.test(parts[0])) parts.shift();
    rest = parts.join('/');
  }
  const noExt = rest.replace(/\.[^/.]+$/, '');
  return noExt || null;
}
