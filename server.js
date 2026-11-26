// Senim — буллингке қарсы анонимді өтініш платформасы
// Сыртқы тәуелділіксіз: тек Node.js 18+ керек. Іске қосу: node server.js
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'senim2026';
const SESSION_DAYS = 14;
const SECURE_COOKIE = process.env.SECURE_COOKIE === '1';

// ---------- Деректер базасы (JSON файл) ----------
let db = { users: [], reports: [], messages: [], sessions: [] };

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  }
  if (!db.users.some(u => u.role === 'admin')) {
    db.users.push(makeUser(ADMIN_LOGIN, ADMIN_PASSWORD, 'admin'));
    console.log(`Әкімші аккаунты құрылды: логин "${ADMIN_LOGIN}". Құпия сөзді міндетті түрде ауыстырыңыз!`);
    saveDb();
  }
}

let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  }, 50);
}

// ---------- Көмекші функциялар ----------
const id = (n = 12) => crypto.randomBytes(n).toString('hex');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function checkPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

function makeUser(login, password, role) {
  const { salt, hash } = hashPassword(password);
  // Анонимді код: әкімші оқушыны тек осы кодпен көреді
  const alias = 'О-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  return { id: id(), login: login.toLowerCase(), salt, hash, role, alias, createdAt: Date.now() };
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, headers));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Логинге шабуылдан қорғау: 15 минутта 10 сәтсіз әрекет
const attempts = new Map();
function rateLimited(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter(t => now - t < 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= 10;
}
function noteFail(key) { (attempts.get(key) || attempts.set(key, []).get(key)).push(Date.now()); }

function createSession(res, user) {
  const token = id(32);
  db.sessions.push({ token, userId: user.id, expires: Date.now() + SESSION_DAYS * 864e5 });
  saveDb();
  const cookie = `senim_sid=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}` + (SECURE_COOKIE ? '; Secure' : '');
  return { 'Set-Cookie': cookie };
}

function currentUser(req) {
  const token = parseCookies(req).senim_sid;
  if (!token) return null;
  const s = db.sessions.find(x => x.token === token && x.expires > Date.now());
  return s ? db.users.find(u => u.id === s.userId) || null : null;
}

const CATEGORIES = ['bullying', 'cyber', 'violence', 'theft', 'extortion', 'other'];
const STATUSES = ['new', 'review', 'resolved'];

function reportView(r, forAdmin) {
  const author = db.users.find(u => u.id === r.userId);
  const msgs = db.messages.filter(m => m.reportId === r.id);
  const lastSeen = forAdmin ? r.adminSeenAt || 0 : r.studentSeenAt || 0;
  const unread = msgs.filter(m => m.createdAt > lastSeen && m.from !== (forAdmin ? 'admin' : 'student')).length;
  return {
    id: r.id, code: r.code, school: r.school, grade: r.grade, category: r.category,
    description: r.description, urgent: r.urgent, status: r.status,
    createdAt: r.createdAt, updatedAt: r.updatedAt,
    alias: author ? author.alias : '—',
    messageCount: msgs.length, unread,
  };
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const user = currentUser(req);
  const ip = req.socket.remoteAddress || '';

  // CSRF-тен қарапайым қорғау: JSON сұрау + SameSite cookie
  if (m === 'POST' && !(req.headers['content-type'] || '').includes('application/json')) {
    return send(res, 415, { error: 'JSON қажет' });
  }

  if (p === '/api/register' && m === 'POST') {
    const b = await readBody(req);
    const login = str(b.login, 32).toLowerCase();
    const password = typeof b.password === 'string' ? b.password : '';
    if (!/^[a-z0-9_.-]{3,32}$/.test(login)) return send(res, 400, { error: 'Логин 3–32 таңбадан тұруы керек: латын әріптері, сандар, _ . -' });
    if (password.length < 6 || password.length > 100) return send(res, 400, { error: 'Құпия сөз кемінде 6 таңба болуы керек' });
    if (db.users.some(u => u.login === login)) return send(res, 409, { error: 'Бұл логин бос емес, басқасын ойлап табыңыз' });
    if (rateLimited('reg:' + ip)) return send(res, 429, { error: 'Тым көп әрекет. Кейінірек көріңіз' });
    noteFail('reg:' + ip); // тіркелу санын да шектейміз
    const u = makeUser(login, password, 'student');
    db.users.push(u); saveDb();
    return send(res, 200, { ok: true, user: { login: u.login, alias: u.alias, role: u.role } }, createSession(res, u));
  }

  if (p === '/api/login' && m === 'POST') {
    const b = await readBody(req);
    const login = str(b.login, 32).toLowerCase();
    const key = 'login:' + ip + ':' + login;
    if (rateLimited(key)) return send(res, 429, { error: 'Тым көп сәтсіз әрекет. 15 минуттан кейін көріңіз' });
    const u = db.users.find(x => x.login === login);
    if (!u || typeof b.password !== 'string' || !checkPassword(b.password, u)) {
      noteFail(key);
      return send(res, 401, { error: 'Логин немесе құпия сөз қате' });
    }
    if (b.role && b.role !== u.role) { noteFail(key); return send(res, 403, { error: 'Бұл кабинетке кіру рұқсаты жоқ' }); }
    return send(res, 200, { ok: true, user: { login: u.login, alias: u.alias, role: u.role } }, createSession(res, u));
  }

  if (p === '/api/logout' && m === 'POST') {
    const token = parseCookies(req).senim_sid;
    db.sessions = db.sessions.filter(s => s.token !== token); saveDb();
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'senim_sid=; Path=/; Max-Age=0' });
  }

  if (p === '/api/me' && m === 'GET') {
    if (!user) return send(res, 401, { error: 'Кірмегенсіз' });
    return send(res, 200, { user: { login: user.login, alias: user.alias, role: user.role } });
  }

  if (!user) return send(res, 401, { error: 'Алдымен кіріңіз' });

  if (p === '/api/password' && m === 'POST') {
    const b = await readBody(req);
    if (typeof b.old !== 'string' || !checkPassword(b.old, user)) return send(res, 400, { error: 'Ескі құпия сөз қате' });
    if (typeof b.new !== 'string' || b.new.length < 6) return send(res, 400, { error: 'Жаңа құпия сөз кемінде 6 таңба' });
    Object.assign(user, hashPassword(b.new)); saveDb();
    return send(res, 200, { ok: true });
  }

  // --- Өтініштер ---
  if (p === '/api/reports' && m === 'POST') {
    if (user.role !== 'student') return send(res, 403, { error: 'Тек оқушылар өтініш жібере алады' });
    const b = await readBody(req);
    const school = str(b.school, 120), grade = str(b.grade, 20), description = str(b.description, 5000);
    const category = CATEGORIES.includes(b.category) ? b.category : 'other';
    if (!school || !grade || description.length < 10) return send(res, 400, { error: 'Мектепті, сыныпты толтырып, жағдайды кемінде 10 таңбамен сипаттаңыз' });
    const recent = db.reports.filter(r => r.userId === user.id && Date.now() - r.createdAt < 3600e3).length;
    if (recent >= 10) return send(res, 429, { error: 'Бір сағатта тым көп өтініш. Кейінірек жіберіңіз' });
    const r = {
      id: id(), code: 'S-' + String(db.reports.length + 1001), userId: user.id,
      school, grade, category, description, urgent: !!b.urgent, status: 'new',
      createdAt: Date.now(), updatedAt: Date.now(), studentSeenAt: Date.now(), adminSeenAt: 0,
    };
    db.reports.push(r); saveDb();
    return send(res, 200, { ok: true, report: reportView(r, false) });
  }

  if (p === '/api/reports' && m === 'GET') {
    const list = user.role === 'admin' ? db.reports : db.reports.filter(r => r.userId === user.id);
    return send(res, 200, { reports: list.slice().sort((a, b) => b.updatedAt - a.updatedAt).map(r => reportView(r, user.role === 'admin')) });
  }

  const rm = p.match(/^\/api\/reports\/([a-f0-9]+)(\/(status|messages))?$/);
  if (rm) {
    const r = db.reports.find(x => x.id === rm[1]);
    if (!r || (user.role !== 'admin' && r.userId !== user.id)) return send(res, 404, { error: 'Өтініш табылмады' });
    const sub = rm[3];

    if (sub === 'status' && m === 'POST') {
      if (user.role !== 'admin') return send(res, 403, { error: 'Рұқсат жоқ' });
      const b = await readBody(req);
      if (!STATUSES.includes(b.status)) return send(res, 400, { error: 'Қате мәртебе' });
      r.status = b.status; r.updatedAt = Date.now();
      const label = { new: 'Жаңа', review: 'Қаралуда', resolved: 'Қарастырылды — шара қолданылды' }[b.status];
      db.messages.push({ id: id(), reportId: r.id, from: 'system', text: `Өтініш мәртебесі өзгерді: ${label}`, createdAt: Date.now() });
      saveDb();
      return send(res, 200, { ok: true, report: reportView(r, true) });
    }

    if (sub === 'messages' && m === 'GET') {
      if (user.role === 'admin') r.adminSeenAt = Date.now(); else r.studentSeenAt = Date.now();
      saveDb();
      const msgs = db.messages.filter(x => x.reportId === r.id).map(x => ({ id: x.id, from: x.from, text: x.text, createdAt: x.createdAt }));
      return send(res, 200, { messages: msgs, report: reportView(r, user.role === 'admin') });
    }

    if (sub === 'messages' && m === 'POST') {
      const b = await readBody(req);
      const text = str(b.text, 3000);
      if (!text) return send(res, 400, { error: 'Хабарлама бос' });
      const from = user.role === 'admin' ? 'admin' : 'student';
      db.messages.push({ id: id(), reportId: r.id, from, text, createdAt: Date.now() });
      r.updatedAt = Date.now();
      if (from === 'admin') r.adminSeenAt = Date.now(); else r.studentSeenAt = Date.now();
      if (from === 'student' && r.status === 'resolved') r.status = 'review';
      saveDb();
      return send(res, 200, { ok: true });
    }
  }

  if (p === '/api/stats' && m === 'GET' && user.role === 'admin') {
    const c = s => db.reports.filter(r => r.status === s).length;
    return send(res, 200, {
      total: db.reports.length, new: c('new'), review: c('review'), resolved: c('resolved'),
      students: db.users.filter(u => u.role === 'student').length,
      urgent: db.reports.filter(r => r.urgent && r.status !== 'resolved').length,
    });
  }

  return send(res, 404, { error: 'Табылмады' });
}

// ---------- Статикалық файлдар ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') p = '/admin.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Табылмады'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'",
};

loadDb();
http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, e.message === 'too_large' ? 413 : 400, { error: 'Сұрау қате' });
  }
}).listen(PORT, () => console.log(`Senim іске қосылды: http://localhost:${PORT}  (әкімші: /admin)`));

// Ескі сессияларды тазалау
setInterval(() => { const n = Date.now(); db.sessions = db.sessions.filter(s => s.expires > n); saveDb(); }, 3600e3);
