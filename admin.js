// Әкімші панелі
'use strict';
const $ = id => document.getElementById(id);
let reports = [], filter = 'all', query = '', timer = null, knownIds = null, lastStats = null;

$('loginForm').onsubmit = async e => {
  e.preventDefault();
  $('loginBtn').disabled = true;
  try {
    const d = await api('/api/login', { login: $('login').value.trim(), password: $('password').value, role: 'admin' });
    showDash(d.user);
  } catch (err) { $('loginErr').textContent = err.message; }
  finally { $('loginBtn').disabled = false; }
};

$('logoutBtn').onclick = async () => { await api('/api/logout', {}).catch(() => {}); location.reload(); };

$('pwBtn').onclick = async () => {
  const old = prompt(t('prompt.old')); if (!old) return;
  const nw = prompt(t('prompt.new')); if (!nw) return;
  try { await api('/api/password', { old, new: nw }); toast(t('toast.pw')); }
  catch (err) { toast(err.message, 'bad'); }
};

document.querySelectorAll('#filters button').forEach(b => b.onclick = () => {
  filter = b.dataset.f;
  document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('active', x === b));
  render();
});
$('search').oninput = e => { query = e.target.value.trim().toLowerCase(); render(); };

function renderStats(s) {
  lastStats = s;
  const box = $('stats'); box.replaceChildren();
  [[t('stat.total'), s.total, 'hl'], [STATUS.new, s.new], [STATUS.review, s.review], [STATUS.resolved, s.resolved], [t('stat.urgent'), s.urgent]]
    .forEach(([l, n, c]) => box.append(h('div', { class: 'card stat tilt ' + (c || '') }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l))));
  enableTilt(box);
}

function render() {
  const box = $('list'); box.replaceChildren();
  let list = reports.filter(r => filter === 'all' || r.status === filter);
  if (query) list = list.filter(r => [r.code, r.school, r.grade, r.description, r.alias, CATS[r.category].t].join(' ').toLowerCase().includes(query));
  // Шұғыл және жаңа өтініштер жоғарыда
  list.sort((a, b) => (b.urgent && b.status !== 'resolved') - (a.urgent && a.status !== 'resolved') || b.updatedAt - a.updatedAt);
  if (!list.length) {
    box.append(h('div', { class: 'card empty' }, h('div', { class: 'big' }, '🕊️'), h('p', {}, t(reports.length ? 'empty.filter' : 'empty.none'))));
    return;
  }
  list.forEach(r => {
    box.append(h('div', { class: 'card item tilt', 'data-tilt': '3', onclick: () => Chat.open(r) },
      h('div', { class: 'ic' }, CATS[r.category].e),
      h('div', {},
        h('h4', {}, `${r.code} · ${CATS[r.category].t}`, r.urgent ? h('span', { class: 'tag-urgent' }, t('tag.urgent')) : null),
        h('p', {}, r.description),
        h('div', { class: 'meta' }, `🏫 ${r.school} · ${r.grade} · ${t('student')} ${r.alias} · ${fmtDate(r.createdAt)}`)),
      h('div', { class: 'side' },
        h('span', { class: 'status ' + r.status }, STATUS[r.status]),
        r.unread ? h('span', { class: 'badge' }, '💬 ' + r.unread) : h('span', { style: 'font-size:.78rem;color:var(--muted)' }, r.messageCount ? `💬 ${r.messageCount}` : t('open')))));
  });
  enableTilt(box);
}

let unread = 0;
async function refresh() {
  try {
    const [d, s] = await Promise.all([api('/api/reports'), api('/api/stats')]);
    if (knownIds) {
      const fresh = d.reports.filter(r => !knownIds.has(r.id));
      if (fresh.length) toast(t('toast.new', { n: fresh.length }));
    }
    knownIds = new Set(d.reports.map(r => r.id));
    reports = d.reports; render(); renderStats(s);
    unread = reports.filter(r => r.status === 'new').length + reports.reduce((a, r) => a + r.unread, 0);
    document.title = (unread ? `(${unread}) ` : '') + t('title.admin');
  } catch (err) { if (err.status === 401) location.reload(); }
}

// Тіл ауысқанда тізім мен статистиканы қайта сызамыз
document.addEventListener('langchange', () => {
  if (lastStats) { render(); renderStats(lastStats); }
  document.title = (unread ? `(${unread}) ` : '') + t('title.admin');
  $('loginErr').textContent = '';
});

function showDash() {
  $('loginView').classList.add('hidden'); $('dashView').classList.remove('hidden');
  $('logoutBtn').classList.remove('hidden'); $('pwBtn').classList.remove('hidden');
  Chat.init({ role: 'admin', onChange: refresh });
  refresh(); clearInterval(timer); timer = setInterval(refresh, 10000);
}

(async () => {
  try {
    const { user } = await api('/api/me');
    if (user.role !== 'admin') { location.href = 'index.html'; return; }
    showDash();
  } catch { $('loginView').classList.remove('hidden'); enableTilt(); }
})();
