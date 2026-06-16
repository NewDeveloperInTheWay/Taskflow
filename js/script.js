// ── SESSION GUARD ──────────────────────────────────────────────
// Redirect to login if not authenticated.
const _session = JSON.parse(localStorage.getItem('tf_session') || 'null');
if (!_session) {
  window.location.replace('login.html');
  // throw to halt further execution while the redirect is in flight
  throw new Error('No session');
}

const _safeName = (_session.name && _session.name.trim()) || 'User';
document.getElementById('userAvatar').textContent = _safeName[0].toUpperCase();
document.getElementById('userName').textContent   = _safeName;

document.getElementById('logoutBtn').addEventListener('click', () => {
  localStorage.removeItem('tf_session');
  window.location.href = 'login.html';
});


// ── STATE ──────────────────────────────────────────────────────
let tasks = JSON.parse(localStorage.getItem('taskflow-tasks')) || [];
let activeFilter = 'all';
let searchQuery  = '';
let editingId    = null;
let draggedId    = null;
let currentSubtasks = [];
// Tracks whether the user manually typed/picked a date so trigger-word parsing
// doesn't clobber their explicit choice.
let userTouchedDate = false;
// Holds the most recent deletion so the toast can offer "Undo".
let lastDeleted = null;
let undoTimer   = null;

const modalOverlay   = document.getElementById('modalOverlay');
const openModalBtn   = document.getElementById('openModal');
const closeModalBtn  = document.getElementById('closeModal');
const closeModal2    = document.getElementById('closeModal2');
const saveTaskBtn    = document.getElementById('saveTask');
const themeToggle    = document.getElementById('themeToggle');
const taskTitleInput = document.getElementById('taskTitle');
const taskDateInput  = document.getElementById('taskDate');
const datePreview    = document.getElementById('datePreview');
const searchInput    = document.getElementById('searchInput');


// ── ESCAPE (XSS PROTECTION) ────────────────────────────────────
// All user-provided text passes through this before being injected into HTML.
function escapeHTML(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


// ── THEME (PERSISTED) ──────────────────────────────────────────
const savedTheme = localStorage.getItem('tf_theme');
if (savedTheme === 'light') {
  document.body.classList.add('light-mode');
  themeToggle.textContent = '🌙';
}

themeToggle.addEventListener('click', () => {
  document.body.classList.toggle('light-mode');
  const isLight = document.body.classList.contains('light-mode');
  themeToggle.textContent = isLight ? '🌙' : '☀️';
  localStorage.setItem('tf_theme', isLight ? 'light' : 'dark');
});


// ── KEYBOARD SHORTCUTS ─────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT']. includes(document.activeElement.tagName);

  // N → open new-task modal (only when not typing)
  if (!typing && (e.key === 'n' || e.key === 'N')) {
    e.preventDefault();
    openModal();
  }

  // Esc → close modal, detail panel, settings or the mobile sidebar
  if (e.key === 'Escape') { closeModal(); closeDetailPanel(); closeSettings(); closeSidebar(); }

  // Ctrl/Cmd + Enter → save from anywhere inside the modal
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && modalOverlay.classList.contains('open')) {
    e.preventDefault();
    addTask();
  }

  // "/" → focus search bar
  if (!typing && e.key === '/') {
    e.preventDefault();
    searchInput.focus();
  }
});


// ── SEARCH ─────────────────────────────────────────────────────
searchInput.addEventListener('input', (e) => {
  searchQuery = e.target.value.trim().toLowerCase();
  renderTasks();
});


// ── SIDEBAR FILTERS ────────────────────────────────────────────
document.querySelectorAll('[data-filter]').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    activeFilter = item.dataset.filter;
    renderTasks();
    // On mobile, picking a filter should close the slide-in drawer.
    closeSidebar();
  });
});


// ── MOBILE SIDEBAR DRAWER ──────────────────────────────────────
const sidebarEl       = document.querySelector('.sidebar');
const menuToggle      = document.getElementById('menuToggle');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');

function openSidebar()  { sidebarEl.classList.add('open');  sidebarBackdrop.classList.add('open'); }
function closeSidebar() { sidebarEl.classList.remove('open'); sidebarBackdrop.classList.remove('open'); }

menuToggle.addEventListener('click', () => {
  sidebarEl.classList.contains('open') ? closeSidebar() : openSidebar();
});
sidebarBackdrop.addEventListener('click', closeSidebar);


// ── MODAL ──────────────────────────────────────────────────────
openModalBtn.addEventListener('click', () => openModal());
closeModalBtn.addEventListener('click', closeModal);
closeModal2.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) closeModal();
});

function openModal() {
  modalOverlay.classList.add('open');
  taskTitleInput.focus();
}

function closeModal() {
  modalOverlay.classList.remove('open');
  taskTitleInput.value = '';
  document.getElementById('taskDesc').value = '';
  document.getElementById('taskDate').value = '';
  document.getElementById('taskCategory').value = 'Work';
  document.getElementById('taskPriority').value = 'low';
  document.getElementById('subtaskInput').value = '';
  document.getElementById('subtaskList').innerHTML = '';
  datePreview.textContent = '';
  currentSubtasks = [];
  editingId = null;
  userTouchedDate = false;
  document.getElementById('modalTitle').textContent = 'New Task';
  document.getElementById('saveTask').textContent   = 'Add Task';
}

function openEditModal(id) {
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  editingId = id;
  document.getElementById('modalTitle').textContent = 'Edit Task';
  document.getElementById('saveTask').textContent   = 'Save Changes';
  taskTitleInput.value                          = task.title;
  document.getElementById('taskDesc').value     = task.desc || '';
  document.getElementById('taskCategory').value = task.category;
  document.getElementById('taskPriority').value = task.priority;
  document.getElementById('taskDate').value     = task.date || '';
  datePreview.textContent = task.date ? friendlyDate(task.date) : '';
  // Treat any existing date on an edited task as "user-set" so trigger words
  // don't silently overwrite it when the user types in the title.
  userTouchedDate = !!task.date;
  currentSubtasks = (task.subtasks || []).map(s => ({ ...s }));
  renderModalSubtasks();
  modalOverlay.classList.add('open');
  taskTitleInput.focus();
}

// Mark the date as user-controlled the moment they interact with the date input.
taskDateInput.addEventListener('input',  () => { userTouchedDate = true; });
taskDateInput.addEventListener('change', () => { userTouchedDate = true; });


// ── SUBTASKS ───────────────────────────────────────────────────
function renderModalSubtasks() {
  const list = document.getElementById('subtaskList');
  list.innerHTML = '';
  currentSubtasks.forEach(sub => {
    const li = document.createElement('li');
    li.className = 'subtask-item';
    li.dataset.subId = sub.id;
    li.innerHTML = `
      <span class="subtask-check ${sub.done ? 'done' : ''}" data-action="toggle-modal-sub"></span>
      <span class="subtask-text ${sub.done ? 'done' : ''}">${escapeHTML(sub.text)}</span>
      <button class="subtask-remove" data-action="remove-sub" title="Remove">✕</button>
    `;
    list.appendChild(li);
  });
}

// Delegated listener — works no matter what is inside subtask text.
document.getElementById('subtaskList').addEventListener('click', (e) => {
  const li = e.target.closest('.subtask-item');
  if (!li) return;
  const subId = Number(li.dataset.subId);
  if (e.target.dataset.action === 'toggle-modal-sub') {
    currentSubtasks = currentSubtasks.map(s => s.id === subId ? { ...s, done: !s.done } : s);
    renderModalSubtasks();
  } else if (e.target.dataset.action === 'remove-sub') {
    currentSubtasks = currentSubtasks.filter(s => s.id !== subId);
    renderModalSubtasks();
  }
});

function addSubtask() {
  const input = document.getElementById('subtaskInput');
  const text  = input.value.trim();
  if (!text) return;
  currentSubtasks.push({ id: Date.now(), text, done: false });
  input.value = '';
  renderModalSubtasks();
}

function toggleSubtask(taskId, subId) {
  tasks = tasks.map(t => {
    if (t.id !== taskId) return t;
    return { ...t, subtasks: t.subtasks.map(s => s.id === subId ? { ...s, done: !s.done } : s) };
  });
  saveTasks();
  renderTasks();
}

document.getElementById('addSubtaskBtn').addEventListener('click', addSubtask);
document.getElementById('subtaskInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addSubtask(); }
});


// ── TRIGGER WORD PARSER ────────────────────────────────────────
// "Buy groceries tomorrow" → { title: "Buy groceries", date: "YYYY-MM-DD" }

function parseTriggerWords(raw) {
  const today    = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const dayNames = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

  let date  = null;
  let title = raw;

  if (/\btoday\b/i.test(raw)) {
    date  = toYMD(today);
    title = raw.replace(/\btoday\b/i, '').replace(/\s{2,}/g, ' ').trim();

  } else if (/\btomorrow\b/i.test(raw)) {
    date  = toYMD(tomorrow);
    title = raw.replace(/\btomorrow\b/i, '').replace(/\s{2,}/g, ' ').trim();

  } else {
    for (let i = 0; i < dayNames.length; i++) {
      const re = new RegExp(`\\b${dayNames[i]}\\b`, 'i');
      if (re.test(raw)) {
        const diff   = ((i - today.getDay()) + 7) % 7 || 7;
        const target = new Date(today);
        target.setDate(today.getDate() + diff);
        date  = toYMD(target);
        title = raw.replace(re, '').replace(/\s{2,}/g, ' ').trim();
        break;
      }
    }
  }

  if (!date) {
    const slashMatch = raw.match(/\b(\d{1,2})[\/\-](\d{1,2})\b/);
    if (slashMatch) {
      const m = parseInt(slashMatch[1], 10);
      const d = parseInt(slashMatch[2], 10);
      // Strict validation — JS Date silently rolls over invalid m/d combos.
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        const dt = new Date(today.getFullYear(), m - 1, d);
        if (!isNaN(dt.getTime()) && dt.getMonth() === m - 1 && dt.getDate() === d) {
          date  = toYMD(dt);
          title = raw.replace(slashMatch[0], '').replace(/\s{2,}/g, ' ').trim();
        }
      }
    }
  }

  return { title: title || raw, date };
}

taskTitleInput.addEventListener('input', () => {
  const { date } = parseTriggerWords(taskTitleInput.value);
  // Only auto-fill the date if the user hasn't explicitly chosen one.
  if (!userTouchedDate) {
    datePreview.textContent = date ? `Detected: ${friendlyDate(date)}` : '';
    document.getElementById('taskDate').value = date || '';
  }
});


// ── DATE UTILITIES ─────────────────────────────────────────────
function toYMD(d) {
  const y   = d.getFullYear();
  const m   = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function friendlyDate(ymd) {
  if (!ymd) return '';
  const todayYMD     = toYMD(new Date());
  const tomorrowDate = new Date(); tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowYMD  = toYMD(tomorrowDate);
  if (ymd === todayYMD)    return '📅 Today';
  if (ymd === tomorrowYMD) return '📅 Tomorrow';
  const d = new Date(ymd + 'T00:00:00');
  return '📅 ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}


// ── ADD / EDIT TASK ────────────────────────────────────────────
saveTaskBtn.addEventListener('click', addTask);
taskTitleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addTask(); }
});

function addTask() {
  const raw = taskTitleInput.value.trim();
  if (!raw) {
    taskTitleInput.focus();
    taskTitleInput.classList.add('input-error');
    setTimeout(() => taskTitleInput.classList.remove('input-error'), 600);
    return;
  }

  const { title, date: detectedDate } = parseTriggerWords(raw);
  const manualDate = document.getElementById('taskDate').value;
  const finalDate  = manualDate || detectedDate || null;
  const todayYMD   = toYMD(new Date());

  if (editingId !== null) {
    tasks = tasks.map(t => {
      if (t.id !== editingId) return t;
      let nextStatus = t.status;
      // If the (new) date is today and the task wasn't completed, surface it.
      if (finalDate === todayYMD && t.status === 'todo') nextStatus = 'inprogress';
      // If the user removed "today" and the task was auto-bumped to inprogress,
      // demote it back to todo so the column stays accurate.
      if (finalDate !== todayYMD && t.status === 'inprogress' && t.date === todayYMD) nextStatus = 'todo';
      return {
        ...t,
        title:    title || raw,
        desc:     document.getElementById('taskDesc').value.trim(),
        category: document.getElementById('taskCategory').value,
        priority: document.getElementById('taskPriority').value,
        date:     finalDate,
        status:   nextStatus,
        subtasks: [...currentSubtasks],
      };
    });
    showToast('Task updated');
  } else {
    tasks.push({
      id:       Date.now(),
      title:    title || raw,
      desc:     document.getElementById('taskDesc').value.trim(),
      category: document.getElementById('taskCategory').value,
      priority: document.getElementById('taskPriority').value,
      date:     finalDate,
      status:   finalDate === todayYMD ? 'inprogress' : 'todo',
      subtasks: [...currentSubtasks],
      createdAt: Date.now(),
    });
    showToast('Task added');
  }

  saveTasks();
  renderTasks();
  closeModal();
}


// ── ADVANCE TASK (CHECKBOX) ────────────────────────────────────
// todo → inprogress → completed → todo
function advanceTask(id) {
  const nextStatus = { todo: 'inprogress', inprogress: 'completed', completed: 'todo' };
  tasks = tasks.map(t => t.id === id ? { ...t, status: nextStatus[t.status] } : t);
  saveTasks();
  renderTasks();
}


// ── DELETE WITH UNDO ───────────────────────────────────────────
function deleteTask(id) {
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  lastDeleted = task;
  tasks = tasks.filter(t => t.id !== id);
  saveTasks();
  renderTasks();
  showToast(`Deleted "${task.title}"`, { action: 'Undo', onAction: undoDelete });
}

function undoDelete() {
  if (!lastDeleted) return;
  tasks.push(lastDeleted);
  // Keep tasks sorted by createdAt so the restored card lands in a stable spot.
  tasks.sort((a, b) => (a.createdAt || a.id) - (b.createdAt || b.id));
  lastDeleted = null;
  saveTasks();
  renderTasks();
  showToast('Task restored');
}


// ── TOASTS ─────────────────────────────────────────────────────
function showToast(message, opts = {}) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span class="toast-msg">${escapeHTML(message)}</span>`;

  if (opts.action) {
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = opts.action;
    btn.addEventListener('click', () => {
      if (opts.onAction) opts.onAction();
      removeToast(toast);
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  // Trigger entrance animation on next frame.
  requestAnimationFrame(() => toast.classList.add('show'));

  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => removeToast(toast), 4500);
}

function removeToast(toast) {
  if (!toast || !toast.parentNode) return;
  toast.classList.remove('show');
  setTimeout(() => toast.remove(), 250);
}


// ── SAVE TO STORAGE ────────────────────────────────────────────
function saveTasks() {
  try {
    localStorage.setItem('taskflow-tasks', JSON.stringify(tasks));
  } catch (err) {
    // localStorage can throw QuotaExceededError. Surface it instead of failing silently.
    showToast('Could not save — storage full?');
    console.error('saveTasks failed:', err);
  }
}


// ── DRAG AND DROP ──────────────────────────────────────────────
function onDragStart(e, id) {
  draggedId = id;
  e.dataTransfer.effectAllowed = 'move';
  setTimeout(() => e.target.closest('.task-card').classList.add('dragging'), 0);
}

function onDragEnd(e) {
  e.target.closest('.task-card')?.classList.remove('dragging');
  document.querySelectorAll('.kanban-column.drag-over').forEach(c => c.classList.remove('drag-over'));
  draggedId = null;
}

function onDragOver(e) {
  e.preventDefault();
  e.currentTarget.classList.add('drag-over');
}

function onDragLeave(e) {
  // Only clear when leaving the column itself, not when entering a child element.
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('drag-over');
}

function onDrop(e, newStatus) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  if (draggedId === null) return;
  tasks = tasks.map(t => {
    if (t.id !== draggedId) return t;
    const update = { ...t, status: newStatus };
    if (newStatus === 'inprogress') update.date = toYMD(new Date());
    return update;
  });
  draggedId = null;
  saveTasks();
  renderTasks();
}

['inprogress', 'todo', 'completed'].forEach(status => {
  const col = document.getElementById(`col-${status}`);
  if (!col) return;
  col.addEventListener('dragover',  (e) => onDragOver(e));
  col.addEventListener('dragleave', (e) => onDragLeave(e));
  col.addEventListener('drop',      (e) => onDrop(e, status));
});


// ── FILTER CONFIG ──────────────────────────────────────────────
const filterTitles = {
  'all':               { h1: "Today's Tasks",  sub: "Manage your habits, reminders and activities." },
  'today':             { h1: "Today",          sub: "Tasks scheduled for today." },
  'upcoming':          { h1: "Upcoming",       sub: "Tasks scheduled for tomorrow and beyond." },
  'category:Work':     { h1: "Work",           sub: "Your work tasks." },
  'category:Personal': { h1: "Personal",       sub: "Your personal tasks." },
  'category:Learning': { h1: "Learning",       sub: "Your learning tasks." },
  'category:Fitness':  { h1: "Fitness",        sub: "Your fitness tasks." },
  'tag:urgent':        { h1: "Urgent",         sub: "Tasks tagged as urgent." },
  'tag:design':        { h1: "Design",         sub: "Tasks tagged as design." },
  'tag:study':         { h1: "Study",          sub: "Tasks tagged as study." },
  'analytics':         { h1: "Analytics",      sub: "What you've achieved, broken down by category." },
};

const emptyMessages = {
  inprogress: { icon: '✨', text: 'Nothing scheduled for today' },
  todo:       { icon: '📝', text: 'No tasks yet — add one!' },
  completed:  { icon: '🎉', text: 'No completed tasks yet' },
};


// ── FILTERING ──────────────────────────────────────────────────
function applyFilter(list, filter) {
  const todayYMD    = toYMD(new Date());
  const tomorrowDt  = new Date(); tomorrowDt.setDate(tomorrowDt.getDate() + 1);
  const tomorrowYMD = toYMD(tomorrowDt);

  if (filter === 'today') {
    return list.filter(t => t.date === todayYMD || t.status === 'inprogress');
  }
  if (filter === 'upcoming') {
    // "Upcoming" should be everything strictly after today that isn't done yet.
    return list.filter(t => t.date && t.date > todayYMD && t.status !== 'completed');
  }
  if (filter === 'analytics') {
    // Analytics focuses on what's done.
    return list.filter(t => t.status === 'completed');
  }
  if (filter.startsWith('category:')) {
    const cat = filter.split(':')[1];
    return list.filter(t => t.category === cat);
  }
  if (filter.startsWith('tag:')) {
    const tag = filter.split(':')[1].toLowerCase();
    return list.filter(t =>
      t.title.toLowerCase().includes(tag) ||
      (t.desc && t.desc.toLowerCase().includes(tag))
    );
  }
  return list;
}


// ── RENDER ─────────────────────────────────────────────────────
function renderTasks() {
  const titleData = filterTitles[activeFilter] || { h1: activeFilter, sub: '' };
  const titleEl   = document.getElementById('dashboardTitle');
  const subEl     = document.getElementById('dashboardSub');
  if (titleEl) titleEl.textContent = searchQuery ? `Results for "${searchQuery}"` : titleData.h1;
  if (subEl)   subEl.textContent   = searchQuery ? '' : titleData.sub;

  // Three view modes: the Dashboard ('all') shows the Today/To Do board,
  // Analytics shows achievements, and every other filter shows a single list.
  const isAnalytics = activeFilter === 'analytics';
  const isBoard     = activeFilter === 'all';
  const isList      = !isAnalytics && !isBoard;

  const statsRow   = document.querySelector('.stats-row');
  const board      = document.querySelector('.kanban-board');
  const listView   = document.getElementById('taskListView');
  const analytics  = document.getElementById('analyticsView');
  statsRow.style.display  = isAnalytics ? 'none' : '';
  board.style.display     = isBoard ? '' : 'none';
  listView.style.display  = isList ? '' : 'none';
  analytics.style.display = isAnalytics ? '' : 'none';

  if (isAnalytics) {
    renderAnalytics();
    updateSidebarCounts();
    return;
  }

  // Build the working set (filter + search) — shared by the board and list views.
  let filtered = applyFilter(tasks, activeFilter);

  if (searchQuery) {
    filtered = filtered.filter(t =>
      t.title.toLowerCase().includes(searchQuery)  ||
      (t.desc && t.desc.toLowerCase().includes(searchQuery))  ||
      t.category.toLowerCase().includes(searchQuery) ||
      (t.subtasks && t.subtasks.some(s => s.text.toLowerCase().includes(searchQuery)))
    );
  }

  if (isList) {
    renderList(filtered);
    updateStats();
    updateSidebarCounts();
    if (detailTaskId !== null) renderDetailPanel();
    return;
  }

  const cols = { todo: [], inprogress: [], completed: [] };
  filtered.forEach(t => { if (cols[t.status]) cols[t.status].push(t); });

  // Sort each column: by date asc (no date last), then priority high→low.
  const priorityRank = { high: 0, medium: 1, low: 2 };
  Object.keys(cols).forEach(key => {
    cols[key].sort((a, b) => {
      const da = a.date || '9999-99-99';
      const db = b.date || '9999-99-99';
      if (da !== db) return da < db ? -1 : 1;
      return (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
    });
  });

  Object.keys(cols).forEach(status => {
    const container = document.getElementById(`tasks-${status}`);
    const countEl   = document.getElementById(`count-${status}`);
    if (!container) return;

    container.innerHTML = '';
    countEl.textContent = cols[status].length;

    if (cols[status].length === 0) {
      const { icon, text } = emptyMessages[status];
      container.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon}</span>
          <p>${text}</p>
        </div>`;
    } else {
      cols[status].forEach(task => container.appendChild(createTaskCard(task)));
    }
  });

  updateStats();
  updateSidebarCounts();
  if (detailTaskId !== null) renderDetailPanel();
}


// ── LIST VIEW ──────────────────────────────────────────────────
// A single flat list of cards for non-Dashboard filters (Upcoming, Today,
// categories, tags…). Completed tasks live only in Analytics, so they're
// excluded here. Sorted by soonest date first, then priority.
function renderList(list) {
  const container = document.getElementById('taskListView');
  const items = list.filter(t => t.status !== 'completed');

  const priorityRank = { high: 0, medium: 1, low: 2 };
  items.sort((a, b) => {
    const da = a.date || '9999-99-99';
    const db = b.date || '9999-99-99';
    if (da !== db) return da < db ? -1 : 1;
    return (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
  });

  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">🗂️</span>
        <p>No tasks here yet.</p>
      </div>`;
    return;
  }
  items.forEach(task => container.appendChild(createTaskCard(task)));
}


// ── ANALYTICS VIEW ─────────────────────────────────────────────
// Shows what's been achieved: totals, completion rate, and a per-category
// breakdown of completed vs. total tasks.
const CATEGORY_ICONS = { Work: '💼', Personal: '🎯', Learning: '📚', Fitness: '💪' };

function renderAnalytics() {
  const view = document.getElementById('analyticsView');

  const completed = tasks.filter(t => t.status === 'completed');
  const total     = tasks.length;
  const active    = total - completed.length;
  const rate      = total ? Math.round((completed.length / total) * 100) : 0;

  // Build the category list: the four defaults, plus any others found on tasks.
  const baseCats = ['Work', 'Personal', 'Learning', 'Fitness'];
  const allCats  = [...new Set([...baseCats, ...tasks.map(t => t.category).filter(Boolean)])];

  const catRows = allCats.map(cat => {
    const catTasks = tasks.filter(t => t.category === cat);
    const catDone  = catTasks.filter(t => t.status === 'completed').length;
    const pct      = catTasks.length ? Math.round((catDone / catTasks.length) * 100) : 0;
    const icon     = CATEGORY_ICONS[cat] || '📂';
    return `
      <div class="analytics-cat">
        <div class="analytics-cat-top">
          <span class="analytics-cat-name">${icon} ${escapeHTML(cat)}</span>
          <span class="analytics-cat-count">${catDone} / ${catTasks.length} done</span>
        </div>
        <div class="analytics-bar"><div class="analytics-bar-fill" style="width:${pct}%"></div></div>
      </div>`;
  }).join('');

  // Most-recently-completed first (fall back to id when createdAt is missing).
  const completedSorted = [...completed].sort((a, b) => (b.createdAt || b.id) - (a.createdAt || a.id));
  const completedList = completedSorted.length
    ? completedSorted.map(t => `
        <li class="analytics-done-item">
          <span class="analytics-done-check">✓</span>
          <span class="analytics-done-title">${escapeHTML(t.title)}</span>
          <span class="analytics-done-cat">${escapeHTML(t.category)}</span>
        </li>`).join('')
    : `<div class="empty-state"><span class="empty-icon">📊</span><p>Complete some tasks and they'll show up here.</p></div>`;

  view.innerHTML = `
    <div class="analytics-cards">
      <div class="analytics-card">
        <span class="analytics-num">${completed.length}</span>
        <span class="analytics-label">Completed</span>
      </div>
      <div class="analytics-card">
        <span class="analytics-num">${active}</span>
        <span class="analytics-label">Active</span>
      </div>
      <div class="analytics-card">
        <span class="analytics-num">${rate}%</span>
        <span class="analytics-label">Completion rate</span>
      </div>
    </div>

    <div class="analytics-section">
      <h3 class="analytics-heading">Achievements by category</h3>
      <div class="analytics-cat-list">${catRows}</div>
    </div>

    <div class="analytics-section">
      <h3 class="analytics-heading">Completed tasks (${completed.length})</h3>
      <ul class="analytics-done-list">${completedList}</ul>
    </div>
  `;
}


// ── CREATE TASK CARD ───────────────────────────────────────────
function createTaskCard(task) {
  const card = document.createElement('div');
  card.className = 'task-card';
  card.dataset.taskId = task.id;
  card.draggable = true;
  card.addEventListener('dragstart', (e) => onDragStart(e, task.id));
  card.addEventListener('dragend',   onDragEnd);

  const today = toYMD(new Date());
  let dateHTML = '';
  if (task.date) {
    const label = friendlyDate(task.date);
    const isOverdue = task.date < today && task.status !== 'completed';
    const cls = isOverdue ? 'overdue' : task.date === today ? 'today-date' : '';
    dateHTML = `<span class="task-date ${cls}">${escapeHTML(label)}</span>`;
  }

  let subtasksHTML = '';
  if (task.subtasks && task.subtasks.length > 0) {
    const done  = task.subtasks.filter(s => s.done).length;
    const total = task.subtasks.length;
    const pct   = Math.round((done / total) * 100);
    subtasksHTML = `
      <div class="subtasks-card">
        <div class="subtasks-progress-row">
          <div class="subtasks-progress-bar"><div class="subtasks-progress-fill" style="width:${pct}%"></div></div>
          <span class="subtasks-count">${done}/${total}</span>
        </div>
        <ul class="subtasks-card-list">
          ${task.subtasks.map(s => `
            <li class="subtask-card-item${s.done ? ' done' : ''}" data-sub-id="${s.id}">
              <span class="subtask-card-check${s.done ? ' done' : ''}"></span>
              <span>${escapeHTML(s.text)}</span>
            </li>
          `).join('')}
        </ul>
      </div>`;
  }

  card.innerHTML = `
    <div class="task-checkbox status-${task.status}"
         data-action="advance"
         title="Click to advance status"></div>

    <div class="task-content">
      <div class="task-card-top">
        <span class="task-title">${escapeHTML(task.title)}</span>
        <div class="task-actions">
          <button class="edit-btn"   data-action="edit"   title="Edit task">✏️</button>
          <button class="delete-btn" data-action="delete" title="Delete task">🗑</button>
        </div>
      </div>

      ${task.desc ? `<span class="task-desc">${escapeHTML(task.desc)}</span>` : ''}
      ${dateHTML}
      ${subtasksHTML}

      <div class="task-card-bottom">
        <span class="task-category">${escapeHTML(task.category)}</span>
        <span class="task-priority ${escapeHTML(task.priority)}">${escapeHTML(task.priority)}</span>
      </div>
    </div>
  `;

  return card;
}

// One delegated listener handles every click inside any task card —
// safer than embedded onclick="" attributes and immune to escaping bugs.
// Bound to .dashboard so it covers both the board and the list view.
document.querySelector('.dashboard').addEventListener('click', (e) => {
  const card = e.target.closest('.task-card');
  if (!card) return;
  const taskId = Number(card.dataset.taskId);

  const action = e.target.dataset.action;
  if (action === 'advance') return advanceTask(taskId);
  if (action === 'edit')    return openEditModal(taskId);
  if (action === 'delete')  return deleteTask(taskId);

  // Clicks on a subtask row inside the card toggle its done state.
  const subItem = e.target.closest('.subtask-card-item');
  if (subItem) {
    const subId = Number(subItem.dataset.subId);
    if (!isNaN(subId)) toggleSubtask(taskId, subId);
    return;
  }

  // Any other click on the card body opens the detail panel.
  openDetailPanel(taskId);
});


// ── STATS ──────────────────────────────────────────────────────
function updateStats() {
  document.getElementById('statTotal').textContent      = tasks.length;
  document.getElementById('statInProgress').textContent = tasks.filter(t => t.status === 'inprogress').length;
  document.getElementById('statCompleted').textContent  = tasks.filter(t => t.status === 'completed').length;
}


// ── SIDEBAR COUNTS ─────────────────────────────────────────────
// Shows a small count badge beside each sidebar filter, recomputed every render.
function updateSidebarCounts() {
  document.querySelectorAll('.sidebar-nav [data-filter]').forEach(el => {
    const filter = el.dataset.filter;
    let count;
    if (filter === 'all')            count = tasks.filter(t => t.status !== 'completed').length;
    else if (filter === 'analytics') count = tasks.filter(t => t.status === 'completed').length;
    else                             count = applyFilter(tasks, filter).filter(t => t.status !== 'completed').length;

    let badge = el.querySelector('.nav-count');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-count';
      el.appendChild(badge);
    }
    badge.textContent = count;
    badge.style.display = count > 0 ? '' : 'none';
  });
}


// ── EXPORT / IMPORT ────────────────────────────────────────────
// Useful portfolio touch — also makes the app feel "real".
function exportTasks() {
  const blob = new Blob([JSON.stringify(tasks, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `taskflow-export-${toYMD(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Tasks exported');
}

function importTasks(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!Array.isArray(data)) throw new Error('Expected an array of tasks');
      // Light validation: keep only entries with the required shape.
      const cleaned = data
        .filter(t => t && typeof t.title === 'string' && typeof t.status === 'string')
        .map(t => ({
          id:       t.id || Date.now() + Math.random(),
          title:    t.title,
          desc:     t.desc || '',
          category: t.category || 'Work',
          priority: t.priority || 'low',
          date:     t.date || null,
          status:   ['todo','inprogress','completed'].includes(t.status) ? t.status : 'todo',
          subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
          createdAt: t.createdAt || Date.now(),
        }));
      tasks = cleaned;
      saveTasks();
      renderTasks();
      showToast(`Imported ${cleaned.length} tasks`);
    } catch (err) {
      showToast('Import failed — invalid file');
      console.error(err);
    }
  };
  reader.readAsText(file);
}

document.getElementById('exportBtn')?.addEventListener('click', exportTasks);
document.getElementById('importBtn')?.addEventListener('click', () => {
  document.getElementById('importInput').click();
});
document.getElementById('importInput')?.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) importTasks(file);
  e.target.value = ''; // allow re-importing the same file
});


// ── TASK DETAIL PANEL ─────────────────────────────────────────
let detailTaskId = null;

const detailPanel   = document.getElementById('detailPanel');
const detailOverlay = document.getElementById('detailOverlay');

function openDetailPanel(id) {
  detailTaskId = id;
  renderDetailPanel();
  detailPanel.classList.add('open');
  detailOverlay.classList.add('open');
}

function closeDetailPanel() {
  if (!detailPanel.classList.contains('open')) return;
  detailPanel.classList.remove('open');
  detailOverlay.classList.remove('open');
  detailTaskId = null;
}

function renderDetailPanel() {
  const task = tasks.find(t => t.id === detailTaskId);
  if (!task) { closeDetailPanel(); return; }

  const statusLabels = { todo: 'To Do', inprogress: 'Today', completed: 'Completed' };
  const badge = document.getElementById('detailStatusBadge');
  badge.textContent = statusLabels[task.status] || task.status;
  badge.className = `detail-status-badge ${task.status}`;

  let subtasksHTML = '';
  if (task.subtasks && task.subtasks.length > 0) {
    const done  = task.subtasks.filter(s => s.done).length;
    const total = task.subtasks.length;
    const pct   = Math.round((done / total) * 100);
    subtasksHTML = `
      <span class="detail-section-label">Subtasks</span>
      <div class="detail-progress">
        <div class="detail-progress-bar"><div class="detail-progress-fill" style="width:${pct}%"></div></div>
        <span class="detail-progress-text">${done} / ${total}</span>
      </div>
      <ul class="detail-subtasks-list">
        ${task.subtasks.map(s => `
          <li class="detail-subtask-item" data-sub-id="${s.id}">
            <span class="detail-subtask-check ${s.done ? 'done' : ''}"></span>
            <span class="detail-subtask-text ${s.done ? 'done' : ''}">${escapeHTML(s.text)}</span>
          </li>
        `).join('')}
      </ul>
    `;
  }

  document.getElementById('detailBody').innerHTML = `
    <h2 class="detail-title">${escapeHTML(task.title)}</h2>
    ${task.desc ? `<p class="detail-desc">${escapeHTML(task.desc)}</p>` : ''}
    <div class="detail-meta">
      ${task.date ? `<span class="detail-meta-item"><strong>${escapeHTML(friendlyDate(task.date))}</strong></span>` : ''}
      <span class="detail-meta-item">📂 <strong>${escapeHTML(task.category)}</strong></span>
      <span class="detail-meta-item">⚡ <strong class="p-${task.priority}">${escapeHTML(task.priority)}</strong></span>
    </div>
    ${subtasksHTML}
  `;
}

document.getElementById('detailClose').addEventListener('click', closeDetailPanel);
detailOverlay.addEventListener('click', closeDetailPanel);

document.getElementById('detailEditBtn').addEventListener('click', () => {
  const id = detailTaskId;
  closeDetailPanel();
  openEditModal(id);
});

document.getElementById('detailDeleteBtn').addEventListener('click', () => {
  const id = detailTaskId;
  closeDetailPanel();
  deleteTask(id);
});

document.getElementById('detailBody').addEventListener('click', (e) => {
  const item = e.target.closest('.detail-subtask-item');
  if (!item || detailTaskId === null) return;
  const subId = Number(item.dataset.subId);
  if (!isNaN(subId)) toggleSubtask(detailTaskId, subId);
});


// ── SETTINGS ───────────────────────────────────────────────────
const settingsOverlay   = document.getElementById('settingsOverlay');
const settingsNameInput = document.getElementById('settingsName');

function openSettings() {
  // Pre-fill with the current name so it's edited, not retyped from scratch.
  settingsNameInput.value = _session.name || '';
  settingsOverlay.classList.add('open');
  settingsNameInput.focus();
}

function closeSettings() {
  settingsOverlay.classList.remove('open');
}

document.getElementById('settingsBtn').addEventListener('click', openSettings);
document.getElementById('closeSettings').addEventListener('click', closeSettings);
document.getElementById('closeSettings2').addEventListener('click', closeSettings);
settingsOverlay.addEventListener('click', (e) => {
  if (e.target === settingsOverlay) closeSettings();
});

// Clear all tasks — guarded by a confirm() so it's not a one-click disaster.
document.getElementById('clearAllBtn')?.addEventListener('click', () => {
  if (tasks.length === 0) { showToast('No tasks to clear'); return; }
  const ok = confirm(`Delete all ${tasks.length} tasks? This cannot be undone.`);
  if (!ok) return;
  tasks = [];
  saveTasks();
  renderTasks();
  closeSettings();
  showToast('All tasks cleared');
});

document.getElementById('saveSettings').addEventListener('click', () => {
  const newName = settingsNameInput.value.trim();
  if (!newName) { showToast("Name can't be empty"); return; }

  // 1. Persist the new name onto the saved session.
  _session.name = newName;
  localStorage.setItem('tf_session', JSON.stringify(_session));

  // 2. Reflect it in the topbar right away (no page reload needed).
  document.getElementById('userName').textContent   = newName;
  document.getElementById('userAvatar').textContent = newName[0].toUpperCase();

  closeSettings();
  showToast('Settings saved');
});


// ── INIT ───────────────────────────────────────────────────────
// Promote any tasks dated today (and still in "todo") into "inprogress",
// and demote anything stale that was sitting in "inprogress" with a past
// non-completed date back to "todo" so it shows as overdue clearly.
(function reconcileTaskStatuses() {
  const today = toYMD(new Date());
  let changed = false;
  tasks = tasks.map(t => {
    if (t.date === today && t.status === 'todo') {
      changed = true;
      return { ...t, status: 'inprogress' };
    }
    return t;
  });
  if (changed) saveTasks();
})();

renderTasks();
