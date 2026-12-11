// Private uploads on R2. Files are only reachable through short-lived signed links.
import { b64url, hmac, today, unb64url, uuid } from './util';

const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 8 * 1024 * 1024;

export class UploadError extends Error {}

/** Store an uploaded File; returns the R2 key, or null when no file was sent */
export async function storeUpload(bucket: R2Bucket, folder: string, file: unknown, opts: { imageOnly?: boolean } = {}): Promise<string | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_BYTES) throw new UploadError('File is larger than 8 MB.');
  const type = file.type || 'application/octet-stream';
  if (!ALLOWED.includes(type) || (opts.imageOnly && !type.startsWith('image/'))) {
    throw new UploadError(opts.imageOnly ? 'Upload a JPG, PNG or WebP image.' : 'Upload a PDF, JPG, PNG or WebP file.');
  }
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type] ?? 'bin';
  const key = `${folder}/${today().slice(0, 7)}/${uuid()}.${ext}`;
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
