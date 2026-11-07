import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import { config } from '../config.ts';
import { HttpError } from '../lib/errors.ts';

export const UPLOAD_ROOT = path.resolve(config.UPLOAD_DIR);
const MAX_SIDE = 1920;
const THUMB_SIDE = 480;
const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'heif', 'avif']);

export type StoredImage = {
  path: string;      // relative to UPLOAD_ROOT, served at /uploads/<path>
  thumbPath: string;
  width: number;
  height: number;
  sizeBytes: number;
  phash: string;
  /** Re-encoded JPEG bytes, reused for the Gemini request. */
  jpeg: Buffer;
};

/**
 * Validates and stores one uploaded photo:
 * - checks the real format from the bytes (not the file name),
 * - rotates by EXIF orientation, then re-encodes, which drops all metadata (GPS position, camera, owner),
 * - limits the size, makes a thumbnail, and computes a 64-bit difference hash for duplicate detection.
 */
export async function storeReportImage(buffer: Buffer): Promise<StoredImage> {
  let meta: Metadata;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    throw HttpError.badRequest('reports.invalidImage');
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw HttpError.badRequest('reports.invalidImage');

  const base = sharp(buffer, { failOn: 'truncated' }).rotate(); // apply orientation; metadata is not copied
  const jpeg = await base.clone().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  const thumb = await base.clone().resize(THUMB_SIDE, THUMB_SIDE, { fit: 'cover' }).webp({ quality: 72 }).toBuffer();

  const now = new Date();
  const dir = path.join('reports', String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'));
  const name = `${now.getTime().toString(36)}-${randomBytes(6).toString('hex')}`;
  await mkdir(path.join(UPLOAD_ROOT, dir), { recursive: true });
  await writeFile(path.join(UPLOAD_ROOT, dir, `${name}.jpg`), jpeg.data);
  await writeFile(path.join(UPLOAD_ROOT, dir, `${name}_t.webp`), thumb);

  return {
    path: toUrlPath(path.join(dir, `${name}.jpg`)),
    thumbPath: toUrlPath(path.join(dir, `${name}_t.webp`)),
    width: jpeg.info.width,
    height: jpeg.info.height,
    sizeBytes: jpeg.info.size,
    phash: await differenceHash(jpeg.data),
    jpeg: jpeg.data,
  };
}

const toUrlPath = (p: string) => p.split(path.sep).join('/');

/** dHash: 9×8 grayscale, one bit per "is the next pixel brighter". Similar photos give close hashes. */
export async function differenceHash(buffer: Buffer): Promise<string> {
  const { data } = await sharp(buffer).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits = (bits << 1n) | (data[y * 9 + x] < data[y * 9 + x + 1] ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

/** 1 = identical, 0 = completely different (Hamming distance over 64 bits). */
export function hashSimilarity(a: string, b: string): number {
  let diff = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (diff) {
    count += Number(diff & 1n);
    diff >>= 1n;
  }
  return 1 - count / 64;
}

/**
 * A photo prepared for the AI without storing it (used by the pre-submit draft): checked from its bytes,
 * rotated upright, resized, re-encoded as JPEG — which also drops EXIF/GPS metadata.
 */
export async function imageForAnalysis(buffer: Buffer): Promise<Buffer> {
  let meta: Metadata;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    throw HttpError.badRequest('reports.invalidImage');
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw HttpError.badRequest('reports.invalidImage');
  return sharp(buffer, { failOn: 'truncated' }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}
