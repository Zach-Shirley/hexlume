// Headless smoke test: node scripts/smoke.mjs <folder-with-playwright> [url]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const req = createRequire(path.resolve(process.argv[2] || '.', 'package.json'));
const { chromium } = req('playwright');
const url = process.argv[3] || 'http://127.0.0.1:5471/';
fs.mkdirSync('test-shots', { recursive: true });
const b = await chromium.launch();
const errors = [];
async function run(name, viewport, mobile) {
  const ctx = await b.newContext({ viewport, hasTouch: mobile, isMobile: mobile });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  p.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await p.goto(url);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `test-shots/${name}-menu.png` });
  await p.click('#play');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `test-shots/${name}-how.png` });
  await p.click('#how-close');
  // Drive the player: a simple loop out and home, steering by keyboard.
  for (const k of ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowDown']) {
    await p.keyboard.down(k); await p.waitForTimeout(700); await p.keyboard.up(k);
  }
  await p.screenshot({ path: `test-shots/${name}-play.png` });
  const info = await p.evaluate(() => { const g = window.__hex.game; return { pct: g.pct(g.you), alive: g.you.alive, state: window.__hex.state, sw: document.documentElement.scrollWidth, w: innerWidth }; });
  console.log(name, info);
  await ctx.close();
}
await run('desktop', { width: 1280, height: 800 }, false);
await run('phone', { width: 375, height: 740 }, true);
await run('landscape', { width: 812, height: 375 }, true);
await b.close();
console.log(errors.length ? errors : 'no console errors');
