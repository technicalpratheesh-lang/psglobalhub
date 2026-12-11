// Private uploads on R2. Files are only reachable through short-lived signed links.
import { b64url, hmac, today, unb64url, uuid } from './util';

const DOCS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif'];
const VIDEOS = ['video/mp4', 'video/webm'];
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' };
const MB = 1024 * 1024;

/** Keys under this prefix are served publicly by the academy website (/media/...). Everything else stays private. */
export const PUBLIC_PREFIX = 'site/';

export class UploadError extends Error {}

/**
 * imageOnly: JPG/PNG/WebP. media: 'image' | 'video' | 'any' = public website media (stored under site/, served by the website).
 * Private documents: PDF/JPG/PNG/WebP up to 8 MB. Website images up to 10 MB, videos up to 95 MB.
 */
export type UploadOpts = { imageOnly?: boolean; media?: 'image' | 'video' | 'any' };

/** Store an uploaded File; returns the R2 key, or null when no file was sent */
export async function storeUpload(bucket: R2Bucket, folder: string, file: unknown, opts: UploadOpts = {}): Promise<string | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  const type = file.type || 'application/octet-stream';
  let allowed = DOCS, max = 8 * MB, msg = 'Upload a PDF, JPG, PNG or WebP file (max 8 MB).';
  if (opts.imageOnly) { allowed = DOCS.filter((t) => t.startsWith('image/')); msg = 'Upload a JPG, PNG or WebP image (max 8 MB).'; }
  if (opts.media === 'image') { allowed = IMAGES; max = 10 * MB; msg = 'Upload a JPG, PNG, WebP, GIF or SVG image (max 10 MB).'; }
  if (opts.media === 'video') { allowed = VIDEOS; max = 95 * MB; msg = 'Upload an MP4 or WebM video (max 95 MB). For longer videos use a YouTube link.'; }
  if (opts.media === 'any') { allowed = [...IMAGES, ...VIDEOS, 'application/pdf']; max = 95 * MB; msg = 'Upload an image, PDF, MP4 or WebM file (max 95 MB).'; }
  if (!allowed.includes(type) || file.size > max) throw new UploadError(msg);
  const ext = EXT[type] ?? 'bin';
  const base = opts.media ? PUBLIC_PREFIX + folder : folder;
  const key = `${base}/${today().slice(0, 7)}/${uuid()}.${ext}`;
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type } });
  return key;
}

/** Signed link valid for 60 minutes */
export async function fileUrl(secret: string, key: string | null | undefined): Promise<string | null> {
  if (!key) return null;
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const k = b64url(key);
  return `/files?k=${k}&e=${exp}&s=${(await hmac(secret, `${k}.${exp}`)).slice(0, 32)}`;
}

export async function verifyFileUrl(secret: string, k: string, e: string, s: string): Promise<string | null> {
  if (!k || !e || !s || Number(e) < Date.now() / 1000) return null;
  const expected = (await hmac(secret, `${k}.${e}`)).slice(0, 32);
  if (expected !== s) return null;
  const key = unb64url(k);
  return key.includes('..') ? null : key;
}
