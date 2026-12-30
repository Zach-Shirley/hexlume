// End-game probe: a simulated strong player in Endless. How far does it get, and how often does it own the whole map?
// Bundle with esbuild, then: node <bundle> [runs] [minutes] [mode] [diff] [map] [traits json]
import { Game, type BotSpec } from '../src/game';
import type { Personality } from '../src/bot';
import { makeExpert, expertThink, tune } from './expert';
const startPct = +(process.env.START ?? 0), runs = +(process.argv[2] ?? 12), mins = +(process.argv[3] ?? 15), mode = process.argv[4] ?? 'frenzy', diff = process.argv[5] ?? 'normal', map = process.argv[6] ?? 'hive';
const MODES: Record<string, { radius: number; mix: [Personality, number][]; speed: number; think: number; huntYou: number; grace: number; shield: number }> = {
  classic: { radius: 31, mix: [['timid', 3], ['builder', 3], ['hunter', 3], ['reckless', 2]], speed: 0.96, think: 0.12, huntYou: 0.6, grace: 14, shield: 10 },
  frenzy: { radius: 34, mix: [['timid', 3], ['builder', 4], ['hunter', 5], ['reckless', 3]], speed: 1, think: 0.09, huntYou: 1, grace: 8, shield: 6 },
};
const DIFFS: Record<string, { speed: number; think: number; hunt: number; grace: number; caution: number }> = {
  normal: { speed: 1, think: 1, hunt: 1, grace: 1, caution: 1 }, hard: { speed: 1.06, think: 0.7, hunt: 1.6, grace: 0.6, caution: 0.8 },
};
// The stand-in player: patient loops, runs home early, hunts trails that come close.
Object.assign(tune, JSON.parse(process.argv[7] ?? '{}'));
const m = MODES[mode], D = DIFFS[diff];
let wins = 0, near = 0; const bossKills: number[] = []; const why: string[] = []; const peaks: number[] = [], winAt: number[] = [], deaths: number[] = [];
for (let s = 1; s <= runs; s++) {
  const kinds = m.mix.flatMap(([k, n]) => Array(n).fill(k)) as Personality[];
  const bots: BotSpec[] = kinds.map((personality, i) => ({ name: 'b' + i, hue: i * 24, personality }));
  const g = new Game({ seed: s * 7919, radius: m.radius, map: map as never, bots, powerups: true, beacons: !process.env.NOBEACONS, botSpeed: m.speed * D.speed, botThink: m.think * D.think, huntYou: Math.min(1, m.huntYou * D.hunt), youGrace: m.grace * D.grace, shield: Math.round(m.shield * D.grace), caution: D.caution, player: { name: 'You', hue: 0 }, ...(process.env.NEW ? JSON.parse(process.env.NEW) : {}) });
  g.setSpareNames(kinds.map((personality, i) => ({ name: 's' + i, hue: i * 24, personality })));
  const y = g.you!, ex = makeExpert();
  if (startPct) { // hand the player a strong position: the middle of the map, as a good human would have by now
    const order = g.g.cells.slice().sort((a, b) => Math.hypot(g.g.cx[a], g.g.cy[a]) - Math.hypot(g.g.cx[b], g.g.cy[b]));
    for (const c of order.slice(0, Math.round(order.length * startPct / 100))) { if (g.trailOf[c] >= 0) continue; g.setOwner(c, y.id); }
    for (const p of g.players) if (p !== y && p.alive && p.land < 3) g.kill(p, p, 'self');
    y.x = y.y = 0; y.cell = order[0]; g.events.length = 0;
  }
  let revived = false, boss = 0, cells: number[] = [], peak = 0, won = false, d = 0;
  for (let i = 0; i < mins * 3600; i++) {
    if (y.alive) expertThink(g, y, ex, 1 / 60);
    g.step(1 / 60);
    for (const e of g.events) { if (e.type === 'death' && e.id === y.id) cells = e.cells; if (e.type === 'boss' && e.what === 'down' && e.by === y.id) boss++; if (e.type === 'kill' && e.victim === y.id) why.push(`${e.cause}@${Math.round(g.time)}s/${g.pct(y) | 0}%/${g.players[e.killer].brain?.personality ?? ''}`); }
    g.events.length = 0;
    if (y.alive) peak = Math.max(peak, g.pct(y));
    if (g.conquered()) { won = true; winAt.push(g.time); break; }
    if (!y.alive) { d++; if (revived) break; revived = true; g.revive(y, cells); Object.assign(ex, makeExpert()); }
  }
  if (won) wins++; if (peak >= 99) near++; bossKills.push(boss); peaks.push(peak); deaths.push(d);
}
peaks.sort((a, b) => a - b);
if (process.env.WHY) console.log(why.join(' '));
console.log(`${mode} ${diff} ${map}: reached 99% in ${near}/${runs}, owned 100% in ${wins}/${runs}${winAt.length ? ` (after ${winAt.map(t => Math.round(t / 60 * 10) / 10 + 'm').join(', ')})` : ''}; Tyrant beaten by the player per run: ${bossKills.join(",")}; best share median ${peaks[runs >> 1].toFixed(0)}%, range ${peaks[0].toFixed(0)}-${peaks[runs - 1].toFixed(0)}%`);
