# studlog

See what changed between two saves of a Roblox place.

Put in an older and a newer `.rbxl` file. studlog lists every script (line by line), every object that was added, removed, moved or renamed, and every property with its value before and after. It also points at new code that is worth reading first, such as a module loaded by asset number or code pushed off the side of the editor.

It is one HTML file. It runs in your browser, and the page itself forbids network access, so your place never leaves your computer.

[한국어 설명](README.ko.md)

## Try it

1. Download [`dist/studlog.html`](dist/studlog.html) and open it in a desktop browser. There is nothing to install.
2. Press **Try the made-up example**, or drop two files of your own onto the two plates.

To get two files out of Roblox Studio:

- **Newer save:** open your place, then use Save to File or Download a Copy in the File menu.
- **Older save:** open Window > Version History, choose Open Local Copy in the ⋮ menu of an older version, then save that copy as a file the same way.

`.rbxm` models work too. XML files (`.rbxlx`, `.rbxmx`) do not yet: open them in Studio and save them as `.rbxl` or `.rbxm`.

## Command line

Needs [Node.js](https://nodejs.org) and one file, [`dist/studlog-cli.mjs`](dist/studlog-cli.mjs). There is nothing to install with it. Tested with Node.js 22.

```
node dist/studlog-cli.mjs older.rbxl newer.rbxl
```

`--json` prints everything as JSON, `--no-code` leaves out script lines, `--lang ko` writes the report in Korean, and `--strict` exits with code 1 when something marked `(!)` turns up. Example files are in `examples/`.

### Reporting a problem without sharing your game

```
node dist/studlog-cli.mjs --stats older.rbxl newer.rbxl
```

`--stats` prints only counts, timings, Roblox's own class and property names, and error codes. It leaves out script text, object names, property values, attribute and tag names, and file names. It also takes a single file, which it checks against itself.

## What it does with the details

- **Which object is which.** Studio gives objects a unique id. When both files have it, a moved or renamed object is recognised. Without ids, studlog goes by place in the tree, class, name and content.
- **What it leaves out.** The editor camera, rounding in the last digits, ids that Studio rewrites, and built-in services that come and go with Studio updates. The page counts all of these under "What was left out", so nothing disappears silently.
- **Two Studio versions.** Properties that only one file has are listed once there, with their values, and not on every object.
- **Read these first** is a reading aid, not a virus scanner. A clean list does not prove that a place is clean.

## Limits

- Terrain, unions and other binary data are reported as changed or not, without showing how.
- Packages are compared as they are stored in the file. What a package links to is not fetched.
- A script that was almost completely rewritten is shown as replaced.
- Nothing can be restored or merged from here yet.

## Development

Needs Node.js 22.15 or newer.

```
npm install
npm test
npm run build     # writes dist/studlog.html and dist/studlog-cli.mjs
node scripts/bench.js 100000
```

The tests read files that Roblox Studio wrote, compare the binary reader with Studio's own XML of the same places, edit real places and check that exactly the edit is reported, feed in damaged files, and click through the built page in a simulated browser. After changing anything in `src/`, run the build before the tests, because some of them use `dist/`.

`src/reflection.js` holds enum names. To refresh it for a new Studio version, run `node scripts/gen-reflection.js` with `database.json` from [rbx-dom](https://github.com/rojo-rbx/rbx-dom).

The plan, with the evidence behind it, is in [PLAN.md](PLAN.md) (Korean). studlog is an independent project and is not affiliated with Roblox.

## License

[MIT](LICENSE). Parts made by others keep their own terms, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
