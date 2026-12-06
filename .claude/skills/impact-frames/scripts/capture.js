#!/usr/bin/env node
/*
 * capture.js — every frame of a live web animation, on a virtual clock.
 *
 * An impact frame is on screen for 50-80 ms. Nobody can judge that by watching, and a
 * machine without a GPU cannot even play it at speed. So this script replaces the page's
 * clock (requestAnimationFrame, performance.now, Date.now, setTimeout, setInterval) with
 * one that only advances when the script asks for the next frame. The renderer may take
 * as long as it likes per frame, and the PNGs are still exactly the frames a display
 * running at --fps would have shown. CSS animations and transitions ride the same clock.
 * It drives the real code path (a click, a scroll, a key), not a debug shortcut.
 *
 * Usage:
 *   node capture.js --url http://localhost:8000/ --out DIR [--name live]
 *        [--trigger "click:.go" | "key:Enter" | "eval:startIntro()" | "scroll" | "none"]
 *        [--trig-class is-windup] [--hit-class is-hit] [--hit-at SECONDS]
 *        [--size 640x360] [--fps 60] [--dpr 1]
 *        [--pre 1.0] [--pre-every 0] [--scroll-dur 1.5]
 *        [--dur 3.0] [--after-hit SECONDS] [--from 0] [--to <dur>] [--every 1]
 *        [--reduced] [--fail-class no-webgl] [--native-gl] [--quiet]
 *
 *   --trigger     how the sequence is started, after --pre seconds of the idle page:
 *                   click:<css>  a DOM click on that element
 *                   key:<Key>    a key press (Playwright key name)
 *                   eval:<js>    any expression, run in the page
 *                   scroll       scroll to the bottom over --scroll-dur seconds
 *                   none         nothing: the page plays by itself (the default)
 *   --trig-class  class the page puts on <html> when the sequence starts (wind-up)
 *   --hit-class   class the page puts on <html> at the instant of the hit. Times are
 *                 reported relative to it as H+0.117. A page without such a class can
 *                 give --hit-at: seconds from the trigger to the hit.
 *   --fps         the display being simulated: 60 is the reference, 20-30 is a slow
 *                 device (every drawing must still be there), 120/144 a fast one.
 *   --pre         seconds of the idle page before the trigger (--pre-every N also
 *                 captures every Nth of those frames)
 *   --dur         seconds to simulate after the trigger
 *   --after-hit   stop this many seconds after the hit instead (--dur stays the upper
 *                 bound): for a wind-up whose length is not known in advance
 *   --from/--to   capture window in seconds after the trigger; --every N thins it out
 *   --reduced     emulate prefers-reduced-motion: reduce
 *   --native-gl   use the machine's own GPU instead of the software renderer
 *
 * Output: DIR/NAME_0000.png ... and DIR/NAME.json, the manifest: per frame the virtual
 * time (vt), seconds since the trigger (tTrig), seconds since the hit (tHit, negative
 * before it) and the class list of <html>. sheet.py, cadence.py, flash.py and settle.py
 * read that manifest. The exit code is non-zero if the page threw, logged a console
 * error, or ended with --fail-class on <html>.
 *
 * Needs: node, the playwright package and its Chromium. For flash.py every frame of the
 * window has to be captured (--every 1), and the idle page before the trigger with it
 * (--pre-every 1): what moves before the hit shares a second with the cut.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const flag = (name) => process.argv.includes('--' + name);

const SHIM = (FPS) => `(() => {
  const FPS = ${FPS};
  let vt = 0;                         // virtual milliseconds since load
  let nextId = 1;
  const rafQ = [];
  const timers = [];
  const epoch = Date.now();
  window.__realRAF = window.requestAnimationFrame.bind(window);
  performance.now = () => vt;
  Date.now = () => epoch + vt;
  window.requestAnimationFrame = (cb) => { const id = nextId++; rafQ.push({ id, cb }); return id; };
  window.cancelAnimationFrame = (id) => { const i = rafQ.findIndex((e) => e.id === id); if (i >= 0) rafQ.splice(i, 1); };
  const add = (fn, ms, args, every) => { const id = nextId++; timers.push({ id, due: vt + Math.max(0, +ms || 0), fn, args, every }); return id; };
  const drop = (id) => { const i = timers.findIndex((e) => e.id === id); if (i >= 0) timers.splice(i, 1); };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, 0);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, Math.max(1, +ms || 0));
  window.clearTimeout = drop;
  window.clearInterval = drop;
  const animStart = new WeakMap();
  window.__vt = () => vt;
  window.__errors = [];
  window.__step = (n) => {
    n = n || 1;
    for (let k = 0; k < n; k++) {
      vt += 1000 / FPS;
      for (;;) {                      // timers that are due, earliest first
        let j = -1;
        for (let i = 0; i < timers.length; i++) {
          if (timers[i].due <= vt && (j < 0 || timers[i].due < timers[j].due)) j = i;
        }
        if (j < 0) break;
        const t = timers[j];
        if (t.every) t.due += t.every; else timers.splice(j, 1);
        try { if (typeof t.fn === 'function') t.fn(...t.args); } catch (e) { window.__errors.push('timer: ' + (e && e.stack || e)); }
      }
      const cbs = rafQ.splice(0, rafQ.length);
      for (const e of cbs) {
        try { e.cb(vt); } catch (err) { window.__errors.push('rAF: ' + (err && err.stack || err)); }
      }
    }
    // keep CSS animations and transitions on the virtual clock
    for (const a of document.getAnimations()) {
      if (!animStart.has(a)) animStart.set(a, vt);
      try { a.pause(); a.currentTime = vt - animStart.get(a); } catch (e) {}
    }
    return vt;
  };
})();`;

(async () => {
  const url = arg('url', arg('base', 'http://localhost:8000/'));
  const out = arg('out', '.');
  const name = arg('name', 'live');
  const [W, H] = arg('size', '640x360').split('x').map(Number);
  const fps = parseFloat(arg('fps', '60'));
  const pre = parseFloat(arg('pre', '1.0'));
  const trigger = arg('trigger', 'none');
  const trigClass = arg('trig-class', 'is-windup');
  const hitClass = arg('hit-class', 'is-hit');
  const hitAtArg = arg('hit-at', null);
  const failClass = arg('fail-class', 'no-webgl');
  const scrollDur = parseFloat(arg('scroll-dur', '1.5'));
  const dur = parseFloat(arg('dur', '3.0'));
  const afterHit = arg('after-hit', null) === null ? null : parseFloat(arg('after-hit'));
  const from = parseFloat(arg('from', '0'));
  const to = parseFloat(arg('to', String(dur)));
  const every = Math.max(1, parseInt(arg('every', '1'), 10));
  const preEvery = Math.max(0, parseInt(arg('pre-every', '0'), 10));
  const dpr = parseFloat(arg('dpr', '1'));
  const reduced = flag('reduced');
  const quiet = flag('quiet');
  const has = (cls, c) => !!c && cls.split(/\s+/).includes(c);

  const kind = trigger.split(':')[0];
  const what = trigger.slice(kind.length + 1);
  if (!['click', 'key', 'eval', 'scroll', 'none'].includes(kind) || (kind !== 'scroll' && kind !== 'none' && !what)) {
    console.error('bad --trigger "' + trigger + '": use click:<css>, key:<Key>, eval:<js>, scroll or none');
    process.exit(2);
  }

  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) {
    if (f.startsWith(name + '_') && f.endsWith('.png')) fs.unlinkSync(path.join(out, f));
  }

  const browser = await chromium.launch({
    args: flag('native-gl') ? [] :
      ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: dpr,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await context.addInitScript(SHIM(fps));
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(300);

  // two real animation frames: whatever the page drew is on the glass
  const settlePaint = () => page.evaluate(() => new Promise((r) => window.__realRAF(() => window.__realRAF(r))));
  const state = () => page.evaluate(() => ({
    vt: window.__vt(),
    cls: document.documentElement.className,
    scrollY: Math.round(window.scrollY),
  }));

  const frames = [];
  let shot = 0;
  let trigAt = null;    // virtual ms when the sequence started
  let hitAt = null;     // virtual ms of the hit
  let frameNo = 0;
  const note = (st) => {
    if (trigAt === null && has(st.cls, trigClass)) trigAt = st.vt;
    if (hitAt === null && hitAtArg === null && has(st.cls, hitClass)) hitAt = st.vt;
  };

  async function step(capture) {
    await page.evaluate(() => window.__step(1));
    frameNo++;
    const st = await state();
    note(st);
    if (capture) {
      await settlePaint();
      const file = `${name}_${String(shot).padStart(4, '0')}.png`;
      await page.screenshot({ path: path.join(out, file), timeout: 180000 });
      frames.push({ i: shot, frame: frameNo, file, vtMs: st.vt, cls: st.cls });
      shot++;
    }
    return st;
  }

  // ---- the idle page before the trigger
  const preFrames = Math.round(pre * fps);
  for (let i = 0; i < preFrames; i++) {
    await step(preEvery > 0 && i % preEvery === 0);
  }

  // ---- the trigger. DOM clicks, not page.click(): Playwright's own click waits for
  // animation frames, and those only come when this script steps the clock.
  let found = true;
  if (kind === 'click') {
    found = await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); return !!el; }, what);
  } else if (kind === 'key') {
    await page.keyboard.press(what);
  } else if (kind === 'eval') {
    await page.evaluate(what);
  } else if (kind === 'scroll') {
    const n = Math.max(1, Math.round(scrollDur * fps));
    for (let i = 1; i <= n; i++) {
      await page.evaluate((f) => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo(0, Math.round(max * f));
      }, i / n);
      await settlePaint();          // let the scroll event fire
      await step(preEvery > 0 && i % preEvery === 0);
    }
    // keep stepping until the page starts by itself (scroll progress is usually smoothed).
    // These frames are captured like the others: a hole here hides whatever flickers
    // while the page catches up with the scroll.
    for (let i = 0; i < fps * 6 && trigAt === null; i++) await step(preEvery > 0 && i % preEvery === 0);
  }
  if (!found) {
    console.error('--trigger: nothing matches "' + what + '"');
    await browser.close();
    process.exit(2);
  }
  {
    const st = await state();
    note(st);
    if (trigAt === null) trigAt = st.vt;      // no class (yet): measure from the trigger itself
  }
  if (hitAtArg !== null) hitAt = trigAt + parseFloat(hitAtArg) * 1000;

  // ---- after the trigger
  const n = Math.round(dur * fps);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const tNext = (i + 1) / fps;          // seconds after the trigger once this step has run
    const inWindow = tNext >= from - 1e-6 && tNext <= to + 1e-6;
    const cap = inWindow && (k++ % every === 0);
    const st = await step(cap);
    if (afterHit !== null && hitAt !== null && st.vt >= hitAt + afterHit * 1000 - 1e-6) break;
    if (!quiet && (i + 1) % Math.max(1, Math.round(fps / 2)) === 0) {
      process.stderr.write(`  simulated ${((i + 1) / fps).toFixed(2)} s after the trigger, ${shot} frames captured\n`);
    }
  }

  const pageErrors = await page.evaluate(() => window.__errors);
  const final = await state();
  const sec = (ms) => +(ms / 1000).toFixed(4);
  const manifest = {
    url, size: [W, H], fps, dpr, pre, trigger: reduced ? trigger + ' (reduced motion)' : trigger,
    trigClass, hitClass, dur, from, to, every,
    trigAt: trigAt === null ? null : sec(trigAt),
    hitAt: hitAt === null ? null : sec(hitAt),
    windupSeconds: trigAt !== null && hitAt !== null ? sec(hitAt - trigAt) : null,
    finalClasses: final.cls, finalScrollY: final.scrollY,
    errors: [...consoleErrors, ...pageErrors],
    frames: frames.map((f) => ({
      i: f.i, frame: f.frame, file: f.file, vt: sec(f.vtMs),
      tTrig: trigAt === null ? null : sec(f.vtMs - trigAt),
      tHit: hitAt === null ? null : sec(f.vtMs - hitAt),
      cls: f.cls,
    })),
  };
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(manifest, null, 1));
  await browser.close();

  const bad = manifest.errors.length > 0 || has(final.cls, failClass);
  console.log(JSON.stringify({
    manifest: path.join(out, name + '.json'), frames: frames.length,
    windupSeconds: manifest.windupSeconds, hitSeen: hitAt !== null,
    finalClasses: final.cls, errors: manifest.errors, ok: !bad,
  }, null, 1));
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
