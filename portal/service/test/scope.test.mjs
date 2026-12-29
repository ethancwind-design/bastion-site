// Tests for who may see and change what in the student portal.
//
//   node portal/service/test/scope.test.mjs
//
// The handler imports @vercel/blob, which only exists in the deployed
// function, so the test loads the module with that import stubbed and the
// internals exported. Everything under test is pure: no network, no storage.

import { pbkdf2Sync } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, '../api/portal.js');

// The contact backfill reads this once, when the module loads. Invented
// numbers: no real student's details belong in a test in a public repository.
process.env.SHEET_CONTACTS = JSON.stringify({
  'adam-polzien': { phone: '+1 (555) 014-0001', email: 'adam@example.edu' }
});

const src = readFileSync(SOURCE, 'utf8')
  .replace(/^import \{[^}]*\} from '@vercel\/blob';$/m,
    'const get = null, put = null; class BlobPreconditionFailedError extends Error {}')
  + '\nexport { action, applications, adminScope, adminData, migrate, responsibilitiesFor, mergeRoster, slugify, saveUser, PortalError };\n';

const dir = mkdtempSync(join(tmpdir(), 'portal-test-'));
const file = join(dir, 'portal.mjs');
writeFileSync(file, src);
// Most suites test per-person permissions, so they run with individual
// logins open; the client-login suite closes them again.
process.env.PORTAL_INDIVIDUAL_LOGINS = '1';
const portal = await import(pathToFileURL(file).href);

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); passed++; }
  catch (error) { console.log('  FAIL ' + name + '\n       ' + error.message); failed++; }
}
function assert(condition, message) { if (!condition) throw new Error(message || 'assertion failed'); }
function throws(fn, fragment) {
  try { fn(); } catch (error) {
    assert(error instanceof portal.PortalError, 'expected a PortalError, got: ' + error.message);
    assert(error.message.includes(fragment), 'expected message containing "' + fragment + '", got "' + error.message + '"');
    return;
  }
  throw new Error('expected a failure containing "' + fragment + '"');
}

const user = (over = {}) => ({
  id: over.id || 'u-' + Math.random().toString(36).slice(2),
  username: over.username || 'someone', name: 'Some One', active: true,
  school: 'columbia', committee: 'consumer-discretionary', chapterRole: 'member',
  investorRole: 'member', isAdmin: false, setupDone: false, photo: '',
  industry: '', target1: '', target2: '', target3: '', email: '', phone: '',
  classYear: '2030', responsibilities: '', salt: 'x', passwordHash: 'y', ...over
});

const world = () => {
  const columbiaPres = user({ id: 'cp', username: 'ldicrescenzo', school: 'columbia', chapterRole: 'president' });
  const columbiaMember = user({ id: 'cm', username: 'heechaute', school: 'columbia', chapterRole: 'vp-outreach' });
  const harvardPres = user({ id: 'hp', username: 'dadibi', school: 'harvard', chapterRole: 'president' });
  const harvardMember = user({ id: 'hm', username: 'rcasey', school: 'harvard', chapterRole: 'member', committee: 'real-estate' });
  return {
    users: [columbiaPres, columbiaMember, harvardPres, harvardMember],
    deliverables: [
      { id: 'd-col', title: 'Columbia work', assignee: 'cm', committee: '', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' },
      { id: 'd-har', title: 'Harvard work', assignee: 'hm', committee: '', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' },
      { id: 'd-gqs', title: 'Real estate committee work', assignee: '', committee: 'real-estate', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' }
    ],
    sessions: {}, attempts: {}
  };
};
const session = (state, id) => ({ kind: 'student', userId: id, user: state.users.find(u => u.id === id) });

// The master sign-in: the founder's account, signed in through the admin door.
const MASTER = { kind: 'student', master: true, user: { username: 'ewind', active: true } };
function plantMaster(state) {
  if (!state.users.some(u => u.id === 'ms')) state.users.push(user({ id: 'ms', username: 'ewind', school: 'penn', chapterRole: 'president', mustChangePassword: false }));
  state.sessions = { [require_hash('t')]: { kind: 'student', userId: 'ms', master: true, expires: Date.now() + 1e6 } };
}

console.log('\nadminScope');
test('the master sign-in covers every school', () => {
  const scope = portal.adminScope(MASTER);
  assert(scope.society === true, 'should be society-wide');
  assert(scope.schools.length === 8, 'should cover all eight schools');
});
test('chapter president administers only their own school', () => {
  const state = world();
  const scope = portal.adminScope(session(state, 'cp'));
  assert(scope && scope.society === false, 'should not be society-wide');
  assert(JSON.stringify(scope.schools) === '["columbia"]', 'should be Columbia only, got ' + JSON.stringify(scope.schools));
});
test('vice president of community outreach administers their own school', () => {
  const state = world();
  const scope = portal.adminScope(session(state, 'cm'));
  assert(scope && scope.society === false, 'outreach VP should hold a chapter scope');
  assert(JSON.stringify(scope.schools) === '["columbia"]', 'should be Columbia only, got ' + JSON.stringify(scope.schools));
});
test('ordinary member is not an administrator', () => {
  const state = world();
  assert(portal.adminScope(session(state, 'hm')) === null, 'member should get no admin scope');
});
test('an administrator signing in normally sees only their own chapter', () => {
  const state = world();
  state.users[0].isAdmin = true;
  const scope = portal.adminScope(session(state, 'cp'));
  assert(scope.society === false && scope.schools.join() === 'columbia', 'the normal sign-in reached the whole Society');
});
test('the master sign-in only opens for a master administrator', () => {
  const state = world();
  state.users[0].password = 'x';
  const outsider = { kind: 'student', master: true, user: state.users[0] };
  assert(portal.adminScope(outsider).society === false, 'a non-administrator reached the whole Society');
});

console.log('\nadminData');
test('society administrator sees every student', () => {
  const state = world();
  const data = portal.adminData(state, portal.adminScope(MASTER));
  assert(data.users.length === 4, 'expected 4 students, got ' + data.users.length);
});
test('chapter officer never receives another school’s students', () => {
  const state = world();
  const data = portal.adminData(state, portal.adminScope(session(state, 'cp')));
  assert(data.users.length === 2, 'expected 2 Columbia students, got ' + data.users.length);
  assert(data.users.every(u => u.school === 'columbia'), 'a non-Columbia student leaked');
});
test('chapter officer never receives another school’s deliverables', () => {
  const state = world();
  const data = portal.adminData(state, portal.adminScope(session(state, 'cp')));
  const ids = data.deliverables.map(d => d.id);
  assert(!ids.includes('d-har'), 'Harvard deliverable leaked to Columbia');
  assert(ids.includes('d-col'), 'Columbia deliverable missing');
});
test('committee deliverables reach only chapters sitting on that committee', () => {
  const state = world();
  const columbia = portal.adminData(state, portal.adminScope(session(state, 'cp'))).deliverables.map(d => d.id);
  const harvard = portal.adminData(state, portal.adminScope(session(state, 'hp'))).deliverables.map(d => d.id);
  assert(!columbia.includes('d-gqs'), 'no Columbia student is on quant, so it should not appear');
  assert(harvard.includes('d-gqs'), 'Harvard has a quant student, so it should appear');
});

console.log('\nsaveUser');
const save = (state, sess, input) => portal.action(state, { action: 'saveUser', token: 't', ...input }, '1.2.3.4');
const valid = { username: 'newperson', name: 'New Person', school: 'columbia', classYear: '2030', chapterRole: 'member', committee: 'consumer-discretionary', investorRole: 'member', active: true, password: 'a-long-enough-password' };

function asAdmin(state, input) {
  plantMaster(state);
  return save(state, null, input);
}
// The module hashes tokens with sha256; mirror that to plant a session.
import { createHash } from 'node:crypto';
function require_hash(value) { return createHash('sha256').update(String(value)).digest('hex'); }
function asUser(state, id, input) {
  state.sessions = { [require_hash('t')]: { kind: 'student', userId: id, expires: Date.now() + 1e6 } };
  return save(state, null, input);
}

test('society administrator may add a student at any school', () => {
  const state = world();
  const result = asAdmin(state, { ...valid, school: 'harvard' });
  assert(result.data.users.some(u => u.username === 'newperson' && u.school === 'harvard'), 'student was not added');
});
test('chapter officer may add a student at their own school', () => {
  const state = world();
  const result = asUser(state, 'cp', valid);
  assert(state.users.length === 5, 'student was not added to the store');
  // The reply is scoped, so the officer sees their own three, not all five.
  assert(result.data.users.length === 3, 'expected 3 Columbia students in the reply, got ' + result.data.users.length);
  assert(result.data.users.every(u => u.school === 'columbia'), 'reply leaked another school');
});
test('chapter officer may not add a student at another school', () => {
  const state = world();
  throws(() => asUser(state, 'cp', { ...valid, school: 'harvard' }), 'only manage your own chapter');
});
test('chapter officer may not edit a student at another school', () => {
  const state = world();
  throws(() => asUser(state, 'cp', { ...valid, id: 'hm', username: 'rcasey', school: 'harvard' }), 'another chapter');
});
test('a chapter officer asking for portal administrator gets nothing', () => {
  const state = world();
  asUser(state, 'cp', { ...valid, isAdmin: true });
  assert(state.users.find(u => u.username === 'newperson').isAdmin === false, 'isAdmin was granted from the form');
});
test('a chapter officer cannot promote themselves', () => {
  const state = world();
  asUser(state, 'cp', { ...valid, id: 'cp', username: 'ldicrescenzo', isAdmin: true });
  assert(state.users.find(u => u.id === 'cp').isAdmin === false, 'officer promoted themselves');
});
test('every saved account is active', () => {
  const state = world();
  asUser(state, 'cp', { ...valid, active: false });
  assert(state.users.find(u => u.username === 'newperson').active === true, 'account left inactive');
});
test('an unknown school is refused', () => {
  const state = world();
  throws(() => asAdmin(state, { ...valid, school: 'oxford' }), 'Choose a school');
});
test('an unknown chapter role is refused', () => {
  const state = world();
  throws(() => asAdmin(state, { ...valid, chapterRole: 'supreme-leader' }), 'Choose a chapter role');
});
test('an unknown committee is refused', () => {
  const state = world();
  throws(() => asAdmin(state, { ...valid, committee: 'crypto' }), 'Choose a committee');
});
test('an unknown committee standing is refused', () => {
  const state = world();
  throws(() => asAdmin(state, { ...valid, investorRole: 'ceo' }), 'Choose a committee standing');
});
test('responsibilities come from the role, not from the request', () => {
  const state = world();
  const result = asAdmin(state, { ...valid, chapterRole: 'president', investorRole: 'pm', responsibilities: 'whatever I typed' });
  const added = result.data.users.find(u => u.username === 'newperson');
  assert(!added.responsibilities.includes('whatever I typed'), 'typed responsibilities were stored');
  assert(added.responsibilities.includes('Run chapter meetings'), 'president duties missing');
  assert(added.responsibilities.includes('Mentor associate portfolio managers'), 'PM duties missing');
});
test('a duplicate login is refused', () => {
  const state = world();
  throws(() => asAdmin(state, { ...valid, username: 'ldicrescenzo' }), 'already in use');
});

console.log('\nhanded-out passwords');
function planted(state, id) {
  state.sessions = { [require_hash('t')]: { kind: 'student', userId: id, expires: Date.now() + 1e6 } };
}
test('an account given a password by an administrator must replace it', () => {
  const state = world();
  asAdmin(state, { ...valid, school: 'columbia' });
  const added = state.users.find(u => u.username === 'newperson');
  assert(added.mustChangePassword === true, 'the account was not flagged');
});
test('a flagged account cannot reach anything but the change itself', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  const result = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(result.error === 'password-change-required', 'expected the gate, got ' + JSON.stringify(result));
});
test('a flagged chapter officer cannot administer their chapter first', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  const result = portal.action(state, { action: 'saveUser', token: 't', ...valid }, '1.2.3.4');
  assert(result.error === 'password-change-required', 'officer reached saveUser on a handout password');
  assert(state.users.length === 4, 'a student was created despite the gate');
});
test('changing the password clears the flag', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  portal.action(state, { action: 'changePassword', token: 't', password: 'a-password-of-my-own' }, '1.2.3.4');
  assert(state.users[0].mustChangePassword === false, 'the flag survived the change');
  const after = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(!after.error, 'the officer is still gated after changing it');
});
test('any password is accepted, and administrators can see it', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  portal.action(state, { action: 'changePassword', token: 't', password: 'x' }, '1.2.3.4');
  assert(state.users[0].visiblePassword === 'x', 'password not visible');
  assert(portal.adminData(state, portal.adminScope(session(state, 'cp'))).users.find(u => u.id === 'cp').visiblePassword === 'x', 'officer cannot see it');
});
test('an empty password is refused', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  throws(() => portal.action(state, { action: 'changePassword', token: 't', password: '' }, '1.2.3.4'), 'Enter a password');
});
test('the Society administrator is not gated', () => {
  const state = world();
  state.users.forEach(u => { u.mustChangePassword = true; });
  plantMaster(state);
  const result = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(!result.error, 'the applications administrator was gated');
});

console.log('\ndeleteUser');
const del = (state, id) => portal.action(state, { action: 'deleteUser', token: 't', id }, '1.2.3.4');
test('a chapter officer removes a student in their own chapter', () => {
  const state = world();
  planted(state, 'cp');
  del(state, 'cm');
  assert(!state.users.some(u => u.id === 'cm'), 'the student is still there');
});
test("a chapter officer cannot remove another chapter's student", () => {
  const state = world();
  planted(state, 'cp');
  throws(() => del(state, 'hm'), 'another chapter');
  assert(state.users.some(u => u.id === 'hm'), 'the student was removed anyway');
});
test('nobody can remove their own account', () => {
  const state = world();
  planted(state, 'cp');
  throws(() => del(state, 'cp'), 'your own account');
});
test('a chapter officer cannot remove a portal administrator', () => {
  const state = world();
  state.users[1].isAdmin = true;
  planted(state, 'cp');
  throws(() => del(state, 'cm'), 'Society administrator');
});
test('the Society administrator can remove a portal administrator', () => {
  const state = world();
  state.users[1].isAdmin = true;
  plantMaster(state);
  del(state, 'cm');
  assert(!state.users.some(u => u.id === 'cm'), 'the administrator is still there');
});
test('removing a student frees their deliverable instead of losing it', () => {
  const state = world();
  planted(state, 'cp');
  del(state, 'cm');
  const task = state.deliverables.find(t => t.id === 'd-col');
  assert(task, 'the deliverable was deleted with the student');
  assert(task.assignee === '', 'the deliverable is still assigned to a deleted student');
  assert(task.committee === 'consumer-discretionary', 'the deliverable did not fall back to the committee');
});
test('removing a student ends their open sessions', () => {
  const state = world();
  planted(state, 'cp');
  state.sessions[require_hash('theirs')] = { kind: 'student', userId: 'cm', expires: Date.now() + 1e6 };
  del(state, 'cm');
  assert(!state.sessions[require_hash('theirs')], 'the removed student is still signed in');
});
test('removing an unknown student is refused', () => {
  const state = world();
  planted(state, 'cp');
  throws(() => del(state, 'nobody'), 'not found');
});

console.log('\nuploadPhoto');
const photo = (state, id, extra = {}) => portal.action(state, { action: 'uploadPhoto', token: 't', id, ...extra }, '1.2.3.4');
const BLOB = 'https://abc123.public.blob.vercel-storage.com/student-portal/photos/1-xyz.jpg';
test('a stored picture is recorded against the student', () => {
  const state = world();
  planted(state, 'cp');
  photo(state, 'cm', { photoUrl: BLOB });
  assert(state.users[1].photo === BLOB, 'the photograph was not recorded');
});
test('a picture for another chapter is refused', () => {
  const state = world();
  planted(state, 'cp');
  throws(() => photo(state, 'hm', { photoUrl: BLOB }), 'another chapter');
});
test('a photo URL from somewhere else is refused', () => {
  const state = world();
  planted(state, 'cp');
  throws(() => photo(state, 'cm', { photoUrl: 'https://example.com/evil.jpg' }), 'could not be stored');
  throws(() => photo(state, 'cm', { photoUrl: 'javascript:alert(1)' }), 'could not be stored');
  assert(state.users[1].photo === '', 'a foreign URL was recorded');
});
test('a photograph the website already publishes is accepted', () => {
  const state = world();
  planted(state, 'cp');
  photo(state, 'cm', { photoUrl: '/media/people/heechae-ute.jpg' });
  assert(state.users[1].photo === '/media/people/heechae-ute.jpg', 'the site photograph was refused');
  // One with a cache-busting query string, as data/people.json carries.
  photo(state, 'cm', { photoUrl: '/media/people/heechae-ute.jpg?v=2' });
  assert(state.users[1].photo.endsWith('?v=2'), 'a versioned site photograph was refused');
});
test('a path that climbs out of the media folder is refused', () => {
  const state = world();
  planted(state, 'cp');
  throws(() => photo(state, 'cm', { photoUrl: '/media/../portal/config.json' }), 'could not be stored');
  throws(() => photo(state, 'cm', { photoUrl: '/portal/config.json' }), 'could not be stored');
});
test('a photograph can be removed', () => {
  const state = world();
  state.users[1].photo = BLOB;
  planted(state, 'cp');
  photo(state, 'cm', { clear: true });
  assert(state.users[1].photo === '', 'the photograph was not removed');
});

console.log('\nsetupProfile');
const setup = (state, input) => portal.action(state, { action: 'setupProfile', token: 't', ...input }, '1.2.3.4');
const profile = { email: 'me@example.edu', phone: '+1 555 010 2030', industry: 'Investment Banking', target1: 'A', target2: 'B', target3: 'C' };
test('signing up records the email address and phone number', () => {
  const state = world();
  planted(state, 'cm');
  setup(state, profile);
  assert(state.users[1].email === 'me@example.edu', 'the email was not kept');
  assert(state.users[1].phone === '+1 555 010 2030', 'the phone number was not kept');
  assert(state.users[1].setupDone === true, 'the profile was not marked done');
});
test('signing up without a real email address is refused', () => {
  const state = world();
  planted(state, 'cm');
  throws(() => setup(state, { ...profile, email: '' }), 'email address');
  throws(() => setup(state, { ...profile, email: 'not-an-address' }), 'email address');
  assert(state.users[1].setupDone === false, 'the profile was saved anyway');
});
test('signing up without a real phone number is refused', () => {
  const state = world();
  planted(state, 'cm');
  throws(() => setup(state, { ...profile, phone: '' }), 'phone number');
  throws(() => setup(state, { ...profile, phone: '12345' }), 'phone number');
  assert(state.users[1].setupDone === false, 'the profile was saved anyway');
});
test('the industry and target firms are still required', () => {
  const state = world();
  planted(state, 'cm');
  throws(() => setup(state, { ...profile, target2: '' }), 'target2');
});

console.log('\npublishing the roster');
// The site holds things the portal has never heard of. Publishing must carry
// them through untouched.
const siteEntry = (over = {}) => ({
  slug: 'lela-dicrescenzo', name: 'Lela DiCrescenzo', school: 'columbia',
  committee: 'consumer-discretionary', investorRole: 'member', suffix: '',
  chapterRole: 'president', societyRole: '',
  linkedin: 'https://www.linkedin.com/in/lela-dicrescenzo-b72959371/',
  photo: '/media/people/lela-dicrescenzo.jpg', committeeOrder: 5,
  email: '', phone: '', classYear: '', ...over
});
const roster = (...entries) => ({ committees: [], schools: {}, people: entries });

test('a LinkedIn URL and photograph survive a publish', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.users[0].email = 'lela@example.edu';
  const { roster: out } = portal.mergeRoster(roster(siteEntry()), state, portal.adminScope(session(state, 'cp')));
  const lela = out.people.find(p => p.slug === 'lela-dicrescenzo');
  assert(lela.linkedin.includes('lela-dicrescenzo'), 'LinkedIn URL was lost');
  assert(lela.photo === '/media/people/lela-dicrescenzo.jpg', 'photograph was lost');
  assert(lela.committeeOrder === 5, 'grid position was lost');
  assert(!lela.email, 'a contact address must never reach the public roster');
});
test('an embedded data: photo never replaces the site photograph', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.users[0].photo = 'data:image/jpeg;base64,AAAA';
  const { roster: out, updated } = portal.mergeRoster(roster(siteEntry()), state, portal.adminScope(session(state, 'cp')));
  const lela = out.people.find(p => p.slug === 'lela-dicrescenzo');
  assert(lela.photo === '/media/people/lela-dicrescenzo.jpg', 'data: photo leaked: ' + lela.photo.slice(0, 30));
  const fixed = portal.mergeRoster(roster(siteEntry({ photo: 'data:image/jpeg;base64,AAAA' })), state, portal.adminScope(session(state, 'cp')));
  assert(!/^data:/.test(fixed.roster.people.find(p => p.slug === 'lela-dicrescenzo').photo), 'a published data: photo was not repaired');
});
test('contact details never reach the public roster', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.users[0].email = 'lela@example.edu';
  state.users[0].phone = '+1 555 010 2030';
  const { roster: out } = portal.mergeRoster(roster(siteEntry()), state, portal.adminScope(session(state, 'cp')));
  const lela = out.people.find(p => p.slug === 'lela-dicrescenzo');
  assert(!lela.email, 'the email address reached data/people.json');
  assert(!lela.phone, 'the phone number reached data/people.json');
});
test('a photograph uploaded in the portal replaces the one on the site', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.users[0].photo = 'https://abc123.public.blob.vercel-storage.com/student-portal/photos/1.jpg';
  const { roster: out, updated } = portal.mergeRoster(roster(siteEntry()), state, portal.adminScope(session(state, 'cp')));
  const lela = out.people.find(p => p.slug === 'lela-dicrescenzo');
  assert(lela.photo === state.users[0].photo, 'the uploaded photograph did not publish, got ' + lela.photo);
  assert(updated.includes('Lela DiCrescenzo'), 'the photograph change was not reported');
});
test('an account with no photograph does not blank the site one', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.users[0].photo = '';
  const { roster: out } = portal.mergeRoster(roster(siteEntry()), state, portal.adminScope(session(state, 'cp')));
  assert(out.people.find(p => p.slug === 'lela-dicrescenzo').photo === '/media/people/lela-dicrescenzo.jpg', 'the site photograph was blanked');
});
test('a co-founder suffix and Society title survive a publish', () => {
  const state = world();
  state.users[0].name = 'Fateh Arif Kerimli';
  const entry = siteEntry({ slug: 'fateh-arif-kerimli', name: 'Fateh Arif Kerimli', suffix: '&amp; Co-Founder', societyRole: 'Head of Risk' });
  const { roster: out } = portal.mergeRoster(roster(entry), state, portal.adminScope(session(state, 'cp')));
  const person = out.people.find(p => p.slug === 'fateh-arif-kerimli');
  assert(person.suffix === '&amp; Co-Founder', 'suffix was lost');
  assert(person.societyRole === 'Head of Risk', 'Society title was lost');
});
test('a chapter officer cannot publish over another chapter', () => {
  const state = world();
  state.users[2].name = 'Daniel Adibi';          // Harvard president
  state.users[2].email = 'changed@example.edu';
  const harvard = siteEntry({ slug: 'daniel-adibi', name: 'Daniel Adibi', school: 'harvard', email: 'original@example.edu' });
  const { roster: out, updated } = portal.mergeRoster(roster(harvard), state, portal.adminScope(session(state, 'cp')));
  const person = out.people.find(p => p.slug === 'daniel-adibi');
  assert(person.email === 'original@example.edu', 'a Columbia officer rewrote a Harvard entry');
  assert(!updated.includes('Daniel Adibi'), 'Harvard was reported as changed');
});
test('the Society administrator may publish every chapter', () => {
  const state = world();
  state.users[2].name = 'Daniel Adibi';
  state.users[2].email = 'changed@example.edu';
  state.users[2].classYear = '2028';
  const harvard = siteEntry({ slug: 'daniel-adibi', name: 'Daniel Adibi', school: 'harvard', classYear: '2026' });
  const { roster: out } = portal.mergeRoster(roster(harvard), state, portal.adminScope(MASTER));
  assert(out.people.find(p => p.slug === 'daniel-adibi').classYear === '2028', 'the Society publish did not land');
});
test('a student removed in the portal comes off the website', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  planted(state, 'cp');
  portal.action(state, { action: 'deleteUser', token: 't', id: 'cm' }, '1.2.3.4');
  state.removed = ['lela-dicrescenzo'];
  state.users = state.users.filter(u => u.id !== 'cp');
  const { roster: out, removed } = portal.mergeRoster(roster(siteEntry()), state, { society: false, schools: ['columbia'] });
  assert(removed.includes('Lela DiCrescenzo'), 'the removal was not reported, got ' + JSON.stringify(removed));
  assert(!out.people.some(p => p.slug === 'lela-dicrescenzo'), 'they are still on the website');
});
test('someone on the website with no account comes off it', () => {
  const state = world();
  // The portal is the only source of truth: a site entry no account matches
  // is dropped on the next publish for that chapter.
  const { roster: out, removed } = portal.mergeRoster(roster(siteEntry()), state, { society: false, schools: ['columbia'] });
  assert(removed.includes('Lela DiCrescenzo'), 'a site entry with no account stayed');
  assert(!out.people.some(p => p.slug === 'lela-dicrescenzo'), 'the entry is still on the website');
});
test('a website entry with no account in another chapter is left alone', () => {
  const state = world();
  const harvard = siteEntry({ slug: 'yi-an', name: 'Yi An', school: 'harvard' });
  const { roster: out } = portal.mergeRoster(roster(harvard), state, { society: false, schools: ['columbia'] });
  assert(out.people.some(p => p.slug === 'yi-an'), 'a Columbia publish removed a Harvard entry');
});
test('a LinkedIn link saved in the portal reaches the website, and a bad one is refused', () => {
  const state = world();
  const u = state.users.find(x => !x.serviceAccount);
  const scope = { society: true, schools: ['harvard','yale','princeton','penn','columbia','brown','dartmouth','cornell'] };
  const base = { id: u.id, name: u.name, school: u.school, chapterRole: u.chapterRole || 'member', committee: u.committee || 'energy', investorRole: u.investorRole || 'member' };
  let refused = false;
  try { portal.saveUser(state, { ...base, linkedin: 'https://example.com/me' }, scope); } catch (e) { refused = true; }
  assert(refused, 'a non-LinkedIn link was accepted');
  portal.saveUser(state, { ...base, linkedin: 'linkedin.com/in/some-one' }, scope);
  assert(u.linkedin === 'https://www.linkedin.com/in/some-one/', 'the link was not normalized: ' + u.linkedin);
  const { roster: out } = portal.mergeRoster(roster(), state, scope);
  assert(out.people.find(p => p.slug === portal.slugify(u.name)).linkedin === u.linkedin, 'the link did not reach the website');
});
test('the people only on the website are now portal accounts', () => {
  const state = portal.migrate({ users: [], sessions: {}, deliverables: [] });
  for (const [name, committee] of [['Angelina Xie', 'consumer-discretionary'], ['Yi An', 'health-care']]) {
    const u = state.users.find(x => x.name === name);
    assert(u && u.active && u.school === 'penn' && u.committee === committee, name + ' is not seeded on ' + committee);
  }
});
test('a removal does not reach another chapter', () => {
  const state = world();
  state.removed = ['daniel-adibi'];
  const harvard = siteEntry({ slug: 'daniel-adibi', name: 'Daniel Adibi', school: 'harvard' });
  const { roster: out, removed } = portal.mergeRoster(roster(harvard), state, { society: false, schools: ['columbia'] });
  assert(removed.length === 0, 'a Columbia publish removed a Harvard entry');
  assert(out.people.some(p => p.slug === 'daniel-adibi'), 'the Harvard entry is gone');
});
test('an account created again under the same name is not removed', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  state.removed = ['lela-dicrescenzo'];
  const { roster: out, removed } = portal.mergeRoster(roster(siteEntry()), state, { society: false, schools: ['columbia'] });
  assert(removed.length === 0, 'it removed someone who has an account again');
  assert(out.people.some(p => p.slug === 'lela-dicrescenzo'), 'the re-created person was deleted');
});
test('removing a chapter login is not a website removal', () => {
  const state = world();
  state.users[1].serviceAccount = true;
  planted(state, 'cp');
  portal.action(state, { action: 'deleteUser', token: 't', id: 'cm' }, '1.2.3.4');
  assert(!(state.removed || []).length, 'a chapter login was queued for website removal');
});
test('a student with no website entry is added', () => {
  const state = world();
  state.users[0].name = 'Brand New';
  const { roster: out, added } = portal.mergeRoster(roster(), state, portal.adminScope(session(state, 'cp')));
  assert(added.includes('Brand New'), 'the new student was not reported as added');
  const person = out.people.find(p => p.slug === 'brand-new');
  assert(person && person.linkedin === '' && person.photo === '', 'the new entry should start with no site fields');
});
test('an inactive student is left off the website', () => {
  const state = world();
  state.users.forEach(u => { u.active = false; });
  const { roster: out, added } = portal.mergeRoster(roster(), state, portal.adminScope(MASTER));
  assert(out.people.length === 0 && added.length === 0, 'an inactive student reached the website');
});
// Shared chapter logins (ColumbiaAdmin and the like). They sign in and
// administer, but they are not members and must never reach the website.
test('a service account is left off the website', () => {
  const state = world();
  asAdmin(state, { ...valid, name: 'Columbia Admin', username: 'ColumbiaAdmin', school: 'columbia', chapterRole: 'president', serviceAccount: true, password: 'Nimbus-Pinnacle-0000#' });
  const { roster: out, added } = portal.mergeRoster(roster(), state, portal.adminScope(MASTER));
  assert(!added.includes('Columbia Admin'), 'the service account was published as a person');
  assert(!out.people.some(p => p.slug === 'columbia-admin'), 'the service account reached the roster');
});
test('a service account is not forced to change its password', () => {
  const state = world();
  asAdmin(state, { ...valid, username: 'ColumbiaAdmin', school: 'columbia', serviceAccount: true, password: 'Nimbus-Pinnacle-0000#' });
  const added = state.users.find(u => u.username === 'ColumbiaAdmin');
  assert(added.serviceAccount === true, 'the flag was not stored');
  assert(added.mustChangePassword === false, 'a shared login was flagged for a forced change');
});
test('a service account administers its chapter straight away', () => {
  const state = world();
  asAdmin(state, { ...valid, username: 'ColumbiaAdmin', school: 'columbia', chapterRole: 'president', serviceAccount: true, password: 'Nimbus-Pinnacle-0000#' });
  planted(state, state.users.find(u => u.username === 'ColumbiaAdmin').id);
  const result = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(!result.error, 'expected no gate, got ' + JSON.stringify(result.error));
  assert(result.data.scope.schools.join() === 'columbia', 'wrong scope: ' + JSON.stringify(result.data.scope));
});
// A class year publishes back to the public team pages, so an account may be
// created without one rather than carrying a made-up value.
test('an account may be created with no class year', () => {
  const state = world();
  asAdmin(state, { ...valid, username: 'noyear', classYear: '' });
  const added = state.users.find(u => u.username === 'noyear');
  assert(added && added.classYear === '', 'a blank class year was refused or filled in');
});
test('a blank class year does not reach the website as a value', () => {
  const state = world();
  // A distinct name: the fixture's users otherwise share one, so they collapse
  // onto a single slug and the last one written would be the one found.
  state.users[0].name = 'Yearless Person';
  state.users[0].classYear = '';
  const { roster: out } = portal.mergeRoster(roster(), state, portal.adminScope(MASTER));
  const person = out.people.find(p => p.slug === 'yearless-person');
  assert(person, 'the account did not reach the roster at all');
  assert(person.classYear === '', 'expected a blank class year, got ' + JSON.stringify(person.classYear));
});
test('a chapter login needs no role, committee or standing', () => {
  const state = world();
  asAdmin(state, { username: 'Columbia', name: 'Columbia', school: 'columbia', active: true,
    serviceAccount: true, password: 'Nimbus-Pinnacle-0000#',
    chapterRole: '', committee: '', investorRole: '', classYear: '' });
  const login = state.users.find(u => u.username === 'Columbia');
  assert(login, 'the chapter login was refused for want of a role');
  assert(login.chapterRole === '' && login.committee === '' && login.investorRole === '', 'a chapter login was given member fields');
  assert(login.responsibilities === '', 'a chapter login was given duties');
});
test('a chapter login administers its chapter with no role at all', () => {
  const state = world();
  asAdmin(state, { username: 'Columbia', name: 'Columbia', school: 'columbia', active: true,
    serviceAccount: true, password: 'Nimbus-Pinnacle-0000#' });
  planted(state, state.users.find(u => u.username === 'Columbia').id);
  const result = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(!result.error, 'expected no gate, got ' + JSON.stringify(result.error));
  assert(result.data.scope.schools.join() === 'columbia', 'wrong scope: ' + JSON.stringify(result.data.scope));
});
test('a chapter login is never sent through profile setup', () => {
  const state = world();
  asAdmin(state, { username: 'Columbia', name: 'Columbia', school: 'columbia', active: true,
    serviceAccount: true, password: 'Nimbus-Pinnacle-0000#' });
  const login = state.users.find(u => u.username === 'Columbia');
  assert(login.setupDone === true, 'a chapter login would be asked to complete a profile');
});
test('a chapter login keeps no contact details or class year', () => {
  const state = world();
  asAdmin(state, { ...valid, username: 'Columbia', name: 'Columbia', school: 'columbia',
    serviceAccount: true, password: 'Nimbus-Pinnacle-0000#', classYear: '2030',
    email: 'chapter@example.edu', phone: '+1 555 010 2030' });
  const login = state.users.find(u => u.username === 'Columbia');
  assert(login.classYear === '' && !login.email && !login.phone, 'a chapter login kept member details');
});
test('an older chapter login loses the role it was seeded with', () => {
  const state = portal.migrate({
    users: [{ id: 's', username: 'Columbia', name: 'Columbia', active: true, school: 'columbia',
      serviceAccount: true, chapterRole: 'president', committee: 'consumer-discretionary',
      investorRole: 'member', responsibilities: 'Run chapter meetings', classYear: '2030' }],
    deliverables: [], sessions: {}, attempts: {}
  });
  const login = state.users[0];
  assert(login.chapterRole === '' && login.committee === '' && login.investorRole === '', 'the seeded role survived');
  const scope = portal.adminScope({ kind: 'student', userId: 's', user: login });
  assert(scope && scope.schools.join() === 'columbia', 'the chapter login lost its access with its role');
});
test('a chapter officer cannot create a service account', () => {
  const state = world();
  throws(() => asUser(state, 'cp', { ...valid, serviceAccount: true }), 'Only a Society administrator');
});
test('a chapter officer cannot turn an existing student into one', () => {
  const state = world();
  asUser(state, 'cp', { ...valid, id: 'cp', username: 'ldicrescenzo', name: 'Lela DiCrescenzo' });
  assert(state.users.find(u => u.id === 'cp').serviceAccount !== true, 'an officer flagged their own account');
});
test('publishing with nothing to change reports no difference', () => {
  const state = world();
  state.users[0].name = 'Lela DiCrescenzo';
  // Both Columbia students need an entry, or the other one counts as new.
  const entries = state.users.filter(u => u.school === 'columbia').map(u => siteEntry({
    slug: portal.slugify(u.name), name: u.name, school: u.school, committee: u.committee,
    chapterRole: u.chapterRole, investorRole: u.investorRole,
    email: u.email, phone: u.phone, classYear: u.classYear
  }));
  const { added, updated } = portal.mergeRoster(roster(...entries), state, portal.adminScope(session(state, 'cp')));
  assert(added.length === 0, 'reported an addition: ' + added.join(', '));
  assert(updated.length === 0, 'reported a change: ' + updated.join(', '));
});
test('names with accents and apostrophes make stable keys', () => {
  assert(portal.slugify('José Galindo') === 'jose-galindo', portal.slugify('José Galindo'));
  assert(portal.slugify('Maura O’Scannlain') === 'maura-oscannlain', portal.slugify('Maura O’Scannlain'));
});

console.log('\nmigrate');
test('legacy free-text accounts map onto the enums', () => {
  const state = portal.migrate({
    users: [{ id: 'old', username: 'old', name: 'Old Account', active: true,
      school: 'Columbia University', committee: 'Equities: Retail', role: 'Campus President' }],
    deliverables: [{ id: 'd', committee: 'Energy & Infrastructure' }], sessions: {}, attempts: {}
  });
  const u = state.users[0];
  assert(u.school === 'columbia', 'school not mapped, got ' + u.school);
  assert(u.committee === 'consumer-discretionary', 'committee not mapped, got ' + u.committee);
  assert(u.chapterRole === 'president', 'role not mapped, got ' + u.chapterRole);
  assert(u.investorRole === 'member', 'investor role not defaulted, got ' + u.investorRole);
  assert(u.responsibilities.includes('Run chapter meetings'), 'responsibilities not filled in');
  assert(u.role === undefined, 'legacy role field should be dropped');
  assert(state.deliverables[0].committee === 'energy', 'deliverable committee not mapped');
});
test('a migrated legacy president administers their chapter', () => {
  const state = portal.migrate({
    users: [{ id: 'old', username: 'old', name: 'Old', active: true,
      school: 'Columbia University', committee: 'Equities: Retail', role: 'Campus President' }],
    deliverables: [], sessions: {}, attempts: {}
  });
  const scope = portal.adminScope({ kind: 'student', userId: 'old', user: state.users[0] });
  assert(scope && JSON.stringify(scope.schools) === '["columbia"]', 'legacy president lost their scope');
});

console.log('\nportfolio managers and committees');
const call = (state, id, input) => {
  state.sessions = { [require_hash('t')]: { kind: 'student', userId: id, expires: Date.now() + 1e6 } };
  return portal.action(state, { token: 't', ...input }, '1.2.3.4');
};
const pmWorld = () => {
  const state = world();
  state.users.push(user({ id: 'pm', username: 'apm', school: 'penn', committee: 'real-estate', investorRole: 'pm' }));
  state.users.push(user({ id: 'pm2', username: 'apm2', school: 'yale', committee: 'real-estate', investorRole: 'pm' }));
  return state;
};
test('a PM sees their committee’s deliverables and no others', () => {
  const state = pmWorld();
  const ids = call(state, 'pm', { action: 'adminData' }).data.deliverables.map(d => d.id);
  assert(ids.includes('d-gqs') && ids.includes('d-har'), 'committee work missing');
  assert(!ids.includes('d-col'), 'another committee’s work leaked');
});
test('a PM receives no logins', () => {
  const state = pmWorld();
  assert(call(state, 'pm', { action: 'adminData' }).data.users.every(u => !('username' in u)), 'username leaked to a PM');
});
test('a PM can add a deliverable for their committee only', () => {
  const state = pmWorld();
  call(state, 'pm', { action: 'saveDeliverable', title: 'Pitch', deadline: '2027-02-01', committee: 'real-estate' });
  throws(() => call(state, 'pm', { action: 'saveDeliverable', title: 'Pitch', deadline: '2027-02-01', committee: 'consumer-discretionary' }), 'another committee');
});
test('an ordinary member has no working session even with individual logins open', () => {
  const state = pmWorld();
  throws(() => call(state, 'hm', { action: 'me' }), 'sign in again');
});
test('a PM cannot add or edit students', () => {
  const state = pmWorld();
  throws(() => call(state, 'pm', { action: 'saveUser', ...valid }), 'Administrator access required');
});
test('a PM changes standing on their committee but cannot move people', () => {
  const state = pmWorld();
  call(state, 'pm', { action: 'saveMembership', id: 'hm', committee: 'real-estate', investorRole: 'apm' });
  assert(state.users.find(u => u.id === 'hm').investorRole === 'apm', 'standing not changed');
  throws(() => call(state, 'pm', { action: 'saveMembership', id: 'hm', committee: 'materials', investorRole: 'member' }), 'Only chapter officers');
  throws(() => call(state, 'pm', { action: 'saveMembership', id: 'hm', committee: 'real-estate', investorRole: 'pm' }), 'standing');
});
test('a PM cannot change another PM or another committee', () => {
  const state = pmWorld();
  throws(() => call(state, 'pm', { action: 'saveMembership', id: 'pm2', committee: 'real-estate', investorRole: 'member' }), 'cannot change');
  throws(() => call(state, 'pm', { action: 'saveMembership', id: 'cm', committee: 'consumer-discretionary', investorRole: 'apm' }), 'cannot change');
});
test('an officer moves only their own chapter’s students', () => {
  const state = pmWorld();
  call(state, 'cp', { action: 'saveMembership', id: 'cm', committee: 'utilities', investorRole: 'pm' });
  assert(state.users.find(u => u.id === 'cm').committee === 'utilities', 'not moved');
  throws(() => call(state, 'cp', { action: 'saveMembership', id: 'hm', committee: 'utilities', investorRole: 'member' }), 'cannot change');
});
test('the committee directory carries no contact details', () => {
  const state = pmWorld();
  const data = call(state, 'pm', { action: 'committees' }).data;
  const quant = data.committees.find(c => c.slug === 'real-estate').members;
  assert(quant.length === 3, 'expected 3 on quant, got ' + quant.length);
  assert(quant.every(m => !('email' in m) && !('phone' in m)), 'contact details leaked');
  assert(quant.filter(m => m.id !== 'pm').every(m => m.edit === null || m.edit), 'edit rights malformed');
});
test('access follows the role', () => {
  const state = pmWorld();
  const pm = call(state, 'pm', { action: 'me' }).data.access;
  const vp = call(state, 'cm', { action: 'me' }).data.access;
  assert(!pm.students && pm.manageDeliverables && pm.applications, 'PM access wrong');
  assert(vp.students && vp.manageDeliverables && vp.applications && vp.calendar, 'VP access wrong');
});
test('a PM can set their own photo but not someone else’s', () => {
  const state = pmWorld();
  const url = '/api/portal?photo=0123abcd-0123-4567-89ab-0123456789ab.jpg';
  call(state, 'pm', { action: 'uploadPhoto', photoUrl: url });
  assert(state.users.find(u => u.id === 'pm').photo === url, 'own photo not set');
  throws(() => call(state, 'pm', { action: 'uploadPhoto', id: 'cm', photoUrl: url }), 'Administrator access required');
  throws(() => call(state, 'pm', { action: 'uploadPhoto', photoUrl: 'https://evil.example/x.jpg' }), 'could not be stored');
});
test('an officer sets photos in their chapter only', () => {
  const state = pmWorld();
  const url = '/media/people/x.jpg';
  call(state, 'cp', { action: 'uploadPhoto', id: 'cm', photoUrl: url });
  throws(() => call(state, 'cp', { action: 'uploadPhoto', id: 'hm', photoUrl: url }), 'another chapter');
});

console.log('\nquant committee retired');
test('quant members move to their new teams with their standing, and their work follows them', () => {
  const state = pmWorld();
  state.users.push(user({ id: 'aw', username: 'awatch', name: 'Andrew Watcharananan', school: 'columbia', committee: 'quantitative-strategies', investorRole: 'pm' }));
  state.users.push(user({ id: 'jg', username: 'jgalindo', name: 'José Galindo', school: 'penn', committee: 'Global Quantitative Strategies', investorRole: 'member' }));
  state.users.push(user({ id: 'nx', username: 'newq', name: 'Someone New', school: 'yale', committee: 'quantitative-strategies', investorRole: 'member' }));
  state.deliverables.push({ id: 'q1', title: 'Signal memo', assignee: 'aw', committee: 'quantitative-strategies', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' });
  portal.migrate(state);
  const get = id => state.users.find(u => u.id === id);
  assert(get('aw').committee === 'information-technology' && get('aw').investorRole === 'pm', 'Andrew not moved');
  assert(get('jg').committee === 'financials', 'José not moved: ' + get('jg').committee);
  assert(get('nx').committee === 'information-technology' && get('nx').investorRole === 'member', 'fallback wrong');
  assert(state.deliverables.find(t => t.id === 'q1').committee === 'information-technology', 'task did not follow');
  assert(!state.users.some(u => /quant/i.test(u.committee || '')), 'quant left over');
});

test('contact details from the sheet fill empty fields only', () => {
  const state = pmWorld();
  state.users.push(user({ id: 'ap', username: 'apolzien', name: 'Adam Polzien', school: 'penn', phone: '', email: '' }));
  state.users.push(user({ id: 'aw2', username: 'aw2', name: 'Adam Polzien', school: 'penn', phone: '+1 555 000 0000' }));
  portal.migrate(state);
  assert(state.users.find(u => u.id === 'ap').phone === '+1 (555) 014-0001', 'sheet phone not filled');
  assert(state.users.find(u => u.id === 'ap').email === 'adam@example.edu', 'sheet email not filled');
  assert(state.users.find(u => u.id === 'aw2').phone === '+1 555 000 0000', 'existing phone overwritten');
});

test('committees become GICS sectors; Fixed Income members spread out with their standing', () => {
  const state = pmWorld();
  state.users.push(user({ id: 'mt', username: 'mtrelles', name: 'Manuel Trelles', school: 'columbia', committee: 'fixed-income', investorRole: 'apm' }));
  state.users.push(user({ id: 'xx', username: 'xx', name: 'Nobody Listed', school: 'yale', committee: 'fixed-income', investorRole: 'member' }));
  state.users.push(user({ id: 'rw', username: 'rwatach', name: 'Ryan Watach', school: 'penn', committee: 'venture-capital', investorRole: 'pm' }));
  state.users.push(user({ id: 'rs', username: 'rsuonio', name: 'Rasmus Suonio', school: 'penn', committee: 'equities-tech', investorRole: 'member' }));
  state.users.push(user({ id: 'dbx', username: 'dbx', name: 'David Bratucu', school: 'penn', committee: 'equities-tech', investorRole: 'member' }));
  portal.migrate(state);
  const get = id => state.users.find(u => u.id === id);
  assert(get('mt').committee === 'communication-services' && get('mt').investorRole === 'apm', 'Manuel');
  assert(get('xx').committee === 'utilities', 'fallback');
  assert(get('rw').committee === 'communication-services' && get('rw').investorRole === 'pm', 'VC moved');
  assert(get('rs').committee === 'communication-services', 'Rasmus');
  assert(get('dbx').committee === 'information-technology', 'Tech renamed');
  get('rs').committee = 'financials'; portal.migrate(state);
  assert(get('rs').committee === 'financials', 'a later edit was overwritten');
});

console.log('\nclient login');
const withPassword = (u, pw) => { u.salt = 's-' + u.id; u.passwordHash = pbkdf2Sync(pw, u.salt, 210000, 32, 'sha256').toString('hex'); u.active = true; return u; };
const login = (state, username, password) => portal.action(state, { action: 'clientLogin', username, password }, '1.2.3.4');
const chapterLogin = (state, school) => { const u = withPassword(user({ id: 'cl-' + school, username: school + '-chapter', school, serviceAccount: true, chapterRole: '' }), 'pw-chapter'); state.users.push(u); return u; };
function closed(fn) { delete process.env.PORTAL_INDIVIDUAL_LOGINS; try { fn(); } finally { process.env.PORTAL_INDIVIDUAL_LOGINS = '1'; } }
test('a chapter login signs in and administers its own chapter', () => closed(() => {
  const state = pmWorld(); const cl = chapterLogin(state, 'columbia');
  const r = login(state, cl.username, 'pw-chapter');
  assert(r.data && r.data.token, 'chapter login refused: ' + JSON.stringify(r));
  const me = portal.action(state, { token: r.data.token, action: 'me' }, '1.2.3.4');
  assert(me.data && me.data.access.students, 'chapter login cannot administer its chapter');
  assert(!Object.values(state.sessions).some(s => s.master), 'chapter login was given master access');
}));
test('a chapter login sees every chapter, read-only outside its own, with no logins or contact details', () => closed(() => {
  const state = pmWorld(); const cl = chapterLogin(state, 'columbia');
  const token = login(state, cl.username, 'pw-chapter').data.token;
  const users = portal.action(state, { token, action: 'adminData' }, '1.2.3.4').data.users;
  const other = users.filter(u => u.school !== 'columbia');
  assert(other.length > 0, 'other chapters not shown');
  assert(other.every(u => u.readOnly && !('username' in u) && !('visiblePassword' in u) && !('email' in u) && !('phone' in u)), 'another chapter leaked logins or contacts');
  assert(!users.some(u => u.serviceAccount && u.school !== 'columbia'), 'another chapter login leaked');
  assert(users.filter(u => u.school === 'columbia').every(u => !u.readOnly), 'own chapter marked read-only');
  const harvard = state.users.find(u => u.id === 'hm');
  throws(() => portal.action(state, { token, action: 'saveUser', ...valid, id: harvard.id, school: 'harvard' }, '1.2.3.4'), 'another chapter');
  throws(() => portal.action(state, { token, action: 'saveUser', ...valid, school: 'harvard' }, '1.2.3.4'), 'own chapter');
}));
test('adding a student needs no login or password, and a name taken at another school still works', () => closed(() => {
  const state = pmWorld(); const cl = chapterLogin(state, 'columbia');
  const token = login(state, cl.username, 'pw-chapter').data.token;
  state.users.push(user({ id: 'twin', username: 'ztester', school: 'harvard', name: 'Zed Tester' }));
  const add = () => portal.action(state, { token, action: 'saveUser', id: '', name: 'Zed Tester', school: 'columbia', chapterRole: 'member', committee: 'information-technology', investorRole: 'member' }, '1.2.3.4');
  const r = add();
  assert(r.data, 'add failed: ' + JSON.stringify(r.error || r));
  const added = state.users.find(u => u.school === 'columbia' && u.name === 'Zed Tester');
  assert(added && added.username === 'ztester2', 'expected ztester2, got ' + (added && added.username));
  assert(added.passwordHash && !added.visiblePassword && !added.mustChangePassword, 'password handling wrong');
  assert(add().data && state.users.filter(u => u.name === 'Zed Tester').length === 3, 'second add failed');
}));
test('individual officers, PMs and members cannot sign in', () => closed(() => {
  const state = pmWorld();
  for (const id of ['cp', 'cm', 'hm', 'pm']) {
    const u = withPassword(state.users.find(x => x.id === id), 'pw-' + id);
    assert(login(state, u.username, 'pw-' + id).error === 'Invalid username or password.', id + ' got in');
  }
}));
test('existing individual sessions stop working', () => closed(() => {
  const state = pmWorld();
  for (const id of ['cp', 'pm', 'hm']) throws(() => call(state, id, { action: 'me' }), 'sign in again');
}));
test('the founder signs in through the same door and gets master access', () => closed(() => {
  const state = pmWorld(); plantMaster(state); state.sessions = {};
  withPassword(state.users.find(u => u.id === 'ms'), 'pw-master');
  const r = login(state, 'ewind', 'pw-master');
  assert(r.data && r.data.token, 'master refused');
  assert(Object.values(state.sessions).some(s => s.master), 'master flag missing');
}));
test('the old device-resume door is closed', () => {
  assert(portal.action(pmWorld(), { action: 'masterResume', deviceKey: 'x' }, '1.2.3.4').error, 'masterResume still works');
});
test('applications reach the right chapter, including hand-typed school names', () => closed(() => {
  const state = pmWorld(); const cl = chapterLogin(state, 'cornell');
  for (const school of ['Cornell University', 'cornell', 'Cornell Univ.', 'UPenn', 'Yale University'])
    portal.action(state, { action: 'recordApplication', name: 'A ' + school, school, email: 'a@b.co', phone: '1', committees: ['Energy'], contribution: 'x' }, '1.2.3.4');
  const data = portal.applications(state, { society: false, schools: ['cornell'] });
  assert(data.rows.length === 3, 'Cornell should see 3, saw ' + data.rows.length);
  const stored = state.applications.rows.map(r => r.School);
  assert(stored.includes('University of Pennsylvania') && stored.filter(x => x === 'Cornell University').length === 3, 'school names not normalised: ' + stored);
}));


console.log('\napplications');
test('anyone can record an application, and it lands in the right chapter', () => {
  const state = world();
  portal.action(state, { action: 'recordApplication', name: 'Pat Doe', school: 'Columbia University', email: 'pat@x.edu', phone: '1', committees: ['Fixed Income'], contribution: 'x' }, '1.2.3.4');
  portal.action(state, { action: 'recordApplication', name: 'Sam Roe', school: 'Harvard University', email: 'sam@x.edu' }, '1.2.3.4');
  const columbia = portal.applications(state, portal.adminScope(session(state, 'cp')));
  assert(columbia.rows.length === 1 && columbia.rows[0].includes('Pat Doe'), 'Columbia should see only its applicant');
  assert(portal.applications(state, portal.adminScope(MASTER)).rows.length === 2, 'master should see both');
});
test('an application without a name or email is refused', () => {
  const state = world();
  throws(() => portal.action(state, { action: 'recordApplication', name: '', email: 'x' }, '1.2.3.4'), 'Missing');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
