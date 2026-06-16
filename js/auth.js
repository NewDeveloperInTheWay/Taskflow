if (localStorage.getItem('tf_session')) window.location.replace('index.html');

const USERS_KEY   = 'tf_users';
const SESSION_KEY = 'tf_session';

function getUsers() {
  return JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
}

function showError(msg) {
  const el = document.getElementById('authError');
  el.textContent = msg;
  el.classList.add('visible');
}

function showSuccess(msg) {
  const el = document.getElementById('authSuccess');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
}

function hideMessages() {
  document.getElementById('authError')?.classList.remove('visible');
  document.getElementById('authSuccess')?.classList.remove('visible');
}

// ── LOGIN ──────────────────────────────────────────────────────────────────
const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    hideMessages();

    const email    = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    if (!email || !password) { showError('Please fill in all fields.'); return; }

    const user = getUsers().find(u => u.email === email && u.password === password);
    if (!user) { showError('Invalid email or password.'); return; }

    localStorage.setItem(SESSION_KEY, JSON.stringify({ name: user.name, email: user.email }));
    window.location.href = 'index.html';
  });
}

// ── REGISTER ───────────────────────────────────────────────────────────────
const registerForm = document.getElementById('registerForm');
if (registerForm) {
  registerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    hideMessages();

    const name     = document.getElementById('regName').value.trim();
    const email    = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    const confirm  = document.getElementById('regConfirm').value;

    if (!name || !email || !password || !confirm) { showError('Please fill in all fields.'); return; }
    if (password.length < 6)                       { showError('Password must be at least 6 characters.'); return; }
    if (password !== confirm)                       { showError('Passwords do not match.'); return; }

    const users = getUsers();
    if (users.find(u => u.email === email)) { showError('An account with this email already exists.'); return; }

    users.push({ name, email, password });
    localStorage.setItem(USERS_KEY, JSON.stringify(users));

    showSuccess('Account created! Redirecting to login...');
    setTimeout(() => { window.location.href = 'login.html'; }, 1200);
  });
}
