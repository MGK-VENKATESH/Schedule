#!/usr/bin/env node
/* One command to bump the build everywhere.

   Round 30: the version used to be hand-edited in ten places — seven ?v= query
   strings in index.html, three in sw.js plus the cache name, and the assertions
   in tests/run.js. One missed edit shipped a mixed old/new build or an offline
   mismatch, and nothing caught it. sw.js now owns the number (BUILD), derives the
   cache name and its own shell URLs from it, and this tool rewrites the page's
   query strings to match.

   Usage:  node tools/bump-version.js        (r30 -> r31)
           node tools/bump-version.js r40    (set an exact build)
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const swPath = path.join(ROOT, 'sw.js');
const idxPath = path.join(ROOT, 'index.html');

const sw = fs.readFileSync(swPath, 'utf8');
const current = (sw.match(/const BUILD = '([^']+)'/) || [])[1];
if (!current) { console.error('sw.js has no `const BUILD = ...` line'); process.exit(1); }

let next = process.argv[2];
if (!next) {
  const m = current.match(/^r(\d+)$/);
  next = m ? 'r' + (Number(m[1]) + 1) : current + '-next';
}
if (!/^[A-Za-z0-9._-]+$/.test(next)) { console.error('build must be a simple token'); process.exit(1); }

let nextSw = sw.replace(/const BUILD = '[^']+';/, "const BUILD = '" + next + "';");
fs.writeFileSync(swPath, nextSw);

let idx = fs.readFileSync(idxPath, 'utf8');
const before = idx;
idx = idx.replace(/(\?v=)[A-Za-z0-9._-]+/g, '$1' + next);
fs.writeFileSync(idxPath, idx);

const changed = (before.match(/\?v=/g) || []).length;
console.log('build ' + current + ' -> ' + next);
console.log('  sw.js: BUILD, cache name and shell URLs derived from it');
console.log('  index.html: ' + changed + ' query string(s) rewritten');
console.log('Now run: npm test');
