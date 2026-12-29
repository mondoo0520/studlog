import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlace } from '../src/binary.js';
import { diffLines, hunks } from '../src/linediff.js';
import { lz4Decode } from '../src/lz4.js';
import { scanSource, stripComments } from '../src/flags.js';

const file = (p) => new Uint8Array(readFileSync(new URL(`./fixtures/${p}`, import.meta.url)));
const code = (fn) => {
  try { fn(); } catch (e) { return e.code; }
  return null;
};

test('wrong files get a clear reason', () => {
  assert.equal(code(() => parsePlace(file('baseplate-751/xml.rbxlx'))), 'xml');
  assert.equal(code(() => parsePlace(new TextEncoder().encode('hello'))), 'not-a-place');
  assert.equal(code(() => parsePlace(new Uint8Array(0))), 'not-a-place');
});

test('a cut or corrupted file is an error, never a wrong answer or a hang', () => {
  const good = file('baseplate-751/binary.rbxl');
  for (let n = 14; n < good.length - 1; n += 997) assert.ok(code(() => parsePlace(good.subarray(0, n))), `cut at ${n}`);
  let seed = 7;
  const rand = (m) => (seed = (seed * 48271) % 2147483647) % m;
  for (let t = 0; t < 120; t++) {
    const bad = good.slice();
    for (let k = 0; k < 4; k++) bad[14 + rand(bad.length - 14)] = rand(256);
    const c = code(() => parsePlace(bad));
    assert.ok(c === null || typeof c === 'string', 'only known errors');
  }
});

test('LZ4 handles overlapping matches', () => {
  // literal "ab", then copy 10 bytes from 2 back, then end with literal "z"
  const src = Uint8Array.of(0x26, 97, 98, 2, 0, 0x10, 122);
  assert.equal(new TextDecoder().decode(lz4Decode(src, 13)), 'ababababababz');
  assert.throws(() => lz4Decode(Uint8Array.of(0x10, 97, 9, 0), 5));
});

test('line diff rebuilds both sides and keeps line numbers', () => {
  let seed = 1;
  const rand = (m) => (seed = (seed * 48271) % 2147483647) % m;
  const make = () => Array.from({ length: 1 + rand(14) }, () => 'abcdefgh'[rand(2 + rand(7))]);
  for (let t = 0; t < 3000; t++) {
    const a = make();
    const b = make();
    const out = diffLines(a.join('\n'), b.join('\n'));
    assert.deepEqual(out.filter((x) => x[0] !== '+').map((x) => x[1]), a);
    assert.deepEqual(out.filter((x) => x[0] !== '-').map((x) => x[1]), b);
    const rows = hunks(out, 1).flat();
    assert.equal(rows.filter((r) => r.tag !== ' ').length, out.filter((x) => x[0] !== ' ').length);
    for (const r of rows) {
      if (r.oldNo) assert.equal(a[r.oldNo - 1], r.text);
      if (r.newNo) assert.equal(b[r.newNo - 1], r.text);
    }
  }
});

test('comments are removed, strings and line count stay', () => {
  const src = 'a = 1 -- require(12345)\n--[[ loadstring\n]] b = "-- kept" --[==[ x ]] ]==] c()\nd = [[ -- kept too ]]';
  const out = stripComments(src);
  assert.equal(out.split('\n').length, src.split('\n').length);
  assert.ok(!out.includes('require') && !out.includes('loadstring'));
  assert.ok(out.includes('"-- kept"') && out.includes('-- kept too') && out.includes('c()'));
});

const ids = (src) => scanSource(src).map((f) => f.id);

test('flags the tricks people report', () => {
  assert.deepEqual(ids('require(4958201123)'), ['require-id']);
  assert.deepEqual(ids('local x = 4958201123\nrequire(x)'), ['require-id']);
  assert.deepEqual(ids('require(tonumber("49" .. "58"))'), ['require-hidden']);
  assert.deepEqual(ids('local load = require\nload(4958201123)'), ['require-hidden']);
  assert.deepEqual(ids('getfenv()["req" .. "uire"](1)'), ['env']);
  assert.deepEqual(ids(`local a = 1${' '.repeat(300)}hidden()`), ['off-screen']);
  assert.deepEqual(ids(`x = "${'\\104'.repeat(30)}"`), ['unreadable']);
  assert.deepEqual(ids('game:GetService("InsertService"):LoadAsset(id)'), ['insert']);
  assert.deepEqual(ids('MarketplaceService:PromptProductPurchase(player, id)'), ['purchase']);
});

test('leaves ordinary code alone', () => {
  const src = `local Module = require(script.Parent.Module)
local Data = require(game:GetService("ReplicatedStorage"):WaitForChild("Data"))
-- require(123456789) was removed
local store = DataStoreService:GetDataStore("Coins")
local coins = store:GetAsync(player.UserId)
\t\t\tprint("deeply indented")
local spawnId = 123456789`;
  assert.deepEqual(ids(src), []);
});
