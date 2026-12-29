// Line diff for scripts. Anchors on lines that occur once on both sides, then
// runs Myers inside the gaps, so a large rewritten script stays fast.

const MAX_EDITS = 1500;

/** Returns [[tag, text]] with tag ' ', '-' or '+'. */
export function diffLines(aText, bText) {
  const a = aText === '' ? [] : aText.split('\n');
  const b = bText === '' ? [] : bText.split('\n');
  const out = [];
  const gap = (a0, a1, b0, b1, depth) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
      out.push([' ', a[a0]]);
      a0++;
      b0++;
    }
    let tail = 0;
    while (a0 < a1 - tail && b0 < b1 - tail && a[a1 - 1 - tail] === b[b1 - 1 - tail]) tail++;
    const ea = a1 - tail;
    const eb = b1 - tail;
    if (a0 < ea && b0 < eb) {
      const anchors = depth < 40 ? findAnchors(a, a0, ea, b, b0, eb) : [];
      if (anchors.length) {
        let pa = a0;
        let pb = b0;
        for (const [x, y] of anchors) {
          gap(pa, x, pb, y, depth + 1);
          out.push([' ', a[x]]);
          pa = x + 1;
          pb = y + 1;
        }
        gap(pa, ea, pb, eb, depth + 1);
      } else {
        myers(a, a0, ea, b, b0, eb, out);
      }
    } else {
      for (let i = a0; i < ea; i++) out.push(['-', a[i]]);
      for (let i = b0; i < eb; i++) out.push(['+', b[i]]);
    }
    for (let i = ea; i < a1; i++) out.push([' ', a[i]]);
  };
  gap(0, a.length, 0, b.length, 0);
  return out;
}

/** Lines that appear exactly once on each side, reduced to a run that rises on both. */
function findAnchors(a, a0, a1, b, b0, b1) {
  const seen = new Map();
  for (let i = a0; i < a1; i++) {
    const e = seen.get(a[i]);
    if (e) e.na++;
    else seen.set(a[i], { na: 1, nb: 0, i, j: -1 });
  }
  for (let j = b0; j < b1; j++) {
    const e = seen.get(b[j]);
    if (e) {
      e.nb++;
      e.j = j;
    }
  }
  const pairs = [];
  for (const e of seen.values()) if (e.na === 1 && e.nb === 1) pairs.push([e.i, e.j]);
  // Longest increasing run by the second index (patience sorting).
  const tails = [];
  const prev = new Array(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1];
    tails[lo] = k;
  });
  const run = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k !== -1; k = prev[k]) run.push(pairs[k]);
  return run.reverse();
}

function myers(a, a0, a1, b, b0, b1, out) {
  const n = a1 - a0;
  const m = b1 - b0;
  const max = Math.min(n + m, MAX_EDITS);
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace = [];
  let done = false;
  for (let d = 0; d <= max && !done; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      while (x < n && x - k < m && a[a0 + x] === b[b0 + x - k]) x++;
      v[off + k] = x;
      if (x >= n && x - k >= m) {
        done = true;
        break;
      }
    }
  }
  if (!done) {
    // Too different to be worth aligning: show it as replaced.
    for (let i = a0; i < a1; i++) out.push(['-', a[i]]);
    for (let i = b0; i < b1; i++) out.push(['+', b[i]]);
    return;
  }
  const back = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const t = trace[d];
    const at = (k) => t[k + d + 1];
    const k = x - y;
    const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(pk);
    const py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) back.push([' ', a[a0 + --x], y--]);
    if (d > 0) {
      if (x === px) back.push(['+', b[b0 + --y]]);
      else back.push(['-', a[a0 + --x]]);
    }
  }
  for (let i = back.length - 1; i >= 0; i--) out.push([back[i][0], back[i][1]]);
}

/** Groups a line diff into hunks with some unchanged lines around each change. */
export function hunks(lines, context = 3) {
  const out = [];
  let cur = null;
  let oldNo = 1;
  let newNo = 1;
  let quiet = 0;
  const before = [];
  for (const [tag, text] of lines) {
    const row = { tag, text, oldNo: tag === '+' ? null : oldNo, newNo: tag === '-' ? null : newNo };
    if (tag !== '+') oldNo++;
    if (tag !== '-') newNo++;
    if (tag === ' ') {
      if (cur) {
        cur.push(row);
        if (++quiet > context * 2) {
          before.push(...cur.splice(cur.length - context - 1).slice(1));
          cur = null;
        }
      } else {
        before.push(row);
        if (before.length > context) before.shift();
      }
      continue;
    }
    if (!cur) {
      cur = before.splice(0);
      out.push(cur);
    }
    cur.push(row);
    quiet = 0;
  }
  if (cur && quiet > context) cur.length -= quiet - context;
  return out;
}
