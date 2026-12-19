'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

// «Сегодня» для всех проверок — 18 декабря 2026 (местное время). Данные задним числом ставятся на полдень UTC,
// поэтому местная дата совпадает с указанной в любом часовом поясе от UTC−11 до UTC+11.
const NOW = new Date(2026, 11, 18, 12, 0, 0);
const at = d => d + 'T12:00:00.000Z';
const mem = () => createServices({ dbPath: ':memory:' });

// Создаёт запись «как будто в прошлом»: даты создания, смены статуса и оценки задаются явно.
function mk(s, o) {
  const first = ['done', 'full', 'dropped', 'on_hold'].includes(o.status) ? 'active' : (o.status || 'planned');
  const it = s.create({ category: o.category, title: o.title, status: first });
  const id = it.id, db = s._db;
  if (first !== o.status && o.status) s.setStatus(id, o.status);
  if (o.rating != null) s.setRating(id, o.rating);
  db.prepare('UPDATE media_items SET created_at=?, updated_at=? WHERE id=?').run(at(o.created), at(o.created), id);
  db.prepare("UPDATE status_history SET changed_at=? WHERE media_id=? AND status=?").run(at(o.created), id, first);
  db.prepare("UPDATE activity_events SET created_at=? WHERE media_id=? AND type='added'").run(at(o.created), id);
  if (first !== o.status && o.status) {
    const c = at(o.changed || o.created);
    db.prepare("UPDATE status_history SET changed_at=? WHERE media_id=? AND status=?").run(c, id, o.status);
    db.prepare("UPDATE activity_events SET created_at=? WHERE media_id=? AND type='status'").run(c, id);
  }
  if (o.rating != null) {
    const r = at(o.ratedAt || o.created);
    db.prepare("UPDATE activity_events SET created_at=? WHERE media_id=? AND type='rating'").run(r, id);
    db.prepare('UPDATE personal_ratings SET updated_at=? WHERE media_id=?').run(r, id);
  }
  return id;
}

function fixture() {
  const s = mem(), ids = {};
  ids.A = mk(s, { category: 'movie', title: 'A', created: '2026-12-02', status: 'done', changed: '2026-12-10', rating: 9, ratedAt: '2026-12-10' });
  ids.B = mk(s, { category: 'movie', title: 'B', created: '2026-11-20', status: 'done', changed: '2026-11-25', rating: 7.5, ratedAt: '2026-11-25' });
  ids.C = mk(s, { category: 'series', title: 'C', created: '2026-03-05', status: 'active' });
  ids.D = mk(s, { category: 'anime', title: 'D', created: '2025-12-10', status: 'done', changed: '2025-12-20', rating: 10, ratedAt: '2025-12-20' });
  ids.E = mk(s, { category: 'game', title: 'E', created: '2026-12-15', status: 'planned' });
  ids.F = mk(s, { category: 'game', title: 'F', created: '2026-12-17', status: 'full', changed: '2026-12-17', rating: 8, ratedAt: '2026-12-17' });
  ids.G = mk(s, { category: 'book', title: 'G', created: '2026-06-01', status: 'dropped', changed: '2026-06-05', rating: 3, ratedAt: '2026-06-02' });
  ids.H = mk(s, { category: 'book', title: 'H', created: '2026-12-18', status: 'on_hold', changed: '2026-12-18' });
  return { s, ids };
}
function calendarFixture({ s, ids }) {
  const ev = (input, doneAt) => {
    const e = s.calendarCreate(input);
    if (doneAt) { s.calendarSetDone(e.id, true); s._db.prepare('UPDATE calendar_events SET done_at=? WHERE id=?').run(at(doneAt), e.id); }
    return e;
  };
  ev({ kind: 'movie', title: 'Кино', event_date: '2026-12-20', media_id: ids.A });
  ev({ kind: 'game', title: 'Игра', event_date: '2026-12-10' }, '2026-12-10');
  ev({ kind: 'personal', title: 'Личное', event_date: '2026-12-12' });
  ev({ kind: 'premiere', title: 'Премьера', event_date: '2026-11-30', media_id: ids.C }, '2026-11-30');
  ev({ kind: 'personal', title: 'Про книгу', event_date: '2026-12-25', media_id: ids.H });
  ev({ kind: 'book', title: 'Читать', event_date: '2025-06-01' }, '2025-06-01');
}
const sum = a => a.reduce((x, y) => x + y, 0);

test('счётчики библиотеки: всего, разделы, статусы', () => {
  const { s } = fixture();
  const st = s.statisticsAt({}, NOW);
  assert.equal(st.library.total, 8);
  assert.deepEqual(st.library.byCategory, { movie: 2, series: 1, anime: 1, cartoon: 0, game: 2, book: 2 });
  assert.deepEqual(st.library.byStatus, { done: 4, active: 1, planned: 1, on_hold: 1, dropped: 1 });
  assert.equal(st.library.completed, 4);   // done + full
  assert.equal(st.library.inProgress, 1);
  assert.equal(st.library.planned, 1);
  assert.equal(st.library.perfect, 1);
  assert.equal(sum(Object.values(st.library.byCategory)), st.library.total);
  assert.equal(sum(Object.values(st.library.byStatus)), st.library.total);
});

test('периоды: добавленные и завершённые', () => {
  const { s } = fixture();
  const all = s.statisticsAt({ period: 'all' }, NOW).charts;
  assert.equal(all.granularity, 'month');
  assert.equal(all.keys[0], '2025-12');
  assert.equal(all.keys.at(-1), '2026-12');
  assert.equal(all.keys.length, 13);
  assert.equal(all.addedTotal, 8);
  assert.equal(all.completedTotal, 4);
  assert.equal(all.added.at(-1), 4);   // декабрь 2026: A, E, F, H
  assert.equal(all.completed.at(-1), 2); // A и F

  const year = s.statisticsAt({ period: 'year' }, NOW).charts;
  assert.equal(year.keys.length, 12);
  assert.equal(year.addedTotal, 7);       // D — прошлый год
  assert.equal(year.completedTotal, 3);   // A, B, F
  assert.equal(year.completed[10], 1);    // ноябрь
  assert.equal(year.completed[11], 2);    // декабрь

  const month = s.statisticsAt({ period: 'month' }, NOW).charts;
  assert.equal(month.granularity, 'day');
  assert.equal(month.keys.length, 31);
  assert.equal(month.addedTotal, 4);
  assert.equal(month.completedTotal, 2);
  assert.equal(month.added[1], 1);        // 2 декабря — A
  assert.equal(month.added[17], 1);       // 18 декабря — H
  assert.equal(month.completed[9], 1);    // 10 декабря — A
  assert.equal(month.completed[16], 1);   // 17 декабря — F

  const l30 = s.statisticsAt({ period: 'last30' }, NOW).charts;
  assert.equal(l30.keys.length, 30);
  assert.equal(l30.keys[0], '2026-11-19');
  assert.equal(l30.keys.at(-1), '2026-12-18');
  assert.equal(l30.addedTotal, 5);        // A, B, E, F, H
  assert.equal(l30.completedTotal, 3);    // A, B, F
});

test('дата завершения: повторное завершение берётся последнее, записи без истории не выдумываются', () => {
  const s = mem();
  const a = mk(s, { category: 'movie', title: 'X', created: '2026-01-10', status: 'done', changed: '2026-01-20' });
  // вернули в работу и завершили снова
  s.setStatus(a, 'active'); s.setStatus(a, 'done');
  s._db.prepare("UPDATE status_history SET changed_at=? WHERE media_id=? AND id=(SELECT MAX(id) FROM status_history WHERE media_id=?)").run(at('2026-12-05'), a, a);
  const b = mk(s, { category: 'movie', title: 'Y', created: '2026-02-01', status: 'done', changed: '2026-02-02' });
  s._db.prepare('DELETE FROM status_history WHERE media_id=?').run(b); // истории нет
  const st = s.statisticsAt({ period: 'all' }, NOW);
  assert.equal(st.library.completed, 2);
  assert.equal(st.charts.completedTotal, 1);       // только запись с историей
  assert.equal(st.charts.completedUndated, 1);     // вторая посчитана отдельно, а не придумана
  assert.equal(st.charts.completed.at(-1), 1);     // декабрь, а не январь
  const dec = s.statisticsAt({ period: 'month' }, NOW).charts;
  assert.equal(dec.completedTotal, 1);
});

test('личные оценки: среднее, распределение, лучшие/худшие, по разделам', () => {
  const { s } = fixture();
  const r = s.statisticsAt({}, NOW).ratings;
  assert.equal(r.count, 5);
  assert.equal(r.average, 7.5);     // (9 + 7.5 + 10 + 8 + 3) / 5
  assert.equal(r.distribution.length, 20);
  assert.equal(sum(r.distribution.map(d => d.count)), 5);
  assert.equal(r.distribution.find(d => d.value === 7.5).count, 1);
  assert.equal(r.distribution.find(d => d.value === 10).count, 1);
  assert.deepEqual(r.highest.map(x => x.title), ['D', 'A', 'F', 'B', 'G']);
  assert.deepEqual(r.lowest, []);   // оценок ровно 5 — «худшие» не дублируют «лучшие»
  const by = Object.fromEntries(r.byCategory.map(x => [x.category, x]));
  assert.deepEqual(by.movie, { category: 'movie', count: 2, average: 8.25 });
  assert.equal(by.anime.average, 10);
  assert.equal(by.book.average, 3);
  assert.equal(by.series.average, null);   // без оценок — null, а не 0
  assert.equal(by.cartoon.count, 0);

  const y = s.statisticsAt({ period: 'year' }, NOW).ratings;   // оценка D — 2025 год
  assert.equal(y.count, 4);
  assert.equal(y.average, 6.88);
  const m = s.statisticsAt({ category: 'movie' }, NOW).ratings;
  assert.equal(m.count, 2);
  assert.equal(m.average, 8.25);
});

test('списки лучших и худших не пересекаются и ограничены пятью', () => {
  const s = mem();
  for (let i = 1; i <= 12; i++) mk(s, { category: 'game', title: 'G' + i, created: '2026-05-01', status: 'done', rating: Math.min(10, i * 0.5 + 3) });
  const r = s.statisticsAt({}, NOW).ratings;
  assert.equal(r.highest.length, 5);
  assert.equal(r.lowest.length, 5);
  const ids = new Set(r.highest.map(x => x.id));
  assert.ok(r.lowest.every(x => !ids.has(x.id)));
  assert.ok(r.highest[0].value >= r.highest[4].value);
  assert.ok(r.lowest[0].value <= r.lowest[4].value);
  assert.ok(r.lowest[4].value <= r.highest[4].value);
});

test('внешние рейтинги не влияют на личную статистику', () => {
  const { s, ids } = fixture();
  const before = s.statisticsAt({}, NOW).ratings;
  s.saveExternalRating(ids.A, { source: 'IMDb', value: 1, scale_max: 10 });
  s.saveExternalRating(ids.C, { source: 'TMDB', value: 10, scale_max: 10 });
  const after = s.statisticsAt({}, NOW).ratings;
  assert.deepEqual(after, before);
  assert.equal(after.count, 5);
});

test('активность: окна 7/30 дней, текущий месяц, самый активный месяц, история', () => {
  const { s } = fixture();
  const a = s.statisticsAt({}, NOW).activity;
  assert.equal(a.addedThisMonth, 4);
  assert.equal(a.completedThisMonth, 2);
  assert.deepEqual(a.last7, { events: 6, added: 3, completed: 1, rated: 1 });
  assert.deepEqual(a.last30, { events: 12, added: 5, completed: 3, rated: 3 });
  assert.equal(a.busiestMonth.key, '2026-12');
  assert.equal(a.busiestMonth.count, 9);
  assert.equal(a.history.length, 13);
  assert.equal(sum(a.history.map(h => h.count)), 19);
  assert.equal(a.history.find(h => h.key === '2026-06').count, 3);
  assert.equal(a.history.find(h => h.key === '2026-01').count, 0);   // пустые месяцы — нули, не пропуски

  const c = s.statisticsAt({ period: 'year' }, NOW).charts;
  assert.equal(c.activityTotal, 16);                                   // без трёх событий D (2025)
  assert.equal(sum(Object.values(c.activityByCategory)), c.activityTotal);
  assert.equal(c.activityByCategory.game, 4);                          // E: 1, F: 3
  assert.equal(c.activityByCategory.anime, 0);
});

test('календарь: каждое событие считается один раз', () => {
  const f = fixture(); calendarFixture(f);
  const c = f.s.statisticsAt({}, NOW).calendar;
  assert.equal(c.total, 6);
  assert.equal(c.done, 3);
  assert.equal(c.pending, 3);
  assert.equal(c.upcoming, 2);   // 20 и 25 декабря
  assert.equal(c.overdue, 1);    // 12 декабря, не выполнено
  const by = Object.fromEntries(c.byCategory.map(x => [x.category, x]));
  assert.deepEqual(by.movie, { category: 'movie', total: 1, done: 0 });
  assert.deepEqual(by.series, { category: 'series', total: 1, done: 1 });   // премьера, связанная с сериалом
  assert.deepEqual(by.game, { category: 'game', total: 1, done: 1 });
  assert.deepEqual(by.book, { category: 'book', total: 2, done: 1 });       // «Читать» + личное, связанное с книгой
  assert.deepEqual(c.uncategorized, { total: 1, done: 0 });
  assert.equal(sum(c.byCategory.map(x => x.total)) + c.uncategorized.total, c.total);
  assert.equal(c.doneTotal, 3);

  const m = f.s.statisticsAt({ period: 'month' }, NOW).calendar;
  assert.equal(m.total, 4);   // e1, e2, e3, e5 — по дате события
  assert.equal(m.done, 1);
  assert.equal(m.doneTotal, 1);
  assert.equal(m.doneHistory[9], 1);   // выполнено 10 декабря
  assert.equal(m.upcoming, 2);         // «сейчас»: от периода не зависит

  const y = f.s.statisticsAt({ period: 'year' }, NOW).calendar;
  assert.equal(y.total, 5);
  assert.equal(y.done, 2);

  const book = f.s.statisticsAt({ category: 'book' }, NOW).calendar;
  assert.equal(book.total, 2);
  assert.equal(book.done, 1);
  assert.equal(book.byCategory.find(x => x.category === 'movie').total, 0);
});

test('календарь не ломается при удалении произведения', () => {
  const f = fixture(); calendarFixture(f);
  f.s.remove(f.ids.H);   // событие «Про книгу» остаётся, связь снимается
  const c = f.s.statisticsAt({}, NOW).calendar;
  assert.equal(c.total, 6);
  assert.equal(c.uncategorized.total, 2);
  assert.equal(c.byCategory.find(x => x.category === 'book').total, 1);
});

test('живые данные: добавление, статус, оценка и удаление сразу меняют цифры', () => {
  const s = mem();
  const get = () => s.statisticsAt({ period: 'all' }, new Date());
  assert.equal(get().library.total, 0);
  const it = s.create({ category: 'movie', title: 'Новый фильм' });
  let st = get();
  assert.equal(st.library.total, 1);
  assert.equal(st.library.planned, 1);
  assert.equal(st.library.byCategory.movie, 1);
  assert.equal(st.charts.addedTotal, 1);
  assert.equal(st.ratings.count, 0);

  s.setStatus(it.id, 'done');
  st = get();
  assert.equal(st.library.completed, 1);
  assert.equal(st.library.planned, 0);
  assert.equal(st.charts.completedTotal, 1);
  assert.equal(st.activity.completedThisMonth, 1);

  s.setRating(it.id, 8.5);
  st = get();
  assert.equal(st.ratings.count, 1);
  assert.equal(st.ratings.average, 8.5);
  s.setRating(it.id, 7);
  assert.equal(get().ratings.average, 7);
  s.setRating(it.id, null);
  st = get();
  assert.equal(st.ratings.count, 0);
  assert.equal(st.ratings.average, null);

  s.remove(it.id);
  st = get();
  assert.equal(st.library.total, 0);
  assert.equal(st.charts.addedTotal, 0);
  assert.equal(st.activity.busiestMonth, null);
});

test('пустая библиотека: нули и null без ошибок, деления на ноль нет', () => {
  const s = mem();
  for (const period of ['all', 'year', 'month', 'last30']) {
    for (const category of ['all', 'movie', 'book']) {
      const st = s.statisticsAt({ period, category }, NOW);
      assert.equal(st.library.total, 0);
      assert.equal(st.library.completed, 0);
      assert.equal(st.ratings.count, 0);
      assert.equal(st.ratings.average, null);
      assert.deepEqual(st.ratings.highest, []);
      assert.deepEqual(st.ratings.lowest, []);
      assert.ok(st.ratings.byCategory.every(x => x.average === null && x.count === 0));
      assert.equal(sum(st.charts.added), 0);
      assert.equal(sum(st.charts.completed), 0);
      assert.equal(st.activity.busiestMonth, null);
      assert.deepEqual(st.activity.history, []);
      assert.equal(st.calendar.total, 0);
      assert.equal(st.calendar.upcoming, 0);
      assert.ok(JSON.stringify(st).indexOf('NaN') < 0);
    }
  }
  assert.deepEqual(s.statisticsAt({ period: 'all' }, NOW).charts.keys, []);
});

test('«всё время» показывает не больше 36 последних месяцев', () => {
  const s = mem();
  mk(s, { category: 'book', title: 'Старая', created: '2020-01-15', status: 'planned' });
  mk(s, { category: 'book', title: 'Новая', created: '2026-12-01', status: 'planned' });
  const c = s.statisticsAt({}, NOW).charts;
  assert.equal(c.keys.length, 36);
  assert.equal(c.truncated, true);
  assert.equal(c.keys.at(-1), '2026-12');
  assert.equal(c.addedTotal, 1);   // в график попала только запись из последних 36 месяцев
  assert.equal(s.statisticsAt({}, NOW).library.total, 2);   // а счётчики библиотеки считают всё
});

test('статистика только читает данные и не меняет базу', () => {
  const f = fixture(); calendarFixture(f);
  const snap = () => JSON.stringify(['media_items', 'personal_ratings', 'external_ratings', 'status_history', 'activity_events', 'calendar_events', 'settings']
    .map(t => f.s._db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()));
  const before = snap(), ver = f.s._db.prepare('PRAGMA user_version').get().user_version;
  for (const period of ['all', 'year', 'month', 'last30']) for (const category of ['all', 'movie', 'game']) f.s.statisticsAt({ period, category }, NOW);
  f.s.statistics({});
  assert.equal(snap(), before);
  assert.equal(f.s._db.prepare('PRAGMA user_version').get().user_version, ver);   // миграций нет — новой базы нет
  const tables = f.s._db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name LIKE '%stat%'").all();
  assert.deepEqual(tables.filter(t => t.name !== 'status_history'), []);
});

test('проверка аргументов и белый список IPC', () => {
  const s = mem();
  assert.throws(() => s.statistics({ period: 'week' }), /Неизвестный период/);
  assert.throws(() => s.statistics({ category: 'music' }), /Неизвестный раздел/);
  assert.throws(() => s.statistics({ category: "movie' OR '1'='1" }), /Неизвестный раздел/);
  assert.doesNotThrow(() => s.statistics());
  assert.doesNotThrow(() => s.statistics(null));
  assert.doesNotThrow(() => s.statistics({ period: null, category: null }));
  assert.ok(PUBLIC_METHODS.includes('statistics'));
  assert.ok(!PUBLIC_METHODS.includes('statisticsAt'));   // время «сейчас» интерфейс подменить не может
});

test('фильтр по разделу сужает библиотеку и график, но не ломает суммы', () => {
  const { s } = fixture();
  const st = s.statisticsAt({ category: 'game' }, NOW);
  assert.equal(st.library.total, 2);
  assert.equal(st.library.byCategory.game, 2);
  assert.equal(st.library.byCategory.movie, 0);
  assert.equal(st.library.completed, 1);
  assert.equal(st.charts.addedTotal, 2);
  assert.equal(st.charts.activityByCategory.movie, 0);
  assert.equal(st.charts.activityByCategory.game, 4);
  assert.equal(st.activity.busiestMonth.count, 4);
});

test('поведение на демо-данных первого запуска', () => {
  const s = mem(); s.seedDemo();
  const st = s.statistics({});
  assert.equal(st.library.total, 16);
  assert.equal(st.library.completed, 9);
  assert.equal(st.ratings.count, 9);
  assert.equal(st.ratings.average, 9.22);
  assert.equal(st.meta.period, 'all');
  assert.equal(st.meta.category, 'all');
});
