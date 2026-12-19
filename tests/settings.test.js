'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServices, PUBLIC_METHODS } = require('../electron/db');

test('настройки: значения по умолчанию, сохранение и чтение', () => {
  const s = createServices({ dbPath: ':memory:' });
  const defaults = s.settingsGet();
  assert.equal(defaults.theme, 'dark');
  assert.equal(defaults.nickname, 'Исследователь миров');
  assert.equal(defaults.gradientStart, '#071d22');
  assert.equal(defaults.background, '');
  const saved = s.settingsSave({ theme:'light', accent:'violet', density:'compact', startPage:'notes', confirmDelete:'0', animations:'0' });
  assert.equal(saved.theme, 'light');
  assert.equal(saved.accent, 'violet');
  assert.equal(saved.startPage, 'notes');
  assert.equal(s.settingsGet().confirmDelete, '0');
  assert.ok(PUBLIC_METHODS.includes('settingsGet') && PUBLIC_METHODS.includes('settingsSave'));
  const personalized = s.settingsSave({ nickname:'Nova', appBg:'#112233', gradientEnd:'#abcdef', avatar:'avatar.webp' });
  assert.equal(personalized.nickname, 'Nova');
  assert.equal(personalized.appBg, '#112233');
  assert.equal(personalized.avatar, 'avatar.webp');
});

test('настройки: неизвестные значения отклоняются, остальные не повреждаются', () => {
  const s = createServices({ dbPath: ':memory:' });
  s.settingsSave({ theme:'light' });
  assert.throws(() => s.settingsSave({ theme:'neon' }));
  assert.throws(() => s.settingsSave({ startPage:'../../' }));
  assert.throws(() => s.settingsSave({ appBg:'red' }));
  assert.throws(() => s.settingsSave({ avatar:'../../bad.png' }));
  assert.equal(s.settingsGet().theme, 'light');
});

test('персонализация: расширенные параметры сохраняются и валидируются', () => {
  const s = createServices({ dbPath: ':memory:' });
  const result = s.settingsSave({
    nickname: 'Cosmo', appBg: '#102030', panelBg: '#203040',
    gradientStart: '#001122', gradientEnd: '#334455',
    background: 'space.webm', banner_anime: 'anime.webp'
  });
  assert.equal(result.nickname, 'Cosmo');
  assert.equal(result.background, 'space.webm');
  assert.equal(result.banner_anime, 'anime.webp');
  assert.throws(() => s.settingsSave({ nickname: '   ' }));
  assert.throws(() => s.settingsSave({ background: '../outside.png' }));
});


test('витрина профиля: выбранные достижения сохраняются и переживают повторное открытие БД', () => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'universe-profile-'));
  const dbPath = path.join(dir, 'universe.sqlite');
  let s = createServices({ dbPath });
  s.settingsSave({ profileShowcase: 'first,collector10' });
  s.close();
  s = createServices({ dbPath });
  assert.equal(s.settingsGet().profileShowcase, 'first,collector10');
  assert.throws(() => s.settingsSave({ profileShowcase: 'unknown-achievement' }));
  s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});


test('оформление: тема, палитра, фон и баннеры переживают перезапуск', () => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'universe-theme-'));
  const dbPath = path.join(dir, 'universe.sqlite');
  let s = createServices({ dbPath });
  s.settingsSave({
    theme: 'light', accent: 'violet', appBg: '#112233', panelBg: '#223344',
    cardBg: '#334455', textColor: '#f0f0f0', gradientStart: '#001122',
    gradientEnd: '#445566', background: 'nebula.webp', homeBanner: 'home.webp',
    banner_anime: 'anime.webp'
  });
  s.close();
  s = createServices({ dbPath });
  const restored = s.settingsGet();
  assert.equal(restored.theme, 'light');
  assert.equal(restored.accent, 'violet');
  assert.equal(restored.appBg, '#112233');
  assert.equal(restored.gradientEnd, '#445566');
  assert.equal(restored.background, 'nebula.webp');
  assert.equal(restored.homeBanner, 'home.webp');
  assert.equal(restored.banner_anime, 'anime.webp');
  s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
