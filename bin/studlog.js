#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { comparePlaces } from '../src/diff.js';
import { languages } from '../src/i18n.js';
import { toMarkdown } from '../src/report.js';
import { describeError, makeStats } from '../src/stats.js';
import { version } from '../src/version.js';

const HELP = `studlog: see what changed between two saved Roblox places

  studlog <older.rbxl> <newer.rbxl> [options]
  studlog --stats <file.rbxl> [newer.rbxl]

  --stats       print only counts, timings, Roblox class and property names and
                error codes. Leaves out script text, object names, values and
                file names, so the output can be shared from a private game.
                With one file, checks that the file reads and equals itself.
  --json        print the full comparison as JSON
  --no-code     leave script lines out of the text report
  --lang ko     Korean report (default: en)
  --version     print the version
  --strict      exit with code 1 when something in "Read these first" is marked (!)

Exit codes: 0 done, 1 strict mode found something, 2 a file could not be read.`;

const args = process.argv.slice(2);
const files = [];
const opt = { lang: 'en', code: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--stats') opt.stats = true;
  else if (a === '--version') opt.version = true;
  else if (a === '--json') opt.json = true;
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
if (opt.version) {
  console.log(version);
  process.exit(0);
}
if (opt.stats) runStats();
else runCompare();

function runStats() {
  // Nothing outside describeError and makeStats may print here: a file path can hold a person's name.
  let result;
  if (files.length < 1 || files.length > 2) result = { error: { step: 'arguments', code: 'needs-one-or-two-files' } };
  else {
    const bytes = [];
    for (const [i, f] of files.entries()) {
      try {
        bytes.push(readFileSync(f));
      } catch (e) {
        result = { error: { step: `open file ${i + 1}`, code: /^E[A-Z]+$/.test(e.code) ? e.code : describeError(e).code } };
        break;
      }
    }
    result ??= makeStats(bytes);
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.error ? 2 : 0;
}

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

function runCompare() {
  if (files.length !== 2) fail('give two files, the older one first (see --help)');
  if (!languages[opt.lang]) fail('--lang takes en or ko');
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
}
