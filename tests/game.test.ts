import { describe, it, expect } from 'vitest';
import { Game } from '../src/game';
import { index, cellAt, makeGrid, disk } from '../src/hex';
import type { Personality } from '../src/bot';

const solo = () => new Game({ radius: 12, seed: 1, player: { name: 'You', hue: 0 }, bots: [], respawn: false });
const walk = (g: Game, q: number, r: number) => {
  const p = g.you!; const c = index(g.g, q, r);
  p.x = g.g.cx[c]; p.y = g.g.cy[c]; p.cell = c; g.enter(p, c);
};
function placeAt(g: Game, q0: number, r0: number) {
  const p = g.you!;
  for (const c of g.g.cells) if (g.owner[c] === p.id) g.setOwner(c, -1);
  const c = index(g.g, q0, r0);
  for (const n of disk(g.g, c, 1)) g.setOwner(n, p.id);
  p.x = g.g.cx[c]; p.y = g.g.cy[c]; p.cell = c;
}

describe('hex grid', () => {
  it('has 3R(R+1)+1 cells and round-trips centres', () => {
    const g = makeGrid(10);
    expect(g.cells.length).toBe(331);
    for (const c of g.cells) expect(cellAt(g, g.cx[c], g.cy[c])).toBe(c);
    expect(cellAt(g, 1000, 0)).toBe(-1);
  });
});

describe('capture', () => {
  it('a loop out and back captures the trail and everything inside', () => {
    const g = solo(); placeAt(g, 0, 0);
    const before = g.you!.land; // 7
    // Walk a loop: out to the right three cells, up, back left and home.
    for (const [q, r] of [[2, 0], [3, 0], [4, -1], [4, -2], [3, -2], [2, -2], [1, -2], [1, -1]]) walk(g, q, r);
    expect(g.you!.trail.length).toBe(0);
    const inside = index(g.g, 3, -1);
    expect(g.owner[inside]).toBe(g.you!.id);
    expect(g.you!.land).toBeGreaterThan(before + 7);
  });

  it('trail cells are not land until the loop closes', () => {
    const g = solo(); placeAt(g, 0, 0);
    walk(g, 2, 0); walk(g, 3, 0);
    expect(g.you!.trail.length).toBe(2);
    expect(g.owner[index(g.g, 3, 0)]).toBe(-1);
  });
});

describe('deaths', () => {
  it('crossing your own trail (beyond the newest cells) is fatal', () => {
    const g = solo(); placeAt(g, -6, 0);
    for (const [q, r] of [[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [0, 1], [-1, 2], [-2, 2], [-3, 2], [-3, 1]]) walk(g, q, r);
    expect(g.you!.alive).toBe(true);
    walk(g, -3, 0);
    expect(g.you!.alive).toBe(false);
    expect(g.you!.land).toBe(0);
  });

  it('hitting another player\'s trail kills them and frees their land', () => {
    const g = new Game({ radius: 14, seed: 3, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' }], respawn: false });
    const b = g.players[1];
    const c = index(g.g, 5, 5);
    g.trailOf[c] = b.id; b.trail.push(c);
    const p = g.you!; p.x = g.g.cx[c]; p.y = g.g.cy[c]; p.cell = c; g.enter(p, c);
    expect(b.alive).toBe(false);
    expect(b.land).toBe(0);
    expect(p.kills).toBe(1);
    expect(p.alive).toBe(true);
  });

  it('a freshly spawned human is shielded: touching their trail does nothing', () => {
    const g = new Game({ radius: 14, seed: 5, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' }], respawn: false, shield: 10 });
    const you = g.you!, b = g.players[1];
    const c = index(g.g, 5, 5);
    g.trailOf[c] = you.id; you.trail.push(c);
    b.x = g.g.cx[c]; b.y = g.g.cy[c]; b.cell = c; g.enter(b, c);
    expect(you.alive).toBe(true);
    g.time = 11;
    const c2 = index(g.g, 5, 6);
    g.trailOf[c2] = you.id; you.trail.push(c2);
    b.x = g.g.cx[c2]; b.y = g.g.cy[c2]; b.cell = c2; g.enter(b, c2);
    expect(you.alive).toBe(false);
  });

  it('a player whose land is all captured is swallowed', () => {
    const g = new Game({ radius: 14, seed: 4, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' }], respawn: false });
    const b = g.players[1];
    for (const c of g.g.cells) g.setOwner(c, -1);
    g.setOwner(index(g.g, 0, 0), b.id);
    for (const c of disk(g.g, index(g.g, 0, 0), 3)) if (c !== index(g.g, 0, 0)) g.setOwner(c, g.you!.id);
    // Close a ring around (0,0): trail on the ring of radius 1 that our land surrounds.
    const p = g.you!;
    const ring = disk(g.g, index(g.g, 0, 0), 1).filter(c => c !== index(g.g, 0, 0));
    for (const c of ring) g.setOwner(c, -1);
    for (const c of ring) { g.trailOf[c] = p.id; p.trail.push(c); }
    g.capture(p);
    expect(b.alive).toBe(false);
    expect(g.owner[index(g.g, 0, 0)]).toBe(p.id);
  });
});

describe('bots', () => {
  it('a 12-bot arena runs for 4 minutes: land grows, bots die and respawn, counts stay consistent', () => {
    const kinds: Personality[] = ['timid', 'builder', 'hunter', 'reckless'];
    const g = new Game({ radius: 30, seed: 7, player: null, bots: Array.from({ length: 12 }, (_, i) => ({ name: 'b' + i, hue: i * 30, personality: kinds[i % 4] })) });
    let kills = 0, captures = 0, maxPct = 0;
    for (let i = 0; i < 60 * 240; i++) {
      g.step(1 / 60);
      for (const e of g.events) { if (e.type === 'kill') kills++; if (e.type === 'capture') captures++; }
      g.events.length = 0;
      for (const p of g.players) maxPct = Math.max(maxPct, g.pct(p));
    }
    const counted = new Map<number, number>();
    for (const c of g.g.cells) if (g.owner[c] >= 0) counted.set(g.owner[c], (counted.get(g.owner[c]) || 0) + 1);
    for (const p of g.players) expect(p.land).toBe(counted.get(p.id) || 0);
    for (const p of g.players) if (!p.alive) expect(p.land).toBe(0);
    console.log({ kills, captures, maxPct: maxPct.toFixed(1), alive: g.players.filter(p => p.alive).length });
    expect(captures).toBeGreaterThan(50);
    expect(kills).toBeGreaterThan(2);
    expect(maxPct).toBeGreaterThan(4);
  }, 120000);
});
