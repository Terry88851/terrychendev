#!/usr/bin/env node
/*
 * still.js — frozen frames at full size, through the page's own debug URL parameter.
 *
 *   node still.js --url http://localhost:8000/ --out DIR [--size 1440x810] [--dpr 1]
 *                 [--wait 2500] [--fail-class no-webgl] [--native-gl]
 *                 --shots "spark=t=0.02,negative=t=0.15,pen=t=0.23,landing=t=0.41,rest=t=9"
 *
 * --shots is a comma separated list of name=<query string>. Each one is loaded as
 * <url>?<query string> and saved as DIR/<name>.png. Use & inside a query to combine
 * parameters ("a=t=0.3&still=2").
 *
 * This only works if the page can render one frame as a pure function of the story
 * time (see "Frozen frames" in references/engine.md): the bundled demo takes ?t=<seconds
 * after the hit>. It is the cheap way to look at one drawing closely, at desktop and
 * phone sizes (--size 390x844), and to compare two builds picture by picture. It does
 * not replace capture.js, which shows what the live code path really puts on screen.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
function arg(name, def) { const i = process.argv.indexOf('--' + name); return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def; }
(async () => {
  const url = arg('url', arg('base', 'http://localhost:8000/'));
  const out = arg('out', '.');
  const [W, H] = arg('size', '1440x810').split('x').map(Number);
  const dpr = parseFloat(arg('dpr', '1'));
  const wait = parseInt(arg('wait', '2500'), 10);
  const failClass = arg('fail-class', 'no-webgl');
  const shots = arg('shots', 'rest=t=9').split(',').map((s) => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; });
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    args: process.argv.includes('--native-gl') ? [] :
      ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  let bad = false;
  for (const [name, query] of shots) {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: dpr });
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    await page.goto(url + (url.includes('?') ? '&' : '?') + query, { waitUntil: 'load' });
    await page.waitForTimeout(wait);
    const file = path.join(out, name + '.png');
    await page.screenshot({ path: file, timeout: 180000 });
    const cls = await page.evaluate(() => document.documentElement.className);
    if (errs.length || cls.split(/\s+/).includes(failClass)) bad = true;
    console.log(JSON.stringify({ file, query, classes: cls, errors: errs }));
    await page.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
