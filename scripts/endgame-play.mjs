// Plays the end-game in a real browser (muted): the Tyrant's arrival, cuts, the last stand, the 100% win,
// achievements and an old save. node scripts/endgame-play.mjs <folder with playwright> <url> <shots folder>
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const { chromium } = createRequire(path.resolve(process.argv[2], 'package.json'))('playwright');
const url = process.argv[3], dir = process.argv[4];
fs.mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ args: ['--mute-audio'] });
const OLD_SAVE = { diff: 'hard', powerups: true, records: [{ n: 'Zed', p: 41.2, m: 'frenzy', k: 'endless', map: 'hive', d: '2026-12-01T10:00:00.000Z', df: 'hard' }], name: 'Zed', hue: 196, mode: 'frenzy', kind: 'endless', map: 'petals', skin: 4, best: { 'frenzy-hard': 41.2 }, blitzWins: 2, music: false, sfx: false, seenHow: true, trained: true, daily: { day: '2026-12-01', best: {}, done: [] }, chals: 3 };

for (const [name, w, h, touch] of [['phone', 375, 812, true], ['desk', 1366, 768, false]]) {
  for (const which of ['fresh', 'old']) {
    const cx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }), p = await cx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    const shot = n => p.screenshot({ path: `${dir}/${name}-${which}-${n}.png` });
    await p.goto(url);
    await p.evaluate(s => { localStorage.clear(); if (s) localStorage.setItem('hexlume.v1', JSON.stringify(s)); }, which === 'old' ? OLD_SAVE : { mode: 'frenzy', kind: 'endless', seenHow: true, music: false, sfx: false });
    await p.reload(); await p.waitForTimeout(1200);
    const menu = await p.evaluate(() => ({ sum: document.getElementById('setup-sum').textContent, best: document.getElementById('best').textContent, goals: document.getElementById('goals-btn').textContent }));
    await shot('1menu');
    await p.click('#setup-btn'); await p.waitForTimeout(300); await shot('2setup'); await p.click('#setup-done');
    await p.click('#play'); await p.waitForTimeout(800);
    await p.evaluate(() => { const g = __hex.game; g.you.shieldUntil = g.time + 600; window.__pops = []; const k = g.kill.bind(g); g.kill = (v, by, c) => { if (v === g.you) __pops.push(c + ' by ' + by.name + ' at ' + g.time.toFixed(1)); return k(v, by, c); }; }); // the test player stays safe while we look around
    const r = { menu };
    // Steer a bit for real, then hand the player a big share so the Tyrant comes.
    for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) { await p.keyboard.down(k); await p.waitForTimeout(450); await p.keyboard.up(k); }
    const give = share => p.evaluate(sh => {
      const g = __hex.game, y = g.you, order = g.g.cells.slice().sort((a, b) => Math.hypot(g.g.cx[a] - y.x, g.g.cy[a] - y.y) - Math.hypot(g.g.cx[b] - y.x, g.g.cy[b] - y.y));
      for (const c of order.slice(0, Math.round(order.length * sh))) if (g.trailOf[c] < 0) g.setOwner(c, y.id);
      y.shieldUntil = g.time + 600; // keep the test player alive while we look around
    }, share);
    await give(0.42); await p.waitForTimeout(1500);
    r.popsEarly = await p.evaluate(() => window.__pops.slice());
    r.arrive = await p.evaluate(() => { const t = __hex.game.tyrant; return t && { alive: t.alive, hearts: t.boss.hearts, land: t.land, bar: document.getElementById('bossbar').textContent }; });
    await shot('3tyrant');
    // Cut it until it's down.
    for (let i = 0; i < 6 && await p.evaluate(() => __hex.game.tyrant?.alive); i++) { await p.evaluate(() => { const g = __hex.game; g.tyrant.shieldUntil = 0; g.kill(g.tyrant, g.you, 'cut'); }); await p.waitForTimeout(500); }
    r.down = await p.evaluate(() => ({ phase: __hex.game.bossPhase, ach: __hex.save.ach.slice(), tyrants: __hex.save.tyrants }));
    await shot('4beaten');
    await give(0.85); await p.waitForTimeout(1500);
    r.last = await p.evaluate(() => ({ phase: __hex.game.bossPhase, hearts: __hex.game.tyrant?.boss?.hearts, revolt: __hex.game.revoltLeft, alive: __hex.game.you.alive, state: __hex.state }));
    await shot('5laststand');
    // Finish it: beat the Tyrant again, clear the bots, own everything.
    await p.evaluate(() => {
      const g = __hex.game, y = g.you, t = g.tyrant;
      while (t && t.alive) { t.shieldUntil = 0; g.kill(t, y, 'cut'); }
      g.revoltLeft = 0; g.opts.respawn = false;
      for (const o of g.players) if (o !== y && o.alive) g.kill(o, y, 'cut');
      for (const c of g.g.cells) if (g.trailOf[c] < 0) g.setOwner(c, y.id);
    });
    await p.waitForTimeout(3500);
    r.win = await p.evaluate(() => ({ state: __hex.state, title: document.getElementById('over-title').textContent, best: document.getElementById('o-best').textContent, ach: __hex.save.ach.length }));
    await shot('6win');
    await p.click('#to-menu'); await p.waitForTimeout(400); await p.click('#goals-btn'); await p.waitForTimeout(300); await shot('7goals');
    await p.click('#goals-close'); await p.click('#setup-btn'); await p.waitForTimeout(300); await shot('8skins');
    await p.reload(); await p.waitForTimeout(800);
    r.saved = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('hexlume.v1')); return { ach: s.ach.length, tyrants: s.tyrants, diff: s.diff, skin: s.skin, best: s.best, records: s.records.length, chals: s.chals }; });
    r.pops = await p.evaluate(() => window.__pops || 'reloaded');
    r.scroll = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    console.log(name, which, JSON.stringify(r), 'errors:', errs.join(' | ') || 'none');
    await cx.close();
  }
}
await b.close();
