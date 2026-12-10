import { mkdirSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/pjpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = 12 * 1024 * 1024;

/** Upper bound on decoded pixels, guards against decompression bombs (~40 MP). */
const MAX_INPUT_PIXELS = 40_000_000;

const WEBP_QUALITY = 82;

/** Widths that may be requested on the fly via `GET /uploads/:filename?w=`. */
export const RESPONSIVE_IMAGE_WIDTHS = [320, 480, 640, 800, 1200] as const;

export type UploadKind = "cover" | "avatar";

export interface SaveBufferOptions {
  kind?: UploadKind;
}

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

/**
 * Normalizes orientation, strips EXIF/metadata (sharp drops metadata unless
 * `.keepMetadata()` is called), resizes for the given kind and encodes WebP.
 */
async function optimizeImage(buffer: Buffer, kind: UploadKind): Promise<Buffer> {
  const pipeline = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  if (kind === "avatar") {
    pipeline.resize(512, 512, { fit: "cover", withoutEnlargement: true });
  } else {
    pipeline.resize(1600, 1200, { fit: "inside", withoutEnlargement: true });
  }
  return pipeline.webp({ quality: WEBP_QUALITY }).toBuffer();
}

/** Clamps an arbitrary `?w=` value to the nearest allowed responsive width (or null). */
export function clampResponsiveWidth(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const requested = Number.parseInt(raw, 10);
  if (!Number.isFinite(requested) || requested <= 0) return null;
  for (const width of RESPONSIVE_IMAGE_WIDTHS) {
    if (requested <= width) return width;
  }
  return 1200;
}

export interface UploadStorage {
  saveCover(file: File): Promise<{ filename: string }>;
  saveBuffer(
    buffer: Buffer,
    mimeType?: string | null,
    options?: SaveBufferOptions,
  ): Promise<{ filename: string }>;
  readCover(filename: string): Promise<{ buffer: Buffer; contentType: string } | null>;
  /**
   * Returns a WebP rendition of an upload resized to `width` (never enlarged).
   * Falls back to the original bytes when the source cannot be decoded.
   */
  readCoverVariant(
    filename: string,
    width: number,
  ): Promise<{ buffer: Buffer; contentType: string } | null>;
  /** Deletes an upload and its cached renditions. Unknown or unsafe names are ignored. */
  removeUpload(filename: string): Promise<void>;
}

export function createLocalStorage(uploadsDir: string): UploadStorage {
  mkdirSync(uploadsDir, { recursive: true });
  const variantsDir = path.join(uploadsDir, ".variants");

  async function saveBuffer(buffer: Buffer, mimeType?: string | null, options?: SaveBufferOptions) {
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

    let output = buffer;
    let outputExt = ext;
    try {
      output = await optimizeImage(buffer, options?.kind ?? "cover");
      outputExt = ".webp";
    } catch {
      // Undecodable input (e.g. a truncated/synthetic header): keep the validated original.
      output = buffer;
      outputExt = ext;
    }

    const filename = `${randomUUID()}${outputExt}`;
    await writeFile(path.join(uploadsDir, filename), output);
    return { filename };
  }

  function resolveSafeName(filename: string): string | null {
    const safe = path.basename(filename);
    if (safe !== filename || !/^[a-z0-9-]+\.(jpg|png|webp)$/i.test(safe)) {
      return null;
    }
    return safe;
  }

  function contentTypeFor(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    return ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  }

  async function readCover(filename: string) {
    const safe = resolveSafeName(filename);
    if (!safe) return null;
    try {
      const buffer = await readFile(path.join(uploadsDir, safe));
      return { buffer, contentType: contentTypeFor(safe) };
    } catch {
      return null;
    }
  }

  async function readCoverVariant(filename: string, width: number) {
    const safe = resolveSafeName(filename);
    if (!safe) return null;
    if (!(RESPONSIVE_IMAGE_WIDTHS as readonly number[]).includes(width)) {
      return readCover(safe);
    }

    const variantName = `${path.basename(safe, path.extname(safe))}.w${width}.webp`;
    const variantPath = path.join(variantsDir, variantName);
    try {
      const cached = await readFile(variantPath);
      return { buffer: cached, contentType: "image/webp" };
    } catch {
      // Not cached yet; render below.
    }

    const original = await readCover(safe);
    if (!original) return null;
    try {
      const resized = await sharp(original.buffer, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer();
      try {
        mkdirSync(variantsDir, { recursive: true });
        await writeFile(variantPath, resized);
      } catch {
        // Cache write is best-effort.
      }
      return { buffer: resized, contentType: "image/webp" };
    } catch {
      return original;
    }
  }

  return {
    async saveCover(file: File) {
      const buffer = Buffer.from(await file.arrayBuffer());
      return saveBuffer(buffer, file.type, { kind: "cover" });
    },

    saveBuffer,
    readCover,
    readCoverVariant,
    async removeUpload(filename: string) {
      const safe = resolveSafeName(filename);
      if (!safe) return;
      await rm(path.join(uploadsDir, safe), { force: true });
      const stem = `${path.basename(safe, path.extname(safe))}.w`;
      try {
        const cached = await readdir(variantsDir);
        await Promise.all(
          cached.filter((name) => name.startsWith(stem)).map((name) => rm(path.join(variantsDir, name), { force: true })),
        );
      } catch {
        // No variants cached.
      }
    },
  };
}
