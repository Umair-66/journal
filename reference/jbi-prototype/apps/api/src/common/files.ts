import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { diskStorage } from 'multer';
import { config } from '../config';

const ALLOWED = new Set([
  '.pdf', '.doc', '.docx', '.odt', '.rtf', '.tex', '.txt', '.zip',
  '.xls', '.xlsx', '.csv', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.eps',
]);
const IMAGE_ONLY = new Set(['.png', '.jpg', '.jpeg']);

export function ensureUploadDir() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

export const uploadOptions = (imagesOnly = false) => ({
  storage: diskStorage({
    destination: (_req, _f, cb) => cb(null, config.uploadDir),
    filename: (_req, f, cb) => cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 20 },
  fileFilter: (_req: any, f: Express.Multer.File, cb: (e: Error | null, ok: boolean) => void) => {
    const ext = path.extname(f.originalname).toLowerCase();
    const ok = imagesOnly ? IMAGE_ONLY.has(ext) : ALLOWED.has(ext);
    if (!ok) return cb(new BadRequestException(`File type ${ext || '(none)'} is not accepted`), false);
    cb(null, true);
  },
});

export const filePath = (stored: string) => path.join(config.uploadDir, path.basename(stored));

export const FILE_KINDS = ['manuscript', 'figure', 'table', 'supplementary', 'cover_letter', 'response_to_reviewers', 'revised_tracked', 'revised_clean', 'review_attachment', 'article_pdf', 'board_photo', 'other'] as const;
