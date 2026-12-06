import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/pjpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = 12 * 1024 * 1024;

function sniffExtension(buffer: Buffer, mimeType?: string | null): string | null {
  const normalized = mimeType?.toLowerCase().split(";")[0]?.trim();
  if (normalized && ALLOWED_MIME[normalized]) {
    return ALLOWED_MIME[normalized];
  }
  // JPEG magic: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return ".jpg";
  }
  // PNG magic: 89 50 4E 47
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return ".png";
  }
  // WebP magic: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }
  return null;
}

export interface UploadStorage {
  saveCover(file: File): Promise<{ filename: string }>;
  saveBuffer(buffer: Buffer, mimeType?: string | null): Promise<{ filename: string }>;
  readCover(filename: string): Promise<{ buffer: Buffer; contentType: string } | null>;
}

export function createLocalStorage(uploadsDir: string): UploadStorage {
  mkdirSync(uploadsDir, { recursive: true });

  async function saveBuffer(buffer: Buffer, mimeType?: string | null) {
    if (buffer.length === 0) {
      throw new Error("Image file is empty.");
    }
    if (buffer.length > MAX_BYTES) {
      throw new Error("Image must be 12 MB or smaller.");
    }
    const ext = sniffExtension(buffer, mimeType);
    if (!ext) {
      throw new Error("Only JPEG, PNG, and WebP images are supported.");
    }
    const filename = `${randomUUID()}${ext}`;
    await writeFile(path.join(uploadsDir, filename), buffer);
    return { filename };
  }

  return {
    async saveCover(file: File) {
      const buffer = Buffer.from(await file.arrayBuffer());
      return saveBuffer(buffer, file.type);
    },

    saveBuffer,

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
