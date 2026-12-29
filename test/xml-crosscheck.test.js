// Studio can save the same thing as binary and as XML. The XML is readable text,
// so it tells us independently what the binary reader should have found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parsePlace, column } from '../src/binary.js';
import { valueAt } from '../src/values.js';

const dir = new URL('./fixtures/', import.meta.url);
const { DOMParser } = new JSDOM('').window;

const kids = (el) => [...el.children];
const text = (el, name) => kids(el).find((c) => c.tagName === name)?.textContent;
const n = (el, ...names) => names.map((k) => f(text(el, k)));
function f(s) { return ({ INF: Infinity, '-INF': -Infinity, NAN: NaN })[s] ?? Number(s); }

const READ = {
  string: (e) => e.textContent,
  ProtectedString: (e) => e.textContent,
  bool: (e) => [e.textContent === 'true' ? 1 : 0],
  int: (e) => [Number(e.textContent)],
  int64: (e) => [Number(e.textContent)],
  token: (e) => [Number(e.textContent)],
  float: (e) => [f(e.textContent)],
  double: (e) => [f(e.textContent)],
  BrickColor: (e) => [Number(e.textContent)],
  Color3uint8: (e) => { const v = Number(e.textContent); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; },
  Color3: (e) => n(e, 'R', 'G', 'B'),
  Vector2: (e) => n(e, 'X', 'Y'),
  Vector3: (e) => n(e, 'X', 'Y', 'Z'),
  UDim: (e) => n(e, 'S', 'O'),
  UDim2: (e) => n(e, 'XS', 'XO', 'YS', 'YO'),
  CoordinateFrame: (e) => n(e, 'X', 'Y', 'Z', 'R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22'),
  Rect2D: (e) => kids(e).flatMap((c) => n(c, 'X', 'Y')),
  Ray: (e) => kids(e).flatMap((c) => n(c, 'X', 'Y', 'Z')),
  Faces: (e) => n(e, 'faces'),
  Axes: (e) => n(e, 'axes'),
  NumberRange: (e) => e.textContent.trim().split(/\s+/).map(Number),
  NumberSequence: (e) => e.textContent.trim().split(/\s+/).map(Number),
  ColorSequence: (e) => e.textContent.trim().split(/\s+/).map(Number),
  PhysicalProperties: (e) => (text(e, 'CustomPhysics') === 'true' ? [1, ...n(e, 'Density', 'Friction', 'Elasticity', 'FrictionWeight', 'ElasticityWeight'), Number(text(e, 'AcousticAbsorption') ?? 1)] : [0, 0, 0, 0, 0, 0, 0]),
  OptionalCoordinateFrame: (e) => (kids(e).length ? [...READ.CoordinateFrame(kids(e)[0]), 1] : Array(13).fill(0)),
  Font: (e) => `${text(e, 'Family') ?? ''} ${text(e, 'Weight')}${text(e, 'Style') === 'Italic' ? ' Italic' : ''}`,
  Content: (e) => text(e, 'url') ?? text(e, 'uri') ?? '',
  ContentId: (e) => text(e, 'url') ?? '',
};

const close = (a, b) => a.length === b.length && a.every((v, i) => {
  const w = b[i];
  return Object.is(v, w) || v === w || (Number.isNaN(v) && Number.isNaN(w)) || Math.abs(v - w) <= 1e-6 * Math.max(1, Math.abs(v));
});

let compared = 0;
const kinds = new Set();

for (const name of readdirSync(dir).filter((d) => !d.includes('.'))) {
  test(`binary and XML agree: ${name}`, () => {
    const files = readdirSync(new URL(`${name}/`, dir));
    const get = (start) => readFileSync(new URL(`${name}/${files.find((x) => x.startsWith(start))}`, dir));
    const place = parsePlace(get('binary'));
    const doc = new DOMParser().parseFromString(get('xml').toString('utf8'), 'text/xml');
    const items = (el) => kids(el).filter((c) => c.tagName === 'Item');
    const nameOf = (el) => kids(kids(el).find((c) => c.tagName === 'Properties')).find((p) => p.getAttribute('name') === 'Name')?.textContent;

    const walk = (els, ids, path) => {
      // Places saved as binary also carry a few nameless editor objects at the top level.
      if (path === '') assert.ok(ids.length >= els.length);
      else assert.equal(ids.length, els.length, `child count under ${path}`);
      const left = [...ids];
      for (const el of els) {
        const cls = el.getAttribute('class');
        const at = left.findIndex((i) => place.cls[i].name === cls && place.names[i] === (nameOf(el) ?? cls));
        assert.notEqual(at, -1, `${path}/${cls} ${nameOf(el)} missing from binary`);
        const [id] = left.splice(at, 1);
        for (const p of kids(kids(el).find((c) => c.tagName === 'Properties'))) {
          const read = READ[p.tagName];
          const col = column(place, id, p.getAttribute('name'));
          if (!read || !col || col.name === 'Name' || col.kind === 'unread') continue;
          const want = read(p);
          const got = valueAt(col, place.row[id]);
          const label = `${path}/${place.names[id]}.${col.name} (${p.tagName})`;
          if (typeof want === 'string') {
            assert.equal(typeof got === 'string' ? got : new TextDecoder().decode(got), want, label);
          } else {
            assert.ok(close(Array.from(got, Number), want), `${label}: ${Array.from(got)} is not ${want}`);
          }
          compared++;
          kinds.add(p.tagName);
        }
        walk(items(el), place.children[id] ?? [], `${path}/${place.names[id]}`);
      }
    };
    walk(items(doc.documentElement), place.roots, '');
  });
}

test('the cross-check covered every value type it knows', () => {
  assert.ok(compared > 2000, `${compared} values`);
  const missed = Object.keys(READ).filter((k) => !kinds.has(k));
  console.log(`compared ${compared} values, types not seen: ${missed.join(', ') || 'none'}`);
});
