// Tests for who may see and change what in the student portal.
//
//   node portal/service/test/scope.test.mjs
//
// The handler imports @vercel/blob, which only exists in the deployed
// function, so the test loads the module with that import stubbed and the
// internals exported. Everything under test is pure: no network, no storage.

import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, '../api/portal.js');

const src = readFileSync(SOURCE, 'utf8')
  .replace(/^import \{[^}]*\} from '@vercel\/blob';$/m,
    'const get = null, put = null; class BlobPreconditionFailedError extends Error {}')
  + '\nexport { action, adminScope, adminData, migrate, responsibilitiesFor, PortalError };\n';

const dir = mkdtempSync(join(tmpdir(), 'portal-test-'));
const file = join(dir, 'portal.mjs');
writeFileSync(file, src);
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
  school: 'columbia', committee: 'equities-retail', chapterRole: 'member',
  investorRole: 'member', isAdmin: false, setupDone: false, photo: '',
  industry: '', target1: '', target2: '', target3: '', email: '', phone: '',
  classYear: '2030', responsibilities: '', salt: 'x', passwordHash: 'y', ...over
});

const world = () => {
  const columbiaPres = user({ id: 'cp', username: 'ldicrescenzo', school: 'columbia', chapterRole: 'president' });
  const columbiaMember = user({ id: 'cm', username: 'heechaute', school: 'columbia', chapterRole: 'vp-outreach' });
  const harvardPres = user({ id: 'hp', username: 'dadibi', school: 'harvard', chapterRole: 'president' });
  const harvardMember = user({ id: 'hm', username: 'rcasey', school: 'harvard', chapterRole: 'member', committee: 'quantitative-strategies' });
  return {
    users: [columbiaPres, columbiaMember, harvardPres, harvardMember],
    deliverables: [
      { id: 'd-col', title: 'Columbia work', assignee: 'cm', committee: '', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' },
      { id: 'd-har', title: 'Harvard work', assignee: 'hm', committee: '', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' },
      { id: 'd-gqs', title: 'Quant committee work', assignee: '', committee: 'quantitative-strategies', status: 'Open', deadline: '2027-01-01', completedBy: '', completedAt: '', reviewedAt: '' }
    ],
    sessions: {}, attempts: {}
  };
};
const session = (state, id) => ({ kind: 'student', userId: id, user: state.users.find(u => u.id === id) });

console.log('\nadminScope');
test('applications administrator covers every school', () => {
  const scope = portal.adminScope({ kind: 'admin' });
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
test('explicit portal administrator covers every school', () => {
  const state = world();
  state.users[3].isAdmin = true;
  const scope = portal.adminScope(session(state, 'hm'));
  assert(scope.society === true, 'explicit grant should be society-wide');
});

console.log('\nadminData');
test('society administrator sees every student', () => {
  const state = world();
  const data = portal.adminData(state, portal.adminScope({ kind: 'admin' }));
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
const valid = { username: 'newperson', name: 'New Person', school: 'columbia', classYear: '2030', chapterRole: 'member', committee: 'equities-retail', investorRole: 'member', active: true, password: 'a-long-enough-password' };

function asAdmin(state, input) {
  state.sessions = { [require_hash('t')]: { kind: 'admin', userId: '', expires: Date.now() + 1e6 } };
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
  assert(result.data.users.length === 5, 'student was not added');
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
test('chapter officer may not grant portal administrator', () => {
  const state = world();
  throws(() => asUser(state, 'cp', { ...valid, isAdmin: true }), 'Only a Society administrator');
});
test('chapter officer may not promote themselves', () => {
  const state = world();
  throws(() => asUser(state, 'cp', { ...valid, id: 'cp', username: 'ldicrescenzo', isAdmin: true }), 'Only a Society administrator');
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
test('the school name is refused as the replacement', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  throws(() => portal.action(state, { action: 'changePassword', token: 't', password: 'Columbia University' }, '1.2.3.4'), 'other than your school name');
});
test('a short replacement is refused', () => {
  const state = world();
  state.users[0].mustChangePassword = true;
  planted(state, 'cp');
  throws(() => portal.action(state, { action: 'changePassword', token: 't', password: 'short' }, '1.2.3.4'), '10 to 200');
});
test('the Society administrator is not gated', () => {
  const state = world();
  state.users.forEach(u => { u.mustChangePassword = true; });
  state.sessions = { [require_hash('t')]: { kind: 'admin', userId: '', expires: Date.now() + 1e6 } };
  const result = portal.action(state, { action: 'adminData', token: 't' }, '1.2.3.4');
  assert(!result.error, 'the applications administrator was gated');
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
  assert(u.committee === 'equities-retail', 'committee not mapped, got ' + u.committee);
  assert(u.chapterRole === 'president', 'role not mapped, got ' + u.chapterRole);
  assert(u.investorRole === 'member', 'investor role not defaulted, got ' + u.investorRole);
  assert(u.responsibilities.includes('Run chapter meetings'), 'responsibilities not filled in');
  assert(u.role === undefined, 'legacy role field should be dropped');
  assert(state.deliverables[0].committee === 'energy-infrastructure', 'deliverable committee not mapped');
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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
