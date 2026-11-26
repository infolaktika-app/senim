// Әкімші панелі
'use strict';
const $ = id => document.getElementById(id);
let reports = [], filter = 'all', query = '', timer = null, knownIds = null;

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
  const old = prompt('Қазіргі құпия сөз:'); if (!old) return;
  const nw = prompt('Жаңа құпия сөз (кемінде 6 таңба):'); if (!nw) return;
  try { await api('/api/password', { old, new: nw }); toast('Құпия сөз өзгертілді'); }
  catch (err) { toast(err.message, 'bad'); }
};

document.querySelectorAll('#filters button').forEach(b => b.onclick = () => {
  filter = b.dataset.f;
  document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('active', x === b));
  render();
});
$('search').oninput = e => { query = e.target.value.trim().toLowerCase(); render(); };

function renderStats(s) {
  const box = $('stats'); box.replaceChildren();
  [['Барлық өтініш', s.total, 'hl'], ['Жаңа', s.new], ['Қаралуда', s.review], ['Қарастырылды', s.resolved], ['⚠ Шұғыл, ашық', s.urgent]]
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
    box.append(h('div', { class: 'card empty' }, h('div', { class: 'big' }, '🕊️'), h('p', {}, reports.length ? 'Бұл сүзгі бойынша өтініш жоқ.' : 'Әзірге бірде-бір өтініш түспеді.')));
    return;
  }
  list.forEach(r => {
    box.append(h('div', { class: 'card item tilt', 'data-tilt': '3', onclick: () => Chat.open(r) },
      h('div', { class: 'ic' }, CATS[r.category].e),
      h('div', {},
        h('h4', {}, `${r.code} · ${CATS[r.category].t}`, r.urgent ? h('span', { class: 'tag-urgent' }, 'ШҰҒЫЛ') : null),
        h('p', {}, r.description),
        h('div', { class: 'meta' }, `🏫 ${r.school} · ${r.grade} · Оқушы ${r.alias} · ${fmtDate(r.createdAt)}`)),
      h('div', { class: 'side' },
        h('span', { class: 'status ' + r.status }, STATUS[r.status]),
        r.unread ? h('span', { class: 'badge' }, '💬 ' + r.unread) : h('span', { style: 'font-size:.78rem;color:var(--muted)' }, r.messageCount ? `💬 ${r.messageCount}` : 'Ашу →'))));
  });
  enableTilt(box);
}

async function refresh() {
  try {
    const [d, s] = await Promise.all([api('/api/reports'), api('/api/stats')]);
    if (knownIds) {
      const fresh = d.reports.filter(r => !knownIds.has(r.id));
      if (fresh.length) toast(`🔔 Жаңа өтініш: ${fresh.length}`);
    }
    knownIds = new Set(d.reports.map(r => r.id));
    reports = d.reports; render(); renderStats(s);
    const unread = reports.filter(r => r.status === 'new').length + reports.reduce((a, r) => a + r.unread, 0);
    document.title = (unread ? `(${unread}) ` : '') + 'Senim — Әкімші панелі';
  } catch (err) { if (err.status === 401) location.reload(); }
}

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
