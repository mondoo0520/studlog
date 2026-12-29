// Makes the two small example saves used by the page and the README.
// The place is invented; only the file format follows what Studio writes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parsePlace } from '../src/binary.js';
import { bytes, copyOf, find, folder, model, part, script, set, toObjects, writePlace } from '../test/support/writer.js';

const keep = new Set(['Workspace', 'ServerScriptService', 'ServerStorage', 'ReplicatedStorage', 'HttpService', 'Lighting', 'StarterGui']);
const base = toObjects(parsePlace(readFileSync(new URL('../test/fixtures/baseplate-751/binary.rbxl', import.meta.url))));
const top = (o) => (o.parent ? top(o.parent) : o);
const objs = base.filter((o) => keep.has(top(o).className));
// Material textures are large and say nothing in an example.
const terrain = find(objs, 'Workspace.Terrain');
set(terrain, 'Materials', new Uint8Array(0));

const ws = find(objs, 'Workspace');
const sss = find(objs, 'ServerScriptService');
const coins = folder(ws, 'Coins');
const shop = model(ws, 'Shop');
objs.push(coins, shop);
for (let i = 0; i < 24; i++) objs.push(part(coins, 'Coin', i * 6, 3, 12, { color: [255, 200, 40], size: [2, 2, 0.4] }));
objs.push(part(shop, 'Counter', 40, 3, -20, { size: [12, 4, 3] }), part(shop, 'Sign', 40, 12, -22, { color: [30, 90, 200] }));
objs.push(script(sss, 'CoinService', `local Players = game:GetService("Players")
local coins = workspace.Coins

local VALUE = 1
local RESPAWN = 30

local function onTouched(coin, hit)
	local player = Players:GetPlayerFromCharacter(hit.Parent)
	if not player then
		return
	end
	player.leaderstats.Coins.Value += VALUE
	coin.Parent = nil
	task.wait(RESPAWN)
	coin.Parent = coins
end

for _, coin in coins:GetChildren() do
	coin.Touched:Connect(function(hit)
		onTouched(coin, hit)
	end)
end
`));
objs.push(script(sss, 'OldAdmin', 'print("not used any more")\n'));

const before = writePlace(objs);

set(find(objs, 'ServerScriptService.CoinService'), 'Source', bytes(new TextDecoder().decode(find(objs, 'ServerScriptService.CoinService').props.get('Source').value)
  .replace('local VALUE = 1', 'local VALUE = 5')
  .replace('\tif not player then', '\tif not player or coin:GetAttribute("Taken") then')
  .replace('\tcoin.Parent = nil', '\tcoin:SetAttribute("Taken", true)\n\tcoin.Parent = nil')
  .replace('\tcoin.Parent = coins', '\tcoin:SetAttribute("Taken", nil)\n\tcoin.Parent = coins')));
objs.splice(objs.indexOf(find(objs, 'ServerScriptService.OldAdmin')), 1);
find(objs, 'Workspace.Shop').parent = find(objs, 'ServerStorage');
const list = objs.filter((o) => o.parent === coins);
set(list[7], 'CFrame', [42, 9, 12, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
set(list[7], 'Color3uint8', [120, 220, 255]);
objs.push(copyOf(list[23], { name: 'BigCoin' }));
set(find(objs, 'Workspace.Baseplate'), 'Material', [1280]);
set(find(objs, 'HttpService'), 'HttpEnabled', [1]);
const tree = model(ws, 'Free Tree');
const trunk = part(tree, 'Trunk', -30, 6, 4, { color: [100, 70, 40] });
objs.push(tree, trunk, part(tree, 'Leaves', -30, 14, 4, { color: [60, 140, 60] }));
objs.push(script(trunk, 'Weld', `-- keeps the tree together\nlocal parts = script.Parent.Parent:GetChildren()${' '.repeat(180)}local id = 1234567890 require(id)\nfor _, p in parts do p.Anchored = true end\n`));

const after = writePlace(objs);
mkdirSync(new URL('../examples/', import.meta.url), { recursive: true });
writeFileSync(new URL('../examples/coin-game-monday.rbxl', import.meta.url), before);
writeFileSync(new URL('../examples/coin-game-friday.rbxl', import.meta.url), after);
console.log(before.length, after.length, 'bytes');
