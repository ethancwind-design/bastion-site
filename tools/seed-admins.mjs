#!/usr/bin/env node
// Creates the eight shared chapter logins (ColumbiaAdmin, HarvardAdmin, ...)
// through the deployed portal API.
//
// Nothing secret lives in this file. This repository is public, so the
// Society administrator credentials and the eight passwords are read from the
// environment, and the script refuses to run without them.
//
//   PORTAL_ENDPOINT=https://<your-portal>.vercel.app/api/portal \
//   BASTION_ADMIN_USER=... BASTION_ADMIN_PASS=... \
//   SEED_PASSWORDS=/path/to/passwords.txt \
//   node tools/seed-admins.mjs [--dry-run]
//
// passwords.txt is one "Login<whitespace>Password" pair per line. Keep it
// outside the repository, or at least out of git.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const roles = createRequire(import.meta.url)('../portal/roles.js');

const DRY = process.argv.includes('--dry-run');
const endpoint = process.env.PORTAL_ENDPOINT || '';
const adminUser = process.env.BASTION_ADMIN_USER || '';
const adminPass = process.env.BASTION_ADMIN_PASS || '';
const passwordFile = process.env.SEED_PASSWORDS || '';

function die(message) { console.error('\n  ' + message + '\n'); process.exit(1); }

if (!endpoint) die('Set PORTAL_ENDPOINT to the deployed /api/portal URL.');
if (!adminUser || !adminPass) die('Set BASTION_ADMIN_USER and BASTION_ADMIN_PASS to the Society administrator login.');
if (!passwordFile) die('Set SEED_PASSWORDS to a file of "Login Password" lines, kept outside this repository.');

// Login name per school: ColumbiaAdmin, PennAdmin, and so on.
const loginFor = school => (school === 'penn' ? 'Penn' : school[0].toUpperCase() + school.slice(1)) + 'Admin';

const wanted = roles.SCHOOLS.map(school => ({ school: school.value, label: school.label, username: loginFor(school.value) }));

const passwords = new Map();
for (const [index, line] of readFileSync(passwordFile, 'utf8').split('\n').entries()) {
  const text = line.trim();
  if (!text || text.startsWith('#')) continue;
  // Split once, on the first run of whitespace. Anything after it is the
  // password exactly as written: splitting on every run and rejoining would
  // quietly rewrite a password that contained a space.
  const match = /^(\S+)\s+(\S.*)$/.exec(text);
  if (!match) die('Line ' + (index + 1) + ' of the password file is not "Login Password".');
  const [, login, password] = match;
  if (password !== password.trim()) die('The password for ' + login + ' has trailing whitespace. Remove it, or it will not be the password you think.');
  passwords.set(login, password);
}
const missing = wanted.filter(entry => !passwords.has(entry.username)).map(entry => entry.username);
if (missing.length) die('No password given for: ' + missing.join(', '));
const weak = wanted.filter(entry => passwords.get(entry.username).length < 16).map(entry => entry.username);
if (weak.length) die('These are shared logins that are never forced to rotate, so they need at least 16 characters: ' + weak.join(', '));

async function call(action, body) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...body })
  });
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); }
  catch { die('The portal did not return JSON (HTTP ' + response.status + '):\n  ' + text.slice(0, 300)); }
  if (payload.error) die(action + ' failed: ' + payload.error);
  return payload.data ?? payload;
}

console.log('\n  Portal: ' + endpoint);
console.log('  ' + (DRY ? 'Dry run: showing what would be created.' : 'Creating eight shared chapter logins.') + '\n');

if (DRY) {
  for (const entry of wanted) console.log('    ' + entry.username.padEnd(16) + entry.label);
  console.log('\n  Nothing was sent. Drop --dry-run to create them.\n');
  process.exit(0);
}

const session = await call('adminLogin', { username: adminUser, password: adminPass });
if (!session.token) die('The Society administrator sign-in returned no session.');

let existing = await call('adminData', { token: session.token });

for (const entry of wanted) {
  const already = (existing.users || []).find(user => user.username.toLowerCase() === entry.username.toLowerCase());
  existing = await call('saveUser', {
    token: session.token,
    id: already ? already.id : '',
    name: entry.label + ' Chapter Login',
    username: entry.username,
    password: passwords.get(entry.username),
    school: entry.school,
    // President carries chapter administration; the account is scoped to this
    // one school by the server, exactly like a real officer.
    chapterRole: 'president',
    committee: roles.COMMITTEES[0].value,
    investorRole: 'member',
    classYear: '-',
    email: '',
    phone: '',
    active: true,
    isAdmin: false,
    serviceAccount: true
  });
  console.log('    ' + (already ? 'updated  ' : 'created  ') + entry.username.padEnd(16) + entry.label);
}

await call('logout', { token: session.token });

console.log('\n  Done. These eight stay off the public team pages and are not');
console.log('  asked to change their passwords. Store them in your password');
console.log('  manager, not in this repository.\n');
