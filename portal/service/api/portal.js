import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { createHash, pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const ADMIN_ENDPOINT = 'https://script.google.com/macros/s/AKfycbx-5JAkwXLPn2lSf8S6YmUPRGSe6agOHyMK9cB9wwMdCgqHth16wcEjSkdfMlWqdK8SwA/exec';
const DATA_PATH = process.env.PORTAL_DATA_PATH || 'student-portal/state.json';
const SESSION_MS = 12 * 60 * 60 * 1000;
const WRITES = new Set(['studentLogin', 'adminLogin', 'logout', 'setupProfile', 'updateProfile', 'completeDeliverable', 'saveUser', 'resetProfile', 'saveDeliverable', 'reviewDeliverable']);
const USER_FIELDS = ['id', 'username', 'active', 'name', 'school', 'classYear', 'committee', 'role', 'responsibilities', 'email', 'phone', 'isAdmin', 'setupDone', 'industry', 'target1', 'target2', 'target3', 'photo'];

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
  if (!session || session.expires < Date.now()) fail('Please sign in again.');
  if (session.kind === 'student') {
    const user = state.users.find(item => item.id === session.userId && item.active);
    if (!user) fail('This account is inactive.');
    return { ...session, user };
  }
  return session;
}
function requireStudent(session) {
  if (session.kind !== 'student') fail('Student sign-in required.');
  return session.user;
}
function requireAdmin(session) {
  if (session.kind !== 'admin' && !session.user?.isAdmin) fail('Administrator access required.');
}
function newSession(state, kind, userId = '') {
  for (const [key, session] of Object.entries(state.sessions)) if (session.expires < Date.now()) delete state.sessions[key];
  const token = randomBytes(32).toString('base64url');
  state.sessions[tokenHash(token)] = { kind, userId, expires: Date.now() + SESSION_MS };
  return { token };
}
function dashboard(state, user) {
  const team = state.users.filter(item => item.active && item.committee && committeeKey(item.committee) === committeeKey(user.committee));
  const deliverables = state.deliverables.filter(item => item.assignee === user.id || (!item.assignee && item.committee && committeeKey(item.committee) === committeeKey(user.committee)));
  return { profile: safeUser(user), team: team.map(({ name, role, email, phone, photo }) => ({ name, role, email, phone, photo })), deliverables };
}
function adminData(state) { return { users: state.users.map(safeUser), deliverables: state.deliverables }; }
function seedExamples(state, committee) {
  ['Produce an investment research outline (Example)', 'Develop an investment thesis (Example)', 'Prepare a stock pitch (Example)'].forEach((title, index) => {
    state.deliverables.push({ id: randomUUID(), title, committee, assignee: '', status: 'Open', deadline: new Date(Date.now() + (index + 1) * 14 * 86400000).toISOString().slice(0, 10), completedBy: '', completedAt: '', reviewedAt: '' });
  });
}
function saveUser(state, input) {
  let user = input.id ? state.users.find(item => item.id === input.id) : null;
  if (input.id && !user) fail('Student not found.');
  const username = clean(input.username, 'student name', 100, true);
  if (state.users.some(item => item.id !== input.id && item.username.toLowerCase() === username.toLowerCase())) fail('That student name is already in use.');
  const isNew = !user;
  if (!user) user = { id: randomUUID(), setupDone: false, photo: '', industry: '', target1: '', target2: '', target3: '' };
  const fields = { name: 120, school: 160, classYear: 30, committee: 160, role: 160, responsibilities: 3000, email: 200, phone: 60 };
  for (const [key, length] of Object.entries(fields)) user[key] = clean(input[key], key, length, ['name', 'school', 'classYear', 'committee', 'role'].includes(key));
  const knownCommittee = state.users.find(item => committeeKey(item.committee) === committeeKey(user.committee));
  if (knownCommittee) user.committee = knownCommittee.committee;
  user.username = username; user.active = input.active === true; user.isAdmin = input.isAdmin === true;
  if (input.password) {
    const password = String(input.password);
    if (password.length < 10 || password.length > 200) fail('Passwords must be 10 to 200 characters.');
    user.salt = randomBytes(32).toString('hex'); user.passwordHash = passwordHash(password, user.salt);
    for (const [key, session] of Object.entries(state.sessions)) if (session.userId === user.id) delete state.sessions[key];
  } else if (!user.passwordHash) fail('Enter a password for the new account.');
  if (isNew) {
    if (!knownCommittee) seedExamples(state, user.committee);
    state.users.push(user);
  }
  return adminData(state);
}
function saveDeliverable(state, input) {
  let task = input.id ? state.deliverables.find(item => item.id === input.id) : null;
  if (input.id && !task) fail('Deliverable not found.');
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
  if (isNew) state.deliverables.push(task);
  return adminData(state);
}
function action(state, input, ip) {
  if (input.action === 'studentLogin') {
    const username = clean(input.username, 'student name', 100, true).toLowerCase();
    const password = String(input.password || '');
    if (password.length > 200) fail('Invalid student name or password.');
    for (const [entry, value] of Object.entries(state.attempts)) if (value.expires < Date.now()) delete state.attempts[entry];
    const key = hash(username + '\n' + ip);
    const attempts = state.attempts[key] || { count: 0, expires: 0 };
    if (attempts.expires > Date.now() && attempts.count >= 8) return { error: 'Too many attempts. Try again in 10 minutes.' };
    const user = state.users.find(item => item.username.toLowerCase() === username);
    if (!matchesPassword(password, user) || !user?.active) {
      state.attempts[key] = { count: (attempts.expires > Date.now() ? attempts.count : 0) + 1, expires: Date.now() + 600000 };
      return { error: 'Invalid student name or password.' };
    }
    delete state.attempts[key];
    return { data: newSession(state, 'student', user.id) };
  }
  if (input.action === 'adminLogin') return { data: newSession(state, 'admin') };
  if (input.action === 'logout') { delete state.sessions[tokenHash(input.token)]; return { data: {} }; }
  const session = requireSession(state, input.token);
  if (input.action === 'dashboard') return { data: dashboard(state, requireStudent(session)) };
  if (input.action === 'setupProfile') {
    const user = requireStudent(session);
    if (user.setupDone) fail('Your professional profile has already been saved.');
    for (const key of ['industry', 'target1', 'target2', 'target3']) user[key] = clean(input[key], key, key === 'industry' ? 160 : 200, true);
    user.setupDone = true;
    return { data: dashboard(state, user) };
  }
  if (input.action === 'updateProfile') {
    const user = requireStudent(session);
    user.name = clean(input.name, 'name', 120, true);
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
  requireAdmin(session);
  if (input.action === 'adminData') return { data: adminData(state) };
  if (input.action === 'saveUser') return { data: saveUser(state, input) };
  if (input.action === 'resetProfile') {
    const user = state.users.find(item => item.id === input.id);
    if (!user) fail('Student not found.');
    user.setupDone = false; user.industry = ''; user.target1 = ''; user.target2 = ''; user.target3 = '';
    return { data: adminData(state) };
  }
  if (input.action === 'saveDeliverable') return { data: saveDeliverable(state, input) };
  if (input.action === 'reviewDeliverable') {
    const task = state.deliverables.find(item => item.id === input.id);
    if (!task || task.status !== 'Submitted') fail('This deliverable is not awaiting review.');
    if (!['Approved', 'Open'].includes(input.status)) fail('Choose a review action.');
    task.status = input.status; task.reviewedAt = new Date().toISOString();
    if (task.status === 'Open') { task.completedBy = ''; task.completedAt = ''; }
    return { data: adminData(state) };
  }
  fail('Unknown request.');
}
async function readState() {
  const blob = await get(DATA_PATH, { access: 'private', useCache: false });
  if (!blob) {
    try { await put(DATA_PATH, JSON.stringify({ users: [], deliverables: [], sessions: {}, attempts: {} }), { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json' }); }
    catch (error) { if (!await get(DATA_PATH, { access: 'private', useCache: false })) throw error; }
    return readState();
  }
  return { state: JSON.parse(await new Response(blob.stream).text()), etag: blob.blob.etag.replace(/^W\//, '') };
}
async function verifyAdmin(input) {
  const response = await fetch(ADMIN_ENDPOINT, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'list', user: input.username, pass: input.password }), signal: AbortSignal.timeout(15000) });
  if (!response.ok || !(await response.json()).ok) fail('Administrator sign-in failed.');
}
async function perform(input, ip) {
  if (input.action === 'adminLogin') await verifyAdmin(input);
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
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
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
