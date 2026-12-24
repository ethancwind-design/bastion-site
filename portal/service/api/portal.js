import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { createHash, pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const ADMIN_ENDPOINT = 'https://script.google.com/macros/s/AKfycbx-5JAkwXLPn2lSf8S6YmUPRGSe6agOHyMK9cB9wwMdCgqHth16wcEjSkdfMlWqdK8SwA/exec';
const DATA_PATH = process.env.PORTAL_DATA_PATH || 'student-portal/state.json';
const SESSION_MS = 12 * 60 * 60 * 1000;
const PHOTO_DIR = 'student-portal/photos/';
const WRITES = new Set(['studentLogin', 'adminLogin', 'clientLogin', 'logout', 'setupProfile', 'updateProfile', 'completeDeliverable', 'saveUser', 'resetProfile', 'saveDeliverable', 'reviewDeliverable', 'changePassword', 'saveChapterEvent', 'deleteChapterEvent', 'deleteUser', 'uploadPhoto', 'saveMembership', 'recordApplication', 'masterResume']);
const USER_FIELDS = ['id', 'username', 'active', 'name', 'school', 'classYear', 'committee', 'chapterRole', 'investorRole', 'responsibilities', 'email', 'phone', 'isAdmin', 'setupDone', 'mustChangePassword', 'serviceAccount', 'industry', 'target1', 'target2', 'target3', 'photo', 'visiblePassword'];

// Kept in step by hand with portal/roles.js on the website: this function is
// deployed as its own Vercel project and cannot import from the site.
// tools/check-roles.mjs fails the build if the two copies drift apart.
const SCHOOLS = ['harvard', 'yale', 'princeton', 'penn', 'columbia', 'brown', 'cornell', 'dartmouth'];
// Lowercased, for refusing the handout password as a replacement for itself.
const SCHOOL_LABEL = {
  harvard: 'harvard university', yale: 'yale university', princeton: 'princeton university',
  penn: 'university of pennsylvania', columbia: 'columbia university', brown: 'brown university',
  cornell: 'cornell university', dartmouth: 'dartmouth college'
};
// The eleven GICS sectors (December 2026).
const COMMITTEES = ['energy', 'materials', 'industrials', 'consumer-discretionary', 'consumer-staples', 'health-care', 'financials', 'information-technology', 'communication-services', 'utilities', 'real-estate'];
const INVESTOR_ROLES = ['pm', 'apm', 'member'];
// admin: true means holding this role administers that person's own chapter.
const CHAPTER_ROLES = {
  'president': { admin: true },
  'vp-internal': { admin: true },
  'vp-external': { admin: true },
  'vp-outreach': { admin: true },
  'member': { admin: false }
};
const RESPONSIBILITIES = {
  'president': ['Represent the chapter to the Society and to the university.', 'Run chapter meetings and set the term calendar.', 'Approve new member applications for the chapter.', 'Keep the chapter roster and officer list current in the portal.'],
  'vp-internal': ['Run member education and the curriculum for the chapter.', 'Track deliverable completion and follow up on overdue work.', 'Maintain attendance and member standing records.', 'Stand in for the president when they are unavailable.'],
  'vp-external': ['Own relationships with sponsors, alumni, and partner firms.', 'Arrange treks, speakers, and recruiting events for the chapter.', 'Coordinate with the Society on cross-chapter partnerships.'],
  'vp-outreach': ['Run recruiting and interest events on campus.', 'Manage the chapter’s presence on social channels.', 'Welcome and onboard new members.'],
  'member': ['Complete assigned committee deliverables by their deadlines.', 'Attend chapter meetings and committee sessions.', 'Contribute research to the committee’s coverage.']
};
const INVESTOR_RESPONSIBILITIES = {
  'pm': ['Set coverage priorities and the research agenda for the committee.', 'Review and sign off on committee pitches before they go to the fund.', 'Mentor associate portfolio managers and members.'],
  'apm': ['Lead individual pitches and supervise member research.', 'Support the portfolio manager in running committee sessions.'],
  'member': []
};
function responsibilitiesFor(chapterRole, investorRole) {
  return [...(RESPONSIBILITIES[chapterRole] || []), ...(INVESTOR_RESPONSIBILITIES[investorRole] || [])].join('\n');
}

class PortalError extends Error {}
function fail(message) { throw new PortalError(message); }
function clean(value, label, max, required = false) {
  const text = String(value || '').trim();
  if ((required && !text) || text.length > max) fail('Check ' + label + '.');
  return text;
}
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
function passwordHash(password, salt) { return pbkdf2Sync(password, salt, 210000, 32, 'sha256').toString('hex'); }
function matchesPassword(password, user) {
  const candidate = Buffer.from(passwordHash(password, user?.salt || 'unrecognized-account'), 'hex');
  const saved = Buffer.from(user?.passwordHash || '0'.repeat(64), 'hex');
  return candidate.length === saved.length && timingSafeEqual(candidate, saved);
}
function committeeKey(value) { return String(value || '').trim().toLowerCase(); }
function safeUser(user) { return Object.fromEntries(USER_FIELDS.map(key => [key, user[key] ?? ''])); }
function tokenHash(value) { return hash(String(value || '')); }
function requireSession(state, token) {
  const session = state.sessions[tokenHash(token)];
  // Every session belongs to a portal account. The old shared admin sign-in
  // is gone, so any session left over from it simply stops working.
  if (!session || session.expires < Date.now() || session.kind !== 'student') fail('Please sign in again.');
  const user = state.users.find(item => item.id === session.userId && item.active);
  if (!user) fail('This account is inactive.');
  // Student accounts are switched off: only officers and the Society's
  // administrators keep a working session.
  if (!canSignIn(user)) fail('Please sign in again.');
  return { ...session, user };
}
function requireStudent(session) {
  if (session.kind !== 'student') fail('Student sign-in required.');
  return session.user;
}
// What a signed-in session is allowed to administer. The applications
// administrator and an explicit portal administrator cover the whole Society;
// a chapter president or internal/external vice president covers their own
// school and nothing else.
function adminScope(session) {
  // The whole Society is visible only through the master sign-in. The same
  // person signing in normally sees their own chapter, like any officer.
  if (session.master && isMaster(session.user)) return { society: true, schools: SCHOOLS.slice(), view: SCHOOLS.slice() };
  const user = session.user;
  // A shared chapter login has no role to grant it anything: administering
  // the one chapter it belongs to is the whole of what it is for.
  // It sees every chapter's roster (view) but changes only its own (schools).
  if (user && user.serviceAccount && SCHOOLS.includes(user.school)) {
    return { society: false, schools: [user.school], view: SCHOOLS.slice() };
  }
  if (user && (CHAPTER_ROLES[user.chapterRole] || {}).admin && SCHOOLS.includes(user.school)) {
    return { society: false, schools: [user.school] };
  }
  return null;
}
// Who may use the master sign-in: accounts marked isAdmin, and the founder's
// login by default. Set PORTAL_MASTER_ADMINS to change the list.
const MASTER_ADMINS = new Set(String(process.env.PORTAL_MASTER_ADMINS || 'ewind').split(',').map(name => name.trim().toLowerCase()).filter(Boolean));
function isMaster(user) {
  return !!user && !user.serviceAccount && (user.isAdmin === true || MASTER_ADMINS.has(String(user.username || '').toLowerCase()));
}
function requireAdmin(session) {
  const scope = adminScope(session);
  if (!scope) fail('Administrator access required.');
  return scope;
}
// A committee's portfolio manager runs that committee: its deliverables, the
// standing of the people on it, and the applications from their own school.
// Chapter officers are never PMs (leadership sits on committees as members),
// so the two kinds of access do not overlap.
function pmCommittee(session) {
  const user = session.kind === 'student' ? session.user : null;
  return user && !user.serviceAccount && user.investorRole === 'pm' && COMMITTEES.includes(user.committee) ? user.committee : '';
}
// Who may manage deliverables: officers for their chapter, a PM for their
// committee. Everything deliverable-shaped is checked against this.
function manageScope(session) {
  const scope = adminScope(session);
  if (scope) return scope;
  const committee = pmCommittee(session);
  return committee ? { society: false, schools: [], committees: [committee] } : null;
}
function requireManage(session) {
  const scope = manageScope(session);
  if (!scope) fail('Only officers and portfolio managers can manage deliverables.');
  return scope;
}
// The scope applications are filtered by: an officer's chapter, or the
// school of the PM reading them.
function applicationScope(session) {
  const scope = adminScope(session);
  if (scope) return scope;
  return pmCommittee(session) ? { society: false, schools: [session.user.school] } : null;
}
// What the signed-in person can open. The portal's sidebar is built from this
// and nothing else, and every action re-checks on its own.
function accessFor(session) {
  const admin = adminScope(session);
  const committee = pmCommittee(session);
  const user = session.kind === 'student' ? session.user : null;
  return {
    kind: session.master && admin && admin.society ? 'master' : user && user.serviceAccount ? 'chapter' : 'member',
    society: !!(admin && admin.society),
    schools: admin ? admin.schools : [],
    students: !!admin,
    manageDeliverables: !!(admin || committee),
    applications: !!(admin || committee),
    calendar: !!(user && isOfficer(user)),
    pmCommittee: committee
  };
}
// Chapter presidents run their chapter's calendar and roster. National
// leadership is the Society-wide portal administrators.
function isOfficer(user) {
  if (!user || !SCHOOLS.includes(user.school)) return false;
  return user.serviceAccount === true || !!(CHAPTER_ROLES[user.chapterRole] || {}).admin;
}
// Eight shared chapter logins, one per school, are the only way in, plus the
// founder's own administrator account. Individual student, officer and PM
// accounts stay on file (they feed the team pages) but cannot sign in.
// Setting PORTAL_INDIVIDUAL_LOGINS=1 reopens individual officer and PM logins.
function proposeUsername(fullName) {
  const parts = String(fullName || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z\s'-]/g, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const tidy = v => v.toLowerCase().replace(/[^a-z]/g, '');
  return parts.length === 1 ? tidy(parts[0]) : tidy(parts[0][0] + parts[parts.length - 1]);
}
function canSignIn(user) {
  if (!user) return false;
  if ((user.serviceAccount === true && SCHOOLS.includes(user.school)) || isMaster(user)) return true;
  if (process.env.PORTAL_INDIVIDUAL_LOGINS !== '1') return false;
  return isOfficer(user) || (!user.serviceAccount && user.investorRole === 'pm' && COMMITTEES.includes(user.committee));
}
function sameChapter(a, b) { return !!a.school && a.school === b.school; }
function requireOfficer(session) {
  const user = requireStudent(session);
  if (!isOfficer(user)) fail('Only chapter officers can change the calendar.');
  return user;
}
function chapterEvents(state, user) {
  return (state.events || []).filter(event => event.school === user.school).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}
function chapterData(state, user) {
  const members = state.users.filter(member => member.active && sameChapter(user, member)).map(member => {
    const profile = safeUser(member);
    delete profile.username;
    return profile;
  });
  return { members, events: chapterEvents(state, user) };
}
function newSession(state, kind, userId = '', master = false) {
  for (const [key, session] of Object.entries(state.sessions)) if (session.expires < Date.now()) delete state.sessions[key];
  const token = randomBytes(32).toString('base64url');
  state.sessions[tokenHash(token)] = { kind, userId, master, expires: Date.now() + SESSION_MS };
  return { token };
}
function dashboard(state, user) {
  const team = state.users.filter(item => item.active && item.committee && committeeKey(item.committee) === committeeKey(user.committee));
  const deliverables = state.deliverables.filter(item => item.assignee === user.id || (!item.assignee && item.committee && committeeKey(item.committee) === committeeKey(user.committee)));
  return {
    profile: safeUser(user),
    team: team.map(({ name, chapterRole, investorRole, email, phone, photo }) =>
      ({ name, chapterRole, investorRole, email, phone, photo })),
    deliverables,
    events: chapterEvents(state, user),
    // The people a member goes to first: their chapter's officers.
    leaders: state.users.filter(item => item.active && !item.serviceAccount && item.school === user.school && (CHAPTER_ROLES[item.chapterRole] || {}).admin)
      .map(({ name, chapterRole, email, phone, photo }) => ({ name, chapterRole, email, phone, photo })),
    access: accessFor({ kind: 'student', user })
  };
}
// Rows outside the caller's scope never leave the server, so a chapter
// officer's browser is not trusted to hide another school's students.
function adminData(state, scope) {
  if (scope.committees) {
    const users = state.users.filter(user => user.active && !user.serviceAccount && scope.committees.includes(user.committee));
    const ids = new Set(users.map(user => user.id));
    const deliverables = state.deliverables.filter(task => task.assignee ? ids.has(task.assignee) : scope.committees.includes(task.committee));
    return { users: users.map(user => { const row = safeUser(user); delete row.username; delete row.visiblePassword; return row; }), deliverables, scope };
  }
  if (scope.society) return { users: state.users.map(safeUser), deliverables: state.deliverables, scope };
  const visible = state.users.filter(user => scope.schools.includes(user.school));
  // Other chapters' people, read-only: who they are and where they sit, but
  // no logins, passwords or contact details, and no chapter logins at all.
  const others = (scope.view || []).length ? state.users.filter(user => user.active && !user.serviceAccount
    && !scope.schools.includes(user.school) && scope.view.includes(user.school)).map(user => {
    const row = safeUser(user);
    for (const key of ['username', 'visiblePassword', 'email', 'phone', 'mustChangePassword', 'isAdmin']) delete row[key];
    row.readOnly = true; return row;
  }) : [];
  const ids = new Set(visible.map(user => user.id));
  const committees = new Set(visible.map(user => committeeKey(user.committee)).filter(Boolean));
  const deliverables = state.deliverables.filter(task =>
    task.assignee ? ids.has(task.assignee) : committees.has(committeeKey(task.committee)));
  return { users: visible.map(safeUser).concat(others), deliverables, scope };
}
// Photos are kept in the private Blob store and served by this function at
// /api/portal?photo=<id>. Older ones may be public Blob URLs or site paths.
const PHOTO_URL = /^(\/api\/portal\?photo=[a-f0-9-]{36}\.(jpg|png)|https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[\w./%-]+|\/media\/[\w./-]+\.(jpe?g|png|webp)(\?[\w=&.-]*)?)$/i;

// Who may change a student's committee or standing. Officers move their own
// chapter's students anywhere; a PM changes standings on their committee but
// cannot make another PM or touch one.
function membershipRights(session, user) {
  const admin = adminScope(session);
  if (admin && admin.schools.includes(user.school)) return { move: true, roles: INVESTOR_ROLES };
  const committee = pmCommittee(session);
  if (committee && user.committee === committee && user.investorRole !== 'pm') return { move: false, roles: ['apm', 'member'] };
  return null;
}
// Every committee and who sits on it, for everyone signed in. Contact
// details stay out: the committee page is a directory, not a phone book.
function committeesData(state, session) {
  const people = state.users.filter(user => user.active && !user.serviceAccount && user.committee);
  return {
    committees: COMMITTEES.map(slug => ({
      slug,
      members: people.filter(user => user.committee === slug).map(user => ({
        id: user.id, name: user.name, school: user.school, classYear: user.classYear,
        chapterRole: user.chapterRole, investorRole: user.investorRole, photo: user.photo,
        edit: membershipRights(session, user)
      }))
    }))
  };
}
function seedExamples(state, committee) {
  ['Produce an investment research outline (Example)', 'Develop an investment thesis (Example)', 'Prepare a stock pitch (Example)'].forEach((title, index) => {
    state.deliverables.push({ id: randomUUID(), title, committee, assignee: '', status: 'Open', deadline: new Date(Date.now() + (index + 1) * 14 * 86400000).toISOString().slice(0, 10), completedBy: '', completedAt: '', reviewedAt: '' });
  });
}
function saveUser(state, input, scope) {
  let user = input.id ? state.users.find(item => item.id === input.id) : null;
  if (input.id && !user) fail('Student not found.');
  // An officer may only touch accounts already inside their own chapter.
  if (user && !scope.schools.includes(user.school)) fail('That student belongs to another chapter.');

  // Only the eight chapter logins sign in, so a student's login is internal:
  // the form no longer asks for one. A new student gets a unique one made from
  // their name; an existing student keeps theirs. A Society administrator can
  // still name a login outright (chapter logins are created that way).
  const taken = name => state.users.some(item => item.id !== input.id && item.username.toLowerCase() === name.toLowerCase());
  let username = String(input.username || '').trim();
  if (!username && user) username = user.username;
  if (!username) {
    const base = proposeUsername(input.name) || 'student';
    username = base;
    for (let n = 2; taken(username); n++) username = base + n;
  }
  username = clean(username, 'login', 100, true);
  if (taken(username)) fail('That login is already in use.');

  const school = String(input.school || '').trim();
  if (!SCHOOLS.includes(school)) fail('Choose a school.');
  if (!scope.schools.includes(school)) fail('You can only manage your own chapter.');


  // A shared chapter login (Columbia, Yale and the like) is a way in, not a
  // member: it holds no role, no committee and no standing, it never reaches
  // the public roster, and it is not forced to change its password. Those are
  // exemptions, so only the Society can hand one out — otherwise a chapter
  // officer could quietly keep an account off the website.
  const wantsService = input.serviceAccount === true;
  if (wantsService && !scope.society) fail('Only a Society administrator can create a service account.');
  const service = scope.society ? wantsService : (!!user && user.serviceAccount === true);

  let chapterRole = '', committee = '', investorRole = '';
  if (!service) {
    chapterRole = String(input.chapterRole || '').trim();
    if (!CHAPTER_ROLES[chapterRole]) fail('Choose a chapter role.');
    committee = String(input.committee || '').trim();
    if (!COMMITTEES.includes(committee)) fail('Choose a committee.');
    investorRole = String(input.investorRole || '').trim();
    if (!INVESTOR_ROLES.includes(investorRole)) fail('Choose a committee standing.');
  }

  const isNew = !user;
  if (!user) user = { id: randomUUID(), setupDone: false, photo: '', industry: '', target1: '', target2: '', target3: '' };
  const knownCommittee = !committee || state.users.some(item => item.id !== input.id && committeeKey(item.committee) === committeeKey(committee));

  for (const [key, length] of Object.entries({ name: 120, classYear: 30, email: 200, phone: 60 })) {
    // Only the name is required. A class year is often not known when an
    // account is created, and it is published back to the public team pages,
    // so demanding one here would only invite a made-up value. The admin form
    // still marks it required for a person filling it in by hand.
    user[key] = clean(input[key], key, length, key === 'name');
  }
  // A LinkedIn profile link goes on the public team pages, so only a real
  // linkedin.com/in/ address is accepted. Blank leaves the website's link alone.
  let linkedin = String(input.linkedin ?? user.linkedin ?? '').trim();
  if (linkedin && !/^https?:\/\//i.test(linkedin)) linkedin = 'https://' + linkedin;
  if (linkedin) {
    const m = /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/in\/([\w%-]{2,100})\/?(\?.*)?$/i.exec(linkedin);
    if (!m) fail('Enter a LinkedIn profile link, like https://www.linkedin.com/in/name/.');
    linkedin = 'https://www.linkedin.com/in/' + m[2] + '/';
  }
  user.linkedin = service ? '' : linkedin;
  // A chapter login has no professional profile, so it is never sent
  // through the setup dialog the student portal opens.
  if (service) { user.classYear = ''; user.email = ''; user.phone = ''; user.setupDone = true; }
  user.school = school; user.chapterRole = chapterRole; user.committee = committee; user.investorRole = investorRole;
  // Derived from the role rather than typed in, so the same role reads the
  // same way at every chapter. A chapter login has no role and no duties.
  user.responsibilities = service ? '' : responsibilitiesFor(chapterRole, investorRole);
  // Every account is live, and what it may administer follows from its
  // chapter role. Society-wide access is never handed out from the form.
  user.username = username; user.active = true;
  user.isAdmin = user.isAdmin === true;
  user.serviceAccount = service;

  if (input.password) {
    const password = String(input.password);
    if (!password || password.length > 200) fail('Enter a password.');
    user.salt = randomBytes(32).toString('hex'); user.passwordHash = passwordHash(password, user.salt);
    // Administrators can see every member's password. Members are told so
    // when they first sign in and whenever they change it.
    user.visiblePassword = password;
    // A password someone else chose is a handout, not the student's own, so
    // they set their own before they reach the portal. Officers hold chapter
    // administration, which makes this matter more, not less.
    //
    // A service account is the exception: the password is generated rather
    // than guessable, and the login is shared, so forcing a change would let
    // whoever signed in first lock everyone else out.
    user.mustChangePassword = !user.serviceAccount;
    for (const [key, session] of Object.entries(state.sessions)) if (session.userId === user.id) delete state.sessions[key];
  } else if (!user.passwordHash) {
    // Students no longer sign in, so a new one gets an unusable random
    // password instead of one an officer has to make up. A chapter login
    // still needs a real one.
    if (service) fail('Enter a password for the new account.');
    user.salt = randomBytes(32).toString('hex'); user.passwordHash = passwordHash(randomBytes(24).toString('hex'), user.salt);
    user.visiblePassword = ''; user.mustChangePassword = false;
  }

  if (isNew) {
    state.users.push(user);
  }
  return adminData(state, scope);
}
// A deliverable is inside an officer's chapter when it is assigned to one of
// their students, or when it is committee-wide and one of their students sits
// on that committee.
function requireTaskInScope(state, task, scope) {
  if (scope.society) return;
  if (scope.committees) {
    const owner = task.assignee ? state.users.find(item => item.id === task.assignee) : null;
    const committee = task.assignee ? (owner && owner.committee) : task.committee;
    if (!scope.committees.includes(committee)) fail('That deliverable belongs to another committee.');
    return;
  }
  if (task.assignee) {
    const owner = state.users.find(item => item.id === task.assignee);
    if (!owner || !scope.schools.includes(owner.school)) fail('That deliverable belongs to another chapter.');
    return;
  }
  const covered = state.users.some(item => scope.schools.includes(item.school) && committeeKey(item.committee) === committeeKey(task.committee));
  if (!covered) fail('That deliverable belongs to another chapter.');
}

function saveDeliverable(state, input, scope) {
  let task = input.id ? state.deliverables.find(item => item.id === input.id) : null;
  if (input.id && !task) fail('Deliverable not found.');
  if (task) requireTaskInScope(state, task, scope);
  const isNew = !task;
  if (!task) task = { id: randomUUID(), status: 'Open', completedBy: '', completedAt: '', reviewedAt: '' };
  task.title = clean(input.title, 'deliverable title', 240, true);
  task.deadline = clean(input.deadline, 'deadline', 10, true);
  const date = new Date(task.deadline + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(task.deadline) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== task.deadline) fail('Enter a valid deadline.');
  task.assignee = clean(input.assignee, 'student', 100);
  task.committee = clean(input.committee, 'committee', 160, !task.assignee);
  if (task.assignee && !state.users.some(item => item.id === task.assignee && item.active)) fail('Select an active student.');
  if (task.assignee) task.committee = '';
  else if (!COMMITTEES.includes(task.committee)) fail('Choose a committee.');
  // Re-check after the fields are set, so a task cannot be assigned out of
  // the caller's chapter on the way in.
  requireTaskInScope(state, task, scope);
  if (isNew) state.deliverables.push(task);
  return adminData(state, scope);
}
function action(state, input, ip) {
  state.events ||= [];
  // Client Login: one door, officers only. Student accounts no longer sign
  // in; the Society's own administrators get Society-wide access.
  if (input.action === 'studentLogin' || input.action === 'adminLogin' || input.action === 'clientLogin') {
    const username = clean(input.username, 'username', 100, true).toLowerCase();
    const password = String(input.password || '');
    if (password.length > 200) fail('Invalid username or password.');
    for (const [entry, value] of Object.entries(state.attempts)) if (value.expires < Date.now()) delete state.attempts[entry];
    const key = hash(username + '\n' + ip);
    const attempts = state.attempts[key] || { count: 0, expires: 0 };
    if (attempts.expires > Date.now() && attempts.count >= 8) return { error: 'Too many attempts. Try again in 10 minutes.' };
    const user = state.users.find(item => item.username.toLowerCase() === username);
    if (!matchesPassword(password, user) || !user?.active || !canSignIn(user)) {
      state.attempts[key] = { count: (attempts.expires > Date.now() ? attempts.count : 0) + 1, expires: Date.now() + 600000 };
      return { error: 'Invalid username or password.' };
    }
    delete state.attempts[key];
    return { data: newSession(state, 'student', user.id, isMaster(user)) };
  }
  if (input.action === 'masterResume') return { error: 'Please sign in.' };
  if (input.action === 'logout') { delete state.sessions[tokenHash(input.token)]; return { data: {} }; }
  if (input.action === 'recordApplication') return { data: recordApplication(state, input) };
  const session = requireSession(state, input.token);

  // An account still carrying a handed-out password can do exactly one thing:
  // replace it. This is enforced here rather than in the browser, so a
  // scoped administrator cannot reach chapter data on a password someone
  // else chose for them.
  if (session.kind === 'student' && session.user.mustChangePassword && input.action !== 'changePassword') {
    return { error: 'password-change-required' };
  }
  if (input.action === 'changePassword') {
    const user = requireStudent(session);
    const password = String(input.password || '');
    if (!password || password.length > 200) fail('Enter a password.');
    user.salt = randomBytes(32).toString('hex');
    user.passwordHash = passwordHash(password, user.salt);
    user.visiblePassword = password;
    user.mustChangePassword = false;
    const keep = tokenHash(input.token);
    for (const [key, other] of Object.entries(state.sessions)) if (other.userId === user.id && key !== keep) delete state.sessions[key];
    return { data: dashboard(state, user) };
  }

  if (input.action === 'dashboard') return { data: dashboard(state, requireStudent(session)) };
  if (input.action === 'setupProfile') {
    const user = requireStudent(session);
    if (user.setupDone) fail('Your professional profile has already been saved.');
    // Contact details are collected here rather than left to an administrator
    // to chase: this form is the one moment every member passes through.
    const email = clean(input.email, 'email address', 200, true);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Check your email address.');
    const phone = clean(input.phone, 'phone number', 60, true);
    if ((phone.match(/\d/g) || []).length < 7) fail('Check your phone number.');
    user.email = email; user.phone = phone;
    for (const key of ['industry', 'target1', 'target2', 'target3']) user[key] = clean(input[key], key, key === 'industry' ? 160 : 200, true);
    user.setupDone = true;
    return { data: dashboard(state, user) };
  }
  if (input.action === 'updateProfile') {
    const user = requireStudent(session);
    user.name = clean(input.name, 'name', 120, true);
    // Contact details and the professional profile are the student's own to
    // keep current. Only fields actually sent are changed.
    if (input.email !== undefined) {
      const email = clean(input.email, 'email address', 200);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Check your email address.');
      user.email = email;
    }
    if (input.phone !== undefined) {
      const phone = clean(input.phone, 'phone number', 60);
      if (phone && (phone.match(/\d/g) || []).length < 7) fail('Check your phone number.');
      user.phone = phone;
    }
    for (const key of ['industry', 'target1', 'target2', 'target3']) {
      if (input[key] !== undefined) user[key] = clean(input[key], key, key === 'industry' ? 160 : 200);
    }
    if (typeof input.photo === 'string') {
      if (input.photo && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(input.photo) || input.photo.length > 45000)) fail('Please choose a smaller image.');
      user.photo = input.photo;
    }
    return { data: dashboard(state, user) };
  }
  if (input.action === 'completeDeliverable') {
    const user = requireStudent(session), task = state.deliverables.find(item => item.id === input.id);
    if (!task || !(task.assignee === user.id || (!task.assignee && task.committee && committeeKey(task.committee) === committeeKey(user.committee)))) fail('Deliverable not found.');
    if (task.status !== 'Open') fail('This deliverable has already been submitted.');
    task.status = 'Submitted'; task.completedBy = user.id; task.completedAt = new Date().toISOString(); task.reviewedAt = '';
    return { data: dashboard(state, user) };
  }
  if (input.action === 'chapterData') return { data: chapterData(state, requireOfficer(session)) };
  if (input.action === 'saveChapterEvent') {
    const president = requireOfficer(session);
    let event = input.id ? state.events.find(item => item.id === input.id && item.school === president.school) : null;
    if (input.id && !event) fail('Event not found.');
    const isNew = !event;
    if (!event) event = { id: randomUUID(), school: president.school };
    event.title = clean(input.title, 'event title', 200, true);
    event.location = clean(input.location, 'location', 200);
    event.description = clean(input.description, 'description', 2000);
    const start = new Date(input.startsAt);
    if (!input.startsAt || Number.isNaN(start.getTime())) fail('Enter a valid event date and time.');
    event.startsAt = start.toISOString();
    if (isNew) state.events.push(event);
    return { data: chapterData(state, president) };
  }
  if (input.action === 'deleteChapterEvent') {
    const president = requireOfficer(session);
    const index = state.events.findIndex(item => item.id === input.id && item.school === president.school);
    if (index < 0) fail('Event not found.');
    state.events.splice(index, 1);
    return { data: chapterData(state, president) };
  }
  // Who is signed in and what they can open. Members also get their own
  // dashboard; chapter logins and the Society administrator do not have one.
  if (input.action === 'me') {
    const access = accessFor(session);
    return { data: access.kind === 'member' ? dashboard(state, session.user) : { access, school: session.user ? session.user.school : '' } };
  }
  if (input.action === 'committees') return { data: committeesData(state, session) };
  // Everyone in the Society and the role they hold, for the responsibilities
  // page. Names and roles only.
  if (input.action === 'directory') {
    return { data: { people: state.users.filter(user => user.active && !user.serviceAccount).map(user => ({
      name: user.name, school: user.school, committee: user.committee, chapterRole: user.chapterRole, investorRole: user.investorRole
    })) } };
  }
  if (input.action === 'saveMembership') {
    const user = state.users.find(item => item.id === input.id && item.active && !item.serviceAccount);
    if (!user) fail('Student not found.');
    const edit = membershipRights(session, user);
    if (!edit) fail('You cannot change this student’s committee.');
    const committee = String(input.committee || '').trim();
    const investorRole = String(input.investorRole || '').trim();
    if (!COMMITTEES.includes(committee)) fail('Choose a committee.');
    if (!edit.roles.includes(investorRole)) fail('Choose a committee standing.');
    if (!edit.move && committee !== user.committee) fail('Only chapter officers can move a student to another committee.');
    user.committee = committee; user.investorRole = investorRole;
    user.responsibilities = responsibilitiesFor(user.chapterRole, user.investorRole);
    return { data: committeesData(state, session) };
  }
  // A picture for an account: the student's own, or one an officer sets for
  // a student in their chapter. perform() has already stored the bytes.
  if (input.action === 'uploadPhoto') {
    const own = session.kind === 'student' && (!input.id || input.id === session.user.id);
    const user = own ? session.user : state.users.find(item => item.id === input.id);
    if (!user) fail('Student not found.');
    if (!own && !requireAdmin(session).schools.includes(user.school)) fail('That student belongs to another chapter.');
    if (input.clear === true) { user.photo = ''; return { data: { photo: '' } }; }
    const url = String(input.photoUrl || '');
    if (!PHOTO_URL.test(url) || url.includes('..')) fail('That image could not be stored.');
    user.photo = url;
    return { data: { photo: url } };
  }
  // Deliverables are run by officers and by a committee's PM.
  if (['adminData', 'saveDeliverable', 'reviewDeliverable'].includes(input.action)) {
    const manage = requireManage(session);
    if (input.action === 'adminData') return { data: adminData(state, manage) };
    if (input.action === 'saveDeliverable') return { data: saveDeliverable(state, input, manage) };
    const task = state.deliverables.find(item => item.id === input.id);
    if (!task || task.status !== 'Submitted') fail('This deliverable is not awaiting review.');
    requireTaskInScope(state, task, manage);
    if (!['Approved', 'Open'].includes(input.status)) fail('Choose a review action.');
    task.status = input.status; task.reviewedAt = new Date().toISOString();
    if (task.status === 'Open') { task.completedBy = ''; task.completedAt = ''; }
    return { data: adminData(state, manage) };
  }
  const scope = requireAdmin(session);
  if (input.action === 'saveUser') return { data: saveUser(state, input, scope) };
  if (input.action === 'resetProfile') {
    const user = state.users.find(item => item.id === input.id);
    if (!user) fail('Student not found.');
    if (!scope.schools.includes(user.school)) fail('That student belongs to another chapter.');
    user.setupDone = false; user.industry = ''; user.target1 = ''; user.target2 = ''; user.target3 = '';
    return { data: adminData(state, scope) };
  }
  if (input.action === 'deleteUser') {
    const user = state.users.find(item => item.id === input.id);
    if (!user) fail('Student not found.');
    if (!scope.schools.includes(user.school)) fail('That student belongs to another chapter.');
    // A chapter officer must not be able to delete the Society's own access.
    if (user.isAdmin && !scope.society) fail('Only a Society administrator can remove a portal administrator.');
    if (session.kind === 'student' && session.userId === user.id) fail('You cannot remove your own account.');
    state.users = state.users.filter(item => item.id !== user.id);
    // Remembered so the next publish takes them off the public team pages
    // too. Only people the portal removed are ever deleted from the website:
    // a publish never clears out an entry it merely has no account for.
    if (!user.serviceAccount) {
      state.removed = state.removed || [];
      const slug = slugify(user.name);
      if (slug && !state.removed.includes(slug)) state.removed.push(slug);
    }
    // Their sessions stop working at once, and work assigned to them goes back
    // to the committee rather than vanishing with them.
    for (const [key, entry] of Object.entries(state.sessions)) if (entry.userId === user.id) delete state.sessions[key];
    for (const task of state.deliverables) if (task.assignee === user.id) { task.assignee = ''; task.committee = task.committee || user.committee; }
    return { data: adminData(state, scope) };
  }
  fail('Unknown request.');
}
// Accounts created before roles became structured hold free text: school
// "Columbia University", committee "Equities: Retail", role "Campus
// President". Map them onto the enums on read so existing students keep
// working and stay visible to their chapter's officers.
const SCHOOL_BY_LABEL = {
  'harvard university': 'harvard', 'yale university': 'yale', 'princeton university': 'princeton',
  'university of pennsylvania': 'penn', 'columbia university': 'columbia', 'brown university': 'brown',
  'cornell university': 'cornell', 'dartmouth college': 'dartmouth'
};
// Reads a school typed by hand on older applications ("Cornell", "UPenn",
// "Wharton") as well as the exact names the form's dropdown now sends.
function schoolOf(text) {
  const t = String(text || '').trim().toLowerCase();
  if (SCHOOL_BY_LABEL[t]) return SCHOOL_BY_LABEL[t];
  const words = [['harvard', 'harvard'], ['yale', 'yale'], ['princeton', 'princeton'], ['columbia', 'columbia'], ['barnard', 'columbia'],
    ['brown', 'brown'], ['cornell', 'cornell'], ['dartmouth', 'dartmouth'], ['upenn', 'penn'], ['wharton', 'penn'], ['pennsylvania', 'penn']];
  for (const [word, key] of words) if (t.includes(word)) return key;
  return /^penn\b/.test(t) ? 'penn' : '';
}
const COMMITTEE_BY_LABEL = {
  "energy": 'energy',
  "materials": 'materials',
  "industrials": 'industrials',
  "consumer discretionary": 'consumer-discretionary',
  "consumer staples": 'consumer-staples',
  "health care": 'health-care',
  "financials": 'financials',
  "information technology": 'information-technology',
  "communication services": 'communication-services',
  "utilities": 'utilities',
  "real estate": 'real-estate',
  "emerging markets": 'communication-services',
  "venture capital": 'communication-services',
  "equities: tech": 'information-technology',
  "equities: retail": 'consumer-discretionary',
  "equities: financials": 'financials',
  "equities: industrials": 'industrials',
  "energy & infrastructure": 'energy'
};
// The quant committee was dissolved in December 2026. Its members moved to the
// teams below, keeping their standing; anyone else still on it becomes an
// analyst on Equities: Tech. Work assigned to the old committee follows its
// assignee, or goes to Equities: Tech.
const RETIRED_COMMITTEE = 'quantitative-strategies';
const QUANT_MOVES = {
  'andrew-watcharananan': ['equities-tech', 'pm'], 'ryan-casey': ['fixed-income', 'apm'],
  'johnny-guo': ['equities-financials', 'apm'], 'dean-karuhadej': ['equities-industrials', 'apm'],
  'mikaela-gee': ['equities-retail', 'member'], 'alana-gould': ['equities-industrials', 'member'],
  'giacomo-maffre': ['venture-capital', 'member'], 'jose-galindo': ['equities-financials', 'member'],
  'noman-ibrahimi': ['fixed-income', 'member']
};
function retireQuant(state) {
  const moved = {};
  for (const user of state.users) {
    if (user.committee !== RETIRED_COMMITTEE && String(user.committee || '').toLowerCase() !== 'global quantitative strategies') continue;
    const [committee, role] = QUANT_MOVES[slugify(user.name)] || ['equities-tech', 'member'];
    user.committee = committee; user.investorRole = role; moved[user.id] = committee;
  }
  for (const task of state.deliverables || []) {
    if (task.committee === RETIRED_COMMITTEE) task.committee = moved[task.assignee] || 'equities-tech';
  }
}
// Phone numbers from the officers' contact sheet (Dec 2026). They fill only
// an empty phone field, so a number set in the portal always wins.
const SHEET_PHONES = {
  "kevin-chen": "+1 (754) 303-6599",
  "ethan-wind": "+1 (718) 913-1190",
  "ryan-casey": "+1 (603) 406-0452",
  "adam-polzien": "+1 (704) 318-9438",
  "alana-gould": "+1 (484) 767-8781",
  "andrew-watcharananan": "+1 (475) 223-8661",
  "arna-rakhimbergenova": "+1 (267) 694-9629",
  "bohdan-bo-andrashko-kubini": "+1 (347) 886-5327",
  "buhlebenkosi-mhlongo": "+1 (857) 756-3345",
  "david-bratucu": "+1 (267) 670-1735",
  "fateh-arif-kerimli": "+1 (646) 881-2662",
  "giacomo-maffre": "+1 (215) 768-0361",
  "hugo-eechaute": "+1 (917) 952-8643",
  "james-horangic": "+1 (603) 545-9752",
  "josephine-lombardi": "+1 (832) 454-7606",
  "joshua-king": "+1 (803) 818-7127",
  "karen-park": "+1 (617) 852-1945",
  "kristin-chen": "+1 (628) 233-0500",
  "manuel-trelles": "+1 (312) 927-8531",
  "maura-oscannlain": "+1 (503) 250-1192",
  "mikaela-gee": "+1 (929) 426-2226",
  "noah-saphier": "+1 (201) 647-1391",
  "pavani-rhoads": "+1 (561) 657-6708",
  "rasmus-suonio": "+358 44 963 7022",
  "ryan-watach": "+1 (561) 334-6433",
  "sisi-xu": "+1 (610) 235-1418",
  "sophia-kalochoritis": "+1 (646) 357-0460",
  "stanley-yang": "+1 (484) 587-6944",
  "albert-armin": "+1 (440) 390-2315",
  "alessandro-cecchini": "+1 (215) 240-9100",
  "asher-wan": "+1 (484) 401-1867",
  "lela-dicrescenzo": "+1 (224) 714-8041"
 };
// People added for the officers outside the portal form. Each is created once,
// under a fixed id, unless a student with that name already exists or the
// portal removed them.
const SEEDED_STUDENTS = [
  { id: 'seed-kevin-chen', name: 'Kevin Chen', username: 'kchen-penn', school: 'penn', committee: 'real-estate', photo: '/media/people/kevin-chen.jpg' },
  // Both were on the website but never in the portal.
  { id: 'seed-angelina-xie', name: 'Angelina Xie', school: 'penn', committee: 'consumer-discretionary', photo: '/media/people/angelina-xie.jpg', email: 'angexie@wharton.upenn.edu', phone: '647-886-5326' },
  { id: 'seed-yi-an', name: 'Yi An', school: 'penn', committee: 'health-care', photo: '/media/people/yi-an.jpg' }
];
function seedStudents(state) {
  for (const seed of SEEDED_STUDENTS) {
    const slug = slugify(seed.name);
    if (state.users.some(u => u.id === seed.id || slugify(u.name) === slug) || (state.removed || []).includes(slug)) continue;
    const salt = randomBytes(32).toString('hex');
    let username = seed.username || proposeUsername(seed.name) || 'student';
    for (let n = 2, base = username; state.users.some(u => (u.username || '').toLowerCase() === username.toLowerCase()); n++) username = base + n;
    state.users.push({ id: seed.id, setupDone: true, photo: seed.photo, industry: '', target1: '', target2: '', target3: '',
      username, name: seed.name, school: seed.school, classYear: '', email: seed.email || '', phone: seed.phone || '',
      chapterRole: 'member', committee: seed.committee, investorRole: 'member', responsibilities: responsibilitiesFor('member', 'member'), active: true,
      serviceAccount: false, salt, passwordHash: passwordHash(randomBytes(24).toString('hex'), salt), visiblePassword: '', mustChangePassword: false });
  }
}
// December 2026: committees became the GICS sectors (equities only). Old
// committees are renamed; Fixed Income was dissolved and its members spread
// over the new sectors, keeping their standing; anyone else on it joins
// Utilities. Work follows its assignee. Runs on every load but only touches
// people still on an old committee.
const COMMITTEE_RENAMES = {"equities-tech": "information-technology", "equities-retail": "consumer-discretionary", "equities-financials": "financials", "equities-industrials": "industrials", "energy-infrastructure": "energy", "emerging-markets": "communication-services", "venture-capital": "communication-services"};
const REORG_MOVES = {"ethan-wind": {"from": "fixed-income", "to": ["utilities", "member"]}, "manuel-trelles": {"from": "fixed-income", "to": ["communication-services", "apm"]}, "ryan-casey": {"from": "fixed-income", "to": ["health-care", "apm"]}, "karen-park": {"from": "fixed-income", "to": ["consumer-staples", "member"]}, "noman-ibrahimi": {"from": "fixed-income", "to": ["materials", "member"]}, "read-kitchel": {"from": "fixed-income", "to": ["consumer-staples", "member"]}, "rasmus-suonio": {"from": "equities-tech", "to": ["communication-services", "member"]}, "ryan-watach": {"from": "venture-capital", "to": ["communication-services", "pm"]}, "stanley-yang": {"from": "venture-capital", "to": ["information-technology", "apm"]}, "josephine-lombardi": {"from": "venture-capital", "to": ["energy", "member"]}, "james-horangic": {"from": "venture-capital", "to": ["communication-services", "member"]}, "giacomo-maffre": {"from": "venture-capital", "to": ["communication-services", "member"]}};
function reorganizeCommittees(state) {
  const moved = {};
  for (const user of state.users) {
    const move = REORG_MOVES[slugify(user.name)];
    if (move && (user.committee === move.from || (move.from === 'venture-capital' && user.committee === 'emerging-markets'))) { user.committee = move.to[0]; user.investorRole = move.to[1]; moved[user.id] = user.committee; continue; }
    if (user.committee === 'fixed-income') { user.committee = 'utilities'; moved[user.id] = 'utilities'; continue; }
    if (COMMITTEE_RENAMES[user.committee]) user.committee = COMMITTEE_RENAMES[user.committee];
  }
  for (const task of state.deliverables || []) {
    if (task.committee === 'fixed-income') task.committee = moved[task.assignee] || 'utilities';
    else if (COMMITTEE_RENAMES[task.committee]) task.committee = COMMITTEE_RENAMES[task.committee];
  }
}
// People taken off Bastion for good (December 2026): their accounts go, work
// assigned to them returns to the committee, and a publish cannot bring them
// back. "Bohdan Andrashko" was a duplicate of Bo Andrashko-Kubini's account.
const REMOVED_PEOPLE = ['vaibhav-rastogi', 'bohdan-andrashko', 'mikaela-gee', 'krish-bharwani'];
// December 2026: four photos re-framed (zoomed out) and moved to the site's
// own media folder. Only replaces the exact old upload, so a newer photo
// uploaded in the portal is never overwritten.
const PHOTO_FIXES = {
  'gabriel-szajubok': ['fa76fcb6-32e9-4106-91bf-df4dae2a8118', '/media/people/gabriel-szajubok.jpg'],
  'nevin-mattessich': ['cf156660-e0df-4bbd-acfe-0b1b657b9c26', '/media/people/nevin-mattessich.jpg'],
  'sophie-smith': ['f4e74c7d-3c8b-4b04-a653-f7b657a2a037', '/media/people/sophie-smith.jpg'],
  'thomas-rollhaus': ['b7519375-0308-4457-93e3-564c97e0d674', '/media/people/thomas-rollhaus.jpg']
};
function fixPhotos(state) {
  for (const user of state.users) {
    const fix = PHOTO_FIXES[slugify(user.name)];
    if (fix && String(user.photo || '').includes(fix[0])) user.photo = fix[1];
  }
}
function removePeople(state) {
  const gone = new Set(state.users.filter(u => !u.serviceAccount && REMOVED_PEOPLE.includes(slugify(u.name))).map(u => u.id));
  if (!gone.size) return;
  state.users = state.users.filter(u => !gone.has(u.id));
  for (const [key, entry] of Object.entries(state.sessions || {})) if (gone.has(entry.userId)) delete state.sessions[key];
  for (const task of state.deliverables || []) if (gone.has(task.assignee)) task.assignee = '';
}
function migrate(state) {
  removePeople(state);
  fixPhotos(state);
  retireQuant(state);
  reorganizeCommittees(state);
  seedStudents(state);
  for (const user of state.users) if (!user.serviceAccount && !user.phone && SHEET_PHONES[slugify(user.name)]) user.phone = SHEET_PHONES[slugify(user.name)];
  state.events ||= [];
  // The portal had direct messages and a publish log once; drop both.
  delete state.messages;
  delete state.publishes;
  for (const user of state.users) {
    // Accounts that predate service accounts are all real people.
    if (typeof user.serviceAccount !== 'boolean') user.serviceAccount = false;
    // Chapter logins were first created with a president's role so they would
    // reach chapter administration. They administer their chapter in their own
    // right now, so strip the member fields they never had any business in.
    if (user.serviceAccount) {
      user.chapterRole = ''; user.committee = ''; user.investorRole = '';
      user.responsibilities = ''; user.classYear = ''; user.email = ''; user.phone = ''; user.photo = '';
      user.setupDone = true; user.industry = ''; user.target1 = ''; user.target2 = ''; user.target3 = '';
      continue;
    }
    if (!SCHOOLS.includes(user.school)) {
      user.school = SCHOOL_BY_LABEL[String(user.school || '').trim().toLowerCase()] || user.school || '';
    }
    if (!COMMITTEES.includes(user.committee)) {
      user.committee = COMMITTEE_BY_LABEL[String(user.committee || '').trim().toLowerCase()] || user.committee || '';
    }
    if (!CHAPTER_ROLES[user.chapterRole]) {
      const text = String(user.chapterRole || user.role || '').toLowerCase();
      user.chapterRole = /vice president of internal|vp internal/.test(text) ? 'vp-internal'
        : /vice president of external|vp external/.test(text) ? 'vp-external'
        : /community outreach/.test(text) ? 'vp-outreach'
        : /president/.test(text) ? 'president'
        : 'member';
    }
    if (!INVESTOR_ROLES.includes(user.investorRole)) {
      const text = String(user.investorRole || user.role || '').toLowerCase();
      user.investorRole = /associate portfolio manager/.test(text) ? 'apm'
        : /portfolio manager/.test(text) ? 'pm'
        : 'member';
    }
    if (!user.responsibilities) user.responsibilities = responsibilitiesFor(user.chapterRole, user.investorRole);
    delete user.role;
  }
  for (const task of state.deliverables) {
    if (task.committee && !COMMITTEES.includes(task.committee)) {
      task.committee = COMMITTEE_BY_LABEL[String(task.committee).trim().toLowerCase()] || task.committee;
    }
  }
  return state;
}

async function readState() {
  const blob = await get(DATA_PATH, { access: 'private', useCache: false });
  if (!blob) {
    try { await put(DATA_PATH, JSON.stringify({ users: [], deliverables: [], sessions: {}, attempts: {} }), { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json' }); }
    catch (error) { if (!await get(DATA_PATH, { access: 'private', useCache: false })) throw error; }
    return readState();
  }
  return { state: migrate(JSON.parse(await new Response(blob.stream).text())), etag: blob.blob.etag.replace(/^W\//, '') };
}
// ---------------------------------------------------------------- publishing
// The website's roster lives in data/people.json. The portal owns only part
// of each entry: a person's LinkedIn URL, photograph, co-founder suffix,
// Society title and position in their committee grid are set on the site and
// are not in the portal at all. Publishing therefore merges rather than
// overwrites, or it would wipe 41 LinkedIn URLs and 41 photographs the first
// time anybody pressed the button.
const REPO = process.env.PUBLISH_REPO || 'ethancwind-design/bastion-site';
const PUBLISH_BRANCH = process.env.PUBLISH_BRANCH || 'main';
const PUBLISH_PATH = 'data/people.json';
// What a publish writes into data/people.json, which is a public repository
// and feeds the public team pages. Email and phone are deliberately NOT here:
// they are real students' contact details, they live in the portal where only
// administrators see them, and git history would keep them for good.
const PORTAL_OWNED = ['name', 'school', 'committee', 'chapterRole', 'investorRole', 'classYear'];

function slugify(name) {
  return String(name || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Returns the merged roster and a plain summary of what changed. Only people
// inside the caller's scope are touched, so a chapter officer's publish
// cannot alter another chapter's entries even if the portal disagreed
// with the site about them.
function mergeRoster(current, state, scope) {
  const bySlug = new Map((current.people || []).map(person => [person.slug, person]));
  const added = [], updated = [];

  for (const user of state.users) {
    // Service accounts are chapter logins, not members: they never appear on
    // the public team pages.
    if (!user.active || user.serviceAccount || !scope.schools.includes(user.school)) continue;
    const slug = slugify(user.name);
    if (!slug) continue;
    const existing = bySlug.get(slug);
    const merged = Object.assign(
      { slug, suffix: '', societyRole: '', linkedin: '', photo: '', committeeOrder: 0 },
      existing || {},
      Object.fromEntries(PORTAL_OWNED.map(field => [field, user[field] ?? '']))
    );
    // A photograph uploaded in the portal replaces the one on the site, but an
    // account with no photograph never blanks one that is already there.
    // Only a real image address ever goes to the site: an old in-browser
    // upload kept as a data: URL would bloat the page and replace a good photo
    // with a thumbnail.
    if (user.photo && !/^data:/i.test(user.photo)) merged.photo = user.photo;
    if (user.linkedin) merged.linkedin = user.linkedin;
    if (!existing) added.push(user.name);
    else if (PORTAL_OWNED.some(field => (existing[field] ?? '') !== merged[field]) || (existing.photo ?? '') !== merged.photo || (existing.linkedin ?? '') !== merged.linkedin) updated.push(user.name);
    // Repair a data: photo that an earlier publish let through.
    if (/^data:/i.test(merged.photo || '')) { merged.photo = ''; if (existing && !updated.includes(user.name)) updated.push(user.name); }
    bySlug.set(slug, merged);
  }

  // The portal is the only source of truth: anyone on the website who has no
  // active account in a chapter this caller may publish for comes off it.
  const members = new Set(state.users.filter(user => user.active && !user.serviceAccount).map(user => slugify(user.name)));
  const removed = [];
  for (const [slug, person] of [...bySlug]) {
    if (!scope.schools.includes(person.school) || members.has(slug)) continue;
    bySlug.delete(slug);
    removed.push(person.name || slug);
  }

  const people = [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { roster: { ...current, people }, added, updated, removed };
}

async function github(path, options = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) fail('Publishing to the website is not set up yet. A repository token has to be added to this service first.');
  const response = await fetch('https://api.github.com/repos/' + REPO + '/' + path, {
    ...options,
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/vnd.github+json',
      'user-agent': 'bastion-portal',
      ...(options.body ? { 'content-type': 'application/json' } : {})
    },
    signal: AbortSignal.timeout(20000)
  });
  return response;
}

async function publish(state, scope, session, preview = false) {
  const read = await github('contents/' + PUBLISH_PATH + '?ref=' + encodeURIComponent(PUBLISH_BRANCH));
  if (!read.ok) fail(await githubError('read the roster from', read));
  const file = await read.json();
  const current = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));

  const { roster, added, updated, removed } = mergeRoster(current, state, scope);
  // A look before the leap: exactly who would be added, changed and taken
  // off the website, with nothing written.
  if (preview) return { data: { preview: true, added, updated, removed } };
  if (!added.length && !updated.length && !removed.length) return { data: { published: false, message: 'The website already matches the portal.' } };

  const who = session.user.name || session.user.username;
  const chapters = scope.society ? 'the Society' : scope.schools.join(', ');
  const message = 'Update roster from the student portal\n\n'
    + (added.length ? 'Added: ' + added.join(', ') + '\n' : '')
    + (updated.length ? 'Updated: ' + updated.join(', ') + '\n' : '')
    + (removed.length ? 'Removed: ' + removed.join(', ') + '\n' : '')
    + '\nPublished by ' + who + ' for ' + chapters + '.\n';

  const write = await github('contents/' + PUBLISH_PATH, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: Buffer.from(JSON.stringify(roster, null, 2) + '\n', 'utf8').toString('base64'),
      sha: file.sha,
      branch: PUBLISH_BRANCH
    })
  });
  if (write.status === 409) fail('The website changed while you were publishing. Try again.');
  if (!write.ok) fail(await githubError('save the roster to', write));

  // Only the ones that actually went: another chapter's officer still has
  // theirs to publish.
  if (removed.length) {
    const gone = new Set(removed.map(name => slugify(name)));
    state.removed = (state.removed || []).filter(slug => !gone.has(slug));
  }

  const parts = [added.length && added.length + ' added', updated.length && updated.length + ' updated', removed.length && removed.length + ' removed'].filter(Boolean);
  return { data: { published: true, changed: removed.length > 0, message: 'Published: ' + parts.join(', ') + '. Live on the website in about 2 minutes (refresh the page then).' } };
}

// Says what GitHub actually answered, so a failed publish can be fixed
// rather than guessed at. The usual cause is a token without write access.
async function githubError(verb, response) {
  let detail = '';
  try { detail = String((await response.json()).message || ''); } catch (error) { /* no body */ }
  const fix = [401, 403, 404].includes(response.status)
    ? ' The GITHUB_TOKEN on the Vercel project needs Contents: read and write on ' + REPO + ', from an account that can push to it.'
    : '';
  return 'Could not ' + verb + ' GitHub (' + response.status + (detail ? ': ' + detail : '') + ').' + fix + ' Nothing was changed.';
}

// -------------------------------------------------------------- applications
// Applications live in the Apps Script sheet, which
// only answers to the Society administrator's credentials. A chapter officer
// does not have those, so the service holds them and fetches on their behalf,
// then cuts the applications down to the officer's own chapter.
//
// Applications are kept in the portal's own private store. The website's
// form sends a copy here after the Google Sheet accepts it, and the rows that
// were already in the sheet are copied in once by importApplications. The
// sheet is never asked to list applications again, so no shared password is
// needed to read them.
const APPLICATION_FIELDS = {
  name: ['full name', 'name'], school: ['school'], email: ['email', 'email address'],
  phone: ['phone number', 'phone'], committees: ['research teams', 'committees'],
  contribution: ['building bastion', 'why do you want to join bastion?']
};
const APPLICATION_LABELS = { name: 'Full Name', school: 'School', email: 'Email', phone: 'Phone Number', committees: 'Research Teams', contribution: 'Building Bastion' };
function applicationStore(state) {
  state.applications ||= { imported: false, rows: [] };
  return state.applications;
}
// Picks the column a field belongs in: the sheet's own name for it when the
// imported rows have one, so old and new applications line up.
function applicationColumn(store, field) {
  const known = new Set(store.rows.flatMap(row => Object.keys(row)));
  for (const name of known) if (APPLICATION_FIELDS[field].includes(name.trim().toLowerCase())) return name;
  return APPLICATION_LABELS[field];
}
function recordApplication(state, input) {
  const store = applicationStore(state);
  if (store.rows.length >= 5000) fail('Applications are full.');
  const row = { Timestamp: new Date().toISOString() };
  const limits = { name: 120, school: 160, email: 200, phone: 40, committees: 400, contribution: 2000 };
  for (const [field, max] of Object.entries(limits)) {
    let value = input[field];
    if (Array.isArray(value)) value = value.map(item => String(item || '')).join(', ');
    row[applicationColumn(store, field)] = String(value || '').trim().slice(0, max);
  }
  const schoolColumn = applicationColumn(store, 'school'), schoolKey = schoolOf(row[schoolColumn]);
  if (schoolKey) row[schoolColumn] = SCHOOL_LABEL[schoolKey].replace(/\b\w/g, c => c.toUpperCase()).replace(' Of ', ' of ');
  const name = row[applicationColumn(store, 'name')], email = row[applicationColumn(store, 'email')];
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Missing name or email.');
  store.rows.push(row);
  return { recorded: true };
}
function applications(state, scope) {
  const all = applicationStore(state).rows;
  let rows = all;
  if (!scope.society) {
    const allowed = new Set(scope.schools);
    rows = all.filter(row => {
      const column = Object.keys(row).find(key => key.trim().toLowerCase() === 'school');
      const key = column && schoolOf(row[column]);
      return key && allowed.has(key);
    });
  }
  const headers = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!headers.includes(key)) headers.push(key);
  return { headers, rows: rows.map(row => headers.map(header => row[header] ?? '')), hidden: all.length - rows.length, society: scope.society };
}
// One-time copy of what is already in the sheet, using the sign-in stored on
// the server. Anyone may trigger it: it reveals nothing and runs once.
async function importApplications() {
  const { state } = await readState();
  const store = applicationStore(state);
  if (store.imported) return { data: { imported: false, count: store.rows.length } };
  const user = process.env.APPLICATIONS_USER, pass = process.env.APPLICATIONS_PASS;
  if (!user || !pass) fail('The applications sign-in is not on this service.');
  const response = await fetch(ADMIN_ENDPOINT, {
    method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'list', user, pass }), signal: AbortSignal.timeout(25000)
  });
  const data = response.ok ? await response.json() : null;
  if (!data || !data.ok) fail('The applications sheet did not answer.');
  const headers = (data.headers || []).map(String);
  const old = (data.rows || []).map(values => Object.fromEntries(headers.map((header, i) => [header, values[i] instanceof Object ? JSON.stringify(values[i]) : String(values[i] ?? '')])));
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await readState();
    const store = applicationStore(state);
    if (store.imported) return { data: { imported: false, count: store.rows.length } };
    store.rows = [...old, ...store.rows]; store.imported = true;
    try {
      await put(DATA_PATH, JSON.stringify(state), { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: etag, contentType: 'application/json' });
      return { data: { imported: true, count: store.rows.length } };
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError) || attempt === 4) throw error;
    }
  }
  fail('The portal is busy. Please try again.');
}

async function perform(input, ip) {

  // Storing the picture is a network call, so it happens once, here, before
  // the synchronous write that records the URL against the student. The
  // browser has already shrunk it, so what arrives is small.
  if (input.action === 'uploadPhoto' && input.clear !== true && input.image) {
    const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(input.image || ''));
    if (!match) return { error: 'Choose a JPEG or PNG image.' };
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length) return { error: 'That image was empty.' };
    if (bytes.length > 1500000) return { error: 'That image is too large. Try a smaller one.' };
    const name = randomUUID() + (match[1] === 'png' ? '.png' : '.jpg');
    try {
      // Private, like the portal's state: the store does not accept public
      // files, which is why pictures used to fail. They are served back
      // through this function instead.
      await put(PHOTO_DIR + name, bytes, { access: 'private', addRandomSuffix: false, contentType: 'image/' + match[1] });
    } catch (error) {
      return { error: 'The photograph could not be stored (' + (error && error.message || 'storage error') + ').' };
    }
    input = { ...input, image: '', photoUrl: '/api/portal?photo=' + name };
  }

  // Reading applications reaches the Apps Script and changes nothing here.
  if (input.action === 'importApplications') return importApplications();
  if (input.action === 'applications') {
    const { state } = await readState();
    const session = requireSession(state, input.token);
    if (session.kind === 'student' && session.user.mustChangePassword) return { error: 'password-change-required' };
    const scope = applicationScope(session);
    if (!scope) fail('Only officers and portfolio managers can read applications.');
    return { data: applications(state, scope) };
  }

  // Publishing talks to GitHub, so it sits outside the retry loop: the commit
  // must not be attempted twice because a concurrent write lost a race.
  if (input.action === 'publish') {
    const { state, etag } = await readState();
    const session = requireSession(state, input.token);
    if (session.kind === 'student' && session.user.mustChangePassword) return { error: 'password-change-required' };
    const scope = requireAdmin(session);
    const result = await publish(state, scope, session, input.preview === true);
    if (result.data.changed) {
      await put(DATA_PATH, JSON.stringify(state), { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: etag, contentType: 'application/json' });
    }
    return result;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await readState();
    const result = action(state, input, ip);
    if (!WRITES.has(input.action)) return result;
    try {
      await put(DATA_PATH, JSON.stringify(state), { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: etag, contentType: 'application/json' });
      return result;
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError) || attempt === 4) throw error;
      await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
  fail('The portal is busy. Please try again.');
}
// Photos live in the private store, so they are read here and sent on. The
// names are random UUIDs, so a photo URL is as private as it needs to be.
async function servePhoto(req, res) {
  const name = new URL(req.url || '/', 'http://portal').searchParams.get('photo') || '';
  if (!/^[a-f0-9-]{36}\.(jpg|png)$/.test(name)) return res.status(404).end();
  try {
    const blob = await get(PHOTO_DIR + name, { access: 'private' });
    if (!blob) return res.status(404).end();
    const bytes = Buffer.from(await new Response(blob.stream).arrayBuffer());
    res.setHeader('Content-Type', name.endsWith('.png') ? 'image/png' : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).end(bytes);
  } catch (error) {
    console.error('Photo read failed:', error && error.message);
    return res.status(404).end();
  }
}
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') return servePhoto(req, res);
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });
  try {
    const input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!input || typeof input !== 'object') fail('Invalid request.');
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const result = await perform(input, ip);
    return res.status(200).json(result.error ? { ok: false, error: result.error } : { ok: true, data: result.data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The request could not be completed.';
    console.error('Portal request failed:', message);
    return res.status(200).json({ ok: false, error: error instanceof PortalError ? message : 'The portal could not complete that request. Try again.' });
  }
}
