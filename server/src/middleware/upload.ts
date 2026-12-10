import path from 'path';
import multer from 'multer';
import {
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
} from '../config/env';

const memoryStorage = multer.memoryStorage();

const imageFileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mimeOk = ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase());
  const extOk = ALLOWED_IMAGE_EXTENSIONS.has(ext);

  if (!mimeOk || !extOk) {
    cb(new Error('Invalid image format. Only JPG, JPEG, PNG, and WEBP images are allowed.'));
    return;
  }

  cb(null, true);
};

export const uploadImage = multer({
  storage: memoryStorage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: imageFileFilter,
});

export const uploadChannelMedia = multer({
  storage: memoryStorage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: imageFileFilter,
});
