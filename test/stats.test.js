// --stats is meant for private games, so the main test here is that nothing leaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePlace } from '../src/binary.js';
import { diffPlaces } from '../src/diff.js';
import { describeError, makeStats } from '../src/stats.js';
import { version } from '../src/version.js';
import { bytes, copyOf, find, folder, model, part, script, set, toObjects, writePlace } from './support/writer.js';

const real = readFileSync(new URL('./fixtures/baseplate-751/binary.rbxl', import.meta.url));
const cli = fileURLToPath(new URL('../dist/studlog-cli.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'studlog-'));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir });

// Every place a creator's own words or numbers can sit gets a marker of its own.
const attr = (name, value) => {
  const len = (s) => new Uint8Array(new Uint32Array([s.length]).buffer);
  return Uint8Array.from([...new Uint8Array(new Uint32Array([1]).buffer), ...len(name), ...bytes(name), 2, ...len(value), ...bytes(value)]);
};
function privateGame() {
  const o = toObjects(parsePlace(real));
  const ws = find(o, 'Workspace');
  const m = model(ws, 'zqModelName');
  const s = script(find(o, 'ServerScriptService'), 'zqScriptName', 'local zqSource = "zqString"\nprint(1)');
  o.push(m, part(m, 'zqPartName', 73193), s, folder(ws, 'zqFolderName'), script(m, 'zqGone', 'zqGoneSource()'));
  set(find(o, 'Workspace.Baseplate'), 'AttributesSerialize', attr('zqAttrName', 'zqAttrValue'));
  set(find(o, 'Workspace.Baseplate'), 'Tags', bytes('zqTag'));
  find(o, 'InsertService.InsertionHash').name = 'zqHash';
  o.find((x) => x.className === 'Instance').name = 'zqService';
  return o;
}
function twoSaves() {
  const o = privateGame();
  const before = writePlace(o);
  set(find(o, 'ServerScriptService.zqScriptName'), 'Source', bytes('local zqSource2 = 1\nrequire(7319373193)\ngetfenv().zqEnv()'));
  set(find(o, 'Workspace.Baseplate'), 'AttributesSerialize', attr('zqAttrTwo', 'zqAttrValue2'));
  set(find(o, 'Workspace.Baseplate'), 'Tags', bytes('zqTag2'));
  set(find(o, 'Workspace.Baseplate'), 'MaterialVariantSerialized', bytes('zqVariant'));
  set(find(o, 'Workspace.zqModelName.zqPartName'), 'CFrame', [73193, 5, 6, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  find(o, 'Workspace.zqFolderName').name = 'zqRenamed';
  o.push(copyOf(find(o, 'Workspace.zqModelName.zqPartName'), { name: 'zqNew' }), script(find(o, 'Workspace'), 'zqAdded', 'zqAddedSource()'));
  o.splice(o.findIndex((x) => x.name === 'zqGone'), 1);
  for (const x of o) if (x.className === 'Part') set(x, 'SomethingNew', x.name === 'zqNew' ? bytes('zqOneSided') : bytes('zqOther'), 1);
  return [before, writePlace(o)];
}
const LEAK = /zq|73193/i;

/** Beyond the markers: every string in the report has to be of a kind we chose. */
function onlyKnownStrings(value, path = '') {
  if (Array.isArray(value)) value.forEach((v) => onlyKnownStrings(v, path));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assert.match(k, /^(?:[A-Za-z]\w*(?:\.(?:\w+|\(attribute\)))?(?: (?:before|after|type \d+))?|\((?:more|other|attribute)\)|(?:high|look) [a-z-]+)$/, `key ${path}.${k}`);
      onlyKnownStrings(v, `${path}.${k}`);
    }
  } else if (typeof value === 'string') {
    assert.match(value, /^(?:v?\d+\.\d+\.\d+|two files|one file against itself|(?:read|open) file \d|compare|arguments|[a-z-]+|E[A-Z]+|[A-Za-z]*Error|(?:[\w$.<>]+|\?) (?:\d+:\d+|\?))$/, `value ${path}`);
  }
}

test('the two test saves really carry the private words', () => {
  const [a, b] = twoSaves();
  assert.ok((JSON.stringify(diffPlaces(parsePlace(a), parsePlace(b))).match(/zq/g) ?? []).length > 20);
});

test('--stats leaks nothing from two saves of a private game', () => {
  const [a, b] = twoSaves();
  writeFileSync(join(dir, 'zqMyGame-old.rbxl'), a);
  writeFileSync(join(dir, 'zqMyGame-new.rbxl'), b);
  const r = run('--stats', 'zqMyGame-old.rbxl', join(dir, 'zqMyGame-new.rbxl'));
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.doesNotMatch(r.stdout, LEAK);
  const s = JSON.parse(r.stdout);
  onlyKnownStrings(s);
  assert.equal(s.comparison.renamed, 1);
  // One attribute gone and one new, on two parts (the writer lends the second part the first one's attributes).
  assert.equal(s.comparison.changedProperties['Part.(attribute)'], 4);
  assert.equal(s.comparison.readFirst['high require-id'], 1);
  assert.equal(s.comparison.removedClasses.Script, 1);
});

test('--stats checks one file against itself', () => {
  const [a] = twoSaves();
  writeFileSync(join(dir, 'zqOne.rbxl'), a);
  const s = JSON.parse(run('--stats', 'zqOne.rbxl').stdout);
  assert.equal(s.comparison.rows, 0);
  assert.equal(s.files.length, 1);
  assert.equal(s.error, null);
});

test('--stats leaks nothing when files are missing, wrong or damaged', () => {
  const [a] = twoSaves();
  const missing = run('--stats', join(dir, 'zqMissing.rbxl'));
  assert.equal(missing.status, 2);
  assert.deepEqual(JSON.parse(missing.stdout), { error: { step: 'open file 1', code: 'ENOENT' } });
  writeFileSync(join(dir, 'zqText.rbxl'), 'zqSecret text');
  writeFileSync(join(dir, 'zqXml.rbxl'), '<roblox zqSecret="1">');
  const plain = writePlace(privateGame(), { compression: 'none' });
  writeFileSync(join(dir, 'zqCut.rbxl'), plain.subarray(0, plain.length >> 1));
  for (const [name, want] of [['zqText', 'not-a-place'], ['zqXml', 'xml'], ['zqCut', 'damaged']]) {
    const r = run('--stats', `${name}.rbxl`);
    assert.equal(r.status, 2);
    assert.doesNotMatch(r.stdout + r.stderr, LEAK);
    const s = JSON.parse(r.stdout);
    onlyKnownStrings(s);
    assert.equal(s.error.code, want);
  }
  // Uncompressed damage puts private bytes where names and types should be.
  let seed = 11;
  const rand = (m) => (seed = (seed * 48271) % 2147483647) % m;
  for (let t = 0; t < 150; t++) {
    const bad = plain.slice();
    for (let k = 0; k < 3; k++) bad[14 + rand(bad.length - 14)] = rand(256);
    const s = makeStats([bad, a]);
    assert.doesNotMatch(JSON.stringify(s), LEAK);
    onlyKnownStrings(s);
  }
});

test('an unexpected crash reports where, not what', () => {
  const e = new TypeError('cannot read zqSecret');
  e.stack = 'TypeError: cannot read zqSecret\n    at walk (file:///C:/Users/zqPerson/studlog-cli.mjs:12:34)\n    at file:///C:/Users/zqPerson/studlog-cli.mjs:5:6';
  assert.deepEqual(describeError(e), { code: 'crash', type: 'TypeError', at: ['walk 12:34', '? 5:6'] });
});

test('the single file runs alone, without node_modules', () => {
  const alone = mkdtempSync(join(tmpdir(), 'studlog-alone-'));
  copyFileSync(cli, join(alone, 'studlog-cli.mjs'));
  const ex = (n) => fileURLToPath(new URL(`../examples/coin-game-${n}.rbxl`, import.meta.url));
  const r = spawnSync(process.execPath, [join(alone, 'studlog-cli.mjs'), ex('monday'), ex('friday')], { encoding: 'utf8', cwd: alone });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /5 added, 1 removed, 4 edited/);
  assert.equal(run('--version').stdout.trim(), version);
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, version);
});
