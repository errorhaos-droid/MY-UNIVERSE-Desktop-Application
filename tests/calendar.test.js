'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'universe-cal-'));
const mem = () => createServices({ dbPath: ':memory:' });
const count = (s, table) => s._db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;

test('создание, чтение, редактирование и удаление события', () => {
  const s = mem();
  const e = s.calendarCreate({ kind: 'personal', title: 'Кинопоказ с друзьями', event_date: '2026-12-24', description: 'Принести попкорн' });
  assert.equal(e.title, 'Кинопоказ с друзьями');
  assert.equal(e.group, 'personal');
  assert.equal(e.done, false);
  assert.equal(e.media_id, null);

  const u = s.calendarUpdate(e.id, { kind: 'premiere', title: 'Премьера', event_date: '2026-12-25', description: null });
  assert.equal(u.kind, 'premiere');
  assert.equal(u.event_date, '2026-12-25');
  assert.equal(u.description, null);
  assert.equal(s.calendarGet(e.id).title, 'Премьера');

  assert.equal(s.calendarDelete(e.id), true);
  assert.equal(s.calendarGet(e.id), null);
  assert.throws(() => s.calendarDelete(e.id), /не найдено/);
  assert.throws(() => s.calendarUpdate(e.id, { kind: 'personal', title: 'x', event_date: '2026-01-01' }), /не найдено/);
});

test('валидация: даты, типы, название, длина', () => {
  const s = mem();
  const ok = { kind: 'personal', title: 'A', event_date: '2026-01-15' };
  assert.throws(() => s.calendarCreate({ ...ok, event_date: '2026-02-30' }), /не существует/);
  assert.throws(() => s.calendarCreate({ ...ok, event_date: '15.01.2026' }), /неверно/);
  assert.throws(() => s.calendarCreate({ ...ok, event_date: '' }), /неверно/);
  assert.throws(() => s.calendarCreate({ ...ok, event_date: '1800-01-01' }), /не существует/);
  assert.throws(() => s.calendarCreate({ ...ok, kind: 'hacked' }), /Неизвестный тип/);
  assert.throws(() => s.calendarCreate({ ...ok, title: '   ' }), /название/);
  assert.throws(() => s.calendarCreate({ ...ok, title: 'x'.repeat(201) }), /длинное/);
  assert.throws(() => s.calendarCreate({ ...ok, description: 'x'.repeat(4001) }), /длинное/);
  assert.throws(() => s.calendarCreate(null), /Пустые/);
  assert.equal(s.calendarCreate({ ...ok, event_date: '2028-02-29' }).event_date, '2028-02-29', 'високосный год');
  assert.equal(count(s, 'calendar_events'), 1, 'неудачные попытки ничего не сохраняют');
});

test('связь с библиотекой: ссылка, а не копия; дубликаты не создаются', () => {
  const s = mem();
  s.seedDemo();
  const before = count(s, 'media_items');
  const m = s.search('интерстеллар')[0];
  const e = s.calendarCreate({ kind: 'movie', event_date: '2026-12-20', media_id: m.id });
  const e2 = s.calendarCreate({ kind: 'movie', event_date: '2026-12-27', media_id: m.id });
  assert.equal(e.media_id, m.id);
  assert.equal(e.title, 'Интерстеллар', 'название берётся из библиотеки');
  assert.equal(e.media_category, 'movie');
  assert.equal(count(s, 'media_items'), before, 'библиотека не выросла');
  assert.deepEqual(s.calendarList({ mediaId: m.id }).map(x => x.id).sort(), [e.id, e2.id].sort());

  // библиотека и оценки не затронуты
  const after = s.get(m.id);
  assert.equal(after.rating, 9.5);
  assert.equal(after.external.length, 2);

  // переименование произведения отражается в календаре
  s.update(m.id, { title: 'Interstellar (RU)' });
  assert.equal(s.calendarGet(e.id).title, 'Interstellar (RU)');

  // собственное название не перетирается
  const custom = s.calendarCreate({ kind: 'movie', title: 'Вечер с Нолан', event_date: '2026-12-21', media_id: m.id });
  s.update(m.id, { title: 'Ещё раз' });
  assert.equal(s.calendarGet(custom.id).title, 'Вечер с Нолан');
});

test('тип события должен соответствовать разделу произведения', () => {
  const s = mem();
  s.seedDemo();
  const book = s.search('пикник')[0], film = s.search('интерстеллар')[0];
  assert.throws(() => s.calendarCreate({ kind: 'movie', event_date: '2026-12-20', media_id: book.id }), /нельзя связать/);
  assert.throws(() => s.calendarCreate({ kind: 'game', event_date: '2026-12-20', media_id: film.id }), /нельзя связать/);
  assert.throws(() => s.calendarCreate({ kind: 'movie', event_date: '2026-12-20', media_id: 'no-such-id' }), /не найдено/);
  // премьера и личное событие могут ссылаться на любое произведение
  assert.equal(s.calendarCreate({ kind: 'premiere', event_date: '2027-03-01', media_id: book.id }).media_category, 'book');
  assert.equal(s.calendarCreate({ kind: 'personal', title: 'Обсудить', event_date: '2027-03-02', media_id: film.id }).media_id, film.id);
  // смена типа при редактировании проверяется так же
  const e = s.calendarCreate({ kind: 'movie', event_date: '2026-12-20', media_id: film.id });
  assert.throws(() => s.calendarUpdate(e.id, { kind: 'book', event_date: '2026-12-20', media_id: film.id }), /нельзя связать/);
  assert.equal(s.calendarGet(e.id).kind, 'movie', 'неудачное редактирование не меняет событие');
});

test('удаление произведения оставляет событие, но снимает связь', () => {
  const s = mem();
  const m = s.create({ category: 'game', title: 'Hades' });
  const e = s.calendarCreate({ kind: 'game', event_date: '2026-12-20', media_id: m.id });
  s.remove(m.id);
  const left = s.calendarGet(e.id);
  assert.ok(left, 'событие осталось');
  assert.equal(left.media_id, null);
  assert.equal(left.title, 'Hades', 'название сохранено');
  assert.equal(left.media_category, null);
});

test('удаление события не трогает произведение', () => {
  const s = mem();
  const m = s.create({ category: 'book', title: 'Книга', rating: 7 });
  const e = s.calendarCreate({ kind: 'book', event_date: '2026-12-20', media_id: m.id });
  s.calendarDelete(e.id);
  assert.equal(s.get(m.id).title, 'Книга');
  assert.equal(s.get(m.id).rating, 7);
});

test('отметка «выполнено» и обратно', () => {
  const s = mem();
  const e = s.calendarCreate({ kind: 'personal', title: 'X', event_date: '2026-12-20' });
  const d = s.calendarSetDone(e.id, true);
  assert.equal(d.done, true);
  assert.ok(d.done_at);
  assert.equal(s.calendarUpdate(e.id, { kind: 'personal', title: 'X2', event_date: '2026-12-21' }).done, true, 'редактирование не сбрасывает выполнение');
  const u = s.calendarSetDone(e.id, false);
  assert.equal(u.done, false);
  assert.equal(u.done_at, null);
  assert.throws(() => s.calendarSetDone('nope', true), /не найдено/);
});

test('выборка по периоду, категории, группе и скрытию выполненных', () => {
  const s = mem();
  s.seedDemo();
  const film = s.search('интерстеллар')[0], book = s.search('пикник')[0];
  const a = s.calendarCreate({ kind: 'movie', event_date: '2026-12-05', media_id: film.id });
  const b = s.calendarCreate({ kind: 'book', event_date: '2026-12-31', media_id: book.id });
  const c = s.calendarCreate({ kind: 'premiere', title: 'Дюна 3', event_date: '2026-12-18', media_id: film.id });
  const d = s.calendarCreate({ kind: 'personal', title: 'Праздник', event_date: '2027-01-01' });
  s.calendarSetDone(a.id, true);

  const ids = r => r.map(x => x.id);
  assert.deepEqual(ids(s.calendarList({ from: '2026-12-01', to: '2026-12-31' })), [a.id, c.id, b.id], 'границы включены, порядок по дате');
  assert.deepEqual(ids(s.calendarList({ from: '2026-12-06', to: '2026-12-30' })), [c.id]);
  assert.deepEqual(ids(s.calendarList({ category: 'movie' })).sort(), [a.id, c.id].sort(), 'премьера считается по связанному произведению');
  assert.deepEqual(ids(s.calendarList({ category: 'book' })), [b.id]);
  assert.deepEqual(ids(s.calendarList({ group: 'personal' })), [d.id]);
  assert.deepEqual(ids(s.calendarList({ group: 'premiere' })), [c.id]);
  assert.equal(s.calendarList({ hideDone: true }).some(x => x.id === a.id), false);
  assert.equal(s.calendarList({ group: 'all', category: 'all' }).length, 4);
  assert.throws(() => s.calendarList({ group: "x'); DROP TABLE" }), /Неизвестная группа/);
  assert.throws(() => s.calendarList({ category: 'nope' }), /Неизвестный раздел/);
  assert.throws(() => s.calendarList({ from: 'вчера' }), /неверно/);
});

test('события переживают перезапуск вместе с библиотекой', () => {
  const dir = tmp(), dbPath = path.join(dir, 'u.db'), coversDir = path.join(dir, 'covers');
  let s = createServices({ dbPath, coversDir });
  const m = s.create({ category: 'series', title: 'Тьма' });
  const e = s.calendarCreate({ kind: 'series', event_date: '2026-12-20', media_id: m.id, description: 'Сезон 2' });
  s.calendarSetDone(e.id, true);
  s.close();
  s = createServices({ dbPath, coversDir });
  const again = s.calendarGet(e.id);
  assert.equal(again.title, 'Тьма');
  assert.equal(again.media_id, m.id);
  assert.equal(again.description, 'Сезон 2');
  assert.equal(again.done, true);
  assert.equal(s.calendarList({ from: '2026-12-01', to: '2026-12-31' }).length, 1);
  s.close();
});

test('миграция: существующая база версии 2 получает календарь без потери данных', () => {
  const dir = tmp(), dbPath = path.join(dir, 'old.db'), coversDir = path.join(dir, 'covers');
  let s = createServices({ dbPath, coversDir });
  s.seedDemo();
  const total = count(s, 'media_items');
  s._db.exec('DROP TABLE calendar_events; DROP TABLE collection_items; DROP TABLE collections; DROP TABLE notes; PRAGMA user_version = 2;'); // имитация базы прототипа 0.2
  s.close();
  s = createServices({ dbPath, coversDir });
  assert.equal(s._db.prepare('PRAGMA user_version').get().user_version, 5);
  assert.equal(count(s, 'media_items'), total, 'библиотека цела');
  assert.equal(s.calendarList().length, 0);
  assert.ok(s.calendarCreate({ kind: 'personal', title: 'ок', event_date: '2026-12-20' }).id);
  s.close();
});

test('ограничения БД защищают от некорректных данных даже в обход сервиса', () => {
  const s = mem();
  const ins = (kind, date) => s._db.prepare("INSERT INTO calendar_events(id,kind,title,event_date,created_at,updated_at) VALUES ('1',?,'t',?,'x','x')").run(kind, date);
  assert.throws(() => ins('bad', '2026-01-01'));
  assert.throws(() => ins('personal', 'tomorrow'));
});

test('методы календаря доступны через IPC-белый список', () => {
  for (const n of ['calendarList', 'calendarGet', 'calendarCreate', 'calendarUpdate', 'calendarDelete', 'calendarSetDone'])
    assert.ok(PUBLIC_METHODS.includes(n), n);
  const s = mem();
  for (const n of PUBLIC_METHODS) assert.equal(typeof s[n], 'function', n + ' реализован');
  assert.equal(s.meta().calendarKinds.length, 8);
});
