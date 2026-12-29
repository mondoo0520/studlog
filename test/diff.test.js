import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlace } from '../src/binary.js';
import { comparePlaces } from '../src/diff.js';
import { bytes, copyOf, find, folder, model, part, script, set, toObjects, writePlace } from './support/writer.js';

const real = readFileSync(new URL('./fixtures/baseplate-751/binary.rbxl', import.meta.url));
const load = () => toObjects(parsePlace(real));

/** Saves a real Studio place twice, with an edit in between, and compares the two files. */
function edited(prepare, edit, options) {
  const objs = load();
  prepare?.(objs);
  const before = writePlace(objs, options);
  edit(objs);
  return comparePlaces(before, writePlace(objs, options));
}
const at = (d, path) => d.items.find((i) => i.path.join('.') === path);
const prop = (item, name) => item.props.find((p) => p.name === name);
const dropIds = (objs) => objs.forEach((o) => o.props.delete('UniqueId'));

test('a place compared with itself has no changes', () => {
  const d = comparePlaces(real, real);
  assert.equal(d.items.length, 0);
  assert.equal(d.flags.length, 0);
  assert.equal(d.summary.objectsBefore, 88);
});

test('a property change on a real part is one change with readable values', () => {
  const d = edited(null, (o) => {
    const base = find(o, 'Workspace.Baseplate');
    set(base, 'Material', [272]);
    set(base, 'Transparency', [0.5]);
    set(base, 'Color3uint8', [255, 0, 0]);
  });
  assert.equal(d.items.length, 1);
  const item = at(d, 'Workspace.Baseplate');
  assert.deepEqual(prop(item, 'Material'), { name: 'Material', before: 'Plastic', after: 'SmoothPlastic' });
  assert.equal(prop(item, 'Transparency').after, '0.5');
  assert.deepEqual(prop(item, 'Color').swatch, ['rgb(91,91,91)', 'rgb(255,0,0)']);
});

test('a script edit shows only the lines that changed', () => {
  const src = Array.from({ length: 50 }, (_, i) => `print(${i})`).join('\n');
  const d = edited((o) => o.push(script(find(o, 'ServerScriptService'), 'Main', src)), (o) => {
    set(find(o, 'ServerScriptService.Main'), 'Source', bytes(src.replace('print(20)', 'print("twenty")')));
  });
  const s = at(d, 'ServerScriptService.Main').source;
  assert.equal(s.added, 1);
  assert.equal(s.removed, 1);
  const rows = s.hunks[0];
  assert.deepEqual(rows.filter((r) => r.tag !== ' ').map((r) => [r.tag, r.text, r.oldNo, r.newNo]), [['-', 'print(20)', 21, null], ['+', 'print("twenty")', null, 21]]);
  assert.equal(rows.length, 8);
});

test('line endings alone are not a script change', () => {
  const d = edited((o) => o.push(script(find(o, 'ServerScriptService'), 'Main', 'a()\nb()')), (o) => {
    set(find(o, 'ServerScriptService.Main'), 'Source', bytes('a()\r\nb()'));
  });
  assert.equal(d.items.length, 0);
});

for (const ids of [true, false]) {
  const how = ids ? 'with Studio ids' : 'without ids';

  test(`renaming a model is a rename, not a removal and an addition (${how})`, () => {
    const d = edited((o) => {
      const m = model(find(o, 'Workspace'), 'House');
      o.push(m, part(m, 'Wall', 1), part(m, 'Wall', 2), part(m, 'Roof', 3));
      if (!ids) dropIds(o);
    }, (o) => { find(o, 'Workspace.House').name = 'Shop'; });
    assert.equal(d.items.length, 1);
    assert.equal(d.items[0].renamed, true);
    assert.deepEqual(d.items[0].oldPath, ['Workspace', 'House']);
    assert.equal(d.summary.added + d.summary.removed, 0);
  });

  test(`moving a model to another folder is one move (${how})`, () => {
    const d = edited((o) => {
      const m = model(find(o, 'Workspace'), 'House');
      o.push(folder(find(o, 'ServerStorage'), 'Kept'), m, part(m, 'Wall', 1), part(m, 'Wall', 2));
      if (!ids) dropIds(o);
    }, (o) => { find(o, 'Workspace.House').parent = find(o, 'ServerStorage.Kept'); });
    assert.equal(d.items.length, 1);
    assert.equal(d.items[0].moved, true);
    assert.deepEqual(d.items[0].path, ['ServerStorage', 'Kept', 'House']);
  });

  test(`among many parts with one name, only the edited one is reported (${how})`, () => {
    const d = edited((o) => {
      const f = folder(find(o, 'Workspace'), 'Coins');
      o.push(f, ...Array.from({ length: 200 }, (_, i) => part(f, 'Part', i * 5)));
      if (!ids) dropIds(o);
    }, (o) => {
      const coins = o.filter((x) => x.parent?.name === 'Coins');
      set(coins[120], 'Transparency', [1]);
      o.splice(o.indexOf(coins[10]), 1);
      // Studio does not promise to keep siblings in order.
      const first = o.indexOf(coins[0]);
      const last = o.indexOf(coins[199]);
      [o[first], o[last]] = [o[last], o[first]];
    });
    assert.equal(d.summary.removed, 1);
    assert.equal(d.summary.added, 0);
    assert.equal(d.summary.edited, 1);
    const item = d.items.find((x) => x.kind === 'changed');
    assert.deepEqual(item.props.map((p) => [p.name, p.before, p.after]), [['Transparency', '0', '1']]);
  });
}

test('an added model is one entry, and every script inside it gets its own', () => {
  const d = edited(null, (o) => {
    const m = model(find(o, 'Workspace'), 'FreeCar');
    const seat = part(m, 'Seat');
    o.push(m, seat, part(m, 'Body'), script(seat, 'Drive', 'print("drive")'));
  });
  assert.deepEqual(d.items.map((i) => [i.kind, i.path.join('.'), !!i.inside]), [
    ['added', 'Workspace.FreeCar', false],
    ['added', 'Workspace.FreeCar.Seat.Drive', true],
  ]);
  assert.deepEqual(d.items[0].contains, { total: 3, classes: { Part: 2, Script: 1 } });
  assert.equal(d.summary.added, 4);
});

test('a copy of an object is an addition, and the original stays put', () => {
  const d = edited((o) => o.push(part(find(o, 'Workspace'), 'Lamp', 5)), (o) => o.push(copyOf(find(o, 'Workspace.Lamp'))));
  assert.equal(d.summary.added, 1);
  assert.equal(d.items.length, 1);
});

test('tags and attributes are compared one by one', () => {
  const attr = (...kv) => {
    const parts = [new Uint8Array(new Uint32Array([kv.length]).buffer)];
    for (const [k, v] of kv) {
      parts.push(new Uint8Array(new Uint32Array([k.length]).buffer), bytes(k), Uint8Array.of(6), new Uint8Array(new Float64Array([v]).buffer));
    }
    return Uint8Array.from(parts.flatMap((p) => [...p]));
  };
  const d = edited((o) => set(find(o, 'Workspace.Baseplate'), 'AttributesSerialize', attr(['Health', 100], ['Speed', 16])), (o) => {
    const b = find(o, 'Workspace.Baseplate');
    set(b, 'AttributesSerialize', attr(['Health', 50], ['Speed', 16]));
    set(b, 'Tags', bytes('Floor\0Safe'));
  });
  assert.deepEqual(at(d, 'Workspace.Baseplate').props, [
    { name: 'Attribute Health', before: '100', after: '50' },
    { name: 'Tags', before: 'none', after: 'Floor, Safe' },
  ]);
});

test('references follow the object, not its number in the file', () => {
  const d = edited((o) => {
    const m = model(find(o, 'Workspace'), 'Door');
    const a = part(m, 'A');
    const b = part(m, 'B');
    set(m, 'PrimaryPart', a, 0x13);
    o.filter((x) => x.className === 'Model' && x !== m).forEach((x) => set(x, 'PrimaryPart', null, 0x13));
    o.push(m, a, b);
  }, (o) => {
    o.unshift(o.pop()); // shuffles the numbering
    set(find(o, 'Workspace.Door'), 'PrimaryPart', find(o, 'Workspace.Door.B'));
  });
  assert.deepEqual(d.items.map((i) => i.props), [[{ name: 'PrimaryPart', before: 'Workspace.Door.A', after: 'Workspace.Door.B' }]]);
});

test('noise is counted, not shown: editor camera, rounding, Studio bookkeeping', () => {
  const d = edited(null, (o) => {
    const cam = find(o, 'Workspace.Camera');
    set(cam, 'CFrame', [1, 2, 3, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const base = find(o, 'Workspace.Baseplate');
    set(base, 'CFrame', [0, -8.000001, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    set(find(o, 'Workspace'), 'DistributedGameTime', [55]);
  });
  assert.equal(d.items.length, 0);
  assert.equal(d.ignored.camera, 1);
  assert.equal(d.ignored.rounding, 1);
  assert.equal(d.ignored.studioProps, 1);
});

test('two Studio versions: new properties are listed once, not on every object', () => {
  const d = edited(null, (o) => {
    for (const x of o) if (x.className === 'Part') set(x, 'BrandNewSetting', [0], 2);
  });
  assert.equal(d.items.length, 0);
  assert.deepEqual(d.oneSided, [{ className: 'Part', name: 'BrandNewSetting', side: 'after', count: 1, values: ['false'], distinct: 1 }]);
});

test('a script switched on, or an http setting, is never folded away', () => {
  const evil = 'require(1234567890)';
  const d = edited((o) => o.push(script(find(o, 'ServerScriptService'), 'Sleeper', evil, 'Script', { disabled: true })), (o) => {
    set(find(o, 'ServerScriptService.Sleeper'), 'Disabled', [0]);
    set(find(o, 'HttpService'), 'HttpEnabled', [1]);
    set(find(o, 'ServerScriptService'), 'LoadStringEnabled', [1]);
  });
  assert.deepEqual(d.flags.map((f) => f.id).sort(), ['require-id', 'setting-http', 'setting-loadstring']);
});

test('code that was already there is not flagged again', () => {
  const d = edited((o) => o.push(script(find(o, 'ServerScriptService'), 'Main', 'require(1234567890)\nprint(1)')), (o) => {
    set(find(o, 'ServerScriptService.Main'), 'Source', bytes('require(1234567890)\nprint(2)'));
  });
  assert.equal(d.summary.scripts, 1);
  assert.equal(d.flags.length, 0);
});

test('the same new script in many places is pointed out once', () => {
  const src = 'local part = script.Parent\npart.Touched:Connect(function() part:Destroy() end)';
  const d = edited((o) => o.push(...[1, 2, 3, 4].map((i) => part(find(o, 'Workspace'), `P${i}`, i))), (o) => {
    for (const i of [1, 2, 3, 4]) o.push(script(find(o, `Workspace.P${i}`), 'Fix', src));
  });
  assert.deepEqual(d.flags.map((f) => [f.id, f.copies]), [['copies', 4]]);
});

for (const compression of ['none', 'lz4', 'zstd']) {
  test(`reads files packed with ${compression}`, () => {
    const d = edited(null, (o) => set(find(o, 'Workspace.Baseplate'), 'Transparency', [0.25]), { compression });
    assert.equal(d.items.length, 1);
  });
}

test('places from two Studio years apart compare without errors', () => {
  const old = readFileSync(new URL('./fixtures/baseplate-566/binary.rbxl', import.meta.url));
  const d = comparePlaces(old, real);
  assert.equal(at(d, 'Workspace').props.find((p) => p.name === 'StreamingEnabled').after, 'true');
  assert.ok(d.ignored.services.length > 10);
  assert.ok(!d.items.some((i) => i.className === 'Instance'));
});

test('the result survives JSON', () => {
  const d = edited(null, (o) => set(find(o, 'Workspace.Baseplate'), 'Transparency', [0.25]));
  assert.deepEqual(JSON.parse(JSON.stringify(d)), d);
});
