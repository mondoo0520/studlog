// Plain text (Markdown) version of a comparison, for the copy button and the command line.
import { flagText } from './i18n.js';

const MAX_ROWS = 40;
const esc = (s) => String(s).replace(/\r?\n/g, ' ');
/** A code span that survives backticks inside the text. */
const span = (s) => {
  const ticks = '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((m) => m.length)) + 1);
  return ticks.length > 1 ? `${ticks} ${s} ${ticks}` : `${ticks}${s}${ticks}`;
};
export const pathText = (path) => path.map(esc).join('.');
export const classList = (classes) => Object.entries(classes).slice(0, 5).map(([k, n]) => `${n} ${k}`).join(', ') + (Object.keys(classes).length > 5 ? ', …' : '');

/** Studio adds the same property to many classes at once, so equal entries share a line. */
function groupOneSided(entries, t) {
  const groups = new Map();
  for (const e of entries) {
    const values = `${e.values.map(esc).join(' / ')}${e.distinct > e.values.length ? ' / …' : ''}`;
    const key = JSON.stringify([e.name, e.side, values]);
    if (!groups.has(key)) groups.set(key, { ...e, values, classes: [] });
    groups.get(key).classes.push(e.className);
  }
  // Values that differ between objects are the likeliest to matter, so they come first.
  return [...groups.values()].sort((a, b) => b.distinct - a.distinct)
    .map((g) => `${g.name} (${g.classes.length > 3 ? t.classes(g.classes.length) : g.classes.join(', ')}): ${g.side === 'after' ? t.onlyNew : t.onlyOld}, ${g.values}`);
}

/** Every line of the "left out" section, as {text, list?}. */
export function leftOut(d, t) {
  const out = [];
  if (d.ignored.camera) out.push({ text: t.outCamera() });
  if (d.ignored.rounding) out.push({ text: t.outRounding(d.ignored.rounding) });
  if (d.ignored.studioProps) out.push({ text: t.outStudio(d.ignored.studioProps) });
  if (d.ignored.services.length) out.push({ text: t.outServices([...new Set(d.ignored.services.map((s) => s.name))].sort().join(', ')) });
  if (d.oneSided.length) {
    out.push({
      text: t.outOneSided(new Set(d.oneSided.map((e) => e.name)).size),
      list: groupOneSided(d.oneSided, t),
    });
  }
  if (d.unread.length) out.push({ text: t.outUnread, list: d.unread.map((e) => `${e.className}.${e.name}: ${e.same ? t.unreadSame : t.unreadDiff}`) });
  if (d.unknownChunks.length) out.push({ text: t.outChunks(d.unknownChunks.join(', ')) });
  return out;
}

export function toMarkdown(d, t, { code = true } = {}) {
  const out = [];
  if (!d.items.length) out.push(t.none);
  else out.push(`**${t.headline(d.summary)}**${d.summary.scripts ? ` (${t.scripts(d.summary.scripts)}, ${t.lines(d.summary.linesAdded, d.summary.linesRemoved)})` : ''}`);
  if (d.flags.length) {
    out.push('', `## ${t.readFirst}`, '', t.readFirstNote, '');
    for (const f of d.flags) {
      out.push(`- ${f.severity === 'high' ? '(!) ' : ''}${span(pathText(f.path))}${f.line ? `, ${t.line(f.line)}` : ''}: ${flagText(t, f)}`, `  ${span(f.text)}`);
    }
  }
  let group = null;
  for (const it of d.items) {
    if (it.path[0] !== group) {
      group = it.path[0];
      out.push('', `## ${esc(group)}`, '');
    }
    const extra = [];
    if (it.source) extra.push(t.lines(it.source.added, it.source.removed));
    if (it.moved) extra.push(t.moved);
    if (it.renamed) extra.push(t.renamed);
    if (it.oldPath) extra.push(t.movedFrom(pathText(it.oldPath)));
    if (it.contains) extra.push(t.contains(it.contains.total, classList(it.contains.classes)));
    const mark = it.kind === 'added' ? '+' : it.kind === 'removed' ? '−' : '~';
    out.push(`- ${mark} ${span(pathText(it.path))} (${it.className})${extra.length ? `: ${extra.join(', ')}` : ''}`);
    for (const p of it.props) out.push(`  - ${esc(p.name)}: ${esc(p.before)} → ${esc(p.after)}${p.sameText ? ` (${t.sameText})` : ''}`);
    if (code && it.source?.hunks.length && it.kind === 'changed') {
      const rows = it.source.hunks.flatMap((h, i) => [...(i ? ['  ...'] : []), ...h.map((r) => `${r.tag} ${r.text.replace(/[ \t]{40,}/g, (b) => ` <${t.blanks(b.length)}> `)}`)]);
      const fence = rows.some((r) => r.includes('```')) ? '~~~~' : '```';
      out.push('', `${fence}diff`, ...rows.slice(0, MAX_ROWS), ...(rows.length > MAX_ROWS ? ['  ...'] : []), fence, '');
    }
  }
  const rest = leftOut(d, t);
  if (rest.length) {
    out.push('', `## ${t.leftOut}`, '');
    for (const r of rest) {
      out.push(`- ${r.text}`);
      for (const l of (r.list ?? []).slice(0, 10)) out.push(`  - ${l}`);
      if (r.list?.length > 10) out.push('  - …');
    }
  }
  return `${out.join('\n')}\n`;
}
