import { describe, it, expect } from 'vitest';
import { Game } from '../src/game';
import { index, cellAt, makeGrid, disk, qr } from '../src/hex';
import { botThink, type Personality } from '../src/bot';
import { dailySet, done as chalDone, progressText, type RunStats } from '../src/challenges';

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

  it('a brand-new player\'s first loop forgives crossing their own trail', () => {
    const g = solo(); placeAt(g, -6, 0); g.learning = true;
    for (const [q, r] of [[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [0, 1], [-1, 2], [-2, 2], [-3, 2], [-3, 1], [-3, 0]]) walk(g, q, r);
    expect(g.you!.alive).toBe(true);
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

describe('power-ups', () => {
  const mk = () => new Game({ radius: 16, seed: 11, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' }], respawn: false, powerups: true });
  it('Guard keeps your trail from being cut; Boost makes you faster', () => {
    const g = mk(), you = g.you!, b = g.players[1];
    g.applyPower(you, 'guard');
    const c = index(g.g, 5, 5); g.trailOf[c] = you.id; you.trail.push(c);
    b.x = g.g.cx[c]; b.y = g.g.cy[c]; b.cell = c; g.enter(b, c);
    expect(you.alive).toBe(true);
    expect(g.trailOf[c]).toBe(you.id); // crossing a guarded trail doesn't take it over
    const x0 = you.x; you.heading = 0; you.target = null;
    g.move(you, 0.1); const plain = you.x - x0;
    g.applyPower(you, 'boost');
    const x1 = you.x; g.move(you, 0.1);
    expect(you.x - x1).toBeGreaterThan(plain * 1.3);
  });
  it('Burst claims the hexes around you and pickups get collected', () => {
    const g = mk(), you = g.you!;
    const before = you.land;
    const c = index(g.g, -8, 4); you.x = g.g.cx[c]; you.y = g.g.cy[c]; you.cell = c;
    g.applyPower(you, 'burst');
    expect(you.land).toBeGreaterThan(before + 10);
    g.pickups.push({ kind: 'boost', x: you.x, y: you.y, cell: index(g.g, 8, -8), born: g.time });
    g.stepPickups();
    expect(g.boosted(you)).toBe(true);
    expect(g.events.some(e => e.type === 'pickup')).toBe(true);
  });
});

describe('teams', () => {
  it("teammates can't cut, bump or rob each other", () => {
    const g = new Game({ radius: 16, seed: 9, player: { name: 'You', hue: 0, team: 0 }, bots: [{ name: 'Ally', hue: 10, personality: 'timid', team: 0 }, { name: 'Foe', hue: 200, personality: 'timid', team: 1 }], respawn: false });
    const you = g.you!, ally = g.players[1], foe = g.players[2];
    const c = index(g.g, 2, 2);
    g.trailOf[c] = ally.id; ally.trail.push(c);
    you.x = g.g.cx[c]; you.y = g.g.cy[c]; you.cell = c; g.enter(you, c);
    expect(ally.alive).toBe(true);
    expect(g.trailOf[c]).toBe(ally.id); // crossing a teammate's trail doesn't take it over
    g.trailOf[c] = foe.id; foe.trail = [c];
    you.x = g.g.cx[c]; you.y = g.g.cy[c]; you.cell = c; g.enter(you, c);
    expect(foe.alive).toBe(false);
    // An ally's cell inside your loop stays theirs.
    for (const x of g.g.cells) g.setOwner(x, -1);
    const centre = index(g.g, 0, 0);
    g.setOwner(centre, ally.id);
    const ring = disk(g.g, centre, 1).filter(x => x !== centre);
    g.setOwner(ring[0], you.id);
    for (const x of ring.slice(1)) { g.trailOf[x] = you.id; you.trail.push(x); }
    g.capture(you);
    expect(g.owner[centre]).toBe(ally.id);
    expect(ally.alive).toBe(true);
    expect(g.teamPct(0)).toBeGreaterThan(0);
  });
});

describe('maps', () => {
  const ids = ['hive', 'crater', 'petals', 'rift', 'atoll', 'comb', 'star', 'swirl', 'lanes', 'fins'] as const;
  it.each(ids)('%s is one connected piece with room to spawn', id => {
    const g = makeGrid(31, id);
    const seen = new Set([g.cells[0]]); const stack = [g.cells[0]];
    while (stack.length) { const c = stack.pop()!; for (let k = 0; k < 6; k++) { const n = g.nbr[c * 6 + k]; if (n >= 0 && !seen.has(n)) { seen.add(n); stack.push(n); } } }
    expect(seen.size).toBe(g.cells.length);
    expect(g.cells.length).toBeGreaterThan(2000);
    const game = new Game({ radius: 31, map: id, seed: 2, player: { name: 'You', hue: 0 }, bots: Array.from({ length: 11 }, (_, i) => ({ name: 'b' + i, hue: i * 30, personality: 'builder' as const })) });
    for (const p of game.players) expect(p.land).toBeGreaterThanOrEqual(12);
  });

  it('a loop around the crater pit claims the ring around it', () => {
    const game = new Game({ radius: 20, map: 'crater', seed: 1, player: { name: 'You', hue: 0 }, bots: [], respawn: false });
    const you = game.you!, g = game.g;
    for (const c of g.cells) game.setOwner(c, -1);
    const ring = (d: number) => g.cells.filter(c => dist0(c) === d);
    const dist0 = (c: number) => { const [q, r] = qr(g, c); return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); };
    // Own one cell on ring 8, then lay a trail all around ring 8 and close it.
    const loop = ring(8);
    game.setOwner(loop[0], you.id);
    for (const c of loop.slice(1)) { game.trailOf[c] = you.id; you.trail.push(c); }
    game.capture(you);
    const inner = g.cells.filter(c => dist0(c) < 8);
    expect(inner.length).toBeGreaterThan(50);
    for (const c of inner) expect(game.owner[c]).toBe(you.id);
  });
});

describe('daily challenges', () => {
  it('gives the same three missions for a day, each a different kind, easiest first', () => {
    for (let d = 1; d <= 60; d++) {
      const day = `2026-${String(1 + (d % 12)).padStart(2, '0')}-${String(1 + (d % 28)).padStart(2, '0')}`;
      const a = dailySet(day), b = dailySet(day);
      expect(a).toEqual(b);
      expect(a).toHaveLength(3);
      expect(new Set(a.map(c => c.kind)).size).toBe(3);
      expect(a.slice(0, 2).some(c => c.kind === 'win')).toBe(false);
    }
    expect(dailySet('2026-12-04')).not.toEqual(dailySet('2026-12-05'));
  });
  it('scores a game against a mission', () => {
    const s: RunStats = { pct: 13, cuts: 2, loop: 70, pickups: 0, survive: 100, win: false };
    expect(chalDone({ id: 'x', kind: 'pct', goal: 12, text: '' }, s)).toBe(true);
    expect(chalDone({ id: 'x', kind: 'cuts', goal: 3, text: '' }, s)).toBe(false);
    expect(chalDone({ id: 'x', kind: 'win', goal: 1, text: '' }, { ...s, win: true })).toBe(true);
    expect(progressText({ id: 'x', kind: 'survive', goal: 180, text: '' }, 100.7)).toBe('100/180s');
  });
});

describe('revive', () => {
  it('brings you back on the land still free, with a shield', () => {
    const g = solo(); placeAt(g, 0, 0);
    const p = g.you!;
    g.kill(p, p, 'self');
    const death = g.events.find(e => e.type === 'death') as { cells: number[] };
    expect(p.alive).toBe(false);
    expect(p.land).toBe(0);
    g.setOwner(death.cells[0], -1); // still free
    g.revive(p, death.cells);
    expect(p.alive).toBe(true);
    expect(p.land).toBe(death.cells.length);
    expect(g.shielded(p)).toBe(true);
  });
  it('the human turns tighter than bots and a hard U-turn is safe', () => {
    for (let i = 0; i < 24; i++) {
      const g = solo(); const p = g.you!;
      const h = (i / 24) * Math.PI * 2; p.heading = h; p.target = h;
      for (let t = 0; t < 50; t++) g.step(1 / 60);
      p.target = h + Math.PI;
      for (let t = 0; t < 90 && p.alive; t++) g.step(1 / 60);
      expect(p.alive).toBe(true);
    }
  });
});

describe('edge of the map', () => {
  it('holding into a wall never bounces you into your own trail', () => {
    for (let i = 0; i < 24; i++) {
      const g = solo(); const p = g.you!;
      for (let t = 0; t < 420 && p.alive; t++) { p.target = (i / 24) * Math.PI * 2; g.step(1 / 60); }
      expect(p.alive).toBe(true);
    }
  });
});

describe('bots', () => {
  it('can hunt a trail that runs over a shielded line without crashing', () => {
    const g = new Game({ radius: 12, seed: 3, player: { name: 'You', hue: 0 }, bots: [{ name: 'A', hue: 9, personality: 'hunter' as Personality }, { name: 'B', hue: 90, personality: 'reckless' as Personality }], respawn: false });
    const [, a, b] = g.players;
    // B's loop counts cells it crossed on a shielded line that has since vanished: no owner on the map.
    b.trail = g.g.cells.filter(c => g.trailOf[c] < 0 && Math.hypot(g.g.cx[c] - a.x, g.g.cy[c] - a.y) < 5);
    expect(() => { for (let t = 0; t < 30; t++) { a.brain!.wait = 0; botThink(g, a, 1 / 60); } }).not.toThrow();
  });
});

describe('bots joining mid-game', () => {
  const pair = () => new Game({ radius: 16, seed: 5, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' as Personality }] });
  for (const fresh of [true, false]) it(fresh ? 'cannot pop you for the first 4 seconds' : 'can pop you after that', () => {
    const g = pair(); const you = g.you!, b = g.players[1];
    placeAt(g, 0, 0);
    for (const [q, r] of [[2, 0], [3, 0], [4, 0]]) walk(g, q, r);
    expect(you.trail.length).toBeGreaterThan(1);
    g.time = 100; b.bornAt = fresh ? 97 : 95; b.cell = -1;
    g.enter(b, you.trail[0]); // runs into your line...
    expect(you.alive).toBe(fresh);
    if (fresh) { b.cell = you.cell; g.enter(b, you.cell); expect(you.alive).toBe(true); } // ...and straight into you
  });
  it('starts bots off dangerous: the grace is only for ones that join later', () => {
    const g = pair(); g.step(1 / 60);
    expect(g.harmless(g.players[1])).toBe(false);
  });
  it('fewer bots fit as one player owns more of the map', () => {
    const g = new Game({ radius: 20, seed: 2, player: { name: 'You', hue: 0 }, bots: Array.from({ length: 8 }, (_, i) => ({ name: 'B' + i, hue: i * 40, personality: 'timid' as Personality })) });
    expect(g.botCap()).toBe(8);
    const give = (share: number) => { for (const c of g.g.cells.slice(0, Math.round(g.total * share))) g.setOwner(c, g.you!.id); };
    give(0.5); expect(g.botCap()).toBeLessThanOrEqual(4); expect(g.botCap()).toBeGreaterThanOrEqual(3);
    for (const p of g.players) if (p.isBot) g.kill(p, p, 'self');
    for (let t = 0; t < 60 * 20; t++) g.step(1 / 60);
    expect(g.players.filter(p => p.isBot && p.alive).length).toBeLessThanOrEqual(g.botCap() + 1);
    give(1); expect(g.botCap()).toBe(1);
  });
  it('never land on owned ground or near you', () => {
    const g = new Game({ radius: 14, seed: 8, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' as Personality }] });
    const you = g.you!, b = g.players[1];
    for (let i = 0; i < 40; i++) {
      g.time = 10 + i; g.kill(b, b, 'self'); const land = you.land;
      if (!g.spawn(b, false, true)) continue;
      expect(you.land).toBe(land);
      expect(Math.hypot(b.x - you.x, b.y - you.y)).toBeGreaterThanOrEqual(9);
    }
  });
});

describe('winning', () => {
  it('only when every hex is yours', () => {
    const g = solo();
    expect(g.conquered()).toBe(false);
    for (const c of g.g.cells.slice(1)) g.setOwner(c, g.you!.id);
    g.setOwner(g.g.cells[0], -1); expect(g.conquered()).toBe(false);
    g.setOwner(g.g.cells[0], g.you!.id); expect(g.conquered()).toBe(true);
  });
});

describe('the Tyrant and the last stand', () => {
  const big = (extra = {}) => {
    const g = new Game({ radius: 14, seed: 3, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 90, personality: 'builder' }], boss: { at: 40, again: 80, hearts: 2, speed: 1 }, revolt: { at: 80, budget: 2, floor: 2 }, ...extra });
    const y = g.you!;
    const own = (share: number) => { const order = g.g.cells.slice().sort((a, b) => Math.hypot(g.g.cx[a], g.g.cy[a]) - Math.hypot(g.g.cx[b], g.g.cy[b])); for (const c of order.slice(0, Math.round(order.length * share))) g.setOwner(c, y.id); };
    y.x = y.y = 0; y.cell = cellAt(g.g, 0, 0);
    return { g, y, own };
  };
  it('arrives once you hold enough, carved out of your land', () => {
    const { g, y, own } = big(); own(0.3); g.step(1 / 60); expect(g.tyrant).toBe(null);
    own(0.6); const before = y.land; g.step(1 / 60);
    const t = g.tyrant!; expect(t.alive).toBe(true); expect(t.boss!.hearts).toBe(2); expect(t.land).toBeGreaterThan(20); expect(y.land).toBeLessThan(before);
    expect(Math.hypot(t.x - y.x, t.y - y.y)).toBeGreaterThan(15);
  });
  it('a cut costs a heart; the last one beats it, and it comes back stronger for the last stand', () => {
    const { g, y, own } = big(); own(0.6); g.step(1 / 60); const t = g.tyrant!;
    g.kill(t, y, 'cut'); expect(t.alive).toBe(true); expect(t.boss!.hearts).toBe(1); expect(g.shielded(t)).toBe(true);
    g.kill(t, y, 'cut'); expect(t.alive).toBe(false); expect(g.bossPhase).toBe(2); expect(t.land).toBe(0);
    for (let i = 0; i < 600; i++) g.step(1 / 60); expect(t.alive).toBe(false); // no respawn on its own
    own(0.9); g.step(1 / 60); expect(t.alive).toBe(true); expect(t.boss!.max).toBe(3); expect(g.bossPhase).toBe(3);
    const ev = g.events.filter(e => e.type === 'boss').map(e => (e as { what: string }).what); expect(ev).toContain('arrive');
  });
  it('closing a loop round its base doesn\'t swallow it: only cuts count', () => {
    const { g, y, own } = big(); own(0.6); g.step(1 / 60); const t = g.tyrant!, land = t.land;
    g.capture(y); expect(t.alive).toBe(true); expect(t.land).toBe(land); expect(t.boss!.hearts).toBe(2);
  });
  it('the human can\'t own every hex while the Tyrant holds land', () => {
    const { g, y, own } = big(); own(1); for (const p of g.players) if (p !== y) g.kill(p, p, 'self'); g.step(1 / 60);
    expect(g.tyrant?.alive).toBe(true); expect(g.conquered()).toBe(false);
  });
  it('in the last stand rebels rise from your land, but only so many', () => {
    const { g, y, own } = big({ boss: null }); own(1); const b = g.players[1]; g.kill(b, b, 'self');
    for (let i = 0; i < 60 * 8; i++) g.step(1 / 60);
    expect(g.revoltLeft).toBe(1); expect(b.alive).toBe(true); expect(b.land).toBeGreaterThan(0);
    expect(Math.hypot(b.x - y.x, b.y - y.y)).toBeGreaterThan(17);
  });
  it('older games without an end-game never summon anything', () => {
    const { g, own } = big({ boss: null, revolt: null }); own(1); for (let i = 0; i < 300; i++) g.step(1 / 60); expect(g.tyrant).toBe(null); expect(g.revoltLeft).toBe(-1);
  });
});

describe('beacons', () => {
  const lit = (seed = 5, map = 'hive') => new Game({ radius: 31, seed, map: map as never, beacons: true, player: { name: 'You', hue: 0 }, bots: [{ name: 'B', hue: 200, personality: 'timid' }], respawn: false });
  const own = (g: Game, kind: string, id: number) => { const b = g.beacons.find(x => x.kind === kind)!; g.setOwner(b.cell, id); return b; };

  it('places all four on open ground, apart from each other, one near you, on every map', () => {
    for (const map of ['hive', 'crater', 'petals', 'rift', 'atoll', 'comb', 'star', 'swirl', 'lanes', 'fins']) for (let s = 1; s <= 5; s++) {
      const g = lit(s, map), y = g.you!;
      expect(new Set(g.beacons.map(b => b.kind)).size, map).toBe(4);
      for (const b of g.beacons) expect(g.owner[b.cell]).toBe(-1);
      const d = g.beacons.map(b => Math.hypot(b.x - y.x, b.y - y.y)).sort((a, b) => a - b);
      expect(d[0], map).toBeLessThan(17);
      for (const a of g.beacons) for (const b of g.beacons) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y), map).toBeGreaterThan(9);
    }
  });
  it('a game without beacons has none and plays as before', () => { expect(solo().beacons.length).toBe(0); });
  it('holding Wind makes you faster, and losing it takes that away', () => {
    const run = (held: boolean) => { const g = lit(); if (held) own(g, 'wind', 0); const y = g.you!; y.x = y.y = 0; y.heading = 0; g.move(y, 0.1); return y.x; };
    expect(run(true) / run(false)).toBeCloseTo(1.12, 3);
  });
  it('Bloom grows open land only, one hex at a time', () => {
    const g = lit(); const bot = g.players[1]; bot.brain = null; bot.x = 0; const was = bot.land;
    for (const c of g.g.cells) if (g.owner[c] === -1 && Math.hypot(g.g.cx[c] - g.beacons.find(b => b.kind === 'bloom')!.x, g.g.cy[c] - g.beacons.find(b => b.kind === 'bloom')!.y) < 2) g.setOwner(c, 0);
    const before = g.you!.land; g.opts.shield = 1e9; g.you!.target = null;
    for (let i = 0; i < 60 * 6; i++) { g.you!.x = g.g.cx[g.you!.cell]; g.you!.y = g.g.cy[g.you!.cell]; (g as unknown as { stepBeacons(): void }).stepBeacons(); g.time += 1 / 60; }
    expect(g.you!.land - before).toBeGreaterThanOrEqual(5); expect(g.you!.land - before).toBeLessThanOrEqual(6);
    expect(bot.land).toBe(was);
  });
  it('Ward shields the first two seconds of a trail, then stops', () => {
    const g = lit(), y = g.you!; own(g, 'ward', 0); g.time = 100;
    expect(g.shielded(y)).toBe(false);
    y.trail = [g.g.cells[0]]; y.leftAt = 100;
    expect(g.shielded(y)).toBe(true); g.time = 102.1; expect(g.shielded(y)).toBe(false);
  });
  it('Blade hands over half the land of a rival you cut', () => {
    const g = lit(), y = g.you!, b = g.players[1]; own(g, 'blade', 0); const mine = y.land, theirs = b.land;
    g.kill(b, y, 'cut');
    expect(y.land).toBe(mine + Math.ceil(theirs / 2));
  });
  it('tells the game when a beacon changes hands', () => {
    const g = lit(); const b = own(g, 'wind', 0); g.step(1 / 60);
    const e = g.events.find(x => x.type === 'beacon'); expect(e).toMatchObject({ kind: 'wind', id: 0, from: -1 }); expect(b.owner).toBe(0);
  });
});
