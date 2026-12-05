import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = 5 * 1024 * 1024;

export interface UploadStorage {
  saveCover(file: File): Promise<{ filename: string }>;
  readCover(filename: string): Promise<{ buffer: Buffer; contentType: string } | null>;
}

export function createLocalStorage(uploadsDir: string): UploadStorage {
  mkdirSync(uploadsDir, { recursive: true });

  return {
    async saveCover(file: File) {
      const ext = ALLOWED_MIME[file.type];
      if (!ext) {
        throw new Error("Only JPEG, PNG, and WebP images are supported.");
      }
      if (file.size > MAX_BYTES) {
        throw new Error("Image must be 5 MB or smaller.");
      }
      const filename = `${randomUUID()}${ext}`;
      const buffer = Buffer.from(await file.arrayBuffer());
      await writeFile(path.join(uploadsDir, filename), buffer);
      return { filename };
    },

    async readCover(filename: string) {
      const safe = path.basename(filename);
      if (safe !== filename || !/^[a-z0-9-]+\.(jpg|png|webp)$/i.test(safe)) {
        return null;
      }
      try {
        const buffer = await readFile(path.join(uploadsDir, safe));
        const ext = path.extname(safe).toLowerCase();
        const contentType =
          ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
        return { buffer, contentType };
      } catch {
        return null;
      }
    },
  };
}
