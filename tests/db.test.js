'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createServices } = require('../electron/db');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'universe-'));

test('фильм сохраняется и переживает перезапуск (критерий этапа 3)', () => {
  const dir = tmp(), dbPath = path.join(dir, 'u.db');
  let s = createServices({ dbPath, coversDir: path.join(dir, 'covers') });
  const m = s.create({ category: 'movie', title: 'Солярис', release_year: 1972, genres: 'Фантастика, Драма', rating: 9 });
  assert.equal(m.rating, 9);
  assert.deepEqual(m.genres.sort(), ['Драма', 'Фантастика']);
  s.close();
  s = createServices({ dbPath, coversDir: path.join(dir, 'covers') });
  const again = s.get(m.id);
  assert.equal(again.title, 'Солярис');
  assert.equal(again.rating, 9);
  s.close();
});

test('полнотекстовый поиск по-русски, по префиксу и без учёта регистра', () => {
  const s = createServices({ dbPath: ':memory:' });
  s.create({ category: 'movie', title: 'Интерстеллар' });
  s.create({ category: 'book', title: 'Мастер и Маргарита' });
  assert.equal(s.search('интерст')[0].title, 'Интерстеллар');
  assert.equal(s.search('МАСТЕР')[0].category, 'book');
  assert.equal(s.search('"; DROP TABLE').length, 0);
  s.update(s.search('интерст')[0].id, { title: 'Дюна' });
  assert.equal(s.search('интерст').length, 0);
  assert.equal(s.search('дюна').length, 1);
});

test('личная и внешняя оценки хранятся раздельно и валидируются', () => {
  const s = createServices({ dbPath: ':memory:' });
  const m = s.create({ category: 'movie', title: 'X' });
  assert.throws(() => s.setRating(m.id, 10.3));
  assert.throws(() => s.setRating(m.id, 0));
  assert.equal(s.setRating(m.id, 8.5).rating, 8.5);
  let r = s.saveExternalRating(m.id, { source: 'IMDb', value: 7.9, scale_max: 10, vote_count: 1200 });
  assert.equal(r.external.length, 1);
  r = s.saveExternalRating(m.id, { source: 'IMDb', value: 8.0, scale_max: 10 });
  assert.equal(r.external.length, 1, 'повторный ввод источника обновляет запись');
  assert.equal(r.external[0].value, 8);
  assert.throws(() => s.saveExternalRating(m.id, { source: 'Кинопоиск', value: 11, scale_max: 10 }));
  assert.throws(() => s.saveExternalRating(m.id, { source: 'A', value: 5, source_url: 'javascript:alert(1)' }));
  assert.equal(r.rating, 8.5, 'внешняя оценка не меняет личную');
  assert.equal(s.setRating(m.id, null).rating, null);
});

test('статусы зависят от раздела, история и счётчики', () => {
  const s = createServices({ dbPath: ':memory:' });
  const g = s.create({ category: 'game', title: 'Hades' });
  const f = s.create({ category: 'movie', title: 'Y' });
  assert.equal(s.setStatus(g.id, 'full').status, 'full');
  assert.throws(() => s.setStatus(f.id, 'full'));
  assert.throws(() => s.setStatus(f.id, 'hacked'));
  assert.deepEqual(s.statusCounts('game'), { all: 1, full: 1 });
  assert.ok(s.history(g.id).some(e => e.type === 'status'));
});

test('удаление убирает связанные данные и поисковый индекс', () => {
  const s = createServices({ dbPath: ':memory:' });
  const m = s.create({ category: 'book', title: 'Удаляемая', rating: 5, genres: 'Тест' });
  s.saveExternalRating(m.id, { source: 'Goodreads', value: 4, scale_max: 5 });
  s.remove(m.id);
  assert.equal(s.get(m.id), null);
  assert.equal(s.search('удаляемая').length, 0);
  assert.equal(s._db.prepare('SELECT COUNT(*) n FROM external_ratings').get().n, 0);
  assert.equal(s._db.prepare('SELECT COUNT(*) n FROM personal_ratings').get().n, 0);
});

test('валидация ввода и демо-данные', () => {
  const s = createServices({ dbPath: ':memory:' });
  assert.throws(() => s.create({ category: 'movie', title: '  ' }));
  assert.throws(() => s.create({ category: 'nope', title: 'A' }));
  assert.throws(() => s.create({ category: 'movie', title: 'A', release_year: 1700 }));
  assert.throws(() => s.create({ category: 'movie', title: 'A', cover_path: '../../etc/passwd' }));
  s.seedDemo(); s.seedDemo();
  const h = s.home();
  assert.equal(h.counts.movie, 4);
  assert.equal(Object.values(h.counts).reduce((a, b) => a + b, 0), 16);
  assert.ok(h.favorites.length > 0 && h.activity.length > 0);
  assert.equal(s.get(s.search('интерстеллар')[0].id).external.length, 2);
});
