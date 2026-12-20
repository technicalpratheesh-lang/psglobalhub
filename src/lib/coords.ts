// One "Location" box for latitude + longitude. Accepts "11.2588, 75.7804", "11.2588 75.7804", a Google Maps link
// (…/@11.25,75.78,17z, ?q=11.25,75.78, …!3d11.25!4d75.78) or a short maps.app.goo.gl link (followed to the full one).
export type LatLng = { lat: number; lng: number };

const ok = (lat: number, lng: number): LatLng | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat: round6(lat), lng: round6(lng) } : null;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function parseCoords(text: string): LatLng | null {
  const s = decodeURIComponent(String(text ?? '').trim()).replace(/\s+/g, ' ');
  if (!s) return null;
  const pin = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/); // the marker itself in a place link
  if (pin) return ok(+pin[1], +pin[2]);
  const q = s.match(/[?&](?:q|query|ll|destination|daddr|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (q) return ok(+q[1], +q[2]);
  const at = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (at) return ok(+at[1], +at[2]);
  const plain = s.match(/^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*[NS]?\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*[EW]?\s*\)?$/i);
  if (plain) return ok(+plain[1], +plain[2]);
  return null;
}

export const isShortMapLink = (s: string) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(String(s ?? '').trim());

/** parseCoords, but a short Google Maps link is first followed (up to 4 redirects) to the full link. */
export async function resolveCoords(text: string): Promise<LatLng | null> {
  const direct = parseCoords(text);
  if (direct || !isShortMapLink(text)) return direct;
  let url = String(text).trim();
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4000) });
      const loc = r.headers.get('location');
      if (!loc) break;
      url = new URL(loc, url).toString();
      const found = parseCoords(url);
      if (found) return found;
    } catch { break; }
  }
  return null;
}

export const coordsText = (lat: any, lng: any) => (lat !== null && lat !== undefined && lat !== '' && lng !== null && lng !== undefined && lng !== '' ? `${lat}, ${lng}` : '');
export const mapLink = (lat: any, lng: any) => `https://www.google.com/maps?q=${lat},${lng}`;
