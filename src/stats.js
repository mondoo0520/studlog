// A test report that is safe to pass on from a private game.
//
// Everything here is built up from numbers, Roblox's own class and property
// names, and fixed codes. Nothing is copied from the comparison and then
// trimmed, so a new field elsewhere cannot leak in by accident. Never put
// these in: script text, object names, paths, property values, attribute or
// tag names, file names.
import { parsePlace } from './binary.js';
import { diffPlaces } from './diff.js';
import { version } from './version.js';

/** Class and property names are identifiers. Anything else is not one of Roblox's names. */
const word = (s) => (/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(s) ? s : '(other)');
const NO_ID = /^0*$/;

const ERROR_CODES = new Set(['xml', 'not-a-place', 'damaged', 'version']);

function tally(entries) {
  const m = new Map();
  for (const [key, n = 1] of entries) m.set(key, (m.get(key) ?? 0) + n);
  return Object.fromEntries([...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
}

const top = (counts, n) => {
  const all = Object.entries(counts);
  const out = Object.fromEntries(all.slice(0, n));
  if (all.length > n) out['(more)'] = all.length - n;
  return out;
};

function describePlace(P, bytes, ms) {
  let withId = 0;
  const unread = [];
  const missingName = P.classes.filter((c) => !c.props.has('Name')).length;
  for (const c of P.classes) {
    const id = c.props.get('UniqueId');
    if (id?.kind === 'text') for (const v of id.data) if (!NO_ID.test(v)) withId++;
    for (const p of c.props.values()) if (p.kind === 'unread') unread.push([`${word(c.name)}.${word(p.name)} type ${p.type}`, 1]);
  }
  return {
    bytes: bytes.length,
    readMs: Math.round(ms),
    objects: P.count,
    classes: P.classes.length,
    scripts: P.cls.filter((c) => /^(?:Local|Module)?Script$/.test(c.name)).length,
    objectsWithUniqueId: withId,
    classesWithoutName: missingName,
    unreadProperties: tally(unread),
    unknownChunks: P.unknownChunks.length,
  };
}

const propWord = (name) => (name.startsWith('Attribute ') || name === 'Attributes' ? '(attribute)' : word(name));

function describeDiff(d, ms) {
  const s = d.summary;
  const of = (kind) => tally(d.items.filter((i) => i.kind === kind).map((i) => [word(i.className)]));
  return {
    compareMs: Math.round(ms),
    added: s.added, removed: s.removed, edited: s.edited, movedOrRenamed: s.moved,
    moved: d.items.filter((i) => i.moved).length,
    renamed: d.items.filter((i) => i.renamed).length,
    scriptsListed: s.scripts, linesAdded: s.linesAdded, linesRemoved: s.linesRemoved,
    matchedByUniqueId: s.matchedById,
    rows: d.items.length,
    addedClasses: top(of('added'), 40),
    removedClasses: top(of('removed'), 40),
    changedClasses: top(of('changed'), 40),
    changedProperties: top(tally(d.items.flatMap((i) => i.props.map((p) => [`${word(i.className)}.${propWord(p.name)}`]))), 60),
    valuesThatLookEqual: d.items.reduce((n, i) => n + i.props.filter((p) => p.sameText).length, 0),
    readFirst: tally(d.flags.map((f) => [`${f.severity} ${f.id}`])),
    leftOut: {
      editorCamera: d.ignored.camera, rounding: d.ignored.rounding, studioBookkeeping: d.ignored.studioProps, services: d.ignored.services.length,
      propertiesInOneFileOnly: d.oneSided.length,
      withDifferentValues: top(tally(d.oneSided.filter((e) => e.distinct > 1).map((e) => [`${word(e.className)}.${propWord(e.name)} ${e.side}`, e.count])), 40),
      unread: d.unread.length,
    },
  };
}

/** What went wrong, without the message: messages may quote the file, and stack paths hold user names. */
export function describeError(e) {
  const known = ERROR_CODES.has(e?.code);
  if (known && e.code !== 'damaged') return { code: e.code };
  const places = String((e?.cause ?? e)?.stack ?? '').split('\n').slice(1, 7).map((l) => {
    const fn = /at (?:async )?([\w$.<>]+) \(/.exec(l)?.[1] ?? '?';
    const pos = /:(\d+:\d+)\)?$/.exec(l)?.[1] ?? '?';
    return `${fn} ${pos}`;
  });
  return { code: known ? e.code : 'crash', type: word(String((e?.cause ?? e)?.name)), at: places };
}

/** files: one or two byte arrays. A single file is compared with itself, which must find nothing. */
export function makeStats(files) {
  const out = { studlog: version, node: globalThis.process?.version ?? null, mode: files.length === 1 ? 'one file against itself' : 'two files', files: [], comparison: null, error: null };
  let step = 'read';
  try {
    const places = files.map((bytes, i) => {
      step = `read file ${i + 1}`;
      const t = performance.now();
      const P = parsePlace(bytes);
      out.files.push(describePlace(P, bytes, performance.now() - t));
      return P;
    });
    step = 'compare';
    const t = performance.now();
    const d = diffPlaces(places[0], places[1] ?? parsePlace(files[0]));
    out.comparison = describeDiff(d, performance.now() - t);
  } catch (e) {
    out.error = { step, ...describeError(e) };
  }
  out.memoryMB = globalThis.process ? Math.round(process.memoryUsage().rss / 1e6) : null;
  return out;
}
