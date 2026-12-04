// Team balance probe (bots only): node <bundled> [seed]
import { Game } from '../src/game';
import type { Personality } from '../src/bot';
const kinds: Personality[] = ['timid', 'builder', 'hunter', 'reckless', 'builder', 'timid', 'hunter', 'reckless', 'builder', 'timid', 'hunter', 'builder'];
const g = new Game({ radius: 31, seed: +(process.argv[2] || 1), player: null, botThink: 0.12, bots: kinds.map((personality, i) => ({ name: 'b' + i, hue: i * 30, personality, team: i % 3 })) });
for (let i = 0; i < 60 * 180; i++) { g.step(1 / 60); g.events.length = 0; }
console.log([0, 1, 2].map(t => g.teamPct(t).toFixed(1) + '%').join('  '));
