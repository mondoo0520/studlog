// Packs everything into one HTML file that works from disk with no network access,
// and the command line into one file that needs only Node.js.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => new URL(`../${p}`, import.meta.url);
const bundle = async (entry) => {
  const r = await build({ entryPoints: [fileURLToPath(at(entry))], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', write: false });
  return r.outputFiles[0].text;
};
/** Keeps "</script" inside a string from ending the script element. */
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

const [app, worker] = await Promise.all([bundle('src/app.js'), bundle('src/worker.js')]);
const b64 = (p) => readFileSync(at(p)).toString('base64');
const example = {
  beforeName: 'coin-game-monday.rbxl', before: b64('examples/coin-game-monday.rbxl'),
  afterName: 'coin-game-friday.rbxl', after: b64('examples/coin-game-friday.rbxl'),
};
const script = `/* studlog ${JSON.parse(readFileSync(at('package.json'))).version}, MIT-licensed parts listed in THIRD_PARTY.md */
window.STUDLOG_EXAMPLE = ${JSON.stringify(example)};
window.STUDLOG_WORKER = ${JSON.stringify(worker)};
${app}`;
// connect-src 'none' is what makes "your files stay here" a fact the browser enforces.
const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; worker-src blob:; style-src \'unsafe-inline\'; connect-src \'none\'; form-action \'none\'; base-uri \'none\'">';
const html = readFileSync(at('src/index.html'), 'utf8')
  .replace('<!--CSP-->', () => csp)
  .replace('/*STYLE*/', () => readFileSync(at('src/style.css'), 'utf8'))
  .replace('/*SCRIPT*/', () => safe(script));
await build({
  entryPoints: [fileURLToPath(at('bin/studlog.js'))], outfile: fileURLToPath(at('dist/studlog-cli.mjs')),
  bundle: true, platform: 'node', format: 'esm', target: 'node18', charset: 'utf8', legalComments: 'none',
});
console.log('dist/studlog-cli.mjs');
mkdirSync(at('dist/'), { recursive: true });
writeFileSync(at('dist/studlog.html'), html);
console.log(`dist/studlog.html ${(html.length / 1024).toFixed(0)} KB`);
