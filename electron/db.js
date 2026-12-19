'use strict';
// Слой данных MY UNIVERSE: SQLite (встроенный node:sqlite), миграции, FTS5, сервисы.
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createStats } = require('./stats');

const CATEGORIES = [
  { id: 'movie',   name: 'Фильмы',      single: 'Фильм',      creator: 'Режиссёр' },
  { id: 'series',  name: 'Сериалы',     single: 'Сериал',     creator: 'Создатель' },
  { id: 'anime',   name: 'Аниме',       single: 'Аниме',      creator: 'Студия' },
  { id: 'cartoon', name: 'Мультфильмы', single: 'Мультфильм', creator: 'Студия' },
  { id: 'game',    name: 'Игры',        single: 'Игра',       creator: 'Разработчик' },
  { id: 'book',    name: 'Книги',       single: 'Книга',      creator: 'Автор' },
];
const CAT_IDS = CATEGORIES.map(c => c.id);

const LABELS = {
  video: { planned: 'Хочу посмотреть', active: 'В процессе', done: 'Просмотрено', on_hold: 'Отложено', dropped: 'Брошено' },
  game:  { planned: 'Хочу сыграть', active: 'Играю', done: 'Пройдена', full: '100%', on_hold: 'Отложена', dropped: 'Заброшена' },
  book:  { planned: 'Хочу прочитать', active: 'Читаю', done: 'Прочитана', on_hold: 'Отложена', dropped: 'Брошена' },
};
const kindOf = c => (c === 'game' ? 'game' : c === 'book' ? 'book' : 'video');
const statusesFor = c => Object.entries(LABELS[kindOf(c)]).map(([id, label]) => ({ id, label }));
// Типы событий календаря. group: plan — запланированное, premiere — премьера, personal — личное.
// category — раздел библиотеки, с которым событие связано по смыслу (null — любой / не связано).
const CAL_KINDS = [
  { id: 'movie',    label: 'Просмотр фильма',      group: 'plan',     category: 'movie' },
  { id: 'series',   label: 'Просмотр сериала',     group: 'plan',     category: 'series' },
  { id: 'anime',    label: 'Просмотр аниме',       group: 'plan',     category: 'anime' },
  { id: 'cartoon',  label: 'Просмотр мультфильма', group: 'plan',     category: 'cartoon' },
  { id: 'game',     label: 'Прохождение игры',     group: 'plan',     category: 'game' },
  { id: 'book',     label: 'Чтение книги',         group: 'plan',     category: 'book' },
  { id: 'premiere', label: 'Премьера',             group: 'premiere', category: null },
  { id: 'personal', label: 'Личное событие',       group: 'personal', category: null },
];
const CAL_GROUPS = ['plan', 'premiere', 'personal'];
const calKind = id => CAL_KINDS.find(k => k.id === id);

const ALL_STATUSES = ['planned', 'active', 'done', 'full', 'on_hold', 'dropped'];

const MIGRATIONS = [`
CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER NOT NULL);
CREATE TABLE media_items (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL,
  original_title TEXT,
  description TEXT,
  release_year INTEGER,
  creator TEXT,
  country TEXT,
  cover_path TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','done','full','on_hold','dropped')),
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_media_category ON media_items(category);
CREATE INDEX idx_media_title ON media_items(title);
CREATE INDEX idx_media_year ON media_items(release_year);
CREATE INDEX idx_media_status ON media_items(status);
CREATE INDEX idx_media_created ON media_items(created_at);
CREATE TABLE genres (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE media_genres (
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  genre_id INTEGER NOT NULL REFERENCES genres(id),
  PRIMARY KEY (media_id, genre_id)
);
CREATE TABLE personal_ratings (
  media_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
  value REAL NOT NULL CHECK (value >= 0.5 AND value <= 10),
  updated_at TEXT NOT NULL
);
CREATE TABLE external_ratings (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  value REAL NOT NULL CHECK (value >= 0),
  scale_max REAL NOT NULL CHECK (scale_max > 0),
  vote_count INTEGER,
  source_url TEXT,
  origin TEXT NOT NULL DEFAULT 'manual',
  fetched_at TEXT NOT NULL,
  UNIQUE (media_id, source)
);
CREATE TABLE status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE TABLE activity_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_created ON activity_events(created_at);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE VIRTUAL TABLE media_fts USING fts5(title, original_title, description, creator, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER media_ai AFTER INSERT ON media_items BEGIN
  INSERT INTO media_fts(rowid, title, original_title, description, creator)
  VALUES (new.seq, new.title, coalesce(new.original_title,''), coalesce(new.description,''), coalesce(new.creator,''));
END;
CREATE TRIGGER media_ad AFTER DELETE ON media_items BEGIN
  DELETE FROM media_fts WHERE rowid = old.seq;
END;
CREATE TRIGGER media_au AFTER UPDATE ON media_items BEGIN
  DELETE FROM media_fts WHERE rowid = old.seq;
  INSERT INTO media_fts(rowid, title, original_title, description, creator)
  VALUES (new.seq, new.title, coalesce(new.original_title,''), coalesce(new.description,''), coalesce(new.creator,''));
END;
`, `
ALTER TABLE media_items ADD COLUMN tmdb_id INTEGER;
ALTER TABLE media_items ADD COLUMN tmdb_type TEXT CHECK (tmdb_type IN ('movie','tv'));
CREATE UNIQUE INDEX idx_media_tmdb ON media_items(tmdb_type, tmdb_id) WHERE tmdb_id IS NOT NULL;
`, `
CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('movie','series','anime','cartoon','game','book','premiere','personal')),
  title TEXT NOT NULL,
  title_auto INTEGER NOT NULL DEFAULT 0 CHECK (title_auto IN (0,1)),
  event_date TEXT NOT NULL CHECK (event_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  description TEXT,
  media_id TEXT REFERENCES media_items(id) ON DELETE SET NULL,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  done_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_cal_date ON calendar_events(event_date);
CREATE INDEX idx_cal_media ON calendar_events(media_id);
` , `
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  cover_path TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_collections_updated ON collections(updated_at);
CREATE TABLE collection_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, media_id)
);
CREATE INDEX idx_collection_items_media ON collection_items(media_id);
`,
`
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  note_type TEXT NOT NULL DEFAULT 'opinion' CHECK(note_type IN ('opinion','review','thought')),
  tags TEXT NOT NULL DEFAULT '[]',
  media_id TEXT REFERENCES media_items(id) ON DELETE SET NULL,
  is_spoiler INTEGER NOT NULL DEFAULT 0 CHECK(is_spoiler IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notes_updated ON notes(updated_at);
CREATE INDEX idx_notes_media ON notes(media_id);
`];

function migrate(db) {
  let v = db.prepare('PRAGMA user_version').get().user_version;
  for (; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      if (v === 0) {
        const ins = db.prepare('INSERT INTO categories(id, name, sort_order) VALUES (?,?,?)');
        CATEGORIES.forEach((c, i) => ins.run(c.id, c.name, i + 1));
      }
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
}

const str = (v, max) => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new Error('Слишком длинное значение (максимум ' + max + ' символов)');
  return s;
};
const checkRating = v => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.5 || n > 10 || Math.round(n * 2) !== n * 2)
    throw new Error('Личная оценка — от 0,5 до 10 с шагом 0,5');
  return n;
};
const ftsQuery = q => {
  const t = String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8);
  return t.length ? t.map(x => `"${x}"*`).join(' ') : null;
};

function createServices({ dbPath, coversDir }) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  const now = () => new Date().toISOString();
  const tx = fn => (...a) => {
    db.exec('BEGIN');
    try { const r = fn(...a); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  const event = (mediaId, type, detail = null) =>
    db.prepare('INSERT INTO activity_events(media_id,type,detail,created_at) VALUES (?,?,?,?)').run(mediaId, type, detail, now());
  const row = id => db.prepare('SELECT * FROM media_items WHERE id = ?').get(id);
  const mustRow = id => { const r = row(id); if (!r) throw new Error('Запись не найдена'); return r; };

  const LIST_SQL = `SELECT m.*, pr.value AS rating,
    (SELECT group_concat(g.name, ', ') FROM media_genres mg JOIN genres g ON g.id = mg.genre_id WHERE mg.media_id = m.id) AS genres
    FROM media_items m LEFT JOIN personal_ratings pr ON pr.media_id = m.id`;

  function clean(input) {
    const title = str(input.title, 200);
    if (!title) throw new Error('Укажите название');
    let year = input.release_year;
    if (year === '' || year == null) year = null;
    else {
      year = Number(year);
      if (!Number.isInteger(year) || year < 1800 || year > 2100) throw new Error('Год должен быть от 1800 до 2100');
    }
    const raw = Array.isArray(input.genres) ? input.genres : String(input.genres ?? '').split(/[,;]/);
    const genres = [...new Set(raw.map(s => String(s).trim()).filter(Boolean))].slice(0, 8);
    genres.forEach(g => { if (g.length > 40) throw new Error('Слишком длинное название жанра'); });
    let cover = input.cover_path ? String(input.cover_path) : null;
    if (cover && path.basename(cover) !== cover) throw new Error('Некорректный путь обложки');
    return {
      title, release_year: year, genres, cover_path: cover,
      original_title: str(input.original_title, 200),
      description: str(input.description, 4000),
      creator: str(input.creator, 200),
      country: str(input.country, 100),
    };
  }
  function setGenres(id, list) {
    db.prepare('DELETE FROM media_genres WHERE media_id = ?').run(id);
    for (const name of list) {
      db.prepare('INSERT OR IGNORE INTO genres(name) VALUES (?)').run(name);
      const g = db.prepare('SELECT id FROM genres WHERE name = ?').get(name);
      db.prepare('INSERT OR IGNORE INTO media_genres(media_id, genre_id) VALUES (?,?)').run(id, g.id);
    }
  }
  function removeCover(file) {
    if (!file || !coversDir) return;
    try { fs.unlinkSync(path.join(coversDir, path.basename(file))); } catch { /* файла уже нет */ }
  }
  const allowedStatus = (category, status) => {
    if (!ALL_STATUSES.includes(status) || !LABELS[kindOf(category)][status]) throw new Error('Недопустимый статус для этого раздела');
    return status;
  };

  function get(id) {
    const m = db.prepare(`${LIST_SQL} WHERE m.id = ?`).get(id);
    if (!m) return null;
    m.genres = m.genres ? m.genres.split(', ') : [];
    m.external = db.prepare('SELECT * FROM external_ratings WHERE media_id = ? ORDER BY source').all(id);
    return m;
  }

  // Ядро создания записи. Не открывает транзакцию сам — её держит вызывающий.
  // ext (tmdb_id/tmdb_type) приходит только из внутренних сервисов, не из интерфейса.
  const createInner = (input, ext = {}) => {
    const category = input.category;
    if (!CAT_IDS.includes(category)) throw new Error('Неизвестный раздел');
    const d = clean(input);
    const status = allowedStatus(category, input.status || 'planned');
    const rating = input.rating == null || input.rating === '' ? null : checkRating(input.rating);
    const id = crypto.randomUUID(), t = now();
    db.prepare(`INSERT INTO media_items(id,category,title,original_title,description,release_year,creator,country,cover_path,status,tmdb_id,tmdb_type,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, category, d.title, d.original_title, d.description, d.release_year, d.creator, d.country, d.cover_path, status,
      ext.tmdb_id ?? null, ext.tmdb_type ?? null, t, t);
    setGenres(id, d.genres);
    db.prepare('INSERT INTO status_history(media_id,status,changed_at) VALUES (?,?,?)').run(id, status, t);
    event(id, 'added');
    if (input.is_favorite) db.prepare('UPDATE media_items SET is_favorite = 1 WHERE id = ?').run(id);
    if (rating != null) {
      db.prepare('INSERT INTO personal_ratings(media_id,value,updated_at) VALUES (?,?,?)').run(id, rating, t);
      event(id, 'rating', String(rating));
    }
    return get(id);
  };
  const create = tx(input => createInner(input));

  const update = tx((id, input) => {
    const cur = mustRow(id);
    const d = clean(input);
    db.prepare(`UPDATE media_items SET title=?, original_title=?, description=?, release_year=?, creator=?, country=?, cover_path=?, updated_at=? WHERE id=?`)
      .run(d.title, d.original_title, d.description, d.release_year, d.creator, d.country, d.cover_path, now(), id);
    setGenres(id, d.genres);
    if (cur.cover_path && cur.cover_path !== d.cover_path) removeCover(cur.cover_path);
    return get(id);
  });

  const remove = tx(id => {
    const cur = mustRow(id);
    db.prepare('DELETE FROM media_items WHERE id = ?').run(id);
    removeCover(cur.cover_path);
    return true;
  });

  const setStatus = tx((id, status) => {
    const cur = mustRow(id);
    allowedStatus(cur.category, status);
    if (cur.status === status) return get(id);
    db.prepare('UPDATE media_items SET status=?, updated_at=? WHERE id=?').run(status, now(), id);
    db.prepare('INSERT INTO status_history(media_id,status,changed_at) VALUES (?,?,?)').run(id, status, now());
    event(id, 'status', status);
    return get(id);
  });

  const setFavorite = tx((id, fav) => {
    mustRow(id);
    db.prepare('UPDATE media_items SET is_favorite=?, updated_at=? WHERE id=?').run(fav ? 1 : 0, now(), id);
    return get(id);
  });

  const setRating = tx((id, value) => {
    mustRow(id);
    if (value == null || value === '') {
      db.prepare('DELETE FROM personal_ratings WHERE media_id = ?').run(id);
      event(id, 'rating_cleared');
    } else {
      const v = checkRating(value);
      db.prepare(`INSERT INTO personal_ratings(media_id,value,updated_at) VALUES (?,?,?)
        ON CONFLICT(media_id) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(id, v, now());
      event(id, 'rating', String(v));
    }
    return get(id);
  });

  const saveExternalRatingInner = (id, input, origin) => {
    mustRow(id);
    const source = str(input.source, 40);
    if (!source) throw new Error('Укажите источник оценки');
    const value = Number(input.value), scale = Number(input.scale_max ?? 10);
    if (!Number.isFinite(scale) || scale <= 0 || scale > 1000) throw new Error('Некорректная шкала');
    if (!Number.isFinite(value) || value < 0 || value > scale) throw new Error('Значение должно быть от 0 до максимума шкалы');
    let votes = input.vote_count;
    if (votes === '' || votes == null) votes = null;
    else { votes = Number(votes); if (!Number.isInteger(votes) || votes < 0) throw new Error('Число голосов — целое неотрицательное'); }
    const url = str(input.source_url, 500);
    if (url && !/^https?:\/\//i.test(url)) throw new Error('Ссылка должна начинаться с http:// или https://');
    db.prepare(`INSERT INTO external_ratings(id,media_id,source,value,scale_max,vote_count,source_url,origin,fetched_at)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(media_id,source) DO UPDATE SET value=excluded.value, scale_max=excluded.scale_max,
        vote_count=excluded.vote_count, source_url=excluded.source_url, origin=excluded.origin, fetched_at=excluded.fetched_at`)
      .run(crypto.randomUUID(), id, source, value, scale, votes, url, origin, now());
    event(id, 'ext_rating', `${source}: ${value}/${scale}`);
    return get(id);
  };
  // Из интерфейса оценка всегда «manual»; origin «tmdb» ставят только внутренние сервисы.
  const saveExternalRating = tx((id, input) => saveExternalRatingInner(id, input, 'manual'));

  const removeExternalRating = tx(ratingId => {
    const r = db.prepare('SELECT media_id FROM external_ratings WHERE id = ?').get(ratingId);
    if (!r) throw new Error('Оценка не найдена');
    db.prepare('DELETE FROM external_ratings WHERE id = ?').run(ratingId);
    return get(r.media_id);
  });

  function list(opts = {}) {
    const where = [], args = [];
    if (opts.category) { where.push('m.category = ?'); args.push(opts.category); }
    if (opts.status && opts.status !== 'all') { where.push('m.status = ?'); args.push(opts.status); }
    if (opts.favorite) where.push('m.is_favorite = 1');
    if (opts.q) {
      const fq = ftsQuery(opts.q);
      if (!fq) return [];
      where.push('m.seq IN (SELECT rowid FROM media_fts WHERE media_fts MATCH ?)'); args.push(fq);
    }
    const order = {
      added: 'm.created_at DESC, m.seq DESC',
      year: 'm.release_year IS NULL, m.release_year DESC',
      rating: 'pr.value IS NULL, pr.value DESC',
      title: 'm.seq',
    }[opts.sort] || 'm.created_at DESC, m.seq DESC';
    const limit = Math.min(Math.max(Number(opts.limit) || 500, 1), 2000);
    let rows = db.prepare(`${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`).all(...args);
    if (opts.sort === 'title') rows.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    return rows;
  }

  const search = q => list({ q, limit: 8 });

  function statusCounts(category) {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM media_items WHERE category = ? GROUP BY status').all(category);
    const out = { all: 0 };
    rows.forEach(r => { out[r.status] = r.n; out.all += r.n; });
    return out;
  }

  function home() {
    const counts = Object.fromEntries(CAT_IDS.map(c => [c, 0]));
    db.prepare('SELECT category, COUNT(*) AS n FROM media_items GROUP BY category').all().forEach(r => { counts[r.category] = r.n; });
    const activity = db.prepare(`SELECT e.type, e.detail, e.created_at, m.id AS media_id, m.title, m.category
      FROM activity_events e JOIN media_items m ON m.id = e.media_id ORDER BY e.id DESC LIMIT 8`).all();
    return { counts, recent: list({ sort: 'added', limit: 12 }), favorites: list({ favorite: true, sort: 'added', limit: 12 }), activity };
  }

  const history = id => db.prepare('SELECT type, detail, created_at FROM activity_events WHERE media_id = ? ORDER BY id DESC LIMIT 200').all(id);

  function importCover(srcPath) {
    const ext = path.extname(srcPath).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.mov'].includes(ext)) throw new Error('Поддерживаются PNG, JPG, WEBP, GIF, MP4, WEBM и MOV');
    if (fs.statSync(srcPath).size > 100 * 1024 * 1024) throw new Error('Файл больше 100 МБ');
    fs.mkdirSync(coversDir, { recursive: true });
    const name = crypto.randomUUID() + ext;
    fs.copyFileSync(srcPath, path.join(coversDir, name));
    return name;
  }

  // ---- Каталог (TMDB): внутренние сервисы, в IPC-белый список не входят ----
  const tmdbOwned = (type, tmdbId) => {
    const r = db.prepare('SELECT id FROM media_items WHERE tmdb_type = ? AND tmdb_id = ?').get(type, tmdbId);
    return r ? r.id : null;
  };
  const createFromCatalog = tx((input, tmdb, rating) => {
    if (!['movie', 'tv'].includes(tmdb.tmdb_type) || !Number.isInteger(tmdb.tmdb_id) || tmdb.tmdb_id <= 0)
      throw new Error('Некорректный идентификатор TMDB');
    const dup = tmdbOwned(tmdb.tmdb_type, tmdb.tmdb_id);
    if (dup) { const e = new Error('Это произведение уже есть в коллекции'); e.existingId = dup; throw e; }
    const m = createInner(input, tmdb);
    if (rating) saveExternalRatingInner(m.id, rating, 'tmdb');
    return get(m.id);
  });
  function saveCoverBuffer(buf, ext) {
    ext = String(ext || '').toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.mov'].includes(ext)) throw new Error('Неподдерживаемый формат медиа');
    if (!buf || !buf.length || buf.length > 100 * 1024 * 1024) throw new Error('Некорректный размер файла');
    fs.mkdirSync(coversDir, { recursive: true });
    const name = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(coversDir, name), buf);
    return name;
  }
  const getSetting = key => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) || {}).value ?? null;
  const setSetting = (key, value) => {
    if (value == null) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    else db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
  };
  const SETTINGS_DEFAULTS = {
    theme: 'dark', accent: 'teal', density: 'comfortable', startPage: 'home', confirmDelete: '1', animations: '1',
    nickname: 'Исследователь миров', avatar: '', profileShowcase: '', appBg: '#061316', panelBg: '#0B2024', cardBg: '#102A30',
    textColor: '#EAF5F4', gradientStart: '#071d22', gradientEnd: '#0d4650', background: '', backgroundMode: 'cover',
    homeBanner: '', banner_movie: '', banner_series: '', banner_anime: '', banner_cartoon: '', banner_game: '', banner_book: '',
  };
  const settingsGet = () => ({ ...SETTINGS_DEFAULTS, ...Object.fromEntries(Object.keys(SETTINGS_DEFAULTS).map(k => [k, getSetting('pref_' + k) ?? SETTINGS_DEFAULTS[k]])) });
  const settingsSave = input => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Некорректные настройки');
    const allowed = {
      theme: ['dark', 'light'], accent: ['teal', 'blue', 'violet', 'orange'],
      density: ['comfortable', 'compact'], startPage: ['home', 'calendar', 'stats', 'notes'],
      confirmDelete: ['0', '1'], animations: ['0', '1'], backgroundMode: ['cover', 'repeat'],
    };
    const colorKeys = ['appBg','panelBg','cardBg','textColor','gradientStart','gradientEnd'];
    const fileKeys = ['avatar','background','homeBanner','banner_movie','banner_series','banner_anime','banner_cartoon','banner_game','banner_book'];
    for (const [key, values] of Object.entries(allowed)) if (Object.hasOwn(input, key)) {
      const value = String(input[key]);
      if (!values.includes(value)) throw new Error('Недопустимое значение настройки: ' + key);
      setSetting('pref_' + key, value);
    }
    for (const key of colorKeys) if (Object.hasOwn(input, key)) {
      const value = String(input[key]);
      if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('Некорректный цвет: ' + key);
      setSetting('pref_' + key, value);
    }
    for (const key of ['nickname']) if (Object.hasOwn(input, key)) {
      const value = String(input[key]).trim().slice(0, 40);
      if (!value) throw new Error('Ник не может быть пустым');
      setSetting('pref_' + key, value);
    }
    if (Object.hasOwn(input, 'profileShowcase')) {
      const value = String(input.profileShowcase || '');
      const allowedAchievements = new Set(['first', 'collector10', 'explorer50', 'curator']);
      const ids = value ? value.split(',') : [];
      if (ids.some(id => !allowedAchievements.has(id)) || new Set(ids).size !== ids.length)
        throw new Error('Некорректный список достижений профиля');
      setSetting('pref_profileShowcase', ids.join(','));
    }
    for (const key of fileKeys) if (Object.hasOwn(input, key)) {
      const value = String(input[key] || '');
      if (value && !/^[\w-]+\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(value)) throw new Error('Некорректный файл настройки: ' + key);
      setSetting('pref_' + key, value);
    }
    return settingsGet();
  };


  // ---- Календарь ----
  // Событие ссылается на запись библиотеки по media_id и никогда не создаёт и не меняет саму запись.
  // При удалении произведения связь обнуляется (ON DELETE SET NULL), событие остаётся.
  const CAL_SQL = `SELECT e.id, e.kind, e.event_date, e.description, e.media_id, e.done, e.done_at, e.title_auto, e.created_at, e.updated_at,
      CASE WHEN e.title_auto = 1 AND m.id IS NOT NULL THEN m.title ELSE e.title END AS title,
      m.category AS media_category, m.cover_path AS media_cover, m.release_year AS media_year, m.title AS media_title
    FROM calendar_events e LEFT JOIN media_items m ON m.id = e.media_id`;
  const calDecorate = r => {
    const k = calKind(r.kind);
    return { ...r, done: !!r.done, title_auto: !!r.title_auto, group: k.group, category: k.category || r.media_category || null };
  };
  const calDate = (v, field = 'Дата') => {
    const s = String(v ?? '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) throw new Error(field + ' указана неверно (нужен формат ГГГГ-ММ-ДД)');
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (y < 1900 || y > 2100 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
      throw new Error(field + ' не существует в календаре (допустимы 1900–2100 годы)');
    return s;
  };
  function calClean(input) {
    if (!input || typeof input !== 'object') throw new Error('Пустые данные события');
    const kind = calKind(input.kind);
    if (!kind) throw new Error('Неизвестный тип события');
    const date = calDate(input.event_date);
    const description = str(input.description, 4000);
    let mediaId = input.media_id == null || input.media_id === '' ? null : String(input.media_id);
    let title = str(input.title, 200), auto = 0;
    if (mediaId) {
      const m = row(mediaId);
      if (!m) throw new Error('Произведение не найдено в библиотеке');
      if (kind.category && m.category !== kind.category)
        throw new Error(`Тип «${kind.label}» нельзя связать с произведением из раздела «${CATEGORIES.find(c => c.id === m.category).name}»`);
      if (!title) { title = m.title; auto = 1; }
    }
    if (!title) throw new Error('Укажите название события или выберите произведение из библиотеки');
    return { kind: kind.id, event_date: date, description, media_id: mediaId, title, title_auto: auto };
  }
  const calMust = id => {
    const r = db.prepare(`${CAL_SQL} WHERE e.id = ?`).get(id);
    if (!r) throw new Error('Событие не найдено');
    return r;
  };
  const calendarGet = id => { const r = db.prepare(`${CAL_SQL} WHERE e.id = ?`).get(id); return r ? calDecorate(r) : null; };

  // opts: from, to (включительно, ГГГГ-ММ-ДД), category, group, hideDone, mediaId, limit
  function calendarList(opts = {}) {
    const where = [], args = [];
    if (opts.from) { where.push('e.event_date >= ?'); args.push(calDate(opts.from, 'Начало периода')); }
    if (opts.to) { where.push('e.event_date <= ?'); args.push(calDate(opts.to, 'Конец периода')); }
    if (opts.group && opts.group !== 'all') {
      if (!CAL_GROUPS.includes(opts.group)) throw new Error('Неизвестная группа событий');
      const ids = CAL_KINDS.filter(k => k.group === opts.group).map(k => `'${k.id}'`).join(',');
      where.push(`e.kind IN (${ids})`);
    }
    if (opts.category && opts.category !== 'all') {
      if (!CAT_IDS.includes(opts.category)) throw new Error('Неизвестный раздел');
      // категория события: у «плановых» — по типу, у премьер — по связанному произведению
      where.push("((e.kind = ? ) OR (e.kind = 'premiere' AND m.category = ?))"); args.push(opts.category, opts.category);
    }
    if (opts.hideDone) where.push('e.done = 0');
    if (opts.mediaId) { where.push('e.media_id = ?'); args.push(String(opts.mediaId)); }
    const limit = Math.min(Math.max(Number(opts.limit) || 1000, 1), 5000);
    return db.prepare(`${CAL_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.event_date, e.done, e.created_at, e.id LIMIT ${limit}`)
      .all(...args).map(calDecorate);
  }

  const calendarCreate = tx(input => {
    const d = calClean(input), id = crypto.randomUUID(), t = now();
    db.prepare(`INSERT INTO calendar_events(id,kind,title,title_auto,event_date,description,media_id,done,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,0,?,?)`).run(id, d.kind, d.title, d.title_auto, d.event_date, d.description, d.media_id, t, t);
    return calendarGet(id);
  });
  const calendarUpdate = tx((id, input) => {
    calMust(id);
    const d = calClean(input);
    db.prepare(`UPDATE calendar_events SET kind=?, title=?, title_auto=?, event_date=?, description=?, media_id=?, updated_at=? WHERE id=?`)
      .run(d.kind, d.title, d.title_auto, d.event_date, d.description, d.media_id, now(), id);
    return calendarGet(id);
  });
  const calendarDelete = tx(id => {
    calMust(id);
    db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
    return true;
  });
  const calendarSetDone = tx((id, done) => {
    calMust(id);
    db.prepare('UPDATE calendar_events SET done=?, done_at=?, updated_at=? WHERE id=?').run(done ? 1 : 0, done ? now() : null, now(), id);
    return calendarGet(id);
  });


  // ---- Подборки ----
  const collectionTitle = v => {
    const s = str(v, 100);
    if (!s) throw new Error('Укажите название подборки');
    return s;
  };
  const collectionGet = id => {
    const c = db.prepare(`SELECT c.*, COUNT(ci.media_id) AS item_count
      FROM collections c LEFT JOIN collection_items ci ON ci.collection_id=c.id
      WHERE c.id=? GROUP BY c.id`).get(String(id));
    if (!c) return null;
    c.items = db.prepare(`${LIST_SQL.replace('FROM media_items m LEFT JOIN personal_ratings pr ON pr.media_id = m.id',
      'FROM media_items m LEFT JOIN personal_ratings pr ON pr.media_id = m.id')}
      JOIN collection_items ci ON ci.media_id=m.id
      WHERE ci.collection_id=? ORDER BY ci.sort_order, ci.added_at, m.title`).all(String(id))
      .map(m => ({ ...m, genres: m.genres ? m.genres.split(', ') : [] }));
    return c;
  };
  function collectionList() {
    return db.prepare(`SELECT c.*, COUNT(ci.media_id) AS item_count
      FROM collections c LEFT JOIN collection_items ci ON ci.collection_id=c.id
      GROUP BY c.id ORDER BY c.updated_at DESC, c.created_at DESC`).all();
  }
  const collectionCreate = tx(input => {
    if (!input || typeof input !== 'object') throw new Error('Некорректные данные подборки');
    const title = collectionTitle(input.title), description = str(input.description, 2000);
    const cover = input.cover_path ? String(input.cover_path) : null;
    if (cover && path.basename(cover) !== cover) throw new Error('Некорректный путь обложки');
    const id = crypto.randomUUID(), t = now();
    db.prepare('INSERT INTO collections(id,title,description,cover_path,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run(id, title, description, cover, t, t);
    return collectionGet(id);
  });
  const collectionUpdate = tx((id, input) => {
    const cur = db.prepare('SELECT * FROM collections WHERE id=?').get(String(id));
    if (!cur) throw new Error('Подборка не найдена');
    const title = collectionTitle(input.title), description = str(input.description, 2000);
    const cover = input.cover_path ? String(input.cover_path) : null;
    if (cover && path.basename(cover) !== cover) throw new Error('Некорректный путь обложки');
    db.prepare('UPDATE collections SET title=?,description=?,cover_path=?,updated_at=? WHERE id=?')
      .run(title, description, cover, now(), String(id));
    if (cur.cover_path && cur.cover_path !== cover) removeCover(cur.cover_path);
    return collectionGet(id);
  });
  const collectionDelete = tx(id => {
    const cur = db.prepare('SELECT * FROM collections WHERE id=?').get(String(id));
    if (!cur) throw new Error('Подборка не найдена');
    db.prepare('DELETE FROM collections WHERE id=?').run(String(id));
    removeCover(cur.cover_path);
    return true;
  });
  const collectionAddItem = tx((collectionId, mediaId) => {
    if (!db.prepare('SELECT 1 FROM collections WHERE id=?').get(String(collectionId))) throw new Error('Подборка не найдена');
    mustRow(String(mediaId));
    const n = db.prepare('SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM collection_items WHERE collection_id=?').get(String(collectionId)).n;
    db.prepare('INSERT OR IGNORE INTO collection_items(collection_id,media_id,sort_order,added_at) VALUES (?,?,?,?)')
      .run(String(collectionId), String(mediaId), n, now());
    db.prepare('UPDATE collections SET updated_at=? WHERE id=?').run(now(), String(collectionId));
    return collectionGet(collectionId);
  });
  const collectionRemoveItem = tx((collectionId, mediaId) => {
    db.prepare('DELETE FROM collection_items WHERE collection_id=? AND media_id=?').run(String(collectionId), String(mediaId));
    db.prepare('UPDATE collections SET updated_at=? WHERE id=?').run(now(), String(collectionId));
    return collectionGet(collectionId);
  });
  const collectionReorder = tx((collectionId, mediaIds) => {
    if (!Array.isArray(mediaIds) || mediaIds.length > 2000) throw new Error('Некорректный порядок произведений');
    const current = db.prepare('SELECT media_id FROM collection_items WHERE collection_id=? ORDER BY sort_order').all(String(collectionId)).map(x => x.media_id);
    if (mediaIds.length !== current.length || new Set(mediaIds).size !== current.length || mediaIds.some(id => !current.includes(String(id))))
      throw new Error('Список произведений изменился. Обновите подборку.');
    const up = db.prepare('UPDATE collection_items SET sort_order=? WHERE collection_id=? AND media_id=?');
    mediaIds.forEach((id, i) => up.run(i, String(collectionId), String(id)));
    db.prepare('UPDATE collections SET updated_at=? WHERE id=?').run(now(), String(collectionId));
    return collectionGet(collectionId);
  });

  // ---- Статистика (только чтение, см. stats.js) ----
  const { statistics, statisticsAt } = createStats(db, { catIds: CAT_IDS, calKinds: CAL_KINDS });

  const meta = () => ({
    categories: CATEGORIES,
    statuses: Object.fromEntries(CAT_IDS.map(c => [c, statusesFor(c)])),
    calendarKinds: CAL_KINDS,
  });

  function seedDemo() {
    const done = db.prepare("SELECT value FROM settings WHERE key = 'seeded'").get();
    if (done) return;
    db.prepare("INSERT INTO settings(key,value) VALUES ('seeded','1')").run();
    if (db.prepare('SELECT COUNT(*) AS n FROM media_items').get().n > 0) return;
    const S = [
      ['movie','Интерстеллар','Interstellar',2014,'Кристофер Нолан','США','Фантастика, Драма, Приключения','Группа исследователей отправляется в путешествие через червоточину в поисках нового дома для человечества.','done',9.5,1],
      ['movie','Начало','Inception',2010,'Кристофер Нолан','США','Фантастика, Боевик, Триллер','Вор, способный проникать в чужие сны, получает задание внедрить идею в сознание человека.','done',9,0],
      ['movie','Дюна','Dune',2021,'Дени Вильнёв','США','Фантастика, Приключения','Наследник знатного рода оказывается на пустынной планете, от которой зависит судьба империи.','done',8.5,0],
      ['movie','Бегущий по лезвию 2049','Blade Runner 2049',2017,'Дени Вильнёв','США','Фантастика, Драма',null,'planned',null,0],
      ['series','Чернобыль','Chernobyl',2019,'Крэйг Мейзин','Великобритания, США','Драма, История','Мини-сериал о катастрофе на Чернобыльской АЭС и её последствиях.','done',9.5,1],
      ['series','Тьма','Dark',2017,'Бо Оду, Янтье Фризе','Германия','Фантастика, Триллер','Исчезновение детей в немецком городке раскрывает тайны нескольких поколений.','active',null,0],
      ['anime','Ковбой Бибоп','Cowboy Bebop',1998,'Sunrise','Япония','Фантастика, Боевик','Охотники за головами путешествуют по Солнечной системе.','done',9,1],
      ['anime','Атака титанов','Shingeki no Kyojin',2013,'Wit Studio','Япония','Экшен, Драма, Фэнтези',null,'active',null,0],
      ['cartoon','ВАЛЛ·И','WALL·E',2008,'Pixar Animation Studios','США','Фантастика, Приключения, Семейный','Робот-уборщик на опустевшей Земле находит свою цель.','done',9,0],
      ['cartoon','Тайна Коко','Coco',2017,'Pixar Animation Studios','США','Музыка, Семейный',null,'planned',null,0],
      ['game','Disco Elysium',null,2019,'ZA/UM','Великобритания','RPG, Детектив','Детектив с амнезией расследует убийство в городе, раздираемом политикой.','done',9.5,1],
      ['game','The Witcher 3: Wild Hunt',null,2015,'CD Projekt RED','Польша','RPG, Фэнтези',null,'active',null,0],
      ['game','Hades',null,2020,'Supergiant Games','США','Roguelike, Экшен',null,'planned',null,0],
      ['book','Мастер и Маргарита',null,1967,'Михаил Булгаков','СССР','Классика, Фантастика','Роман о визите дьявола в Москву и о судьбе писателя и его возлюбленной.','done',10,1],
      ['book','Дюна','Dune',1965,'Фрэнк Герберт','США','Фантастика',null,'done',9,0],
      ['book','Пикник на обочине','Roadside Picnic',1972,'Аркадий и Борис Стругацкие','СССР','Фантастика',null,'planned',null,0],
    ];
    for (const [category, title, original_title, release_year, creator, country, genres, description, status, rating, fav] of S) {
      create({ category, title, original_title, release_year, creator, country, genres, description, status, rating, is_favorite: fav });
    }
    const interstellar = db.prepare("SELECT id FROM media_items WHERE title = 'Интерстеллар'").get();
    if (interstellar) {
      saveExternalRating(interstellar.id, { source: 'IMDb', value: 8.7, scale_max: 10 });
      saveExternalRating(interstellar.id, { source: 'Кинопоиск', value: 8.5, scale_max: 10 });
    }
  }

  // ---- Заметки ----
  const noteGet = id => {
    const n = db.prepare(`SELECT n.*, m.title AS media_title, m.category AS media_category
      FROM notes n LEFT JOIN media_items m ON m.id=n.media_id WHERE n.id=?`).get(String(id));
    if (!n) return null;
    try { n.tags = JSON.parse(n.tags || '[]'); } catch { n.tags = []; }
    return n;
  };
  function noteList(opts = {}) {
    const q = str(opts.q, 200);
    const rows = db.prepare(`SELECT n.*, m.title AS media_title, m.category AS media_category
      FROM notes n LEFT JOIN media_items m ON m.id=n.media_id
      WHERE (? IS NULL OR n.title LIKE ? OR n.body LIKE ? OR n.tags LIKE ? OR m.title LIKE ?)
      ORDER BY n.updated_at DESC LIMIT 1000`)
      .all(q, q ? `%${q}%` : null, q ? `%${q}%` : null, q ? `%${q}%` : null, q ? `%${q}%` : null);
    return rows.map(n => { try { n.tags = JSON.parse(n.tags || '[]'); } catch { n.tags = []; } return n; });
  }
  const noteClean = input => {
    const title = str(input.title, 160);
    if (!title) throw new Error('Укажите заголовок заметки');
    const body = str(input.body, 20000) || '';
    const type = ['opinion','review','thought'].includes(input.note_type) ? input.note_type : 'opinion';
    const raw = Array.isArray(input.tags) ? input.tags : String(input.tags || '').split(',');
    const tags = [...new Set(raw.map(x => String(x).trim().replace(/^#/,'')).filter(Boolean))].slice(0,20);
    if (tags.some(x => x.length > 32)) throw new Error('Тег не должен превышать 32 символа');
    const mediaId = input.media_id ? String(input.media_id) : null;
    if (mediaId) mustRow(mediaId);
    return { title, body, type, tags, mediaId, spoiler: input.is_spoiler ? 1 : 0 };
  };
  const noteCreate = tx(input => {
    const d = noteClean(input), id = crypto.randomUUID(), t = now();
    db.prepare(`INSERT INTO notes(id,title,body,note_type,tags,media_id,is_spoiler,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id,d.title,d.body,d.type,JSON.stringify(d.tags),d.mediaId,d.spoiler,t,t);
    return noteGet(id);
  });
  const noteUpdate = tx((id,input) => {
    if (!noteGet(id)) throw new Error('Заметка не найдена');
    const d = noteClean(input);
    db.prepare(`UPDATE notes SET title=?,body=?,note_type=?,tags=?,media_id=?,is_spoiler=?,updated_at=? WHERE id=?`)
      .run(d.title,d.body,d.type,JSON.stringify(d.tags),d.mediaId,d.spoiler,now(),String(id));
    return noteGet(id);
  });
  const noteDelete = tx(id => {
    if (!noteGet(id)) throw new Error('Заметка не найдена');
    db.prepare('DELETE FROM notes WHERE id=?').run(String(id)); return true;
  });


  // ---- Резервное копирование и перенос данных ----
  const BACKUP_TABLES = ['media_items','genres','media_genres','personal_ratings','external_ratings',
    'status_history','activity_events','settings','calendar_events','collections','collection_items','notes'];
  function dataExport() {
    const tables = {};
    for (const name of BACKUP_TABLES) {
      tables[name] = db.prepare(name === 'settings' ? `SELECT * FROM settings WHERE key != 'tmdb_key'` : `SELECT * FROM ${name}`).all().map(row => {
        const out = { ...row };
        // Пути к обложкам относятся к конкретному компьютеру; не переносим несуществующие пути.
        if (name === 'media_items') out.cover_path = null;
        if (name === 'collections') out.cover_path = null;
        return out;
      });
    }
    return { format: 'my-universe-backup', version: 1, app: 'MY UNIVERSE', exportedAt: now(), tables };
  }
  function dataImport(payload, mode = 'merge') {
    if (!payload || payload.format !== 'my-universe-backup' || payload.version !== 1 || !payload.tables || typeof payload.tables !== 'object')
      throw new Error('Файл не является совместимой резервной копией MY UNIVERSE.');
    if (!['merge','replace'].includes(mode)) throw new Error('Неизвестный режим импорта.');
    const order = BACKUP_TABLES;
    const tables = payload.tables;
    for (const name of Object.keys(tables)) {
      if (!order.includes(name) || !Array.isArray(tables[name])) throw new Error('Файл содержит неизвестную или повреждённую таблицу: ' + name);
      if (tables[name].length > 100000) throw new Error('Слишком много записей в таблице ' + name);
    }
    const counts = Object.fromEntries(order.map(n => [n, Array.isArray(tables[n]) ? tables[n].length : 0]));
    return tx(() => {
      if (mode === 'replace') {
        // Удаляем в обратном порядке зависимостей, категории оставляем системными.
        for (const name of [...order].reverse()) db.exec(`DELETE FROM ${name}`);
      }
      for (const name of order) {
        const rows = (tables[name] || []).filter(r => !(name === 'settings' && r && r.key === 'tmdb_key'));
        if (!rows.length) continue;
        const columns = db.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name);
        for (const raw of rows) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Некорректная запись в таблице ' + name);
          let keys = Object.keys(raw);
          if (!keys.length || keys.some(k => !columns.includes(k))) throw new Error('Неизвестные поля в таблице ' + name);
          // AUTOINCREMENT-ключи назначаются заново, чтобы не конфликтовать с локальными строками.
          if (name === 'media_items') keys = keys.filter(k => k !== 'seq');
          if (name === 'status_history' || name === 'activity_events') keys = keys.filter(k => k !== 'id');
          const vals = keys.map(k => {
            if (name === 'media_items' && k === 'cover_path') return null;
            if (name === 'collections' && k === 'cover_path') return null;
            return raw[k] === undefined ? null : raw[k];
          });
          const quoted = keys.map(k => `"${k}"`).join(',');
          const marks = keys.map(() => '?').join(',');
          if (name === 'settings') {
            db.prepare(`INSERT INTO settings (${quoted}) VALUES (${marks}) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(...vals);
          } else {
            db.prepare(`INSERT OR IGNORE INTO ${name} (${quoted}) VALUES (${marks})`).run(...vals);
          }
        }
      }
      return { mode, counts, importedAt: now() };
    })();
  }

  return {
    meta, home, list, search, get, statusCounts, history,
    create, update, remove, setStatus, setFavorite, setRating, saveExternalRating, removeExternalRating,
    calendarList, calendarGet, calendarCreate, calendarUpdate, calendarDelete, calendarSetDone,
    collectionList, collectionGet, collectionCreate, collectionUpdate, collectionDelete, collectionAddItem, collectionRemoveItem, collectionReorder,
    noteList, noteGet, noteCreate, noteUpdate, noteDelete,
    dataExport, dataImport,
    statistics,
    // не попадают в IPC-белый список:
    statisticsAt, importCover, seedDemo, tmdbOwned, createFromCatalog, saveCoverBuffer, removeCover, getSetting, setSetting, settingsGet, settingsSave,
    close: () => db.close(), _db: db,
  };
}

// Методы, доступные интерфейсу через IPC.
const PUBLIC_METHODS = ['meta', 'home', 'list', 'search', 'get', 'statusCounts', 'history', 'create', 'update', 'remove',
  'setStatus', 'setFavorite', 'setRating', 'saveExternalRating', 'removeExternalRating',
  'calendarList', 'calendarGet', 'calendarCreate', 'calendarUpdate', 'calendarDelete', 'calendarSetDone',
  'collectionList', 'collectionGet', 'collectionCreate', 'collectionUpdate', 'collectionDelete', 'collectionAddItem', 'collectionRemoveItem', 'collectionReorder',
  'noteList', 'noteGet', 'noteCreate', 'noteUpdate', 'noteDelete', 'dataExport', 'dataImport',
  'statistics', 'settingsGet', 'settingsSave'];

module.exports = { createServices, PUBLIC_METHODS, CATEGORIES, CAL_KINDS, statusesFor };
