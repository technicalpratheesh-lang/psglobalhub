// Field builders used by resources: F.text('name', 'Name', { required: true })
import type { Field, OptionSource } from './types';

type X = Partial<Field>;
const mk = (type: Field['type'], name: string, label: string, x: X = {}): Field => ({ type, name, label, ...x });

export const F = {
  text: (n: string, l: string, x?: X) => mk('text', n, l, { maxLength: 255, ...x }),
  tel: (n: string, l: string, x?: X) => mk('tel', n, l, { maxLength: 20, ...x }),
  email: (n: string, l: string, x?: X) => mk('email', n, l, x),
  number: (n: string, l: string, x?: X) => mk('number', n, l, { min: 0, ...x }),
  date: (n: string, l: string, x?: X) => mk('date', n, l, x),
  datetime: (n: string, l: string, x?: X) => mk('datetime', n, l, x),
  time: (n: string, l: string, x?: X) => mk('time', n, l, x),
  textarea: (n: string, l: string, x?: X) => mk('textarea', n, l, { wide: true, maxLength: 5000, ...x }),
  bool: (n: string, l: string, x?: X) => mk('bool', n, l, x),
  file: (n: string, l: string, x?: X) => mk('file', n, l, x),
  select: (n: string, l: string, options: OptionSource, x?: X) => mk('select', n, l, { options, ...x }),
  multiselect: (n: string, l: string, options: OptionSource, x?: X) => mk('multiselect', n, l, { options, virtual: true, ...x }),
  /** One box for latitude + longitude ("11.25, 75.78" or a Google Maps link); saves both columns. */
  coords: (lat: string, lng: string, l: string, x?: X) => mk('coords', lat, l, { pair: lng, wide: true, placeholder: '11.2588, 75.7804  — or paste a Google Maps link', ...x }),
  section: (l: string) => mk('section', '_' + l.replace(/\W/g, ''), l, { virtual: true }),
};
