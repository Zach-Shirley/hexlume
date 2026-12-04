// README screenshot: node scripts/hero.mjs <folder-with-playwright> [url]
import { createRequire } from 'node:module';
import path from 'node:path';
const req = createRequire(path.resolve(process.argv[2] || '.', 'package.json'));
const { chromium } = req('playwright');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(process.argv[3] || 'http://127.0.0.1:5931/');
await p.evaluate(() => localStorage.setItem('hexlume.v1', JSON.stringify({ name: 'Glowbug', hue: 196, mode: 'classic', seenHow: true, best: {}, music: false, sfx: false })));
await p.reload();
await p.waitForTimeout(1000);
await p.click('#play');
// Square loops (four quarter turns) claim land around the start.
for (let i = 0; i < 16; i++) {
  await p.evaluate(i => { const g = window.__hex.game; if (g.you.alive) g.you.target = (i % 4) * Math.PI / 2 + Math.floor(i / 4) * 0.7; }, i);
  await p.waitForTimeout(i % 4 === 3 ? 1700 : 1150);
}
// Steer the player in a wide loop so a trail shows.
await p.evaluate(() => { const g = window.__hex.game; g.you.target = 0; });
await p.waitForTimeout(1200);
await p.evaluate(() => { const g = window.__hex.game; g.you.target = -Math.PI / 2; });
await p.waitForTimeout(900);
await p.screenshot({ path: 'docs/screenshot.png' });
console.log(await p.evaluate(() => ({ alive: window.__hex.game.you.alive, state: window.__hex.state, pct: window.__hex.game.pct(window.__hex.game.you), cause: document.getElementById('cause').textContent })));
await b.close();
