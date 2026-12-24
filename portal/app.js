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
  const siteLinks = {};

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
    ['Books', 'Books and primers selected for analysts.']
  ];
  const BANDS = ['#0a205a', '#234da7', '#3d6b8f', '#1f4f4a', '#5a4a7a', '#7a4a3a', '#2f5d8a', '#45556e', '#14365e', '#6b5a2e'];

  // ------------------------------------------------------------ helpers
  const initials = name => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join('') || 'B';
  const PHOTO = /^(data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+|\/api\/portal\?photo=[a-f0-9-]+\.(jpg|png)|https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[\w./%-]+|\/media\/[\w./-]+\.(jpe?g|png|webp)(\?[\w=&.-]*)?)$/i;
  function avatar(name, photo) {
    const src = photo || sitePhotos[R.slugify(name)] || '';
    return PHOTO.test(src) ? '<img src="' + esc(src) + '" alt="">' : esc(initials(name));
  }
  const standing = p => (p.chapterRole && p.chapterRole !== 'member') ? R.chapterRoleLabel(p.chapterRole) : (R.investorRoleLabel(p.investorRole) || 'Analyst');
  const request = (action, payload) => api.request(action, Object.assign({ token }, payload || {}));
  const view = html => { $('view').innerHTML = html; };
  const message = (el, text, error) => { if (!el) return; el.textContent = text || ''; el.classList.toggle('err', !!error); };
  const options = (list, selected) => list.map(o => '<option value="' + esc(o.value) + '"' + (o.value === selected ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('');

  async function loadSitePhotos() {
    try {
      const response = await fetch('/data/people.json', { cache: 'no-cache' });
      if (!response.ok) return;
      for (const p of (await response.json()).people || []) { if (p.slug && p.photo) sitePhotos[p.slug] = p.photo; if (p.slug && p.linkedin) siteLinks[p.slug] = p.linkedin; }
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

  // Lets the person drag and zoom a 3:4 crop, the same frame the website's
  // team cards use, and hands back a 900 x 1200 JPEG. Zooming out past the
  // edges fills the frame with a soft, blurred copy of the photo. Resolves to
  // null if they cancel.
  function cropPhoto(file) {
    return new Promise(resolve => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { alert('Choose a JPEG, PNG or WebP image.'); resolve(null); return; }
      const url = URL.createObjectURL(file), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); alert('That image could not be read.'); resolve(null); };
      img.onload = () => {
        const VW = 300, VH = 400, OW = 900, OH = 1200, base = Math.max(VW / img.width, VH / img.height);
        let zoom = 1, x = 0, y = 0;
        const small = img.width < OW / 1.5 || img.height < OH / 1.5;
        cropDialog.innerHTML = '<h2>Crop photo</h2><p class="note" style="margin:-8px 0 14px">This frame is exactly how the photo appears on the website. Drag to position; zoom in or out.</p>'
          + (small ? '<p class="msg err" style="margin:0 0 12px">This picture is small (' + img.width + ' × ' + img.height + '), so it may look soft. Use a larger original if you have one.</p>' : '')
          + '<div class="crop-wrap" style="display:flex;gap:18px;align-items:flex-end"><div class="crop" style="width:' + VW + 'px;height:' + VH + 'px"><canvas width="' + VW + '" height="' + VH + '" style="width:' + VW + 'px;height:' + VH + 'px;cursor:grab;touch-action:none"></canvas></div>'
          + '<div style="text-align:center"><canvas class="crop-av" width="96" height="96" style="width:96px;height:96px;border-radius:50%;display:block"></canvas><p class="note" style="font-size:12px;margin-top:6px">Portal</p></div></div>'
          + '<label class="crop-zoom">Zoom <input type="range" min="0.5" max="4" step="0.01" value="1"></label>'
          + '<div class="form"><div class="buttons"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="button" class="btn" data-use>Use photo</button></div></div>';
        const canvas = cropDialog.querySelector('canvas'), ctx = canvas.getContext('2d'), av = cropDialog.querySelector('.crop-av');
        const size = () => [img.width * base * zoom, img.height * base * zoom];
        const clamp = () => {
          const [w, h] = size();
          const mx = Math.abs(w - VW) / 2, my = Math.abs(h - VH) / 2;
          x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
          // Zoomed out past the frame: keep the photo on the bottom edge so
          // shoulders never float above the card.
          if (h < VH) y = my;
        };
        const draw = (context, pw, ph) => {
          const [w, h] = size(), k = pw / VW;
          // Background: the photo scaled to cover the frame and blurred, so a
          // zoomed-out crop never shows empty edges.
          const cover = Math.max(pw / img.width, ph / img.height);
          context.save(); context.filter = 'blur(' + Math.round(24 * k) + 'px)';
          context.drawImage(img, (pw - img.width * cover) / 2 - 20 * k, (ph - img.height * cover) / 2 - 20 * k, img.width * cover + 40 * k, img.height * cover + 40 * k);
          context.restore();
          context.drawImage(img, (VW / 2 + x - w / 2) * k, (VH / 2 + y - h / 2) * k, w * k, h * k);
        };
        const redraw = () => {
          clamp(); draw(ctx, VW, VH);
          const a = av.getContext('2d'); a.clearRect(0, 0, 96, 96); a.drawImage(canvas, 0, (VH - VW) / 2, VW, VW, 0, 0, 96, 96);
        };
        redraw();
        let drag = null;
        canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
        canvas.addEventListener('pointermove', e => { if (!drag) return; x -= drag[0] - e.clientX; y -= drag[1] - e.clientY; drag = [e.clientX, e.clientY]; redraw(); });
        canvas.addEventListener('pointerup', () => { drag = null; canvas.style.cursor = 'grab'; });
        cropDialog.querySelector('input').addEventListener('input', e => { zoom = Number(e.target.value); redraw(); });
        const finish = value => { cropDialog.close(); URL.revokeObjectURL(url); resolve(value); };
        cropDialog.querySelector('[data-cancel]').addEventListener('click', () => finish(null));
        cropDialog.querySelector('[data-use]').addEventListener('click', () => {
          const out = document.createElement('canvas'); out.width = OW; out.height = OH;
          const c = out.getContext('2d'); c.imageSmoothingQuality = 'high';
          draw(c, OW, OH);
          let q = 0.9, data = out.toDataURL('image/jpeg', q);
          // The service takes up to 1.5 MB; step quality down if a busy photo runs over.
          while (data.length * 0.75 > 1400000 && q > 0.5) { q -= 0.1; data = out.toDataURL('image/jpeg', q); }
          finish(data);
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
      + '<input type="file" accept="image/jpeg,image/png,image/webp" hidden><p class="note" style="font-size:12px;margin-top:6px">Use a high-quality original. You can crop it next.</p></div>';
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
    const main = [];
    if (access.kind === 'member') main.push(['home', 'Home']);
    main.push(['goals', 'Goals & Responsibilities'], ['courses', 'Courses']);
    const admin = [];
    if (access.students) admin.push(['students', 'Students']);
    if (access.applications) admin.push(['applications', 'Applications']);
    // The master page leads with the administration it exists for.
    return access.kind === 'master' || access.kind === 'chapter' ? { main: admin, admin: [], extra: main } : { main, admin, extra: [] };
  }
  function buildNav() {
    const { main, admin, extra } = pages();
    const link = ([id, label]) => '<a href="#' + id + '" data-page="' + id + '">' + esc(label) + '</a>';
    $('nav').innerHTML = main.map(link).join('')
      + (admin.length ? '<div class="group">ADMINISTRATION</div>' + admin.map(link).join('') : '')
      + (extra.length ? '<div class="group">PORTAL</div>' + extra.map(link).join('') : '');
  }
  const RENDER = {};
  function route() {
    const { main, admin, extra } = pages();
    const all = [...main, ...admin, ...extra];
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

  // ------------------------------------------------------------ home
  const GOALS = [
    ['Internal goal', 'Recruit and train analysts each spring, research ideas in teams, and publish one strong annual report. Ideas chosen from it go into Locust Partners, our $115K long-only fund.'],
    ['External goal', 'Build lasting partnerships with firms: research for partners, mentorship calls with professionals, and treks to see the work up close.'],
    ['Community goal', 'Bring every chapter together: a celebration when Outlook 2028 is published, and help with each other’s recruiting.']
  ];
  const PLAN = [
    ['Jan – Feb', 'Recruiting and the internal curriculum'],
    ['March', 'Team research on one or two ideas per analyst'],
    ['Early April', 'Quarter close: review and edit the report'],
    ['Mid-April', 'Outlook 2028 published'],
    ['May', 'Chosen ideas go into Locust Partners']
  ];
  const contact = t => (t.email ? '<a href="mailto:' + esc(t.email) + '">' + esc(t.email) + '</a>' : '') + (t.phone ? '<br>' + esc(t.phone) : '');
  const personRow = (t, sub) => '<div class="person"><div class="av">' + avatar(t.name, t.photo) + '</div><div><h3>' + esc(t.name) + '</h3><p>' + esc(sub) + '</p></div><div class="note" style="font-size:12px;text-align:right">' + contact(t) + '</div></div>';
  RENDER.home = function () {
    const p = member.profile;
    const sub = [R.schoolLabel(p.school), p.classYear ? 'Class of ' + p.classYear : '', standing(p)].filter(Boolean).join(' · ');
    const team = member.team.filter(t => t.name !== p.name);
    const leaders = (member.leaders || []).filter(t => t.name !== p.name);
    view('<div class="profile-top"><div class="av big">' + avatar(p.name, p.photo) + '</div><div><h1>' + esc(p.name) + '</h1><p>' + esc(sub) + '</p></div>'
      + '<div class="actions"><button class="btn ghost" id="changePassword">Change password</button><button class="btn ghost" id="editProfile">Edit profile</button></div></div>'
      + '<section class="card"><h2>Our goals and plan</h2><div class="goals">' + GOALS.map(([t, d]) => '<div><h3>' + esc(t) + '</h3><p>' + esc(d) + '</p></div>').join('') + '</div>'
      + '<div class="plan">' + PLAN.map(([w, d]) => '<div><b>' + esc(w) + '</b><span>' + esc(d) + '</span></div>').join('') + '</div>'
      + '<p class="note" style="margin-top:16px;font-size:13px"><a href="#goals">Read the full goals and every role’s responsibilities</a>. Day-to-day work runs in Slack; the link will be posted here.</p></section>'
      + '<div class="grid2"><section class="card"><h2>Your details</h2><dl>'
      + '<dt>Email</dt><dd>' + esc(p.email || '—') + '</dd><dt>Phone</dt><dd>' + esc(p.phone || '—') + '</dd>'
      + '<dt>Committee</dt><dd>' + esc(R.committeeLabel(p.committee) || 'To be assigned') + '</dd><dt>Standing</dt><dd>' + esc(R.investorRoleLabel(p.investorRole) || '—') + '</dd></dl></section>'
      + '<section class="card"><h2>Professional profile</h2><dl><dt>Industry focus</dt><dd>' + esc(p.industry || '—') + '</dd>'
      + '<dt>Target firms</dt><dd>' + ([p.target1, p.target2, p.target3].filter(Boolean).map(esc).join('<br>') || '—') + '</dd></dl></section></div>'
      + '<section class="card"><h2>Your chapter contacts</h2>' + (leaders.length ? leaders.map(t => personRow(t, R.chapterRoleLabel(t.chapterRole))).join('') : '<p class="note">Your chapter’s officers will appear here.</p>') + '</section>'
      + '<section class="card"><h2>Your committee</h2><p class="note" style="margin:-8px 0 8px">' + esc(R.committeeLabel(p.committee) || 'Not assigned yet') + '</p>'
      + (team.length ? team.map(t => personRow(t, standing(t))).join('') : '<p class="note">Your committee will appear here once you are assigned.</p>') + '</section>');
    $('editProfile').addEventListener('click', editProfile);
    $('changePassword').addEventListener('click', () => changePassword(false));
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
  // The same three goals as the Our Goals page on the website, in full.
  const GOAL_DETAIL = [
    ['Internal goal', 'Train strong analysts and publish one excellent report each quarter.', [
      ['Recruiting & Education', 'January – February', 'Each chapter recruits new analysts at its school through applications and interviews. New analysts then complete the internal curriculum, with sessions led by senior analysts.'],
      ['Team Research', 'March', 'Every analyst joins a research team and does deep research on one or two ideas within its coverage, using alternative data from our partnership with ARGOS ATLAS.'],
      ['Quarter Close & Review', 'Early April', 'After the quarter closes, the teams come together to review and edit one strong report. We aim for it to stand on par with Wharton Magazine, Harvard Business Review, Barron’s and J.P. Morgan’s Outlook, so every analyst’s name and best thinking reaches readers.'],
      ['Outlook 2028 Published', 'Mid-April', 'Bastion publishes Outlook 2028: Bird’s-Eye View internally, and may also publish it externally.'],
      ['Investment', 'May', 'If an analyst’s idea is chosen, it goes into Locust Partners, our $115K long-only equity fund, sized for a holding period of up to 12 months.']]],
    ['External goal', 'Build lasting partnerships so analysts learn directly from professionals.', [
      ['Partnerships', '', 'Long-lasting partnerships with outside firms and conferences. Through formal partnerships, our analysts take on deep research into investment ideas for partner firms.'],
      ['Mentorship Calls', '', 'People at other firms who want to give back hold online mentorship calls with analysts working on research, valuation and careers.'],
      ['Treks', '', 'Analysts visit partner firms in person to see the day-to-day work of investment professionals up close.']]],
    ['Community goal', 'One society across every chapter.', [
      ['Q1 Celebration', 'Mid-April', 'When Outlook 2028 is published, every chapter and every research team gets together for one celebration.'],
      ['Recruiting', '', 'Analysts help each other through recruiting by sharing advice, practicing interviews and making introductions.']]]
  ];
  RENDER.goals = function () {
    const mine = member && member.profile;
    const card = (title, duties, isMine) => '<section class="card' + (isMine ? ' mine' : '') + '"><h2>' + esc(title) + (isMine ? ' <span class="pill">You</span>' : '') + '</h2>'
      + '<ul class="plain">' + duties.map(d => '<li>' + esc(d) + '</li>').join('') + '</ul></section>';
    let html = '<div class="head"><div><h1>Goals & Responsibilities</h1><p>What Bastion is doing, when, and what each role asks. Bastion officially launches in spring 2027.</p></div></div>'
      + '<h2 class="sub">Our goals</h2>';
    for (const [title, lead, steps] of GOAL_DETAIL) {
      html += '<section class="card"><h2>' + esc(title) + '</h2><p class="note" style="margin:-8px 0 6px">' + esc(lead) + '</p>'
        + steps.map(([name, when, text]) => '<div class="step"><div><h3>' + esc(name) + '</h3>' + (when ? '<span>' + esc(when) + '</span>' : '') + '</div><p>' + esc(text) + '</p></div>').join('') + '</section>';
    }
    html += '<h2 class="sub">Chapter roles</h2>';
    for (const role of R.CHAPTER_ROLES) html += card(role.label, R.RESPONSIBILITIES[role.value] || [], mine && mine.chapterRole === role.value);
    html += '<h2 class="sub">Committee roles</h2>';
    for (const role of R.INVESTOR_ROLES.filter(r => (R.INVESTOR_RESPONSIBILITIES[r.value] || []).length)) html += card(role.label, R.INVESTOR_RESPONSIBILITIES[role.value], mine && mine.investorRole === role.value);
    view(html);
  };

  // ------------------------------------------------------------ students
  let schoolTab = 'all';
  RENDER.students = async function () {
    let data = await request('adminData');
    const seen = data.scope.view || data.scope.schools;
    const many = data.scope.society || seen.length > 1;
    const own = s => data.scope.society || data.scope.schools.includes(s);
    const tabs = many ? '<div class="tabs" id="tabs">' + [{ value: 'all', label: 'All' }, ...R.SCHOOLS.filter(x => seen.includes(x.value))]
      .map(t => '<button type="button" data-school="' + esc(t.value) + '">' + esc(t.value === 'all' ? 'All' : t.label.replace(/^University of /, '').replace(/ (University|College)$/, '')) + '</button>').join('') + '</div>' : '';
    view('<div class="head"><div><h1>Students</h1><p>' + esc(data.scope.society ? 'Every chapter.' : many ? 'Every chapter. You can add and edit ' + R.schoolLabel(data.scope.schools[0]) + ' students.' : R.schoolLabel(data.scope.schools[0]) + ' chapter.') + '</p></div>'
      + '<div class="actions"><input type="search" id="find" placeholder="Search"><button class="btn ghost" id="publish">Publish to website</button><button class="btn" id="addStudent">Add student</button></div></div>'
      + (data.scope.society ? '<h2 style="margin:8px 0 10px;font-size:20px">Chapter logins</h2><div class="wrap" id="logins" style="margin-bottom:28px"></div><h2 style="margin:0 0 10px;font-size:20px">People</h2>' : '')
      + tabs + '<p class="msg" id="pubMsg" style="margin:0 0 12px"></p><div class="wrap" id="list"></div>');
    // The eight shared chapter logins, with their passwords, for the Society
    // administrator only. They are the only accounts that can sign in.
    const drawLogins = () => {
      if (!data.scope.society) return;
      const logins = data.users.filter(u => u.serviceAccount).sort((a, b) => R.schoolLabel(a.school).localeCompare(R.schoolLabel(b.school)));
      $('logins').innerHTML = logins.length ? '<table class="table"><thead><tr><th>Chapter</th><th>Username</th><th>Password</th><th></th></tr></thead><tbody>'
        + logins.map(u => '<tr><td><b>' + esc(R.schoolLabel(u.school)) + '</b></td><td><code>' + esc(u.username) + '</code></td><td>'
          + (u.visiblePassword ? '<code>' + esc(u.visiblePassword) + '</code>' : '<span class="note" style="font-size:12px">Not on file: set one to see it here</span>')
          + '</td><td class="nowrap"><button class="link" data-login="' + esc(u.id) + '">Set password</button></td></tr>').join('') + '</tbody></table>'
        : '<p class="note" style="padding:20px">No chapter logins yet.</p>';
    };
    if (data.scope.society) $('logins').addEventListener('click', e => {
      const b = e.target.closest('[data-login]'); if (!b) return;
      const u = data.users.find(x => x.id === b.dataset.login);
      const d = openDialog('<h2>' + esc(R.schoolLabel(u.school)) + ' chapter login</h2><form class="form" autocomplete="off">'
        + '<label class="full">Username<input value="' + esc(u.username) + '" disabled></label>'
        + '<label class="full">New password<input name="password" type="text" autocomplete="off" spellcheck="false" maxlength="200" placeholder="' + (u.visiblePassword ? 'Current: ' + esc(u.visiblePassword) : 'Type a new password') + '"><small>At least 8 characters. Everyone signed in with this login is signed out.</small></label>'
        + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>');
      d.querySelector('form').addEventListener('submit', async e => {
        e.preventDefault();
        const password = e.target.password.value.trim();
        if (password.length < 8) { message(d.querySelector('.msg'), 'Use at least 8 characters.', true); return; }
        try {
          data = await request('saveUser', { id: u.id, username: u.username, name: u.name, school: u.school, serviceAccount: true, password });
          d.close(); drawLogins(); draw();
          const row = document.querySelector('[data-login="' + u.id + '"]');
          if (row) { row.textContent = 'Saved ✓'; setTimeout(() => { row.textContent = 'Set password'; }, 2500); }
        } catch (error) { message(d.querySelector('.msg'), error.message, true); }
      });
    });
    const draw = () => {
      const term = $('find').value.trim().toLowerCase();
      document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.school === schoolTab));
      const rows = data.users.filter(u => !u.serviceAccount)
        .filter(u => !many || schoolTab === 'all' || u.school === schoolTab)
        .filter(u => !term || [u.name, u.phone, R.committeeLabel(u.committee), R.schoolLabel(u.school)].join(' ').toLowerCase().includes(term))
        .sort((a, b) => a.name.localeCompare(b.name));
      $('list').innerHTML = rows.length ? '<table class="table"><thead><tr><th></th><th>Name</th><th>Phone</th>' + (many ? '<th>School</th>' : '') + '<th>Role</th><th>Committee</th><th></th></tr></thead><tbody>'
        + rows.map(u => '<tr><td style="width:56px"><div class="av">' + avatar(u.name, u.photo) + '</div></td><td><b>' + esc(u.name) + '</b><div class="note" style="font-size:12px">' + esc(u.email || '') + '</div></td>'
          + '<td class="nowrap">' + (u.phone ? '<a href="tel:' + esc(String(u.phone).replace(/[^+0-9]/g, '')) + '">' + esc(u.phone) + '</a>' : '<span class="note">—</span>') + '</td>'
          + (many ? '<td>' + esc(R.schoolLabel(u.school)) + '</td>' : '') + '<td>' + esc(standing(u)) + '</td><td>' + esc(R.committeeLabel(u.committee)) + '</td>'
          + '<td class="nowrap">' + (own(u.school) && !u.readOnly ? '<button class="link" data-edit="' + esc(u.id) + '">Edit</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
          + '<p class="note" style="padding:12px 16px;font-size:12px">' + rows.length + (rows.length === 1 ? ' student' : ' students') + '</p>'
        : '<p class="note" style="padding:20px">No students here yet.</p>';
    };
    draw(); drawLogins();
    if (many) $('tabs').addEventListener('click', e => { const b = e.target.closest('[data-school]'); if (b) { schoolTab = b.dataset.school; draw(); } });
    $('find').addEventListener('input', draw);
    $('list').addEventListener('click', e => { const b = e.target.closest('[data-edit]'); if (b) studentDialog(data, data.users.find(u => u.id === b.dataset.edit), result => { data = result; draw(); }); });
    $('addStudent').addEventListener('click', () => studentDialog(data, null, result => { data = result; draw(); }));
    // Publishing shows exactly what would change on the website first, and
    // only commits once that has been confirmed.
    $('publish').addEventListener('click', async () => {
      const b = $('publish'); b.disabled = true; message($('pubMsg'), 'Checking what would change…');
      try {
        const plan = await request('publish', { preview: true });
        message($('pubMsg'), '');
        if (plan.preview === undefined) { message($('pubMsg'), plan.message); b.disabled = false; return; }
        const total = plan.added.length + plan.updated.length + plan.removed.length;
        if (!total) { message($('pubMsg'), 'The website already matches the portal.'); b.disabled = false; return; }
        const list = (title, names, warn) => names.length ? '<h3 style="margin-top:14px' + (warn ? ';color:#b3261e' : '') + '">' + esc(title) + ' (' + names.length + ')</h3><p class="note" style="font-size:13px">' + names.map(esc).join(', ') + '</p>' : '';
        const d = openDialog('<h2>Publish to website</h2><p class="note">These changes will go live on the team pages.</p>'
          + list('Added', plan.added) + list('Updated', plan.updated) + list('Removed from the website', plan.removed, true)
          + '<div class="form"><p class="msg" style="grid-column:1/-1"></p><div class="buttons"><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-go>Publish</button></div></div>');
        d.querySelector('[data-go]').addEventListener('click', async e => {
          e.target.disabled = true; message(d.querySelector('.msg'), 'Publishing…');
          try { const done = await request('publish'); d.close(); message($('pubMsg'), done.message); }
          catch (error) { message(d.querySelector('.msg'), error.message, true); e.target.disabled = false; }
        });
      } catch (error) { message($('pubMsg'), error.message, true); }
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
      + (schools.length > 1 ? '<label>School<select name="school">' + options(schools, u.school) + '</select></label>' : '<input type="hidden" name="school" value="' + esc(schools[0].value) + '">')
      + input('classYear', 'Class year', u.classYear, { attrs: ' maxlength="30" placeholder="2028"' })
      + input('email', 'Email', u.email, { attrs: ' type="email" maxlength="200"' })
      + input('phone', 'Phone', u.phone, { attrs: ' type="tel" maxlength="60"' })
      + input('linkedin', 'LinkedIn profile', u.linkedin || siteLinks[R.slugify(u.name || '')] || '', { full: true, attrs: ' type="url" maxlength="200" placeholder="https://www.linkedin.com/in/name/"' })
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
        // The server names new logins, so find the student by id (edits) or
        // as the one account that was not there before (new).
        const before = new Set(data.users.map(x => x.id));
        const saved = isNew ? result.users.find(x => !before.has(x.id)) : result.users.find(x => x.id === u.id);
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

  // ------------------------------------------------------------ first sign-in
  // Shown whenever a member chooses a password: administrators can read it.
  const PASSWORD_NOTICE = '<p class="notice">Heads up: your chapter’s officers and the Society administrator can see your portal password at any time. Don’t reuse a password from another account.</p>';
  function changePassword(forced) {
    const d = openDialog('<h2>' + (forced ? 'Choose your password' : 'Change password') + '</h2>'
      + (forced ? '<p class="note" style="margin:-8px 0 16px">Your account was set up with a password an administrator chose. Pick your own to continue.</p>' : '')
      + '<form class="form">' + PASSWORD_NOTICE
      + '<label class="full">New password<input name="password" type="text" required autocomplete="off" spellcheck="false"></label>'
      + '<p class="msg" style="grid-column:1/-1"></p><div class="buttons">' + (forced ? '' : '<button type="button" class="btn ghost" data-close>Cancel</button>') + '<button class="btn">Save password</button></div></form>');
    d.oncancel = forced ? e => e.preventDefault() : null;
    const form = d.querySelector('form');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await request('changePassword', { password: form.elements.password.value });
        d.oncancel = null; d.close();
        if (forced) start(); else { await refreshMember(); route(); }
      } catch (error) { message(form.querySelector('.msg'), error.message, true); }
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
    if (!token) { view('<div class="head"><div><h1>Signed out</h1><p>Use <a href="/">Client Login</a> on the website to open the portal.</p></div></div>'); $('signOut').textContent = 'Back to website'; return; }
    let result;
    try { [result] = await Promise.all([request('me'), loadSitePhotos()]); }
    catch (error) {
      if (error.message === 'password-change-required') { view(''); changePassword(true); return; }
      view('<div class="head"><div><h1>Please sign in again</h1><p>' + esc(error.message) + ' <a href="/">Return to the website</a>.</p></div></div>');
      return;
    }
    access = result.access;
    member = access.kind === 'member' ? result : null;
    $('who').textContent = member ? member.profile.name.toUpperCase()
      : access.kind === 'chapter' ? (R.schoolLabel(result.school) + ' chapter').toUpperCase() : 'MASTER ADMINISTRATION';
    buildNav();
    route();
    if (member && !member.profile.setupDone) setupProfile();
  }
  start();
})();
