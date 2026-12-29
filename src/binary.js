// Reads the binary Roblox format (.rbxl and .rbxm). Format notes:
// https://github.com/rojo-rbx/rbx-dom/blob/master/docs/binary.md
import { decompress as zstdDecode } from 'fzstd';
import { lz4Decode } from './lz4.js';
import { Reader, decodeText } from './reader.js';
import { basicRotation } from './rotation.js';

const MAGIC = [0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_CHUNK = 1 << 30;

/** An error whose code the interface can translate. */
export class PlaceError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.code = code;
  }
}

function checkHeader(bytes) {
  if (MAGIC.every((v, i) => bytes[i] === v)) return;
  const head = decodeText(bytes.subarray(0, 256)).trimStart();
  if (head.startsWith('<roblox')) {
    throw new PlaceError('xml', 'This is the XML format (.rbxlx or .rbxmx). Save it from Studio as .rbxl or .rbxm and try again.');
  }
  throw new PlaceError('not-a-place', 'This is not a Roblox place or model file.');
}

function readChunk(r) {
  const name = decodeText(r.bytes(4)).replace(/\0+$/, '');
  const packed = r.u32();
  const size = r.u32();
  r.u32();
  if (size > MAX_CHUNK) throw new PlaceError('damaged', `The ${name} chunk claims an impossible size.`);
  if (packed === 0) return { name, data: r.bytes(size) };
  const src = r.bytes(packed);
  const zstd = src[0] === 0x28 && src[1] === 0xb5 && src[2] === 0x2f && src[3] === 0xfd;
  const data = zstd ? zstdDecode(src, new Uint8Array(size)) : lz4Decode(src, size);
  if (data.length !== size) throw new PlaceError('damaged', `The ${name} chunk did not unpack to its stated size.`);
  return { name, data };
}

// ---- Interleaved arrays: all first bytes, then all second bytes, and so on. ----

function u32s(r, n) {
  const b = r.bytes(n * 4);
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = ((b[i] << 24) | (b[i + n] << 16) | (b[i + 2 * n] << 8) | b[i + 3 * n]) >>> 0;
  return out;
}

function i32s(r, n) {
  const u = u32s(r, n);
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) out[i] = (u[i] >>> 1) ^ -(u[i] & 1);
  return out;
}

const F32 = new Float32Array(1);
const U32 = new Uint32Array(F32.buffer);
function f32s(r, n) {
  const u = u32s(r, n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    U32[0] = (u[i] >>> 1) | ((u[i] & 1) << 31);
    out[i] = F32[0];
  }
  return out;
}

function refs(r, n) {
  const d = i32s(r, n);
  for (let i = 1; i < n; i++) d[i] += d[i - 1];
  return d;
}

function i64s(r, n) {
  const b = r.bytes(n * 8);
  const out = new BigInt64Array(n);
  for (let i = 0; i < n; i++) {
    let hi = 0;
    let lo = 0;
    for (let k = 0; k < 4; k++) hi = hi * 256 + b[i + k * n];
    for (let k = 4; k < 8; k++) lo = lo * 256 + b[i + k * n];
    const u = (BigInt(hi) << 32n) | BigInt(lo);
    out[i] = BigInt.asIntN(64, (u >> 1n) ^ -(u & 1n));
  }
  return out;
}

/** Puts separate component arrays side by side: [x0,x1..],[y0,y1..] becomes [x0,y0,x1,y1..]. */
function zip(Type, n, parts) {
  const s = parts.length;
  const out = new Type(n * s);
  for (let k = 0; k < s; k++) for (let i = 0; i < n; i++) out[i * s + k] = parts[k][i];
  return out;
}

const list = (n, f) => Array.from({ length: n }, f);
const flat = (Type, n, stride, f) => {
  const out = new Type(n * stride);
  for (let i = 0; i < out.length; i++) out[i] = f();
  return out;
};

function cframes(r, n) {
  const out = new Float32Array(n * 12);
  for (let i = 0; i < n; i++) {
    const id = r.u8();
    const at = i * 12 + 3;
    if (id === 0) for (let k = 0; k < 9; k++) out[at + k] = r.f32();
    else {
      const m = basicRotation(id);
      if (!m) throw new Error(`unknown rotation id ${id}`);
      out.set(m, at);
    }
  }
  for (let k = 0; k < 3; k++) {
    const part = f32s(r, n);
    for (let i = 0; i < n; i++) out[i * 12 + k] = part[i];
  }
  return out;
}

const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');

/**
 * Decoders by type id. Each returns {kind, stride, data}. A numeric column is
 * one typed array with `stride` numbers per instance, which keeps a place with
 * hundreds of thousands of parts small enough for a browser tab.
 */
const TYPES = {
  0x01: (r, n) => ({ kind: 'string', data: list(n, () => r.blob()) }),
  0x02: (r, n) => ({ kind: 'bool', stride: 1, data: r.bytes(n).slice() }),
  0x03: (r, n) => ({ kind: 'int', stride: 1, data: i32s(r, n) }),
  0x04: (r, n) => ({ kind: 'float', stride: 1, data: f32s(r, n) }),
  0x05: (r, n) => ({ kind: 'float', stride: 1, data: flat(Float64Array, n, 1, () => r.f64()) }),
  0x06: (r, n) => ({ kind: 'udim', stride: 2, data: zip(Float64Array, n, [f32s(r, n), i32s(r, n)]) }),
  0x07: (r, n) => {
    const [xs, ys, xo, yo] = [f32s(r, n), f32s(r, n), i32s(r, n), i32s(r, n)];
    return { kind: 'udim2', stride: 4, data: zip(Float64Array, n, [xs, xo, ys, yo]) };
  },
  0x08: (r, n) => ({ kind: 'ray', stride: 6, data: flat(Float32Array, n, 6, () => r.f32()) }),
  0x09: (r, n) => ({ kind: 'faces', stride: 1, data: r.bytes(n).slice() }),
  0x0a: (r, n) => ({ kind: 'axes', stride: 1, data: r.bytes(n).slice() }),
  0x0b: (r, n) => ({ kind: 'brickcolor', stride: 1, data: u32s(r, n) }),
  0x0c: (r, n) => ({ kind: 'color3', stride: 3, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  0x0d: (r, n) => ({ kind: 'vector', stride: 2, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n)]) }),
  0x0e: (r, n) => ({ kind: 'vector', stride: 3, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  0x10: (r, n) => ({ kind: 'cframe', stride: 12, data: cframes(r, n) }),
  0x12: (r, n) => ({ kind: 'enum', stride: 1, data: u32s(r, n) }),
  0x13: (r, n) => ({ kind: 'ref', stride: 1, data: refs(r, n) }),
  0x14: (r, n) => ({ kind: 'vector', stride: 3, data: flat(Int16Array, n, 3, () => r.i16()) }),
  0x15: (r, n) => ({ kind: 'numberseq', data: list(n, () => flat(Float32Array, r.u32(), 3, () => r.f32())) }),
  0x16: (r, n) => ({ kind: 'colorseq', data: list(n, () => flat(Float32Array, r.u32(), 5, () => r.f32())) }),
  0x17: (r, n) => ({ kind: 'range', stride: 2, data: flat(Float32Array, n, 2, () => r.f32()) }),
  0x18: (r, n) => ({ kind: 'rect', stride: 4, data: zip(Float32Array, n, [f32s(r, n), f32s(r, n), f32s(r, n), f32s(r, n)]) }),
  0x19: (r, n) => {
    const out = new Float32Array(n * 7);
    for (let i = 0; i < n; i++) {
      const flags = r.u8();
      if (!(flags & 1)) continue;
      out[i * 7] = 1;
      for (let k = 1; k < 6; k++) out[i * 7 + k] = r.f32();
      out[i * 7 + 6] = flags & 2 ? r.f32() : 1;
    }
    return { kind: 'physical', stride: 7, data: out };
  },
  0x1a: (r, n) => ({ kind: 'rgb', stride: 3, data: zip(Uint8Array, n, [r.bytes(n), r.bytes(n), r.bytes(n)]) }),
  0x1b: (r, n) => ({ kind: 'int64', stride: 1, data: i64s(r, n) }),
  0x1c: (r, n, ctx) => {
    const ix = u32s(r, n);
    return { kind: 'blob', data: list(n, (_, i) => {
      if (ix[i] >= ctx.shared.length) throw new Error('shared string index out of range');
      return ctx.shared[ix[i]];
    }) };
  },
  0x1d: (r, n) => ({ kind: 'blob', data: list(n, () => r.blob()) }),
  0x1e: (r, n) => {
    if (r.u8() !== 0x10) throw new Error('unexpected optional CFrame layout');
    const cf = cframes(r, n);
    if (r.u8() !== 0x02) throw new Error('unexpected optional CFrame layout');
    const has = r.bytes(n);
    const out = new Float32Array(n * 13);
    for (let i = 0; i < n; i++) {
      out[i * 13 + 12] = has[i] ? 1 : 0;
      if (has[i]) out.set(cf.subarray(i * 12, i * 12 + 12), i * 13);
    }
    return { kind: 'optcframe', stride: 13, data: out };
  },
  0x1f: (r, n) => {
    const b = r.bytes(n * 16);
    const one = new Uint8Array(16);
    return { kind: 'text', data: list(n, (_, i) => {
      for (let k = 0; k < 16; k++) one[k] = b[i + k * n];
      return hex(one);
    }) };
  },
  0x20: (r, n) => ({ kind: 'text', data: list(n, () => {
    const family = r.text();
    const weight = r.u16();
    const style = r.u8();
    r.blob(); // cached face id: rewritten by Studio, not something a creator sets
    return `${family} ${weight}${style ? ' Italic' : ''}`;
  }) }),
  0x21: (r, n) => ({ kind: 'int64', stride: 1, data: i64s(r, n) }),
  0x22: (r, n) => {
    const kinds = i32s(r, n);
    const uris = list(r.u32(), () => r.text());
    refs(r, r.u32());
    refs(r, r.u32());
    let next = 0;
    return { kind: 'text', data: list(n, (_, i) => (kinds[i] === 1 ? uris[next++] : kinds[i] === 2 ? '(object)' : '')) };
  },
  0x23: (r, n) => ({ kind: 'contentmap', data: list(n, () => {
    const flags = r.u8();
    const entries = new Map();
    const bundle = flags & 1 ? r.text() : '';
    if (flags & 2) {
      const count = Number(r.i64());
      for (let i = 0; i < count; i++) {
        const key = hex(r.blob());
        const data = r.blob();
        if (!entries.has(key)) entries.set(key, data);
      }
    }
    return { bundle, entries };
  }) }),
};

function readProp(r, ctx) {
  const cls = ctx.classes.get(r.u32());
  if (!cls) throw new PlaceError('damaged', 'A property refers to a class that is not in the file.');
  const name = r.text();
  const type = r.u8();
  const start = r.p;
  let col;
  let why = '';
  const decode = TYPES[type];
  if (decode) {
    try {
      col = decode(r, cls.count, ctx);
      if (r.left !== 0) {
        col = null;
        why = `${r.left} bytes left over`;
      }
    } catch (e) {
      col = null;
      why = e.message;
    }
  } else {
    why = 'unknown type';
  }
  // Never drop what cannot be read: keep the raw bytes so the comparison can say so.
  if (!col) col = { kind: 'unread', data: r.b.subarray(start), why };
  col.name = name;
  col.type = type;
  cls.props.set(name, col);
}

/**
 * Parses a place or model.
 * Instances are numbered 0..count-1. `parent` holds -1 for top-level instances,
 * `cls` the class record, `row` the instance's position in the class columns.
 */
export function parsePlace(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  checkHeader(bytes);
  const r = new Reader(bytes);
  try {
    return read(r);
  } catch (e) {
    if (e instanceof PlaceError) throw e;
    throw new PlaceError('damaged', `The file looks damaged or cut short (${e.message}).`, e);
  }
}

function read(r) {
  r.p = MAGIC.length;
  const version = r.u16();
  if (version !== 0) throw new PlaceError('version', `File format version ${version} is newer than this tool understands.`);
  r.bytes(16);
  const ctx = { shared: [], classes: new Map() };
  const meta = {};
  const ids = new Map(); // referent -> instance number
  const cls = [];
  const row = [];
  let parent = null;
  const unknownChunks = [];

  for (;;) {
    const { name, data } = readChunk(r);
    const c = new Reader(data);
    if (name === 'END') break;
    if (name === 'META') {
      for (let n = c.u32(); n > 0; n--) meta[c.text()] = c.text();
    } else if (name === 'SSTR') {
      c.u32();
      for (let n = c.u32(); n > 0; n--) {
        c.bytes(16);
        ctx.shared.push(c.blob());
      }
    } else if (name === 'INST') {
      const id = c.u32();
      const rec = { name: c.text(), service: c.u8() === 1, count: c.u32(), props: new Map(), members: null };
      const rs = refs(c, rec.count);
      rec.members = new Int32Array(rec.count);
      for (let i = 0; i < rec.count; i++) {
        if (ids.has(rs[i])) throw new PlaceError('damaged', 'Two objects share one id.');
        ids.set(rs[i], cls.length);
        rec.members[i] = cls.length;
        cls.push(rec);
        row.push(i);
      }
      ctx.classes.set(id, rec);
    } else if (name === 'PROP') {
      readProp(c, ctx);
    } else if (name === 'PRNT') {
      c.u8();
      const n = c.u32();
      const child = refs(c, n);
      const par = refs(c, n);
      parent = new Int32Array(cls.length).fill(-1);
      for (let i = 0; i < n; i++) {
        const k = ids.get(child[i]);
        if (k === undefined) throw new PlaceError('damaged', 'The object tree names an object that is not in the file.');
        parent[k] = par[i] === -1 ? -1 : ids.get(par[i]) ?? -1;
      }
      // Keep file order so siblings come out in a stable order.
      ctx.order = Array.from(child, (x) => ids.get(x));
    } else {
      unknownChunks.push(name);
    }
  }
  if (!parent) throw new PlaceError('damaged', 'The file has no object tree.');

  // Turn file ids into instance numbers once, so nothing later needs the ids.
  for (const rec of ctx.classes.values()) {
    for (const col of rec.props.values()) {
      if (col.kind === 'ref') for (let i = 0; i < col.data.length; i++) col.data[i] = ids.get(col.data[i]) ?? -1;
    }
  }

  const n = cls.length;
  const children = Array.from({ length: n }, () => null);
  const roots = [];
  for (const k of ctx.order) {
    const p = parent[k];
    if (p === -1) roots.push(k);
    else (children[p] ??= []).push(k);
  }
  const names = new Array(n);
  for (const rec of ctx.classes.values()) {
    const col = rec.props.get('Name');
    for (let i = 0; i < rec.count; i++) names[rec.members[i]] = col?.kind === 'string' ? decodeText(col.data[i]) : rec.name;
  }
  checkTree(parent);
  return { count: n, cls, row, parent, children, roots, names, meta, unknownChunks, classes: [...ctx.classes.values()] };
}

/** A loop in the tree would hang everything downstream, so refuse it here. */
function checkTree(parent) {
  const state = new Uint8Array(parent.length);
  for (let i = 0; i < parent.length; i++) {
    const trail = [];
    let k = i;
    while (k !== -1 && state[k] === 0) {
      state[k] = 1;
      trail.push(k);
      k = parent[k];
    }
    if (k !== -1 && state[k] === 1) throw new PlaceError('damaged', 'The object tree loops back on itself.');
    for (const t of trail) state[t] = 2;
  }
}

export const isScript = (className) => className === 'Script' || className === 'LocalScript' || className === 'ModuleScript';

export function column(place, i, name) {
  return place.cls[i].props.get(name);
}

export function sourceOf(place, i) {
  const col = column(place, i, 'Source');
  if (!col) return '';
  if (col.kind !== 'string' && col.kind !== 'blob') return '';
  return decodeText(col.data[place.row[i]]).replace(/\r\n/g, '\n');
}

/** Path as Studio shows it, such as Workspace.Map.Door. */
export function pathOf(place, i) {
  const parts = [];
  for (let k = i; k !== -1; k = place.parent[k]) parts.push(place.names[k]);
  return parts.reverse();
}
