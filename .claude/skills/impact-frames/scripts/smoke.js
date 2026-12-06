#!/usr/bin/env node
/*
 * smoke.js — does the sequence run to the end in real time, on the real clock?
 *
 *   node smoke.js --url http://localhost:8000/ --trigger "click:.go"
 *                 [--expect is-windup,is-hit,is-landed] [--timeout 20] [--fail-class no-webgl]
 *                 [--size 320x200] [--native-gl]
 *
 * capture.js replaces the page's clock, so it cannot notice a sequence that depends on
 * real time in some way the virtual clock hides. This runs the page untouched, in a tiny
 * viewport so the software renderer keeps up, and checks three things:
 *
 *   1. the page loads without console errors and without --fail-class on <html>
 *   2. after the trigger, every class in --expect turns up on <html>, in that order,
 *      within --timeout seconds
 *   3. with prefers-reduced-motion: reduce and no trigger at all, the last class in
 *      --expect is there right after load: the calm path skips the sequence
 *
 * --trigger takes click:<css>, key:<Key>, eval:<js>, scroll or none, like capture.js.
 * Prints a JSON report; exit code 0 only if every check passed.
 */
const { chromium } = require('playwright');
function arg(name, def) { const i = process.argv.indexOf('--' + name); return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def; }
(async () => {
  const url = arg('url', arg('base', 'http://localhost:8000/'));
  const trigger = arg('trigger', 'none');
  const expect = arg('expect', 'is-windup,is-hit,is-landed').split(',').filter(Boolean);
  const timeout = parseFloat(arg('timeout', '20')) * 1000;
  const failClass = arg('fail-class', 'no-webgl');
  const [W, H] = arg('size', '320x200').split('x').map(Number);
  const kind = trigger.split(':')[0];
  const what = trigger.slice(kind.length + 1);

  const browser = await chromium.launch({
    args: process.argv.includes('--native-gl') ? [] :
      ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const report = { url, trigger, checks: [], errors: [] };
  const check = (name, ok, detail) => report.checks.push({ name, ok: !!ok, detail });
  const open = async (opts) => {
    const page = await browser.newPage(Object.assign({ viewport: { width: W, height: H } }, opts || {}));
    page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
    page.on('pageerror', (e) => report.errors.push('pageerror: ' + e.message));
    await page.goto(url, { waitUntil: 'load' });
    return page;
  };
  const classes = (page) => page.evaluate(() => document.documentElement.className.split(/\s+/).filter(Boolean));

  // 1. load
  let page = await open();
  await page.waitForTimeout(1500);
  let cls = await classes(page);
  check('loads without the fallback class', !cls.includes(failClass), cls.join(' '));
  check('the sequence has not started by itself', kind === 'none' || !cls.includes(expect[expect.length - 1]), cls.join(' '));

  // 2. trigger, then the marks in order
  if (kind === 'click') {
    const found = await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); return !!el; }, what);
    check('the trigger element exists', found, what);
  } else if (kind === 'key') {
    await page.keyboard.press(what);
  } else if (kind === 'eval') {
    await page.evaluate(what);
  } else if (kind === 'scroll') {
    for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(60); }
  }
  const t0 = Date.now();
  const seen = {};
  while (Date.now() - t0 < timeout) {
    cls = await classes(page);
    for (const c of expect) if (!(c in seen) && cls.includes(c)) seen[c] = Date.now() - t0;
    if (expect.every((c) => c in seen)) break;
    await page.waitForTimeout(25);
  }
  const order = expect.map((c) => (c in seen ? seen[c] : null));
  check('every mark turned up: ' + expect.join(' -> '), order.every((v) => v !== null), JSON.stringify(seen));
  check('the marks came in order', order.every((v, i) => v !== null && (i === 0 || v >= order[i - 1])), JSON.stringify(order));
  await page.waitForTimeout(800);
  cls = await classes(page);
  check('no fallback class after the sequence', !cls.includes(failClass), cls.join(' '));
  await page.close();

  // 3. reduced motion: the end state at once, nothing to sit through
  page = await open({ reducedMotion: 'reduce' });
  await page.waitForTimeout(1500);
  cls = await classes(page);
  check('reduced motion lands at once', cls.includes(expect[expect.length - 1]), cls.join(' '));
  await page.close();

  await browser.close();
  check('no console errors or exceptions', report.errors.length === 0, report.errors.slice(0, 5).join(' | '));
  report.ok = report.checks.every((c) => c.ok);
  console.log(JSON.stringify(report, null, 1));
  process.exit(report.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
