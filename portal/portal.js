(function () {
  const api = window.portalApi;
  const R = window.BASTION_ROLES;
  const token = api.token();
  const $ = id => document.getElementById(id);
  // A committee-mate's standing: their chapter office where they hold one,
  // otherwise where they stand on the committee.
  const memberStanding = member => {
    const chapter = R.chapterRoleLabel(member.chapterRole);
    if (chapter && member.chapterRole !== 'member') return chapter;
    return R.investorRoleLabel(member.investorRole) || 'Member';
  };
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let data, chapter = { members: [], events: [] }, messages = { contacts: [], messages: [] };
  const courses = [
    ['Accounting Crash Course', 'Learn the fundamentals of financial statements and how they fit together.'],
    ['Advanced Accounting', 'Explore accounting topics and the questions they raise for investors.'],
    ['Buy Side Financial Modeling and Stock Analysis', 'Develop a framework for modeling businesses and evaluating investment ideas.'],
    ['Debt Capital Markets Primer', 'Explore debt markets, financing instruments, and the role of capital markets.'],
    ['Sell Side Equity Research', 'Learn how analysts research companies and communicate investment views.'],
    ['LBO Modeling', 'Explore leveraged buyout modeling and the drivers of investment returns.'],
    ['REIT Modeling', 'Learn the foundations of analyzing and modeling real estate investment trusts.'],
    ['Private Equity Deal Process', 'Follow the stages of a private equity transaction.'],
    ['BC Sourcing and Structuring Deals', 'Explore sourcing opportunities and structuring investment transactions.'],
    ['Books', 'Explore books, visual primers, and additional reading selected for members.']
  ];
  function initials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || 'B';
  }
  function avatar(name, photo) {
    return photo && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) ? '<img src="' + escape(photo) + '" alt="">' : escape(initials(name));
  }
  function showTab(tab) {
    const curriculum = tab === 'curriculum';
    $('profileView').hidden = curriculum;
    $('curriculumView').hidden = !curriculum;
    $('pageLabel').textContent = curriculum ? 'CURRICULUM' : 'PROFILE';
    document.querySelectorAll('[data-tab]').forEach(button => {
      const active = button.dataset.tab === tab;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => showTab(button.dataset.tab)));
  function selectCourse(index) {
    document.querySelectorAll('.course-button').forEach((button, i) => {
      button.classList.toggle('active', i === index);
      button.setAttribute('aria-pressed', String(i === index));
    });
    $('courseDetail').innerHTML = '<p class="eyebrow">CURRICULUM</p><h2>' + escape(courses[index][0]) + '</h2><p>' + escape(courses[index][1]) + '</p><p class="detail-note">Learning materials will be added here.</p>';
  }
  $('courseList').innerHTML = courses.map((course, i) => '<button type="button" class="course-button" data-course="' + i + '"><span class="course-icon" aria-hidden="true">▤</span><span>' + escape(course[0]) + '</span><span class="arrow" aria-hidden="true">↗</span></button>').join('');
  $('courseList').addEventListener('click', event => { const button = event.target.closest('[data-course]'); if (button) selectCourse(Number(button.dataset.course)); });
  selectCourse(0);
  function formatEventDate(value) {
    return new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  }
  function renderMeetings(events) {
    const upcoming = (events || []).filter(event => new Date(event.startsAt).getTime() >= Date.now());
    $('meetingNote').textContent = upcoming.length ? 'Chapter events · times shown in your local time' : 'Example schedule · dates shown for illustration';
    const examples = ['Weekly chapter meeting', 'Committee research discussion', 'Stock pitch review'].map((title, index) => {
      const date = new Date(); date.setDate(date.getDate() + (index + 1) * 7);
      return { title, startsAt: date.toISOString(), location: 'Example meeting' };
    });
    $('meetingList').innerHTML = (upcoming.length ? upcoming : examples).map(event => '<div><span class="meeting-icon">◷</span><div><h3>' + escape(event.title) + '</h3><p>' + escape(event.location || event.description || 'Chapter event') + '</p></div><span class="meeting-date">' + escape(upcoming.length ? formatEventDate(event.startsAt) : formatDate(event.startsAt.slice(0, 10))) + '</span></div>').join('');
  }
  function formatDate(value) {
    if (!value) return 'No deadline';
    const date = new Date(value + 'T12:00:00');
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function render(result) {
    data = result;
    const p = data.profile;
    $('profileName').textContent = p.name;
    $('profileSubtitle').textContent = [R.schoolLabel(p.school) || p.school, p.classYear ? 'Class of ' + p.classYear : ''].filter(Boolean).join('  ·  ');
    $('profileAvatar').innerHTML = avatar(p.name, p.photo);
    $('committeeName').textContent = [R.committeeLabel(p.committee), R.investorRoleLabel(p.investorRole)]
      .filter(Boolean).join('  ·  ') || 'Committee to be assigned';
    $('roleName').textContent = R.chapterRoleLabel(p.chapterRole) || 'Role to be assigned';
    // Stored as one line per duty; fall back to deriving them from the role.
    const duties = String(p.responsibilities || '').split('\n').map(line => line.trim()).filter(Boolean);
    const shown = duties.length ? duties : R.responsibilitiesFor(p.chapterRole, p.investorRole);
    $('responsibilities').innerHTML = shown.length
      ? shown.map(duty => '<li>' + escape(duty) + '</li>').join('')
      : '<li>Your responsibilities will be added by an administrator.</li>';
    $('manageLink').hidden = !p.isAdmin;
    $('chapterManagement').hidden = !data.president;
    $('messagesNote').textContent = data.president ? 'Message your chapter members and national leadership.' : data.national ? 'Message chapter presidents.' : 'Message your chapter president.';
    renderMeetings(data.events);
    $('teamList').innerHTML = data.team.length ? data.team.map(member => '<article class="team-member"><div class="avatar team-avatar">' + avatar(member.name, member.photo) + '</div><div><h3>' + escape(member.name) + '</h3><p class="member-role">' + escape(memberStanding(member)) + '</p>' + (member.email ? '<a href="mailto:' + encodeURIComponent(member.email) + '">' + escape(member.email) + '</a>' : '<p>Email not provided</p>') + (member.phone ? '<a href="tel:' + encodeURIComponent(member.phone) + '">' + escape(member.phone) + '</a>' : '<p>Phone not provided</p>') + '</div></article>').join('') : '<p class="empty">Your committee members will appear here once assigned.</p>';
    $('professionalProfile').innerHTML = p.setupDone ? '<dl class="profile-fields"><div><dt>Industry focus</dt><dd>' + escape(p.industry) + '</dd></div><div><dt>Target firms</dt><dd><ol><li>' + escape(p.target1) + '</li><li>' + escape(p.target2) + '</li><li>' + escape(p.target3) + '</li></ol></dd></div></dl>' : '<p class="empty" style="margin-top:18px">Complete your professional profile to add your industry focus and target firms.</p>';
    $('deliverableCount').textContent = data.deliverables.length + (data.deliverables.length === 1 ? ' deliverable' : ' deliverables');
    $('deliverableList').innerHTML = data.deliverables.length ? data.deliverables.map(task => {
      const complete = task.status !== 'Open';
      return '<div class="deliverable"><input type="checkbox" data-task="' + escape(task.id) + '" aria-label="Mark ' + escape(task.title) + ' complete" ' + (complete ? 'checked disabled' : '') + '><div class="deliverable-main"><h3>' + escape(task.title) + '</h3><p>Due ' + escape(formatDate(task.deadline)) + ' · ' + (task.assignee ? 'Assigned to you' : 'Committee') + '</p></div><span class="task-status ' + escape(task.status.toLowerCase()) + '">' + escape(task.status === 'Submitted' ? 'In review' : task.status) + '</span></div>';
    }).join('') : '<p class="empty">No deliverables assigned yet.</p>';
    if (!p.setupDone && !$('setupDialog').open) $('setupDialog').showModal();
  }
  function renderChapter(result) {
    chapter = result;
    $('chapterMemberCount').textContent = chapter.members.length + (chapter.members.length === 1 ? ' member' : ' members');
    $('chapterMembers').innerHTML = chapter.members.length ? chapter.members.map(member => {
      return '<div class="chapter-member"><div class="avatar team-avatar">' + avatar(member.name, member.photo) + '</div><div class="chapter-member-info"><button type="button" class="member-link" data-member="' + escape(member.id) + '">' + escape(member.name) + '</button><p>' + escape(member.role) + '</p></div><span class="muted-label">' + escape(R.chapterRoleLabel(member.chapterRole) || 'Member') + '</span></div>';
    }).join('') : '<p class="empty">No chapter members have been assigned.</p>';
    $('chapterEvents').innerHTML = chapter.events.length ? chapter.events.map(event => '<div class="chapter-event"><div><h3>' + escape(event.title) + '</h3><p>' + escape(formatEventDate(event.startsAt)) + (event.location ? ' · ' + escape(event.location) : '') + '</p></div><div class="table-actions"><button type="button" data-edit-event="' + escape(event.id) + '">Edit</button><button type="button" data-delete-event="' + escape(event.id) + '">Delete</button></div></div>').join('') : '<p class="empty">No chapter events scheduled.</p>';
    data.events = chapter.events;
    renderMeetings(chapter.events);
  }
  function renderInbox(result) {
    messages = result;
    const selected = $('messageRecipient').value;
    $('messageRecipient').innerHTML = '<option value="">Select a person</option>' + messages.contacts.map(person => '<option value="' + escape(person.id) + '">' + escape(person.name + ' · ' + (person.national ? 'National leadership' : (R.schoolLabel(person.school) || person.school))) + '</option>').join('');
    if (messages.contacts.some(person => person.id === selected)) $('messageRecipient').value = selected;
    $('messageContacts').innerHTML = messages.contacts.length ? '' : '<p class="empty">No contacts are available yet.</p>';
    renderConversation();
  }
  function renderConversation() {
    const recipient = $('messageRecipient').value;
    const person = messages.contacts.find(contact => contact.id === recipient);
    const history = messages.messages.filter(message => (message.senderId === recipient && message.recipientId === data.profile.id) || (message.recipientId === recipient && message.senderId === data.profile.id));
    $('messageBody').disabled = !person;
    $('messageForm').querySelector('button').disabled = !person;
    $('messageHistory').innerHTML = !person ? '<p class="empty">Select a person to view your conversation.</p>' : history.length ? history.map(message => '<div class="message-entry"><div class="message-meta"><b>' + escape(message.senderId === data.profile.id ? 'You' : person.name) + '</b><span>' + escape(formatEventDate(message.createdAt)) + '</span></div><p>' + escape(message.body) + '</p></div>').join('') : '<p class="empty">No messages yet.</p>';
  }
  async function loadInbox() {
    try { renderInbox(await api.request('inbox', { token })); }
    catch (error) { $('messageStatus').textContent = error.message; }
  }
  $('messageRecipient').addEventListener('change', renderConversation);
  $('refreshMessages').addEventListener('click', loadInbox);
  $('messageForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    button.disabled = true; $('messageStatus').textContent = '';
    try {
      const result = await api.request('sendMessage', { token, recipientId: $('messageRecipient').value, body: $('messageBody').value });
      $('messageBody').value = ''; renderInbox(result); $('messageStatus').textContent = 'Message sent.';
    } catch (error) { $('messageStatus').textContent = error.message; }
    button.disabled = !$('messageRecipient').value;
  });
  $('chapterMembers').addEventListener('click', event => {
    const button = event.target.closest('[data-member]');
    if (!button) return;
    const member = chapter.members.find(item => item.id === button.dataset.member);
    if (!member) return;
    $('chapterMemberName').textContent = member.name;
    const fields = [['School', R.schoolLabel(member.school) || member.school], ['Class', member.classYear], ['Committee', R.committeeLabel ? (R.committeeLabel(member.committee) || member.committee) : member.committee], ['Chapter role', R.chapterRoleLabel(member.chapterRole)], ['Committee role', R.investorRoleLabel(member.investorRole)], ['Responsibilities', member.responsibilities], ['Email', member.email], ['Phone', member.phone], ['Industry focus', member.industry], ['Target firm 1', member.target1], ['Target firm 2', member.target2], ['Target firm 3', member.target3]];
    $('chapterMemberDetails').innerHTML = fields.filter(([, value]) => value).map(([label, value]) => '<div><dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>').join('');
    $('chapterMemberDialog').showModal();
  });
  function openEvent(event) {
    const form = $('chapterEventForm'); form.reset(); form.querySelector('.form-message').textContent = '';
    $('chapterEventTitle').textContent = event ? 'Edit event' : 'Add event';
    if (event) {
      form.elements.id.value = event.id; form.elements.title.value = event.title;
      const date = new Date(event.startsAt); date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      form.elements.startsAt.value = date.toISOString().slice(0, 16);
      form.elements.location.value = event.location; form.elements.description.value = event.description;
    }
    $('chapterEventDialog').showModal();
  }
  $('addChapterEvent').addEventListener('click', () => openEvent(null));
  $('chapterEvents').addEventListener('click', async event => {
    const edit = event.target.closest('[data-edit-event]');
    if (edit) { openEvent(chapter.events.find(item => item.id === edit.dataset.editEvent)); return; }
    const remove = event.target.closest('[data-delete-event]');
    if (remove && confirm('Delete this chapter event?')) {
      remove.disabled = true;
      try { renderChapter(await api.request('deleteChapterEvent', { token, id: remove.dataset.deleteEvent })); }
      catch (error) { $('eventMessage').textContent = error.message; remove.disabled = false; }
    }
  });
  $('chapterEventForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button[type=submit]'), message = form.querySelector('.form-message');
    const payload = Object.fromEntries(new FormData(form));
    payload.startsAt = new Date(payload.startsAt).toISOString(); payload.token = token;
    button.disabled = true; message.textContent = '';
    try { const result = await api.request('saveChapterEvent', payload); $('chapterEventDialog').close(); renderChapter(result); }
    catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });
  $('deliverableList').addEventListener('change', async event => {
    const checkbox = event.target.closest('[data-task]');
    if (!checkbox) return;
    checkbox.disabled = true;
    $('deliverableMessage').textContent = '';
    try {
      render(await api.request('completeDeliverable', { token: token, id: checkbox.dataset.task }));
      $('deliverableMessage').textContent = 'Submitted for administrator review.';
    } catch (error) {
      checkbox.checked = false; checkbox.disabled = false;
      $('deliverableMessage').textContent = error.message;
    }
  });
  $('setupDialog').addEventListener('cancel', event => event.preventDefault());
  $('setupForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, message = form.querySelector('.form-message'), button = form.querySelector('button[type=submit]');
    const values = Object.fromEntries(new FormData(form));
    button.disabled = true; message.textContent = '';
    try {
      const result = await api.request('setupProfile', Object.assign({ token: token }, values));
      $('setupDialog').close(); render(result);
    } catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });
  $('editProfile').addEventListener('click', () => {
    $('editForm').reset(); $('editForm').elements.name.value = data.profile.name;
    $('editForm').querySelector('.form-message').textContent = '';
    $('editDialog').showModal();
  });
  document.querySelectorAll('#editDialog .close-dialog,#editDialog .close-edit').forEach(button => button.addEventListener('click', () => $('editDialog').close()));
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
  function readPhoto(file) {
    return new Promise((resolve, reject) => {
      if (!file.type.match(/^image\/(jpeg|png|webp)$/) || file.size > 10 * 1024 * 1024) { reject(new Error('Choose a JPEG, PNG or WebP image under 10 MB.')); return; }
      const url = URL.createObjectURL(file), image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas'); canvas.width = 180; canvas.height = 180;
        const context = canvas.getContext('2d');
        const side = Math.min(image.width, image.height);
        context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 180, 180);
        let photo = canvas.toDataURL('image/jpeg', .75);
        if (photo.length > 45000) photo = canvas.toDataURL('image/jpeg', .45);
        if (photo.length > 45000) reject(new Error('Please choose a smaller image.')); else resolve(photo);
      };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
      image.src = url;
    });
  }
  $('editForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, message = form.querySelector('.form-message'), button = form.querySelector('button[type=submit]');
    button.disabled = true; message.textContent = '';
    try {
      const payload = { token: token, name: form.elements.name.value };
      if (form.elements.photo.files[0]) payload.photo = await readPhoto(form.elements.photo.files[0]);
      const result = await api.request('updateProfile', payload);
      $('editDialog').close(); render(result);
    } catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });
  $('signOut').addEventListener('click', async () => {
    await api.signOutAll(); location.href = '/';
  });
  // An account still on a password an administrator chose can do nothing but
  // replace it; the server refuses every other request until it is done.
  $('passwordDialog').addEventListener('cancel', event => event.preventDefault());
  $('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, message = form.querySelector('.form-message'), button = form.querySelector('button[type=submit]');
    message.textContent = '';
    if (form.elements.password.value !== form.elements.confirm.value) { message.textContent = 'Those two passwords are different.'; return; }
    button.disabled = true;
    try {
      const result = await api.request('changePassword', { token: token, password: form.elements.password.value });
      $('passwordDialog').close();
      render(result);
      $('portal').hidden = false;
      afterLoad();
    } catch (error) { message.textContent = error.message; }
    button.disabled = false;
  });

  async function afterLoad() {
    loadInbox();
    if (data.president) {
      try { renderChapter(await api.request('chapterData', { token })); }
      catch (error) { $('chapterMessage').textContent = error.message; }
    }
  }
  async function load() {
    if (!token) { $('loading').hidden = true; $('error').hidden = false; $('error').innerHTML = 'Please <a href="/">sign in with Client Login</a> to open your student portal.'; return; }
    try {
      render(await api.request('dashboard', { token: token }));
      $('loading').hidden = true; $('portal').hidden = false;
      afterLoad();
    } catch (error) {
      if (error.message === 'password-change-required') {
        $('loading').hidden = true;
        $('passwordDialog').showModal();
        return;
      }
      $('loading').hidden = true; $('error').hidden = false;
      $('error').innerHTML = escape(error.message) + ' <a href="/">Return to the website</a>.';
    }
  }
  load();
})();
