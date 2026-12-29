// Decodes the AttributesSerialize property into {name: {kind, value}}.
// Format notes: https://github.com/rojo-rbx/rbx-dom/blob/master/docs/attributes.md
import { Reader } from './reader.js';
import { basicRotation } from './rotation.js';

const floats = (r, n) => Array.from({ length: n }, () => r.f32());

const TYPES = {
  0x02: (r) => ['string', r.blob()],
  0x03: (r) => ['bool', [r.u8() ? 1 : 0]],
  0x04: (r) => ['int', [r.i32()]],
  0x05: (r) => ['float', [r.f32()]],
  0x06: (r) => ['float', [r.f64()]],
  0x09: (r) => ['udim', [r.f32(), r.i32()]],
  0x0a: (r) => ['udim2', [r.f32(), r.i32(), r.f32(), r.i32()]],
  0x0e: (r) => ['brickcolor', [r.u32()]],
  0x0f: (r) => ['color3', floats(r, 3)],
  0x10: (r) => ['vector', floats(r, 2)],
  0x11: (r) => ['vector', floats(r, 3)],
  0x14: (r) => {
    const pos = floats(r, 3);
    const id = r.u8();
    const rot = id === 0 ? floats(r, 9) : basicRotation(id);
    if (!rot) throw new Error('unknown rotation');
    return ['cframe', [...pos, ...rot]];
  },
  0x15: (r) => ['text', `Enum.${r.text()}.${r.u32()}`],
  0x17: (r) => {
    // Stored as envelope, time, value; shown as time, value, envelope like the property type.
    const out = [];
    for (let n = r.u32(); n > 0; n--) {
      const [e, t, v] = floats(r, 3);
      out.push(t, v, e);
    }
    return ['numberseq', out];
  },
  0x19: (r) => {
    const out = [];
    for (let n = r.u32(); n > 0; n--) {
      const [e, t, x, y, z] = floats(r, 5);
      out.push(t, x, y, z, e);
    }
    return ['colorseq', out];
  },
  0x1b: (r) => ['range', floats(r, 2)],
  0x1c: (r) => ['rect', floats(r, 4)],
  0x21: (r) => {
    const weight = r.u16();
    const style = r.u8();
    const family = r.text();
    r.blob();
    return ['text', `${family} ${weight}${style ? ' Italic' : ''}`];
  },
};

/** Returns a Map, or null when the bytes hold something this version cannot read. */
export function decodeAttributes(bytes) {
  const out = new Map();
  if (!bytes || bytes.length === 0) return out;
  try {
    const r = new Reader(bytes);
    for (let n = r.u32(); n > 0; n--) {
      const name = r.text();
      const read = TYPES[r.u8()];
      if (!read) return null;
      const [kind, value] = read(r);
      out.set(name, { kind, value });
    }
    return r.left === 0 ? out : null;
  } catch {
    return null;
  }
}
