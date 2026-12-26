const express = require('express');
const session = require('express-session');
const multer = require('multer');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Database ──────────────────────────────────────────────
const db = new Database('database.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    content     TEXT NOT NULL,
    image_path  TEXT,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS kommende (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    title        TEXT NOT NULL,
    date_text    TEXT NOT NULL,
    time_text    TEXT NOT NULL,
    location     TEXT NOT NULL,
    description  TEXT NOT NULL,
    form_url     TEXT NOT NULL,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS post_images (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id    INTEGER NOT NULL,
    image_path TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0
  );
`);

// Migrate existing image_path → post_images
{
  const postsToMigrate = db.prepare(
    "SELECT id, image_path FROM posts WHERE image_path IS NOT NULL AND image_path != ''"
  ).all();
  const checkImg = db.prepare('SELECT COUNT(*) as cnt FROM post_images WHERE post_id = ?');
  const insertImg = db.prepare('INSERT INTO post_images (post_id, image_path) VALUES (?, ?)');
  for (const p of postsToMigrate) {
    const { cnt } = checkImg.get(p.id);
    if (cnt === 0) insertImg.run(p.id, p.image_path);
  }
}

// ── Upcoming events (multi-row) ───────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS upcoming_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    date_text   TEXT NOT NULL,
    time_text   TEXT NOT NULL,
    location    TEXT NOT NULL,
    description TEXT NOT NULL,
    form_url    TEXT DEFAULT '',
    image_path  TEXT,
    sort_order  INTEGER DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Migrate old kommende single row → upcoming_events (once)
{
  const count = db.prepare('SELECT COUNT(*) as cnt FROM upcoming_events').get();
  if (count.cnt === 0) {
    try {
      const old = db.prepare('SELECT * FROM kommende WHERE id = 1').get();
      if (old) {
        db.prepare('INSERT INTO upcoming_events (title, date_text, time_text, location, description, form_url, image_path) VALUES (?,?,?,?,?,?,?)')
          .run(old.title, old.date_text, old.time_text, old.location, old.description, old.form_url || '', old.image_path || null);
      }
    } catch(e) {}
  }
}

// ── Seed static past events (once) ───────────────────────
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);`);
const alreadySeeded = db.prepare("SELECT value FROM settings WHERE key = 'static_posts_seeded'").get();
if (!alreadySeeded) {
  const insertPost = db.prepare('INSERT INTO posts (title, content, created_at) VALUES (?, ?, ?)');
  const insertImg  = db.prepare('INSERT INTO post_images (post_id, image_path) VALUES (?, ?)');
  const staticPosts = [
    {
      title: 'Kreative Bastelstunde mit den Kindern 🎨💞',
      content: 'Gemeinsam mit den Kindern haben wir eine kreative Bastelaktivität durchgeführt. Mit bunten Papieren, Stiften und viel Fantasie sind tolle kleine Kunstwerke entstanden. Die Kinder hatten grossen Spass beim Basteln, Austauschen und gemeinsamen Arbeiten. Es war eine schöne und lehrreiche Aktivität, die sowohl die Kreativität als auch den Zusammenhalt gestärkt hat.',
      image: '/images/kreative-bastelstunde.png',
      created_at: '2026-01-26 12:00:00'
    },
    {
      title: 'Gemeinsames Türkisches Frühstück am Sonntag 🎭🎪',
      content: 'Am Sonntag haben wir gemeinsam mit unseren Mitgliedern und Gästen aus verschiedenen Kulturen ein gemütliches türkisches Frühstück veranstaltet. In entspannter Atmosphäre konnten wir zusammen frühstücken, uns austauschen und neue Kontakte knüpfen. Es war ein schönes Beisammensein, das den interkulturellen Austausch gestärkt und allen viel Freude bereitet hat.',
      image: '/images/gemeinsmes-türkisches-frühstück.png',
      created_at: '2025-12-07 12:00:00'
    },
    {
      title: 'Lesewettbewerb für Kinder 📚🏆',
      content: 'Um unseren Kindern die Freude am Lesen näherzubringen und eine Lesegewohnheit zu fördern, haben wir einen Lesewettbewerb organisiert. Für verschiedene Altersgruppen wurden kleine Wettbewerbe durchgeführt, bei denen die Kinder ihr Wissen zeigen konnten. Die erfolgreichen Teilnehmer wurden mit kleinen Preisen belohnt. Es war eine motivierende und schöne Aktivität, die bei den Kindern großen Anklang gefunden hat.',
      image: '/images/Lesewettbewerb.png',
      created_at: '2025-07-12 12:00:00'
    },
    {
      title: 'Ramadan-Bayram-Fest im Spielplatz Schänis 🌙🎉',
      content: 'Am 29.03.2025 haben wir im Spielpark in Schänis gemeinsam mit Menschen aus verschiedenen Kulturen ein Ramadan-Bayram-Fest organisiert. In fröhlicher Atmosphäre wurde gefeiert, gespielt und Zeit miteinander verbracht. Es war ein schönes interkulturelles Treffen, das den Zusammenhalt und das gegenseitige Verständnis gestärkt hat.',
      image: '/images/Ramadan-Bayram-Fest im Spielplatz Schänis.png',
      created_at: '2025-03-29 12:00:00'
    },
    {
      title: 'Muttertagsüberraschung für unsere Mütter 💐',
      content: 'Zum Muttertag haben wir als Verein eine kleine Überraschungsveranstaltung organisiert. Unsere Kinder haben für ihre Mütter Gedichte vorgetragen und mit liebevoll vorbereiteten Programmpunkten für schöne Momente gesorgt. Es war ein herzliches und fröhliches Zusammensein, bei dem die Mütter im Mittelpunkt standen und gemeinsam unvergessliche Erinnerungen geschaffen wurden.',
      image: '/images/Muttertagsüberraschung für unsere Mütter.png',
      created_at: '2024-07-03 12:00:00'
    },
    {
      title: 'Interreligiöser Dialog und Iftar-Treffen',
      content: 'Kirchenvertreter und Mitglieder des Voralpensvereins trafen sich zum Iftar in der evangelischen Kirche Einsiedeln.',
      image: '/images/Interreligiöser Dialog und Iftar-Treffen.png',
      created_at: '2024-05-08 12:00:00'
    }
  ];
  for (const sp of staticPosts) {
    const r = insertPost.run(sp.title, sp.content, sp.created_at);
    insertImg.run(r.lastInsertRowid, sp.image);
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('static_posts_seeded', '1')").run();
}

// ── File upload ───────────────────────────────────────────
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, 'uploads'),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 7) + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Nur Bilder erlaubt'));
  }
});

// ── Middleware ────────────────────────────────────────────
// Credentials come from environment variables (never from the code / git)
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!ADMIN_PASS) console.warn('! ADMIN_PASS ist nicht gesetzt – Admin-Login ist deaktiviert.');
if (!process.env.SESSION_SECRET) console.warn('! SESSION_SECRET ist nicht gesetzt – Sitzungen enden bei jedem Neustart.');

app.set('trust proxy', 1);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 8 * 60 * 60 * 1000 }
}));

// Only serve what the website needs (NOT the project root: no server.js, database.db, package.json …)
['css', 'js', 'images'].forEach(d => app.use('/' + d, express.static(path.join(__dirname, d))));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
// Ankündigungen page was merged into Veranstaltungen (permanent redirect)
app.get('/ankuendigungen.html', (_req, res) => res.redirect(301, '/veranstaltungen.html'));
app.get('/:page.html', (req, res, next) => {
  const file = path.join(__dirname, req.params.page + '.html');
  if (/^[\w-]+$/.test(req.params.page) && fs.existsSync(file)) return res.sendFile(file);
  next();
});

const requireAuth = (req, res, next) => {
  if (req.session.isAdmin) return next();
  res.status(401).json({ error: 'Nicht autorisiert' });
};

// Only http(s) links are accepted (blocks javascript: etc.); empty is allowed
const cleanUrl = (v) => {
  v = (v || '').trim();
  if (!v) return '';
  try { const u = new URL(v); return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : null; }
  catch (_) { return null; }
};

// ── Auth routes ───────────────────────────────────────────
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const failures = new Map(); // ip -> { count, until }
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;

app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const f = failures.get(ip);
  if (f && f.count >= MAX_FAILS && Date.now() < f.until) {
    return res.status(429).json({ error: 'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.' });
  }
  const { username, password } = req.body;
  const ok = ADMIN_PASS &&
    crypto.timingSafeEqual(sha(username), sha(ADMIN_USER)) &&
    crypto.timingSafeEqual(sha(password), sha(ADMIN_PASS));
  if (ok) {
    failures.delete(ip);
    req.session.regenerate(() => {
      req.session.isAdmin = true;
      res.json({ success: true });
    });
  } else {
    const n = (f && Date.now() < f.until ? f.count : 0) + 1;
    failures.set(ip, { count: n, until: Date.now() + LOCK_MS });
    res.status(401).json({ error: 'Falsche Zugangsdaten' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/auth', (req, res) => {
  res.json({ isAdmin: !!req.session.isAdmin });
});

// ── Posts routes ──────────────────────────────────────────
const getPostImages = db.prepare('SELECT id, image_path FROM post_images WHERE post_id = ? ORDER BY sort_order, id');

app.get('/api/posts', (_req, res) => {
  moveFinishedEvents();
  const posts = db.prepare('SELECT * FROM posts ORDER BY created_at DESC').all();
  const result = posts.map(p => ({
    ...p,
    images: getPostImages.all(p.id).map(i => ({ id: i.id, path: i.image_path }))
  }));
  res.json(result);
});

app.post('/api/posts', requireAuth, upload.array('images', 20), (req, res) => {
  const { title, content, event_date } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'Titel und Inhalt sind Pflichtfelder' });
  }
  const created_at = event_date ? event_date + ' 12:00:00' : null;
  const result = created_at
    ? db.prepare('INSERT INTO posts (title, content, created_at) VALUES (?, ?, ?)').run(title, content, created_at)
    : db.prepare('INSERT INTO posts (title, content) VALUES (?, ?)').run(title, content);
  const postId = result.lastInsertRowid;
  if (req.files && req.files.length) {
    const insertImg = db.prepare('INSERT INTO post_images (post_id, image_path, sort_order) VALUES (?, ?, ?)');
    req.files.forEach((f, i) => insertImg.run(postId, `/uploads/${f.filename}`, i));
  }
  res.json({ success: true, id: postId });
});

app.put('/api/posts/:id', requireAuth, (req, res) => {
  const { title, content, event_date } = req.body;
  if (!title || !content) return res.status(400).json({ error: 'Pflichtfelder fehlen' });
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post nicht gefunden' });
  if (event_date) {
    db.prepare('UPDATE posts SET title=?, content=?, created_at=? WHERE id=?').run(title, content, event_date + ' 12:00:00', req.params.id);
  } else {
    db.prepare('UPDATE posts SET title=?, content=? WHERE id=?').run(title, content, req.params.id);
  }
  res.json({ success: true });
});

app.post('/api/posts/:id/images', requireAuth, upload.array('images', 20), (req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post nicht gefunden' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Keine Bilder' });
  const insertImg = db.prepare('INSERT INTO post_images (post_id, image_path) VALUES (?, ?)');
  req.files.forEach(f => insertImg.run(req.params.id, `/uploads/${f.filename}`));
  res.json({ success: true });
});

app.delete('/api/posts/:id/images/:imgId', requireAuth, (req, res) => {
  const img = db.prepare('SELECT * FROM post_images WHERE id = ? AND post_id = ?').get(req.params.imgId, req.params.id);
  if (!img) return res.status(404).json({ error: 'Bild nicht gefunden' });
  const filePath = '.' + img.image_path;
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.prepare('DELETE FROM post_images WHERE id = ?').run(req.params.imgId);
  res.json({ success: true });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post nicht gefunden' });
  const images = db.prepare('SELECT * FROM post_images WHERE post_id = ?').all(req.params.id);
  images.forEach(img => {
    const filePath = '.' + img.image_path;
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });
  if (post.image_path) {
    const filePath = '.' + post.image_path;
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  db.prepare('DELETE FROM post_images WHERE post_id = ?').run(req.params.id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── Upcoming events routes ────────────────────────────────
app.get('/api/upcoming', (_req, res) => {
  res.json(db.prepare('SELECT * FROM upcoming_events ORDER BY sort_order, created_at DESC').all());
});

app.post('/api/upcoming', requireAuth, upload.single('image'), (req, res) => {
  const { title, date_text, time_text, location, description, form_url } = req.body;
  const online_link = '';
  if (!title || !date_text || !time_text || !location || !description)
    return res.status(400).json({ error: 'Pflichtfelder fehlen' });
  const fu = cleanUrl(form_url), ol = cleanUrl(online_link);
  if (fu === null || ol === null) return res.status(400).json({ error: 'Bitte einen gültigen Link mit https:// angeben.' });
  const image_path = req.file ? `/uploads/${req.file.filename}` : null;
  const r = db.prepare('INSERT INTO upcoming_events (title, date_text, time_text, location, description, form_url, image_path) VALUES (?,?,?,?,?,?,?)')
    .run(title, date_text, time_text, location, description, fu, image_path);
  res.json({ success: true, id: r.lastInsertRowid });
});

app.put('/api/upcoming/:id', requireAuth, upload.single('image'), (req, res) => {
  const { title, date_text, time_text, location, description, form_url, remove_image } = req.body;
  const online_link = '';
  if (!title || !date_text || !time_text || !location || !description)
    return res.status(400).json({ error: 'Pflichtfelder fehlen' });
  const fu = cleanUrl(form_url), ol = cleanUrl(online_link);
  if (fu === null || ol === null) return res.status(400).json({ error: 'Bitte einen gültigen Link mit https:// angeben.' });
  const ev = db.prepare('SELECT * FROM upcoming_events WHERE id = ?').get(req.params.id);
  if (!ev) return res.status(404).json({ error: 'Nicht gefunden' });
  let image_path;
  if (req.file) {
    image_path = `/uploads/${req.file.filename}`;
  } else if (remove_image === '1') {
    if (ev.image_path) { const fp = '.' + ev.image_path; if (fs.existsSync(fp)) fs.unlinkSync(fp); }
    image_path = null;
  }
  if (image_path !== undefined) {
    db.prepare('UPDATE upcoming_events SET title=?,date_text=?,time_text=?,location=?,description=?,form_url=?,image_path=? WHERE id=?')
      .run(title, date_text, time_text, location, description, fu, image_path, req.params.id);
  } else {
    db.prepare('UPDATE upcoming_events SET title=?,date_text=?,time_text=?,location=?,description=?,form_url=? WHERE id=?')
      .run(title, date_text, time_text, location, description, fu, req.params.id);
  }
  res.json({ success: true });
});

app.delete('/api/upcoming/:id', requireAuth, (req, res) => {
  const ev = db.prepare('SELECT * FROM upcoming_events WHERE id = ?').get(req.params.id);
  if (!ev) return res.status(404).json({ error: 'Nicht gefunden' });
  if (ev.image_path) { const fp = '.' + ev.image_path; if (fs.existsSync(fp)) fs.unlinkSync(fp); }
  db.prepare('DELETE FROM upcoming_events WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── Announcements (Ankündigungen) ─────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS announcements (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    type         TEXT NOT NULL DEFAULT 'post',
    title        TEXT NOT NULL,
    content      TEXT NOT NULL,
    date_text    TEXT DEFAULT '',
    time_text    TEXT DEFAULT '',
    location     TEXT DEFAULT '',
    form_url     TEXT DEFAULT '',
    online_link  TEXT DEFAULT '',
    image_path   TEXT,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);
try { db.exec(`ALTER TABLE announcements ADD COLUMN online_link TEXT DEFAULT ''`); } catch(_) {}
try { db.exec(`ALTER TABLE announcements ADD COLUMN event_date TEXT DEFAULT ''`); } catch(_) {}

// Move events whose date has passed into Vergangene Veranstaltungen (posts).
function zurichNow() { return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Zurich' })); }
// An event is over on its date only after its start time (time_text like '16:00' or '17:00 Uhr').
function eventIsOver(ev, now) {
  const pad = n => String(n).padStart(2, '0');
  const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  if (ev.event_date < today) return true;
  if (ev.event_date > today) return false;
  const m = /(\d{1,2})[:.](\d{2})/.exec(ev.time_text || '');
  if (!m) return false;
  return now.getHours() * 60 + now.getMinutes() > parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}
function zurichToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Zurich' }); }
function moveFinishedEvents() {
  const today = zurichToday();
  const now = zurichNow();
  const rows = db.prepare("SELECT * FROM announcements WHERE type = 'event' AND event_date != '' AND event_date <= ?").all(today).filter(ev => eventIsOver(ev, now));
  if (!rows.length) return;
  const insPost = db.prepare('INSERT INTO posts (title, content, image_path, created_at) VALUES (?, ?, ?, ?)');
  const insImg = db.prepare('INSERT INTO post_images (post_id, image_path, sort_order) VALUES (?, ?, 0)');
  const del = db.prepare('DELETE FROM announcements WHERE id = ?');
  const tx = db.transaction((list) => {
    for (const r of list) {
      let text = r.content || '';
      if (r.time_text) text += '\n\nUhrzeit: ' + r.time_text;
      if (r.location) text += '\nOrt: ' + r.location;
      const pid = insPost.run(r.title, text, r.image_path || null, r.event_date + ' 12:00:00').lastInsertRowid;
      if (r.image_path) insImg.run(pid, r.image_path);
      del.run(r.id);
    }
  });
  tx(rows);
}
setInterval(moveFinishedEvents, 60 * 60 * 1000);

// Public: upcoming events only (today or later, Europe/Zurich)
app.get('/api/events/upcoming', (_req, res) => {
  moveFinishedEvents();
  const today = zurichToday();
  res.json(db.prepare(
    "SELECT id, title, content, time_text, location, form_url, online_link, image_path, event_date FROM announcements WHERE type = 'event' AND event_date != '' AND event_date >= ? ORDER BY event_date ASC, id ASC"
  ).all(today).filter(ev => !eventIsOver(ev, zurichNow())));
});

app.get('/api/announcements', (_req, res) => {
  res.json(db.prepare("SELECT * FROM announcements ORDER BY (event_date = '') ASC, event_date ASC, created_at DESC").all());
});

app.post('/api/announcements', requireAuth, upload.single('image'), (req, res) => {
  const { title, content, event_date, time_text, location, form_url, online_link } = req.body;
  if (!title || !content || !event_date) return res.status(400).json({ error: 'Bitte Titel, Datum und Beschreibung ausfüllen.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event_date)) return res.status(400).json({ error: 'Ungültiges Datum.' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Zurich' });
  if (event_date < today) return res.status(400).json({ error: 'Das Datum darf nicht in der Vergangenheit liegen.' });
  const fu = cleanUrl(form_url), ol = cleanUrl(online_link);
  if (fu === null || ol === null) return res.status(400).json({ error: 'Bitte einen gültigen Link mit https:// angeben.' });
  const image_path = req.file ? `/uploads/${req.file.filename}` : null;
  const r = db.prepare(
    "INSERT INTO announcements (type, title, content, date_text, time_text, location, form_url, online_link, image_path, event_date) VALUES ('event',?,?,'',?,?,?,?,?,?)"
  ).run(title, content, time_text || '', location || '', fu, ol, image_path, event_date);
  res.json({ success: true, id: r.lastInsertRowid });
});

function removeUploadFile(p) {
  if (p && p.startsWith('/uploads/')) { try { fs.unlinkSync(path.join(__dirname, 'uploads', path.basename(p))); } catch (_) {} }
}
app.put('/api/announcements/:id', requireAuth, upload.single('image'), (req, res) => {
  const { title, content, event_date, time_text, location, form_url, online_link, remove_image } = req.body;
  if (!title || !content || !event_date) return res.status(400).json({ error: 'Bitte Titel, Datum und Beschreibung ausfüllen.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event_date)) return res.status(400).json({ error: 'Ungültiges Datum.' });
  if (event_date < zurichToday()) return res.status(400).json({ error: 'Das Datum darf nicht in der Vergangenheit liegen.' });
  const fu = cleanUrl(form_url), ol = cleanUrl(online_link);
  if (fu === null || ol === null) return res.status(400).json({ error: 'Bitte einen gültigen Link mit https:// angeben.' });
  const item = db.prepare("SELECT * FROM announcements WHERE id = ? AND type = 'event'").get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  let image_path = item.image_path;
  if (req.file) { removeUploadFile(item.image_path); image_path = '/uploads/' + req.file.filename; }
  else if (remove_image === '1') { removeUploadFile(item.image_path); image_path = null; }
  db.prepare("UPDATE announcements SET title=?, content=?, event_date=?, time_text=?, location=?, form_url=?, online_link=?, image_path=? WHERE id=? AND type = 'event'")
    .run(title, content, event_date, time_text || '', location || '', fu, ol, image_path, req.params.id);
  res.json({ success: true });
});
app.delete('/api/announcements/:id', requireAuth, (req, res) => {
  const item = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  if (item.image_path) { const fp = '.' + item.image_path; if (fs.existsSync(fp)) fs.unlinkSync(fp); }
  db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── Contact messages (Kontakt / Kurse forms) ─────────────
db.exec(`CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT DEFAULT '',
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  kurs TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);`);
const contactHits = new Map(); // ip -> { n, t }
app.post('/api/contact', (req, res) => {
  const now = Date.now();
  const h = contactHits.get(req.ip) || { n: 0, t: now };
  if (now - h.t > 60 * 60 * 1000) { h.n = 0; h.t = now; }
  if (h.n >= 5) return res.status(429).json({ error: 'Zu viele Nachrichten. Bitte später erneut versuchen.' });
  h.n++; contactHits.set(req.ip, h);
  const name = String(req.body.name || '').trim().slice(0, 200);
  const email = String(req.body.email || '').trim().slice(0, 200);
  const message = String(req.body.message || '').trim().slice(0, 5000);
  const kurs = String(req.body.kurs || '').slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message)
    return res.status(400).json({ error: 'Bitte gültige E-Mail-Adresse und Nachricht angeben.' });
  db.prepare('INSERT INTO contact_messages (name, email, message, kurs) VALUES (?, ?, ?, ?)').run(name, email, message, kurs);
  res.json({ success: true });
});
app.get('/api/contact', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC').all());
});
app.delete('/api/contact/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM contact_messages WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── Annual reports (PDF) ──────────────────────────────────
db.exec("CREATE TABLE IF NOT EXISTS annual_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, title TEXT DEFAULT '', file_path TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
const uploadPdf = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Nur PDF-Dateien erlaubt'));
  }
});
function cleanYear(v) { const y = parseInt(v, 10); return (y >= 2000 && y <= 2100) ? y : null; }
app.get('/api/reports', (_req, res) => {
  res.json(db.prepare('SELECT id, year, title, file_path FROM annual_reports ORDER BY year DESC, id DESC').all());
});
app.post('/api/reports', requireAuth, uploadPdf.single('pdf'), (req, res) => {
  const year = cleanYear(req.body.year);
  if (!year) return res.status(400).json({ error: 'Bitte ein gültiges Jahr angeben (2000–2100).' });
  if (!req.file) return res.status(400).json({ error: 'Bitte eine PDF-Datei auswählen.' });
  const title = String(req.body.title || '').trim().slice(0, 200);
  db.prepare('INSERT INTO annual_reports (year, title, file_path) VALUES (?, ?, ?)').run(year, title, '/uploads/' + req.file.filename);
  res.json({ success: true });
});
app.put('/api/reports/:id', requireAuth, uploadPdf.single('pdf'), (req, res) => {
  const item = db.prepare('SELECT * FROM annual_reports WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const year = cleanYear(req.body.year);
  if (!year) return res.status(400).json({ error: 'Bitte ein gültiges Jahr angeben (2000–2100).' });
  const title = String(req.body.title || '').trim().slice(0, 200);
  let file = item.file_path;
  if (req.file) { removeUploadFile(item.file_path); file = '/uploads/' + req.file.filename; }
  db.prepare('UPDATE annual_reports SET year=?, title=?, file_path=? WHERE id=?').run(year, title, file, req.params.id);
  res.json({ success: true });
});
app.delete('/api/reports/:id', requireAuth, (req, res) => {
  const item = db.prepare('SELECT file_path FROM annual_reports WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM annual_reports WHERE id = ?').run(req.params.id);
  if (item) removeUploadFile(item.file_path);
  res.json({ success: true });
});

// ── Team members (Über uns) ───────────────────────────────
try { db.exec("ALTER TABLE team_members ADD COLUMN bio TEXT DEFAULT ''"); } catch (_) {}
db.exec("CREATE TABLE IF NOT EXISTS team_members (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL, last_name TEXT NOT NULL, profession TEXT DEFAULT '', gender TEXT DEFAULT 'w', photo_path TEXT, sort_order INTEGER DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
app.get('/api/team', (_req, res) => {
  res.json(db.prepare('SELECT id, first_name, last_name, profession, gender, photo_path, bio FROM team_members ORDER BY sort_order ASC, id ASC').all());
});
app.post('/api/team', requireAuth, upload.single('photo'), (req, res) => {
  const first = String(req.body.first_name || '').trim().slice(0, 100);
  const last = String(req.body.last_name || '').trim().slice(0, 100);
  const prof = String(req.body.profession || '').trim().slice(0, 150);
  const gender = req.body.gender === 'm' ? 'm' : 'w';
  if (!first || !last) return res.status(400).json({ error: 'Bitte Vorname und Nachname angeben.' });
  const bio = String(req.body.bio || '').trim().slice(0, 1000);
  const photo = req.file ? '/uploads/' + req.file.filename : null;
  const r = db.prepare("INSERT INTO team_members (first_name, last_name, profession, gender, photo_path, bio, sort_order) VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM team_members))").run(first, last, prof, gender, photo, bio);
  res.json({ success: true, id: r.lastInsertRowid });
});
app.put('/api/team/:id', requireAuth, upload.single('photo'), (req, res) => {
  const item = db.prepare('SELECT * FROM team_members WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const first = String(req.body.first_name || '').trim().slice(0, 100);
  const last = String(req.body.last_name || '').trim().slice(0, 100);
  const prof = String(req.body.profession || '').trim().slice(0, 150);
  const gender = req.body.gender === 'm' ? 'm' : 'w';
  if (!first || !last) return res.status(400).json({ error: 'Bitte Vorname und Nachname angeben.' });
  let photo = item.photo_path;
  if (req.file) { removeUploadFile(item.photo_path); photo = '/uploads/' + req.file.filename; }
  else if (req.body.remove_photo === '1') { removeUploadFile(item.photo_path); photo = null; }
  const bio = String(req.body.bio || '').trim().slice(0, 1000);
  db.prepare('UPDATE team_members SET first_name=?, last_name=?, profession=?, gender=?, photo_path=?, bio=? WHERE id=?').run(first, last, prof, gender, photo, bio, req.params.id);
  res.json({ success: true });
});
app.delete('/api/team/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT photo_path FROM team_members WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM team_members WHERE id = ?').run(req.params.id);
  if (row && row.photo_path && row.photo_path.startsWith('/uploads/')) {
    try { fs.unlinkSync(path.join(__dirname, 'uploads', path.basename(row.photo_path))); } catch (_) {}
  }
  res.json({ success: true });
});

// ── Error handler: always answer with JSON + readable reason ──
app.use((err, _req, res, _next) => {
  console.error('Request error:', err.message);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : (err.status || 400);
  const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Das Foto ist zu gross (max. 15 MB).'
    : (err.message || 'Unbekannter Fehler auf dem Server.');
  res.status(status).json({ error: msg });
});

// ── Start ─────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✓ Server läuft auf http://localhost:${PORT}`);
  console.log(`✓ Admin-Panel: http://localhost:${PORT}/admin.html`);
});
