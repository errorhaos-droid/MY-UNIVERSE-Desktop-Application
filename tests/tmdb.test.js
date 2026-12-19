'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createServices } = require('../electron/db');
const { createTmdb, TmdbError, suggestCategory } = require('../electron/tmdb');

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const reply = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: k => headers[k.toLowerCase()] ?? null },
  json: async () => body,
  arrayBuffer: async () => (Buffer.isBuffer(body) ? body : PNG).buffer.slice(0),
});

// Поддельная сеть: маршрутизирует по пути, запоминает вызовы.
function fakeNet(routes) {
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    const u = new URL(url);
    const hit = routes.find(r => (typeof r.match === 'string' ? u.pathname === r.match || url.startsWith(r.match) : r.match(u)));
    if (!hit) throw new Error('нет маршрута ' + url);
    if (hit.throws) throw hit.throws;
    return hit.res(u);
  };
  return { fetch, calls };
}
const mk = (routes, key = 'a'.repeat(32)) => {
  const n = fakeNet(routes);
  return { ...n, api: createTmdb({ fetch: n.fetch, getKey: () => key, timeoutMs: 500 }) };
};

const SEARCH = { results: [
  { id: 157336, media_type: 'movie', title: 'Интерстеллар', original_title: 'Interstellar', release_date: '2014-11-05', overview: 'Описание', poster_path: '/p1.jpg', vote_average: 8.46, vote_count: 35000, genre_ids: [12, 18, 878], original_language: 'en' },
  { id: 1396, media_type: 'tv', name: 'Во все тяжкие', original_name: 'Breaking Bad', first_air_date: '2008-01-20', overview: '', poster_path: null, vote_average: 8.9, vote_count: 14000, genre_ids: [18], original_language: 'en' },
  { id: 1, media_type: 'person', name: 'Кто-то' },
  { id: 37854, media_type: 'tv', name: 'Ван-Пис', original_name: 'ONE PIECE', first_air_date: '1999-10-20', overview: 'Пираты', poster_path: '/p3.jpg', vote_average: 8.7, vote_count: 5000, genre_ids: [16, 10759], original_language: 'ja' },
] };

test('поиск: только фильмы и сериалы, миниатюры как data:, подсказка раздела', async () => {
  const { api, calls } = mk([
    { match: '/3/search/multi', res: () => reply(200, SEARCH) },
    { match: u => u.pathname.startsWith('/t/p/w154'), res: () => reply(200, PNG) },
  ]);
  const r = await api.search('интерстеллар');
  assert.equal(r.length, 3);
  assert.equal(r[0].title, 'Интерстеллар');
  assert.equal(r[0].year, 2014);
  assert.equal(r[0].rating, 8.5);
  assert.match(r[0].thumb, /^data:image\/jpeg;base64,/);
  assert.equal(r[1].thumb, null);                 // нет постера — без падения
  assert.deepEqual(r.map(x => x.suggest), ['movie', 'series', 'anime']);
  const first = new URL(calls[0]);
  assert.equal(first.searchParams.get('language'), 'ru-RU');
  assert.equal(first.searchParams.get('api_key'), 'a'.repeat(32));
});

test('v4-токен уходит в заголовке, а не в адресе', async () => {
  let seen;
  const api = createTmdb({
    fetch: async (url, o) => { seen = { url, o }; return reply(200, { results: [] }); },
    getKey: () => 'eyJhbGciOi.payload.sig',
  });
  await api.search('x');
  assert.equal(seen.o.headers.Authorization, 'Bearer eyJhbGciOi.payload.sig');
  assert.ok(!seen.url.includes('api_key'));
});

test('suggestCategory: анимация → аниме (ja) или мультфильм', () => {
  assert.equal(suggestCategory('movie', [16], 'ja'), 'anime');
  assert.equal(suggestCategory('movie', [16], 'en'), 'cartoon');
  assert.equal(suggestCategory('tv', [18], 'en'), 'series');
});

test('ошибки сети и API превращаются в понятные коды', async () => {
  const cases = [
    [{ throws: Object.assign(new Error('x'), { name: 'TimeoutError' }) }, 'TIMEOUT'],
    [{ throws: new TypeError('fetch failed') }, 'OFFLINE'],
    [{ res: () => reply(401, {}) }, 'BAD_KEY'],
    [{ res: () => reply(429, {}, { 'retry-after': '7' }) }, 'RATE_LIMIT'],
    [{ res: () => reply(500, {}) }, 'HTTP'],
  ];
  for (const [route, code] of cases) {
    const { api } = mk([{ match: '/3/search/multi', ...route }]);
    await assert.rejects(api.search('x'), e => e instanceof TmdbError && e.code === code, code);
  }
  const noKey = createTmdb({ fetch: async () => reply(200, {}), getKey: () => null });
  await assert.rejects(noKey.search('x'), e => e.code === 'NO_KEY');
  const rl = mk([{ match: '/3/search/multi', res: () => reply(429, {}, { 'retry-after': '7' }) }]);
  await assert.rejects(rl.api.search('x'), /7 с/);
});

const MOVIE = {
  title: 'Интерстеллар', original_title: 'Interstellar', overview: 'Группа исследователей…', release_date: '2014-11-05',
  genres: [{ name: 'фантастика' }, { name: 'драма' }], production_countries: [{ iso_3166_1: 'US' }, { iso_3166_1: 'GB' }],
  poster_path: '/p1.jpg', vote_average: 8.456, vote_count: 35000,
  credits: { crew: [{ job: 'Producer', name: 'Не он' }, { job: 'Director', name: 'Кристофер Нолан' }] },
  production_companies: [{ name: 'Legendary' }],
};

test('импорт: данные, жанры, страна по-русски, режиссёр, внешняя оценка с источником', async () => {
  const { api } = mk([{ match: '/3/movie/157336', res: () => reply(200, MOVIE) }]);
  const d = await api.details('movie', 157336, 'movie');
  assert.equal(d.draft.title, 'Интерстеллар');
  assert.equal(d.draft.original_title, 'Interstellar');
  assert.deepEqual(d.draft.genres, ['Фантастика', 'Драма']);
  assert.equal(d.draft.creator, 'Кристофер Нолан');
  assert.match(d.draft.country, /США/);
  assert.equal(d.draft.release_year, 2014);
  assert.deepEqual(d.rating, { source: 'TMDB', value: 8.5, scale_max: 10, vote_count: 35000, source_url: 'https://www.themoviedb.org/movie/157336' });
  const anime = await api.details('movie', 157336, 'anime');
  assert.equal(anime.draft.creator, 'Legendary');   // для аниме и мультфильмов — студия
});

test('нет русского описания — подставляется английское; нет голосов — нет оценки', async () => {
  const { api } = mk([{ match: '/3/tv/1396', res: u => reply(200, u.searchParams.get('language') === 'en-US'
    ? { overview: 'English text' }
    : { name: 'Во все тяжкие', original_name: 'Во все тяжкие', overview: '', first_air_date: '2008-01-20', origin_country: ['US'], created_by: [{ name: 'Винс Гиллиган' }], genres: [], vote_count: 0, vote_average: 0 }) }]);
  const d = await api.details('tv', 1396, 'series');
  assert.equal(d.draft.description, 'English text');
  assert.equal(d.draft.original_title, null);       // совпадает с названием
  assert.equal(d.draft.creator, 'Винс Гиллиган');
  assert.equal(d.rating, null);
});

test('постер скачивается, подозрительный путь отвергается', async () => {
  const { api, calls } = mk([{ match: u => u.pathname.startsWith('/t/p/w500'), res: () => reply(200, PNG) }]);
  const p = await api.poster('/abc.jpg');
  assert.equal(p.ext, '.jpg'); assert.ok(p.buffer.length > 0);
  assert.equal(await api.poster('/../../etc/passwd'), null);
  assert.equal(await api.poster(null), null);
  assert.equal(calls.length, 1);
});

test('верификация ключа: 401 → BAD_KEY', async () => {
  const { api } = mk([{ match: '/3/configuration', res: () => reply(401, {}) }]);
  await assert.rejects(api.verifyKey('b'.repeat(32)), e => e.code === 'BAD_KEY');
});

// ---------- база ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'universe-tmdb-'));

test('импорт в базу: всё сохраняется локально и переживает перезапуск без сети', async () => {
  const dir = tmp(), dbPath = path.join(dir, 'u.db'), coversDir = path.join(dir, 'covers');
  const { api } = mk([
    { match: '/3/movie/157336', res: () => reply(200, MOVIE) },
    { match: u => u.pathname.startsWith('/t/p/w500'), res: () => reply(200, PNG) },
  ]);
  let s = createServices({ dbPath, coversDir });
  const d = await api.details('movie', 157336, 'movie');
  const img = await api.poster(d.posterPath);
  const cover = s.saveCoverBuffer(img.buffer, img.ext);
  const item = s.createFromCatalog({ ...d.draft, cover_path: cover }, d.tmdb, d.rating);
  assert.equal(item.tmdb_id, 157336);
  assert.equal(item.external[0].source, 'TMDB');
  assert.equal(item.external[0].origin, 'tmdb');
  s.close();

  // «перезапуск без интернета»: фабрика сети не используется вообще
  s = createServices({ dbPath, coversDir });
  const again = s.get(item.id);
  assert.equal(again.title, 'Интерстеллар');
  assert.equal(again.description, 'Группа исследователей…');
  assert.deepEqual(again.genres.sort(), ['Драма', 'Фантастика']);
  assert.ok(fs.existsSync(path.join(coversDir, again.cover_path)), 'постер лежит на диске');
  assert.equal(s.search('интерст')[0].id, item.id, 'работает полнотекстовый поиск по импортированному');
  assert.equal(s.tmdbOwned('movie', 157336), item.id);
  s.close();
});

test('дубликат TMDB не создаётся; публичный create не принимает tmdb-поля', () => {
  const s = createServices({ dbPath: ':memory:' });
  const draft = { category: 'movie', title: 'A' };
  const a = s.createFromCatalog(draft, { tmdb_id: 5, tmdb_type: 'movie' }, null);
  assert.throws(() => s.createFromCatalog({ ...draft, title: 'B' }, { tmdb_id: 5, tmdb_type: 'movie' }, null), e => e.existingId === a.id);
  assert.throws(() => s.createFromCatalog(draft, { tmdb_id: -1, tmdb_type: 'movie' }, null));
  assert.throws(() => s.createFromCatalog(draft, { tmdb_id: 7, tmdb_type: 'game' }, null));
  const m = s.create({ category: 'movie', title: 'C', tmdb_id: 9, tmdb_type: 'movie' });
  assert.equal(m.tmdb_id, null);
  assert.equal(s.list().length, 2);                // «B» откатился целиком
});

test('ручная правка внешней оценки меняет origin на manual; миграция на старой базе', () => {
  const s = createServices({ dbPath: ':memory:' });
  const it = s.createFromCatalog({ category: 'movie', title: 'A' }, { tmdb_id: 1, tmdb_type: 'movie' },
    { source: 'TMDB', value: 7, scale_max: 10, vote_count: 10, source_url: 'https://www.themoviedb.org/movie/1' });
  const after = s.saveExternalRating(it.id, { source: 'TMDB', value: 6, scale_max: 10 });
  assert.equal(after.external[0].origin, 'manual');
  // база версии 1 (до этого этапа) обновляется без потери данных
  const dir = tmp(), dbPath = path.join(dir, 'old.db');
  const { DatabaseSync } = require('node:sqlite');
  const old = createServices({ dbPath });
  old.create({ category: 'book', title: 'Старая запись' });
  old._db.exec('DROP TABLE calendar_events; DROP TABLE collection_items; DROP TABLE collections; DROP TABLE notes; DROP INDEX idx_media_tmdb; ALTER TABLE media_items DROP COLUMN tmdb_type; ALTER TABLE media_items DROP COLUMN tmdb_id; PRAGMA user_version = 1');
  old.close();
  const upgraded = createServices({ dbPath });
  assert.equal(upgraded.list()[0].title, 'Старая запись');
  assert.equal(upgraded._db.prepare('PRAGMA user_version').get().user_version, 5);
  upgraded.close();
});

test('настройки: set/get/удаление', () => {
  const s = createServices({ dbPath: ':memory:' });
  assert.equal(s.getSetting('k'), null);
  s.setSetting('k', 'v'); assert.equal(s.getSetting('k'), 'v');
  s.setSetting('k', 'w'); assert.equal(s.getSetting('k'), 'w');
  s.setSetting('k', null); assert.equal(s.getSetting('k'), null);
});
