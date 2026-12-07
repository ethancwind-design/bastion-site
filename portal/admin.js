(function () {
  const api = window.portalApi;
  const R = window.BASTION_ROLES;
  const $ = id => document.getElementById(id);
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let token = '', data = { users: [], deliverables: [], scope: null };

  // Scope is decided by the server; this only mirrors it so the form does not
  // offer a school the signed-in officer would be refused for.
  const inScope = school => !data.scope || data.scope.schools.includes(school);
  const scopedSchools = () => R.SCHOOLS.filter(s => inScope(s.value));

  function options(select, list, selected) {
    select.innerHTML = list.map(item =>
      '<option value="' + escape(item.value) + '"' + (item.value === selected ? ' selected' : '') + '>' + escape(item.label) + '</option>'
    ).join('');
  }
  const SECTIONS = ['accounts', 'assignments', 'applications', 'inquiries'];
  function showSection(section) {
    SECTIONS.forEach(name => { const el = $(name + 'Section'); if (el) el.hidden = name !== section; });
    document.querySelectorAll('[data-section]').forEach(button => button.classList.toggle('active', button.dataset.section === section));
    // The applications sheet is only fetched once somebody opens one of the
    // two sections that need it.
    if ((section === 'applications' || section === 'inquiries') && !sheet && !sheetPending) loadSheet();
  }
  document.querySelectorAll('[data-section]').forEach(button => button.addEventListener('click', () => showSection(button.dataset.section)));

  // ---- applications and partner inquiries -------------------------------
  // Both come from the applications sheet by way of the portal service, which
  // holds the sheet's credentials: a chapter officer does not have them. The
  // service cuts applications down to the officer's own chapter and leaves
  // partner inquiries whole.
  let sheet = null, sheetPending = false;

  function table(id, headers, rows, term, empty, decorate) {
    const element = $(id);
    const shown = rows.filter(row => !term || row.join(' ').toLowerCase().includes(term));
    element.tHead.innerHTML = '<tr>' + headers.map(header => '<th>' + escape(header) + '</th>').join('') + '</tr>';
    element.tBodies[0].innerHTML = shown.length
      ? shown.map(row => (decorate ? decorate(row) : '<tr>') + row.map((cell, index) =>
          '<td data-label="' + escape(headers[index] || '') + '">' + escape(cell) + '</td>').join('') + '</tr>').join('')
      : '<tr><td colspan="' + Math.max(headers.length, 1) + '">' + escape(empty) + '</td></tr>';
    return shown.length;
  }

  function renderSheet() {
    if (!sheet) return;
    const appTerm = $('applicationsSearch').value.trim().toLowerCase();
    const shown = table('applicationsTable', sheet.headers, sheet.rows, appTerm, 'No applications yet.',
      row => '<tr' + (row[4] === 'Existing member' ? '' : ' class="new"') + '>');
    $('applicationsCount').textContent = sheet.rows.length + (sheet.rows.length === 1 ? ' application' : ' applications')
      + (appTerm ? ' · ' + shown + ' shown' : '');
    $('applicationsScope').textContent = sheet.society
      ? 'People who have applied to join, across every chapter.'
      : 'People who have applied to join your chapter.';
    $('applicationsMessage').textContent = sheet.hidden
      ? sheet.hidden + ' application' + (sheet.hidden === 1 ? '' : 's') + ' from other chapters are not shown here.'
      : '';

    const inqTerm = $('inquiriesSearch').value.trim().toLowerCase();
    const inq = sheet.inquiries || { headers: [], rows: [] };
    const inqShown = table('inquiriesTable', inq.headers, inq.rows, inqTerm, 'No inquiries yet.');
    $('inquiriesCount').textContent = inq.rows.length + (inq.rows.length === 1 ? ' inquiry' : ' inquiries')
      + (inqTerm ? ' · ' + inqShown + ' shown' : '');
  }

  async function loadSheet() {
    sheetPending = true;
    $('applicationsMessage').textContent = 'Loading…';
    $('inquiriesMessage').textContent = 'Loading…';
    try {
      sheet = await api.request('applications', { token: token });
      $('inquiriesMessage').textContent = '';
      renderSheet();
    } catch (error) {
      $('applicationsMessage').textContent = error.message;
      $('inquiriesMessage').textContent = error.message;
    }
    sheetPending = false;
  }

  ['applicationsSearch', 'inquiriesSearch'].forEach(id => $(id).addEventListener('input', renderSheet));
  ['applicationsRefresh', 'inquiriesRefresh'].forEach(id => $(id).addEventListener('click', () => { sheet = null; loadSheet(); }));
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
  function studentName(id) { const user = data.users.find(item => item.id === id); return user ? user.name : 'Unknown student'; }
  function assignedTo(task) { return task.assignee ? studentName(task.assignee) : task.committee; }
  function render(result) {
    data = result;
    // Creating accounts across every chapter is the Society's job, not a
    // chapter officer's, and the server refuses it from anyone else anyway.
    $('seedRoster').hidden = !(data.scope && data.scope.society);
    $('committees').innerHTML = R.COMMITTEES.map(c => '<option value="' + escape(c.value) + '">' + escape(c.label) + '</option>').join('');
    $('studentCount').textContent = data.users.length + (data.users.length === 1 ? ' student' : ' students');
    const standing = user => {
      const chapter = R.chapterRoleLabel(user.chapterRole);
      const investor = R.investorRoleLabel(user.investorRole);
      return chapter && chapter !== 'Member' ? chapter : investor || chapter;
    };
    $('studentList').innerHTML = data.users.length ? data.users.map(user => '<tr><td>' + escape(user.name) + '</td><td>' + escape(user.username) + '</td><td>' + escape(R.schoolLabel(user.school)) + ' · ' + escape(user.classYear) + '</td><td>' + escape(standing(user)) + '</td><td>' + escape(R.committeeLabel(user.committee)) + '</td><td>' + escape(user.active ? (user.isAdmin ? 'Portal admin' : user.serviceAccount ? 'Chapter login' : 'Active') : 'Inactive') + '</td><td><div class="table-actions"><button type="button" data-edit-user="' + escape(user.id) + '">Edit</button>' + (user.setupDone ? '<button type="button" data-reset-user="' + escape(user.id) + '">Reset setup</button>' : '') + '</div></td></tr>').join('') : '<tr><td colspan="7">No students yet.</td></tr>';
    const reviews = data.deliverables.filter(task => task.status === 'Submitted');
    $('reviewCount').textContent = reviews.length + ' awaiting review';
    $('reviewList').innerHTML = reviews.length ? reviews.map(task => '<div class="review-item"><div><h3>' + escape(task.title) + '</h3><p>' + escape(studentName(task.completedBy)) + ' · ' + escape(assignedTo(task)) + ' · submitted ' + escape(task.completedAt ? new Date(task.completedAt).toLocaleDateString() : '') + '</p></div><div class="review-actions"><button type="button" data-review="' + escape(task.id) + '" data-status="Approved">Approve</button><button type="button" data-review="' + escape(task.id) + '" data-status="Open">Return to student</button></div></div>').join('') : '<p class="empty">No deliverables are waiting for review.</p>';
    $('taskCount').textContent = data.deliverables.length + ' total';
    $('taskList').innerHTML = data.deliverables.length ? data.deliverables.map(task => '<tr><td>' + escape(task.title) + '</td><td>' + escape(assignedTo(task)) + '</td><td>' + escape(task.deadline) + '</td><td>' + escape(task.status === 'Submitted' ? 'In review' : task.status) + '</td><td><div class="table-actions"><button type="button" data-edit-task="' + escape(task.id) + '">Edit</button></div></td></tr>').join('') : '<tr><td colspan="5">No deliverables yet.</td></tr>';
    $('taskForm').elements.assignee.innerHTML = '<option value="">Select a student</option>' + data.users.filter(user => user.active).map(user => '<option value="' + escape(user.id) + '">' + escape(user.name + ' · ' + R.committeeLabel(user.committee)) + '</option>').join('');
    renderPublishes();
  }
  // The login is proposed from the full name and only kept in step while the
  // administrator has not typed one of their own, so an edit never silently
  // renames an account somebody already signs in with.
  let usernameTouched = false, passwordTouched = false;

  function usernameTaken(candidate, selfId) {
    return data.users.some(u => u.id !== selfId && u.username.toLowerCase() === candidate.toLowerCase());
  }
  function freeUsername(fullName, selfId) {
    const base = R.proposeUsername(fullName);
    if (!base) return '';
    if (!usernameTaken(base, selfId)) return base;
    for (let n = 2; n < 50; n++) if (!usernameTaken(base + n, selfId)) return base + n;
    return base;
  }
  function refreshUsernameHelp() {
    const form = $('studentForm'), value = form.elements.username.value.trim();
    const help = $('usernameHelp');
    if (!value) { help.textContent = ''; help.className = 'field-help'; return; }
    const clash = usernameTaken(value, form.elements.id.value);
    help.textContent = clash ? 'Already used by ' + (data.users.find(u => u.username.toLowerCase() === value.toLowerCase()) || {}).name : 'Available.';
    help.className = 'field-help' + (clash ? ' field-error' : '');
  }
  function refreshResponsibilities() {
    const form = $('studentForm');
    const list = R.responsibilitiesFor(form.elements.chapterRole.value, form.elements.investorRole.value);
    $('respPreview').innerHTML = list.map(item => '<li>' + escape(item) + '</li>').join('');
  }

  function studentForm(user) {
    const form = $('studentForm'); form.reset(); form.querySelector('.form-message').textContent = '';
    $('studentTitle').textContent = user ? 'Edit student' : 'Add student';
    $('passwordHelp').textContent = user ? 'Leave blank to keep the current password.' : 'At least 10 characters.';
    form.elements.password.required = !user;
    usernameTouched = !!user; passwordTouched = !!user;

    options(form.elements.school, scopedSchools(), user ? user.school : (data.scope ? data.scope.schools[0] : ''));
    options(form.elements.chapterRole, R.CHAPTER_ROLES, user ? user.chapterRole : 'member');
    options(form.elements.committee, R.COMMITTEES, user ? user.committee : '');
    options(form.elements.investorRole, R.INVESTOR_ROLES, user ? user.investorRole : 'member');

    form.elements.id.value = user ? user.id : '';
    ['username', 'name', 'classYear', 'email', 'phone'].forEach(key => form.elements[key].value = (user && user[key]) || '');
    // A new account starts on its school as the handed-out password. The
    // school is already chosen when the form opens, so fill it in now rather
    // than waiting for the select to change.
    if (!user) form.elements.password.value = R.schoolLabel(form.elements.school.value);
    form.elements.active.checked = user ? user.active : true;
    form.elements.isAdmin.checked = user ? user.isAdmin : false;
    // Both exemptions are the Society's to grant, so a chapter officer never
    // sees the control. The server refuses either way.
    form.elements.serviceAccount.checked = user ? user.serviceAccount === true : false;
    $('serviceRow').hidden = !(data.scope && data.scope.society);

    refreshUsernameHelp(); refreshResponsibilities();
    $('studentDialog').showModal();
  }

  // Typing a name fills in the login and, for a new account, the starting
  // password. Either can be overwritten and then stops following along.
  $('studentForm').elements.name.addEventListener('input', event => {
    const form = $('studentForm');
    if (!usernameTouched) { form.elements.username.value = freeUsername(event.target.value, form.elements.id.value); refreshUsernameHelp(); }
  });
  $('studentForm').elements.username.addEventListener('input', () => { usernameTouched = true; refreshUsernameHelp(); });
  $('studentForm').elements.password.addEventListener('input', () => { passwordTouched = true; });
  $('studentForm').elements.school.addEventListener('change', event => {
    const form = $('studentForm');
    if (!passwordTouched && !form.elements.id.value) form.elements.password.value = R.schoolLabel(event.target.value);
  });
  $('studentForm').elements.chapterRole.addEventListener('change', refreshResponsibilities);
  $('studentForm').elements.investorRole.addEventListener('change', refreshResponsibilities);
  $('addStudent').addEventListener('click', () => studentForm(null));
  $('studentList').addEventListener('click', async event => {
    const edit = event.target.closest('[data-edit-user]');
    if (edit) { studentForm(data.users.find(user => user.id === edit.dataset.editUser)); return; }
    const reset = event.target.closest('[data-reset-user]');
    if (reset && confirm('Allow this student to set their industry and target firms again?')) {
      reset.disabled = true;
      try { render(await api.request('resetProfile', { token: token, id: reset.dataset.resetUser })); }
      catch (error) { alert(error.message); reset.disabled = false; }
    }
  });
  $('studentForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button[type=submit]'), message = form.querySelector('.form-message');
    const payload = Object.fromEntries(new FormData(form)); payload.active = form.elements.active.checked; payload.isAdmin = form.elements.isAdmin.checked; payload.serviceAccount = form.elements.serviceAccount.checked; payload.token = token;
    button.disabled = true; message.textContent = '';
    try { const result = await api.request('saveUser', payload); $('studentDialog').close(); render(result); }
    catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });
  function assignmentFields() {
    const form = $('taskForm'), student = form.elements.assignmentType.value === 'student';
    $('committeeField').hidden = student; $('assigneeField').hidden = !student;
    form.elements.committee.required = !student; form.elements.assignee.required = student;
  }
  $('taskForm').elements.assignmentType.addEventListener('change', assignmentFields);
  function taskForm(task) {
    const form = $('taskForm'); form.reset(); form.querySelector('.form-message').textContent = '';
    $('taskTitle').textContent = task ? 'Edit deliverable' : 'Add deliverable';
    if (task) {
      form.elements.id.value = task.id; form.elements.title.value = task.title; form.elements.deadline.value = task.deadline;
      form.elements.assignmentType.value = task.assignee ? 'student' : 'committee';
      form.elements.assignee.value = task.assignee || ''; form.elements.committee.value = task.committee || '';
    }
    assignmentFields(); $('taskDialog').showModal();
  }
  $('addTask').addEventListener('click', () => taskForm(null));
  $('taskList').addEventListener('click', event => { const edit = event.target.closest('[data-edit-task]'); if (edit) taskForm(data.deliverables.find(task => task.id === edit.dataset.editTask)); });
  $('taskForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button[type=submit]'), message = form.querySelector('.form-message');
    const payload = Object.fromEntries(new FormData(form)); payload.token = token;
    if (payload.assignmentType === 'committee') payload.assignee = ''; else payload.committee = '';
    button.disabled = true; message.textContent = '';
    try { const result = await api.request('saveDeliverable', payload); $('taskDialog').close(); render(result); }
    catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });
  $('reviewList').addEventListener('click', async event => {
    const button = event.target.closest('[data-review]'); if (!button) return;
    button.disabled = true;
    try { render(await api.request('reviewDeliverable', { token: token, id: button.dataset.review, status: button.dataset.status })); }
    catch (error) { alert(error.message); button.disabled = false; }
  });
  // Publishing commits data/people.json on the website. A workflow there
  // regenerates the pages that follow from it, so nothing here has to know
  // anything about the site's markup.
  function renderPublishes() {
    const log = data.publishes || [];
    $('publishCount').textContent = log.length ? 'last ' + log.length : 'none yet';
    $('publishList').innerHTML = log.length ? log.map(entry => {
      const when = new Date(entry.at);
      const counts = [entry.added ? entry.added + ' added' : '', entry.updated ? entry.updated + ' updated' : ''].filter(Boolean).join(', ') || 'no change';
      return '<div class="review-item"><div><h3>' + escape(counts) + '</h3><p>' + escape(entry.by) + ' · ' + escape(entry.scope) + ' · ' + escape(isNaN(when) ? entry.at : when.toLocaleString()) + (entry.names && entry.names.length ? ' · ' + escape(entry.names.join(', ')) : '') + '</p></div></div>';
    }).join('') : '<p class="empty">Nothing has been published to the website from here yet.</p>';
  }
  $('publishSite').addEventListener('click', async () => {
    const button = $('publishSite'), status = $('publishStatus');
    if (!confirm('Publish the current roster to bastioninvestmentsociety.org? This changes the live website.')) return;
    button.disabled = true;
    status.textContent = 'Publishing…'; status.className = 'publish-status';
    try {
      const result = await api.request('publish', { token: token });
      if (result.published) {
        status.textContent = 'Published. The website rebuilds in about a minute.'
          + (result.added ? ' ' + result.added + ' added.' : '')
          + (result.updated ? ' ' + result.updated + ' updated.' : '');
      } else {
        status.textContent = result.message || 'The website already matches the portal.';
      }
      data.publishes = result.log || data.publishes;
      renderPublishes();
    } catch (error) {
      status.textContent = error.message;
      status.className = 'publish-status publish-error';
    }
    button.disabled = false;
  });

  // Creates the roster the website already shows: one account per person in
  // data/people.json, plus the eight shared chapter logins. Run from here so
  // nobody needs a terminal. It is additive — an account that already exists
  // is left exactly as it is, password included — so pressing it twice is
  // safe, and it can be pressed again after someone new joins the site.
  function digits(n) {
    const bytes = new Uint32Array(n);
    crypto.getRandomValues(bytes);
    // Rejection-free enough for a 10-way choice out of 2^32: the bias is
    // smaller than one part in 400 million.
    return [...bytes].map(value => value % 10).join('');
  }
  const CHAPTER_LOGIN_NAME = { penn: 'UPenn' };
  const chapterLogin = school => CHAPTER_LOGIN_NAME[school] || school.charAt(0).toUpperCase() + school.slice(1);

  $('seedRoster').addEventListener('click', async () => {
    const button = $('seedRoster'), status = $('publishStatus');
    if (!confirm('Create a portal account for everyone on the website, plus the eight chapter logins?\n\nAccounts that already exist are left alone, passwords included.')) return;
    button.disabled = true;
    status.className = 'publish-status';
    status.textContent = 'Reading the website roster…';
    try {
      const response = await fetch('/data/people.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not read the website roster.');
      const roster = await response.json();

      const taken = new Set((data.users || []).map(user => user.username.toLowerCase()));
      const queue = [];

      for (const school of R.SCHOOLS) {
        const username = chapterLogin(school.value);
        if (taken.has(username.toLowerCase())) continue;
        const password = digits(12);
        queue.push({ shown: username + '  ' + password, payload: {
          name: school.label + ' Chapter Login', username, password,
          school: school.value, chapterRole: 'president',
          committee: R.COMMITTEES[0].value, investorRole: 'member',
          classYear: '', email: '', phone: '',
          active: true, isAdmin: false, serviceAccount: true
        } });
      }

      for (const person of roster.people || []) {
        if (!person.school) continue;
        const username = R.proposeUsername(person.name);
        if (!username || taken.has(username.toLowerCase())) continue;
        taken.add(username.toLowerCase());
        queue.push({ payload: {
          name: person.name, username,
          // The school name, which the portal makes them replace at first
          // sign-in. Guessable from the public site, which is the point.
          password: R.schoolLabel(person.school),
          school: person.school,
          chapterRole: person.chapterRole || 'member',
          investorRole: person.investorRole || 'member',
          committee: person.committee,
          classYear: person.classYear || '', email: person.email || '', phone: person.phone || '',
          active: true, isAdmin: false, serviceAccount: false
        } });
      }

      if (!queue.length) { status.textContent = 'Every account already exists. Nothing to create.'; button.disabled = false; return; }

      const secrets = [];
      let made = 0;
      for (const item of queue) {
        status.textContent = 'Creating accounts… ' + (made + 1) + ' of ' + queue.length;
        const result = await api.request('saveUser', { token: token, id: '', ...item.payload });
        if (item.shown) secrets.push(item.shown);
        made++;
        data = result;
      }
      render(data);
      status.textContent = made + ' account' + (made === 1 ? '' : 's') + ' created. Members sign in with their school name and must change it.';
      if (secrets.length) {
        // Shown once. They are not stored anywhere else and cannot be read
        // back: the portal keeps only a hash.
        alert('Chapter logins — copy these now, they are not shown again:\n\n' + secrets.join('\n'));
      }
    } catch (error) {
      status.textContent = error.message;
      status.className = 'publish-status publish-error';
    }
    button.disabled = false;
  });

  $('adminSignOut').addEventListener('click', async () => {
    await api.signOutAll(); location.href = '/';
  });
  async function load() {
    try {
      const legacy = JSON.parse(sessionStorage.getItem('bastionAdmin') || 'null');
      token = api.adminToken();
      if (!token && legacy) {
        const session = await api.request('adminLogin', { username: legacy.user, password: legacy.pass });
        token = session.token; api.setAdminToken(token);
      }
      if (!token) token = api.token();
      if (!token) throw new Error('Sign in as an administrator to manage the portal.');
      try { render(await api.request('adminData', { token: token })); }
      catch (error) {
        if (api.adminToken() && legacy && error.message === 'Please sign in again.') {
          const session = await api.request('adminLogin', { username: legacy.user, password: legacy.pass });
          token = session.token; api.setAdminToken(token); render(await api.request('adminData', { token: token }));
        } else throw error;
      }
      $('adminLoading').hidden = true; $('adminContent').hidden = false;
    } catch (error) {
      $('adminLoading').hidden = true; $('adminError').hidden = false;
      $('adminError').innerHTML = escape(error.message) + ' <a href="/">Return to the website</a>.';
    }
  }
  load();
})();
