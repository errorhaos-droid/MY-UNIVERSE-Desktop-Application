// Проверка интерфейса в Chromium без Electron: реальный renderer + реальная БД через мост.
// Запуск: NODE_PATH=<путь к playwright> node tests/ui-smoke.js
const { chromium } = require('playwright');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  const coversDir = path.join(dir, 'covers');
  const svc = createServices({ dbPath: path.join(dir, 'u.db'), coversDir });
  svc.seedDemo();
  const out = process.env.SHOTS || dir;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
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
  const ok = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); } };
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href);
  await page.waitForSelector('.counter');
  ok((await page.locator('.counter').count()) === 6, '6 счётчиков');
  ok((await page.locator('.nav[data-nav]').count()) === 9, '9 рабочих пунктов меню (с календарём и статистикой)');
  await page.screenshot({ path: out + '/1-home.png' });

  await page.click('a[data-nav="#/lib/movie"]');
  await page.waitForSelector('.grid .tile');
  ok((await page.locator('.grid .tile').count()) === 4, '4 фильма');
  await page.screenshot({ path: out + '/2-library.png' });

  await page.click('button[data-status="planned"]');
  await page.waitForSelector('.grid .tile');
  ok((await page.locator('.grid .tile').count()) === 1, 'фильтр статуса');
  await page.click('button[data-status="all"]');

  await page.fill('#gs', 'интерст');
  await page.waitForSelector('#sres a');
  await page.screenshot({ path: out + '/3-search.png' });
  await page.click('#sres a');
  await page.waitForSelector('.item-title');
  ok((await page.textContent('.item-title')) === 'Интерстеллар', 'карточка открылась');
  ok((await page.locator('.rtile').count()) === 3, 'личная + 2 внешние оценки');
  await page.screenshot({ path: out + '/4-item.png' });

  await page.click('[data-tab="ratings"]');
  await page.fill('#rg', '8');
  await page.click('[data-act="rate"]');
  await page.waitForSelector('.rtile.mine b');
  ok((await page.textContent('.rtile.mine b')).includes('8'), 'оценка обновилась');
  await page.click('[data-tab="ratings"]');
  await page.fill('#extf [name=source]', 'TMDB');
  await page.fill('#extf [name=value]', '8.4');
  await page.click('#extf button');
  await page.waitForSelector('text=TMDB');
  await page.screenshot({ path: out + '/5-ratings.png' });

  await page.click('button[data-act="add"]');
  await page.waitForSelector('dialog[open]');
  await page.selectOption('dialog [name=category]', 'game');
  ok((await page.textContent('#cl')) === 'Разработчик', 'подпись поля зависит от раздела');
  await page.fill('dialog [name=title]', 'Тестовая игра');
  await page.fill('dialog [name=rating]', '7.5');
  await page.screenshot({ path: out + '/6-add.png' });
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.item-title');
  ok((await page.textContent('.item-title')) === 'Тестовая игра', 'новая запись открылась');

  await page.click('a[data-nav="#/lib/game"]');
  await page.waitForSelector('.grid .tile');
  ok((await page.locator('.grid .tile').count()) === 4, 'игр стало 4');
  await page.click('button[data-act="collapse"]');
  await page.screenshot({ path: out + '/7-collapsed.png' });

  await browser.close();
  console.log(errors.length ? 'ПРОБЛЕМЫ:\n' + errors.join('\n') : 'UI smoke: всё в порядке');
  console.log('Скриншоты:', out);
  process.exit(errors.length ? 1 : 0);
})();
