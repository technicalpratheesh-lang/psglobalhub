// Shared router type and guards used by every route file.
import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { App, Env } from '../lib/app';

export type HonoEnv = { Bindings: Env; Variables: { app: App } };

export const router = () => new Hono<HonoEnv>();

/** Must be signed in */
export const auth: MiddlewareHandler<HonoEnv> = async (c, next) => {
  if (!c.get('app').user) return c.redirect('/login?next=' + encodeURIComponent(new URL(c.req.url).pathname));
  await next();
};

/** Must hold one of the modules (see lib/config.ts MODULES) */
export const need = (...modules: string[]): MiddlewareHandler<HonoEnv> => async (c, next) => {
  const app = c.get('app');
  if (!app.user) return c.redirect('/login');
  if (!modules.some((m) => app.can(m))) throw new HTTPException(403, { message: 'You do not have access to this section.' });
  await next();
};

/** Must have one of the roles (the owner always passes) */
export const role = (...roles: string[]): MiddlewareHandler<HonoEnv> => async (c, next) => {
  const app = c.get('app');
  if (!app.user) return c.redirect('/login');
  if (!roles.includes(app.user.role) && app.user.role !== 'owner') throw new HTTPException(403, { message: 'Not available for your role.' });
  await next();
};

/** Approval actions: the role must allow it and the person must be an assigned approver (Approval controls) */
export const approver = (kind: 'money' | 'staff', module?: string): MiddlewareHandler<HonoEnv> => async (c, next) => {
  const app = c.get('app');
  if (!app.user) return c.redirect('/login');
  if (!app.access.mayApprove(kind, module)) throw new HTTPException(403, { message: 'Only staff assigned for approval can do this.' });
  await next();
};

export const forbid = (msg = 'Not allowed.') => new HTTPException(403, { message: msg });
export const notFound = () => new HTTPException(404, { message: 'Not found.' });

/** Read a form once (works for urlencoded and multipart) */
export async function form(c: any): Promise<FormData> {
  // a POST with no fields (e.g. a bare button) may arrive without a Content-Type: treat it as an empty form
  if (!c.req.header('content-type')) return new FormData();
  return c.req.formData();
}

export const num = (v: string | File | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
export const str = (v: string | File | null | undefined) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
