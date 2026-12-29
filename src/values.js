// Comparing and showing property values.
import { decodeText } from './reader.js';
import { displayName, enumItems, enumOfProp } from './reflection.js';

/** Kinds stored as floating point, where re-saving can shift the last digits. */
const FLOATY = new Set(['float', 'udim', 'udim2', 'ray', 'color3', 'vector', 'cframe', 'optcframe', 'range', 'rect', 'physical', 'numberseq', 'colorseq']);

const closeEnough = (a, b) => a === b || Math.abs(a - b) <= Math.max(1e-5, 1e-6 * Math.max(Math.abs(a), Math.abs(b)));

export function sameBytes(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Slot of a column: the piece that belongs to one instance. */
export function valueAt(col, row) {
  if (col.stride) return col.data.subarray(row * col.stride, (row + 1) * col.stride);
  return col.data[row];
}

/** 0 = same, 1 = differs only by float rounding, 2 = different. */
export function compareValues(kind, a, b) {
  if (kind === 'string' || kind === 'blob') return sameBytes(a, b) ? 0 : 2;
  if (kind === 'text') return a === b ? 0 : 2;
  if (kind === 'contentmap') {
    if (a.bundle !== b.bundle || a.entries.size !== b.entries.size) return 2;
    for (const [k, v] of a.entries) {
      const w = b.entries.get(k);
      if (!w || !sameBytes(v, w)) return 2;
    }
    return 0;
  }
  if (a.length !== b.length) return 2;
  let worst = 0;
  for (let i = 0; i < a.length; i++) {
    if (Object.is(a[i], b[i]) || a[i] === b[i]) continue;
    if (!FLOATY.has(kind) || !closeEnough(a[i], b[i])) return 2;
    worst = 1;
  }
  return worst;
}

/** The same comparison straight on the columns, without making a slice per value. */
export function compareCells(ca, ra, cb, rb) {
  if (ca.kind !== cb.kind || ca.stride !== cb.stride) return 2;
  if (!ca.stride) return compareValues(ca.kind, ca.data[ra], cb.data[rb]);
  const s = ca.stride;
  const x = ca.data;
  const y = cb.data;
  let same = true;
  for (let k = 0, i = ra * s, j = rb * s; k < s; k++, i++, j++) {
    if (x[i] !== y[j]) {
      same = false;
      break;
    }
  }
  return same ? 0 : compareValues(ca.kind, valueAt(ca, ra), valueAt(cb, rb));
}

export const propLabel = (name) => displayName[name] ?? name;

export function enumName(className, prop, value) {
  const e = enumOfProp[prop];
  const en = typeof e === 'string' ? e : e?.[className] ?? e?.['*'];
  return en ? enumItems[en]?.[value] : undefined;
}

export function num(v) {
  if (typeof v === 'bigint') return v.toString();
  if (!Number.isFinite(v)) return Number.isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf';
  if (Number.isInteger(v)) return String(v);
  const s = Math.abs(v) < 0.001 ? v.toPrecision(3) : v.toFixed(3);
  return String(Number(s));
}

const nums = (a) => Array.from(a, num).join(', ');
const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const size = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const FACES = ['Front', 'Bottom', 'Left', 'Back', 'Top', 'Right'];
const bits = (v, names) => names.filter((_, i) => v & (1 << i)).join(', ') || 'none';

/** Rotation in degrees in Studio's Orientation order (Y, then X, then Z). */
export function orientation(m) {
  const [r00, r01, r02, r10, r11, r12, , , r22] = m;
  const x = Math.asin(Math.min(1, Math.max(-1, -r12)));
  let y;
  let z;
  if (Math.abs(r12) < 0.99999) {
    y = Math.atan2(r02, r22);
    z = Math.atan2(r10, r11);
  } else {
    y = Math.atan2(-m[6], r00);
    z = 0;
  }
  void r01;
  return [x, y, z].map((v) => Math.round((v * 180) / Math.PI * 1000) / 1000 + 0);
}

const LIMIT = 400;
const clip = (s) => (s.length > LIMIT ? `${s.slice(0, LIMIT)}… (${s.length} characters)` : s);

/** Bytes as text when they are text, otherwise only their size. */
function showBytes(b) {
  if (b.length === 0) return '""';
  const s = decodeText(b);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(s)) return `binary data, ${size(b.length)}`;
  return JSON.stringify(clip(s));
}

export function show(kind, v, className, prop) {
  switch (kind) {
    case 'string': return showBytes(v);
    case 'blob': return `binary data, ${size(v.length)}`;
    case 'text': return v === '' ? '""' : clip(v);
    case 'bool': return v[0] ? 'true' : 'false';
    case 'enum': return enumName(className, prop, v[0]) ?? String(v[0]);
    case 'brickcolor': return `BrickColor ${v[0]}`;
    case 'rgb': return `RGB ${nums(v)}`;
    case 'color3': return Array.from(v).every((c) => c >= 0 && c <= 1) ? `RGB ${Array.from(v, byte).join(', ')}` : `Color3 ${nums(v)}`;
    case 'udim2': return `{${num(v[0])}, ${num(v[1])}}, {${num(v[2])}, ${num(v[3])}}`;
    case 'cframe':
    case 'optcframe': {
      if (kind === 'optcframe' && !v[12]) return 'none';
      const o = orientation(v.slice(3, 12));
      return `position ${nums(v.slice(0, 3))}${o.some(Boolean) ? `, rotation ${nums(o)}` : ''}`;
    }
    case 'faces': return bits(v[0], FACES);
    case 'axes': return bits(v[0], ['X', 'Y', 'Z']);
    case 'range': return `${num(v[0])} to ${num(v[1])}`;
    case 'physical': return v[0] ? `density ${num(v[1])}, friction ${num(v[2])}, elasticity ${num(v[3])}, weights ${num(v[4])} / ${num(v[5])}, absorption ${num(v[6])}` : 'default';
    case 'numberseq': {
      const out = [];
      for (let i = 0; i < v.length; i += 3) out.push(`${num(v[i])}: ${num(v[i + 1])}${v[i + 2] ? ` ±${num(v[i + 2])}` : ''}`);
      return out.join(', ');
    }
    case 'colorseq': {
      const out = [];
      for (let i = 0; i < v.length; i += 5) out.push(`${num(v[i])}: RGB ${byte(v[i + 1])}, ${byte(v[i + 2])}, ${byte(v[i + 3])}`);
      return out.join(' | ');
    }
    case 'contentmap': {
      if (v.bundle) return `stored as asset ${v.bundle}`;
      let total = 0;
      for (const d of v.entries.values()) total += d.length;
      return `${v.entries.size} pieces, ${size(total)}`;
    }
    default: return nums(v);
  }
}

/** A swatch colour for the interface, or null. */
export function swatch(kind, v) {
  if (kind === 'rgb') return `rgb(${Array.from(v).join(',')})`;
  if (kind === 'color3') return `rgb(${Array.from(v, byte).join(',')})`;
  return null;
}
