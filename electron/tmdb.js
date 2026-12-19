'use strict';
// Адаптер каталога TMDB. Работает в main-процессе; ключ в интерфейс не попадает.
// Сеть (fetch) и хранилище ключа передаются снаружи — поэтому модуль проверяется тестами без Electron.

const BASE = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const SITE = 'https://www.themoviedb.org';
const IMPORT_CATEGORIES = ['movie', 'series', 'anime', 'cartoon'];

class TmdbError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clip = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null);
const yearOf = d => { const y = Number(String(d || '').slice(0, 4)); return Number.isInteger(y) && y >= 1800 && y <= 2100 ? y : null; };
const regionName = (() => {
  let dn = null;
  try { dn = new Intl.DisplayNames(['ru'], { type: 'region' }); } catch { /* нет ICU — вернём код */ }
  // Короткие привычные названия — как в остальной коллекции («США», а не «Соединенные Штаты»).
  const SHORT = { US: 'США', GB: 'Великобритания', AE: 'ОАЭ', KR: 'Южная Корея', CZ: 'Чехия', RU: 'Россия', SU: 'СССР' };
  return code => { if (SHORT[code]) return SHORT[code]; try { return (dn && dn.of(code)) || code; } catch { return code; } };
})();

// Куда по умолчанию положить найденное. Пользователь может поменять раздел в диалоге.
function suggestCategory(type, genreIds = [], lang = '') {
  if (genreIds.includes(16)) return lang === 'ja' ? 'anime' : 'cartoon';
  return type === 'tv' ? 'series' : 'movie';
}

function createTmdb({ fetch, getKey, timeoutMs = 10000, language = 'ru-RU' }) {
  async function request(pathname, params = {}, { key = getKey(), raw = false } = {}) {
    if (!key) throw new TmdbError('NO_KEY', 'Не задан ключ TMDB');
    const url = new URL(pathname.startsWith('http') ? pathname : BASE + pathname);
    const headers = { Accept: raw ? '*/*' : 'application/json' };
    if (!raw) {
      for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
      // JWT-токен (v4) идёт в заголовке, обычный ключ (v3) — параметром.
      if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else url.searchParams.set('api_key', key);
    }
    let res;
    try {
      res = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new TmdbError('TIMEOUT', 'TMDB не ответил вовремя. Попробуйте ещё раз.');
      throw new TmdbError('OFFLINE', 'Нет соединения с TMDB. Локальная коллекция работает как обычно.');
    }
    if (res.status === 401) throw new TmdbError('BAD_KEY', 'TMDB не принял ключ. Проверьте его в настройках каталога.');
    if (res.status === 404) throw new TmdbError('NOT_FOUND', 'Запись не найдена в TMDB');
    if (res.status === 429) {
      const wait = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
      throw new TmdbError('RATE_LIMIT', 'Слишком много запросов к TMDB.' + (wait > 0 ? ` Подождите ${wait} с.` : ' Подождите немного.'));
    }
    if (!res.ok) throw new TmdbError('HTTP', `Ошибка TMDB (код ${res.status})`);
    return raw ? res : res.json();
  }

  // Проверка ключа дешёвым запросом.
  const verifyKey = key => request('/configuration', {}, { key }).then(() => true);

  async function thumb(posterPath) {
    if (!posterPath) return null;
    try {
      const res = await request(IMG + 'w154' + posterPath, {}, { raw: true });
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 400 * 1024) return null;
      const mime = /\.png$/i.test(posterPath) ? 'image/png' : 'image/jpeg';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch { return null; }
  }

  async function search(query) {
    const q = String(query || '').trim().slice(0, 100);
    if (!q) return [];
    const json = await request('/search/multi', { query: q, language, include_adult: 'false', page: 1 });
    const rows = (json.results || [])
      .filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && Number.isInteger(r.id))
      .slice(0, 10);
    return Promise.all(rows.map(async r => ({
      tmdb_id: r.id,
      tmdb_type: r.media_type,
      title: clip(r.title || r.name, 200) || 'Без названия',
      original_title: clip(r.original_title || r.original_name, 200),
      year: yearOf(r.release_date || r.first_air_date),
      overview: clip(r.overview, 320),
      rating: r.vote_count > 0 ? Math.round(r.vote_average * 10) / 10 : null,
      suggest: suggestCategory(r.media_type, r.genre_ids || [], r.original_language),
      thumb: await thumb(r.poster_path),
    })));
  }

  async function details(type, id, category) {
    if (!['movie', 'tv'].includes(type) || !Number.isInteger(id) || id <= 0) throw new TmdbError('BAD_ARGS', 'Некорректный идентификатор TMDB');
    if (!IMPORT_CATEGORIES.includes(category)) throw new TmdbError('BAD_ARGS', 'Из TMDB можно добавлять фильмы, сериалы, аниме и мультфильмы');
    const j = await request(`/${type}/${id}`, { language, append_to_response: 'credits' });
    let overview = clip(j.overview, 3990);
    if (!overview) {
      // Для многих тайтлов русского описания нет — берём английское, лучше чем пусто.
      try { overview = clip((await request(`/${type}/${id}`, { language: 'en-US' })).overview, 3990); } catch { /* не критично */ }
    }
    const title = clip(j.title || j.name, 200) || 'Без названия';
    const orig = clip(j.original_title || j.original_name, 200);
    const codes = type === 'movie'
      ? (j.production_countries || []).map(c => c.iso_3166_1)
      : (j.origin_country || []);
    let creator;
    if (category === 'anime' || category === 'cartoon') creator = ((j.production_companies || [])[0] || {}).name;
    else if (type === 'movie') creator = ((j.credits && j.credits.crew) || []).filter(p => p.job === 'Director').slice(0, 2).map(p => p.name).join(', ');
    else creator = (j.created_by || []).slice(0, 3).map(p => p.name).join(', ');
    const hasRating = j.vote_count > 0 && j.vote_average > 0;
    return {
      draft: {
        category, title,
        original_title: orig && orig !== title ? orig : null,
        description: overview,
        release_year: yearOf(j.release_date || j.first_air_date),
        creator: clip(creator, 200),
        country: clip(codes.slice(0, 3).map(regionName).join(', '), 100),
        genres: (j.genres || []).map(g => cap(String(g.name).trim())).filter(Boolean).slice(0, 8),
      },
      tmdb: { tmdb_id: id, tmdb_type: type },
      rating: hasRating ? {
        source: 'TMDB', value: Math.round(j.vote_average * 10) / 10, scale_max: 10,
        vote_count: j.vote_count, source_url: `${SITE}/${type}/${id}`,
      } : null,
      posterPath: j.poster_path || null,
    };
  }

  // Постер скачивается один раз и дальше живёт в локальной папке обложек.
  async function poster(posterPath) {
    if (!posterPath || !/^\/[\w-]+\.(jpg|jpeg|png|webp)$/i.test(posterPath)) return null;
    try {
      const res = await request(IMG + 'w500' + posterPath, {}, { raw: true });
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 15 * 1024 * 1024) return null;
      return { buffer: buf, ext: posterPath.slice(posterPath.lastIndexOf('.')).toLowerCase() };
    } catch { return null; }
  }

  return { search, details, poster, verifyKey };
}

module.exports = { createTmdb, TmdbError, suggestCategory, IMPORT_CATEGORIES };
