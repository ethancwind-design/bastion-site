// The Bastion portal: one page for every account. What the sidebar shows is
// decided by the server ('me' returns an access list), and every action is
// checked again on the server, so hiding a link here is never the only guard.
(function () {
  const api = window.portalApi;
  const R = window.BASTION_ROLES;
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let token = api.token() || api.adminToken();
  let access = null;     // what this account may open
  let member = null;     // the member's own dashboard, for member accounts
  let sitePhotos = {};

  const COURSES = [
    ['Accounting Crash Course', 'The three financial statements and how they fit together.'],
    ['Advanced Accounting', 'Accounting topics that change how investors read a company.'],
    ['Buy Side Financial Modeling and Stock Analysis', 'A framework for modeling businesses and judging investment ideas.'],
    ['Debt Capital Markets Primer', 'Debt markets, financing instruments and how capital is raised.'],
    ['Sell Side Equity Research', 'How analysts research companies and communicate a view.'],
    ['LBO Modeling', 'Leveraged buyout models and what drives the returns.'],
    ['REIT Modeling', 'Analyzing and modeling real estate investment trusts.'],
    ['Private Equity Deal Process', 'The stages of a private equity transaction.'],
    ['Sourcing and Structuring Deals', 'Finding opportunities and structuring transactions.'],
    ['Books', 'Books and primers selected for members.']
  ];
  const BANDS = ['#0a205a', '#234da7', '#3d6b8f', '#1f4f4a', '#5a4a7a', '#7a4a3a', '#2f5d8a', '#45556e', '#14365e', '#6b5a2e'];

  // ------------------------------------------------------------ helpers
  const initials = name => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join('') || 'B';
  const PHOTO = /^(data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+|\/api\/portal\?photo=[a-f0-9-]+\.(jpg|png)|https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[\w./%-]+|\/media\/[\w./-]+\.(jpe?g|png|webp)(\?[\w=&.-]*)?)$/i;
  function avatar(name, photo) {
    const src = photo || sitePhotos[R.slugify(name)] || '';
    return PHOTO.test(src) ? '<img src="' + esc(src) + '" alt="">' : esc(initials(name));
  }
  const fmtDay = v => { if (!v) return 'No deadline'; const d = new Date(v + 'T12:00:00'); return isNaN(d) ? v : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const fmtTime = v => new Date(v).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const standing = p => (p.chapterRole && p.chapterRole !== 'member') ? R.chapterRoleLabel(p.chapterRole) : (R.investorRoleLabel(p.investorRole) || 'Member');
  const request = (action, payload) => api.request(action, Object.assign({ token }, payload || {}));
  const view = html => { $('view').innerHTML = html; };
  const message = (el, text, error) => { if (!el) return; el.textContent = text || ''; el.classList.toggle('err', !!error); };
  const options = (list, selected) => list.map(o => '<option value="' + esc(o.value) + '"' + (o.value === selected ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('');

  async function loadSitePhotos() {
    try {
      const response = await fetch('/data/people.json', { cache: 'no-cache' });
      if (!response.ok) return;
      for (const p of (await response.json()).people || []) if (p.slug && p.photo) sitePhotos[p.slug] = p.photo;
    } catch (error) { /* pictures are optional */ }
  }

  // ------------------------------------------------------------ dialogs
  function openDialog(html) {
    const d = $('dialog');
    d.innerHTML = html;
    d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => d.close()));
    d.showModal();
    return d;
  }
  // A second dialog for cropping, so it can sit over a form without losing it.
  const cropDialog = document.createElement('dialog');
  cropDialog.className = 'dialog';
  document.body.appendChild(cropDialog);

  // Lets the person drag and zoom a square crop, and hands back a 500 x 500
  // JPEG. Resolves to null if they cancel.
  function cropPhoto(file) {
    return new Promise(resolve => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { alert('Choose a JPEG, PNG or WebP image.'); resolve(null); return; }
      const url = URL.createObjectURL(file), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); alert('That image could not be read.'); resolve(null); };
      img.onload = () => {
        const V = 300, OUT = 500, base = Math.max(V / img.width, V / img.height);
        let zoom = 1, x = 0, y = 0;
        const small = Math.min(img.width, img.height) < OUT;
        cropDialog.innerHTML = '<h2>Crop photo</h2><p class="note" style="margin:-8px 0 14px">Drag to position, zoom to fit. Saved at 500 × 500.</p>'
          + (small ? '<p class="msg err" style="margin:0 0 12px">This picture is smaller than 500 × 500, so it may look soft.</p>' : '')
          + '<div class="crop"><canvas width="' + V + '" height="' + V + '"></canvas></div>'
          + '<label class="crop-zoom">Zoom <input type="range" min="1" max="4" step="0.01" value="1"></label>'
          + '<div class="form"><div class="buttons"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="button" class="btn" data-use>Use photo</button></div></div>';
        const canvas = cropDialog.querySelector('canvas'), ctx = canvas.getContext('2d');
        const size = () => [img.width * base * zoom, img.height * base * zoom];
        const clamp = () => { const [w, h] = size(); x = Math.max(-(w - V) / 2, Math.min((w - V) / 2, x)); y = Math.max(-(h - V) / 2, Math.min((h - V) / 2, y)); };
        const draw = (context, px) => {
          const [w, h] = size(), k = px / V;
          context.fillStyle = '#fff'; context.fillRect(0, 0, px, px);
          context.drawImage(img, (V / 2 + x - w / 2) * k, (V / 2 + y - h / 2) * k, w * k, h * k);
        };
        const redraw = () => { clamp(); draw(ctx, V); };
        redraw();
        let drag = null;
        canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
        canvas.addEventListener('pointermove', e => { if (!drag) return; x -= drag[0] - e.clientX; y -= drag[1] - e.clientY; drag = [e.clientX, e.clientY]; redraw(); });
        canvas.addEventListener('pointerup', () => { drag = null; });
        cropDialog.querySelector('input').addEventListener('input', e => { zoom = Number(e.target.value); redraw(); });
        const finish = value => { cropDialog.close(); URL.revokeObjectURL(url); resolve(value); };
        cropDialog.querySelector('[data-cancel]').addEventListener('click', () => finish(null));
        cropDialog.querySelector('[data-use]').addEventListener('click', () => {
          const out = document.createElement('canvas'); out.width = OUT; out.height = OUT;
          draw(out.getContext('2d'), OUT);
          finish(out.toDataURL('image/jpeg', 0.88));
        });
        cropDialog.oncancel = event => { event.preventDefault(); finish(null); };
        cropDialog.showModal();
      };
      img.src = url;
    });
  }
  // The photo row used in both profile forms. Returns a getter for the
  // picture chosen, if any.
  function photoPicker(root, name, current) {
    let chosen = '';
    root.innerHTML = '<div class="av">' + avatar(name, current) + '</div><div><button type="button" class="btn ghost">Choose photo</button>'
      + '<input type="file" accept="image/jpeg,image/png,image/webp" hidden><p class="note" style="font-size:12px;margin-top:6px">Square, at least 500 × 500. You can crop it next.</p></div>';
    const input = root.querySelector('input');
    root.querySelector('button').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files[0]; input.value = '';
      if (!file) return;
      const data = await cropPhoto(file);
      if (data) { chosen = data; root.querySelector('.av').innerHTML = '<img src="' + data + '" alt="">'; }
    });
    return () => chosen;
  }

  // ------------------------------------------------------------ navigation
  function pages() {
    const m = access.kind === 'member';
    const main = [];
    if (m) main.push(['profile', 'Profile']);
    main.push(['courses', 'Courses']);
    if (m) main.push(['responsibilities', 'Responsibilities']);
    if (m || access.manageDeliverables) main.push(['deliverables', 'Deliverables']);
    if (m || access.calendar) main.push(['calendar', 'Calendar']);
    main.push(['committees', 'Committees']);
    if (m) main.push(['slack', 'Slack']);
    const admin = [];
    if (access.students) admin.push(['students', 'Students']);
    if (access.applications) admin.push(['applications', 'Applications']);
    if (access.inquiries) admin.push(['inquiries', 'Partner Inquiries']);
    return { main, admin };
  }
  function buildNav() {
    const { main, admin } = pages();
    const link = ([id, label]) => '<a href="#' + id + '" data-page="' + id + '">' + esc(label) + '</a>';
    $('nav').innerHTML = main.map(link).join('') + (admin.length ? '<div class="group">ADMINISTRATION</div>' + admin.map(link).join('') : '');
  }
  const RENDER = {};
  function route() {
    const { main, admin } = pages();
    const all = [...main, ...admin];
    const [page, arg] = location.hash.slice(1).split('/');
    const known = all.find(([id]) => id === page);
    const target = known ? page : all[0][0];
    if (!known) { history.replaceState(null, '', '#' + target); }
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.page === target));
    $('crumb').textContent = (all.find(([id]) => id === target)[1]).toUpperCase();
    window.scrollTo(0, 0);
    Promise.resolve(RENDER[target](arg)).catch(error => view('<div class="head"><h1>Something went wrong</h1></div><p class="msg err">' + esc(error.message) + '</p>'));
  }
  window.addEventListener('hashchange', route);

  async function refreshMember() {
    if (access.kind !== 'member') return;
    member = await request('me');
    access = member.access;
  }

  // ------------------------------------------------------------ profile
  RENDER.profile = function () {
    const p = member.profile;
    const sub = [R.schoolLabel(p.school), p.classYear ? 'Class of ' + p.classYear : '', R.chapterRoleLabel(p.chapterRole)].filter(Boolean).join(' · ');
    const team = member.team.filter(t => t.name !== p.name);
    view('<div class="profile-top"><div class="av big">' + avatar(p.name, p.photo) + '</div><div><h1>' + esc(p.name) + '</h1><p>' + esc(sub) + '</p></div>'
      + '<div class="actions"><button class="btn ghost" id="editProfile">Edit profile</button></div></div>'
      + '<div class="grid2"><section class="card"><h2>Contact</h2><dl>'
      + '<dt>Email</dt><dd>' + esc(p.email || '—') + '</dd><dt>Phone</dt><dd>' + esc(p.phone || '—') + '</dd>'
      + '<dt>School</dt><dd>' + esc(R.schoolLabel(p.school) || '—') + '</dd><dt>Committee</dt><dd>' + esc(R.committeeLabel(p.committee) || 'To be assigned') + '</dd></dl></section>'
      + '<section class="card"><h2>Professional profile</h2><dl><dt>Industry focus</dt><dd>' + esc(p.industry || '—') + '</dd>'
      + '<dt>Target firms</dt><dd>' + ([p.target1, p.target2, p.target3].filter(Boolean).map(esc).join('<br>') || '—') + '</dd></dl></section></div>'
      + '<section class="card"><h2>Your committee</h2><p class="note" style="margin:-8px 0 8px">' + esc([R.committeeLabel(p.committee), R.investorRoleLabel(p.investorRole)].filter(Boolean).join(' · ') || 'Not assigned yet') + '</p>'
      + (team.length ? team.map(t => '<div class="person"><div class="av">' + avatar(t.name, t.photo) + '</div><div><h3>' + esc(t.name) + '</h3><p>' + esc(standing(t)) + '</p></div>'
        + '<div class="note" style="font-size:12px;text-align:right">' + (t.email ? '<a href="mailto:' + esc(t.email) + '">' + esc(t.email) + '</a>' : '') + (t.phone ? '<br>' + esc(t.phone) : '') + '</div></div>').join('')
        : '<p class="note">Your committee will appear here once you are assigned.</p>')
      + '</section>');
    $('editProfile').addEventListener('click', editProfile);
  };
  function editProfile() {
    const p = member.profile;
    const field = (name, label, value, type, full) => '<label' + (full ? ' class="full"' : '') + '>' + label + '<input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value) + '"></label>';
    const d = openDialog('<h2>Edit profile</h2><form class="form"><div class="photo-pick"></div>'
      + field('name', 'Full name', p.name, 'text', true) + field('email', 'Email', p.email, 'email') + field('phone', 'Phone', p.phone, 'tel')
      + field('industry', 'Industry focus', p.industry, 'text', true) + field('target1', 'Target firm 1', p.target1) + field('target2', 'Target firm 2', p.target2) + field('target3', 'Target firm 3', p.target3)
      + '<p class="msg full" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
    const photo = photoPicker(d.querySelector('.photo-pick'), p.name, p.photo);
    const form = d.querySelector('form');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const out = form.querySelector('.msg'), button = form.querySelector('.buttons .btn:last-child');
      button.disabled = true; message(out, 'Saving…');
      try {
        await request('updateProfile', Object.fromEntries(new FormData(form)));
        if (photo()) await request('uploadPhoto', { image: photo() });
        await refreshMember(); d.close(); route();
      } catch (error) { message(out, error.message, true); }
      button.disabled = false;
    });
  }

  // ------------------------------------------------------------ courses
  RENDER.courses = function (arg) {
    const index = Number(arg);
    if (arg !== undefined && COURSES[index]) {
      const [title, about] = COURSES[index];
      view('<p class="crumbs"><a href="#courses">Courses</a> / ' + esc(title) + '</p>'
        + '<div class="course-band" style="background:' + BANDS[index] + '"></div>'
        + '<div class="head" style="padding-top:24px"><div><p class="note">BIS ' + (101 + index) + '</p><h1>' + esc(title) + '</h1><p>' + esc(about) + '</p></div></div>'
        + '<section class="card"><h2>Modules</h2><p class="note">Materials for this course will be posted here.</p></section>');
      return;
    }
    view('<div class="head"><div><h1>Courses</h1><p>The Bastion curriculum. Open a course to see its modules.</p></div></div><div class="courses">'
      + COURSES.map(([title], i) => '<a class="course" href="#courses/' + i + '"><div class="band" style="background:' + BANDS[i] + '"></div><div><small>BIS ' + (101 + i) + '</small><h3>' + esc(title) + '</h3></div></a>').join('')
      + '</div>');
  };

  // ------------------------------------------------------------ responsibilities
  RENDER.responsibilities = function () {
    const p = member.profile;
    const chapter = R.RESPONSIBILITIES[p.chapterRole] || [];
    const committee = R.INVESTOR_RESPONSIBILITIES[p.investorRole] || [];
    const list = items => '<ul class="plain">' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>';
    view('<div class="head"><div><h1>Responsibilities</h1><p>What your roles ask of you.</p></div></div>'
      + '<section class="card"><h2>' + esc(R.chapterRoleLabel(p.chapterRole) || 'Member') + '</h2><p class="note" style="margin:-8px 0 12px">' + esc(R.schoolLabel(p.school)) + ' chapter</p>' + list(chapter) + '</section>'
      + (committee.length ? '<section class="card"><h2>' + esc(R.investorRoleLabel(p.investorRole)) + '</h2><p class="note" style="margin:-8px 0 12px">' + esc(R.committeeLabel(p.committee)) + '</p>' + list(committee) + '</section>' : ''));
  };

  // ------------------------------------------------------------ deliverables
  const statusPill = s => '<span class="pill ' + esc(String(s).toLowerCase()) + '">' + esc(s === 'Submitted' ? 'In review' : s) + '</span>';
  RENDER.deliverables = async function () {
    let html = '<div class="head"><div><h1>Deliverables</h1><p>' + (member ? 'Work assigned to you and your committee.' : 'Assign work and review what comes back.') + '</p></div>'
      + (access.manageDeliverables ? '<div class="actions"><button class="btn" id="addTask">Add deliverable</button></div>' : '') + '</div>';
    if (member) {
      const tasks = member.deliverables;
      html += '<section class="card"><h2>Yours</h2>' + (tasks.length ? tasks.map(t => '<div class="row"><div><h3>' + esc(t.title) + '</h3><p>Due ' + esc(fmtDay(t.deadline)) + ' · ' + (t.assignee ? 'Assigned to you' : 'Whole committee') + '</p></div>'
        + statusPill(t.status) + (t.status === 'Open' ? '<button class="btn ghost" data-done="' + esc(t.id) + '">Mark complete</button>' : '') + '</div>').join('')
        : '<p class="note">Nothing assigned yet.</p>') + '<p class="msg" id="mineMsg"></p></section>';
    }
    if (access.manageDeliverables) html += '<section class="card"><h2>' + (member ? 'Manage' : 'All deliverables') + '</h2><div id="manage"><p class="note">Loading…</p></div><p class="msg" id="manageMsg"></p></section>';
    view(html);
    $('view').querySelectorAll('[data-done]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try { member = await request('completeDeliverable', { id: b.dataset.done }); access = member.access; route(); }
      catch (error) { message($('mineMsg'), error.message, true); b.disabled = false; }
    }));
    if (!access.manageDeliverables) return;
    let data = await request('adminData');
    const name = id => (data.users.find(u => u.id === id) || {}).name || 'Unknown';
    const draw = () => {
      const tasks = data.deliverables.slice().sort((a, b) => (a.status === 'Submitted' ? -1 : 0) - (b.status === 'Submitted' ? -1 : 0) || String(a.deadline).localeCompare(b.deadline));
      $('manage').innerHTML = tasks.length ? '<table class="table"><thead><tr><th>Deliverable</th><th>For</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>'
        + tasks.map(t => '<tr><td>' + esc(t.title) + (t.completedBy ? '<div class="note" style="font-size:12px">Submitted by ' + esc(name(t.completedBy)) + '</div>' : '') + '</td><td>' + esc(t.assignee ? name(t.assignee) : R.committeeLabel(t.committee)) + '</td><td>' + esc(fmtDay(t.deadline)) + '</td><td>' + statusPill(t.status) + '</td><td style="white-space:nowrap;text-align:right">'
          + (t.status === 'Submitted' ? '<button class="link" data-review="Approved" data-id="' + esc(t.id) + '">Approve</button> · <button class="link" data-review="Open" data-id="' + esc(t.id) + '">Return</button> · ' : '')
          + '<button class="link" data-edit="' + esc(t.id) + '">Edit</button></td></tr>').join('') + '</tbody></table>'
        : '<p class="note">No deliverables yet.</p>';
    };
    draw();
    $('manage').addEventListener('click', async event => {
      const review = event.target.closest('[data-review]'), edit = event.target.closest('[data-edit]');
      if (edit) taskDialog(data, data.deliverables.find(t => t.id === edit.dataset.edit), result => { data = result; draw(); });
      if (review) {
        review.disabled = true;
        try { data = await request('reviewDeliverable', { id: review.dataset.id, status: review.dataset.review }); draw(); }
        catch (error) { message($('manageMsg'), error.message, true); review.disabled = false; }
      }
    });
    $('addTask').addEventListener('click', () => taskDialog(data, null, result => { data = result; draw(); }));
  };
  function taskDialog(data, task, done) {
    const committees = data.scope.committees ? R.COMMITTEES.filter(c => data.scope.committees.includes(c.value)) : R.COMMITTEES;
    const students = data.users.filter(u => u.active !== false && !u.serviceAccount && u.name).sort((a, b) => a.name.localeCompare(b.name));
    const current = task ? (task.assignee ? 'u:' + task.assignee : 'c:' + task.committee) : 'c:' + committees[0].value;
    const target = '<optgroup label="Whole committee">' + committees.map(c => '<option value="c:' + esc(c.value) + '"' + (current === 'c:' + c.value ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('') + '</optgroup>'
      + (students.length ? '<optgroup label="One student">' + students.map(u => '<option value="u:' + esc(u.id) + '"' + (current === 'u:' + u.id ? ' selected' : '') + '>' + esc(u.name) + '</option>').join('') + '</optgroup>' : '');
    const d = openDialog('<h2>' + (task ? 'Edit deliverable' : 'Add deliverable') + '</h2><form class="form">'
      + '<label class="full">Deliverable<input name="title" required maxlength="240" value="' + esc(task ? task.title : '') + '"></label>'
      + '<label>Assign to<select name="target">' + target + '</select></label>'
      + '<label>Deadline<input name="deadline" type="date" required value="' + esc(task ? task.deadline : '') + '"></label>'
      + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
    const form = d.querySelector('form');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      const [kind, value] = values.target.split(/:(.*)/);
      try {
        done(await request('saveDeliverable', { id: task ? task.id : '', title: values.title, deadline: values.deadline, assignee: kind === 'u' ? value : '', committee: kind === 'c' ? value : '' }));
        d.close();
      } catch (error) { message(form.querySelector('.msg'), error.message, true); }
    });
  }

  // ------------------------------------------------------------ calendar
  RENDER.calendar = async function () {
    const edit = access.calendar;
    let events = member ? member.events : [];
    if (edit) events = (await request('chapterData')).events;
    const draw = () => {
      const upcoming = events.filter(e => new Date(e.startsAt) >= new Date(Date.now() - 3 * 3600e3));
      const past = events.filter(e => !upcoming.includes(e)).reverse().slice(0, 10);
      const row = e => { const d = new Date(e.startsAt); return '<div class="row"><div class="date"><span>' + d.toLocaleString('en-US', { month: 'short' }).toUpperCase() + '</span><b>' + d.getDate() + '</b></div><div><h3>' + esc(e.title) + '</h3><p>' + esc([fmtTime(e.startsAt), e.location].filter(Boolean).join(' · ')) + '</p>' + (e.description ? '<p>' + esc(e.description) + '</p>' : '') + '</div>'
        + (edit ? '<button class="link" data-edit="' + esc(e.id) + '">Edit</button><button class="link" style="color:#b3261e" data-delete="' + esc(e.id) + '">Delete</button>' : '') + '</div>'; };
      view('<div class="head"><div><h1>Calendar</h1><p>Your chapter’s meetings and events, in your local time.</p></div>' + (edit ? '<div class="actions"><button class="btn" id="addEvent">Add event</button></div>' : '') + '</div>'
        + '<section class="card"><h2>Upcoming</h2>' + (upcoming.length ? upcoming.map(row).join('') : '<p class="note">No meetings planned yet.' + (edit ? ' Add one to let your chapter know.' : '') + '</p>') + '<p class="msg" id="calMsg"></p></section>'
        + (past.length ? '<section class="card"><h2>Past</h2>' + past.map(row).join('') + '</section>' : ''));
      if (!edit) return;
      $('addEvent').addEventListener('click', () => eventDialog(null));
      $('view').querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => eventDialog(events.find(e => e.id === b.dataset.edit))));
      $('view').querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Delete this event?')) return;
        try { events = (await request('deleteChapterEvent', { id: b.dataset.delete })).events; draw(); }
        catch (error) { message($('calMsg'), error.message, true); }
      }));
    };
    const eventDialog = event => {
      let local = '';
      if (event) { const d = new Date(event.startsAt); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); local = d.toISOString().slice(0, 16); }
      const d = openDialog('<h2>' + (event ? 'Edit event' : 'Add event') + '</h2><form class="form">'
        + '<label class="full">Title<input name="title" required maxlength="200" value="' + esc(event ? event.title : '') + '"></label>'
        + '<label>Date and time<input name="startsAt" type="datetime-local" required value="' + esc(local) + '"></label>'
        + '<label>Location<input name="location" maxlength="200" value="' + esc(event ? event.location : '') + '"></label>'
        + '<label class="full">Details<textarea name="description" rows="3" maxlength="2000">' + esc(event ? event.description : '') + '</textarea></label>'
        + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
      const form = d.querySelector('form');
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        try {
          events = (await request('saveChapterEvent', { ...values, id: event ? event.id : '', startsAt: new Date(values.startsAt).toISOString() })).events;
          d.close(); draw();
        } catch (error) { message(form.querySelector('.msg'), error.message, true); }
      });
    };
    draw();
  };

  // ------------------------------------------------------------ committees
  const ORDER = { pm: 0, apm: 1, member: 2 };
  RENDER.committees = async function () {
    let data = await request('committees');
    const draw = () => {
      view('<div class="head"><div><h1>Committees</h1><p>Every research committee and who sits on it.</p></div></div>'
        + data.committees.map(c => {
          const people = c.members.slice().sort((a, b) => (ORDER[a.investorRole] ?? 3) - (ORDER[b.investorRole] ?? 3) || a.name.localeCompare(b.name));
          return '<section class="card committee"><h2>' + esc(R.committeeLabel(c.slug)) + '<span>' + people.length + (people.length === 1 ? ' member' : ' members') + '</span></h2>'
            + (people.length ? people.map(p => '<div class="person"><div class="av">' + avatar(p.name, p.photo) + '</div><div><h3>' + esc(p.name) + '</h3><p>' + esc([R.investorRoleLabel(p.investorRole), R.schoolLabel(p.school)].filter(Boolean).join(' · ')) + '</p></div>'
              + (p.edit ? '<button class="link" data-edit="' + esc(p.id) + '">Edit</button>' : '') + '</div>').join('') : '<p class="note">No one yet.</p>')
            + '</section>';
        }).join(''));
      $('view').querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const person = data.committees.flatMap(c => c.members).find(p => p.id === b.dataset.edit);
        const d = openDialog('<h2>' + esc(person.name) + '</h2><form class="form">'
          + '<label>Committee<select name="committee"' + (person.edit.move ? '' : ' disabled') + '>' + options(R.COMMITTEES, R.COMMITTEES.find(c => c.value === data.committees.find(x => x.members.includes(person)).slug).value) + '</select></label>'
          + '<label>Standing<select name="investorRole">' + options(R.INVESTOR_ROLES.filter(r => person.edit.roles.includes(r.value)), person.investorRole) + '</select></label>'
          + (person.edit.move ? '' : '<p class="note" style="grid-column:1/-1;font-size:12px">Chapter officers can move people between committees.</p>')
          + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
        const form = d.querySelector('form');
        form.addEventListener('submit', async e => {
          e.preventDefault();
          try {
            data = await request('saveMembership', { id: person.id, committee: form.elements.committee.value, investorRole: form.elements.investorRole.value });
            d.close(); draw(); refreshMember().catch(() => {});
          } catch (error) { message(form.querySelector('.msg'), error.message, true); }
        });
      }));
    };
    draw();
  };

  // ------------------------------------------------------------ slack
  RENDER.slack = function () {
    view('<div class="head"><div><h1>Slack</h1><p>Where Bastion talks day to day.</p></div></div>'
      + '<section class="card"><h2>Coming soon</h2><p class="note">The Bastion Slack workspace is being set up. The link to join will appear here.</p></section>');
  };

  // ------------------------------------------------------------ students
  RENDER.students = async function () {
    let data = await request('adminData');
    const many = data.scope.society || data.scope.schools.length > 1;
    view('<div class="head"><div><h1>Students</h1><p>' + esc(many ? 'Every chapter.' : R.schoolLabel(data.scope.schools[0]) + ' chapter.') + '</p></div>'
      + '<div class="actions"><input type="search" id="find" placeholder="Search"><button class="btn ghost" id="publish">Publish to website</button><button class="btn" id="addStudent">Add student</button></div></div>'
      + '<p class="msg" id="pubMsg" style="margin:-12px 0 12px"></p><div class="wrap" id="list"></div>');
    const draw = () => {
      const term = $('find').value.trim().toLowerCase();
      const rows = data.users.filter(u => !u.serviceAccount)
        .filter(u => !term || [u.name, u.username, R.committeeLabel(u.committee), R.schoolLabel(u.school)].join(' ').toLowerCase().includes(term))
        .sort((a, b) => a.name.localeCompare(b.name));
      $('list').innerHTML = rows.length ? '<table class="table"><thead><tr><th></th><th>Name</th>' + (many ? '<th>School</th>' : '') + '<th>Role</th><th>Committee</th><th>Login</th><th></th></tr></thead><tbody>'
        + rows.map(u => '<tr><td style="width:56px"><div class="av">' + avatar(u.name, u.photo) + '</div></td><td><b>' + esc(u.name) + '</b><div class="note" style="font-size:12px">' + esc(u.email || '') + '</div></td>'
          + (many ? '<td>' + esc(R.schoolLabel(u.school)) + '</td>' : '') + '<td>' + esc(standing(u)) + '</td><td>' + esc(R.committeeLabel(u.committee)) + '</td><td>' + esc(u.username) + '</td>'
          + '<td style="text-align:right"><button class="link" data-edit="' + esc(u.id) + '">Edit</button></td></tr>').join('') + '</tbody></table>'
        : '<p class="note" style="padding:20px">No students yet. Add the first one.</p>';
    };
    draw();
    $('find').addEventListener('input', draw);
    $('list').addEventListener('click', e => { const b = e.target.closest('[data-edit]'); if (b) studentDialog(data, data.users.find(u => u.id === b.dataset.edit), result => { data = result; draw(); }); });
    $('addStudent').addEventListener('click', () => studentDialog(data, null, result => { data = result; draw(); }));
    $('publish').addEventListener('click', async () => {
      const b = $('publish'); b.disabled = true; message($('pubMsg'), 'Publishing…');
      try { message($('pubMsg'), (await request('publish')).message); }
      catch (error) { message($('pubMsg'), error.message, true); }
      b.disabled = false;
    });
  };
  function studentDialog(data, user, done) {
    const schools = R.SCHOOLS.filter(s => data.scope.schools.includes(s.value));
    const isNew = !user;
    const u = user || { school: schools[0].value, chapterRole: 'member', investorRole: 'member', committee: '' };
    const input = (name, label, value, extra) => '<label' + (extra && extra.full ? ' class="full"' : '') + '>' + label + '<input name="' + name + '" value="' + esc(value || '') + '"' + (extra && extra.attrs || '') + '></label>';
    const d = openDialog('<h2>' + (isNew ? 'Add student' : esc(u.name)) + '</h2><form class="form" autocomplete="off"><div class="photo-pick"></div>'
      + input('name', 'Full name', u.name, { full: true, attrs: ' required maxlength="120"' })
      + input('username', 'Login', u.username, { attrs: ' required maxlength="100"' })
      + '<label>Password<input name="password" type="password" autocomplete="new-password" minlength="10"' + (isNew ? ' required' : ' placeholder="Leave blank to keep"') + '><small>At least 10 characters. They choose their own when they first sign in.</small></label>'
      + (schools.length > 1 ? '<label>School<select name="school">' + options(schools, u.school) + '</select></label>' : '<input type="hidden" name="school" value="' + esc(schools[0].value) + '">')
      + input('classYear', 'Class year', u.classYear, { attrs: ' maxlength="30" placeholder="2028"' })
      + input('email', 'Email', u.email, { attrs: ' type="email" maxlength="200"' })
      + input('phone', 'Phone', u.phone, { attrs: ' type="tel" maxlength="60"' })
      + '<label>Chapter role<select name="chapterRole">' + options(R.CHAPTER_ROLES, u.chapterRole) + '</select><small>Presidents and vice presidents can manage the chapter.</small></label>'
      + '<label>Committee<select name="committee" required><option value="">Choose…</option>' + options(R.COMMITTEES, u.committee) + '</select></label>'
      + '<label>Committee standing<select name="investorRole">' + options(R.INVESTOR_ROLES, u.investorRole) + '</select></label>'
      + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons">' + (isNew ? '' : '<button type="button" class="btn danger left" data-delete>Remove</button>')
      + '<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
    const form = d.querySelector('form'), out = form.querySelector('.msg');
    const photo = photoPicker(d.querySelector('.photo-pick'), u.name || '', u.photo);
    // Leadership sits on committees as members; only the rest can be PMs.
    const role = form.elements.chapterRole, stand = form.elements.investorRole;
    const lockStanding = () => { const leader = role.value !== 'member'; if (leader) stand.value = 'member'; stand.disabled = leader; };
    role.addEventListener('change', lockStanding); lockStanding();
    if (isNew) {
      let touched = false;
      form.elements.username.addEventListener('input', () => { touched = true; });
      form.elements.name.addEventListener('input', () => {
        if (touched) return;
        let base = R.proposeUsername(form.elements.name.value), name = base, n = 2;
        while (base && data.users.some(x => String(x.username).toLowerCase() === name)) name = base + n++;
        form.elements.username.value = name;
      });
    }
    const del = form.querySelector('[data-delete]');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('Remove ' + u.name + '? Their account is deleted, and the next publish takes them off the website.')) return;
      try { done(await request('deleteUser', { id: u.id })); d.close(); } catch (error) { message(out, error.message, true); }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      values.investorRole = stand.value;
      const button = form.querySelector('.buttons .btn:last-child');
      button.disabled = true; message(out, 'Saving…');
      let result;
      try { result = await request('saveUser', { ...values, id: isNew ? '' : u.id }); }
      catch (error) { message(out, error.message, true); button.disabled = false; return; }
      done(result);
      if (photo()) {
        const saved = result.users.find(x => String(x.username).toLowerCase() === values.username.trim().toLowerCase());
        try {
          await request('uploadPhoto', { id: saved.id, image: photo() });
          done(await request('adminData'));
        } catch (error) {
          message(out, 'The student was saved, but the photo was not: ' + error.message, true);
          button.disabled = false; return;
        }
      }
      d.close();
    });
  }

  // ------------------------------------------------------------ applications and inquiries
  let sheet = null;
  async function loadSheet(force) {
    if (!sheet || force) sheet = await request('applications');
    return sheet;
  }
  function sheetPage(title, intro, pick) {
    return async function () {
      view('<div class="head"><div><h1>' + title + '</h1><p id="intro">' + esc(intro) + '</p></div><div class="actions"><input type="search" id="find" placeholder="Search"><button class="btn ghost" id="reload">Refresh</button></div></div><div class="wrap" id="list"><p class="note" style="padding:20px">Loading…</p></div>');
      const draw = () => {
        const { headers, rows } = pick(sheet);
        const term = $('find').value.trim().toLowerCase();
        const shown = rows.filter(r => !term || r.join(' ').toLowerCase().includes(term)).slice().reverse();
        $('list').innerHTML = shown.length ? '<table class="table"><thead><tr>' + headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>'
          + shown.map(r => '<tr>' + headers.map((h, i) => '<td>' + esc(r[i]) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
          : '<p class="note" style="padding:20px">Nothing here yet.</p>';
      };
      const load = async force => {
        try { await loadSheet(force); draw(); }
        catch (error) { $('list').innerHTML = '<p class="msg err" style="padding:20px">' + esc(error.message) + '</p>'; }
      };
      $('find').addEventListener('input', () => sheet && draw());
      $('reload').addEventListener('click', () => load(true));
      await load(false);
    };
  }
  RENDER.applications = sheetPage('Applications', 'People who have applied to join. Newest first.', s => {
    if (!s.society && $('intro')) $('intro').textContent = 'Applicants to your chapter. Newest first.';
    return { headers: s.headers, rows: s.rows };
  });
  RENDER.inquiries = sheetPage('Partner Inquiries', 'Firms and individuals who have contacted the Society. Newest first.', s => s.inquiries);

  // ------------------------------------------------------------ first sign-in
  function changePassword() {
    const d = openDialog('<h2>Choose your password</h2><p class="note" style="margin:-8px 0 16px">Your account was set up with a temporary password. Choose your own to continue.</p><form class="form">'
      + '<label class="full">New password<input name="password" type="password" minlength="10" required autocomplete="new-password"></label>'
      + '<label class="full">Confirm<input name="confirm" type="password" minlength="10" required autocomplete="new-password"></label>'
      + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button class="btn">Continue</button></div></form>');
    d.oncancel = e => e.preventDefault();
    const form = d.querySelector('form');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (form.elements.password.value !== form.elements.confirm.value) { message(form.querySelector('.msg'), 'Those two passwords are different.', true); return; }
      try { await request('changePassword', { password: form.elements.password.value }); d.oncancel = null; d.close(); start(); }
      catch (error) { message(form.querySelector('.msg'), error.message, true); }
    });
  }
  function setupProfile() {
    const p = member.profile;
    const d = openDialog('<h2>Welcome to Bastion</h2><p class="note" style="margin:-8px 0 16px">A few details so your chapter and committee can reach you.</p><form class="form">'
      + '<label>Email<input name="email" type="email" required value="' + esc(p.email) + '"></label><label>Phone<input name="phone" type="tel" required value="' + esc(p.phone) + '"></label>'
      + '<label class="full">Industry focus<input name="industry" required maxlength="160"></label>'
      + '<label>Target firm 1<input name="target1" required maxlength="200"></label><label>Target firm 2<input name="target2" required maxlength="200"></label><label>Target firm 3<input name="target3" required maxlength="200"></label>'
      + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button class="btn">Save</button></div></form>');
    d.oncancel = e => e.preventDefault();
    const form = d.querySelector('form');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try { member = await request('setupProfile', Object.fromEntries(new FormData(form))); access = member.access; d.oncancel = null; d.close(); route(); }
      catch (error) { message(form.querySelector('.msg'), error.message, true); }
    });
  }

  // ------------------------------------------------------------ start
  $('signOut').addEventListener('click', async () => { await api.signOutAll(); location.href = '/'; });

  async function start() {
    // The Society administrator signs in through the applications sheet;
    // exchange that for a portal session once, then forget the password.
    const legacy = (() => { try { return JSON.parse(sessionStorage.getItem('bastionAdmin') || 'null'); } catch (e) { return null; } })();
    if (!token && legacy && legacy.pass) {
      try { token = (await api.request('adminLogin', { username: legacy.user, password: legacy.pass })).token; api.setAdminToken(token); } catch (error) { /* falls through to signed out */ }
      sessionStorage.setItem('bastionAdmin', JSON.stringify({ user: legacy.user }));
    }
    if (!token) { view('<div class="head"><div><h1>Signed out</h1><p>Use <a href="/">Client Login</a> on the website to open the portal.</p></div></div>'); $('signOut').textContent = 'Back to website'; return; }
    let result;
    try { [result] = await Promise.all([request('me'), loadSitePhotos()]); }
    catch (error) {
      if (error.message === 'password-change-required') { view(''); changePassword(); return; }
      view('<div class="head"><div><h1>Please sign in again</h1><p>' + esc(error.message) + ' <a href="/">Return to the website</a>.</p></div></div>');
      return;
    }
    access = result.access;
    member = access.kind === 'member' ? result : null;
    $('who').textContent = member ? member.profile.name.toUpperCase()
      : access.kind === 'chapter' ? (R.schoolLabel(result.school) + ' chapter').toUpperCase() : 'SOCIETY ADMINISTRATOR';
    buildNav();
    route();
    if (member && !member.profile.setupDone) setupProfile();
  }
  start();
})();
