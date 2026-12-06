// Fails if portal/roles.js and the copy inside portal/service/api/portal.js
// have drifted apart. The portal backend is a separate Vercel project and
// cannot import from the website, so the lists are duplicated on purpose;
// this is what stops the form offering a value the server would refuse.
//
//   node tools/check-roles.mjs

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const roles = createRequire(import.meta.url)(join(ROOT, 'portal/roles.js'));
const server = readFileSync(join(ROOT, 'portal/service/api/portal.js'), 'utf8');

function arrayLiteral(name) {
  const match = server.match(new RegExp('const ' + name + ' = (\\[[^\\]]*\\]);'));
  if (!match) throw new Error('could not find ' + name + ' in the portal function');
  return JSON.parse(match[1].replace(/'/g, '"'));
}
function objectKeys(name) {
  const start = server.indexOf('const ' + name + ' = {');
  if (start < 0) throw new Error('could not find ' + name + ' in the portal function');
  const open = server.indexOf('{', start);
  let depth = 0, i = open;
  for (; i < server.length; i++) {
    if (server[i] === '{') depth++;
    else if (server[i] === '}') { depth--; if (!depth) break; }
  }
  return [...server.slice(open, i + 1).matchAll(/'([a-z-]+)':\s*\{/g)].map(m => m[1]);
}

const checks = [
  ['SCHOOLS', roles.SCHOOLS.map(s => s.value), arrayLiteral('SCHOOLS')],
  ['COMMITTEES', roles.COMMITTEES.map(c => c.value), arrayLiteral('COMMITTEES')],
  ['INVESTOR_ROLES', roles.INVESTOR_ROLES.map(r => r.value), arrayLiteral('INVESTOR_ROLES')],
  ['CHAPTER_ROLES', roles.CHAPTER_ROLES.map(r => r.value), objectKeys('CHAPTER_ROLES')]
];

let bad = 0;
for (const [name, site, backend] of checks) {
  const same = JSON.stringify(site) === JSON.stringify(backend);
  console.log((same ? 'ok   ' : 'DRIFT') + ' ' + name);
  if (!same) {
    bad++;
    console.log('   portal/roles.js : ' + JSON.stringify(site));
    console.log('   portal function : ' + JSON.stringify(backend));
  }
}

// The admin-granting roles decide who can administer a chapter, so check the
// flags agree too, not just the names.
const siteAdmin = roles.CHAPTER_ROLES.filter(r => r.admin).map(r => r.value);
const backendAdmin = [...server.matchAll(/'([a-z-]+)':\s*\{\s*admin:\s*(true|false)\s*\}/g)]
  .filter(m => m[2] === 'true').map(m => m[1]);
const adminSame = JSON.stringify(siteAdmin) === JSON.stringify(backendAdmin);
console.log((adminSame ? 'ok   ' : 'DRIFT') + ' CHAPTER_ROLES admin flags');
if (!adminSame) {
  bad++;
  console.log('   portal/roles.js : ' + JSON.stringify(siteAdmin));
  console.log('   portal function : ' + JSON.stringify(backendAdmin));
}

process.exit(bad ? 1 : 0);
