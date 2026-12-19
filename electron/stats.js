'use strict';
// Статистика MY UNIVERSE. Только чтение: никаких таблиц, триггеров и счётчиков — всё считается
// запросами к уже существующим таблицам (media_items, personal_ratings, status_history,
// activity_events, calendar_events). Даты в БД хранятся в UTC, а группируются по местному времени
// пользователя (SQLite-модификатор 'localtime'), поэтому «этот месяц» совпадает с календарём на экране.

const PERIODS = ['all', 'year', 'month', 'last30'];
const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MAX_MONTHS_ALL = 36;   // «всё время»: на графике не больше последних 36 месяцев
const HISTORY_MONTHS = 24;   // история активности по месяцам

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthLabel = key => { const [y, m] = key.split('-'); return `${MON[Number(m) - 1]} ${y.slice(2)}`; };

// Границы периода — включительно, в виде местных дат «ГГГГ-ММ-ДД». all → null.
function periodRange(period, now) {
  const y = now.getFullYear(), m = now.getMonth();
  if (period === 'all') return null;
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (period === 'month') return { from: `${y}-${pad(m + 1)}-01`, to: ymd(new Date(y, m + 1, 0)) };
  return { from: ymd(new Date(y, m, now.getDate() - 29)), to: ymd(now) }; // last30: 30 дней, включая сегодня
}
const lastDays = (now, n) => ({ from: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1))), to: ymd(now) });

function monthKeys(fromKey, toKey) {
  const out = [];
  let [y, m] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
function dayKeys(from, to) {
  const out = [];
  const [fy, fm, fd] = from.split('-').map(Number), [ty, tm, td] = to.split('-').map(Number);
  const end = new Date(ty, tm - 1, td);
  for (let d = new Date(fy, fm - 1, fd); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(ymd(d));
  return out;
}

function createStats(db, { catIds, calKinds }) {
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const num = (sql, ...a) => Number((one(sql, ...a) || {}).n) || 0;
  const planKinds = calKinds.filter(k => k.category).map(k => `'${k.id}'`).join(',');

  // Дата завершения = момент, когда запись получила текущий статус «завершено» (done/full) в status_history.
  // Если запись возвращали в работу и завершили снова, берётся последнее завершение. Записи без истории
  // статусов в датированные графики не попадают (и не придумываются).
  const COMPLETIONS = `
    h AS (SELECT media_id, status, changed_at, LAG(status) OVER (PARTITION BY media_id ORDER BY id) AS prev FROM status_history),
    c AS (SELECT media_id, MAX(changed_at) AS at FROM h
          WHERE status IN ('done','full') AND (prev IS NULL OR prev NOT IN ('done','full')) GROUP BY media_id),
    di AS (SELECT m.id, m.category, c.at AS at FROM media_items m JOIN c ON c.media_id = m.id WHERE m.status IN ('done','full'))`;

  function statisticsAt(opts, now) {
    if (opts == null || typeof opts !== 'object') opts = {};
    const period = opts.period == null ? 'all' : String(opts.period);
    if (!PERIODS.includes(period)) throw new Error('Неизвестный период');
    let category = opts.category == null || opts.category === 'all' ? null : String(opts.category);
    if (category && !catIds.includes(category)) throw new Error('Неизвестный раздел');

    const range = periodRange(period, now);
    const today = ymd(now);
    const gran = period === 'month' || period === 'last30' ? 'day' : 'month';
    const bk = col => (gran === 'day' ? `date(${col},'localtime')` : `strftime('%Y-%m', ${col}, 'localtime')`);
    const inRange = (col, r = range) => (r ? { sql: `date(${col},'localtime') BETWEEN ? AND ?`, args: [r.from, r.to] } : { sql: '1=1', args: [] });
    const cat = alias => (category ? { sql: ` AND ${alias}.category = ?`, args: [category] } : { sql: '', args: [] });

    /* ---------- библиотека (текущее состояние, период не влияет) ---------- */
    const cm = cat('m');
    const byCategory = Object.fromEntries(catIds.map(c => [c, 0]));
    const byStatus = { done: 0, active: 0, planned: 0, on_hold: 0, dropped: 0 };
    let total = 0, perfect = 0;
    for (const r of all(`SELECT m.category, m.status, COUNT(*) n FROM media_items m WHERE 1=1${cm.sql} GROUP BY m.category, m.status`, ...cm.args)) {
      byCategory[r.category] += r.n; total += r.n;
      byStatus[r.status === 'full' ? 'done' : r.status] += r.n;
      if (r.status === 'full') perfect += r.n;
    }
    const library = { total, byCategory, byStatus, completed: byStatus.done, inProgress: byStatus.active, planned: byStatus.planned, perfect };

    // Раздел события: у «плановых» типов — сам тип; у премьер и личных — раздел связанного произведения (как в календаре).
    const evCat = `CASE WHEN e.kind IN (${planKinds}) THEN e.kind ELSE m.category END`;
    const calFrom = `FROM calendar_events e LEFT JOIN media_items m ON m.id = e.media_id`;
    const calCat = category ? { sql: ` AND (${evCat}) = ?`, args: [category] } : { sql: '', args: [] };

    /* ---------- корзины времени для графиков периода ---------- */
    let keys = [], labels = [], truncated = false;
    if (period === 'month' || period === 'last30') {
      keys = dayKeys(range.from, range.to);
      labels = keys.map(k => String(Number(k.slice(8))));
    } else if (period === 'year') {
      keys = monthKeys(`${now.getFullYear()}-01`, `${now.getFullYear()}-12`);
      labels = keys.map(k => MON[Number(k.slice(5)) - 1]);
    } else {
      const firstItem = one(`SELECT MIN(strftime('%Y-%m', m.created_at, 'localtime')) AS k FROM media_items m WHERE 1=1${cm.sql}`, ...cm.args).k;
      const firstCal = one(`SELECT MIN(strftime('%Y-%m', e.done_at, 'localtime')) AS k ${calFrom} WHERE e.done = 1 AND e.done_at IS NOT NULL${calCat.sql}`, ...calCat.args).k;
      const first = [firstItem, firstCal].filter(Boolean).sort()[0];
      if (first) {
        keys = monthKeys(first, ym(now));
        if (keys.length > MAX_MONTHS_ALL) { keys = keys.slice(-MAX_MONTHS_ALL); truncated = true; }
        labels = keys.map(monthLabel);
      }
    }
    const fill = rows => { const mp = new Map(rows.map(r => [r.k, r.n])); return keys.map(k => mp.get(k) || 0); };
    const sum = a => a.reduce((x, y) => x + y, 0);

    const rAdd = inRange('m.created_at');
    const added = fill(all(`SELECT ${bk('m.created_at')} AS k, COUNT(*) n FROM media_items m WHERE ${rAdd.sql}${cm.sql} GROUP BY k`, ...rAdd.args, ...cm.args));

    const cd = cat('di'), rDone = inRange('di.at');
    const completed = fill(all(`WITH ${COMPLETIONS} SELECT ${bk('di.at')} AS k, COUNT(*) n FROM di WHERE ${rDone.sql}${cd.sql} GROUP BY k`, ...rDone.args, ...cd.args));
    const completedUndated = num(`WITH ${COMPLETIONS} SELECT COUNT(*) n FROM media_items m WHERE m.status IN ('done','full') AND m.id NOT IN (SELECT id FROM di)${cm.sql}`, ...cm.args);

    const rEv = inRange('e.created_at');
    const activity = fill(all(`SELECT ${bk('e.created_at')} AS k, COUNT(*) n FROM activity_events e JOIN media_items m ON m.id = e.media_id WHERE ${rEv.sql}${cm.sql} GROUP BY k`, ...rEv.args, ...cm.args));
    const activityByCategory = Object.fromEntries(catIds.map(c => [c, 0]));
    all(`SELECT m.category AS c, COUNT(*) n FROM activity_events e JOIN media_items m ON m.id = e.media_id WHERE ${rEv.sql}${cm.sql} GROUP BY m.category`, ...rEv.args, ...cm.args)
      .forEach(r => { activityByCategory[r.c] = r.n; });

    const charts = {
      granularity: gran, keys, labels, truncated,
      added, completed, activity,
      addedTotal: sum(added), completedTotal: sum(completed), activityTotal: sum(Object.values(activityByCategory)),
      completedUndated, activityByCategory,
    };

    /* ---------- оценки (только личные; внешние сюда не попадают) ---------- */
    const cp = cat('m'), rRate = inRange('pr.updated_at');
    const rateFrom = `FROM personal_ratings pr JOIN media_items m ON m.id = pr.media_id WHERE ${rRate.sql}${cp.sql}`;
    const rArgs = [...rRate.args, ...cp.args];
    const agg = one(`SELECT COUNT(*) AS n, AVG(pr.value) AS avg ${rateFrom}`, ...rArgs);
    const dist = new Map(all(`SELECT pr.value AS v, COUNT(*) n ${rateFrom} GROUP BY pr.value`, ...rArgs).map(r => [r.v, r.n]));
    const distribution = Array.from({ length: 20 }, (_, i) => ({ value: (i + 1) / 2, count: dist.get((i + 1) / 2) || 0 }));
    const rated = agg.n || 0;
    const pick = order => all(`SELECT m.id, m.title, m.category, m.release_year, m.cover_path, pr.value ${rateFrom} ORDER BY ${order} LIMIT ?`, ...rArgs, 5);
    const highest = rated ? pick('pr.value DESC, pr.updated_at DESC, m.seq DESC') : [];
    // «Худшие» не повторяют «лучшие»: при малом числе оценок списки не пересекаются.
    const lowAll = rated ? pick('pr.value ASC, pr.updated_at DESC, m.seq DESC') : [];
    const taken = new Set(highest.map(x => x.id));
    const lowest = lowAll.filter(x => !taken.has(x.id)).slice(0, Math.max(0, Math.min(5, rated - highest.length)));
    const avgBy = new Map(all(`SELECT m.category AS c, AVG(pr.value) AS avg, COUNT(*) n ${rateFrom} GROUP BY m.category`, ...rArgs).map(r => [r.c, r]));
    const r2 = x => Math.round(x * 100) / 100;
    const ratings = {
      count: rated,
      average: rated ? r2(agg.avg) : null,
      libraryTotal: total,
      distribution, highest, lowest,
      byCategory: catIds.map(c => ({ category: c, count: (avgBy.get(c) || {}).n || 0, average: avgBy.has(c) ? r2(avgBy.get(c).avg) : null })),
    };

    /* ---------- активность ---------- */
    const monthR = periodRange('month', now);
    const evCount = (r, extra = '') => { const w = inRange('e.created_at', r); return num(`SELECT COUNT(*) n FROM activity_events e JOIN media_items m ON m.id = e.media_id WHERE ${w.sql}${extra}${cm.sql}`, ...w.args, ...cm.args); };
    const addCount = r => { const w = inRange('m.created_at', r); return num(`SELECT COUNT(*) n FROM media_items m WHERE ${w.sql}${cm.sql}`, ...w.args, ...cm.args); };
    const doneCount = r => { const w = inRange('di.at', r); return num(`WITH ${COMPLETIONS} SELECT COUNT(*) n FROM di WHERE ${w.sql}${cd.sql}`, ...w.args, ...cd.args); };
    const windowStats = r => ({
      events: evCount(r), added: addCount(r), completed: doneCount(r), rated: evCount(r, " AND e.type = 'rating'"),
    });

    const monthly = all(`SELECT strftime('%Y-%m', e.created_at, 'localtime') AS k, COUNT(*) n FROM activity_events e JOIN media_items m ON m.id = e.media_id WHERE 1=1${cm.sql} GROUP BY k ORDER BY k`, ...cm.args);
    let busiestMonth = null;
    for (const r of monthly) if (!busiestMonth || r.n >= busiestMonth.count) busiestMonth = { key: r.k, label: monthLabel(r.k), count: r.n };
    let history = [];
    if (monthly.length) {
      const startKey = monthKeys(monthly[0].k, ym(now)).slice(-HISTORY_MONTHS)[0];
      const mk = monthKeys(startKey, ym(now)), mp = new Map(monthly.map(r => [r.k, r.n]));
      history = mk.map(k => ({ key: k, label: monthLabel(k), count: mp.get(k) || 0 }));
    }
    const activityStats = {
      addedThisMonth: addCount(monthR),
      completedThisMonth: doneCount(monthR),
      last7: windowStats(lastDays(now, 7)),
      last30: windowStats(lastDays(now, 30)),
      busiestMonth, history,
    };

    /* ---------- календарь (каждое событие считается один раз) ---------- */
    const dRange = range ? { sql: 'e.event_date BETWEEN ? AND ?', args: [range.from, range.to] } : { sql: '1=1', args: [] };
    const calAgg = one(`SELECT COUNT(*) AS total, COALESCE(SUM(e.done), 0) AS done ${calFrom} WHERE ${dRange.sql}${calCat.sql}`, ...dRange.args, ...calCat.args);
    const calByCat = new Map(all(`SELECT ${evCat} AS c, COUNT(*) AS total, COALESCE(SUM(e.done), 0) AS done ${calFrom} WHERE ${dRange.sql}${calCat.sql} GROUP BY c`, ...dRange.args, ...calCat.args).map(r => [r.c, r]));
    const none = calByCat.get(null);
    const rCalDone = inRange('e.done_at');
    const doneSeries = fill(all(`SELECT ${bk('e.done_at')} AS k, COUNT(*) n ${calFrom} WHERE e.done = 1 AND e.done_at IS NOT NULL AND ${rCalDone.sql}${calCat.sql} GROUP BY k`, ...rCalDone.args, ...calCat.args));
    const calendar = {
      total: calAgg.total, done: calAgg.done, pending: calAgg.total - calAgg.done,
      // «сейчас»: не зависят от выбранного периода
      upcoming: num(`SELECT COUNT(*) n ${calFrom} WHERE e.done = 0 AND e.event_date >= ?${calCat.sql}`, today, ...calCat.args),
      overdue: num(`SELECT COUNT(*) n ${calFrom} WHERE e.done = 0 AND e.event_date < ?${calCat.sql}`, today, ...calCat.args),
      byCategory: catIds.map(c => ({ category: c, total: (calByCat.get(c) || {}).total || 0, done: (calByCat.get(c) || {}).done || 0 })),
      uncategorized: none ? { total: none.total, done: none.done } : { total: 0, done: 0 },
      doneHistory: doneSeries,
      doneTotal: num(`SELECT COUNT(*) n ${calFrom} WHERE e.done = 1 AND e.done_at IS NOT NULL AND ${rCalDone.sql}${calCat.sql}`, ...rCalDone.args, ...calCat.args),
    };

    return {
      meta: { period, category: category || 'all', granularity: gran, range, today, generatedAt: now.toISOString() },
      library, charts, ratings, activity: activityStats, calendar,
    };
  }

  const statistics = opts => statisticsAt(opts, new Date());
  return { statistics, statisticsAt };
}

module.exports = { createStats, PERIODS, periodRange };
