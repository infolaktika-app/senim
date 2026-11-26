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

async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  let res;
  try { res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opt)); }
  catch { throw new Error('Байланыс жоқ. Интернетті тексеріңіз'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Қате орын алды'); e.status = res.status; throw e; }
  return data;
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

const CATS = {
  bullying: { e: '😣', t: 'Буллинг / қорлау' },
  cyber: { e: '📱', t: 'Кибербуллинг' },
  violence: { e: '✋', t: 'Төбелес / зорлық' },
  theft: { e: '🎒', t: 'Ұрлық' },
  extortion: { e: '💰', t: 'Ақша талап ету' },
  other: { e: '❓', t: 'Басқа' },
};
const STATUS = { new: 'Жаңа', review: 'Қаралуда', resolved: 'Қарастырылды' };

function fmtDate(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  const today = new Date();
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === today.toDateString()) return 'Бүгін, ' + time;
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
