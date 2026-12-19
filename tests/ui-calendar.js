// Проверка календаря в Chromium без Electron: реальный renderer + реальная БД через мост.
// Запуск: NODE_PATH=<путь к playwright> node tests/ui-calendar.js
const { chromium } = require('playwright');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date(), TODAY = ymd(now), TOMORROW = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uical-'));
  const dbPath = path.join(dir, 'u.db'), coversDir = path.join(dir, 'covers');
  const out = process.env.SHOTS || dir;
  const errors = [];
  const ok = (c, m) => { if (!c) errors.push('ASSERT: ' + m); };
  let svc = createServices({ dbPath, coversDir });
  svc.seedDemo();
  const mediaCount = () => svc._db.prepare('SELECT COUNT(*) n FROM media_items').get().n;
  const total0 = mediaCount();

  const browser = await chromium.launch();
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.exposeFunction('__call', (name, args) => {
      if (!PUBLIC_METHODS.includes(name)) return { ok: false, error: 'bad' };
      try {
        const d = svc[name](...args);
        return { ok: true, data: name === 'meta' ? { ...d, coversUrl: pathToFileURL(coversDir).href + '/' } : d };
      } catch (e) { return { ok: false, error: e.message }; }
    });
    await page.addInitScript(() => {
      window.universe = {
        call: async (n, ...a) => { const r = await window.__call(n, a); if (!r.ok) throw new Error(r.error); return r.data; },
        pickCover: async () => null,
      };
    });
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href);
    await page.waitForSelector('.counter');
    return page;
  };

  let page = await open();

  // 1. раздел открывается, сетка, текущий и выбранный день
  await page.click('a[data-nav="#/calendar"]');
  await page.waitForSelector('.cal-grid .cal-cell');
  ok((await page.locator('.cal-cell').count()) === 42, '42 ячейки сетки');
  ok((await page.locator('.cal-head span').allTextContents()).join() === 'Пн,Вт,Ср,Чт,Пт,Сб,Вс', 'дни недели с понедельника');
  ok((await page.textContent('.cal-title')) === `${MONTHS[now.getMonth()]} ${now.getFullYear()}`, 'заголовок месяца');
  ok((await page.locator(`.cal-cell.today[data-date="${TODAY}"]`).count()) === 1, 'выделен сегодняшний день');
  ok((await page.locator(`.cal-cell.sel[data-date="${TODAY}"]`).count()) === 1, 'выбран сегодняшний день');
  ok(await page.locator('a[data-nav="#/calendar"].active').count() === 1, 'пункт меню подсвечен');
  ok((await page.locator('.cal-legend li').count()) === 8, 'легенда на 8 типов');

  // 2. переключение месяцев и возврат к сегодняшней дате
  const titleBefore = await page.textContent('.cal-title');
  await page.click('[data-cal="next"]');
  await page.waitForFunction(t => document.querySelector('.cal-title').textContent !== t, titleBefore);
  ok(!(await page.textContent('.cal-title')).startsWith(MONTHS[now.getMonth()] + ' ' + now.getFullYear()), 'следующий месяц');
  await page.click('[data-cal="prev"]');
  await page.waitForFunction(t => document.querySelector('.cal-title').textContent === t, titleBefore);
  await page.click('[data-cal="prev"]');
  await page.waitForFunction(t => document.querySelector('.cal-title').textContent !== t, titleBefore);
  await page.click('[data-cal="today"]');
  await page.waitForSelector(`.cal-cell.today.sel`);
  ok((await page.textContent('.cal-title')) === `${MONTHS[now.getMonth()]} ${now.getFullYear()}`, 'кнопка «Сегодня»');

  // 3. создание личного события
  await page.click('.cal-bar [data-cal="add"]');
  await page.waitForSelector('dialog[open]');
  ok((await page.inputValue('dialog [name=event_date]')) === TODAY, 'дата по умолчанию — выбранный день');
  await page.selectOption('dialog [name=kind]', 'personal');
  await page.click('dialog .btn.primary'); // без названия
  ok((await page.textContent('#cerr')).includes('название'), 'ошибка: нет названия');
  await page.fill('dialog [name=title]', 'Киновечер с друзьями');
  await page.fill('dialog [name=description]', 'Принести попкорн');
  await page.screenshot({ path: out + '/c1-form.png' });
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.cal-ev');
  ok((await page.locator(`.cal-cell[data-date="${TODAY}"] .cal-pill`).count()) === 1, 'событие видно в ячейке');
  ok((await page.textContent('.cal-ev b')) === 'Киновечер с друзьями', 'событие в панели дня');
  ok((await page.textContent('.cal-ev p')) === 'Принести попкорн', 'описание в панели дня');

  // 4. событие, связанное с библиотекой (выбор из списка, без дубликата)
  await page.click('.cal-bar [data-cal="add"]');
  await page.waitForSelector('dialog[open]');
  await page.selectOption('dialog [name=kind]', 'movie');
  await page.fill('dialog [name=event_date]', TOMORROW);
  await page.fill('#cp-q', 'интерст');
  await page.waitForFunction(() => { const b = document.querySelectorAll('#cp-list button'); return b.length === 1 && b[0].textContent.includes('Интерстеллар'); });
  await page.screenshot({ path: out + '/c2-picker.png' });
  await page.click('#cp-list button');
  ok((await page.textContent('#cp-sel')).includes('Интерстеллар'), 'произведение выбрано');
  // смена типа на несовместимый снимает связь
  await page.selectOption('dialog [name=kind]', 'book');
  ok(await page.locator('#cp-sel').isHidden(), 'связь снята при смене типа');
  ok((await page.textContent('#cp-hint')).includes('Связь снята'), 'подсказка про снятие связи');
  await page.selectOption('dialog [name=kind]', 'movie');
  await page.fill('#cp-q', 'интерст');
  await page.waitForFunction(() => { const b = document.querySelectorAll('#cp-list button'); return b.length === 1 && b[0].textContent.includes('Интерстеллар'); });
  await page.click('#cp-list button');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('dialog', { state: 'detached' });
  ok(mediaCount() === total0, 'библиотека не выросла после события');
  await page.click(`.cal-cell[data-date="${TOMORROW}"]`).catch(() => {});
  await page.waitForSelector(`.cal-cell.sel[data-date="${TOMORROW}"]`);
  ok((await page.textContent('.cal-ev b')) === 'Интерстеллар', 'название взято из библиотеки');
  await page.screenshot({ path: out + '/c3-month.png' });

  // 5. переход к карточке произведения
  await page.click('.cal-open');
  await page.waitForSelector('.item-title');
  ok((await page.textContent('.item-title')) === 'Интерстеллар', 'открылась карточка произведения');
  ok((await page.locator('.rtile').count()) === 3, 'оценки на карточке не пострадали');
  ok((await page.textContent('.cal-item')).includes('Запланировать'), 'блок «В календаре» на карточке');
  ok((await page.locator('.cal-item .feed li').count()) === 1, 'на карточке видно запланированное событие');
  await page.screenshot({ path: out + '/c4-item.png' });
  // «Запланировать» с карточки: произведение и тип подставлены
  await page.click('[data-act="cal-plan"]');
  await page.waitForSelector('dialog[open]');
  ok((await page.inputValue('dialog [name=kind]')) === 'movie', 'тип по разделу произведения');
  ok((await page.textContent('#cp-sel')).includes('Интерстеллар'), 'произведение подставлено');
  await page.fill('dialog [name=event_date]', ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3)));
  await page.click('dialog .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('.cal-item .feed li').length === 2);
  ok(mediaCount() === total0, 'библиотека не выросла и после «Запланировать»');
  await page.click('.cal-item .feed li a');
  await page.waitForSelector('.cal-grid');

  // 6. редактирование + отметка выполненным
  await page.click(`.cal-cell[data-date="${TODAY}"]`);
  await page.waitForSelector(`.cal-cell.sel[data-date="${TODAY}"]`);
  await page.click('.cal-ev [data-cal="edit"]');
  await page.waitForSelector('dialog[open]');
  ok((await page.inputValue('dialog [name=title]')) === 'Киновечер с друзьями', 'форма заполнена данными события');
  await page.fill('dialog [name=title]', 'Киновечер (перенесён)');
  await page.selectOption('dialog [name=kind]', 'premiere');
  await page.check('dialog [name=done]');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.cal-ev.done');
  ok((await page.textContent('.cal-ev b')) === 'Киновечер (перенесён)', 'название обновилось');
  ok((await page.locator('.cal-ev.k-premiere').count()) === 1, 'тип обновился');
  ok((await page.locator(`.cal-cell[data-date="${TODAY}"] .cal-pill.done`).count()) === 1, 'выполненное событие зачёркнуто в ячейке');
  // снять отметку чекбоксом и поставить снова
  await page.click('.cal-check');
  await page.waitForSelector('.cal-ev:not(.done)');
  await page.click('.cal-check');
  await page.waitForSelector('.cal-ev.done');

  // 7. фильтры
  await page.click('[data-cal="cat"][data-v="movie"]');
  await page.waitForFunction(() => document.querySelectorAll('.cal-pill').length >= 1);
  ok((await page.locator(`.cal-cell[data-date="${TODAY}"] .cal-pill`).count()) === 0, 'категория «Фильмы» скрыла премьеру без связи');
  ok((await page.locator(`.cal-cell[data-date="${TOMORROW}"] .cal-pill`).count()) === 1, 'событие-фильм осталось');
  await page.click('[data-cal="cat"][data-v="all"]');
  await page.click('[data-cal="group"][data-v="personal"]');
  await page.waitForFunction(() => document.querySelectorAll('.cal-pill').length === 0);
  await page.click('[data-cal="group"][data-v="all"]');
  await page.click('[data-cal="hide"]');
  await page.waitForFunction(d => document.querySelectorAll(`.cal-cell[data-date="${d}"] .cal-pill`).length === 0, TODAY);
  await page.click('[data-cal="hide"]');
  await page.waitForSelector(`.cal-cell[data-date="${TODAY}"] .cal-pill`);

  // 8. ближайшие дни и клавиатура
  ok((await page.locator('.cal-up-row').count()) >= 2, 'список ближайших событий');
  await page.focus(`.cal-cell[data-date="${TODAY}"]`);
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector(`.cal-cell.sel[data-date="${TOMORROW}"]`);
  ok(await page.evaluate(d => document.activeElement.dataset.date === d, TOMORROW), 'фокус следует за выбором');
  await page.screenshot({ path: out + '/c5-filters.png' });

  // 9. перезапуск «приложения»: новая БД-сессия на том же файле, новая страница
  const before = svc.calendarList().length;
  await page.close(); svc.close();
  svc = createServices({ dbPath, coversDir });
  page = await open();
  await page.click('a[data-nav="#/calendar"]');
  await page.waitForSelector('.cal-grid .cal-cell');
  ok(svc.calendarList().length === before && before === 3, 'события на месте после перезапуска (' + before + ')');
  ok((await page.locator(`.cal-cell[data-date="${TODAY}"] .cal-pill.done`).count()) === 1, 'выполненное осталось выполненным');
  ok((await page.locator(`.cal-cell[data-date="${TOMORROW}"] .cal-pill`).count()) === 1, 'связанное событие на месте');

  // 10. удаление с подтверждением; отмена не удаляет; произведение остаётся
  let dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); dialogs.length === 1 ? d.dismiss() : d.accept(); });
  await page.click(`.cal-cell[data-date="${TOMORROW}"]`);
  await page.waitForSelector(`.cal-cell.sel[data-date="${TOMORROW}"]`);
  await page.click('.cal-ev [data-cal="del"]');
  await page.waitForTimeout(150);
  ok(dialogs.length === 1 && dialogs[0].includes('Интерстеллар') && dialogs[0].includes('останется'), 'запрос подтверждения удаления');
  ok(svc.calendarList().length === 3, 'отмена удаления ничего не удаляет');
  await page.click('.cal-ev [data-cal="del"]');
  await page.waitForFunction(d => !document.querySelector(`.cal-cell[data-date="${d}"] .cal-pill`), TOMORROW);
  ok(svc.calendarList().length === 2, 'событие удалено');
  ok(mediaCount() === total0 && svc.search('интерстеллар').length === 1, 'произведение осталось в библиотеке');

  // 11. пустое состояние и общий вид
  await page.click('[data-cal="group"][data-v="premiere"]');
  await page.waitForSelector('.cal-grid');
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.screenshot({ path: out + '/c6-narrow.png' });
  await page.setViewportSize({ width: 1440, height: 900 });

  await browser.close(); svc.close();
  console.log(errors.length ? 'ПРОБЛЕМЫ:\n' + errors.join('\n') : 'UI календаря: всё в порядке');
  console.log('Скриншоты:', out);
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('СБОЙ СЦЕНАРИЯ:', e.stack.split('\n').slice(0,4).join('\n')); process.exit(2); });
