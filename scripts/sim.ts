// Bot balance probe: node <bundled sim> [seed] [bots] [radius] [map]
import { Game } from '../src/game';
import type { Personality } from '../src/bot';
const kinds: Personality[] = ['timid', 'builder', 'hunter', 'reckless', 'builder', 'timid', 'hunter', 'reckless', 'builder', 'timid', 'hunter', 'builder', 'reckless', 'hunter', 'builder'];
const n = +(process.argv[3] || 11), R = +(process.argv[4] || 31);
const g = new Game({ map: (process.argv[5] || 'hive') as any, radius: R, seed: +(process.argv[2] || 7), player: null, botThink: 0.12, bots: Array.from({ length: n }, (_, i) => ({ name: 'b' + i, hue: i * 30, personality: kinds[i] })) });
const causes: Record<string, number> = {}; const life: Record<string, number[]> = {}; const peak: Record<string, number[]> = {};
const SECS = 300;
for (let i = 0; i < 60 * SECS; i++) {
  g.step(1 / 60);
  for (const e of g.events) if (e.type === 'kill') {
    causes[e.cause] = (causes[e.cause] || 0) + 1;
    const v = g.players[e.victim]; const k = v.brain!.personality;
    (life[k] ||= []).push(g.time - v.bornAt); (peak[k] ||= []).push(v.bestPct);
  }
  g.events.length = 0;
}
const avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
console.log('deaths/min', (Object.values(causes).reduce((a, b) => a + b, 0) / (SECS / 60)).toFixed(1), causes);
for (const k in life) console.log(k.padEnd(9), 'deaths', life[k].length, 'avg life', avg(life[k]), 's  avg peak', avg(peak[k]), '%');
console.log('top now', g.ranking().slice(0, 3).map(p => `${p.brain!.personality} ${g.pct(p).toFixed(1)}%`).join(', '));
