/* Structure test: the rules of app/js/ that keep the code easy to change (ARCHITECTURE.md explains them).
 * No browser and no packages; runs in about a second.
 *
 *   node app/test/structure-test.cjs
 *
 * It fails when a module:
 *  - has no header comment saying what it is for;
 *  - imports a file or a name that is not there, or imports across layers the wrong way
 *    (base ← stage, base ← app; the stage and the app never import each other: the app reaches the 3D office only
 *    through Stage, and the stage only reads state.js);
 *  - exports something nobody imports, or cannot be reached from main.js;
 *  - writes HTML as text (innerHTML and the like), or evaluates code from strings;
 * or when the stand-in stage (stage/stub.js) lacks a call that stage/api.js installs, or index.html links a file that
 * is not there, or a stylesheet that is not linked, or a module missing from its list of files to ask for at once.
 */
const fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..'), JS = path.join(APP, 'js');
const fails = [];
const fail = (file, what) => fails.push(`${file}: ${what}`);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) files.push(path.relative(JS, p).split(path.sep).join('/'));
  }
})(JS);

const layer = f => f === 'main.js' ? 'entry'
  : /^(lib|team)\//.test(f) || f === 'state.js' || f === 'stage/stub.js' ? 'base'
  : f.startsWith('stage/') ? 'stage'
  : /^(ui|agents|data)\//.test(f) ? 'app' : 'unknown';
const MAY = { base: ['base'], stage: ['base', 'stage'], app: ['base', 'app'], entry: ['base', 'app', 'stage'] };

const mod = {};
for (const f of files) {
  const src = fs.readFileSync(path.join(JS, f), 'utf8');
  const list = s => s.split(',').map(n => n.trim()).filter(Boolean);
  const imports = [...src.matchAll(/^import \{([^}]+)\} from '([^']+)';$/gm)].map(m => ({
    names: list(m[1]), from: path.posix.normalize(path.posix.join(path.posix.dirname(f), m[2])) }));
  const dynamic = [...src.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g)].map(m => path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
  const exports = new Set([...src.matchAll(/^export \{([^}]+)\};$/gm)].flatMap(m => list(m[1])));
  for (const m of src.matchAll(/^export (?:async )?(?:function\*? |const |let |class )([A-Za-z_$][\w$]*)/gm)) exports.add(m[1]);
  mod[f] = { src, imports, dynamic, exports };

  if (!/^\/\* \S[^\n]*/.test(src)) fail(f, 'no header comment (the first line says what the module is for)');
  if (layer(f) === 'unknown') fail(f, 'not in a known folder (lib, team, stage, ui, agents, data)');
  if (/^import (?!\{)|^export (default|\*)|^(import|export) \{[^}]*\bas\b/m.test(src))
    fail(f, 'an import or export of another shape (named imports and one export list only, no renaming)');
  for (const [re, what] of [[/\.(innerHTML|outerHTML)\s*=/, 'innerHTML/outerHTML'], [/insertAdjacentHTML|document\.write\(/, 'HTML as text'],
    [/\beval\(|new Function\(/, 'code from a string']]) if (re.test(src)) fail(f, `uses ${what}`);
}

const used = new Set();   // "file:name"
for (const [f, m] of Object.entries(mod)) {
  for (const imp of m.imports) {
    const t = mod[imp.from];
    if (!t) { fail(f, `imports ${imp.from}, which is not there`); continue; }
    if (!MAY[layer(f)].includes(layer(imp.from))) fail(f, `${layer(f)} module imports ${imp.from} (${layer(imp.from)})`);
    for (const n of imp.names) { if (!t.exports.has(n)) fail(f, `imports ${n} from ${imp.from}, which does not export it`); used.add(`${imp.from}:${n}`); }
  }
  for (const d of m.dynamic) {
    if (!mod[d]) { fail(f, `loads ${d}, which is not there`); continue; }
    for (const n of mod[d].exports) used.add(`${d}:${n}`);
  }
}
for (const [f, m] of Object.entries(mod)) for (const n of m.exports) if (!used.has(`${f}:${n}`)) fail(f, `exports ${n}, which nothing imports`);

const seen = new Set(), queue = ['main.js'];
while (queue.length) { const f = queue.pop(); if (seen.has(f) || !mod[f]) continue; seen.add(f); queue.push(...mod[f].imports.map(i => i.from), ...mod[f].dynamic); }
for (const f of files) if (!seen.has(f)) fail(f, 'not reached from main.js');

// the stand-in stage answers every call the real one installs
const install = (mod['stage/api.js'] || { src: '' }).src.match(/function installApi\(\) \{\s*Object\.assign\(api, \{([\s\S]*?)\}\);/);
if (!install) fail('stage/api.js', 'installApi() with Object.assign(api, { … }) not found');
else {
  const calls = install[1].replace(/\/\/[^\n]*/g, '').replace(/\([^()]*\)/g, '').split(',').map(s => s.trim().split(':')[0].trim()).filter(Boolean);
  const stub = mod['stage/stub.js'].src;
  for (const c of calls) if (!new RegExp(`[\\s{,]${c}(\\s*:|\\s*\\()`).test(stub)) fail('stage/stub.js', `has no ${c}(), which stage/api.js installs`);
}

// index.html: what it links is there, and every stylesheet is linked
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const linked = [...html.matchAll(/<(?:link[^>]+href|script[^>]+src)="([^"#?]+)"/g)].map(m => m[1]).filter(u => !/^[a-z]+:/.test(u));
for (const u of linked) if (!fs.existsSync(path.join(APP, u))) fail('index.html', `links ${u}, which is not there`);
for (const c of fs.readdirSync(path.join(APP, 'css'))) if (c.endsWith('.css') && !linked.includes(`css/${c}`)) fail('index.html', `does not link css/${c}`);
if (!linked.includes('js/main.js')) fail('index.html', 'does not load js/main.js');
for (const f of files) if (!html.includes(`<link rel="modulepreload" href="js/${f}">`)) fail('index.html', `does not ask for js/${f} at once (add a modulepreload link)`);

const n = files.length, e = Object.values(mod).reduce((s, m) => s + m.exports.size, 0);
if (fails.length) { console.log(`structure: ${fails.length} problem(s) in ${n} modules\n  ` + fails.join('\n  ')); process.exit(1); }
console.log(`structure: ok (${n} modules, ${e} exports, all imported; layers base ← stage, base ← app; stub matches the stage's calls)`);
