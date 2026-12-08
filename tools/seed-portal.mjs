#!/usr/bin/env node
// Seeds the student portal: member accounts from data/people.json, and
// the eight shared chapter logins (ColumbiaAdmin and so on).
//
// Nothing secret lives in this file. This repository is public, so the Society
// administrator credentials and the eight chapter-login passwords are read
// from the environment, and the script refuses to run without them.
//
//   PORTAL_ENDPOINT=https://<your-portal>.vercel.app/api/portal \
//   BASTION_ADMIN_USER=... BASTION_ADMIN_PASS=... \
//   SEED_PASSWORDS=/path/to/passwords.txt \
//   node tools/seed-portal.mjs [--dry-run] [--students] [--chapter-logins]
//
// With neither --students nor --chapter-logins, it does both.
//
// passwords.txt is one "Login<whitespace>Password" pair per line, for the
// eight chapter logins only. Keep it outside the repository.
//
// Member accounts are created on their school name as the handed-out
// password, which the portal forces them to replace at first sign-in.
//
// Re-running is safe. An account that already exists is updated in place and
// its password is left alone, so nobody is knocked back to the handout.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const roles = require_('../portal/roles.js');
const people = require_('../data/people.json');

const argv = new Set(process.argv.slice(2));
const DRY = argv.has('--dry-run');
const only = { students: argv.has('--students'), chapterLogins: argv.has('--chapter-logins') };
if (!only.students && !only.chapterLogins) { only.students = true; only.chapterLogins = true; }

const endpoint = process.env.PORTAL_ENDPOINT || '';
const adminUser = process.env.BASTION_ADMIN_USER || '';
const adminPass = process.env.BASTION_ADMIN_PASS || '';
const passwordFile = process.env.SEED_PASSWORDS || '';

function die(message) { console.error('\n  ' + message + '\n'); process.exit(1); }

if (!endpoint) die('Set PORTAL_ENDPOINT to the deployed /api/portal URL.');
if (!adminUser || !adminPass) die('Set BASTION_ADMIN_USER and BASTION_ADMIN_PASS to the Society administrator login.');

const SCHOOLS = new Set(roles.SCHOOLS.map(s => s.value));
const COMMITTEES = new Set(roles.COMMITTEES.map(c => c.value));
const CHAPTER_ROLES = new Set(roles.CHAPTER_ROLES.map(r => r.value));
const INVESTOR_ROLES = new Set(roles.INVESTOR_ROLES.map(r => r.value));
// The chapter login is just the school: Yale, Harvard, UPenn. No spaces, no
// suffix. The account itself carries the chapter, so nothing else is needed.
const CHAPTER_LOGIN_NAME = { penn: 'UPenn' };
const loginFor = school => CHAPTER_LOGIN_NAME[school] || school[0].toUpperCase() + school.slice(1);

// ---- the eight shared chapter logins -------------------------------------
const chapterLogins = [];
if (only.chapterLogins) {
  if (!passwordFile) die('Set SEED_PASSWORDS to a file of "Login Password" lines, kept outside this repository.');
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
  for (const school of roles.SCHOOLS) {
    const username = loginFor(school.value);
    const password = passwords.get(username);
    if (!password) die('No password given for ' + username + '.');
    // These are never forced to rotate, so they carry the whole weight.
    if (password.length < 12) die(username + ' needs at least 12 characters: it is a shared login that is never asked to change.');
    chapterLogins.push({
      label: school.label, username, password,
      payload: {
        // A chapter login is a way in, not a member: no role, no committee,
        // no standing, nothing the public team pages care about.
        name: school.label + ' Chapter Login', username, password,
        school: school.value,
        active: true, isAdmin: false, serviceAccount: true
      }
    });
  }
}

// ---- member accounts -----------------------------------------------------
const members = [];
const unassigned = [];
if (only.students) {
  const seen = new Map();
  for (const person of people.people) {
    if (!person.school) continue;
    const where = person.name;
    if (!SCHOOLS.has(person.school)) die('Unknown school for ' + where + ': ' + person.school);
    if (!person.committee) { unassigned.push(where); continue; }
    if (!COMMITTEES.has(person.committee)) die('Unknown committee for ' + where + ': ' + person.committee);
    const chapterRole = person.chapterRole || 'member';
    const investorRole = person.investorRole || 'member';
    if (!CHAPTER_ROLES.has(chapterRole)) die('Unknown chapter role for ' + where + ': ' + chapterRole);
    if (!INVESTOR_ROLES.has(investorRole)) die('Unknown committee standing for ' + where + ': ' + investorRole);

    const username = roles.proposeUsername(person.name);
    if (!username) die('Could not derive a login for ' + where + '.');
    // Two people whose initial and surname collide would silently overwrite
    // one another, so stop rather than create the wrong account.
    if (seen.has(username)) die('Both ' + seen.get(username) + ' and ' + where + ' derive the login "' + username + '". Give one of them a different login by hand first.');
    seen.set(username, where);

    const name = loginFor(person.school);
    if (username.toLowerCase() === name.toLowerCase()) die(where + ' derives the login "' + username + '", which collides with a chapter login.');

    members.push({
      name: person.name, username, school: person.school,
      payload: {
        name: person.name, username,
        // The school name, which the portal forces them to replace at first
        // sign-in. It is guessable from the public site, which is the point
        // of the forced change.
        password: roles.schoolLabel(person.school),
        school: person.school, chapterRole, investorRole, committee: person.committee,
        // Blank rather than invented: these publish back to the public team
        // pages, and data/people.json has none of them.
        classYear: person.classYear || '', email: person.email || '', phone: person.phone || '',
        active: true, isAdmin: false, serviceAccount: false
      }
    });
  }
}

async function call(action, body) {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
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
console.log('  ' + members.length + ' member accounts, ' + chapterLogins.length + ' chapter logins.');
if (unassigned.length) console.log('  Skipped until assigned a research team: ' + unassigned.join(', '));
console.log();

if (DRY) {
  for (const entry of chapterLogins) console.log('    chapter   ' + entry.username.padEnd(18) + entry.label);
  for (const entry of members) console.log('    member    ' + entry.username.padEnd(18) + entry.name);
  console.log('\n  Nothing was sent. Drop --dry-run to apply.\n');
  process.exit(0);
}

const session = await call('adminLogin', { username: adminUser, password: adminPass });
if (!session.token) die('The Society administrator sign-in returned no session.');

let state = await call('adminData', { token: session.token });
const byName = () => new Map((state.users || []).map(user => [user.username.toLowerCase(), user]));

let created = 0, updated = 0;
for (const entry of [...chapterLogins, ...members]) {
  const existing = byName().get(entry.username.toLowerCase());
  const payload = { ...entry.payload, token: session.token, id: existing ? existing.id : '' };
  // Never resend a password for an account that already exists: that would
  // reset someone back to the handout and re-flag the forced change.
  if (existing) delete payload.password;
  state = await call('saveUser', payload);
  if (existing) { updated++; } else { created++; }
  console.log('    ' + (existing ? 'updated  ' : 'created  ') + entry.username.padEnd(18) + entry.payload.name);
}

await call('logout', { token: session.token });

console.log('\n  ' + created + ' created, ' + updated + ' updated.');
if (members.length) console.log('  Members sign in with their school name and must replace it at once.');
if (chapterLogins.length) console.log('  Chapter logins stay off the public team pages and keep their passwords.');
console.log('  Store the chapter-login passwords in a password manager, not in this repository.\n');
