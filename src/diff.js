import { column, isScript, parsePlace, pathOf, sourceOf } from './binary.js';
import { decodeAttributes } from './attributes.js';
import { decodeText } from './reader.js';
import { diffLines, hunks } from './linediff.js';
import { matchPlaces } from './match.js';
import { scanSource, SETTING_FLAGS } from './flags.js';
import { compareCells, compareValues, propLabel, sameBytes, show, swatch, valueAt } from './values.js';
import { EDITOR_CAMERA, IGNORED, NEVER_SKIP } from './rules.js';

const isEmpty = (v) => v.length === 0 || (v.every?.((x) => x === 0) ?? false);

const tagList = (b) => new Set(decodeText(b).split('\0').filter(Boolean));

/** Compares two files (bytes) and returns a plain object that JSON can carry. */
export function comparePlaces(oldBytes, newBytes) {
  return diffPlaces(parsePlace(oldBytes), parsePlace(newBytes));
}

export function diffPlaces(A, B) {
  const { a2b, b2a, byId } = matchPlaces(A, B);
  const items = [];
  const flags = [];
  const ignored = { studioProps: 0, camera: 0, rounding: 0, services: [] };
  const oneSided = new Map(); // "Class.Prop" -> {side, count, values}
  const unread = new Map();
  const newSources = new Map();

  const hasWorkspace = (P) => P.roots.some((i) => P.cls[i].name === 'Workspace');
  const isPlace = hasWorkspace(A) && hasWorkspace(B);

  const describe = (P, i) => ({ path: pathOf(P, i), className: P.cls[i].name });

  const flagScript = (item, src, isNew) => {
    for (const f of scanSource(src, isNew)) flags.push({ ...f, path: item.path, className: item.className });
  };

  // ---- Objects on both sides ----
  for (let a = 0; a < A.count; a++) {
    const b = a2b[a];
    if (b === -1) continue;
    if (A.names[a] === 'InsertionHash' && pathOf(A, a)[0] === 'InsertService') continue; // new on every Studio session
    const pa = A.parent[a];
    const pb = B.parent[b];
    const moved = pa === -1 || pb === -1 ? pa !== pb : a2b[pa] !== pb;
    const renamed = pa !== -1 && A.names[a] !== B.names[b]; // services keep their names
    const change = compareObject(A, a, B, b, { a2b, ignored, oneSided, unread });
    if (!moved && !renamed && !change) continue;
    const item = { kind: 'changed', ...describe(B, b), props: change?.props ?? [] };
    if (moved || renamed) item.oldPath = pathOf(A, a);
    if (moved) item.moved = true;
    if (renamed) item.renamed = true;
    if (change?.source) {
      item.source = change.source.view;
      flagScript(item, change.source.text, (n) => change.source.added.has(n));
    }
    items.push(item);
    for (const p of item.props) {
      const s = SETTING_FLAGS[`${item.className}.${p.name}`];
      if (s && p.after === 'true') flags.push({ id: s[0], severity: s[1], path: item.path, className: item.className, line: null, text: `${p.name}: ${p.before} → ${p.after}` });
      if (isScript(item.className) && p.name === 'Disabled' && p.after === 'false') flagScript(item, sourceOf(B, b));
    }
  }

  // ---- Objects on one side ----
  const oneSide = (P, map, kind) => {
    for (let i = 0; i < P.count; i++) {
      if (map[i] !== -1) continue;
      const p = P.parent[i];
      const top = p === -1 || map[p] !== -1;
      const script = isScript(P.cls[i].name);
      if (!top && !script) continue;
      const inside = top ? countInside(P, i, map) : null;
      if (p === -1 && !script && isPlace && inside.total === 0) {
        // Creators cannot add or delete services; these come and go with Studio updates.
        ignored.services.push({ name: P.cls[i].name === 'Instance' ? P.names[i] : P.cls[i].name, kind });
        continue;
      }
      const item = { kind, ...describe(P, i), props: [] };
      if (!top) item.inside = true;
      if (inside?.total) item.contains = inside;
      if (script) {
        const text = sourceOf(P, i);
        const shown = text.replace(/\n$/, '');
        const lines = diffLines(kind === 'added' ? '' : shown, kind === 'added' ? shown : '');
        item.source = { added: kind === 'added' ? lines.length : 0, removed: kind === 'removed' ? lines.length : 0, hunks: hunks(lines) };
        if (kind === 'added') {
          flagScript(item, text);
          if (text.trim()) newSources.set(text, [...(newSources.get(text) ?? []), item]);
        }
      }
      items.push(item);
    }
  };
  oneSide(A, a2b, 'removed');
  oneSide(B, b2a, 'added');

  for (const [text, list] of newSources) {
    if (list.length < 3 || text.trim().length < 40) continue;
    flags.push({ id: 'copies', severity: 'look', path: list[0].path, className: list[0].className, line: null, copies: list.length, text: text.trim().split('\n')[0].slice(0, 200) });
  }

  const byPath = (x, y) => comparePath(x.path, y.path);
  items.sort(byPath);
  flags.sort((x, y) => (x.severity === y.severity ? byPath(x, y) || (x.line ?? 0) - (y.line ?? 0) : x.severity === 'high' ? -1 : 1));

  const count = (f) => items.filter(f).length;
  const alone = (map, kind) => map.reduce((n, v) => n + (v === -1 ? 1 : 0), 0) - ignored.services.filter((x) => x.kind === kind).length;
  return {
    summary: {
      objectsBefore: A.count,
      objectsAfter: B.count,
      added: alone(b2a, 'added'),
      removed: alone(a2b, 'removed'),
      edited: count((x) => x.kind === 'changed' && (x.props.length > 0 || x.source)),
      moved: count((x) => x.moved || x.renamed),
      scripts: count((x) => x.source),
      linesAdded: items.reduce((n, x) => n + (x.source?.added ?? 0), 0),
      linesRemoved: items.reduce((n, x) => n + (x.source?.removed ?? 0), 0),
      matchedById: byId,
    },
    items,
    flags,
    ignored,
    oneSided: [...oneSided.values()].map((e) => ({ ...e, values: [...e.values].slice(0, 5), distinct: e.values.size })),
    unread: [...unread.values()],
    unknownChunks: [...new Set([...A.unknownChunks, ...B.unknownChunks])],
  };
}

function comparePath(x, y) {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return x.length - y.length;
}

/** What an added or removed branch holds, not counting parts that exist on the other side. */
function countInside(P, i, map) {
  const classes = new Map();
  let total = 0;
  const stack = [...(P.children[i] ?? [])];
  while (stack.length) {
    const k = stack.pop();
    if (map[k] !== -1) continue;
    total++;
    classes.set(P.cls[k].name, (classes.get(P.cls[k].name) ?? 0) + 1);
    stack.push(...(P.children[k] ?? []));
  }
  return { total, classes: Object.fromEntries([...classes].sort((a, b) => b[1] - a[1])) };
}

function compareObject(A, a, B, b, ctx) {
  const ca = A.cls[a];
  const cb = B.cls[b];
  const ra = A.row[a];
  const rb = B.row[b];
  const props = [];
  let source = null;

  const isEditorCamera = ca.name === 'Camera' && column(B, b, 'CFrame') && B.parent[b] !== -1 && B.cls[B.parent[b]].name === 'Workspace';

  for (const x of ca.props.values()) {
    if (x.name === 'Name') continue; // shown as a rename
    const y = cb.props.get(x.name);
    if (!y) {
      missing(x, valueAtSafe(x, ra), 'before');
      continue;
    }
    if (x.kind === 'unread' || y.kind === 'unread') {
      noteUnread(x, y);
      continue;
    }
    if (x.kind === 'ref' && y.kind === 'ref') {
      compareRef(x, y);
      continue;
    }
    if (x.name === 'Source') {
      compareSource();
      continue;
    }
    if (IGNORED.has(x.name)) {
      if (x.name !== 'UniqueId' && compareCells(x, ra, y, rb) === 2) ctx.ignored.studioProps++;
      continue;
    }
    // Studio sometimes changes how a text property is stored (plain or shared).
    if (x.kind !== y.kind && !x.stride && !y.stride && x.data[ra] instanceof Uint8Array && y.data[rb] instanceof Uint8Array) {
      if (sameBytes(x.data[ra], y.data[rb])) continue;
    }
    const d = compareCells(x, ra, y, rb);
    if (d === 0) continue;
    if (d === 1) {
      ctx.ignored.rounding++;
      continue;
    }
    if (isEditorCamera && EDITOR_CAMERA.has(x.name)) {
      ctx.ignored.camera++;
      continue;
    }
    const va = valueAt(x, ra);
    const vb = valueAt(y, rb);
    if (x.name === 'AttributesSerialize') compareAttributes(va, vb);
    else if (x.name === 'Tags') compareTags(va, vb);
    else push(x.name, show(x.kind, va, ca.name, x.name), show(y.kind, vb, cb.name, x.name), swatch(x.kind, va), swatch(y.kind, vb));
  }
  for (const y of cb.props.values()) if (!ca.props.has(y.name) && y.name !== 'Name') missing(y, valueAtSafe(y, rb), 'after');

  if (!props.length && !source) return null;
  props.sort((x, y) => (x.name < y.name ? -1 : 1));
  return { props, source };

  function push(name, before, after, swatchBefore, swatchAfter) {
    const p = { name: propLabel(name), before, after };
    // Two values can round to the same text; say so instead of showing "1 to 1".
    if (before === after) p.sameText = true;
    if (swatchBefore) p.swatch = [swatchBefore, swatchAfter];
    props.push(p);
  }

  function valueAtSafe(col, row) {
    return col.kind === 'unread' ? null : valueAt(col, row);
  }

  function missing(col, v, side) {
    if (IGNORED.has(col.name)) return;
    if (NEVER_SKIP.has(col.name) && v !== null) {
      if (isEmpty(v)) return;
      const none = new Uint8Array(0);
      if (col.name === 'Source') compareSource();
      else if (col.name === 'AttributesSerialize') compareAttributes(side === 'before' ? v : none, side === 'after' ? v : none);
      else if (col.name === 'Tags') compareTags(side === 'before' ? v : none, side === 'after' ? v : none);
      else {
        const text = show(col.kind, v, ca.name, col.name);
        push(col.name, side === 'before' ? text : 'not set', side === 'after' ? text : 'not set');
      }
      return;
    }
    const key = `${ca.name}.${col.name}`;
    let e = ctx.oneSided.get(key);
    if (!e) ctx.oneSided.set(key, (e = { className: ca.name, name: propLabel(col.name), side, count: 0, values: new Set() }));
    e.count++;
    e.values.add(v === null ? '?' : col.kind === 'ref' ? '(object)' : show(col.kind, v, ca.name, col.name));
  }

  function noteUnread(x, y) {
    const key = `${ca.name}.${x.name}`;
    if (ctx.unread.has(key)) return;
    const same = x.kind === 'unread' && y.kind === 'unread' && x.type === y.type && sameBytes(x.data, y.data);
    ctx.unread.set(key, { className: ca.name, name: propLabel(x.name), same });
  }

  function compareRef(x, y) {
    const ia = x.data[ra];
    const ib = y.data[rb];
    if (ia === -1 && ib === -1) return;
    if (ia !== -1 && ib !== -1 && ctx.a2b[ia] === ib) return;
    if (isEditorCamera) return;
    push(x.name, ia === -1 ? 'none' : pathOf(A, ia).join('.'), ib === -1 ? 'none' : pathOf(B, ib).join('.'));
  }

  function compareSource() {
    const sa = sourceOf(A, a);
    const sb = sourceOf(B, b);
    if (sa === sb) return;
    const lines = diffLines(sa, sb);
    const hs = hunks(lines);
    const added = new Set();
    let removed = 0;
    let no = 1;
    for (const [tag] of lines) {
      if (tag === '-') removed++;
      else {
        if (tag === '+') added.add(no);
        no++;
      }
    }
    source = { text: sb, added, view: { added: added.size, removed, hunks: hs } };
  }

  function compareAttributes(va, vb) {
    const ma = decodeAttributes(va);
    const mb = decodeAttributes(vb);
    if (!ma || !mb) {
      push('Attributes', show('string', va), show('string', vb));
      return;
    }
    for (const name of new Set([...ma.keys(), ...mb.keys()])) {
      const p = ma.get(name);
      const q = mb.get(name);
      if (p && q && p.kind === q.kind) {
        const d = compareValues(p.kind, p.value, q.value);
        if (d === 1) ctx.ignored.rounding++;
        if (d < 2) continue;
      }
      const text = (e) => (e ? show(e.kind, e.value) : 'not set');
      const item = { name: `Attribute ${name}`, before: text(p), after: text(q) };
      if (item.before === item.after) item.sameText = true;
      props.push(item);
    }
  }

  function compareTags(va, vb) {
    const ta = tagList(va);
    const tb = tagList(vb);
    const gone = [...ta].filter((t) => !tb.has(t));
    const fresh = [...tb].filter((t) => !ta.has(t));
    if (gone.length || fresh.length) props.push({ name: 'Tags', before: [...ta].join(', ') || 'none', after: [...tb].join(', ') || 'none' });
  }
}
