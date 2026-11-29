// Оқушы кабинеті
'use strict';
const $ = id => document.getElementById(id);
let mode = 'register', step = 1, category = null, reports = [], listTimer = null;

// ---------- Кіру / тіркелу ----------
function setMode(m) {
  mode = m;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === m));
  $('pw2Field').classList.toggle('hidden', m === 'login');
  $('authBtn').textContent = t(m === 'login' ? 'tab.login' : 'tab.register');
  $('password').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('authNote').innerHTML = t(m === 'login' ? 'note.login' : 'note.register');
  $('authErr').textContent = '';
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setMode(b.dataset.tab));

$('authForm').onsubmit = async e => {
  e.preventDefault();
  const login = $('login').value.trim(), password = $('password').value;
  if (mode === 'register' && password !== $('password2').value) return ($('authErr').textContent = t('err.pwMismatch'));
  $('authBtn').disabled = true;
  try {
    const d = await api('/api/' + mode, mode === 'login' ? { login, password, role: 'student' } : { login, password });
    if (mode === 'register') toast(t('toast.registered'));
    showApp(d.user);
  } catch (err) { $('authErr').textContent = err.message; }
  finally { $('authBtn').disabled = false; }
};

$('logoutBtn').onclick = async () => { await api('/api/logout', {}).catch(() => {}); location.reload(); };

// ---------- Сауалнама ----------
const catsBox = $('cats');
function renderCats() {
  catsBox.replaceChildren();
  Object.entries(CATS).forEach(([k, v]) => {
    catsBox.append(h('button', { type: 'button', class: 'cat' + (category === k ? ' active' : ''), 'data-k': k, onclick: () => {
      category = k; catsBox.querySelectorAll('.cat').forEach(c => c.classList.toggle('active', c.dataset.k === k));
      $('formErr').textContent = '';
    } }, h('span', { class: 'e' }, v.e), v.t));
  });
}
renderCats();
$('desc').oninput = () => { $('descCount').textContent = $('desc').value.length; };

function showStep(n) {
  step = n;
  document.querySelectorAll('.step').forEach(s => s.classList.toggle('hidden', Number(s.dataset.step) !== n));
  document.querySelectorAll('.steps span').forEach((s, i) => s.classList.toggle('on', i < n));
  $('prevBtn').style.visibility = n > 1 ? 'visible' : 'hidden';
  $('nextBtn').textContent = t(n === 3 ? 'btn.submit' : 'btn.next');
  $('formErr').textContent = '';
}
$('prevBtn').onclick = () => showStep(step - 1);
$('nextBtn').onclick = async () => {
  const err = $('formErr');
  if (step === 1) {
    if (!$('school').value.trim()) return (err.textContent = t('err.school'));
    if (!$('grade').value.trim()) return (err.textContent = t('err.grade'));
    return showStep(2);
  }
  if (step === 2) {
    if (!category) return (err.textContent = t('err.cat'));
    return showStep(3);
  }
  const description = $('desc').value.trim();
  if (description.length < 10) return (err.textContent = t('err.desc'));
  $('nextBtn').disabled = true;
  try {
    const d = await api('/api/reports', { school: $('school').value, grade: $('grade').value, category, description, urgent: $('urgent').checked });
    $('successCode').textContent = d.report.code;
    $('formWrap').classList.add('hidden'); $('successBox').classList.remove('hidden');
    try { localStorage.setItem('senim-school', $('school').value); localStorage.setItem('senim-grade', $('grade').value); } catch {}
    loadReports();
  } catch (e) { err.textContent = e.message; }
  finally { $('nextBtn').disabled = false; }
};

function resetForm() {
  $('desc').value = ''; $('descCount').textContent = '0'; $('urgent').checked = false; category = null;
  catsBox.querySelectorAll('.cat').forEach(c => c.classList.remove('active'));
  $('successBox').classList.add('hidden'); $('formWrap').classList.remove('hidden'); showStep(1);
}
$('newReportBtn').onclick = resetForm;
$('openMineBtn').onclick = () => { setView('mine'); resetForm(); };

// ---------- Өтініштер тізімі ----------
function setView(v) {
  document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $('reportSection').classList.toggle('hidden', v !== 'report');
  $('mineSection').classList.toggle('hidden', v !== 'mine');
  if (v === 'mine') loadReports();
}
document.querySelectorAll('.seg button').forEach(b => b.onclick = () => setView(b.dataset.view));

function renderList() {
  const box = $('myList'); box.replaceChildren();
  const unread = reports.reduce((s, r) => s + r.unread, 0);
  $('unreadBadge').textContent = unread; $('unreadBadge').classList.toggle('hidden', !unread);
  if (!reports.length) {
    box.append(h('div', { class: 'card empty' }, h('div', { class: 'big' }, '📭'), h('p', {}, t('list.empty')),
      h('button', { class: 'btn btn-primary', style: 'margin-top:14px', onclick: () => setView('report') }, t('list.report'))));
    return;
  }
  reports.forEach(r => {
    box.append(h('div', { class: 'card item tilt', 'data-tilt': '3', onclick: () => Chat.open(r) },
      h('div', { class: 'ic' }, CATS[r.category].e),
      h('div', {},
        h('h4', {}, `${r.code} · ${CATS[r.category].t}`, r.urgent ? h('span', { class: 'tag-urgent' }, t('tag.urgent')) : null),
        h('p', {}, r.description),
        h('div', { class: 'meta' }, `${r.school}, ${r.grade} · ${fmtDate(r.createdAt)}`)),
      h('div', { class: 'side' },
        h('span', { class: 'status ' + r.status }, STATUS[r.status]),
        r.unread ? h('span', { class: 'badge' }, '💬 ' + r.unread) : h('span', { style: 'font-size:.78rem;color:var(--muted)' }, r.messageCount ? `💬 ${r.messageCount}` : t('chat.open')))));
  });
  enableTilt(box);
}

async function loadReports() {
  try { reports = (await api('/api/reports')).reports; renderList(); }
  catch (err) { if (err.status === 401) location.reload(); }
}

// ---------- Бастау ----------
function showApp(user) {
  $('authView').classList.add('hidden'); $('appView').classList.remove('hidden');
  $('userChip').classList.remove('hidden'); $('logoutBtn').classList.remove('hidden');
  $('aliasLbl').textContent = user.alias;
  try { $('school').value = localStorage.getItem('senim-school') || ''; $('grade').value = localStorage.getItem('senim-grade') || ''; } catch {}
  Chat.init({ role: 'student', onChange: loadReports });
  loadReports(); clearInterval(listTimer); listTimer = setInterval(loadReports, 15000);
  enableTilt();
}

// Тіл ауысқанда динамикалық бөліктерді қайта сызамыз
document.addEventListener('langchange', () => {
  const e1 = $('authErr').textContent, e2 = $('formErr').textContent;
  setMode(mode); renderCats(); showStep(step); renderList();
  if (e1) $('authErr').textContent = ''; if (e2) $('formErr').textContent = '';
});

(async () => {
  try {
    const { user } = await api('/api/me');
    if (user.role === 'admin') { location.href = 'admin.html'; return; }
    showApp(user);
  } catch {
    $('authView').classList.remove('hidden'); setMode('register'); enableTilt();
  }
})();
