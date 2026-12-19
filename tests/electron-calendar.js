// Проверка в настоящем Electron: main.js + preload.js + IPC + файл БД, с полным перезапуском процесса.
// Запуск (Linux): NODE_PATH=<путь к playwright> xvfb-run -a node tests/electron-calendar.js
const { _electron: electron } = require('playwright');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');

const errors = [];
const ok = (c, m) => { if (!c) errors.push('ASSERT: ' + m); };
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ue-'));
  const launch = () => electron.launch({ executablePath: process.env.ELECTRON_PATH || undefined, args: ['--no-sandbox', `--user-data-dir=${userData}`, path.join(__dirname, '..')] });
  const ready = async app => {
    const win = await app.firstWindow();
    win.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await win.waitForSelector('.counter');
    return win;
  };

  let app = await launch(), win = await ready(app);
  // мост узкий: нет ipcRenderer/require, есть только universe.*
  ok(await win.evaluate(() => typeof require === 'undefined' && typeof window.ipcRenderer === 'undefined'), 'в интерфейсе нет Node/ipcRenderer');
  const bad = await win.evaluate(() => window.universe.call('calendarEvilMethod').then(() => 'passed', e => e.message));
  ok(bad === 'Неизвестный метод', 'IPC отвергает метод вне белого списка: ' + bad);

  await win.click('a[data-nav="#/calendar"]');
  await win.waitForSelector('.cal-grid');
  await win.click('.cal-bar [data-cal="add"]');
  await win.fill('dialog [name=title]', 'Событие из Electron');
  await win.fill('dialog [name=description]', 'Проверка перезапуска');
  await win.click('dialog .btn.primary');
  await win.waitForSelector('.cal-ev');
  ok((await win.textContent('.cal-ev b')) === 'Событие из Electron', 'событие создано через настоящий IPC');
  // ошибка валидации проходит через мост как понятный текст
  const e1 = await win.evaluate(() => window.universe.call('calendarCreate', { kind: 'personal', title: 'x', event_date: '2026-02-30' }).then(() => 'ok', e => e.message));
  ok(e1.includes('не существует'), 'ошибка валидации доходит до интерфейса: ' + e1);
  await app.close();

  // полный перезапуск процесса: новый Electron на тех же данных
  app = await launch(); win = await ready(app);
  await win.click('a[data-nav="#/calendar"]');
  await win.waitForSelector('.cal-grid');
  ok((await win.locator(`.cal-cell[data-date="${TODAY}"] .cal-pill`).count()) === 1, 'событие осталось после перезапуска Electron');
  ok((await win.textContent('.cal-ev p')) === 'Проверка перезапуска', 'описание осталось');
  await win.screenshot({ path: (process.env.SHOTS || userData) + '/e1-electron.png' });
  // редактирование и удаление (confirm — родной диалог Electron, принимаем)
  await win.evaluate(() => { window.confirm = () => true; });
  await win.click('.cal-ev [data-cal="del"]');
  await win.waitForFunction(() => !document.querySelector('.cal-ev'));
  await app.close();

  app = await launch(); win = await ready(app);
  await win.click('a[data-nav="#/calendar"]');
  await win.waitForSelector('.cal-grid');
  ok((await win.locator('.cal-pill').count()) === 0, 'удаление тоже переживает перезапуск');
  await win.click('a[data-nav="#/home"]');
  await win.waitForSelector('.counter');
  ok((await win.locator('.counter').count()) === 6, 'главная и библиотека работают');
  await app.close();

  console.log(errors.length ? 'ПРОБЛЕМЫ:\n' + errors.join('\n') : 'Electron: календарь работает, данные переживают перезапуск');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('СБОЙ:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(2); });
