// Points at new code and settings worth reading first. This is a reading aid,
// not a virus scanner: a clean list does not mean a clean place.

/** Blanks out comments but keeps strings and line numbers. */
export function stripComments(src) {
  let out = '';
  let i = 0;
  const keepLines = (s) => s.replace(/[^\n]/g, ' ');
  while (i < src.length) {
    const c = src[i];
    if (c === '-' && src[i + 1] === '-') {
      const long = /^--\[(=*)\[/.exec(src.slice(i, i + 64));
      let end;
      if (long) {
        const close = src.indexOf(`]${long[1]}]`, i);
        end = close === -1 ? src.length : close + long[1].length + 2;
      } else {
        end = src.indexOf('\n', i);
        if (end === -1) end = src.length;
      }
      out += keepLines(src.slice(i, end));
      i = end;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && (src[j] !== '\n' || src[j - 1] === '\\' || c === '`')) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === '[' && /^\[=*\[/.test(src.slice(i, i + 64))) {
      const eq = /^\[(=*)\[/.exec(src.slice(i, i + 64))[1];
      const close = src.indexOf(`]${eq}]`, i);
      const end = close === -1 ? src.length : close + eq.length + 2;
      out += src.slice(i, end);
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const HIGH = 'high';
const LOOK = 'look';

const LINE_RULES = [
  ['require-id', HIGH, /\brequire\s*\(?\s*\d{4,}/],
  ['require-hidden', HIGH, /\brequire\s*\([^)]*(?:tonumber|string\.|\.\.|:reverse|\\\d)/],
  ['require-hidden', HIGH, /=\s*require\s*(?:$|[;,)}])/],
  ['env', HIGH, /\b(?:getfenv|setfenv|loadstring)\b/],
  ['insert', LOOK, /\b(?:LoadAsset|LoadAssetVersion|GetObjects|LoadLocalAsset)\b/],
  ['http-out', LOOK, /\b(?:PostAsync|RequestAsync)\b/],
  ['purchase', LOOK, /\bPrompt(?:Product|GamePass|Bundle|Bulk|Premium|Subscription)?Purchase\b/],
  ['teleport', LOOK, /\b(?:TeleportAsync|TeleportToPlaceInstance|TeleportToPrivateServer|TeleportPartyAsync)\b|TeleportService\s*:\s*Teleport\b/],
];

/**
 * Checks a script. `isNew(lineNo)` limits the result to lines that were added,
 * so code that was already there does not come back in every comparison.
 */
export function scanSource(src, isNew = () => true) {
  const found = [];
  const add = (id, severity, line, text) => found.push({ id, severity, line, text: text.trim().replace(/[ \t]{20,}/g, ' … ').slice(0, 200) });
  const raw = src.split('\n');
  const code = stripComments(src).split('\n');
  const idVars = new Map();
  code.forEach((text, i) => {
    for (const m of text.matchAll(/([A-Za-z_]\w*)\s*(?::\s*\w+\s*)?=\s*(\d{6,})\b/g)) idVars.set(m[1], i + 1);
  });
  code.forEach((text, i) => {
    const line = i + 1;
    if (!isNew(line)) return;
    let hit = false;
    for (const [id, severity, re] of LINE_RULES) {
      if (id === 'require-hidden' && hit) continue;
      if (re.test(text)) {
        add(id, severity, line, raw[i]);
        if (id === 'require-id') hit = true;
      }
    }
    const v = /\brequire\s*\(\s*([A-Za-z_]\w*)\s*\)/.exec(text);
    if (v && idVars.has(v[1])) add('require-id', HIGH, line, raw[i]);
    if (/\S[ \t]{60,}\S/.test(text) || /^[ \t]{200,}\S/.test(text)) add('off-screen', HIGH, line, raw[i]);
    const escapes = text.match(/\\(?:\d{1,3}|x[0-9a-fA-F]{2})/g)?.length ?? 0;
    if (escapes >= 20 || (text.length > 2000 && (text.match(/\s/g)?.length ?? 0) < text.length / 20)) add('unreadable', HIGH, line, raw[i]);
  });
  // One entry per kind and line is enough.
  const seen = new Set();
  return found.filter((f) => !seen.has(`${f.id}${f.line}`) && seen.add(`${f.id}${f.line}`));
}

/** Settings that open a door when switched on. */
export const SETTING_FLAGS = {
  'HttpService.HttpEnabled': ['setting-http', LOOK],
  'ServerScriptService.LoadStringEnabled': ['setting-loadstring', HIGH],
  'Workspace.AllowThirdPartySales': ['setting-sales', HIGH],
};
