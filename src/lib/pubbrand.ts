// The business logo on signed-out pages (login, one-time sign-in link, get the app): a staff member or family that came
// through their business's link sees that business's logo, not PSGlobalHub. ?b=<entity code> sets a cookie for later visits.
import { getCookie, setCookie } from 'hono/cookie';
import { entLogos } from '../views/docs';

export async function publicBrand(c: any, app: any, entityId?: number | null) {
  let ent: any = null;
  if (entityId) ent = await app.db.find('entities', entityId).catch(() => null);
  const q = String(c.req.query('b') ?? '').toUpperCase();
  const code = ent?.code ?? (/^[A-Z]{2,8}$/.test(q) ? q : String(getCookie(c, 'psg_b') ?? '').toUpperCase());
  if (!ent && /^[A-Z]{2,8}$/.test(code)) ent = await app.db.first(`SELECT * FROM entities WHERE code = ? AND active = 1`, code).catch(() => null);
  if (!ent) return null;
  if (getCookie(c, 'psg_b') !== ent.code) setCookie(c, 'psg_b', ent.code, { path: '/', maxAge: 400 * 86400, sameSite: 'Lax', secure: String(c.req.url).startsWith('https:'), httpOnly: true });
  return entLogos(ent);
}
