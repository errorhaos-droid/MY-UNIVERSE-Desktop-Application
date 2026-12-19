'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

const mem = () => createServices({ dbPath: ':memory:' });
const add = (s, title, category='movie') => s.create({ category, title, status:'planned' });

test('подборки: CRUD, смешанные категории, состав и порядок', () => {
  const s = mem();
  const a = add(s, 'Фильм', 'movie'), b = add(s, 'Игра', 'game'), c = add(s, 'Книга', 'book');
  const col = s.collectionCreate({ title:'Мои миры', description:'Разные истории' });
  assert.equal(col.title, 'Мои миры');
  assert.equal(col.item_count, 0);
  s.collectionAddItem(col.id, a.id);
  s.collectionAddItem(col.id, b.id);
  s.collectionAddItem(col.id, c.id);
  s.collectionAddItem(col.id, a.id);
  let got = s.collectionGet(col.id);
  assert.equal(got.item_count, 3);
  assert.deepEqual(got.items.map(x => x.id), [a.id,b.id,c.id]);
  s.collectionReorder(col.id, [c.id,a.id,b.id]);
  assert.deepEqual(s.collectionGet(col.id).items.map(x => x.id), [c.id,a.id,b.id]);
  s.collectionRemoveItem(col.id, a.id);
  assert.equal(s.collectionGet(col.id).item_count, 2);
  assert.equal(s.collectionUpdate(col.id, {title:'Обновлено',description:'Новое'}).title, 'Обновлено');
  assert.equal(s.collectionList().length, 1);
  s.collectionDelete(col.id);
  assert.equal(s.collectionGet(col.id), null);
  assert.ok(s.get(a.id), 'удаление подборки не удаляет произведение');
});

test('произведение может входить в несколько подборок; удаление произведения чистит связи', () => {
  const s = mem(), a = add(s,'Общее произведение');
  const x = s.collectionCreate({title:'Первая'}), y = s.collectionCreate({title:'Вторая'});
  s.collectionAddItem(x.id,a.id); s.collectionAddItem(y.id,a.id);
  assert.equal(s.collectionGet(x.id).item_count,1);
  assert.equal(s.collectionGet(y.id).item_count,1);
  s.remove(a.id);
  assert.equal(s.collectionGet(x.id).item_count,0);
  assert.equal(s.collectionGet(y.id).item_count,0);
});

test('валидация подборок и порядок, IPC whitelist', () => {
  const s = mem(), a = add(s,'A'), b = add(s,'B'), c=s.collectionCreate({title:'X'});
  assert.throws(() => s.collectionCreate({title:' '}), /название/);
  assert.throws(() => s.collectionCreate({title:'x'.repeat(101)}), /длинное/);
  assert.throws(() => s.collectionCreate({title:'X',description:'d'.repeat(2001)}), /длинное/);
  assert.throws(() => s.collectionAddItem(c.id,'missing'), /не найдена/);
  s.collectionAddItem(c.id,a.id); s.collectionAddItem(c.id,b.id);
  assert.throws(() => s.collectionReorder(c.id,[a.id]), /изменился/);
  assert.throws(() => s.collectionReorder(c.id,[a.id,a.id]), /изменился/);
  for (const name of ['collectionList','collectionGet','collectionCreate','collectionUpdate','collectionDelete','collectionAddItem','collectionRemoveItem','collectionReorder'])
    assert.ok(PUBLIC_METHODS.includes(name), `${name} доступен через IPC`);
});

test('подборки и их состав переживают перезапуск приложения', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'universe-collections-'));
  const dbPath = path.join(dir, 'u.db');
  let s = createServices({ dbPath });
  const it = add(s, 'Сохраняемая игра', 'game');
  const c = s.collectionCreate({ title: 'На потом', description: 'Не потерять' });
  s.collectionAddItem(c.id, it.id);
  s.close();
  s = createServices({ dbPath });
  const saved = s.collectionGet(c.id);
  assert.equal(saved.title, 'На потом');
  assert.equal(saved.items[0].title, 'Сохраняемая игра');
  s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
