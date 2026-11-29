// Өтініш панелі мен чат (оқушы мен әкімшіге ортақ)
'use strict';

const Chat = (() => {
  let current = null, timer = null, role = 'student', onChange = () => {}, lastCount = -1, lastMsgs = [];
  const $ = id => document.getElementById(id);

  function init(opts) {
    role = opts.role; onChange = opts.onChange || onChange;
    $('dClose').onclick = close;
    $('overlay').onclick = close;
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const input = $('msgInput');
    input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(hover: none)').matches) { e.preventDefault(); $('composer').requestSubmit(); } });
    $('composer').onsubmit = async e => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !current) return;
      input.value = ''; input.style.height = '';
      try { await api(`/api/reports/${current.id}/messages`, { text }); await load(true); onChange(); }
      catch (err) { input.value = text; toast(err.message, 'bad'); }
    };
  }

  function renderInfo(r) {
    $('dTitle').textContent = `${CATS[r.category].e} ${r.code} · ${CATS[r.category].t}`;
    $('dSub').textContent = `${fmtDate(r.createdAt)}${role === 'admin' ? ' · ' + t('student') + ' ' + r.alias : ''}`;
    const info = $('dInfo'); info.replaceChildren();
    info.append(
      h('div', { class: 'kv' },
        h('div', {}, t('kv.school'), h('b', {}, r.school)),
        h('div', {}, t('kv.grade'), h('b', {}, r.grade)),
        h('div', {}, t('kv.status'), h('b', {}, h('span', { class: 'status ' + r.status }, STATUS[r.status])))),
      h('div', { class: 'desc' }, r.description),
    );
    if (r.urgent) info.insertBefore(h('div', { style: 'margin-bottom:10px' }, h('span', { class: 'tag-urgent' }, '⚠ ' + t('tag.urgent'))), info.lastChild);
    if (role === 'admin') {
      const bar = h('div', { class: 'status-bar' });
      [['new', STATUS.new], ['review', STATUS.review], ['resolved', t('btn.resolved')]].forEach(([s, label]) => {
        bar.append(h('button', {
          'data-s': s, class: r.status === s ? 'active' : '',
          onclick: async () => {
            if (s === r.status) return;
            if (s === 'resolved' && !confirm(t('confirm.resolve'))) return;
            try { await api(`/api/reports/${r.id}/status`, { status: s }); toast(t('toast.status')); await load(true); onChange(); }
            catch (err) { toast(err.message, 'bad'); }
          },
        }, label));
      });
      info.append(h('div', { style: 'font-size:.8rem;color:var(--muted);margin-top:14px' }, t('mark')), bar);
    }
  }

  function renderMessages(msgs) {
    lastMsgs = msgs;
    const chat = $('chat');
    const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
    chat.replaceChildren();
    const me = role === 'admin' ? 'admin' : 'student';
    if (!msgs.length) {
      chat.append(h('div', { class: 'msg sys' }, t(role === 'admin' ? 'chat.emptyAdmin' : 'chat.emptyStudent')));
    }
    msgs.forEach(m => {
      if (m.from === 'system') return chat.append(h('div', { class: 'msg sys' }, '• ' + trSystem(m.text) + ' · ' + fmtDate(m.createdAt)));
      const mine = m.from === me;
      const who = mine ? null : (m.from === 'admin' ? t('specialist') : t('student') + ' ' + (current?.alias || ''));
      chat.append(h('div', { class: 'msg ' + (mine ? 'me' : 'them') },
        who ? h('span', { class: 'who' }, who) : null, m.text, h('time', {}, fmtDate(m.createdAt))));
    });
    if (atBottom || msgs.length !== lastCount) chat.scrollTop = chat.scrollHeight;
    lastCount = msgs.length;
  }

  async function load(force) {
    if (!current) return;
    try {
      const d = await api(`/api/reports/${current.id}/messages`);
      const changed = force || JSON.stringify(d.report) !== JSON.stringify(current);
      current = d.report;
      if (changed) renderInfo(current);
      renderMessages(d.messages);
    } catch (err) { if (err.status === 401) location.reload(); }
  }

  async function open(report) {
    current = report; lastCount = -1;
    renderInfo(report); $('chat').replaceChildren();
    $('drawer').classList.add('open'); $('overlay').classList.add('open');
    $('drawer').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    await load(true); onChange();
    clearInterval(timer); timer = setInterval(load, 5000);
  }

  function close() {
    if (!current) return;
    current = null; clearInterval(timer);
    $('drawer').classList.remove('open'); $('overlay').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    onChange();
  }

  // Тіл ауысқанда ашық панельді қайта сызамыз
  document.addEventListener('langchange', () => { if (current) { renderInfo(current); renderMessages(lastMsgs); } });

  return { init, open, close };
})();
