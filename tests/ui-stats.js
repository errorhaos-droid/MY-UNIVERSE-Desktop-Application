// Проверка раздела «Статистика» в Chromium без Electron: реальный renderer + реальная БД через мост.
// Запуск: NODE_PATH=<путь к playwright> node tests/ui-stats.js   (скриншоты: SHOTS=<папка>)
const { chromium } = require('playwright');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uistats-'));
  const coversDir = path.join(dir, 'covers');
  const out = process.env.SHOTS || dir;
  const errors = [];
  const ok = (c, m) => { if (!c) errors.push('ASSERT: ' + m); };

  const svc = createServices({ dbPath: path.join(dir, 'u.db'), coversDir });
  svc.seedDemo();
  const demoTotal = svc._db.prepare('SELECT COUNT(*) n FROM media_items').get().n;
  const games = svc._db.prepare("SELECT COUNT(*) n FROM media_items WHERE category='game'").get().n;
  // чуть календаря
  const today = new Date(), pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const tomorrow = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  const ev1 = svc.calendarCreate({ kind: 'personal', title: 'Кинопоказ', event_date: tomorrow });
  const ev2 = svc.calendarCreate({ kind: 'personal', title: 'Уже было', event_date: ymd(today) });
  svc.calendarSetDone(ev2.id, true);

  const browser = await chromium.launch();
  const open = async (service, opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('dialog', d => d.accept());
    await page.exposeFunction('__call', (name, args) => {
      if (!PUBLIC_METHODS.includes(name)) return { ok: false, error: 'bad' };
      try {
        const d = service[name](...args);
        return { ok: true, data: name === 'meta' ? { ...d, coversUrl: pathToFileURL(coversDir).href + '/' } : d };
      } catch (e) { return { ok: false, error: e.message }; }
    });
    await page.addInitScript(() => {
      window.universe = {
        call: async (n, ...a) => { const r = await window.__call(n, a); if (!r.ok) throw new Error(r.error); return r.data; },
        pickCover: async () => null,
        tmdb: async () => { throw new Error('offline'); },
      };
    });
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href);
    await page.waitForSelector('.counter');
    return page;
  };
  const kpi = (page, sel) => page.$eval(sel, el => Number(el.dataset.n));
  const hero = page => kpi(page, '.kpi.hero b.cu');
  const goStats = async page => { await page.click('a[data-nav="#/stats"]'); await page.waitForSelector('.stats .kpi'); };

  let page = await open(svc);

  // 1. раздел открывается, пункт меню подсвечен, нет «скоро»
  ok((await page.locator('a[data-nav="#/stats"]').count()) === 1, 'пункт «Статистика» — рабочая ссылка');
  await goStats(page);
  ok((await page.locator('a[data-nav="#/stats"].active').count()) === 1, 'пункт меню подсвечен');
  ok((await page.textContent('.stats h1')) === 'Статистика', 'заголовок');
  ok((await page.locator('.kpi').count()) === 10, '10 карточек показателей');
  ok((await page.locator('.chart, .donut').count()) === 6, 'шесть SVG-графиков нарисованы');
  ok((await page.locator('.chart .col').count()) > 0, 'столбцы на графике');

  await page.waitForTimeout(1000);
  const heights = await page.$$eval('.chart .col', els => els.map(el => ({ attr: Number(el.getAttribute('height')), real: el.getBoundingClientRect().height })));
  ok(heights.length > 0 && heights.every(h => h.real > h.attr * 0.3), 'столбцы графиков имеют заданную высоту (CSS не перебивает атрибут): ' + JSON.stringify(heights.slice(0, 3)));

  // 2. числа совпадают с базой
  ok((await hero(page)) === demoTotal, 'всего произведений = ' + demoTotal);
  const st = svc.statistics({});
  const cards = await page.$$eval('.kpi', els => els.map(e => ({ label: e.querySelector('span').textContent, n: Number(e.querySelector('b').dataset.n) })));
  const byLabel = Object.fromEntries(cards.map(c => [c.label, c.n]));
  ok(byLabel['Завершено'] === st.library.completed, 'завершено');
  ok(byLabel['В процессе'] === st.library.inProgress, 'в процессе');
  ok(byLabel['Запланировано'] === st.library.planned, 'запланировано');
  const meta = svc.meta();
  for (const c of meta.categories) ok(byLabel[c.name] === st.library.byCategory[c.id], 'счётчик раздела ' + c.name);
  ok((await page.textContent('.avg b')).includes(String(st.ratings.average).replace('.', ',')), 'средняя оценка на экране');
  ok((await page.locator('.toplist').first().locator('li').count()) === st.ratings.highest.length, 'список лучших');
  ok((await page.locator('.st-tile').count()) === 9, 'плитки активности и календаря');
  const calTexts = await page.$$eval('.st-tiles.four .st-tile', els => els.map(e => e.querySelector('.cu').dataset.n));
  ok(calTexts.join() === ['2', '1', '1', '0'].join(), 'календарь: 2 события, 1 выполнено, 1 предстоящее, 0 просрочено — получили ' + calTexts.join());

  // 3. после анимации числа равны итоговым
  await page.waitForTimeout(1500);
  ok((await page.textContent('.kpi.hero b.cu')) === String(demoTotal), 'после анимации показано итоговое число');
  await page.screenshot({ path: path.join(out, 'stats-all-1440.png'), fullPage: false });
  await page.$eval('#view', el => { el.scrollTop = 900; });
  await page.screenshot({ path: path.join(out, 'stats-all-1440-b.png') });
  await page.$eval('#view', el => { el.scrollTop = 1800; });
  await page.screenshot({ path: path.join(out, 'stats-all-1440-c.png') });
  await page.$eval('#view', el => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, 'stats-all-1440-d.png') });
  await page.$eval('#view', el => { el.scrollTop = 0; });

  // 4. периоды и фильтр по разделу
  for (const [v, text] of [['year', 'за этот год'], ['month', 'за этот месяц'], ['last30', 'за последние 30 дней'], ['all', 'за всё время']]) {
    await page.click(`[data-stats="period"][data-v="${v}"]`);
    await page.waitForFunction(t => document.querySelector('.stats .banner .muted').textContent.includes(t), text);
    ok((await page.locator(`[data-stats="period"][data-v="${v}"][aria-pressed="true"]`).count()) === 1, 'активный период ' + v);
    ok((await hero(page)) === demoTotal, 'счётчики библиотеки не зависят от периода (' + v + ')');
  }
  await page.click('[data-stats="period"][data-v="month"]');
  await page.waitForTimeout(100);
  const monthCharts = svc.statistics({ period: 'month' }).charts;
  ok((await page.locator('.panel-head', { hasText: 'Добавлено в коллекцию' }).textContent()).includes(String(monthCharts.addedTotal)), 'добавлено за месяц = ' + monthCharts.addedTotal);
  await page.screenshot({ path: path.join(out, 'stats-month.png') });

  await page.click('[data-stats="period"][data-v="all"]');
  await page.click('[data-stats="cat"][data-v="game"]');
  await page.waitForFunction(() => document.querySelector('.stats .banner .muted').textContent.includes('Игры'));
  ok((await hero(page)) === games, 'фильтр «Игры»: всего = ' + games);
  ok((await kpi(page, 'a.kpi[href="#/lib/movie"] b')) === 0, 'другие разделы обнулены');
  await page.click('[data-stats="cat"][data-v="all"]');
  await page.waitForFunction(n => Number(document.querySelector('.kpi.hero b.cu').dataset.n) === n, demoTotal);

  // 5. «живость»: изменения в базе подхватываются без перезагрузки страницы
  const created = svc.create({ category: 'movie', title: 'Живой тест', status: 'done', rating: 10 });
  await page.evaluate(() => document.dispatchEvent(new Event('data-changed')));
  await page.waitForFunction(n => Number(document.querySelector('.kpi.hero b.cu').dataset.n) === n, demoTotal + 1);
  ok((await page.locator('.stats.noanim').count()) === 1, 'при живом обновлении анимация не повторяется');
  svc.remove(created.id);
  await page.evaluate(() => document.dispatchEvent(new Event('data-changed')));
  await page.waitForFunction(n => Number(document.querySelector('.kpi.hero b.cu').dataset.n) === n, demoTotal);

  // 6. сценарий пользователя через интерфейс: добавить → оценить → вернуться
  const avgBefore = svc.statistics({}).ratings;
  await page.click('.top [data-act="add"]');
  await page.fill('#mf input[name="title"]', 'Тестовый фильм');
  await page.selectOption('#mf select[name="status"]', 'done');
  await page.fill('#mf input[name="rating"]', '4');
  await page.click('#mf .dlg-foot .primary');
  await page.waitForSelector('.item-title');
  await goStats(page);
  await page.waitForFunction(n => Number(document.querySelector('.kpi.hero b.cu').dataset.n) === n, demoTotal + 1);
  const afterAdd = svc.statistics({}).ratings;
  ok(afterAdd.count === avgBefore.count + 1 && afterAdd.average < avgBefore.average, 'средняя оценка пересчитана после добавления');
  ok((await page.textContent('.avg b')).includes(String(afterAdd.average).replace('.', ',')), 'новая средняя на экране');
  ok((await page.textContent('.avg-side b')) === String(afterAdd.count), 'число оценённых обновилось');

  // 7. удаление через интерфейс уменьшает счётчики
  await page.click('a[data-nav="#/lib/movie"]');
  await page.click('.tile:has-text("Тестовый фильм")');
  await page.waitForSelector('.item-title');
  await page.click('[data-act="del"]');
  await page.waitForSelector('.grid');
  await goStats(page);
  await page.waitForFunction(n => Number(document.querySelector('.kpi.hero b.cu').dataset.n) === n, demoTotal);
  ok(svc.statistics({}).ratings.average === avgBefore.average, 'после удаления средняя вернулась');

  // 8. календарь: новое выполненное событие видно в статистике
  const ev3 = svc.calendarCreate({ kind: 'personal', title: 'Ещё одно', event_date: ymd(today) });
  svc.calendarSetDone(ev3.id, true);
  await page.evaluate(() => document.dispatchEvent(new Event('data-changed')));
  await page.waitForFunction(() => document.querySelectorAll('.st-tiles.four .cu')[1].dataset.n === '2');
  ok(true, 'календарь обновился');

  // 9. нет горизонтальной прокрутки на узком окне
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.waitForTimeout(150);
  ok(await page.$eval('#view', el => el.scrollWidth <= el.clientWidth + 1), 'нет горизонтальной прокрутки при 1100 px');
  await page.screenshot({ path: path.join(out, 'stats-1100.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // 10. «уменьшить анимацию»: числа сразу итоговые
  const calm = await open(svc, { reduce: true });
  await goStats(calm);
  ok((await calm.textContent('.kpi.hero b.cu')) === String(demoTotal), 'при reduced-motion число сразу итоговое');
  ok((await calm.locator('.stats.noanim').count()) === 1, 'при reduced-motion анимации выключены');
  await calm.close();

  // 11. пустая библиотека
  const empty = createServices({ dbPath: ':memory:' });
  const ep = await open(empty);
  await goStats(ep);
  ok((await ep.locator('.st-empty').count()) === 1, 'пустая библиотека: подсказка «добавьте первое»');
  ok((await hero(ep)) === 0, 'пустая библиотека: всего 0');
  ok((await ep.textContent('.avg b')).trim() === '—', 'пустая библиотека: средняя оценка «—», не 0 и не NaN');
  ok(!(await ep.textContent('.stats')).includes('NaN'), 'нет NaN на экране');
  ok((await ep.locator('.chart-empty').count()) >= 6, 'пустые графики показывают заглушку');
  for (const v of ['year', 'month', 'last30']) {
    await ep.click(`[data-stats="period"][data-v="${v}"]`);
    await ep.waitForSelector(`[data-stats="period"][data-v="${v}"][aria-pressed="true"]`);
  }
  await ep.click('[data-stats="cat"][data-v="book"]');
  await ep.waitForSelector('[data-stats="cat"][data-v="book"][aria-pressed="true"]');
  await ep.screenshot({ path: path.join(out, 'stats-empty.png') });
  ok(!(await ep.textContent('.stats')).includes('NaN'), 'нет NaN при фильтрах');

  // 12. другие разделы не сломаны
  await page.click('a[data-nav="#/home"]');
  await page.waitForSelector('.counter');
  await page.click('a[data-nav="#/calendar"]');
  await page.waitForSelector('.cal-grid');
  ok((await page.locator('.cal-cell').count()) === 42, 'календарь работает');
  await page.click('a[data-nav="#/lib/book"]');
  await page.waitForSelector('.grid, .empty');

  await browser.close();
  if (errors.length) { console.error('ПРОВАЛ:\n' + errors.join('\n')); process.exit(1); }
  console.log('UI статистики: все проверки пройдены. Скриншоты:', out);
})().catch(e => { console.error('Сбой теста:', e); process.exit(1); });
