#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { comparePlaces } from '../src/diff.js';
import { languages } from '../src/i18n.js';
import { toMarkdown } from '../src/report.js';

const HELP = `studlog: see what changed between two saved Roblox places

  studlog <older.rbxl> <newer.rbxl> [options]

  --json        print the full comparison as JSON
  --no-code     leave script lines out of the text report
  --lang ko     Korean report (default: en)
  --strict      exit with code 1 when something in "Read these first" is marked (!)

Exit codes: 0 done, 1 strict mode found something, 2 a file could not be read.`;

const args = process.argv.slice(2);
const files = [];
const opt = { lang: 'en', code: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--json') opt.json = true;
  else if (a === '--no-code') opt.code = false;
  else if (a === '--strict') opt.strict = true;
  else if (a === '--lang') opt.lang = args[++i];
  else if (a === '-h' || a === '--help') opt.help = true;
  else if (a.startsWith('--')) fail(`unknown option ${a}`);
  else files.push(a);
}
if (opt.help) {
  console.log(HELP);
  process.exit(0);
}
if (files.length !== 2) fail('give two files, the older one first (see --help)');
if (!languages[opt.lang]) fail('--lang takes en or ko');

function fail(message) {
  console.error(`studlog: ${message}`);
  process.exit(2);
}

function load(file) {
  try {
    return readFileSync(file);
  } catch (e) {
    return fail(`cannot open ${file} (${e.code})`);
  }
}

const [older, newer] = files.map(load);
let result;
try {
  result = comparePlaces(older, newer);
} catch (e) {
  if (!e.code) throw e;
  fail(languages[opt.lang].errors[e.code] ?? e.message);
}
process.stdout.write(opt.json ? `${JSON.stringify(result, null, 2)}\n` : toMarkdown(result, languages[opt.lang], opt));
if (opt.strict && result.flags.some((f) => f.severity === 'high')) process.exitCode = 1;
