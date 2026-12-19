'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServices, PUBLIC_METHODS } = require('../electron/db');
const mem = () => createServices({ dbPath: ':memory:' });

test('заметки: создание, поиск, редактирование и удаление', () => {
  const s = mem();
  const media = s.create({ category:'movie', title:'Интерстеллар' });
  const n = s.noteCreate({ title:'Впечатления', body:'Очень сильная история', note_type:'review', tags:['космос','любимое'], media_id:media.id, is_spoiler:true });
  assert.equal(n.media_title, 'Интерстеллар');
  assert.deepEqual(n.tags, ['космос','любимое']);
  assert.equal(n.is_spoiler, 1);
  assert.equal(s.noteList({q:'космос'}).length, 1);
  assert.equal(s.noteList({q:'Интерстеллар'}).length, 1);
  const updated = s.noteUpdate(n.id, { title:'Короткая мысль', body:'Пересмотреть', tags:'повтор', note_type:'thought' });
  assert.equal(updated.title, 'Короткая мысль');
  assert.equal(updated.media_id, null);
  assert.equal(s.noteDelete(n.id), true);
  assert.equal(s.noteList().length, 0);
  s.close();
});

test('заметки: валидация, удаление связанного произведения и IPC', () => {
  const s = mem();
  assert.throws(() => s.noteCreate({ title:' ' }), /заголовок/i);
  const media = s.create({ category:'book', title:'Книга' });
  const n = s.noteCreate({ title:'Цитата', media_id:media.id });
  s.remove(media.id);
  assert.equal(s.noteGet(n.id).media_id, null);
  for (const name of ['noteList','noteGet','noteCreate','noteUpdate','noteDelete']) {
    assert.ok(PUBLIC_METHODS.includes(name));
    assert.equal(typeof s[name], 'function');
  }
  s.close();
});
