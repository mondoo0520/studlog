// Times a comparison of a large made-up place. Usage: node scripts/bench.js [parts] [ids|noids] [folder to keep the files in]
import { readFileSync, writeFileSync } from 'node:fs';
import { parsePlace } from '../src/binary.js';
import { diffPlaces } from '../src/diff.js';
import { bytes, find, model, part, script, set, toObjects, writePlace } from '../test/support/writer.js';

const count = Number(process.argv[2] ?? 100000);
const objs = toObjects(parsePlace(readFileSync(new URL('../test/fixtures/baseplate-751/binary.rbxl', import.meta.url))));
const ws = find(objs, 'Workspace');
const withIds = process.argv[3] !== 'noids';
for (let m = 0; m < count / 50; m++) {
  const holder = model(ws, `Block${m % 300}`);
  objs.push(holder);
  for (let i = 0; i < 49; i++) objs.push(part(holder, 'Part', (m * 37) % 5000, i, m, { transparency: i % 7 === 0 ? 0.5 : 0 }));
}
for (let i = 0; i < 500; i++) objs.push(script(find(objs, 'ServerScriptService'), `Script${i}`, Array.from({ length: 200 }, (_, l) => `local v${l} = ${i * l}`).join('\n')));
if (!withIds) objs.forEach((o) => o.props.delete('UniqueId'));
const before = writePlace(objs);
const parts = objs.filter((o) => o.className === 'Part');
for (let i = 0; i < parts.length; i += 97) set(parts[i], 'Transparency', [0.9]);
set(objs.at(-1), 'Source', bytes('print("new")'));
const after = writePlace(objs);
console.log(`${objs.length} objects, files ${(before.length / 1e6).toFixed(1)} MB`);
if (process.argv[4]) {
  writeFileSync(`${process.argv[4]}/big-before.rbxl`, before);
  writeFileSync(`${process.argv[4]}/big-after.rbxl`, after);
}
const t0 = performance.now();
const A = parsePlace(before);
const B = parsePlace(after);
const t1 = performance.now();
const d = diffPlaces(A, B);
const t2 = performance.now();
console.log(`read ${Math.round(t1 - t0)} ms, compare ${Math.round(t2 - t1)} ms, ${d.summary.edited} changed, ${d.summary.added} added, ${d.summary.removed} removed, memory ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
