// Ортақ функциялар: тақырып, API, хабарламалар, 3D қисаю
'use strict';

(function initTheme() {
  let t = null;
  try { t = localStorage.getItem('senim-theme'); } catch {}
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();

function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('senim-theme', t); } catch {}
}

// ---------- Supabase байланысы ----------
const CFG = window.SENIM_CONFIG || {};
// Әкімші мен оқушы кірісі бөлек сақталады: бір браузерде екеуі араласпас үшін
const TOKEN_KEY = /admin(\.html)?$/.test(location.pathname) ? 'senim-admin-token' : 'senim-token';
function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} }

async function rpc(fn, args) {
  const url = (CFG.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = CFG.SUPABASE_KEY || '';
  if (!url || !key || url.includes('СІЗДІҢ')) throw new Error(t('e.config'));
  const headers = { 'Content-Type': 'application/json', apikey: key };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  let res;
  try { res = await fetch(url + '/rest/v1/rpc/' + fn, { method: 'POST', headers, body: JSON.stringify(args) }); }
  catch { throw new Error(t('e.network')); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.message || t('e.generic');
    const e = new Error(msg === 'unauthorized' ? t('e.auth') : trServer(msg));
    if (msg === 'unauthorized') { e.status = 401; setToken(null); }
    throw e;
  }
  if (data && data.error) throw new Error(trServer(data.error));
  return data;
}

// Беттер бұрынғы API жолдарын қолданады — оларды Supabase функцияларына аударамыз
async function api(path, body) {
  const tok = getToken();
  const m = path.match(/^\/api\/reports\/([0-9a-f-]+)\/(messages|status)$/);
  if (m) {
    if (m[2] === 'status') return rpc('senim_set_status', { p_token: tok, p_report: m[1], p_status: body.status });
    return body === undefined
      ? rpc('senim_get_messages', { p_token: tok, p_report: m[1] })
      : rpc('senim_send_message', { p_token: tok, p_report: m[1], p_text: body.text });
  }
  switch (path) {
    case '/api/register': {
      const d = await rpc('senim_register', { p_login: body.login, p_password: body.password });
      setToken(d.token); return d;
    }
    case '/api/login': {
      const d = await rpc('senim_login', { p_login: body.login, p_password: body.password, p_role: body.role || null });
      setToken(d.token); return d;
    }
    case '/api/logout':
      try { if (tok) await rpc('senim_logout', { p_token: tok }); } finally { setToken(null); }
      return { ok: true };
    case '/api/me':
      if (!tok) { const e = new Error(t('e.auth')); e.status = 401; throw e; }
      return rpc('senim_me', { p_token: tok });
    case '/api/password': return rpc('senim_change_password', { p_token: tok, p_old: body.old, p_new: body.new });
    case '/api/stats': return rpc('senim_stats', { p_token: tok });
    case '/api/reports':
      return body === undefined
        ? rpc('senim_list_reports', { p_token: tok })
        : rpc('senim_create_report', { p_token: tok, p_school: body.school, p_grade: body.grade, p_category: body.category, p_description: body.description, p_urgent: !!body.urgent });
  }
  throw new Error('Белгісіз сұрау');
}

function toast(text, kind = 'ok') {
  let box = document.querySelector('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = text;
  box.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.3s'; setTimeout(() => t.remove(), 300); }, 3200);
}

// Қауіпсіз элемент жасау (мәтін әрқашан textContent арқылы)
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // тек ішкі статикалық белгішелер үшін
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

// Аттары таңдалған тілге қарай алынады (i18n.js)
const CATS = {};
[['bullying', '😣'], ['cyber', '📱'], ['violence', '✋'], ['theft', '🎒'], ['extortion', '💰'], ['other', '❓']]
  .forEach(([k, e]) => { CATS[k] = { e, get t() { return t('cat.' + k); } }; });
const STATUS = {};
['new', 'review', 'resolved'].forEach(k => Object.defineProperty(STATUS, k, { get: () => t('st.' + k), enumerable: true }));

function fmtDate(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  const today = new Date();
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === today.toDateString()) return t('date.today') + ', ' + time;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${time}`;
}

// Тінтуірмен 3D қисаю
function enableTilt(root = document) {
  if (matchMedia('(hover: none)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('.tilt').forEach(el => {
    if (el.dataset.tiltOn) return; el.dataset.tiltOn = '1';
    const max = Number(el.dataset.tilt || 6);
    el.addEventListener('mousemove', e => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      el.style.transform = `perspective(900px) rotateY(${x * max}deg) rotateX(${-y * max}deg) translateZ(0)`;
    });
    el.addEventListener('mouseleave', () => { el.style.transform = ''; });
  });
}

// Фондағы шарлар тінтуірге аздап ереді (параллакс)
document.addEventListener('mousemove', e => {
  const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
  document.querySelectorAll('.bg-scene .orb').forEach((o, i) => {
    const k = (i + 1) * 12;
    o.style.translate = `${x * k}px ${y * k}px`;
  });
});

document.addEventListener('click', e => {
  if (e.target.closest('.theme-toggle')) toggleTheme();
  const eye = e.target.closest('.pw-eye');
  if (eye) { const i = eye.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; }
});
