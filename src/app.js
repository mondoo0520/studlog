import { comparePlaces } from './diff.js';
import { flagText, languages } from './i18n.js';
import { classList, leftOut, pathText, toMarkdown } from './report.js';

const PAGE = 150;
const MAX_CODE_ROWS = 1500;
const $ = (id) => document.getElementById(id);

/** Builds an element. Text always goes in as text, never as markup: file contents are not ours. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

const state = { files: { before: null, after: null }, result: null, error: null, busy: false, filter: 'all', query: '', shown: PAGE, lang: 'en' };
let t = languages.en;

// ---- Comparing ----

let worker = null;
let job = 0;

function runInWorker(before, after) {
  return new Promise((resolve, reject) => {
    try {
      worker ??= new Worker(URL.createObjectURL(new Blob([window.STUDLOG_WORKER], { type: 'text/javascript' })));
    } catch (e) {
      reject(e);
      return;
    }
    const id = ++job;
    worker.onmessage = ({ data }) => data.id === id && resolve(data);
    worker.onerror = (e) => {
      e.preventDefault();
      worker = null;
      reject(new Error('worker'));
    };
    worker.postMessage({ id, before, after });
  });
}

let run = 0;
async function compare() {
  const { before, after } = state.files;
  if (!before || !after) return;
  const mine = ++run;
  Object.assign(state, { busy: true, result: null, error: null, filter: 'all', query: '', shown: PAGE });
  render();
  let answer;
  try {
    answer = await runInWorker(before.data, after.data);
  } catch {
    // Some browsers refuse workers in a page opened from disk. Do it here instead.
    await new Promise((r) => setTimeout(r, 30));
    try {
      answer = { result: comparePlaces(new Uint8Array(before.data), new Uint8Array(after.data)) };
    } catch (e) {
      answer = { error: e.code ?? 'unknown' };
    }
  }
  if (mine !== run) return;
  Object.assign(state, { busy: false, result: answer.result ?? null, error: answer.error ?? null });
  render();
}

async function choose(side, file) {
  if (!file) return;
  const data = await file.arrayBuffer();
  state.files[side] = { name: file.name, data };
  Object.assign(state, { result: null, error: null });
  render();
  compare();
}

// ---- Drawing ----

function render() {
  t = languages[state.lang];
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
  $('swap').title = t.swap;
  $('swap').setAttribute('aria-label', t.swap);
  for (const l of ['en', 'ko']) $(`lang-${l}`).setAttribute('aria-pressed', String(l === state.lang));
  $('how').querySelector('ol').replaceChildren(...t.how.map((s) => h('li', {}, s)));

  for (const side of ['before', 'after']) {
    const plate = $(`plate-${side}`);
    const f = state.files[side];
    plate.querySelector('.file').textContent = f ? f.name : t.drop;
    const s = state.result?.summary;
    plate.querySelector('small').textContent = s ? t.objects((side === 'before' ? s.objectsBefore : s.objectsAfter).toLocaleString()) : '';
  }
  const status = $('status');
  status.className = state.error ? 'bad' : '';
  status.textContent = state.busy ? t.working : state.error ? t.errors[state.error] ?? t.errors.unknown : state.result && !state.result.items.length ? `${t.none} ${t.noneNote}` : '';
  $('result').replaceChildren(...(state.result ? drawResult(state.result) : []));
}

const FILTERS = {
  all: () => true,
  scripts: (i) => !!i.source,
  added: (i) => i.kind === 'added',
  removed: (i) => i.kind === 'removed',
  moved: (i) => i.moved || i.renamed,
  props: (i) => i.props.length > 0,
};
const FILTER_LABEL = { all: 'filterAll', scripts: 'filterScripts', added: 'filterAdded', removed: 'filterRemoved', moved: 'filterMoved', props: 'filterProps' };

function drawResult(d) {
  const out = [];
  if (d.items.length) {
    out.push(drawSummary(d));
    if (d.flags.length) out.push(drawFlags(d));
    out.push(drawBar(d), h('div', { id: 'list' }, drawList(d)));
  }
  const rest = leftOut(d, t);
  out.push(h('details', { class: 'rest', open: !d.items.length }, h('summary', {}, t.leftOut), h('ul', {}, rest.length
    ? rest.map((r) => h('li', {}, r.text, r.list && h('ul', {}, r.list.map((l) => h('li', {}, l)))))
    : h('li', {}, t.outNothing))));
  return out;
}

function drawSummary(d) {
  const s = d.summary;
  const fig = (label, n, extra) => h('div', {}, h('dt', {}, label), h('dd', {}, n.toLocaleString(), extra));
  const copy = h('button', { type: 'button', id: 'copy', onclick: async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown(d, t));
      copy.textContent = t.copied;
    } catch {
      copy.textContent = t.copyFail;
    }
    setTimeout(() => { copy.textContent = t.copy; }, 2500);
  } }, t.copy);
  return h('section', { class: 'sum' }, h('dl', {},
    fig(t.filterScripts, s.scripts, s.scripts ? h('small', { class: 'count' }, ' ', h('span', { class: 'p' }, `+${s.linesAdded}`), ' ', h('span', { class: 'm' }, `−${s.linesRemoved}`)) : null),
    fig(t.filterAdded, s.added), fig(t.filterRemoved, s.removed), fig(t.kind.changed, s.edited), fig(t.filterMoved, s.moved)), copy);
}

function drawFlags(d) {
  const box = h('section', { class: 'first' });
  const draw = (n) => {
    box.replaceChildren(h('h2', {}, t.readFirst), h('p', {}, t.readFirstNote), h('ul', {}, d.flags.slice(0, n).map((f) => h('li', { class: f.severity },
      h('b', {}, flagText(t, f)),
      h('button', { type: 'button', class: 'go', onclick: () => jumpTo(d, f) }, `${pathText(f.path)}${f.line ? `, ${t.line(f.line)}` : ''}`),
      h('code', {}, f.text)))));
    if (d.flags.length > n) box.append(h('button', { type: 'button', class: 'more', onclick: () => draw(n + 50) }, t.showMore(d.flags.length - n)));
  };
  draw(6);
  return box;
}

function jumpTo(d, flag) {
  const key = JSON.stringify(flag.path);
  const index = d.items.findIndex((i) => JSON.stringify(i.path) === key && i.kind !== 'removed');
  if (index === -1) return;
  Object.assign(state, { filter: 'all', query: '', shown: Math.max(PAGE, index + 20) });
  $('q').value = '';
  refreshList(d);
  const el = $(`item-${index}`);
  if (el.tagName === 'DETAILS') el.open = true;
  el.scrollIntoView({ block: 'start' });
  (el.querySelector('summary') ?? el).focus?.();
}

function drawBar(d) {
  const bar = h('div', { class: 'bar' });
  for (const [k, f] of Object.entries(FILTERS)) {
    const n = d.items.filter(f).length;
    if (!n) continue;
    bar.append(h('button', { type: 'button', 'data-filter': k, 'aria-pressed': String(state.filter === k), onclick: () => {
      Object.assign(state, { filter: k, shown: PAGE });
      refreshList(d);
    } }, t[FILTER_LABEL[k]], h('i', {}, n.toLocaleString())));
  }
  bar.append(h('input', { id: 'q', type: 'search', placeholder: t.search, 'aria-label': t.search, value: state.query, oninput: (e) => {
    Object.assign(state, { query: e.target.value, shown: PAGE });
    refreshList(d);
  } }));
  return bar;
}

function refreshList(d) {
  for (const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === state.filter));
  $('list').replaceChildren(...drawList(d));
}

function drawList(d) {
  const q = state.query.trim().toLowerCase();
  const hit = (i) => !q || pathText(i.path).toLowerCase().includes(q) || i.className.toLowerCase().includes(q) || i.props.some((p) => p.name.toLowerCase().includes(q));
  const found = [];
  d.items.forEach((item, index) => {
    if (FILTERS[state.filter](item) && hit(item)) found.push([item, index]);
  });
  if (!found.length) return [h('p', {}, t.noHits)];
  const out = [];
  let group = null;
  for (const [item, index] of found.slice(0, state.shown)) {
    if (item.path[0] !== group) {
      group = item.path[0];
      out.push(h('h2', { class: 'group' }, group));
    }
    out.push(drawItem(item, index));
  }
  if (found.length > state.shown) {
    const n = Math.min(PAGE, found.length - state.shown);
    out.push(h('button', { type: 'button', class: 'more', onclick: () => {
      state.shown += PAGE;
      refreshList(d);
    } }, t.showMore(n)));
  }
  return out;
}

/** One or two short values fit on the row itself, so nobody has to open it. */
function brief(p, count) {
  const full = `${p.name}: ${p.before} → ${p.after}`;
  return count <= 2 && full.length <= 60 && !p.sameText ? full : p.name;
}

function drawItem(item, index) {
  const parents = item.path.slice(1, -1);
  const notes = [];
  if (item.moved || item.renamed) notes.push([item.moved && t.moved, item.renamed && t.renamed].filter(Boolean).join(', '), t.movedFrom(pathText(item.oldPath)));
  if (item.contains) notes.push(t.contains(item.contains.total, classList(item.contains.classes)));
  if (item.inside) notes.push(t.inside);
  if (item.props.length) notes.push(item.props.slice(0, 4).map((p) => brief(p, item.props.length)).join(', ') + (item.props.length > 4 ? ', …' : ''));
  const mark = item.kind === 'added' ? '+' : item.kind === 'removed' ? '−' : item.moved ? '→' : '~';
  const head = [
    h('span', { class: 'mark', role: 'img', 'aria-label': t.kind[item.kind] }, mark),
    h('span', { class: 'path' }, parents.length > 0 && h('span', { class: 'dim' }, `${pathText(parents)}.`), h('b', {}, item.path.at(-1) || '""'), h('span', { class: 'cls' }, item.className)),
    h('span', { class: 'count' }, item.source && [item.source.added > 0 && h('span', { class: 'p' }, `+${item.source.added}`), ' ', item.source.removed > 0 && h('span', { class: 'm' }, `−${item.source.removed}`)]),
    notes.length > 0 && h('span', { class: 'note' }, notes.join(' · ')),
  ];
  const cls = `item ${item.kind}`;
  if (!item.props.length && !item.source) return h('div', { class: `${cls} flat`, id: `item-${index}`, tabindex: '-1' }, head);
  const box = h('details', { class: cls, id: `item-${index}` }, h('summary', {}, head));
  // Filled on first opening: a place can have thousands of these.
  box.addEventListener('toggle', () => {
    if (!box.open || box.querySelector('.body')) return;
    box.append(h('div', { class: 'body' }, item.props.length > 0 && drawProps(item.props), item.source && drawCode(item.source)));
  });
  return box;
}

function drawProps(props) {
  const cell = (p, side, i) => h('td', { 'data-l': side === 'before' ? t.was : t.now }, p.swatch?.[i] && h('span', { class: 'dot', style: `background:${p.swatch[i]}` }), p[side]);
  return h('table', { class: 'props' },
    h('thead', {}, h('tr', {}, h('th', {}, t.property), h('th', {}, t.was), h('th', {}, t.now))),
    h('tbody', {}, props.map((p) => h('tr', {}, h('td', {}, p.name), cell(p, 'before', 0), p.sameText ? h('td', { 'data-l': t.now }, t.sameText) : cell(p, 'after', 1)))));
}

/** Long runs of blanks are a way to hide code off screen. Fold them so the rest stays in view. */
function codeText(text) {
  return text.split(/([ \t]{40,})/).map((part, i) => (i % 2 ? h('mark', {}, t.blanks(part.length)) : part));
}

function drawCode(source) {
  if (!source.hunks.length) return h('p', {}, t.emptyScript);
  const body = h('tbody');
  let left = MAX_CODE_ROWS;
  let hidden = 0;
  source.hunks.forEach((rows, i) => {
    if (i && left > 0) body.append(h('tr', { class: 's' }, h('td', { colspan: '4' })));
    for (const r of rows) {
      if (left-- <= 0) {
        if (r.tag !== ' ') hidden++;
        continue;
      }
      body.append(h('tr', { class: r.tag === '+' ? 'a' : r.tag === '-' ? 'd' : null },
        h('td', { class: 'no' }, r.oldNo ?? ''), h('td', { class: 'no' }, r.newNo ?? ''), h('td', {}, `${r.tag === '-' ? '−' : r.tag} `, codeText(r.text))));
    }
  });
  return h('div', {}, h('div', { class: 'code', tabindex: '0' }, h('table', {}, body)), hidden > 0 && h('p', {}, t.longCode(hidden)));
}

// ---- Wiring ----

function setLang(l) {
  state.lang = l;
  try { localStorage.setItem('studlog-lang', l); } catch { /* private windows may refuse */ }
  render();
}

function start() {
  let saved = null;
  try { saved = localStorage.getItem('studlog-lang'); } catch { /* same */ }
  state.lang = languages[saved] ? saved : navigator.language?.startsWith('ko') ? 'ko' : 'en';
  $('lang-en').onclick = () => setLang('en');
  $('lang-ko').onclick = () => setLang('ko');
  for (const side of ['before', 'after']) {
    const plate = $(`plate-${side}`);
    const input = $(`file-${side}`);
    input.onchange = () => {
      choose(side, input.files[0]);
      input.value = ''; // so choosing the same file again after an edit still counts
    };
    plate.ondragover = (e) => { e.preventDefault(); plate.classList.add('over'); };
    plate.ondragleave = () => plate.classList.remove('over');
    plate.ondrop = async (e) => {
      e.preventDefault();
      plate.classList.remove('over');
      const [first, second] = e.dataTransfer.files;
      await choose(side, first);
      if (second) await choose(side === 'before' ? 'after' : 'before', second);
    };
  }
  // A file dropped beside the plates should not make the browser leave the page.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  $('swap').onclick = () => {
    const f = state.files;
    [f.before, f.after] = [f.after, f.before];
    if (f.before && f.after) compare();
    else render();
  };
  $('example').onclick = () => {
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
    const ex = window.STUDLOG_EXAMPLE;
    state.files = { before: { name: ex.beforeName, data: bytes(ex.before) }, after: { name: ex.afterName, data: bytes(ex.after) } };
    compare();
  };
  render();
}

start();
