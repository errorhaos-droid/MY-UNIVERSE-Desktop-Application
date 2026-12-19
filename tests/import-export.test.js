'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

test('резервная копия включает библиотеку и заметки; восстановление работает', () => {
  const source = createServices({ dbPath: ':memory:' });
  const item = source.create({ category:'movie', title:'Тестовый фильм', release_year:2024, genres:['Драма'] });
  source.noteCreate({ title:'Моя заметка', body:'Текст заметки', tags:['тест'], media_id:item.id });
  source.settingsSave({ theme:'light' });
  source.setSetting('tmdb_key', 'secret-api-key');

  const backup = source.dataExport();
  assert.equal(backup.format, 'my-universe-backup');
  assert.equal(backup.tables.media_items.length, 1);
  assert.equal(backup.tables.notes.length, 1);
  assert.equal(backup.tables.settings.some(x => x.key === 'tmdb_key'), false);

  const target = createServices({ dbPath: ':memory:' });
  const result = target.dataImport(backup, 'replace');
  assert.equal(result.mode, 'replace');
  assert.equal(target.list({ category:'movie' }).length, 1);
  assert.equal(target.noteList().length, 1);
  assert.equal(target.settingsGet().theme, 'light');
  assert.equal(target.getSetting('tmdb_key'), null);
  assert.ok(PUBLIC_METHODS.includes('dataExport') && PUBLIC_METHODS.includes('dataImport'));
});

test('импорт объединяет данные и отклоняет несовместимые файлы без изменений', () => {
  const source = createServices({ dbPath: ':memory:' });
  source.create({ category:'book', title:'Книга из копии' });
  const backup = source.dataExport();
  const target = createServices({ dbPath: ':memory:' });
  target.create({ category:'movie', title:'Моя запись' });
  target.dataImport(backup, 'merge');
  assert.equal(target.list({ category:'movie' }).length, 1);
  assert.equal(target.list({ category:'book' }).length, 1);
  assert.throws(() => target.dataImport({ format:'wrong', version:1, tables:{} }, 'replace'));
  assert.equal(target.list({ category:'movie' }).length, 1);
});
