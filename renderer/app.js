(() => {
'use strict';

/* ---------- утилиты ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Любое изменение данных сообщает приложению — открытая статистика пересчитывается сама.
const MUTATING = new Set(['create', 'update', 'remove', 'setStatus', 'setFavorite', 'setRating', 'saveExternalRating', 'removeExternalRating',
  'calendarCreate', 'calendarUpdate', 'calendarDelete', 'calendarSetDone', 'collectionCreate', 'collectionUpdate', 'collectionDelete', 'collectionAddItem', 'collectionRemoveItem', 'collectionReorder', 'noteCreate', 'noteUpdate', 'noteDelete', 'dataImport']);
const notifyChanged = () => document.dispatchEvent(new Event('data-changed'));
const api = async (name, ...a) => { const r = await window.universe.call(name, ...a); if (MUTATING.has(name)) notifyChanged(); return r; };
const fmtNum = n => (n == null ? '—' : String(n).replace('.', ','));
const fmtDate = iso => new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtDateTime = iso => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hue = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

const P = {
  home: '<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/>',
  movie: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4"/>',
  series: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 2 4 4 4-4"/>',
  anime: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  cartoon: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 12v2M6 13h2M15.5 12.5h.01M18 14.5h.01"/>',
  book: '<path d="M4 4h6a3 3 0 0 1 2 1 3 3 0 0 1 2-1h6v15h-6a3 3 0 0 0-2 1 3 3 0 0 0-2-1H4z"/><path d="M12 5v15"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  collections: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 14v4M8 21h8"/>',
  notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  heart: '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevL: '<path d="m15 6-6 6 6 6"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
};
const ico = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
const LOGO = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><ellipse cx="12" cy="12" rx="10" ry="3.6" transform="rotate(-25 12 12)"/></svg>';

/* ---------- состояние ---------- */
let meta;
let prefs = { theme: 'dark', accent: 'teal', density: 'comfortable', startPage: 'home', confirmDelete: '1', animations: '1' };
const libState = {};
let itemTab = 'overview';
const cat = id => meta.categories.find(c => c.id === id);
const statusLabel = (c, s) => (meta.statuses[c].find(x => x.id === s) || {}).label || s;
const lib = c => (libState[c] ||= { status: 'all', sort: 'added', fav: false, q: '' });

const mediaUrl = name => name ? meta.coversUrl + encodeURIComponent(name) : '';
const isVideo = name => /\.(mp4|webm|mov)$/i.test(name || '');
function bannerStyle(name) {
  if (!name) return '';
  const url = mediaUrl(name).replace(/["\\\\]/g, '');
  return `style="--banner-art:url('${url}')"`; 
}
function poster(it) {
  if (it.cover_path) return `<div class="poster"><img loading="lazy" alt="" src="${esc(meta.coversUrl + encodeURIComponent(it.cover_path))}"></div>`;
  return `<div class="poster ph" style="--h:${hue(it.id)}">${ico(it.category)}<span>${esc(it.title)}</span></div>`;
}
const tile = it => `<a class="tile" href="#/item/${it.id}" aria-label="${esc(it.title)}">
  ${poster(it)}${it.rating != null ? `<span class="badge" title="Моя оценка">★ ${fmtNum(it.rating)}</span>` : ''}${it.is_favorite ? '<span class="fav" title="Избранное">♥</span>' : ''}
  <span class="tile-meta"><b>${esc(it.title)}</b><span>${[it.release_year, statusLabel(it.category, it.status)].filter(Boolean).join(' · ')}</span></span></a>`;
const emptyBox = (text, btn = true) => `<div class="empty">${ico('movie')}<p>${text}</p>${btn ? '<button class="btn primary" data-act="add">' + ico('plus') + 'Добавить</button>' : ''}</div>`;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}
const fail = e => toast('Ошибка: ' + (e.message || e));

/* ---------- каркас ---------- */
const NAV = [
  [['home', 'Главная', '#/home']],
  [['movie', 'Фильмы', '#/lib/movie'], ['series', 'Сериалы', '#/lib/series'], ['anime', 'Аниме', '#/lib/anime'],
   ['cartoon', 'Мультфильмы', '#/lib/cartoon'], ['game', 'Игры', '#/lib/game'], ['book', 'Книги', '#/lib/book']],
  [['calendar', 'Календарь', '#/calendar'], ['stats', 'Статистика', '#/stats'], ['collections', 'Подборки', '#/collections'], ['trophy', 'Достижения'], ['notes', 'Заметки', '#/notes']],
  [['import', 'Импорт и экспорт', '#/import'], ['settings', 'Настройки', '#/settings']],
];

function buildShell() {
  const collapsed = localStorage.getItem('collapsed') === '1';
  $('#app').innerHTML = `<div class="shell ${collapsed ? 'collapsed' : ''}" id="shell">
    <nav class="side" aria-label="Основная навигация">
      <div class="logo">${LOGO}<span>MY <b>UNIVERSE</b></span></div>
      ${NAV.map(g => `<div class="nav-group">${g.map(([id, name, href]) => href
        ? `<a class="nav" data-nav="${href}" href="${href}" title="${name}">${ico(id)}<span>${name}</span></a>`
        : `<button class="nav" disabled title="Появится на следующих этапах">${ico(id)}<span>${name}</span><small>скоро</small></button>`).join('')}</div>`).join('')}
      <div class="side-foot"><button class="nav" data-act="collapse" aria-label="Свернуть меню">${ico('menu')}<span>Свернуть</span></button></div>
    </nav>
    <div class="main-col">
      <header class="top">
        <div class="search" role="search">${ico('search')}
          <input id="gs" type="search" placeholder="Поиск по коллекции…  (Ctrl+K)" aria-label="Поиск по коллекции" autocomplete="off">
          <div class="sres" id="sres" hidden></div></div>
        <div class="spacer"></div>
        <span class="net" id="net"></span>
        <button class="btn" data-act="tmdb" title="Найти фильм или сериал в каталоге TMDB">${ico('search')}Найти в TMDB</button>
        <button class="btn primary" data-act="add">${ico('plus')}Добавить</button>
      </header>
      <main class="view" id="view" tabindex="-1"></main>
    </div></div>`;
  updateNet();
}
function updateNet() {
  const el = $('#net'); if (!el) return;
  const on = navigator.onLine;
  el.innerHTML = `<i class="dot ${on ? '' : 'off'}"></i>${on ? 'Онлайн · данные локально' : 'Офлайн · всё доступно'}`;
}

/* ---------- маршруты ---------- */
async function render() {
  const [, kind, arg] = (location.hash || '#/home').split('/');
  const val = arg ? decodeURIComponent(arg) : '';
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === (kind === 'lib' ? `#/lib/${val}` : kind === 'home' ? '#/home' : kind === 'calendar' ? '#/calendar' : kind === 'stats' ? '#/stats' : kind === 'collections' ? '#/collections' : kind === 'notes' ? '#/notes' : kind === 'settings' ? '#/settings' : kind === 'import' ? '#/import' : '');
    a.classList.toggle('active', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  const view = $('#view');
  try {
    if (kind === 'lib' && cat(val)) await renderLib(view, val);
    else if (kind === 'item') await renderItem(view, val);
    else if (kind === 'search') await renderSearch(view, val);
    else if (kind === 'calendar') await renderCalendar(view);
    else if (kind === 'stats') await renderStats(view);
    else if (kind === 'notes') await renderNotes(view);
    else if (kind === 'settings') await renderSettings(view);
    else if (kind === 'import') await renderImportExport(view);
    else if (kind === 'collections') { if (val) await renderCollection(view, val); else await renderCollections(view); }
    else await renderHome(view);
  } catch (e) { view.innerHTML = emptyBox('Не удалось загрузить: ' + esc(e.message), false); }
}

/* ---------- главная ---------- */
const EVENT_TEXT = {
  added: () => 'добавлено в коллекцию', rating_cleared: () => 'личная оценка удалена',
  status: (e) => 'статус: ' + statusLabel(e.category, e.detail),
  rating: e => 'личная оценка ' + fmtNum(Number(e.detail)),
  ext_rating: e => 'внешняя оценка ' + e.detail,
};
async function renderHome(view) {
  const h = await api('home');
  const total = Object.values(h.counts).reduce((a, b) => a + b, 0);
  const collections = await api('collectionList');
  const nickname = esc(prefs.nickname || 'Исследователь миров');
  const avatar = prefs.avatar ? `<img src="${mediaUrl(prefs.avatar)}" alt="Аватар">` : ico('user');
  view.innerHTML = `
    <section class="banner home-banner" ${bannerStyle(prefs.homeBanner)}><button class="profile profile-edit" type="button" data-open-profile aria-label="Открыть профиль">
      <div class="avatar">${avatar}</div>
      <div><h1>${nickname}</h1><div class="muted">В коллекции: ${total} ${plural(total, 'запись', 'записи', 'записей')}</div></div>
    </button></section>
    <div class="counters">${meta.categories.map(c => `<a class="counter" href="#/lib/${c.id}">${ico(c.id)}<b>${h.counts[c.id]}</b><span>${c.name}</span></a>`).join('')}</div>
    <form class="qsearch" id="qs" role="search"><input id="qsi" type="search" placeholder="Найти фильм, игру или книгу…" aria-label="Быстрый поиск"><button aria-label="Искать">${ico('search')}</button></form>
    <div class="sec-head"><h2>Недавно добавленные</h2></div>
    ${h.recent.length ? `<div class="hscroll">${h.recent.map(tile).join('')}</div>` : emptyBox('Коллекция пока пуста.')}
    <div class="two">
      <div><div class="sec-head"><h2>Последняя активность</h2></div>
        ${h.activity.length ? `<ul class="feed">${h.activity.map(e => `<li><a href="#/item/${e.media_id}">${esc(e.title)}</a><span class="muted">${(EVENT_TEXT[e.type] || (() => e.type))(e)}</span><time>${fmtDateTime(e.created_at)}</time></li>`).join('')}</ul>` : '<p class="muted">Пока нет событий.</p>'}</div>
      <div><div class="sec-head"><h2>Избранное</h2></div>
        ${h.favorites.length ? `<div class="hscroll">${h.favorites.slice(0, 6).map(tile).join('')}</div>` : '<p class="muted">Отметьте произведение сердечком в его карточке.</p>'}</div>
    </div>`;
  $('#qs').addEventListener('submit', e => { e.preventDefault(); const q = $('#qsi').value.trim(); if (q) location.hash = '#/search/' + encodeURIComponent(q); });
}
const plural = (n, a, b, c) => { const m = n % 100, d = n % 10; return m > 10 && m < 15 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };

/* ---------- библиотека ---------- */
async function renderLib(view, id) {
  const c = cat(id), st = lib(id);
  const counts = await api('statusCounts', id);
  const items = await api('list', { category: id, status: st.status, sort: st.sort, favorite: st.fav, q: st.q || undefined, limit: 2000 });
  view.innerHTML = `
    <section class="banner slim category-banner" ${bannerStyle(prefs[`banner_${id}`])}><h1>${c.name}</h1><div class="muted">${counts.all} ${plural(counts.all, 'запись', 'записи', 'записей')}</div></section>
    <div class="toolbar" role="group" aria-label="Фильтры">
      <button class="chip ${st.status === 'all' ? 'on' : ''}" data-status="all" aria-pressed="${st.status === 'all'}">Все<i>${counts.all}</i></button>
      ${meta.statuses[id].map(s => `<button class="chip ${st.status === s.id ? 'on' : ''}" data-status="${s.id}" aria-pressed="${st.status === s.id}">${s.label}<i>${counts[s.id] || 0}</i></button>`).join('')}
    </div>
    <div class="toolbar">
      <input type="search" id="lq" placeholder="Фильтр в разделе…" aria-label="Фильтр в разделе" value="${esc(st.q)}">
      <button class="chip ${st.fav ? 'on' : ''}" id="lfav" aria-pressed="${st.fav}">♥ Избранное</button>
      <span class="spacer"></span>
      <label class="muted" for="lsort">Сортировка</label>
      <select id="lsort">${[['added', 'По дате добавления'], ['title', 'По названию'], ['year', 'По году'], ['rating', 'По моей оценке']].map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    ${items.length ? `<div class="grid">${items.map(tile).join('')}</div><p class="muted">Показано: ${items.length} из ${counts.all}</p>`
      : emptyBox(counts.all ? 'Ничего не найдено по этим фильтрам.' : `В разделе «${c.name}» пока пусто.`, !counts.all)}`;
  view.querySelectorAll('[data-status]').forEach(b => b.onclick = () => { st.status = b.dataset.status; render(); });
  $('#lfav').onclick = () => { st.fav = !st.fav; render(); };
  $('#lsort').onchange = e => { st.sort = e.target.value; render(); };
  let t; $('#lq').oninput = e => { clearTimeout(t); t = setTimeout(async () => { st.q = e.target.value.trim(); const pos = e.target.selectionStart; await render(); const i = $('#lq'); i.focus(); i.setSelectionRange(pos, pos); }, 250); };
}


/* ---------- подборки ---------- */
let collectionState = { q: '', category: 'all' };
const collectionCover = c => c.cover_path
  ? `<div class="collection-cover"><img loading="lazy" alt="" src="${esc(meta.coversUrl + encodeURIComponent(c.cover_path))}"></div>`
  : `<div class="collection-cover collection-cover-empty">${ico('collections')}</div>`;

async function renderCollections(view) {
  const rows = await api('collectionList');
  const filtered = rows.filter(c => !collectionState.q || c.title.toLocaleLowerCase('ru').includes(collectionState.q.toLocaleLowerCase('ru')));
  view.innerHTML = `
    <section class="banner slim"><div class="sec-head"><div><h1>Подборки</h1><p class="muted">Собирайте собственные коллекции из фильмов, сериалов, аниме, игр и книг.</p></div>
      <button class="btn primary" data-collection="create">${ico('plus')}Создать подборку</button></div></section>
    <div class="toolbar"><input id="collection-q" type="search" placeholder="Найти подборку…" value="${esc(collectionState.q)}" aria-label="Поиск подборок">
      <span class="spacer"></span><span class="muted">${rows.length} ${plural(rows.length, 'подборка', 'подборки', 'подборок')}</span></div>
    ${filtered.length ? `<div class="collection-grid">${filtered.map(c => `<a class="collection-card" data-title="${esc(c.title.toLocaleLowerCase('ru'))}" href="#/collections/${c.id}">
      ${collectionCover(c)}<div class="collection-card-body"><h3>${esc(c.title)}</h3><p>${esc(c.description || 'Без описания')}</p><span class="muted">${c.item_count} ${plural(c.item_count, 'произведение', 'произведения', 'произведений')}</span></div></a>`).join('')}</div>`
      : `<div class="empty">${ico('collections')}<p>${rows.length ? 'Подборки не найдены.' : 'Пока нет подборок. Создайте первую и соберите в ней любимые произведения.'}</p>${rows.length ? '' : '<button class="btn primary" data-collection="create">'+ico('plus')+'Создать подборку</button>'}</div>`}`;
  const q = $('#collection-q');
  q?.addEventListener('input', e => {
    collectionState.q = e.target.value;
    const term = collectionState.q.toLocaleLowerCase('ru');
    view.querySelectorAll('.collection-card').forEach(card => { card.hidden = !card.dataset.title.includes(term); });
  });
}

async function renderCollection(view, id) {
  const c = await api('collectionGet', id);
  if (!c) { view.innerHTML = emptyBox('Подборка не найдена.', false); return; }
  view.dataset.collectionId = id;
  const cats = meta.categories;
  const grouped = cats.map(catDef => ({ ...catDef, items: c.items.filter(it => it.category === catDef.id) })).filter(g => g.items.length);
  view.innerHTML = `
    <div class="crumbs"><button class="btn icon" data-collection="back" aria-label="Назад">${ico('back')}</button><a class="muted" href="#/collections">Подборки</a></div>
    <section class="collection-hero">${collectionCover(c)}<div class="collection-hero-info"><div class="row"><h1>${esc(c.title)}</h1><span class="muted">${c.item_count} ${plural(c.item_count, 'произведение', 'произведения', 'произведений')}</span></div>
      <p>${esc(c.description || 'Описание не добавлено.')}</p><div class="row"><button class="btn" data-collection="edit">${ico('edit')}Изменить</button>
      <button class="btn" data-collection="add">${ico('plus')}Добавить произведения</button><button class="btn danger" data-collection="delete">${ico('trash')}Удалить</button></div></div></section>
    ${c.items.length ? grouped.map(g => `<section class="collection-group"><div class="sec-head"><h2>${esc(g.name)}</h2><span class="muted">${g.items.length}</span></div>
      <div class="grid">${g.items.map((it, i) => `<div class="collection-item-wrap">${tile(it)}<div class="collection-item-actions"><button class="btn icon" data-collection="up" data-id="${it.id}" title="Переместить выше" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn icon" data-collection="down" data-id="${it.id}" title="Переместить ниже" ${i === g.items.length-1 ? 'disabled' : ''}>↓</button><button class="btn icon" data-collection="remove-item" data-id="${it.id}" title="Убрать из подборки">${ico('trash')}</button></div></div>`).join('')}</div></section>`).join('')
      : `<div class="empty">${ico('collections')}<p>В этой подборке пока нет произведений.</p><button class="btn primary" data-collection="add">${ico('plus')}Добавить из библиотеки</button></div>`}`;
}

function openCollectionForm(collection = null) {
  const dlg = document.createElement('dialog'); dlg.className = 'modal collection-dialog';
  dlg.innerHTML = `<form method="dialog" id="collection-form"><div class="modal-head"><h2>${collection ? 'Изменить подборку' : 'Новая подборка'}</h2><button class="btn icon" value="cancel" aria-label="Закрыть">×</button></div>
    <label>Название<input name="title" maxlength="100" required value="${esc(collection?.title || '')}" placeholder="Например, Космические истории"></label>
    <label>Описание<textarea name="description" rows="3" maxlength="2000" placeholder="Что объединяет эти произведения?">${esc(collection?.description || '')}</textarea></label>
    <div class="cover-edit"><div class="cover-preview">${collection?.cover_path ? `<img src="${esc(meta.coversUrl + encodeURIComponent(collection.cover_path))}" alt="">` : ico('collections')}</div><div><p class="muted">Обложка подборки</p><button type="button" class="btn" id="collection-cover">Выбрать изображение</button><button type="button" class="btn" id="collection-cover-clear">Убрать</button></div></div>
    <p class="form-error" id="collection-error"></p><div class="modal-actions"><button class="btn" value="cancel">Отмена</button><button class="btn primary" type="submit">Сохранить</button></div></form>`;
  document.body.append(dlg); const f = $('#collection-form', dlg); let cover = collection?.cover_path || null;
  $('#collection-cover', dlg).onclick = async () => { try { const r = await window.universe.pickCover(); if (r) { cover = r; $('.cover-preview', dlg).innerHTML = `<img src="${esc(meta.coversUrl + encodeURIComponent(cover))}" alt="">`; } } catch (e) { $('#collection-error', dlg).textContent = e.message; } };
  $('#collection-cover-clear', dlg).onclick = () => { cover = null; $('.cover-preview', dlg).innerHTML = ico('collections'); };
  f.onsubmit = async e => { e.preventDefault(); const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try { const data = { title: f.title.value, description: f.description.value, cover_path: cover };
      const saved = collection ? await api('collectionUpdate', collection.id, data) : await api('collectionCreate', data);
      dlg.close(); toast(collection ? 'Подборка обновлена' : 'Подборка создана'); location.hash = '#/collections/' + saved.id;
    } catch (err) { $('#collection-error', dlg).textContent = err.message; btn.disabled = false; }
  };
  dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); f.title.focus();
}

async function openCollectionItems(id) {
  const current = await api('collectionGet', id);
  const items = await api('list', { limit: 2000, sort: 'title' });
  const selected = new Set(current.items.map(x => x.id));
  const dlg = document.createElement('dialog'); dlg.className = 'modal collection-pick-dialog';
  dlg.innerHTML = `<form method="dialog" id="collection-pick"><div class="modal-head"><h2>Добавить произведения</h2><button class="btn icon" value="cancel" aria-label="Закрыть">×</button></div>
    <input id="collection-item-q" type="search" placeholder="Поиск по библиотеке…" aria-label="Поиск по библиотеке">
    <div class="collection-pick-list">${items.map(it => `<label class="collection-pick-row" data-title="${esc(it.title.toLocaleLowerCase('ru'))}" data-cat="${it.category}"><input type="checkbox" value="${it.id}" ${selected.has(it.id) ? 'checked' : ''}><span>${esc(it.title)}</span><small>${esc(cat(it.category).name)}</small></label>`).join('') || '<p class="muted">Библиотека пока пуста.</p>'}</div>
    <p class="form-error" id="collection-pick-error"></p><div class="modal-actions"><button class="btn" value="cancel">Отмена</button><button class="btn primary" type="submit">Сохранить выбор</button></div></form>`;
  document.body.append(dlg); const f = $('#collection-pick', dlg);
  $('#collection-item-q', dlg).oninput = e => { const q = e.target.value.toLocaleLowerCase('ru'); dlg.querySelectorAll('.collection-pick-row').forEach(r => r.hidden = !r.dataset.title.includes(q)); };
  f.onsubmit = async e => { e.preventDefault(); const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try { const chosen = new Set([...f.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value));
      for (const it of items) { if (chosen.has(it.id) && !selected.has(it.id)) await api('collectionAddItem', id, it.id); else if (!chosen.has(it.id) && selected.has(it.id)) await api('collectionRemoveItem', id, it.id); }
      dlg.close(); toast('Состав подборки сохранён'); await renderCollection($('#view'), id);
    } catch (err) { $('#collection-pick-error', dlg).textContent = err.message; btn.disabled = false; }
  };
  dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-collection]'); if (!b) return;
  const act = b.dataset.collection, id = $('#view')?.dataset.collectionId;
  try {
    if (act === 'create') openCollectionForm();
    else if (act === 'back') location.hash = '#/collections';
    else if (act === 'edit') openCollectionForm(await api('collectionGet', id));
    else if (act === 'add') await openCollectionItems(id);
    else if (act === 'delete') { const c = await api('collectionGet', id); if (prefs.confirmDelete !== '1' || confirm(`Удалить подборку «${c.title}»? Произведения останутся в библиотеке.`)) { await api('collectionDelete', id); toast('Подборка удалена'); location.hash = '#/collections'; } }
    else if (act === 'remove-item') { if (confirm('Убрать произведение из этой подборки?')) { await api('collectionRemoveItem', id, b.dataset.id); await renderCollection($('#view'), id); } }
    else if (act === 'up' || act === 'down') { const c = await api('collectionGet', id); const ids = c.items.map(x => x.id), i = ids.indexOf(b.dataset.id), j = i + (act === 'up' ? -1 : 1); if (j >= 0 && j < ids.length) { [ids[i], ids[j]] = [ids[j], ids[i]]; await api('collectionReorder', id, ids); await renderCollection($('#view'), id); } }
  } catch (err) { fail(err); }
});

/* ---------- заметки ---------- */
let noteQuery = '';
const noteTypes = { opinion: 'Краткое мнение', review: 'Рецензия', thought: 'Мысль' };
// Небольшой безопасный Markdown-рендерер без внешних зависимостей.
function renderMarkdown(source = '') {
  const inline = value => {
    let x = esc(value);
    x = x.replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
      .replace(/(^|[^_])_([^_]+)_/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return x;
  };
  const lines = String(source).replace(/\r/g, '').split('\n');
  const out = []; let para = [], list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    const h = line.match(/^(#{1,3})\s+(.+)$/), ul = line.match(/^\s*[-*+]\s+(.+)$/), ol = line.match(/^\s*\d+\.\s+(.+)$/), quote = line.match(/^>\s?(.*)$/);
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if (h) { flushPara(); flushList(); const n = h[1].length; out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
    if (ul || ol) { flushPara(); const type = ul ? 'ul' : 'ol'; if (list !== type) { flushList(); list = type; out.push(`<${type}>`); } out.push(`<li>${inline((ul || ol)[1])}</li>`); continue; }
    if (quote) { flushPara(); flushList(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }
    if (/^---+$/.test(line.trim())) { flushPara(); flushList(); out.push('<hr>'); continue; }
    flushList(); para.push(line);
  }
  flushPara(); flushList(); return out.join('') || '<p class="muted">Предпросмотр появится здесь…</p>';
}
async function renderNotes(view) {
  const notes = await api('noteList', { q: noteQuery });
  view.innerHTML = `
    <section class="banner slim"><div><h1>Заметки</h1><p class="muted">Мысли, рецензии и впечатления о ваших мирах.</p></div></section>
    <div class="toolbar notes-toolbar">
      <input id="note-q" type="search" placeholder="Поиск по заметкам, тегам и произведениям…" value="${esc(noteQuery)}" aria-label="Поиск по заметкам">
      <span class="spacer"></span><span class="muted">${notes.length} ${plural(notes.length,'заметка','заметки','заметок')}</span>
      <button class="btn primary" data-note="new">${ico('plus')}Новая заметка</button>
    </div>
    ${notes.length ? `<div class="notes-grid">${notes.map(n => `<article class="note-card">
      <div class="note-card-top"><span class="note-kind">${esc(noteTypes[n.note_type] || noteTypes.opinion)}</span>
        <time>${fmtDate(n.updated_at)}</time></div>
      <h2>${esc(n.title)}</h2>
      ${n.media_title ? `<a class="note-media" href="#/item/${esc(n.media_id)}">${ico(n.media_category || 'movie')}${esc(n.media_title)}</a>` : ''}
      ${n.is_spoiler ? `<div class="note-spoiler" data-spoiler="${esc(n.id)}"><span>Содержит спойлер</span><button class="btn" data-note="reveal" data-id="${esc(n.id)}">Показать текст</button><p hidden>${esc(n.body)}</p></div>` : `<div class="note-body markdown-body">${renderMarkdown(n.body || 'Пока без текста.')}</div>`}
      ${n.tags.length ? `<div class="note-tags">${n.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="note-actions"><button class="btn" data-note="edit" data-id="${esc(n.id)}">${ico('edit')}Изменить</button><button class="btn danger" data-note="delete" data-id="${esc(n.id)}">${ico('trash')}Удалить</button></div>
    </article>`).join('')}</div>` : `<div class="empty">${ico('notes')}<p>${noteQuery ? 'По вашему запросу ничего не найдено.' : 'Здесь будут ваши мысли, рецензии и заметки к произведениям.'}</p><button class="btn primary" data-note="new">${ico('plus')}Создать первую заметку</button></div>`}`;
  let timer; $('#note-q').oninput = e => { clearTimeout(timer); timer = setTimeout(async () => { noteQuery = e.target.value.trim(); await renderNotes($('#view')); const el = $('#note-q'); el.focus(); el.setSelectionRange(el.value.length,el.value.length); }, 220); };
}
async function openNoteForm(note = null) {
  const items = await api('list', { limit: 2000, sort: 'title' });
  const dlg = document.createElement('dialog'); dlg.className = 'collection-dialog note-dialog note-editor-dialog';
  dlg.innerHTML = `<form id="note-form" method="dialog">
    <div class="modal-head"><div><h2>${note ? 'Редактировать заметку' : 'Новая заметка'}</h2><p class="muted">Markdown поддерживается · предпросмотр обновляется автоматически</p></div><button class="btn icon" value="cancel" aria-label="Закрыть">×</button></div>
    <label>Заголовок<input name="title" maxlength="160" required value="${esc(note?.title || '')}" placeholder="Например, почему этот фильм запомнился"></label>
    <div class="note-editor-meta">
      <label>Тип заметки<select name="note_type">${Object.entries(noteTypes).map(([v,l])=>`<option value="${v}" ${note?.note_type===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>Связать с произведением<select name="media_id"><option value="">Без привязки</option>${items.map(it=>`<option value="${esc(it.id)}" ${note?.media_id===it.id?'selected':''}>${esc(it.title)} · ${esc(cat(it.category).name)}</option>`).join('')}</select></label>
    </div>
    <label>Текст заметки</label>
    <div class="md-toolbar" role="toolbar" aria-label="Форматирование Markdown">
      <button type="button" class="btn" data-md="bold" title="Жирный"><b>B</b></button><button type="button" class="btn" data-md="italic" title="Курсив"><i>I</i></button><button type="button" class="btn" data-md="strike" title="Зачёркнутый"><s>S</s></button><button type="button" class="btn" data-md="code" title="Код">&lt;/&gt;</button>
      <span></span><button type="button" class="btn" data-md="h2">H2</button><button type="button" class="btn" data-md="quote">❞</button><button type="button" class="btn" data-md="ul">• Список</button><button type="button" class="btn" data-md="ol">1. Список</button><button type="button" class="btn" data-md="link">↗ Ссылка</button>
    </div>
    <div class="note-editor-workspace">
      <div class="note-editor-pane"><div class="note-pane-title">РЕДАКТОР</div><textarea name="body" id="note-markdown" rows="14" maxlength="20000" placeholder="# Заголовок\n\nВаши мысли…\n\n**Жирный текст**, *курсив*, списки и ссылки.">${esc(note?.body || '')}</textarea></div>
      <div class="note-preview-pane"><div class="note-pane-title">ПРЕДПРОСМОТР</div><div id="note-preview" class="markdown-body note-preview-content"></div></div>
    </div>
    <label>Теги <input name="tags" value="${esc((note?.tags || []).join(', '))}" placeholder="фантастика, любимое, пересмотреть"></label>
    <label class="note-check"><input type="checkbox" name="is_spoiler" ${note?.is_spoiler?'checked':''}> Содержит спойлеры — скрывать текст в списке</label>
    <p class="form-error" id="note-error"></p><div class="modal-actions"><button class="btn" value="cancel">Отмена</button><button class="btn primary" type="submit">Сохранить заметку</button></div>
  </form>`;
  document.body.append(dlg); const f = $('#note-form',dlg), editor = $('#note-markdown',dlg), preview = $('#note-preview',dlg);
  const updatePreview = () => { preview.innerHTML = renderMarkdown(editor.value); };
  updatePreview(); editor.addEventListener('input', updatePreview);
  const wrappers = { bold:['**','**','жирный текст'], italic:['*','*','курсив'], strike:['~~','~~','зачёркнутый текст'], code:['`','`','код'], h2:['## ','','Заголовок'], quote:['> ','','Цитата'], ul:['- ','','элемент списка'], ol:['1. ','','элемент списка'], link:['[','](https://example.com)','текст ссылки'] };
  dlg.querySelectorAll('[data-md]').forEach(btn => btn.addEventListener('click', () => {
    const [before, after, sample] = wrappers[btn.dataset.md], a = editor.selectionStart, b = editor.selectionEnd, selected = editor.value.slice(a,b) || sample;
    const prefix = ['h2','quote','ul','ol'].includes(btn.dataset.md) ? editor.value.slice(0,a).endsWith('\n') || a===0 ? '' : '\n' : '';
    const insert = prefix + before + selected + after; editor.setRangeText(insert,a,b,'select'); editor.focus(); updatePreview();
  }));
  editor.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && ['b','i','k'].includes(e.key.toLowerCase())) { e.preventDefault(); dlg.querySelector(`[data-md="${({b:'bold',i:'italic',k:'link'})[e.key.toLowerCase()]}"]`).click(); }
  });
  f.onsubmit = async e => { e.preventDefault(); const data = Object.fromEntries(new FormData(f)); data.is_spoiler = f.elements.is_spoiler.checked; data.tags = data.tags.split(',').map(x=>x.trim()).filter(Boolean);
    const submit=f.querySelector('[type=submit]'); submit.disabled=true;
    try { if(note) await api('noteUpdate',note.id,data); else await api('noteCreate',data); dlg.close(); toast('Заметка сохранена'); await renderNotes($('#view')); }
    catch(err){ $('#note-error',dlg).textContent=err.message; submit.disabled=false; }
  };
  dlg.addEventListener('close',()=>dlg.remove()); dlg.showModal();
}
document.addEventListener('click', async e => {
  const b=e.target.closest('[data-note]'); if(!b) return;
  const act=b.dataset.note,id=b.dataset.id;
  try {
    if(act==='new') await openNoteForm();
    else if(act==='edit') await openNoteForm(await api('noteGet',id));
    else if(act==='delete' && confirm('Удалить эту заметку?')) { await api('noteDelete',id); toast('Заметка удалена'); await renderNotes($('#view')); }
    else if(act==='reveal') { const box=b.closest('.note-spoiler'); box.querySelector('p').hidden=false; b.remove(); box.querySelector('span').textContent='Спойлер'; }
  } catch(err){ fail(err); }
});

/* ---------- результаты поиска ---------- */
async function renderSearch(view, q) {
  const items = await api('list', { q, limit: 200 });
  view.innerHTML = `<h1>Поиск: «${esc(q)}»</h1><p class="muted">Найдено: ${items.length}</p>
    ${items.length ? `<div class="grid">${items.map(tile).join('')}</div>` : emptyBox('В коллекции ничего не найдено. Можно добавить это вручную или найти в каталоге.')}`;
  const add = view.querySelector('[data-act="add"]');
  if (add) {
    add.dataset.title = q;
    add.insertAdjacentHTML('afterend', `<button class="btn" data-act="tmdb" data-q="${esc(q)}" style="margin-left:8px">${ico('search')}Найти «${esc(q)}» в TMDB</button>`);
  }
}

/* ---------- карточка произведения ---------- */
const toTen = (v, max) => v * 10 / max;
async function renderItem(view, id) {
  const it = await api('get', id);
  if (!it) { view.innerHTML = emptyBox('Запись не найдена.', false); return; }
  const c = cat(it.category);
  const mine = it.rating;
  view.innerHTML = `
    <div class="crumbs"><button class="btn icon" data-act="back" aria-label="Назад">${ico('back')}</button><a class="muted" href="#/lib/${c.id}">${c.name}</a></div>
    <div class="item-head">${poster(it)}
      <div>
        <h1 class="item-title">${esc(it.title)}</h1>
        <div class="meta-line">${[it.release_year, it.genres.join(', '), it.country].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</div>
        <div class="row">
          <select class="status-sel" id="st" aria-label="Статус">${meta.statuses[it.category].map(s => `<option value="${s.id}" ${s.id === it.status ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
          <button class="btn ${it.is_favorite ? 'on' : ''}" data-act="fav" aria-pressed="${!!it.is_favorite}">${ico('heart')}${it.is_favorite ? 'В избранном' : 'В избранное'}</button>
          <button class="btn" data-act="edit">${ico('edit')}Изменить</button>
          <button class="btn danger" data-act="del">${ico('trash')}Удалить</button>
        </div>
        <div class="rate-tiles">
          <div class="rtile mine"><small>Моя оценка</small><b>${mine != null ? '★ ' + fmtNum(mine) : '—'}</b><span class="muted"> / 10</span>${mine != null ? `<div class="bar"><i style="width:${mine * 10}%"></i></div>` : ''}</div>
          ${it.external.map(r => { const d = mine != null ? mine - toTen(r.value, r.scale_max) : null;
            return `<div class="rtile"><small>${esc(r.source)}</small><b>${fmtNum(r.value)}</b><span class="muted"> / ${fmtNum(r.scale_max)}</span>
              ${d != null ? `<em class="delta ${d >= 0 ? 'up' : 'down'}">Моя ${d >= 0 ? 'выше' : 'ниже'} на ${fmtNum(Math.abs(Math.round(d * 10) / 10))}</em>` : ''}
              <em>${fmtDate(r.fetched_at)}${r.vote_count != null ? ' · ' + r.vote_count.toLocaleString('ru-RU') + ' гол.' : ''}</em></div>`; }).join('')}
          ${it.external.length ? '' : '<div class="rtile"><small>Внешние оценки</small><em>Не добавлены — см. вкладку «Оценки»</em></div>'}
        </div>
      </div></div>
    <div class="tabs" role="tablist">${[['overview', 'Обзор'], ['ratings', 'Оценки'], ['history', 'История']].map(([k, l]) => `<button class="tab ${itemTab === k ? 'on' : ''}" role="tab" aria-selected="${itemTab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div id="tabbody"></div>`;
  view.dataset.id = id;
  const body = $('#tabbody');
  if (itemTab === 'overview') {
    const evs = await api('calendarList', { mediaId: id, limit: 20 });
    body.innerHTML = `${it.description ? `<p style="max-width:720px">${esc(it.description)}</p>` : '<p class="muted">Описание не заполнено.</p>'}
      <dl class="info">${[[c.creator, it.creator], ['Оригинальное название', it.original_title], ['Год', it.release_year], ['Страна', it.country], ['Жанры', it.genres.join(', ')], ['Статус', statusLabel(it.category, it.status)], ['Добавлено', fmtDate(it.created_at)]]
        .filter(r => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <div class="panel cal-item" style="max-width:640px;margin-top:18px"><div class="cal-day-head"><h3>В календаре</h3>
        <button class="btn" data-act="cal-plan">${ico('calendar')}Запланировать</button></div>
        ${evs.length ? `<ul class="feed">${evs.map(ev => `<li class="k-${ev.kind}${ev.done ? ' cal-done' : ''}"><a href="#/calendar" data-cal-open="${ev.event_date}">${esc(fmtLong(ev.event_date))}</a><span class="muted">${esc(calKind(ev.kind).label)}${ev.done ? ' · выполнено' : ''}</span></li>`).join('')}</ul>` : '<p class="muted">Пока ничего не запланировано.</p>'}</div>`;
  } else if (itemTab === 'ratings') {
    body.innerHTML = `
      <div class="panel"><h3>Личная оценка</h3>
        <div class="range-row"><input type="range" id="rg" min="0.5" max="10" step="0.5" value="${mine ?? 7}" aria-label="Личная оценка"><output id="ro" for="rg">${fmtNum(mine ?? 7)}</output>
          <button class="btn primary" data-act="rate">Сохранить</button>${mine != null ? '<button class="btn" data-act="unrate">Убрать оценку</button>' : ''}</div></div>
      <div class="panel"><h3>Внешние оценки</h3>
        <p class="muted">Каждый источник хранится отдельно и не смешивается с личной оценкой. Пока значения вводятся вручную — с указанием источника.</p>
        ${it.external.length ? `<table class="ext"><thead><tr><th>Источник</th><th>Оценка</th><th>Голоса</th><th>Получено</th><th></th></tr></thead><tbody>${it.external.map(r => `<tr>
          <td>${r.source_url ? `<span title="${esc(r.source_url)}">${esc(r.source)} ↗</span>` : esc(r.source)}</td><td>${fmtNum(r.value)} / ${fmtNum(r.scale_max)}</td>
          <td>${r.vote_count != null ? r.vote_count.toLocaleString('ru-RU') : '—'}</td><td>${fmtDate(r.fetched_at)}</td>
          <td><button class="btn icon" data-act="delext" data-id="${r.id}" aria-label="Удалить оценку ${esc(r.source)}">${ico('trash')}</button></td></tr>`).join('')}</tbody></table>` : ''}
        <form class="inl" id="extf" style="margin-top:12px">
          <input name="source" class="wide" list="srcs" placeholder="Источник (IMDb, Кинопоиск…)" required aria-label="Источник">
          <datalist id="srcs">${['IMDb', 'Кинопоиск', 'TMDB', 'AniList', 'RAWG', 'Metacritic', 'Goodreads', 'Google Books'].map(s => `<option value="${s}">`).join('')}</datalist>
          <input name="value" type="number" step="0.1" min="0" placeholder="Значение" required aria-label="Значение">
          <input name="scale_max" type="number" step="any" min="1" value="10" aria-label="Максимум шкалы" title="Максимум шкалы">
          <input name="vote_count" type="number" min="0" placeholder="Голосов" aria-label="Число голосов">
          <input name="source_url" class="wide" placeholder="Ссылка (необязательно)" aria-label="Ссылка">
          <button class="btn primary">${ico('plus')}Добавить</button></form>
        <p class="err" id="exterr" role="alert"></p></div>`;
    const rg = $('#rg'); rg.oninput = () => { $('#ro').textContent = fmtNum(Number(rg.value)); };
    $('#extf').onsubmit = async e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      try { await api('saveExternalRating', id, f); toast('Внешняя оценка сохранена'); render(); } catch (err) { $('#exterr').textContent = err.message; }
    };
  } else {
    const hist = await api('history', id);
    body.innerHTML = hist.length ? `<ul class="feed" style="max-width:640px">${hist.map(e => `<li>${(EVENT_TEXT[e.type] || (() => e.type))({ ...e, category: it.category })}<time>${fmtDateTime(e.created_at)}</time></li>`).join('')}</ul>` : '<p class="muted">История пуста.</p>';
  }
  $('#st').onchange = async e => { try { await api('setStatus', id, e.target.value); toast('Статус обновлён'); render(); } catch (err) { fail(err); } };
  view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { itemTab = b.dataset.tab; render(); });
}

/* ---------- форма добавления / редактирования ---------- */
let formCover = null;
function openForm({ item = null, category = 'movie', title = '' } = {}) {
  formCover = item ? item.cover_path : null;
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-labelledby', 'dt');
  const cur = item ? item.category : category;
  dlg.innerHTML = `<form class="dlg" id="mf" novalidate>
    <h2 id="dt">${item ? 'Изменить запись' : 'Добавить в коллекцию'}</h2>
    <div class="fields">
      <label class="f">Раздел<select name="category" ${item ? 'disabled' : ''}>${meta.categories.map(c => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
      <label class="f">Статус<select name="status" ${item ? 'disabled' : ''}></select></label>
      <label class="f full">Название *<input name="title" required maxlength="200" value="${esc(item ? item.title : title)}"></label>
      <label class="f">Оригинальное название<input name="original_title" maxlength="200" value="${esc(item?.original_title)}"></label>
      <label class="f">Год<input name="release_year" type="number" min="1800" max="2100" value="${esc(item?.release_year)}"></label>
      <label class="f"><span id="cl">Режиссёр</span><input name="creator" maxlength="200" value="${esc(item?.creator)}"></label>
      <label class="f">Страна<input name="country" maxlength="100" value="${esc(item?.country)}"></label>
      <label class="f full">Жанры (через запятую)<input name="genres" value="${esc(item?.genres.join(', '))}"></label>
      <label class="f full">Описание<textarea name="description" maxlength="4000">${esc(item?.description)}</textarea></label>
      ${item ? '' : '<label class="f">Моя оценка (0,5–10)<input name="rating" type="number" min="0.5" max="10" step="0.5"></label>'}
      <div class="f">Обложка<div class="row"><button type="button" class="btn" id="pc">Выбрать файл…</button><button type="button" class="btn" id="rc" hidden>Убрать</button><span id="cn" class="muted"></span></div></div>
    </div>
    <p class="err" id="ferr" role="alert"></p>
    <div class="dlg-foot"><button type="button" class="btn" id="cx">Отмена</button><button class="btn primary">${item ? 'Сохранить' : 'Добавить'}</button></div></form>`;
  document.body.append(dlg);
  const f = $('#mf', dlg);
  const sync = () => {
    const c = f.category.value;
    $('#cl', dlg).textContent = cat(c).creator;
    if (!item) f.status.innerHTML = meta.statuses[c].map(s => `<option value="${s.id}">${s.label}</option>`).join('');
    else f.status.innerHTML = `<option>${esc(statusLabel(item.category, item.status))}</option>`;
  };
  const coverUi = () => { $('#cn', dlg).textContent = formCover ? 'Обложка выбрана' : 'Без обложки (будет заставка)'; $('#rc', dlg).hidden = !formCover; };
  f.category.onchange = sync; sync(); coverUi();
  $('#pc', dlg).onclick = async () => { try { const n = await window.universe.pickCover(); if (n) { formCover = n; coverUi(); } } catch (e) { $('#ferr', dlg).textContent = e.message; } };
  $('#rc', dlg).onclick = () => { formCover = null; coverUi(); };
  $('#cx', dlg).onclick = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
  f.onsubmit = async e => {
    e.preventDefault();
    if (!f.title.value.trim()) { $('#ferr', dlg).textContent = 'Укажите название'; f.title.focus(); return; }
    const data = Object.fromEntries(new FormData(f));
    if (item) { delete data.category; delete data.status; }
    else { data.category = f.category.value; data.status = f.status.value; }
    data.cover_path = formCover;
    try {
      const saved = item ? await api('update', item.id, data) : await api('create', data);
      dlg.close(); toast(item ? 'Изменения сохранены' : 'Добавлено в коллекцию');
      if (item) render(); else location.hash = '#/item/' + saved.id;
    } catch (err) { $('#ferr', dlg).textContent = err.message; }
  };
  dlg.showModal(); f.title.focus();
}

/* ---------- каталог TMDB ---------- */
const TMDB_CATS = ['movie', 'series', 'anime', 'cartoon'];
const tmdbApi = async (name, ...a) => { const r = await window.universe.tmdb(name, ...a); if (name === 'importItem') notifyChanged(); return r; };
function openTmdb({ q = '' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'tmdb';
  dlg.setAttribute('aria-labelledby', 'tt');
  dlg.innerHTML = `<div class="dlg">
    <div class="dlg-top"><h2 id="tt">Найти в TMDB</h2>
      <button class="btn icon" id="tkey" aria-label="Ключ TMDB" title="Ключ TMDB" hidden>${ico('settings')}</button>
      <button class="btn icon" id="tx" aria-label="Закрыть">✕</button></div>
    <div id="tbody"></div>
    <p class="attr">Этот продукт использует API TMDB, но не одобрен и не сертифицирован TMDB. Данные сохраняются в вашей коллекции и доступны без интернета.</p>
  </div>`;
  document.body.append(dlg);
  const body = $('#tbody', dlg);
  dlg.addEventListener('close', () => dlg.remove());
  $('#tx', dlg).onclick = () => dlg.close();

  const showKey = (hasKey) => {
    $('#tkey', dlg).hidden = true;
    body.innerHTML = `<div class="tsetup">
      <p><b>Нужен бесплатный ключ TMDB</b> — это делается один раз:</p>
      <ol>
        <li>Зарегистрируйтесь на themoviedb.org (бесплатно).</li>
        <li>Откройте Настройки → API и запросите ключ для личного использования.</li>
        <li>Скопируйте «API Key» и вставьте ниже.</li>
      </ol>
      <div class="row"><button class="btn" id="kpage">Открыть страницу ключа</button></div>
      <form class="inl" id="kf" style="margin-top:12px">
        <input name="key" class="wide" type="password" autocomplete="off" spellcheck="false" placeholder="API Key" aria-label="Ключ TMDB" required>
        <button class="btn primary">Сохранить</button>
        ${hasKey ? '<button type="button" class="btn danger" id="kdel">Удалить ключ</button><button type="button" class="btn" id="kback">Назад</button>' : ''}
      </form>
      <p class="muted">Ключ хранится только на этом компьютере в зашифрованном виде. Без него программа работает как обычно — просто без поиска в каталоге.</p>
      <p class="err" id="kerr" role="alert"></p></div>`;
    $('#kpage', dlg).onclick = () => tmdbApi('openKeyPage').catch(fail);
    $('#kf', dlg).onsubmit = async e => {
      e.preventDefault();
      const btn = e.target.querySelector('.primary'); btn.disabled = true;
      try {
        const r = await tmdbApi('setKey', new FormData(e.target).get('key'));
        toast(r.verified ? 'Ключ принят' : 'Ключ сохранён, проверим при первом поиске');
        showSearch();
      } catch (err) { $('#kerr', dlg).textContent = err.message; btn.disabled = false; }
    };
    if (hasKey) {
      $('#kdel', dlg).onclick = async () => { try { await tmdbApi('setKey', ''); toast('Ключ удалён'); showKey(false); } catch (err) { fail(err); } };
      $('#kback', dlg).onclick = showSearch;
    }
  };

  const typeName = t => (t === 'tv' ? 'Сериал' : 'Фильм');
  const resultRow = (r, i) => `<li class="tres" data-i="${i}">
    ${r.thumb ? `<img alt="" src="${esc(r.thumb)}">` : `<div class="tph">${ico('movie')}</div>`}
    <div class="tinfo"><b>${esc(r.title)}</b>
      <span class="muted">${[r.year, typeName(r.tmdb_type), r.rating != null ? 'TMDB ' + fmtNum(r.rating) : ''].filter(Boolean).join(' · ')}</span>
      ${r.original_title && r.original_title !== r.title ? `<span class="muted">${esc(r.original_title)}</span>` : ''}
      <p>${r.overview ? esc(r.overview) : '<i>Описания нет</i>'}</p></div>
    <div class="tact">${r.owned
      ? `<a class="btn" href="#/item/${r.owned}" data-close>Уже в коллекции</a>`
      : `<select aria-label="Раздел">${TMDB_CATS.map(c => `<option value="${c}" ${c === r.suggest ? 'selected' : ''}>${cat(c).name}</option>`).join('')}</select>
         <button class="btn primary" data-add>${ico('plus')}Добавить</button>`}</div></li>`;

  const showSearch = () => {
    $('#tkey', dlg).hidden = false;
    body.innerHTML = `<form class="inl" id="tf" role="search">
        <input name="q" class="wide" placeholder="Название фильма или сериала…" aria-label="Название" autocomplete="off" value="${esc(q)}" required>
        <button class="btn primary" id="tgo">${ico('search')}Найти</button></form>
      <div id="tstate" class="muted" role="status" aria-live="polite"></div>
      <ul class="tlist" id="tlist"></ul>`;
    const state = $('#tstate', dlg), list = $('#tlist', dlg);
    let results = [];
    const run = async () => {
      const text = $('#tf', dlg).q.value.trim(); if (!text) return;
      list.innerHTML = '';
      if (!navigator.onLine) { state.className = 'err'; state.textContent = 'Нет интернета. Поиск в каталоге недоступен, добавить запись можно вручную (Ctrl+N) — всё остальное работает.'; return; }
      state.className = 'muted'; state.textContent = 'Ищем…'; $('#tgo', dlg).disabled = true;
      try {
        results = await tmdbApi('search', text);
        state.textContent = results.length ? '' : 'Ничего не найдено. Попробуйте другое название или оригинальное.';
        list.innerHTML = results.map(resultRow).join('');
      } catch (err) {
        state.className = 'err'; state.textContent = err.message;
        if (/ключ/i.test(err.message)) showKeyLinkOnError();
      } finally { $('#tgo', dlg).disabled = false; }
    };
    const showKeyLinkOnError = () => state.insertAdjacentHTML('beforeend', ' <button class="btn" id="tfix">Изменить ключ</button>');
    state.addEventListener('click', e => { if (e.target.id === 'tfix') showKey(true); });
    $('#tf', dlg).onsubmit = e => { e.preventDefault(); run(); };
    list.addEventListener('click', async e => {
      if (e.target.closest('[data-close]')) { dlg.close(); return; }
      const btn = e.target.closest('[data-add]'); if (!btn) return;
      const li = btn.closest('.tres'), r = results[Number(li.dataset.i)];
      btn.disabled = true; btn.lastChild.textContent = 'Добавляем…';
      try {
        const out = await tmdbApi('importItem', { tmdb_type: r.tmdb_type, tmdb_id: r.tmdb_id, category: li.querySelector('select').value });
        dlg.close();
        toast(out.duplicate ? 'Уже было в коллекции' : out.coverSaved ? 'Добавлено вместе с постером' : 'Добавлено, но постер скачать не удалось');
        location.hash = '#/item/' + out.id;
      } catch (err) { state.className = 'err'; state.textContent = err.message; btn.disabled = false; btn.lastChild.textContent = 'Добавить'; }
    });
    if (q) run();
  };

  $('#tkey', dlg).onclick = () => showKey(true);
  dlg.showModal();
  tmdbApi('status').then(st => (st.hasKey ? showSearch() : showKey(false))).catch(err => { body.innerHTML = `<p class="err">${esc(err.message)}</p>`; });
}

/* ---------- календарь ---------- */
const pad2 = n => String(n).padStart(2, '0');
const toYmd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fromYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = fromYmd(s); d.setDate(d.getDate() + n); return toYmd(d); };
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const fmtLong = s => fromYmd(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const calKind = id => meta.calendarKinds.find(k => k.id === id);
const kindIcon = k => ({ premiere: 'collections', personal: 'user' }[k] || k);
const GROUPS = [['all', 'Все типы'], ['plan', 'Запланировано'], ['premiere', 'Премьеры'], ['personal', 'Личные']];

const calState = { y: null, m: null, sel: null, cat: 'all', group: 'all', hideDone: false };
let calCache = { events: [], upcoming: [] };
function calInit() {
  if (calState.sel) return;
  const t = new Date();
  Object.assign(calState, { y: t.getFullYear(), m: t.getMonth(), sel: toYmd(t) });
}
function calGoto(date) { // выставляет месяц и выбранный день
  const d = fromYmd(date);
  Object.assign(calState, { y: d.getFullYear(), m: d.getMonth(), sel: date });
}
function gridRange(y, m) { // 6 недель, неделя с понедельника
  const first = new Date(y, m, 1), offset = (first.getDay() + 6) % 7;
  const start = new Date(y, m, 1 - offset), end = new Date(y, m, 1 - offset + 41);
  return { start: toYmd(start), end: toYmd(end) };
}

async function renderCalendar(view) {
  calInit();
  const c = calState, { start, end } = gridRange(c.y, c.m);
  const filt = { category: c.cat, group: c.group };
  const today = toYmd(new Date());
  const [events, upcoming] = await Promise.all([
    api('calendarList', { ...filt, hideDone: c.hideDone, from: start, to: end }),
    api('calendarList', { ...filt, hideDone: true, from: today, to: addDays(today, 14), limit: 8 }),
  ]);
  calCache = { events, upcoming, start, end };
  const prefix = `${c.y}-${pad2(c.m + 1)}`;
  const monthEvents = events.filter(e => e.event_date.startsWith(prefix));
  const doneN = monthEvents.filter(e => e.done).length;

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const date = addDays(start, i), d = fromYmd(date);
    const evs = events.filter(e => e.event_date === date);
    const out = d.getMonth() !== c.m;
    cells.push(`<button type="button" class="cal-cell${out ? ' out' : ''}${date === today ? ' today' : ''}${date === c.sel ? ' sel' : ''}" data-cal="day" data-date="${date}" aria-pressed="${date === c.sel}"
      aria-label="${esc(fmtLong(date))}${evs.length ? ', событий: ' + evs.length : ''}">
      <span class="cal-num">${d.getDate()}</span>
      <span class="cal-evs">${evs.slice(0, 3).map(e => `<span class="cal-pill k-${e.kind}${e.done ? ' done' : ''}"><i></i>${esc(e.title)}</span>`).join('')}</span>
      ${evs.length > 3 ? `<span class="cal-more">ещё ${evs.length - 3}</span>` : ''}</button>`);
  }
  view.innerHTML = `
    <section class="banner slim cal-banner"><h1>Календарь</h1>
      <div class="muted">${MONTHS[c.m]} ${c.y}: ${monthEvents.length ? `${monthEvents.length} ${plural(monthEvents.length, 'событие', 'события', 'событий')}, выполнено ${doneN}` : 'событий нет'}</div></section>
    <div class="cal-bar">
      <div class="cal-nav">
        <button class="btn icon" data-cal="prev" aria-label="Предыдущий месяц">${ico('chevL')}</button>
        <h2 class="cal-title" aria-live="polite">${MONTHS[c.m]} ${c.y}</h2>
        <button class="btn icon" data-cal="next" aria-label="Следующий месяц">${ico('chevR')}</button>
        <button class="btn" data-cal="today">Сегодня</button>
      </div>
      <button class="btn primary" data-cal="add">${ico('plus')}Добавить событие</button>
    </div>
    <div class="toolbar cal-filters" role="group" aria-label="Фильтры календаря">
      ${[['all', 'Все разделы'], ...meta.categories.map(x => [x.id, x.name])].map(([id, n]) => `<button class="chip ${c.cat === id ? 'on' : ''}" data-cal="cat" data-v="${id}" aria-pressed="${c.cat === id}">${n}</button>`).join('')}
      <span class="cal-sep"></span>
      ${GROUPS.map(([id, n]) => `<button class="chip ${c.group === id ? 'on' : ''}" data-cal="group" data-v="${id}" aria-pressed="${c.group === id}">${n}</button>`).join('')}
      <span class="cal-sep"></span>
      <button class="chip ${c.hideDone ? 'on' : ''}" data-cal="hide" aria-pressed="${c.hideDone}">Скрыть выполненные</button>
    </div>
    <div class="cal-layout">
      <section class="cal-main" aria-label="Сетка календаря">
        <div class="cal-head" aria-hidden="true">${WEEKDAYS.map((w, i) => `<span class="${i > 4 ? 'we' : ''}">${w}</span>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
        <ul class="cal-legend" aria-label="Цвета типов событий">${meta.calendarKinds.map(k => `<li class="k-${k.id}"><i></i>${k.label}</li>`).join('')}</ul>
      </section>
      <aside class="cal-side" id="cal-side">${calSideHtml()}</aside>
    </div>`;
}

function calEventHtml(e) {
  const k = calKind(e.kind);
  return `<article class="cal-ev k-${e.kind}${e.done ? ' done' : ''}">
    <button class="cal-check" data-cal="done" data-id="${e.id}" role="checkbox" aria-checked="${e.done}" aria-label="${e.done ? 'Снять отметку «выполнено»' : 'Отметить выполненным'}: ${esc(e.title)}">${ico('check')}</button>
    <div class="cal-ev-body">
      <b>${esc(e.title)}</b>
      <span class="cal-kind">${ico(kindIcon(e.kind))}${k.label}${e.done ? ' · выполнено' : ''}</span>
      ${e.description ? `<p>${esc(e.description)}</p>` : ''}
      ${e.media_id ? `<a class="btn cal-open" href="#/item/${e.media_id}">${ico(e.media_category || 'movie')}Открыть карточку${e.media_title && e.media_title !== e.title ? ': ' + esc(e.media_title) : ''}</a>` : ''}
    </div>
    <div class="cal-ev-act">
      <button class="btn icon" data-cal="edit" data-id="${e.id}" aria-label="Изменить событие ${esc(e.title)}" title="Изменить">${ico('edit')}</button>
      <button class="btn icon danger" data-cal="del" data-id="${e.id}" aria-label="Удалить событие ${esc(e.title)}" title="Удалить">${ico('trash')}</button>
    </div></article>`;
}
function calSideHtml() {
  const sel = calState.sel, today = toYmd(new Date());
  const evs = calCache.events.filter(e => e.event_date === sel);
  const label = fromYmd(sel).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  const rel = d => d === today ? 'Сегодня' : d === addDays(today, 1) ? 'Завтра' : fromYmd(d).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
  return `<div class="panel cal-day"><div class="cal-day-head"><div><h3>${esc(label[0].toUpperCase() + label.slice(1))}</h3>
      <span class="muted">${evs.length ? `${evs.length} ${plural(evs.length, 'событие', 'события', 'событий')}` : 'Событий нет'}${sel === today ? ' · сегодня' : ''}</span></div>
      <button class="btn" data-cal="add" aria-label="Добавить событие на выбранную дату">${ico('plus')}Добавить</button></div>
    ${evs.length ? `<div class="cal-evlist">${evs.map(calEventHtml).join('')}</div>` : '<p class="muted cal-none">На этот день ничего не запланировано.</p>'}</div>
    <div class="panel"><h3>Ближайшие 14 дней</h3>
    ${calCache.upcoming.length ? `<ul class="cal-up">${calCache.upcoming.map(e => `<li><button type="button" class="cal-up-row k-${e.kind}" data-cal="goto" data-date="${e.event_date}"><i></i><span class="cal-up-t">${esc(e.title)}</span><time>${esc(rel(e.event_date))}</time></button></li>`).join('')}</ul>`
      : '<p class="muted">Ничего не запланировано на ближайшие две недели.</p>'}</div>`;
}

async function calSelectDay(date) {
  const d = fromYmd(date);
  if (d.getFullYear() !== calState.y || d.getMonth() !== calState.m) { calGoto(date); return render(); }
  calState.sel = date;
  document.querySelectorAll('.cal-cell').forEach(el => { const on = el.dataset.date === date; el.classList.toggle('sel', on); el.setAttribute('aria-pressed', on); });
  const side = $('#cal-side'); if (side) side.innerHTML = calSideHtml();
}
function calShift(delta) {
  const c = calState, d = new Date(c.y, c.m + delta, 1), t = new Date();
  c.y = d.getFullYear(); c.m = d.getMonth();
  c.sel = (t.getFullYear() === c.y && t.getMonth() === c.m) ? toYmd(t) : toYmd(d);
}
const calFindEvent = async id => calCache.events.find(e => e.id === id) || calCache.upcoming.find(e => e.id === id) || await api('calendarGet', id);

/* форма события */
function openCalForm({ event = null, date = null, media = null } = {}) {
  calInit();
  let linked = event && event.media_id ? { id: event.media_id, title: event.media_title, category: event.media_category }
    : media ? { id: media.id, title: media.title, category: media.category } : null;
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-labelledby', 'cdt');
  const startKind = event ? event.kind : media ? media.category : 'movie';
  dlg.innerHTML = `<form class="dlg" id="cf" novalidate>
    <h2 id="cdt">${event ? 'Изменить событие' : 'Новое событие'}</h2>
    <div class="fields">
      <label class="f">Тип события<select name="kind">${meta.calendarKinds.map(k => `<option value="${k.id}" ${k.id === startKind ? 'selected' : ''}>${k.label}</option>`).join('')}</select></label>
      <label class="f">Дата *<input type="date" name="event_date" required min="1900-01-01" max="2100-12-31" value="${esc(event ? event.event_date : date || calState.sel)}"></label>
      <div class="f full cal-pick"><span id="cp-label">Произведение из библиотеки (необязательно)</span>
        <div class="cal-picked" id="cp-sel" hidden></div>
        <input id="cp-q" type="search" autocomplete="off" aria-labelledby="cp-label" aria-controls="cp-list">
        <ul class="cal-pick-list" id="cp-list" hidden></ul>
        <span class="muted" id="cp-hint" role="status"></span></div>
      <label class="f full">Название<input name="title" maxlength="200" value="${esc(event && !event.title_auto ? event.title : '')}"></label>
      <label class="f full">Описание<textarea name="description" maxlength="4000">${esc(event?.description)}</textarea></label>
      ${event ? `<label class="chk full"><input type="checkbox" name="done" ${event.done ? 'checked' : ''}>Событие выполнено</label>` : ''}
    </div>
    <p class="err" id="cerr" role="alert"></p>
    <div class="dlg-foot"><button type="button" class="btn" id="ccx">Отмена</button><button class="btn primary">${event ? 'Сохранить' : 'Добавить'}</button></div></form>`;
  document.body.append(dlg);
  const f = $('#cf', dlg), err = $('#cerr', dlg), hint = $('#cp-hint', dlg);
  const kindCat = () => calKind(f.kind.value).category;
  let results = [], timer, seq = 0;

  const paintLink = () => {
    const box = $('#cp-sel', dlg);
    box.hidden = !linked;
    box.innerHTML = linked ? `${ico(linked.category)}<span>${esc(linked.title)}</span><small class="muted">${esc(cat(linked.category).single)}</small><button type="button" class="btn icon" id="cp-x" aria-label="Убрать связь с произведением">✕</button>` : '';
    f.title.placeholder = linked ? 'Оставьте пустым — возьмём название «' + linked.title + '»' : 'Название события';
    const q = $('#cp-q', dlg);
    q.placeholder = kindCat() ? `Найти в разделе «${cat(kindCat()).name}»…` : 'Найти в библиотеке…';
    q.hidden = !!linked;
    if (linked) $('#cp-x', dlg).onclick = () => { linked = null; hint.textContent = ''; paintLink(); q.focus(); };
  };
  const search = async () => {
    const list = $('#cp-list', dlg), q = $('#cp-q', dlg).value.trim(), my = ++seq;
    let found;
    try {
      found = await api('list', { category: kindCat() || undefined, q: q || undefined, sort: q ? undefined : 'added', limit: 8 });
    } catch (e) { err.textContent = e.message; return; }
    if (my !== seq || linked) return; // пришёл устаревший ответ или произведение уже выбрано
    results = found;
    list.hidden = false;
    list.innerHTML = results.length
      ? results.map((r, i) => `<li><button type="button" data-i="${i}">${ico(r.category)}<span>${esc(r.title)}</span><small class="muted">${esc(cat(r.category).single)}${r.release_year ? ', ' + r.release_year : ''}</small></button></li>`).join('')
      : `<li class="muted cal-pick-none">${q ? 'Ничего не найдено.' : 'В библиотеке пока нет подходящих записей.'} Событие можно сохранить и без связи.</li>`;
  };
  const q = $('#cp-q', dlg);
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 150); };
  q.onfocus = search;
  q.onkeydown = e => { if (e.key === 'Escape' && !$('#cp-list', dlg).hidden) { e.stopPropagation(); e.preventDefault(); $('#cp-list', dlg).hidden = true; } };
  $('#cp-list', dlg).onclick = e => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const r = results[Number(b.dataset.i)];
    linked = { id: r.id, title: r.title, category: r.category }; seq++;
    $('#cp-list', dlg).hidden = true; q.value = ''; hint.textContent = ''; paintLink();
  };
  dlg.addEventListener('click', e => { if (!e.target.closest('.cal-pick')) $('#cp-list', dlg).hidden = true; });
  f.kind.onchange = () => {
    seq++; clearTimeout(timer);
    if (linked && kindCat() && linked.category !== kindCat()) { linked = null; hint.textContent = 'Связь снята: произведение из другого раздела.'; }
    $('#cp-list', dlg).hidden = true; paintLink();
  };
  paintLink();
  $('#ccx', dlg).onclick = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const title = f.title.value.trim();
    if (!f.event_date.value) { err.textContent = 'Выберите дату'; f.event_date.focus(); return; }
    if (!title && !linked) { err.textContent = 'Укажите название или выберите произведение из библиотеки'; f.title.focus(); return; }
    const data = { kind: f.kind.value, event_date: f.event_date.value, title, description: f.description.value, media_id: linked ? linked.id : null };
    const btn = f.querySelector('.primary'); btn.disabled = true;
    try {
      let saved = event ? await api('calendarUpdate', event.id, data) : await api('calendarCreate', data);
      if (event && f.done.checked !== event.done) saved = await api('calendarSetDone', event.id, f.done.checked);
      dlg.close();
      toast(event ? 'Событие сохранено' : 'Событие добавлено');
      calGoto(saved.event_date);
      render();
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  };
  dlg.showModal(); (event ? f.title : linked ? f.event_date : f.title).focus();
}

/* действия календаря (делегирование) */
document.addEventListener('click', async e => {
  const link = e.target.closest('[data-cal-open]');
  if (link) { calInit(); calGoto(link.dataset.calOpen); return; } // дальше сработает обычный переход по href
  const b = e.target.closest('[data-cal]'); if (!b) return;
  const act = b.dataset.cal, c = calState;
  try {
    if (act === 'prev' || act === 'next') { calShift(act === 'next' ? 1 : -1); await render(); }
    else if (act === 'today') { calGoto(toYmd(new Date())); await render(); }
    else if (act === 'day' || act === 'goto') await calSelectDay(b.dataset.date);
    else if (act === 'add') openCalForm({ date: c.sel });
    else if (act === 'cat') { c.cat = b.dataset.v; await render(); }
    else if (act === 'group') { c.group = b.dataset.v; await render(); }
    else if (act === 'hide') { c.hideDone = !c.hideDone; await render(); }
    else if (act === 'edit') openCalForm({ event: await calFindEvent(b.dataset.id) });
    else if (act === 'done') { const ev = await calFindEvent(b.dataset.id); await api('calendarSetDone', ev.id, !ev.done); await render(); }
    else if (act === 'del') {
      const ev = await calFindEvent(b.dataset.id);
      if (prefs.confirmDelete !== '1' || confirm(`Удалить событие «${ev.title}»?${ev.media_id ? ' Произведение в библиотеке останется без изменений.' : ''} Это действие нельзя отменить.`)) {
        await api('calendarDelete', ev.id); toast('Событие удалено'); await render();
      }
    }
  } catch (err) { fail(err); }
});
// стрелки: перемещение по дням, PageUp/PageDown — по месяцам
document.addEventListener('keydown', async e => {
  const cell = e.target.closest && e.target.closest('.cal-cell'); if (!cell || e.ctrlKey || e.altKey || e.metaKey) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  if (step) { e.preventDefault(); await calSelectDay(addDays(cell.dataset.date, step)); }
  else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); calShift(e.key === 'PageDown' ? 1 : -1); await render(); }
  else if (e.key === 'Home') { e.preventDefault(); await calSelectDay(toYmd(new Date())); }
  else return;
  document.querySelector(`.cal-cell[data-date="${calState.sel}"]`)?.focus();
});

/* ---------- статистика ---------- */
const statsState = { period: 'all', cat: 'all' };
let statsSeq = 0, statsTimer = 0, chartUid = 0;
const STAT_PERIODS = [['all', 'Всё время', 'за всё время'], ['year', 'Этот год', 'за этот год'], ['month', 'Этот месяц', 'за этот месяц'], ['last30', '30 дней', 'за последние 30 дней']];
const CAT_COLOR = { movie: '#20C8C5', series: '#5B9DF0', anime: '#B58CF2', cartoon: '#F0B35A', game: '#54C99A', book: '#E8855A' }; // те же цвета, что у типов событий календаря
const STATUS_VIEW = [['done', 'Завершено', '#54C99A'], ['active', 'В процессе', '#20C8C5'], ['planned', 'Запланировано', '#5B9DF0'], ['on_hold', 'Отложено', '#F0B35A'], ['dropped', 'Брошено', '#E47B7B']];
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const monthLong = key => { const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
const pct = (n, t) => (t ? Math.round(n / t * 100) : 0);

function countUp(el) {
  const n = Number(el.dataset.n);
  if (!n) return;
  const t0 = performance.now(), dur = 650;
  const step = t => {
    const k = Math.min(1, (t - t0) / dur);
    el.textContent = String(k < 1 ? Math.round(n * (1 - Math.pow(1 - k, 3))) : n);
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* --- графики: чистый SVG, без библиотек --- */
const chartEmpty = (text = 'Нет данных за выбранный период') => `<div class="chart-empty">${ico('stats')}<span>${text}</span></div>`;
const niceMax = v => {
  const m = Math.max(2, v), p = Math.pow(10, Math.floor(Math.log10(m)));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m <= k * p) return Math.max(2, Math.ceil(k * p / 2) * 2);
  return Math.ceil(m / 2) * 2;
};
const axisY = (g, L, W, R, T, ph, max) => [0, .5, 1].reduce((acc, f) => {
  const y = T + ph - ph * f;
  return acc + `<line class="gl" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 6}" y="${y + 4}" text-anchor="end">${Math.round(max * f)}</text>`;
}, g);

function barChart({ labels, values, color = '#20C8C5', aria = '', marker = null, every: everyOpt = 0 }) {
  const n = values.length, peak = Math.max(0, ...values);
  if (!n || !peak) return chartEmpty();
  const W = 640, H = 200, L = 34, R = 8, T = 18, B = 26, pw = W - L - R, ph = H - T - B;
  const max = niceMax(peak * 1.12), slot = pw / n, bw = Math.min(30, slot * .64), id = 'g' + (++chartUid);
  const every = everyOpt || (n > 24 ? 5 : n > 14 ? 3 : n > 12 ? 2 : 1);
  let g = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".4"/></linearGradient></defs>`;
  g = axisY(g, L, W, R, T, ph, max);
  values.forEach((v, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    if (v) {
      const h = Math.max(3, v / max * ph), y = T + ph - h;
      g += `<rect class="col" style="--d:${Math.min(i * 16, 420)}ms" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="url(#${id})"><title>${esc(labels[i] || '')}: ${v}</title></rect>`;
      if (slot >= 22) g += `<text class="vl" x="${(x + bw / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle">${v}</text>`;
    }
    if (i % every === 0 && labels[i]) g += `<text class="ax" x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(labels[i])}</text>`;
  });
  if (marker) {
    const mx = (L + slot * (marker.pos + .5)).toFixed(1);
    g += `<line class="mk" x1="${mx}" x2="${mx}" y1="${T - 6}" y2="${T + ph}"/><text class="mkl" x="${mx}" y="${T - 8}" text-anchor="middle">${esc(marker.text)}</text>`;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">${g}</svg>`;
}

function lineChart({ labels, values, color = '#20C8C5', aria = '' }) {
  const n = values.length, peak = Math.max(0, ...values);
  if (!n || !peak) return chartEmpty();
  const W = 640, H = 200, L = 34, R = 14, T = 18, B = 26, pw = W - L - R, ph = H - T - B;
  const max = niceMax(peak * 1.12), id = 'g' + (++chartUid);
  const X = i => L + (n === 1 ? pw / 2 : pw * i / (n - 1)), Y = v => T + ph - v / max * ph;
  const every = n > 24 ? 5 : n > 14 ? 3 : n > 12 ? 2 : 1;
  const pts = values.map((v, i) => [X(i), Y(v)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${pts[n - 1][0].toFixed(1)} ${T + ph} L${pts[0][0].toFixed(1)} ${T + ph} Z`;
  let g = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".38"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`;
  g = axisY(g, L, W, R, T, ph, max);
  g += `<path class="area" d="${area}" fill="url(#${id})"/><path class="ln" pathLength="1" d="${line}" stroke="${color}"/>`;
  values.forEach((v, i) => {
    if (v && n <= 12) g += `<text class="vl" x="${pts[i][0].toFixed(1)}" y="${(pts[i][1] - 9).toFixed(1)}" text-anchor="middle">${v}</text>`;
    if (v || n <= 12) g += `<circle class="pt" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${n <= 16 ? 3.5 : 2.5}" fill="${color}"><title>${esc(labels[i] || '')}: ${v}</title></circle>`;
    if (i % every === 0 && labels[i]) g += `<text class="ax" x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(labels[i])}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">${g}</svg>`;
}

function donut(segs, total, aria) {
  const live = segs.filter(s => s.value > 0);
  if (!total) return chartEmpty('В коллекции пока нет записей');
  const R = 15.9155;
  let acc = 0, g = `<circle class="ring" cx="21" cy="21" r="${R}"/>`;
  for (const s of live) {
    const share = s.value / total * 100, len = Math.max(share - (live.length > 1 ? .9 : 0), .1);
    g += `<circle class="seg" cx="21" cy="21" r="${R}" pathLength="100" stroke="${s.color}" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" transform="rotate(-90 21 21)"><title>${esc(s.label)}: ${s.value}</title></circle>`;
    acc += share;
  }
  g += `<text class="dn" x="21" y="22.6" text-anchor="middle">${total}</text><text class="dl" x="21" y="27.4" text-anchor="middle">всего</text>`;
  return `<svg class="donut" viewBox="0 0 42 42" role="img" aria-label="${esc(aria)}">${g}</svg>`;
}

const legendRow = (color, label, n, total) => `<li><i style="--c:${color}"></i><span>${esc(label)}</span><b>${n}</b><em>${pct(n, total)}%</em></li>`;
const hbar = (label, color, share, value, extra = '') => `<div class="hb"><span class="hb-l">${label}</span><span class="hb-t"><i style="--w:${Math.max(0, Math.min(100, share)).toFixed(1)}%;--c:${color}"></i></span><b>${value}</b><small>${esc(extra)}</small></div>`;
const panelHead = (title, scope) => `<div class="panel-head"><h3>${title}</h3><span class="scope">${scope}</span></div>`;

function topRow(it, i) {
  const c = cat(it.category);
  return `<li><a class="toprow" href="#/item/${it.id}"><span class="rank">${i + 1}</span>${poster(it)}
    <span class="tr-t"><b>${esc(it.title)}</b><small>${esc(c.name)}${it.release_year ? ' · ' + it.release_year : ''}</small></span>
    <span class="tr-v" title="Моя оценка">★ ${fmtNum(it.value)}</span></a></li>`;
}

function kpiCard({ cls = '', icon, n, label, href = '', sub = '', color = '', share = null }) {
  const inner = `${ico(icon)}<b class="cu" data-n="${n}">${n}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}${share != null ? `<div class="kbar" aria-hidden="true"><i style="--w:${share}%"></i></div>` : ''}`;
  const style = color ? ` style="--c:${color}"` : '';
  return href ? `<a class="kpi ${cls}"${style} href="${href}">${inner}</a>` : `<div class="kpi ${cls}"${style}>${inner}</div>`;
}
const stTile = (n, label, sub = '', raw = false) => `<div class="st-tile"><b${raw ? ' class="txt"' : ''}>${raw ? n : `<span class="cu" data-n="${n}">${n}</span>`}</b><span>${esc(label)}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;

async function renderStats(view, { animate = true } = {}) {
  const my = ++statsSeq, scrollTop = view.scrollTop;
  const st = await api('statistics', { period: statsState.period, category: statsState.cat });
  if (my !== statsSeq || !location.hash.startsWith('#/stats')) return; // пока грузилось, ушли в другой раздел или пришёл более новый ответ
  const { library: lib_, charts: ch, ratings: rt, activity: ac, calendar: cl } = st;
  const per = STAT_PERIODS.find(p => p[0] === st.meta.period)[2];
  const scope = `${per}`;
  const catName = statsState.cat === 'all' ? 'все разделы' : cat(statsState.cat).name;
  const total = lib_.total;

  const kpis = [
    kpiCard({ cls: 'hero', icon: 'collections', n: total, label: 'Всего произведений', sub: statsState.cat === 'all' ? 'во всей библиотеке' : catName }),
    kpiCard({ icon: 'check', n: lib_.completed, label: 'Завершено', color: '#54C99A', share: pct(lib_.completed, total), sub: `${pct(lib_.completed, total)}% коллекции` }),
    kpiCard({ icon: 'clock', n: lib_.inProgress, label: 'В процессе', color: '#20C8C5', share: pct(lib_.inProgress, total), sub: `${pct(lib_.inProgress, total)}% коллекции` }),
    kpiCard({ icon: 'calendar', n: lib_.planned, label: 'Запланировано', color: '#5B9DF0', share: pct(lib_.planned, total), sub: `${pct(lib_.planned, total)}% коллекции` }),
    ...meta.categories.map(c => kpiCard({ icon: c.id, n: lib_.byCategory[c.id], label: c.name, href: `#/lib/${c.id}`, color: CAT_COLOR[c.id] })),
  ].join('');

  const catSegs = meta.categories.map(c => ({ label: c.name, value: lib_.byCategory[c.id], color: CAT_COLOR[c.id] }));
  const statSegs = STATUS_VIEW.map(([k, label, color]) => ({ label, value: lib_.byStatus[k], color }));

  const ratingBars = rt.byCategory.map(r => r.count
    ? hbar(`${ico(r.category)}${cat(r.category).name}`, CAT_COLOR[r.category], r.average * 10, fmtNum(r.average), `${r.count} ${plural(r.count, 'оценка', 'оценки', 'оценок')}`)
    : `<div class="hb off"><span class="hb-l">${ico(r.category)}${cat(r.category).name}</span><span class="hb-t"></span><b>—</b><small>нет оценок</small></div>`).join('');
  const dist = rt.distribution;
  const avgMarker = rt.average != null ? { pos: (rt.average - 0.5) * 2, text: `среднее ${fmtNum(rt.average)}` } : null;

  const hist = ac.history;
  const calCats = cl.byCategory.filter(x => x.total > 0);
  const calMax = Math.max(1, ...cl.byCategory.map(x => x.total), cl.uncategorized.total);
  const calRows = [...calCats.map(x => ({ id: x.category, name: cat(x.category).name, color: CAT_COLOR[x.category], icon: x.category, ...x })),
    ...(cl.uncategorized.total ? [{ id: 'none', name: 'Без раздела', color: '#A3BCBD', icon: 'user', ...cl.uncategorized }] : [])];

  const emptyAll = total === 0
    ? `<div class="empty st-empty">${ico('stats')}<p>${statsState.cat === 'all' ? 'Пока нечего считать: в коллекции нет записей.' : `В разделе «${esc(catName)}» пока нет записей.`}<br>Добавьте первое произведение — цифры и графики появятся сразу.</p><button class="btn primary" data-act="add">${ico('plus')}Добавить</button></div>` : '';

  view.innerHTML = `<div class="stats">
    <section class="banner slim cal-banner"><h1>Статистика</h1>
      <div class="muted">${total ? `${total} ${plural(total, 'запись', 'записи', 'записей')} в коллекции` : 'Коллекция пока пуста'} · ${esc(catName)} · ${esc(per)}</div></section>

    <div class="toolbar st-filters" role="group" aria-label="Период и раздел">
      ${STAT_PERIODS.map(([id, name]) => `<button class="chip ${statsState.period === id ? 'on' : ''}" data-stats="period" data-v="${id}" aria-pressed="${statsState.period === id}">${name}</button>`).join('')}
      <span class="cal-sep"></span>
      ${[['all', 'Все разделы'], ...meta.categories.map(c => [c.id, c.name])].map(([id, n]) => `<button class="chip ${statsState.cat === id ? 'on' : ''}" data-stats="cat" data-v="${id}" aria-pressed="${statsState.cat === id}">${n}</button>`).join('')}
    </div>
    ${emptyAll}

    <div class="sec-head"><h2>Коллекция</h2><span class="scope">сейчас · период не влияет</span></div>
    <div class="kpis">${kpis}</div>
    <div class="st-grid2">
      <div class="panel">${panelHead('Разделы', 'сейчас')}
        <div class="donut-wrap">${donut(catSegs, total, 'Распределение библиотеки по разделам')}
          <ul class="legend">${catSegs.map(s => legendRow(s.color, s.label, s.value, total)).join('')}</ul></div></div>
      <div class="panel">${panelHead('Завершено, в процессе, запланировано', 'сейчас')}
        ${total ? `<div class="stack" role="img" aria-label="Соотношение статусов">${statSegs.filter(s => s.value).map(s => `<i style="flex:${s.value};--c:${s.color}" title="${esc(s.label)}: ${s.value}"></i>`).join('')}</div>
          <ul class="legend wide">${statSegs.map(s => legendRow(s.color, s.label, s.value, total)).join('')}</ul>
          <p class="muted st-note">Завершено ${lib_.completed} из ${total}${lib_.perfect ? ` · из них «100%» в играх: ${lib_.perfect}` : ''}.</p>` : chartEmpty('В коллекции пока нет записей')}</div>
    </div>

    <div class="sec-head"><h2>Динамика</h2><span class="scope">${esc(scope)} · по ${ch.granularity === 'day' ? 'дням' : 'месяцам'}</span></div>
    ${ch.truncated ? '<p class="muted st-note">Показаны последние 36 месяцев.</p>' : ''}
    <div class="st-grid2">
      <div class="panel">${panelHead('Добавлено в коллекцию', `${ch.addedTotal} ${plural(ch.addedTotal, 'запись', 'записи', 'записей')}`)}
        ${barChart({ labels: ch.labels, values: ch.added, color: '#20C8C5', aria: `Добавлено произведений ${scope}: ${ch.addedTotal}` })}</div>
      <div class="panel">${panelHead('Завершено', `${ch.completedTotal} ${plural(ch.completedTotal, 'произведение', 'произведения', 'произведений')}`)}
        ${lineChart({ labels: ch.labels, values: ch.completed, color: '#54C99A', aria: `Завершено произведений ${scope}: ${ch.completedTotal}` })}
        ${ch.completedUndated ? `<p class="muted st-note">Ещё ${ch.completedUndated} завершённых без даты в истории — на графике их нет.</p>` : ''}</div>
    </div>

    <div class="sec-head"><h2>Мои оценки</h2><span class="scope">${st.meta.period === 'all' ? 'все личные оценки' : 'оценки, поставленные или изменённые ' + esc(scope)}</span></div>
    <p class="muted st-note">Только личные оценки. Внешние рейтинги (TMDB и другие) сюда не попадают и не смешиваются с ними.</p>
    <div class="st-grid2 st-rate">
      <div class="panel">
        <div class="avg-row"><div class="avg"><b>${rt.average != null ? '★ ' + fmtNum(rt.average) : '—'}</b><span>средняя оценка из 10</span></div>
          <div class="avg-side"><b class="cu" data-n="${rt.count}">${rt.count}</b><span>${plural(rt.count, 'оценённое произведение', 'оценённых произведения', 'оценённых произведений')}${st.meta.period === 'all' && total ? ` из ${total}` : ''}</span></div></div>
        <h4>Средняя оценка по разделам</h4><div class="hbars">${ratingBars}</div></div>
      <div class="panel">${panelHead('Распределение оценок', `${rt.count} ${plural(rt.count, 'оценка', 'оценки', 'оценок')}`)}
        ${barChart({ labels: dist.map(d => (Number.isInteger(d.value) ? String(d.value) : '')), values: dist.map(d => d.count), color: '#55AFC2', marker: avgMarker, every: 1, aria: 'Распределение личных оценок от 0,5 до 10' })}</div>
    </div>
    <div class="st-grid2">
      <div class="panel">${panelHead('Самые высоко оценённые', 'личная оценка')}
        ${rt.highest.length ? `<ol class="toplist">${rt.highest.map(topRow).join('')}</ol>` : '<p class="muted">Пока нет оценённых произведений.</p>'}</div>
      <div class="panel">${panelHead('Самые низко оценённые', 'личная оценка')}
        ${rt.lowest.length ? `<ol class="toplist">${rt.lowest.map(topRow).join('')}</ol>`
          : `<p class="muted">${rt.count ? 'Чтобы появился список «низких» оценок, нужно больше пяти оценённых произведений.' : 'Пока нет оценённых произведений.'}</p>`}</div>
    </div>

    <div class="sec-head"><h2>Активность</h2><span class="scope">${esc(catName)}</span></div>
    <div class="st-tiles">
      ${stTile(ac.addedThisMonth, 'Добавлено в этом месяце')}
      ${stTile(ac.completedThisMonth, 'Завершено в этом месяце')}
      ${stTile(ac.last7.events, 'Действий за 7 дней', `добавлено ${ac.last7.added} · завершено ${ac.last7.completed} · оценок ${ac.last7.rated}`)}
      ${stTile(ac.last30.events, 'Действий за 30 дней', `добавлено ${ac.last30.added} · завершено ${ac.last30.completed} · оценок ${ac.last30.rated}`)}
      ${stTile(ac.busiestMonth ? esc(monthLong(ac.busiestMonth.key)) : '—', 'Самый активный месяц', ac.busiestMonth ? `${ac.busiestMonth.count} ${plural(ac.busiestMonth.count, 'действие', 'действия', 'действий')}` : 'пока нет истории', true)}
    </div>
    <div class="st-grid2">
      <div class="panel">${panelHead('Активность по разделам', `${ch.activityTotal} ${plural(ch.activityTotal, 'действие', 'действия', 'действий')} · ${esc(scope)}`)}
        ${ch.activityTotal ? `<div class="hbars">${meta.categories.map(c => hbar(`${ico(c.id)}${c.name}`, CAT_COLOR[c.id], pct(ch.activityByCategory[c.id], Math.max(...Object.values(ch.activityByCategory))), ch.activityByCategory[c.id])).join('')}</div>` : chartEmpty()}</div>
      <div class="panel">${panelHead('История активности по месяцам', 'последние 24 месяца')}
        ${hist.length ? barChart({ labels: hist.map(h => h.label), values: hist.map(h => h.count), color: '#5B9DF0', aria: 'Количество действий по месяцам' }) : chartEmpty('История появится после первых действий')}</div>
    </div>

    <div class="sec-head"><h2>Календарь</h2><span class="scope">${esc(scope)}${statsState.cat !== 'all' ? ' · ' + esc(catName) : ''}</span></div>
    <div class="st-tiles four">
      ${stTile(cl.total, 'Событий в календаре', esc(per))}
      ${stTile(cl.done, 'Выполнено', cl.total ? `${pct(cl.done, cl.total)}% от событий` : '')}
      ${stTile(cl.upcoming, 'Предстоящие', 'сейчас · не выполнены')}
      ${stTile(cl.overdue, 'Просрочено', 'сейчас · дата прошла')}
    </div>
    <div class="st-grid2">
      <div class="panel">${panelHead('События по разделам', `${cl.total} ${plural(cl.total, 'событие', 'события', 'событий')}`)}
        ${calRows.length ? `<div class="hbars">${calRows.map(r => hbar(`${ico(r.icon)}${esc(r.name)}`, r.color, r.total / calMax * 100, `${r.total}`, `выполнено ${r.done}`)).join('')}</div>` : chartEmpty(cl.total ? '' : 'Событий в календаре пока нет')}
        ${cl.total ? '' : '<p class="st-note"><a href="#/calendar">Открыть календарь</a></p>'}</div>
      <div class="panel">${panelHead('История выполнения событий', `выполнено: ${cl.doneTotal}`)}
        ${lineChart({ labels: ch.labels, values: cl.doneHistory, color: '#B58CF2', aria: `Выполнено событий календаря ${scope}: ${cl.doneTotal}` })}</div>
    </div>
  </div>`;
  const root = view.querySelector('.stats');
  const still = animate && !reduceMotion();
  root.classList.toggle('noanim', !still);
  view.scrollTop = scrollTop;
  if (still) view.querySelectorAll('.cu').forEach(countUp);
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-stats]'); if (!b) return;
  if (b.dataset.stats === 'period') statsState.period = b.dataset.v; else statsState.cat = b.dataset.v;
  try {
    await renderStats($('#view'));
    document.querySelector(`[data-stats="${b.dataset.stats}"][data-v="${b.dataset.v}"]`)?.focus();
  } catch (err) { fail(err); }
});
// «Живая» статистика: любое изменение данных пересчитывает открытую страницу без перезагрузки и без повторной анимации.
document.addEventListener('data-changed', () => {
  if (!location.hash.startsWith('#/stats')) return;
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => renderStats($('#view'), { animate: false }).catch(fail), 120);
});


/* ---------- импорт и экспорт ---------- */
function formatBytes(n) {
  if (n < 1024) return n + ' Б';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' КБ';
  return (n / 1024 / 1024).toFixed(1) + ' МБ';
}
async function renderImportExport(view) {
  const data = await api('dataExport');
  const counts = data.tables;
  const total = Object.values(counts).reduce((sum, rows) => sum + rows.length, 0);
  const labels = { media_items:'Записи библиотеки', notes:'Заметки', calendar_events:'События календаря',
    collections:'Подборки', collection_items:'Связи подборок', genres:'Жанры', settings:'Настройки' };
  view.innerHTML = `
    <div class="settings-page transfer-page">
      <div class="settings-head"><div><h1>Импорт и экспорт</h1><p class="muted">Резервные копии и перенос вашей вселенной между устройствами.</p></div></div>
      <section class="settings-section transfer-hero">
        <div class="settings-section-title"><span class="settings-icon">${ico('import')}</span><div><h2>Ваша библиотека под защитой</h2><p>Данные хранятся локально на этом устройстве.</p></div></div>
        <div class="transfer-stats"><div><b>${total}</b><span>объектов в базе</span></div><div><b>${counts.media_items.length}</b><span>записей библиотеки</span></div><div><b>${counts.notes.length}</b><span>заметок</span></div></div>
        <div class="transfer-actions">
          <button class="btn primary" type="button" data-backup-export>${ico('import')} Создать резервную копию</button>
          <button class="btn" type="button" data-backup-pick>${ico('plus')} Импортировать копию</button>
          <input id="backup-file" type="file" accept=".json,application/json" hidden>
        </div>
        <p class="settings-note">Формат резервной копии — JSON. В копию входят библиотека, оценки, история, заметки, календарь, подборки и настройки. Файлы обложек не включаются: они остаются на исходном устройстве.</p>
      </section>
      <section class="settings-section">
        <div class="settings-section-title"><span class="settings-icon">${ico('check')}</span><div><h2>Что будет сохранено</h2><p>Состав резервной копии на текущий момент</p></div></div>
        <div class="transfer-inventory">${Object.entries(labels).map(([key,label])=>`<div><span>${esc(label)}</span><b>${counts[key]?.length || 0}</b></div>`).join('')}</div>
        <div class="settings-info"><div><b>Безопасный импорт</b><span>Можно объединить данные или полностью заменить текущую базу.</span></div><span class="status-pill">${ico('check')} Транзакция SQLite</span></div>
      </section>
      <section class="settings-section">
        <div class="settings-section-title"><span class="settings-icon">${ico('menu')}</span><div><h2>Как работает импорт</h2><p>Выберите режим после проверки файла.</p></div></div>
        <div class="transfer-mode"><b>Объединить с текущими данными</b><p>Добавит отсутствующие записи. Совпадающие идентификаторы не дублируются; настройки из копии обновят текущие.</p></div>
        <div class="transfer-mode danger"><b>Заменить текущие данные</b><p>Удалит текущую библиотеку, заметки, события и подборки и восстановит содержимое выбранной копии. Действие нельзя отменить.</p></div>
      </section>
      <p class="settings-version muted">MY UNIVERSE · резервное копирование и перенос данных</p>
    </div>`;
}
function downloadBackup(payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  const date = new Date().toISOString().slice(0,10);
  a.href = url; a.download = `my-universe-backup-${date}.json`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener('click', async e => {
  if (e.target.closest('[data-backup-export]')) {
    const btn = e.target.closest('[data-backup-export]');
    btn.disabled = true;
    try {
      const payload = await api('dataExport'); downloadBackup(payload);
      toast('Резервная копия создана');
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  }
  if (e.target.closest('[data-backup-pick]')) $('#backup-file')?.click();
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'backup-file' || !e.target.files?.[0]) return;
  const file = e.target.files[0];
  try {
    if (file.size > 50 * 1024 * 1024) throw new Error('Файл больше допустимого размера 50 МБ.');
    const payload = JSON.parse(await file.text());
    if (payload.format !== 'my-universe-backup' || payload.version !== 1 || !payload.tables)
      throw new Error('Это не резервная копия MY UNIVERSE подходящего формата.');
    const counts = Object.entries(payload.tables).filter(([,v])=>Array.isArray(v)).map(([k,v])=>`${k}: ${v.length}`).join('\n');
    const summary = `Файл: ${file.name}\nРазмер: ${formatBytes(file.size)}\n\nСодержимое:\n${counts}\n\nВыберите режим импорта.`;
    if (!confirm(summary + '\n\nОК — объединить с текущими данными.')) {
      if (!confirm('Отменить объединение. Хотите заменить текущие данные содержимым копии? Это удалит текущие записи.')) return;
      if (!confirm('Последнее подтверждение: полностью заменить текущую базу данных?')) return;
      const result = await api('dataImport', payload, 'replace');
      notifyChanged(); toast('Данные восстановлены из резервной копии'); await renderImportExport($('#view'));
      return;
    }
    const result = await api('dataImport', payload, 'merge');
    notifyChanged(); toast('Импорт завершён: данные объединены'); await renderImportExport($('#view'));
  } catch (err) { fail(err); }
  finally { e.target.value = ''; }
});

/* ---------- компактная карточка профиля ---------- */
async function openProfilePopover() {
  const h = await api('home');
  const collections = await api('collectionList');
  const total = Object.values(h.counts).reduce((a, b) => a + b, 0);
  const earned = [
    { id: 'first', title: 'Первое открытие', description: 'Добавлена первая запись', unlocked: total >= 1 },
    { id: 'collector10', title: 'Коллекционер', description: '10 записей в библиотеке', unlocked: total >= 10 },
    { id: 'explorer50', title: 'Исследователь миров', description: '50 записей в библиотеке', unlocked: total >= 50 },
    { id: 'curator', title: 'Создатель подборок', description: 'Создана первая подборка', unlocked: collections.length >= 1 },
  ].filter(x => x.unlocked);
  const selected = new Set(String(prefs.profileShowcase || '').split(',').filter(Boolean));
  const dlg = document.createElement('dialog');
  dlg.className = 'modal profile-popover';
  const avatar = prefs.avatar ? `<img src="${mediaUrl(prefs.avatar)}" alt="Аватар">` : ico('user');
  dlg.innerHTML = `<form method="dialog" class="profile-popover-content">
    <div class="profile-popover-head"><div class="avatar">${avatar}</div><div class="profile-popover-identity"><h2>${esc(prefs.nickname || 'Исследователь миров')}</h2><p class="muted">${total} ${plural(total, 'запись', 'записи', 'записей')} · ${collections.length} ${plural(collections.length, 'подборка', 'подборки', 'подборок')}</p></div><button class="btn icon" value="cancel" aria-label="Закрыть">×</button></div>
    <div class="profile-popover-section"><div class="profile-popover-title"><b>Витрина достижений</b><span class="muted">${selected.size} выбрано</span></div>
      ${earned.length ? `<div class="profile-achievements">${earned.map(x => `<label class="profile-achievement"><input type="checkbox" name="showcase" value="${x.id}" ${selected.has(x.id) ? 'checked' : ''}><span class="profile-achievement-icon">${ico('trophy')}</span><span><b>${esc(x.title)}</b><small>${esc(x.description)}</small></span></label>`).join('')}</div>` : '<p class="muted profile-empty">Пока нет полученных достижений. Они появятся здесь по мере наполнения вашей библиотеки.</p>'}
    </div>
    <div class="profile-popover-actions"><button class="btn" type="button" data-profile-edit>Настройки профиля</button><span class="spacer"></span><button class="btn primary" type="button" data-profile-save ${earned.length ? '' : 'disabled'}>Сохранить витрину</button></div>
  </form>`;
  document.body.append(dlg);
  dlg.querySelector('[data-profile-edit]').addEventListener('click', () => { dlg.close(); dlg.remove(); location.hash = '#/settings'; });
  dlg.querySelectorAll('input[name="showcase"]').forEach(input => input.addEventListener('change', () => {
    dlg.querySelector('.profile-popover-title .muted').textContent = `${dlg.querySelectorAll('input[name="showcase"]:checked').length} выбрано`;
  }));
  dlg.querySelector('[data-profile-save]').addEventListener('click', async () => {
    const showcase = [...dlg.querySelectorAll('input[name="showcase"]:checked')].map(x => x.value).join(',');
    try { prefs = await api('settingsSave', { profileShowcase: showcase }); toast('Витрина достижений сохранена'); dlg.close(); dlg.remove(); }
    catch (err) { fail(err); }
  });
  dlg.addEventListener('close', () => dlg.remove(), { once: true });
  dlg.showModal();
}

/* ---------- настройки ---------- */
const ACCENTS = { teal: '#20C8C5', blue: '#5B9BFF', violet: '#A78BFA', orange: '#F2A65A' };
function applyPreferences() {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.density = prefs.density;
  root.style.setProperty('--accent', ACCENTS[prefs.accent] || ACCENTS.teal);
  root.style.setProperty('--bg-base', prefs.appBg || '#061316');
  root.style.setProperty('--bg-panel', prefs.panelBg || '#0B2024');
  root.style.setProperty('--bg-card', prefs.cardBg || '#102A30');
  root.style.setProperty('--text', prefs.textColor || '#EAF5F4');
  root.style.setProperty('--custom-gradient', `linear-gradient(125deg, ${prefs.gradientStart || '#071d22'}, ${prefs.gradientEnd || '#0d4650'})`);
  root.dataset.motion = prefs.animations === '1' ? 'on' : 'off';
  document.body.style.backgroundImage = 'var(--custom-gradient)';
  let video = document.getElementById('app-background-video');
  if (video) video.remove();
  if (prefs.background && isVideo(prefs.background)) {
    video = document.createElement('video'); video.id = 'app-background-video'; video.src = mediaUrl(prefs.background);
    video.autoplay = true; video.muted = true; video.loop = true; video.playsInline = true;
    document.body.prepend(video);
  } else {
    document.body.style.backgroundImage = prefs.background
      ? `linear-gradient(rgba(3,12,16,.48),rgba(3,12,16,.62)),url("${mediaUrl(prefs.background)}")`
      : 'var(--custom-gradient)';
    document.body.style.backgroundSize = prefs.backgroundMode === 'repeat' ? 'auto' : 'cover';
    document.body.style.backgroundRepeat = prefs.backgroundMode === 'repeat' ? 'repeat' : 'no-repeat';
    document.body.style.backgroundPosition = 'center'; document.body.style.backgroundAttachment = 'fixed';
  }
}
async function renderSettings(view) {
  prefs = await api('settingsGet'); applyPreferences();
  const checked = v => v === '1' ? 'checked' : '';
  const colorField = (key, label) => `<label class="settings-field"><span>${label}</span><input type="color" name="${key}" value="${esc(prefs[key] || '#061316')}"></label>`;
  const uploadField = (key, label, video = false) => `<div class="settings-field media-setting"><span>${label}</span><div class="media-setting-row"><span class="muted">${prefs[key] ? esc(prefs[key]) : 'Файл не выбран'}</span><button type="button" class="btn" data-pick-setting="${key}">${ico('import')}Выбрать файл</button>${prefs[key] ? `<button type="button" class="btn" data-clear-setting="${key}">Убрать</button>` : ''}</div></div>`;
  view.innerHTML = `
    <div class="settings-page">
      <div class="settings-head"><div><h1>Настройки</h1><p class="muted">Персонализируйте оформление, профиль и пространство MY UNIVERSE.</p></div></div>
      <form id="settings-form">
        <section class="settings-section"><div class="settings-section-title"><span class="settings-icon">${ico('user')}</span><div><h2>Данные профиля</h2><p>Измените имя и фото аккаунта. Витрина достижений открывается нажатием на баннер профиля.</p></div></div>
          <div class="settings-grid"><label class="settings-field"><span>Никнейм</span><input name="nickname" maxlength="40" value="${esc(prefs.nickname || 'Исследователь миров')}" placeholder="Введите никнейм"></label>${uploadField('avatar','Фото аккаунта')}</div>
        </section>
        <section class="settings-section"><div class="settings-section-title"><span class="settings-icon">${ico('settings')}</span><div><h2>Оформление всей программы</h2><p>Цвета влияют на меню, панели, карточки и рабочую область</p></div></div>
          <div class="settings-grid">
            <label class="settings-field"><span>Тема приложения</span><select name="theme"><option value="dark" ${prefs.theme==='dark'?'selected':''}>Тёмная</option><option value="light" ${prefs.theme==='light'?'selected':''}>Светлая</option></select></label>
            <label class="settings-field"><span>Акцентный цвет</span><select name="accent">${[['teal','Бирюзовый'],['blue','Синий'],['violet','Фиолетовый'],['orange','Оранжевый']].map(([v,l])=>`<option value="${v}" ${prefs.accent===v?'selected':''}>${l}</option>`).join('')}</select></label>
            ${colorField('appBg','Основной цвет фона')}${colorField('panelBg','Цвет бокового меню и панелей')}
            ${colorField('cardBg','Цвет карточек и блоков')}${colorField('textColor','Цвет текста')}
            ${colorField('gradientStart','Начало градиента')}${colorField('gradientEnd','Конец градиента')}
          </div>
          <div class="accent-preview">${Object.entries(ACCENTS).map(([k,c])=>`<button type="button" class="accent-dot ${prefs.accent===k?'selected':''}" data-accent="${k}" style="--swatch:${c}" aria-label="Акцент ${k}" title="${k}"></button>`).join('')}</div>
          <p class="settings-note">Цвета и градиент применяются глобально, а не только к баннерам.</p>
          <div class="live-preview-wrap" aria-live="polite">
            <div class="live-preview-heading"><div><b>Живой предпросмотр</b><span>Изменения отображаются здесь до сохранения</span></div><span class="preview-live-dot">● LIVE</span></div>
            <div class="live-preview" data-settings-preview>
              <aside class="preview-sidebar"><div class="preview-logo">✦ MY UNIVERSE</div><div class="preview-nav active">⌂ Главная</div><div class="preview-nav">▣ Коллекции</div><div class="preview-nav">⚙ Настройки</div><div class="preview-user"><span class="preview-avatar">${ico('user')}</span><span><b data-preview-name>${esc(prefs.nickname || 'Исследователь миров')}</b><small>Ваш профиль</small></span></div></aside>
              <div class="preview-workspace"><div class="preview-banner" data-preview-banner><div><h3>Исследователь миров</h3><p>В коллекции: 65 записей</p></div></div><div class="preview-cards"><div class="preview-card"><span>▣</span><b>Фильмы</b><small>16 записей</small></div><div class="preview-card"><span>▤</span><b>Сериалы</b><small>3 записи</small></div><div class="preview-card"><span>✦</span><b>Коллекции</b><small>8 подборок</small></div></div></div>
            </div>
          </div>
        </section>
        <section class="settings-section"><div class="settings-section-title"><span class="settings-icon">${ico('import')}</span><div><h2>Фоновое изображение или видео</h2><p>Общий фон приложения. Поддерживаются изображения и видеофайлы до 100 МБ.</p></div></div>
          ${uploadField('background','Фон всей программы')}
          <div class="settings-grid"><label class="settings-field"><span>Поведение фона</span><select name="backgroundMode"><option value="cover" ${prefs.backgroundMode==='cover'?'selected':''}>Заполнить экран</option><option value="repeat" ${prefs.backgroundMode==='repeat'?'selected':''}>Повторять изображение</option></select></label></div>
        </section>
        <section class="settings-section"><div class="settings-section-title"><span class="settings-icon">${ico('movie')}</span><div><h2>Баннеры разделов</h2><p>Собственные изображения для главной страницы и библиотек</p></div></div>
          <div class="settings-grid">${uploadField('homeBanner','Баннер главной страницы')}${[['movie','Фильмы'],['series','Сериалы'],['anime','Аниме'],['cartoon','Мультфильмы'],['game','Игры'],['book','Книги']].map(([k,l])=>uploadField('banner_'+k,`Баннер: ${l}`)).join('')}</div>
          <p class="settings-note">Текст и счётчики остаются поверх изображения. Для читаемости поверх баннера используется затемняющий слой.</p>
        </section>
        <section class="settings-section"><div class="settings-section-title"><span class="settings-icon">${ico('menu')}</span><div><h2>Поведение приложения</h2><p>Стартовая страница и подтверждения действий</p></div></div>
          <div class="settings-grid"><label class="settings-field"><span>Плотность карточек</span><select name="density"><option value="comfortable" ${prefs.density==='comfortable'?'selected':''}>Обычная</option><option value="compact" ${prefs.density==='compact'?'selected':''}>Компактная</option></select></label><label class="settings-field"><span>Открывать при запуске</span><select name="startPage">${[['home','Главная'],['calendar','Календарь'],['stats','Статистика'],['notes','Заметки']].map(([v,l])=>`<option value="${v}" ${prefs.startPage===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
          <label class="settings-toggle"><span><b>Подтверждать удаление</b><small>Показывать предупреждение перед удалением записей и заметок</small></span><input type="checkbox" name="confirmDelete" ${checked(prefs.confirmDelete)}><i></i></label>
          <label class="settings-toggle"><span><b>Анимации интерфейса</b><small>Плавные переходы и эффекты при взаимодействии</small></span><input type="checkbox" name="animations" ${checked(prefs.animations)}><i></i></label>
        </section>
        <section class="settings-section" id="updates-settings"><div class="settings-section-title"><span class="settings-icon">${ico('import')}</span><div><h2>Обновления</h2><p>Проверка новых версий MY UNIVERSE и установка с вашего подтверждения.</p></div></div>
          <div class="update-panel" aria-live="polite">
            <div class="update-status"><b data-update-version>Текущая версия ${esc(meta.version || '—')}</b><span data-update-message class="muted">Получаем состояние обновлений…</span></div>
            <div class="update-progress" data-update-progress hidden><div data-update-progress-bar></div></div>
            <div class="update-actions"><button class="btn" type="button" data-update-action="check">${ico('search')}Проверить обновления</button><button class="btn" type="button" data-update-action="download" hidden>Скачать обновление</button><button class="btn primary" type="button" data-update-action="install" hidden>Перезапустить и установить</button></div>
            <p class="settings-note">Обновления загружаются только из GitHub Releases. Установка начинается после вашего подтверждения. Локальная база SQLite и пользовательские файлы не входят в пакет обновления.</p>
          </div>
        </section>
        <div class="settings-actions"><button class="btn" type="button" data-settings-reset>Сбросить настройки</button><span class="spacer"></span><button class="btn primary" type="submit">${ico('check')}Сохранить изменения</button></div>
      </form><p class="settings-version muted">MY UNIVERSE · персонализация интерфейса</p>
    </div>`;
  updateSettingsPreview();
  refreshUpdatePanel().catch(err => renderUpdateState({ status: 'error', message: err.message }));
}
function renderUpdateState(state) {
  const panel = $('#updates-settings');
  if (!panel) return;
  const msg = $('[data-update-message]', panel);
  const ver = $('[data-update-version]', panel);
  const progress = $('[data-update-progress]', panel);
  const bar = $('[data-update-progress-bar]', panel);
  const download = $('[data-update-action="download"]', panel);
  const install = $('[data-update-action="install"]', panel);
  if (msg) msg.textContent = state.message || 'Состояние обновлений неизвестно';
  if (ver) ver.textContent = `Текущая версия ${state.version || meta.version || '—'}${state.availableVersion ? ` · доступна ${state.availableVersion}` : ''}`;
  if (progress) progress.hidden = state.status !== 'downloading';
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, state.percent || 0))}%`;
  if (download) download.hidden = state.status !== 'available';
  if (install) install.hidden = state.status !== 'downloaded';
}
async function refreshUpdatePanel() {
  if (!window.universe.updates) return renderUpdateState({ status: 'unsupported', message: 'Модуль обновлений недоступен в этой сборке.' });
  renderUpdateState(await window.universe.updates('state'));
}
let unsubscribeUpdateState;
function updateSubscription() {
  if (unsubscribeUpdateState || !window.universe.onUpdateState) return;
  unsubscribeUpdateState = window.universe.onUpdateState(renderUpdateState);
}
updateSubscription();
function updateSettingsPreview() {
  const form = $('#settings-form');
  const preview = $('[data-settings-preview]');
  if (!form || !preview) return;
  const get = name => form.elements[name]?.value || '';
  const accent = ACCENTS[get('accent')] || ACCENTS.teal;
  const appBg = get('appBg') || '#061316';
  const panelBg = get('panelBg') || '#0B2024';
  const cardBg = get('cardBg') || '#102A30';
  const textColor = get('textColor') || '#EAF5F4';
  const start = get('gradientStart') || '#071d22';
  const end = get('gradientEnd') || '#0d4650';
  preview.style.setProperty('--pv-accent', accent);
  preview.style.setProperty('--pv-panel', panelBg);
  preview.style.setProperty('--pv-card', cardBg);
  preview.style.setProperty('--pv-text', textColor);
  preview.style.setProperty('--pv-gradient', `linear-gradient(125deg, ${start}, ${end})`);
  preview.style.background = get('theme') === 'light' ? '#eaf1f2' : appBg;
  preview.dataset.theme = get('theme') || 'dark';
  const name = $('[data-preview-name]', preview);
  if (name) name.textContent = get('nickname') || 'Исследователь миров';
  const banner = $('[data-preview-banner]', preview);
  if (banner) {
    const bannerFile = prefs.homeBanner;
    banner.style.backgroundImage = bannerFile && !isVideo(bannerFile)
      ? `linear-gradient(90deg,rgba(3,14,18,.82),rgba(3,14,18,.18)),url("${mediaUrl(bannerFile)}")`
      : `radial-gradient(circle at 88% 110%,${accent} 0,transparent 35%),var(--pv-gradient)`;
    banner.style.backgroundSize = 'cover';
    banner.style.backgroundPosition = 'center';
  }
}
function settingsValues(form) {
  const fd = new FormData(form);
  const out = { theme: fd.get('theme'), accent: fd.get('accent'), density: fd.get('density'), startPage: fd.get('startPage'), confirmDelete: fd.has('confirmDelete')?'1':'0', animations: fd.has('animations')?'1':'0', backgroundMode: fd.get('backgroundMode'), nickname: fd.get('nickname') };
  for (const k of ['appBg','panelBg','cardBg','textColor','gradientStart','gradientEnd']) out[k] = fd.get(k);
  return out;
}
document.addEventListener('input', e => {
  if (!e.target.closest('#settings-form')) return;
  updateSettingsPreview();
});
document.addEventListener('change', e => {
  if (!e.target.closest('#settings-form')) return;
  const form = $('#settings-form');
  try { prefs = { ...prefs, ...settingsValues(form) }; applyPreferences(); } catch (err) { fail(err); }
});
document.addEventListener('click', async e => {
  const updateAction = e.target.closest('[data-update-action]');
  if (updateAction) {
    const action = updateAction.dataset.updateAction;
    try {
      if (action === 'install' && !confirm('MY UNIVERSE будет закрыта и перезапущена для установки обновления. Продолжить?')) return;
      updateAction.disabled = true;
      const state = await window.universe.updates(action);
      if (state && state.status) renderUpdateState(state);
      if (action === 'check' && state.status === 'latest') toast('У вас последняя версия');
      if (action === 'download') toast('Загрузка обновления началась');
    } catch (err) { fail(err); }
    finally { updateAction.disabled = false; }
    return;
  }
  const pick = e.target.closest('[data-pick-setting]');
  const clear = e.target.closest('[data-clear-setting]');
  if (pick || clear) {
    const key = (pick || clear).dataset[pick ? 'pickSetting' : 'clearSetting'];
    try {
      if (pick) {
        const file = await window.universe.pickCover();
        if (file && (key === 'avatar' || key === 'homeBanner' || key.startsWith('banner_')) && isVideo(file)) {
          toast('Для аватара и баннеров выберите изображение'); return;
        }
        if (file) prefs = await api('settingsSave', { [key]: file });
      } else prefs = await api('settingsSave', { [key]: '' });
      applyPreferences(); await renderSettings($('#view')); toast('Медиафайл настройки обновлён');
    } catch (err) { fail(err); }
    return;
  }
  const profile = e.target.closest('[data-open-profile]');
  if (profile) { await openProfilePopover(); return; }
  const accent = e.target.closest('[data-accent]');
  if (accent) { const sel = $('#settings-form [name="accent"]'); if (sel) { sel.value = accent.dataset.accent; sel.dispatchEvent(new Event('change', { bubbles: true })); } }
  if (e.target.closest('[data-settings-reset]')) {
    try { prefs = await api('settingsSave', { theme:'dark', accent:'teal', density:'comfortable', startPage:'home', confirmDelete:'1', animations:'1', nickname:'Исследователь миров', avatar:'', appBg:'#061316', panelBg:'#0B2024', cardBg:'#102A30', textColor:'#EAF5F4', gradientStart:'#071d22', gradientEnd:'#0d4650', background:'', backgroundMode:'cover', homeBanner:'', banner_movie:'', banner_series:'', banner_anime:'', banner_cartoon:'', banner_game:'', banner_book:'' }); applyPreferences(); await renderSettings($('#view')); toast('Настройки сброшены'); } catch (err) { fail(err); }
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'settings-form') return;
  e.preventDefault();
  try { prefs = await api('settingsSave', settingsValues(e.target)); applyPreferences(); toast('Настройки сохранены'); }
  catch (err) { fail(err); }
});

/* ---------- глобальный поиск ---------- */
function bindSearch() {
  const inp = $('#gs'), box = $('#sres');
  let t;
  const close = () => { box.hidden = true; };
  inp.addEventListener('input', () => {
    clearTimeout(t);
    const q = inp.value.trim();
    if (!q) return close();
    t = setTimeout(async () => {
      try {
        const r = await api('search', q);
        box.hidden = false;
        box.innerHTML = r.length
          ? r.map(i => `<a href="#/item/${i.id}">${ico(i.category)}<span>${esc(i.title)}</span><small>${cat(i.category).single}${i.release_year ? ', ' + i.release_year : ''}</small></a>`).join('')
          : `<p class="muted">Не найдено. Нажмите Enter для полного поиска, «Добавить» или «Найти в TMDB».</p>`;
      } catch (e) { fail(e); }
    }, 150);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && inp.value.trim()) { location.hash = '#/search/' + encodeURIComponent(inp.value.trim()); close(); }
    if (e.key === 'Escape') { close(); inp.blur(); }
  });
  box.addEventListener('click', () => { close(); inp.value = ''; });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) close(); });
}

/* ---------- общие действия ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = $('#view')?.dataset.id, act = b.dataset.act;
  try {
    if (act === 'add') {
      const [, kind, arg] = location.hash.split('/');
      openForm({ category: kind === 'lib' && cat(arg) ? arg : 'movie', title: b.dataset.title || '' });
    } else if (act === 'tmdb') openTmdb({ q: b.dataset.q || '' });
    else if (act === 'back') history.back();
    else if (act === 'collapse') { const s = $('#shell'); s.classList.toggle('collapsed'); localStorage.setItem('collapsed', s.classList.contains('collapsed') ? '1' : '0'); }
    else if (act === 'fav') { const it = await api('get', id); await api('setFavorite', id, !it.is_favorite); render(); }
    else if (act === 'edit') openForm({ item: await api('get', id) });
    else if (act === 'del') {
      const it = await api('get', id);
      if (prefs.confirmDelete !== '1' || confirm(`Удалить «${it.title}» вместе с оценками и историей? Это действие нельзя отменить.`)) { await api('remove', id); toast('Запись удалена'); location.hash = '#/lib/' + it.category; }
    }
    else if (act === 'cal-plan') { const it = await api('get', id); openCalForm({ media: it }); }
    else if (act === 'rate') { await api('setRating', id, $('#rg').value); toast('Оценка сохранена'); render(); }
    else if (act === 'unrate') { await api('setRating', id, null); toast('Оценка удалена'); render(); }
    else if (act === 'delext') { if (confirm('Удалить эту внешнюю оценку?')) { await api('removeExternalRating', b.dataset.id); render(); } }
  } catch (err) { fail(err); }
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#gs')?.focus(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); document.querySelector('[data-act="add"]')?.click(); }
});
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);
window.addEventListener('hashchange', () => { itemTab = location.hash.startsWith('#/item/') ? itemTab : 'overview'; render(); });

(async () => {
  try {
    meta = await window.universe.call('meta');
    prefs = await window.universe.call('settingsGet'); applyPreferences();
    buildShell(); bindSearch();
    if (!location.hash || location.hash === '#') location.hash = '#/' + prefs.startPage;
    render();
  } catch (e) { $('#app').textContent = 'Не удалось запустить: ' + e.message; }
})();
})();
