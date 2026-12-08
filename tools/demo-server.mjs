// A local run of the whole site with a working student portal, so the portal
// can be clicked through without deploying anything or touching real data.
//
//   node tools/demo-server.mjs            then open http://localhost:8000
//   node tools/demo-server.mjs --port 9000
//
// It serves the repository as static files and answers /api/portal with the
// real request handler from portal/service/api/portal.js, so what you are
// clicking through is the actual access-control logic rather than a stand-in.
// State lives in memory and is seeded from data/people.json: it is thrown
// away when the server stops, and never reaches the production store.

import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const PORT = Number(argv[argv.indexOf('--port') + 1]) || 8000;

// ---- load the real handler with the storage import stubbed out -------------
const source = readFileSync(join(ROOT, 'portal/service/api/portal.js'), 'utf8')
  .replace(/^import \{[^}]*\} from '@vercel\/blob';$/m,
    'const get = null, put = null; class BlobPreconditionFailedError extends Error {}')
  + '\nexport { action, mergeRoster, adminScope, requireSession, PortalError };\n';
const dir = await mkdtemp(join(tmpdir(), 'bastion-demo-'));
const modulePath = join(dir, 'portal.mjs');
await writeFile(modulePath, source);
const { action, mergeRoster, adminScope, requireSession, PortalError } = await import(pathToFileURL(modulePath).href);

// ---- seed ------------------------------------------------------------------
const roles = createRequire(import.meta.url)(join(ROOT, 'portal/roles.js'));
const people = JSON.parse(readFileSync(join(ROOT, 'data/people.json'), 'utf8'));
const passwordHash = (password, salt) => pbkdf2Sync(password, salt, 210000, 32, 'sha256').toString('hex');

// One account is left on its handed-out password so the forced password
// change can be seen; everyone else is ready to sign straight in.
const FORCE_CHANGE = 'agould';

const taken = new Set();
function login(name) {
  let candidate = roles.proposeUsername(name);
  if (taken.has(candidate)) { let n = 2; while (taken.has(candidate + n)) n++; candidate += n; }
  taken.add(candidate);
  return candidate;
}

const state = { users: [], deliverables: [], sessions: {}, attempts: {} };
// DEMO_EMPTY=1 starts with no accounts at all, which is what production looks
// like before anyone has been seeded. Use it to exercise tools/seed-portal.mjs
// end to end.
const EMPTY = process.env.DEMO_EMPTY === '1';
const credentials = [];
for (const person of people.people) {
  if (EMPTY) break;
  if (!person.school) continue;
  const username = login(person.name);
  const password = roles.schoolLabel(person.school);
  const salt = randomBytes(32).toString('hex');
  state.users.push({
    id: randomUUID(), username, name: person.name, active: true,
    school: person.school, committee: person.committee,
    chapterRole: person.chapterRole || 'member', investorRole: person.investorRole || 'member',
    responsibilities: roles.responsibilitiesFor(person.chapterRole, person.investorRole).join('\n'),
    email: person.email, phone: person.phone, classYear: person.classYear || '2030',
    isAdmin: false, setupDone: true, mustChangePassword: username === FORCE_CHANGE,
    industry: 'Investment Management', target1: 'Firm A', target2: 'Firm B', target3: 'Firm C',
    photo: '', salt, passwordHash: passwordHash(password, salt)
  });
  credentials.push({ username, password, person });
}

// The eight shared chapter logins. Demo passwords only: the real ones are
// created by tools/seed-portal.mjs and never live in this repository.
const chapterLogins = [];
for (const school of EMPTY ? [] : roles.SCHOOLS) {
  const username = school.value === 'penn' ? 'UPenn' : school.value[0].toUpperCase() + school.value.slice(1);
  const password = 'demo-' + school.value + '-chapter-login';
  const salt = randomBytes(32).toString('hex');
  state.users.push({
    id: randomUUID(), username, name: school.label + ' Chapter Login', active: true,
    // No role, no committee, no standing: a way into the chapter, not a member.
    school: school.value, committee: '', chapterRole: '', investorRole: '',
    responsibilities: '', email: '', phone: '', classYear: '',
    isAdmin: false, setupDone: true, mustChangePassword: false, serviceAccount: true,
    industry: '', target1: '', target2: '', target3: '',
    photo: '', salt, passwordHash: passwordHash(password, salt)
  });
  chapterLogins.push({ username, password, label: school.label });
}

// A couple of deliverables per committee so the admin view is not empty.
for (const committee of people.committees) {
  for (const [i, title] of ['Produce a research outline', 'Prepare a stock pitch'].entries()) {
    state.deliverables.push({
      id: randomUUID(), title: title + ' (' + committee.name + ')', committee: committee.slug,
      assignee: '', status: 'Open', deadline: new Date(Date.now() + (i + 2) * 14 * 86400000).toISOString().slice(0, 10),
      completedBy: '', completedAt: '', reviewedAt: ''
    });
  }
}

// ---- static files ----------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.pdf': 'application/pdf', '.woff2': 'font/woff2'
};

function resolve(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  // Mirror vercel.json: cleanUrls with trailingSlash, so /responsibilities/
  // serves responsibilities.html and /chapters/penn/ serves its index.html.
  const bare = clean.replace(/\/$/, '');
  const candidates = clean.endsWith('/')
    ? [join(ROOT, clean, 'index.html'), join(ROOT, bare + '.html')]
    : [join(ROOT, clean), join(ROOT, clean + '.html'), join(ROOT, clean, 'index.html')];
  for (const candidate of candidates) {
    if (!candidate.startsWith(ROOT)) continue;           // no escaping the repo
    if (existsSync(candidate) && extname(candidate)) return candidate;
  }
  return null;
}

const blobs = new Map();
const server = createServer(async (req, res) => {
  const url = req.url || '/';

  if (url.split('?')[0] === '/api/portal') {
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
    catch { return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'Invalid request.' })); }
    try {
      // The applications sheet is a Google Apps Script the demo has no
      // credentials for, so it answers with invented applicants. The scoping
      // is the real rule: an officer sees only their own chapter's, and
      // partner inquiries are shown to everyone.
      if (body.action === 'applications') {
        const session = requireSession(state, body.token);
        const scope = adminScope(session);
        if (!scope) throw new PortalError('Administrator access required.');
        const headers = ['Timestamp', 'Full Name', 'School', 'Phone Number', 'Why do you want to join Bastion?', 'Email'];
        const all = [
          ['2026-11-24', 'Faisal Alzarouni', 'University of Pennsylvania', '2158688626', 'Interested in the fund', 'faisal@example.edu'],
          ['2026-11-25', 'Priya Raman', 'Columbia University', '9175550143', 'Equities research', 'priya@example.edu'],
          ['2026-11-26', 'Tom Whitlock', 'Columbia University', '9175550199', 'Existing member', 'tom@example.edu'],
          ['2026-11-27', 'Ana Ferreira', 'Harvard University', '6175550117', 'Quant strategies', 'ana@example.edu']
        ];
        const labels = Object.fromEntries(roles.SCHOOLS.map(s => [s.label.toLowerCase(), s.value]));
        const rows = scope.society ? all : all.filter(r => scope.schools.includes(labels[r[2].toLowerCase()]));
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ ok: true, data: {
          headers, rows, hidden: all.length - rows.length, society: scope.society,
          inquiries: { headers: ['Timestamp', 'First Name', 'Last Name', 'Company', 'Email', 'Message'], rows: [
            ['2026-11-20', 'Dana', 'Kerr', 'Northfield Capital', 'dana@example.com', 'Interested in sponsoring a trek.'],
            ['2026-11-28', 'Sam', 'Oduya', 'Harrow Partners', 'sam@example.com', 'Would like to speak at a chapter event.']
          ] }
        } }));
      }

      // Publishing commits to GitHub, which the demo must never do. It is
      // answered here as a dry run instead: the same merge the real publish
      // would perform, reported but not written anywhere.
      if (body.action === 'publish') {
        const session = requireSession(state, body.token);
        const scope = adminScope(session);
        if (!scope) throw new PortalError('Administrator access required.');
        const current = JSON.parse(readFileSync(join(ROOT, 'data/people.json'), 'utf8'));
        const { added, updated, removed } = mergeRoster(current, state, scope);
        const counts = [added.length ? added.length + ' added' : '', updated.length ? updated.length + ' updated' : '',
          removed.length ? removed.length + ' removed' : ''].filter(Boolean).join(', ') || 'no change';
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ ok: true, data: {
          published: false,
          message: 'Demo: nothing was published. A real publish would make ' + counts + '.',
          log: []
        } }));
      }
      // perform() puts the picture in Vercel Blob before the synchronous
      // write records its URL. The demo has no storage account, so it keeps
      // the bytes in memory and serves them back from /demo-blob/ — the URL
      // written into the state is the same shape production would store.
      if (body.action === 'uploadPhoto' && body.clear !== true && !body.image) {
        const path = String(body.photoUrl || '');
        if (!/^\/media\/[\w./-]+\.(jpe?g|png|webp)(\?[\w=&.-]*)?$/i.test(path) || path.includes('..')) throw new PortalError('Choose a JPEG or PNG image.');
        body = { ...body, image: '', photoUrl: path };
      } else if (body.action === 'uploadPhoto' && body.clear !== true) {
        const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
        if (!match) throw new PortalError('Choose a JPEG or PNG image.');
        const bytes = Buffer.from(match[2], 'base64');
        if (bytes.length > 1500000) throw new PortalError('That image is too large. Try a smaller one.');
        const name = 'student-portal/photos/' + Date.now() + '-' + randomUUID().slice(0, 8) + (match[1] === 'png' ? '.png' : '.jpg');
        blobs.set(name, { bytes, type: 'image/' + match[1] });
        body = { ...body, image: '', photoUrl: 'https://demo0000.public.blob.vercel-storage.com/' + name };
      }
      const result = action(state, body, '127.0.0.1');
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(result.error ? { ok: false, error: result.error } : { ok: true, data: result.data }));
    } catch (error) {
      const message = error instanceof PortalError ? error.message : 'Something went wrong.';
      if (!(error instanceof PortalError)) console.error(error);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: message }));
    }
  }

  // The pictures uploaded in this run, served back so the portal and the team
  // pages can show them. Production reads these from Vercel Blob.
  if (url.startsWith('/demo-blob/')) {
    const blob = blobs.get(decodeURIComponent(url.slice('/demo-blob/'.length).split('?')[0]));
    if (!blob) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('No such picture'); }
    res.writeHead(200, { 'content-type': blob.type, 'cache-control': 'no-store' });
    return res.end(blob.bytes);
  }

  // Point the portal at this server instead of the deployed function, without
  // editing the committed config.
  if (url.split('?')[0] === '/portal/config.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ endpoint: '/api/portal' }));
  }

  const file = resolve(url === '/' ? '/index.html' : url);
  if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found: ' + url); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(500).end('Could not read ' + file); }
});

server.listen(PORT, () => {
  const show = key => credentials.filter(c => c.person.school === key && roles.isChapterAdmin(c.person.chapterRole));
  console.log('\n  Bastion demo running at http://localhost:' + PORT);
  console.log('  In-memory data seeded from data/people.json. Nothing here touches production.\n');
  console.log('  Open the site, click Student Login, then "Admin login",');
  console.log('  and sign in as one of these:\n');
  for (const school of roles.SCHOOLS) {
    const officers = show(school.value);
    if (!officers.length) continue;
    console.log('  ' + school.label);
    for (const c of officers) {
      const flag = c.username === FORCE_CHANGE ? '   <- still on its handed-out password' : '';
      console.log('     ' + c.username.padEnd(16) + c.password + flag);
    }
  }
  console.log('\n  Shared chapter logins (demo passwords; the real ones come from');
  console.log('  tools/seed-portal.mjs). These hold no role and no committee,');
  console.log('  go straight to the admin page, and stay off the team pages:\n');
  for (const c of chapterLogins) console.log('     ' + c.username.padEnd(16) + c.password);
  console.log('\n  Every other member signs in through "Student login" with the');
  console.log('  same pattern: first initial + surname, password is their school.');
  console.log('  Ctrl-C to stop.\n');
});
