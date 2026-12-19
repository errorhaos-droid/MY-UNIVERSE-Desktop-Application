'use strict';

// Изолированный контроллер обновлений. Не обращается к SQLite и пользовательским файлам.
function createUpdater({ updater, app, isPackaged, platform = process.platform, arch = process.arch }) {
  let state = { status: 'idle', version: app.getVersion(), availableVersion: null, downloadedBytes: 0, totalBytes: 0, percent: 0, message: '' };
  const listeners = new Set();
  const snapshot = () => ({ ...state });
  const emit = patch => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(snapshot());
    return snapshot();
  };
  const on = (event, handler) => updater.on(event, handler);

  on('checking-for-update', () => emit({ status: 'checking', message: 'Проверяем наличие обновлений…' }));
  on('update-available', info => emit({ status: 'available', availableVersion: info.version, percent: 0, message: `Доступна версия ${info.version}` }));
  on('update-not-available', info => emit({ status: 'latest', availableVersion: info?.version || null, percent: 0, message: 'Установлена последняя версия' }));
  on('download-progress', p => emit({ status: 'downloading', downloadedBytes: p.transferred || 0, totalBytes: p.total || 0, percent: Math.max(0, Math.min(100, Number(p.percent) || 0)), message: `Загрузка: ${Math.round(p.percent || 0)}%` }));
  on('update-downloaded', info => emit({ status: 'downloaded', availableVersion: info.version, percent: 100, message: `Версия ${info.version} готова к установке` }));
  on('error', error => emit({ status: 'error', message: error?.message || 'Не удалось выполнить обновление' }));

  return {
    getState: () => ({ ...snapshot(), supported: !!isPackaged, packaged: !!isPackaged }),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async check() {
      if (!isPackaged) return emit({ status: 'unsupported', message: 'Проверка обновлений доступна в установленной версии приложения.' });
      try { await updater.checkForUpdates(); return snapshot(); }
      catch (error) { return emit({ status: 'error', message: error?.message || 'Ошибка проверки обновлений' }); }
    },
    async download() {
      if (!isPackaged) throw new Error('Загрузка обновлений доступна в установленной версии приложения.');
      if (state.status !== 'available') throw new Error('Сначала проверьте наличие обновлений.');
      try { await updater.downloadUpdate(); return snapshot(); }
      catch (error) { emit({ status: 'error', message: error?.message || 'Ошибка загрузки обновления' }); throw error; }
    },
    install() {
      if (!isPackaged || state.status !== 'downloaded') throw new Error('Нет загруженного обновления для установки.');
      updater.quitAndInstall(false, true);
      return true;
    },
  };
}
module.exports = { createUpdater };
