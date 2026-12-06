(function () {
  const api = window.portalApi;
  const $ = id => document.getElementById(id);
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let token = '', data = { users: [], deliverables: [] };
  const portalNames = { chapter_member: 'Chapter Member', chapter_leadership: 'Chapter Leadership', chapter_president: 'Chapter President', national_leadership: 'National Leadership', admin: 'Admin' };
  function showSection(section) {
    $('accountsSection').hidden = section !== 'accounts';
    $('assignmentsSection').hidden = section !== 'assignments';
    document.querySelectorAll('[data-section]').forEach(button => button.classList.toggle('active', button.dataset.section === section));
  }
  document.querySelectorAll('[data-section]').forEach(button => button.addEventListener('click', () => showSection(button.dataset.section)));
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
  function studentName(id) { const user = data.users.find(item => item.id === id); return user ? user.name : 'Unknown student'; }
  function assignedTo(task) { return task.assignee ? studentName(task.assignee) : task.committee; }
  function render(result) {
    data = result;
    const committees = [...new Set(data.users.map(user => user.committee).filter(Boolean))].sort();
    $('committees').innerHTML = committees.map(name => '<option value="' + escape(name) + '"></option>').join('');
    $('studentCount').textContent = data.users.length + (data.users.length === 1 ? ' student' : ' students');
    $('studentList').innerHTML = data.users.length ? data.users.map(user => '<tr><td>' + escape(user.name) + '</td><td>' + escape(user.username) + '</td><td>' + escape(user.school) + ' · ' + escape(user.classYear) + '</td><td>' + escape(user.committee) + '</td><td>' + escape(user.active ? (portalNames[user.portalType] || (user.isAdmin ? 'Admin' : 'Chapter Member')) : 'Inactive') + '</td><td><div class="table-actions"><button type="button" data-edit-user="' + escape(user.id) + '">Edit</button>' + (user.setupDone ? '<button type="button" data-reset-user="' + escape(user.id) + '">Reset setup</button>' : '') + '</div></td></tr>').join('') : '<tr><td colspan="6">No students yet.</td></tr>';
    const reviews = data.deliverables.filter(task => task.status === 'Submitted');
    $('reviewCount').textContent = reviews.length + ' awaiting review';
    $('reviewList').innerHTML = reviews.length ? reviews.map(task => '<div class="review-item"><div><h3>' + escape(task.title) + '</h3><p>' + escape(studentName(task.completedBy)) + ' · ' + escape(assignedTo(task)) + ' · submitted ' + escape(task.completedAt ? new Date(task.completedAt).toLocaleDateString() : '') + '</p></div><div class="review-actions"><button type="button" data-review="' + escape(task.id) + '" data-status="Approved">Approve</button><button type="button" data-review="' + escape(task.id) + '" data-status="Open">Return to student</button></div></div>').join('') : '<p class="empty">No deliverables are waiting for review.</p>';
    $('taskCount').textContent = data.deliverables.length + ' total';
    $('taskList').innerHTML = data.deliverables.length ? data.deliverables.map(task => '<tr><td>' + escape(task.title) + '</td><td>' + escape(assignedTo(task)) + '</td><td>' + escape(task.deadline) + '</td><td>' + escape(task.status === 'Submitted' ? 'In review' : task.status) + '</td><td><div class="table-actions"><button type="button" data-edit-task="' + escape(task.id) + '">Edit</button></div></td></tr>').join('') : '<tr><td colspan="5">No deliverables yet.</td></tr>';
    $('taskForm').elements.assignee.innerHTML = '<option value="">Select a student</option>' + data.users.filter(user => user.active).map(user => '<option value="' + escape(user.id) + '">' + escape(user.name + ' · ' + user.committee) + '</option>').join('');
  }
  function studentForm(user) {
    const form = $('studentForm'); form.reset(); form.querySelector('.form-message').textContent = '';
    $('studentTitle').textContent = user ? 'Edit student' : 'Add student';
    $('passwordHelp').textContent = user ? 'Leave blank to keep the current password.' : 'At least 10 characters.';
    form.elements.password.required = !user;
    if (user) {
      ['id', 'username', 'name', 'school', 'classYear', 'committee', 'role', 'email', 'phone', 'responsibilities'].forEach(key => form.elements[key].value = user[key] || '');
      form.elements.active.checked = user.active; form.elements.portalType.value = user.portalType || (user.isAdmin ? 'admin' : 'chapter_member');
    } else form.elements.active.checked = true;
    $('studentDialog').showModal();
  }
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
    const payload = Object.fromEntries(new FormData(form)); payload.active = form.elements.active.checked; payload.isAdmin = payload.portalType === 'admin'; payload.token = token;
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
