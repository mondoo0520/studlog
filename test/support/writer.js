// Writes binary places for the tests. It turns a parsed file into plain objects
// that a test can edit the way a creator would, then packs them again.
import { zstdCompressSync } from 'node:zlib';

const te = new TextEncoder();
export const bytes = (s) => te.encode(s);

/** One object per instance: {className, service, name, parent, props: Map(name -> {type, value})}. */
export function toObjects(place) {
  const objs = place.cls.map((c, i) => ({ className: c.name, service: c.service, name: place.names[i], parent: null, props: new Map() }));
  objs.forEach((o, i) => {
    o.parent = place.parent[i] === -1 ? null : objs[place.parent[i]];
    for (const col of place.cls[i].props.values()) {
      if (col.name === 'Name') continue;
      if (col.kind === 'unread') throw new Error(`cannot write ${col.name}`);
      const row = place.row[i];
      let value = col.stride ? Array.from(col.data.subarray(row * col.stride, (row + 1) * col.stride)) : col.data[row];
      if (col.kind === 'ref') value = value[0] === -1 ? null : objs[value[0]];
      o.props.set(col.name, { type: col.type, value });
    }
  });
  return objs;
}

export const find = (objs, path) => {
  const parts = path.split('.');
  let parent = null;
  for (const name of parts) {
    const hit = objs.find((o) => o.parent === parent && o.name === name);
    if (!hit) throw new Error(`no ${path}`);
    parent = hit;
  }
  return parent;
};

let nextId = 1;
/** A fresh UniqueId, as Studio would give a new object. */
export const newId = () => (0xabc00000 + nextId++).toString(16).padStart(8, '0') + '0b999999' + '0123456789abcdef';

/** Copies an object as a new one: same properties, new id. */
export function copyOf(o, changes = {}) {
  const c = { ...o, props: new Map(o.props) };
  if (c.props.has('UniqueId')) c.props.set('UniqueId', { type: 0x1f, value: newId() });
  return Object.assign(c, changes);
}

export function set(o, name, value, type) {
  const old = o.props.get(name);
  if (!old && type === undefined) throw new Error(`no property ${name}`);
  o.props.set(name, { type: type ?? old.type, value });
}

const T = { string: 1, bool: 2, int: 3, float: 4, vector3: 0x0e, cframe: 0x10, enum: 0x12, uniqueId: 0x1f, rgb: 0x1a };
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** A script object with the properties Studio writes. */
export function script(parent, name, source, className = 'Script', extra = {}) {
  const props = new Map([
    ['Source', { type: T.string, value: bytes(source) }],
    ['UniqueId', { type: T.uniqueId, value: newId() }],
  ]);
  if (className !== 'ModuleScript') {
    props.set('Disabled', { type: T.bool, value: [extra.disabled ? 1 : 0] });
    props.set('RunContext', { type: T.enum, value: [extra.runContext ?? 0] });
  }
  return { className, service: false, name, parent, props };
}

export const folder = (parent, name) => ({ className: 'Folder', service: false, name, parent, props: new Map([['UniqueId', { type: T.uniqueId, value: newId() }]]) });
export const model = (parent, name) => ({ ...folder(parent, name), className: 'Model' });
export const service = (name) => ({ className: name, service: true, name, parent: null, props: new Map([['UniqueId', { type: T.uniqueId, value: newId() }]]) });

export const part = (parent, name, x = 0, y = 0, z = 0, more = {}) => ({
  className: 'Part', service: false, name, parent,
  props: new Map([
    ['CFrame', { type: T.cframe, value: [x, y, z, ...IDENTITY] }],
    ['size', { type: T.vector3, value: more.size ?? [4, 1, 2] }],
    ['Color3uint8', { type: T.rgb, value: more.color ?? [163, 162, 165] }],
    ['Anchored', { type: T.bool, value: [1] }],
    ['Transparency', { type: T.float, value: [more.transparency ?? 0] }],
    ['Material', { type: T.enum, value: [more.material ?? 256] }],
    ['UniqueId', { type: T.uniqueId, value: newId() }],
  ]),
});

// ---- Packing ----

class Out {
  constructor() { this.parts = []; this.size = 0; }
  raw(b) { this.parts.push(b); this.size += b.length; return this; }
  num(n, f) { const b = new Uint8Array(n); f(new DataView(b.buffer)); return this.raw(b); }
  u8(v) { return this.raw(Uint8Array.of(v)); }
  u16(v) { return this.num(2, (d) => d.setUint16(0, v, true)); }
  u32(v) { return this.num(4, (d) => d.setUint32(0, v, true)); }
  f32(v) { return this.num(4, (d) => d.setFloat32(0, v, true)); }
  f64(v) { return this.num(8, (d) => d.setFloat64(0, v, true)); }
  i64(v) { return this.num(8, (d) => d.setBigInt64(0, v, true)); }
  blob(b) { return this.u32(b.length).raw(b); }
  done() {
    const out = new Uint8Array(this.size);
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

/** Interleaves big-endian numbers: all first bytes, then all second bytes. */
function woven(values, width, put) {
  const n = values.length;
  const out = new Uint8Array(n * width);
  const one = new DataView(new ArrayBuffer(width));
  values.forEach((v, i) => {
    put(one, v);
    for (let k = 0; k < width; k++) out[i + k * n] = one.getUint8(k);
  });
  return out;
}
const u32w = (vs) => woven(vs, 4, (d, v) => d.setUint32(0, v));
const i32w = (vs) => u32w(vs.map((v) => ((v << 1) ^ (v >> 31)) >>> 0));
const f32w = (vs) => woven(vs, 4, (d, v) => {
  d.setFloat32(0, v);
  const u = d.getUint32(0);
  d.setUint32(0, ((u << 1) | (u >>> 31)) >>> 0);
});
const refw = (vs) => i32w(vs.map((v, i) => (i ? v - vs[i - 1] : v)));
const pick = (vs, k) => vs.map((v) => v[k]);
const unhex = (s) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));

function cframes(o, vs) {
  for (const v of vs) {
    const rot = v.slice(3, 12);
    if (rot.every((x, i) => x === IDENTITY[i])) o.u8(2);
    else { o.u8(0); rot.forEach((x) => o.f32(x)); }
  }
  for (let k = 0; k < 3; k++) o.raw(f32w(pick(vs, k)));
}

function packValues(o, type, vs, ctx) {
  const floats = (...ks) => ks.forEach((k) => o.raw(f32w(pick(vs, k))));
  switch (type) {
    case 0x01: case 0x1d: vs.forEach((v) => o.blob(v)); break;
    case 0x02: case 0x09: case 0x0a: vs.forEach((v) => o.u8(v[0])); break;
    case 0x03: o.raw(i32w(pick(vs, 0))); break;
    case 0x04: floats(0); break;
    case 0x05: vs.forEach((v) => o.f64(v[0])); break;
    case 0x06: floats(0); o.raw(i32w(pick(vs, 1))); break;
    case 0x07: floats(0, 2); o.raw(i32w(pick(vs, 1))).raw(i32w(pick(vs, 3))); break;
    case 0x08: case 0x17: vs.forEach((v) => v.forEach((x) => o.f32(x))); break;
    case 0x0b: case 0x12: o.raw(u32w(pick(vs, 0))); break;
    case 0x0c: case 0x0e: floats(0, 1, 2); break;
    case 0x0d: floats(0, 1); break;
    case 0x10: cframes(o, vs); break;
    case 0x13: o.raw(refw(vs.map((v) => (v ? ctx.ids.get(v) : -1)))); break;
    case 0x14: vs.forEach((v) => v.forEach((x) => o.num(2, (d) => d.setInt16(0, x, true)))); break;
    case 0x15: vs.forEach((v) => { o.u32(v.length / 3); v.forEach((x) => o.f32(x)); }); break;
    case 0x16: vs.forEach((v) => { o.u32(v.length / 5); v.forEach((x) => o.f32(x)); }); break;
    case 0x18: floats(0, 1, 2, 3); break;
    case 0x19: vs.forEach((v) => { o.u8(v[0] ? 3 : 0); if (v[0]) v.slice(1).forEach((x) => o.f32(x)); }); break;
    case 0x1a: for (let k = 0; k < 3; k++) vs.forEach((v) => o.u8(v[k])); break;
    case 0x1b: case 0x21: o.raw(woven(pick(vs, 0), 8, (d, v) => d.setBigUint64(0, BigInt.asUintN(64, (v << 1n) ^ (v >> 63n))))); break;
    case 0x1c: o.raw(u32w(vs.map((v) => ctx.share(v)))); break;
    case 0x1e: o.u8(0x10); cframes(o, vs.map((v) => (v[12] ? v : [0, 0, 0, ...IDENTITY]))); o.u8(2); vs.forEach((v) => o.u8(v[12])); break;
    case 0x1f: { const b = vs.map(unhex); for (let k = 0; k < 16; k++) b.forEach((x) => o.u8(x[k])); break; }
    case 0x20: vs.forEach((v) => {
      const [, family, weight, italic] = /^(.*) (\d+)( Italic)?$/.exec(v);
      o.blob(bytes(family)).u16(Number(weight)).u8(italic ? 1 : 0).blob(bytes(''));
    }); break;
    case 0x22: o.raw(i32w(vs.map((v) => (v ? 1 : 0)))).u32(vs.filter(Boolean).length); vs.filter(Boolean).forEach((v) => o.blob(bytes(v))); o.u32(0).u32(0); break;
    case 0x23: vs.forEach((v) => {
      o.u8(v.bundle ? 1 : 2);
      if (v.bundle) o.blob(bytes(v.bundle));
      else { o.i64(BigInt(v.entries.size)); for (const [k, d] of v.entries) o.blob(unhex(k)).blob(d); }
    }); break;
    default: throw new Error(`cannot write type ${type}`);
  }
}

/** Minimal LZ4 block: literals only. Valid, just not small. */
function lz4(data) {
  const o = new Out();
  if (data.length < 15) o.u8(data.length << 4);
  else {
    o.u8(0xf0);
    let left = data.length - 15;
    for (; left >= 255; left -= 255) o.u8(255);
    o.u8(left);
  }
  return o.raw(data).done();
}

/** compression: 'none', 'lz4' or 'zstd'.  */
export function writePlace(objs, { compression = 'zstd' } = {}) {
  const file = new Out();
  const chunk = (name, data) => {
    const packed = name === 'END' || compression === 'none' ? null : compression === 'lz4' ? lz4(data) : zstdCompressSync(data);
    file.raw(bytes(name.padEnd(4, '\0'))).u32(packed ? packed.length : 0).u32(data.length).u32(0).raw(packed ?? data);
  };
  const classes = new Map();
  for (const o of objs) {
    if (!classes.has(o.className)) classes.set(o.className, []);
    classes.get(o.className).push(o);
  }
  const ids = new Map(objs.map((o, i) => [o, i]));
  const shared = [];
  const seen = new Map();
  const share = (v) => {
    const key = Buffer.from(v).toString('base64');
    if (!seen.has(key)) { seen.set(key, shared.length); shared.push(v); }
    return seen.get(key);
  };
  const later = [];
  let n = 0;
  for (const [name, list] of classes) {
    const id = n++;
    const o = new Out().u32(id).blob(bytes(name)).u8(list[0].service ? 1 : 0).u32(list.length).raw(refw(list.map((x) => ids.get(x))));
    if (list[0].service) list.forEach(() => o.u8(1));
    later.push(['INST', o.done()]);
  }
  n = 0;
  for (const list of classes.values()) {
    const id = n++;
    const prop = (name, type, vs) => {
      const o = new Out().u32(id).blob(bytes(name)).u8(type);
      packValues(o, type, vs, { ids, share });
      later.push(['PROP', o.done()]);
    };
    prop('Name', 1, list.map((x) => bytes(x.name)));
    // The format stores one column per property, so an object made by a test
    // borrows what it lacks from the first object of its class that has it.
    const donors = new Map();
    for (const x of list) for (const [name, v] of x.props) if (!donors.has(name)) donors.set(name, v);
    for (const [name, donor] of donors) prop(name, donor.type, list.map((x) => (x.props.get(name) ?? donor).value));
  }
  const kids = new Map();
  for (const o of objs) kids.set(o.parent, [...(kids.get(o.parent) ?? []), o]);
  const order = [];
  const visit = (o) => { (kids.get(o) ?? []).forEach(visit); order.push(o); };
  (kids.get(null) ?? []).forEach(visit);
  later.push(['PRNT', new Out().u8(0).u32(order.length).raw(refw(order.map((x) => ids.get(x)))).raw(refw(order.map((x) => (x.parent ? ids.get(x.parent) : -1)))).done()]);

  file.raw(Uint8Array.of(0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a)).u16(0).u32(classes.size).u32(objs.length).u32(0).u32(0);
  if (shared.length) {
    const o = new Out().u32(0).u32(shared.length);
    shared.forEach((s) => o.raw(new Uint8Array(16)).blob(s));
    chunk('SSTR', o.done());
  }
  later.forEach(([name, data]) => chunk(name, data));
  chunk('END', bytes('</roblox>'));
  return file.done();
}
