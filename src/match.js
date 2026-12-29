// Decides which object in the old file is which object in the new one.
//
// 1. Studio gives objects a UniqueId. Same id and class on both sides: same object,
//    wherever it moved and whatever it is called now.
// 2. Everything else is paired from the top of the tree down by class and name.
//    When several siblings share a name, identical content is paired first, then
//    the closest properties.
// 3. What is still alone on both sides but identical is an object that moved.
import { compareCells } from './values.js';
import { isScript, sourceOf } from './binary.js';
import { IGNORED } from './rules.js';

const NO_ID = '0'.repeat(32);
const MAX_PAIR_SCORES = 200_000;

export function matchPlaces(A, B) {
  const a2b = new Int32Array(A.count).fill(-1);
  const b2a = new Int32Array(B.count).fill(-1);
  const pair = (a, b) => {
    a2b[a] = b;
    b2a[b] = a;
  };
  const byId = pairByUniqueId(A, B, pair);

  const ha = new Hasher(A);
  const hb = new Hasher(B);
  const down = (queue) => {
    while (queue.length) {
      const [pa, pb] = queue.pop();
      const ka = (pa === -1 ? A.roots : A.children[pa]) ?? [];
      const kb = (pb === -1 ? B.roots : B.children[pb]) ?? [];
      pairSiblings(A, B, ka.filter((k) => a2b[k] === -1), kb.filter((k) => b2a[k] === -1), ha, hb, pair);
      for (const k of ka) if (a2b[k] !== -1) queue.push([k, a2b[k]]);
    }
  };
  down([[-1, -1]]);
  // Objects paired by id under a removed parent were not reached from the top.
  for (let a = 0; a < A.count; a++) if (a2b[a] !== -1 && A.parent[a] !== -1 && a2b[A.parent[a]] === -1) down([[a, a2b[a]]]);
  pairMoved(A, B, a2b, b2a, ha, hb, pair, down);
  return { a2b, b2a, byId };
}

function pairByUniqueId(A, B, pair) {
  const collect = (P) => {
    const m = new Map();
    for (const c of P.classes) {
      const col = c.props.get('UniqueId');
      if (col?.kind !== 'text') continue;
      for (let i = 0; i < c.count; i++) {
        const id = col.data[i];
        if (id === NO_ID) continue;
        m.set(id, m.has(id) ? -1 : c.members[i]); // an id used twice identifies nothing
      }
    }
    return m;
  };
  const ma = collect(A);
  const mb = collect(B);
  let n = 0;
  for (const [id, a] of ma) {
    const b = mb.get(id);
    if (a === -1 || b === undefined || b === -1 || A.cls[a].name !== B.cls[b].name) continue;
    pair(a, b);
    n++;
  }
  return n;
}

const group = (P, list, key) => {
  const m = new Map();
  for (const k of list) {
    const id = key(P, k);
    const g = m.get(id);
    if (g) g.push(k);
    else m.set(id, [k]);
  }
  return m;
};

function pairSiblings(A, B, as, bs, ha, hb, pair) {
  if (!as.length || !bs.length) return;
  const restA = [];
  const gb = group(B, bs, (P, k) => (P.cls[k].service ? P.cls[k].name : `${P.cls[k].name}\0${P.names[k]}`));
  const usedB = new Set();
  const take = (a, b) => {
    pair(a, b);
    usedB.add(b);
  };
  for (const [key, la] of group(A, as, (P, k) => (P.cls[k].service ? P.cls[k].name : `${P.cls[k].name}\0${P.names[k]}`))) {
    const lb = gb.get(key);
    if (!lb) {
      restA.push(...la);
      continue;
    }
    if (la.length === 1 && lb.length === 1) {
      take(la[0], lb[0]);
      continue;
    }
    const [ra, rb] = pairIdentical(la, lb, (k) => ha.tree(k), (k) => hb.tree(k), take);
    pairClosest(A, B, ra, rb, take);
    restA.push(...ra.filter((k) => !ra.taken?.has(k)));
  }
  // Renamed in place: same parent, same class, same content under another name.
  const restB = bs.filter((k) => !usedB.has(k));
  if (restA.length && restB.length) {
    pairUnique(restA, restB, (k) => ha.tree(k, true), (k) => hb.tree(k, true), (a, b) => {
      if (worthTracking(A, a, ha)) take(a, b);
    });
  }
}

/** Pairs equal hashes in order. Returns what is left on each side. */
function pairIdentical(la, lb, fa, fb, take) {
  const m = new Map();
  for (const b of lb) {
    const h = fb(b);
    if (m.has(h)) m.get(h).push(b);
    else m.set(h, [b]);
  }
  for (const l of m.values()) l.reverse();
  const ra = [];
  const gone = new Set();
  for (const a of la) {
    const b = m.get(fa(a))?.pop();
    if (b === undefined) ra.push(a);
    else {
      take(a, b);
      gone.add(b);
    }
  }
  return [ra, lb.filter((b) => !gone.has(b))];
}

/** Pairs only when the content occurs once on each side. */
function pairUnique(la, lb, fa, fb, take) {
  const count = (l, f) => {
    const m = new Map();
    for (const k of l) {
      const h = f(k);
      m.set(h, m.has(h) ? -1 : k);
    }
    return m;
  };
  const mb = count(lb, fb);
  for (const [h, a] of count(la, fa)) {
    const b = mb.get(h);
    if (a !== -1 && b !== undefined && b !== -1) take(a, b);
  }
}

function pairClosest(A, B, la, lb, take) {
  if (!la.length || !lb.length) return;
  la.taken = new Set();
  const go = (a, b) => {
    take(a, b);
    la.taken.add(a);
  };
  if (la.length * lb.length > MAX_PAIR_SCORES) {
    for (let i = 0; i < Math.min(la.length, lb.length); i++) go(la[i], lb[i]);
    return;
  }
  const scores = [];
  const cols = [...A.cls[la[0]].props.values()].filter((c) => !IGNORED.has(c.name) && c.kind !== 'unread' && c.kind !== 'ref')
    .map((c) => [c, B.cls[lb[0]].props.get(c.name)]).filter(([, d]) => d && d.kind !== 'unread');
  la.forEach((a, i) => lb.forEach((b, j) => {
    let s = 0;
    for (const [c, d] of cols) if (compareCells(c, A.row[a], d, B.row[b]) < 2) s++;
    // Ties go to objects at the same place in the list.
    scores.push([s - Math.abs(i - j) / (la.length + lb.length), a, b]);
  }));
  scores.sort((x, y) => y[0] - x[0]);
  const doneB = new Set();
  for (const [, a, b] of scores) {
    if (la.taken.has(a) || doneB.has(b)) continue;
    go(a, b);
    doneB.add(b);
  }
}

/** A bare folder looks like every other bare folder, so do not claim it "moved". */
function worthTracking(P, k, h) {
  if (h.size(k) > 1) return true;
  if (isScript(P.cls[k].name)) return sourceOf(P, k).trim().length >= 40;
  return P.cls[k].props.has('CFrame') || P.cls[k].props.has('Size');
}

function pairMoved(A, B, a2b, b2a, ha, hb, pair, down) {
  const alone = (P, map) => {
    const out = [];
    for (let k = 0; k < P.count; k++) if (map[k] === -1) out.push(k);
    return out;
  };
  let la = alone(A, a2b);
  let lb = alone(B, b2a);
  if (!la.length || !lb.length) return;
  // Bigger pieces first, so a moved model is one move and not one per part.
  const bySize = (h) => (x, y) => h.size(y) - h.size(x);
  la.sort(bySize(ha));
  lb.sort(bySize(hb));
  const claim = (keepName) => {
    const found = [];
    pairUnique(la, lb, (k) => ha.tree(k, keepName), (k) => hb.tree(k, keepName), (a, b) => found.push([a, b]));
    for (const [a, b] of found) {
      if (a2b[a] !== -1 || b2a[b] !== -1 || !worthTracking(A, a, ha)) continue;
      pair(a, b);
      down([[a, b]]);
    }
    la = la.filter((k) => a2b[k] === -1);
    lb = lb.filter((k) => b2a[k] === -1);
  };
  claim(false);
  claim(true);
}

/** Content hashes of an object and everything under it. Ids and references are left out. */
class Hasher {
  constructor(P) {
    this.P = P;
    this.own = new Map();
    this.memo = [new Map(), new Map()];
    this.sizes = null;
    this.cols = new Map();
  }
  columns(cls) {
    let c = this.cols.get(cls);
    if (!c) {
      c = [...cls.props.values()].filter((p) => !IGNORED.has(p.name) && p.name !== 'Name' && p.kind !== 'ref' && p.kind !== 'unread')
        .sort((x, y) => (x.name < y.name ? -1 : 1));
      this.cols.set(cls, c);
    }
    return c;
  }
  self(k) {
    let h = this.own.get(k);
    if (h !== undefined) return h;
    const { P } = this;
    const m = new Mix();
    m.text(P.cls[k].name);
    for (const c of this.columns(P.cls[k])) {
      m.text(c.name);
      m.value(c, P.row[k]);
    }
    h = m.done();
    this.own.set(k, h);
    return h;
  }
  tree(k, dropName = false) {
    const memo = this.memo[dropName ? 1 : 0];
    if (memo.has(k)) return memo.get(k);
    const { P } = this;
    // Walk without recursion: trees can be deep enough to overflow the stack.
    const order = [];
    const stack = [k];
    while (stack.length) {
      const x = stack.pop();
      order.push(x);
      for (const c of P.children[x] ?? []) if (!this.memo[0].has(c)) stack.push(c);
    }
    for (let i = order.length - 1; i >= 0; i--) {
      const x = order[i];
      const m = new Mix();
      m.text(this.self(x));
      if (!(x === k && dropName)) m.text(P.names[x]);
      // Studio may store siblings in another order, which is not a change.
      for (const h of (P.children[x] ?? []).map((c) => this.memo[0].get(c)).sort()) m.text(h);
      (x === k ? memo : this.memo[0]).set(x, m.done());
    }
    return memo.get(k);
  }
  size(k) {
    if (!this.sizes) {
      const { P } = this;
      this.sizes = new Int32Array(P.count).fill(1);
      const order = [];
      const stack = [...P.roots];
      while (stack.length) {
        const x = stack.pop();
        order.push(x);
        for (const c of P.children[x] ?? []) stack.push(c);
      }
      for (let i = order.length - 1; i >= 0; i--) if (P.parent[order[i]] !== -1) this.sizes[P.parent[order[i]]] += this.sizes[order[i]];
    }
    return this.sizes[k];
  }
}

const F = new Float64Array(1);
const W = new Uint32Array(F.buffer);

/** Two 32-bit streams (cyrb53 style). Good enough to tell contents apart, not a security hash. */
class Mix {
  constructor() {
    this.a = 0xdeadbeef;
    this.b = 0x41c6ce57;
  }
  word(v) {
    this.a = Math.imul(this.a ^ v, 2654435761);
    this.a = (this.a << 13) | (this.a >>> 19);
    this.b = Math.imul(this.b ^ v, 1597334677);
    this.b = (this.b << 17) | (this.b >>> 15);
  }
  text(s) {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
  }
  bytes(b) {
    this.word(b.length);
    for (let i = 0; i < b.length; i++) this.word(b[i]);
  }
  float(v) {
    F[0] = v === 0 ? 0 : v; // -0 and 0 are the same place
    this.word(W[0]);
    this.word(W[1]);
  }
  value(col, row) {
    if (col.stride) {
      for (let i = row * col.stride, e = i + col.stride; i < e; i++) this.float(Number(col.data[i]));
    } else {
      const v = col.data[row];
      if (typeof v === 'string') this.text(v);
      else if (v instanceof Uint8Array) this.bytes(v);
      else if (v.entries instanceof Map) {
        this.text(v.bundle);
        for (const [k, d] of v.entries) {
          this.text(k);
          this.bytes(d);
        }
      } else for (const x of v) this.float(x);
    }
  }
  done() {
    const a = Math.imul(this.a ^ (this.a >>> 16), 2246822507) ^ Math.imul(this.b ^ (this.b >>> 13), 3266489909);
    const b = Math.imul(this.b ^ (this.b >>> 16), 2246822507) ^ Math.imul(this.a ^ (this.a >>> 13), 3266489909);
    return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
  }
}
