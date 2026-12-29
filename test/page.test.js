// Drives the built page the way a person would, in a simulated browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = readFileSync(new URL('../dist/studlog.html', import.meta.url), 'utf8');

async function open(language = 'en-US') {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(e.message));
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/', virtualConsole: vc, beforeParse(w) {
    Object.defineProperty(w.navigator, 'language', { value: language });
    w.Element.prototype.scrollIntoView = () => {};
    w.structuredClone ??= structuredClone;
  } });
  const { document } = dom.window;
  const $ = (s) => document.querySelector(s);
  const settle = async (f) => {
    for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(f(), 'timed out');
  };
  return { dom, document, $, all: (s) => [...document.querySelectorAll(s)], settle, errors };
}

async function withExample(language) {
  const p = await open(language);
  p.$('#example').click();
  await p.settle(() => p.$('#list'));
  return p;
}

test('the example shows its changes and what to read first', async () => {
  const { $, all, errors } = await withExample();
  const names = all('.item .path b').map((e) => e.textContent);
  for (const n of ['CoinService', 'OldAdmin', 'Shop', 'BigCoin', 'Free Tree', 'Weld', 'Baseplate', 'HttpService']) assert.ok(names.includes(n), n);
  assert.equal(all('.first li').length, 3);
  assert.match($('.first li b').textContent, /asset number/);
  assert.deepEqual(errors, []);
});

test('opening a script shows its lines, and values stay text', async () => {
  const { all, dom } = await withExample();
  const coin = all('details.item').find((e) => e.textContent.includes('CoinService'));
  coin.open = true;
  coin.dispatchEvent(new dom.window.Event('toggle'));
  assert.ok(coin.querySelector('tr.a').textContent.includes('+ local VALUE = 5'));
  assert.ok(coin.querySelector('tr.d').textContent.includes('− local VALUE = 1'));
});

test('code hidden behind blanks is brought into view', async () => {
  const { all, dom } = await withExample();
  const weld = all('details.item').find((e) => e.querySelector('.path b').textContent === 'Weld');
  weld.open = true;
  weld.dispatchEvent(new dom.window.Event('toggle'));
  assert.equal(weld.querySelector('mark').textContent, '180 blanks');
  assert.match(weld.querySelector('.code').textContent, /GetChildren\(\)180 blankslocal id = 1234567890 require\(id\)/);
});

test('filters and search narrow the list', async () => {
  const { $, all, dom } = await withExample();
  $('[data-filter=scripts]').click();
  assert.deepEqual(all('.item .path b').map((e) => e.textContent), ['CoinService', 'OldAdmin', 'Weld']);
  $('[data-filter=all]').click();
  $('#q').value = 'material';
  $('#q').dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(all('.item .path b').map((e) => e.textContent), ['Baseplate']);
  $('#q').value = 'zzz';
  $('#q').dispatchEvent(new dom.window.Event('input'));
  assert.equal($('#list').textContent, 'Nothing matches.');
});

test('a warning jumps to its script and opens it', async () => {
  const { $, all } = await withExample();
  $('[data-filter=removed]').click();
  $('.first .go').click();
  assert.ok(all('details.item[open]').some((e) => e.textContent.includes('Weld')));
});

test('swapping turns additions into removals', async () => {
  const { $, all, settle } = await withExample();
  $('#swap').click();
  await settle(() => $('#list') && all('.item.removed .path b').some((e) => e.textContent === 'BigCoin'));
  assert.ok(all('.item.added .path b').some((e) => e.textContent === 'OldAdmin'));
});

test('Korean is picked from the browser and can be switched', async () => {
  const { $, document } = await withExample('ko-KR');
  assert.equal(document.documentElement.lang, 'ko');
  assert.match($('.first h2').textContent, /이것부터/);
  $('#lang-en').click();
  assert.match($('.first h2').textContent, /Read these first/);
});

test('a wrong file gives a plain message', async () => {
  const { $, dom, settle } = await open();
  for (const side of ['before', 'after']) {
    const input = $(`#file-${side}`);
    const file = new dom.window.File(['<roblox version="4"></roblox>'], 'game.rbxlx');
    file.arrayBuffer ??= async () => new TextEncoder().encode('<roblox version="4"></roblox>').buffer;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new dom.window.Event('change'));
  }
  await settle(() => $('#status').className === 'bad');
  assert.match($('#status').textContent, /XML file/);
});

test('both languages have the same keys', async () => {
  const { languages } = await import('../src/i18n.js');
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}:${typeof v}`]));
  assert.deepEqual(keys(languages.ko).sort(), keys(languages.en).sort());
});

test('the page forbids every network request', () => {
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /default-src 'none'/);
  assert.ok(!/<(?:link|img|script)[^>]+(?:src|href)=/.test(html.slice(0, html.indexOf('<script>'))));
});
