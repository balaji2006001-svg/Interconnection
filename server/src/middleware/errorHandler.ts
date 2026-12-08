import { Request, Response, NextFunction } from 'express';
import multer from 'multer';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'Image is too large. Maximum allowed size is 5 MB.' });
      return;
    }
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }

  if (err instanceof Error) {
    if (err.message.includes('Invalid image format')) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('Unhandled server error:', err);
  } else {
    console.error('Unknown server error:', err);
  }

  res.status(500).json({ error: 'An unexpected server error occurred.' });
}
