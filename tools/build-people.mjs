// Regenerates the people grids on investment-team.html and chapters/chapter-page.js
// from data/people.json, which is the single source of truth.
//
//   node tools/build-people.mjs          rewrite the files in place
//   node tools/build-people.mjs --check  exit 1 if the files are out of date
//
// The portal's publish action runs this before committing, so an edit made in
// the student manager reaches the website without anyone hand-editing markup.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(ROOT, 'data/people.json'), 'utf8'));
const roles = createRequire(import.meta.url)(join(ROOT, 'portal/roles.js'));

const INVESTOR_LABEL = { pm: 'Portfolio Manager', apm: 'Associate Portfolio Manager', member: 'Analyst' };
const VP_LABEL = {
  'vp-internal': 'Vice President of Internal Affairs',
  'vp-external': 'Vice President of External Affairs',
  'vp-outreach': 'Vice President of Community Outreach'
};
const VP_ORDER = ['vp-internal', 'vp-external', 'vp-outreach'];

const enc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/’/g, '&rsquo;');

const schoolLabel = key => data.schools[key] || '';
const committeeLabel = slug => (data.committees.find(c => c.slug === slug) || {}).name || '';

// ---------------------------------------------------------------- committees
function committeeCard(p, delay) {
  const role = enc(INVESTOR_LABEL[p.investorRole] || 'Analyst') + (p.suffix ? ' ' + enc(p.suffix) : '');
  const name = enc(p.name);
  const portrait = p.photo
    ? '<div class="ph pic"><img src="' + p.photo + '" alt="' + name + '" loading="lazy"></div>'
    : '<div class="ph"><span></span></div>';
  const inner = '<h3>' + name + '</h3><p class="pt">' + role + '</p><p class="ps">'
    + enc(schoolLabel(p.school)) + '</p>' + portrait;
  return p.linkedin
    ? '<a class="pc d' + delay + '" href="' + p.linkedin + '" target="_blank" rel="noopener">' + inner + '</a>'
    : '<article class="pc d' + delay + '">' + inner + '</article>';
}

function openSeatCard(seat, delay) {
  return '<article class="pc d' + delay + '"><h3>First Last</h3><p class="pt">'
    + enc(INVESTOR_LABEL[seat.investorRole] || 'Analyst')
    + '</p><p class="ps">School</p><div class="ph"><span></span></div></article>';
}

// Portfolio managers always come first, then associate portfolio managers,
// then analysts, whatever order people were added or edited in. Within a
// rank, the saved order and then the name decide.
const RANK = { pm: 0, apm: 1 };
const rankOf = role => RANK[role] ?? 2;
function committeeGrid(committee) {
  const slots = [
    ...data.people.filter(p => p.committee === committee.slug)
      .map(p => ({ rank: rankOf(p.investorRole), order: p.committeeOrder ?? 99, name: p.name, render: d => committeeCard(p, d) })),
    ...(committee.openSeats || [])
      .map(s => ({ rank: rankOf(s.investorRole), order: s.order ?? 99, name: '', render: d => openSeatCard(s, d) }))
  ].sort((a, b) => a.rank - b.rank || a.order - b.order || a.name.localeCompare(b.name));
  return slots.map((slot, i) => slot.render(i % 4)).join('');
}

function buildInvestmentTeam(html) {
  for (const committee of data.committees) {
    const panel = new RegExp(
      '(<div class="rt-panel[^"]*" role="tabpanel" id="p-' + committee.slug + '"[\\s\\S]*?<div class="pgrid">)([\\s\\S]*?)(</div></div>)'
    );
    if (!panel.test(html)) throw new Error('no panel for committee ' + committee.slug);
    html = html.replace(panel, (_, head, __, tail) => head + committeeGrid(committee) + tail);
  }
  return html;
}

// ------------------------------------------------------------------ chapters
function chapterLiterals() {
  const presidents = {}, officers = {}, members = {};
  for (const p of data.people) {
    if (!p.school || p.hiddenFromChapter === p.school) continue;
    const entry = { name: enc(p.name) };
    if (p.linkedin) entry.url = p.linkedin;
    if (p.photo) entry.photo = p.photo;

    if (p.chapterRole === 'president') {
      presidents[p.school] = entry;
    } else if (VP_LABEL[p.chapterRole]) {
      officers[p.school] = officers[p.school] || {};
      officers[p.school][VP_LABEL[p.chapterRole]] = p.suffix
        ? { ...entry, suffix: ' ' + enc(p.suffix) }
        : entry;
    } else {
      // Chapter member cards show the society title when there is one,
      // otherwise the committee standing.
      const role = p.societyRole
        ? enc(p.societyRole)
        : enc(INVESTOR_LABEL[p.investorRole] || 'Analyst')
          + (p.suffix ? ' ' + enc(p.suffix) : '')
          + (p.committee ? ', ' + enc(committeeLabel(p.committee)) : '');
      members[p.school] = members[p.school] || [];
      members[p.school].push({ name: enc(p.name), role, ...(p.linkedin ? { url: p.linkedin } : {}), ...(p.photo ? { photo: p.photo } : {}) });
    }
  }
  return { presidents, officers, members };
}

function replaceLiteral(js, name, value) {
  const marker = 'const ' + name + ' = ';
  const start = js.indexOf(marker);
  if (start < 0) throw new Error('missing literal ' + name);
  const open = js.indexOf(value.startsWith('[') ? '[' : '{', start);
  let depth = 0, i = open, str = null;
  for (; i < js.length; i++) {
    const c = js[i];
    if (str) { if (c === '\\') i++; else if (c === str) str = null; continue; }
    if (c === '"' || c === "'") { str = c; continue; }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { depth--; if (!depth) break; }
  }
  return js.slice(0, open) + value + js.slice(i + 1);
}

function buildChapterPage(js) {
  const { presidents, officers, members } = chapterLiterals();
  js = replaceLiteral(js, 'PRESIDENTS', JSON.stringify(presidents));
  js = replaceLiteral(js, 'OFFICERS', JSON.stringify(officers));
  js = replaceLiteral(js, 'MEMBERS', JSON.stringify(members));
  return js;
}

// ----------------------------------------------------------- responsibilities
// The page is generated from portal/roles.js, the same table the portal uses
// to fill a student's responsibilities in, so the two cannot drift.
function dutyList(items) {
  return '<ul class="resp-list">' + items.map(item => '<li>' + enc(item) + '</li>').join('') + '</ul>';
}

function buildResponsibilities(html) {
  // Counted rather than written down, so flipping a role's admin flag in
  // portal/roles.js cannot leave this sentence saying the wrong number.
  const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  const admins = roles.CHAPTER_ROLES.filter(role => role.admin).length;
  const adminCount = WORDS[admins] || String(admins);

  const chapter = roles.CHAPTER_ROLES.map(role => {
    const scope = role.admin
      ? '<p class="resp-scope resp-admin">Administers their own chapter in the portal.</p>'
      : '<p class="resp-scope">No administrator access.</p>';
    return '<article class="resp-role"><h3>' + enc(role.label) + '</h3>' + scope
      + dutyList(roles.RESPONSIBILITIES[role.value] || []) + '</article>';
  }).join('');

  const committee = roles.INVESTOR_ROLES.map(role => {
    const items = roles.INVESTOR_RESPONSIBILITIES[role.value] || [];
    const body = items.length
      ? dutyList(items)
      : '<p class="resp-none">Carries the responsibilities of their chapter role, with no further duties on the committee.</p>';
    return '<article class="resp-role"><h3>' + enc(role.label) + '</h3>' + body + '</article>';
  }).join('');

  const block = [
    '<!--ROLES-->',
    '<section class="resp-section"><div class="resp-wrap">',
    '<h2>Chapter roles</h2>',
    '<p class="resp-lead">Held at one chapter. ' + adminCount + ' of these roles carry administrator access to that chapter, and to no other.</p>',
    '<div class="resp-grid">' + chapter + '</div>',
    '</div></section>',
    '<section class="resp-section alt"><div class="resp-wrap">',
    '<h2>Committee standings</h2>',
    '<p class="resp-lead">Held on one research committee, alongside the chapter role. These duties are added to it.</p>',
    '<div class="resp-grid">' + committee + '</div>',
    '</div></section>',
    '<!--/ROLES-->'
  ].join('\n');

  return html.replace(/<!--ROLES-->[\s\S]*?<!--\/ROLES-->/, block);
}

// --------------------------------------------------------------------- main
const targets = [
  { file: 'investment-team.html', build: buildInvestmentTeam },
  { file: 'chapters/chapter-page.js', build: buildChapterPage },
  { file: 'responsibilities.html', build: buildResponsibilities }
];

const check = process.argv.includes('--check');
let stale = false;
for (const { file, build } of targets) {
  const path = join(ROOT, file);
  const before = readFileSync(path, 'utf8');
  const after = build(before);
  if (before === after) { console.log('unchanged  ' + file); continue; }
  stale = true;
  if (check) console.error('out of date ' + file);
  else { writeFileSync(path, after); console.log('rewrote    ' + file); }
}
if (check && stale) process.exit(1);
