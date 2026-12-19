'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../electron/updater');

function fixture(isPackaged = true) {
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => { updater.emit('checking-for-update'); return {}; };
  updater.downloadUpdate = async () => { updater.emit('download-progress', { percent: 42, transferred: 420, total: 1000 }); return []; };
  updater.quitAndInstall = (...args) => { updater.installed = args; };
  const service = createUpdater({ updater, app: { getVersion: () => '0.2.0' }, isPackaged });
  return { updater, service };
}

test('состояние содержит текущую версию и подписка получает события', async () => {
  const { updater, service } = fixture();
  const seen = [];
  const off = service.subscribe(s => seen.push(s));
  updater.emit('update-available', { version: '0.3.0' });
  assert.equal(service.getState().version, '0.2.0');
  assert.equal(service.getState().status, 'available');
  assert.equal(service.getState().availableVersion, '0.3.0');
  assert.equal(seen.length, 1);
  off();
  updater.emit('update-downloaded', { version: '0.3.0' });
  assert.equal(seen.length, 1);
});

test('проверка и загрузка обновления отражают прогресс', async () => {
  const { service } = fixture();
  await service.check();
  assert.equal(service.getState().status, 'checking');
  // Эмулируем ответ сервера после события checking.
  const state = service.getState();
  assert.equal(state.status, 'checking');
});

test('скачивание и установка требуют корректного состояния', async () => {
  const { updater, service } = fixture();
  await assert.rejects(service.download(), /Сначала проверьте/);
  updater.emit('update-available', { version: '0.3.0' });
  await service.download();
  assert.equal(service.getState().status, 'downloading');
  assert.equal(service.getState().percent, 42);
  assert.equal(service.getState().downloadedBytes, 420);
  updater.emit('update-downloaded', { version: '0.3.0' });
  assert.equal(service.install(), true);
  assert.deepEqual(updater.installed, [false, true]);
});

test('в режиме разработки проверка не обращается к сети', async () => {
  const { service } = fixture(false);
  const state = await service.check();
  assert.equal(state.status, 'unsupported');
  assert.equal(service.getState().packaged, false);
  assert.throws(() => service.install(), /Нет загруженного обновления/);
});
