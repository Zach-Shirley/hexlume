// Bot brains. Each bot plans a loop out of its land (out, sideways, home), heads home early when an
// enemy gets close to its trail, and hunters go after other players' trails.
import type { Game, Player } from './game';
import { SAFE_TAIL } from './game';
import { cellAt } from './hex';

export type Personality = 'timid' | 'builder' | 'hunter' | 'reckless';

interface Traits { leg: [number, number]; caution: number; hunt: number; huntRange: number; maxTrail: number }

export const TRAITS: Record<Personality, Traits> = {
  timid: { leg: [3, 6], caution: 1.7, hunt: 0, huntRange: 0, maxTrail: 16 },
  builder: { leg: [5, 10], caution: 1.25, hunt: 0.25, huntRange: 7, maxTrail: 30 },
  hunter: { leg: [4, 8], caution: 1.15, hunt: 0.9, huntRange: 10, maxTrail: 24 },
  reckless: { leg: [8, 14], caution: 0.8, hunt: 0.4, huntRange: 8, maxTrail: 40 },
};

export interface BotBrain {
  personality: Personality;
  t: Traits;
  state: 'home' | 'out' | 'return' | 'hunt';
  wait: number; // time until next decision
  exitHeading: number;
  legs: { h: number; len: number }[];
  legDone: number;
  lastX: number; lastY: number;
  desired: number;
  huntTarget: number;
  turnSide: number;
}

export function makeBrain(personality: Personality, rng: () => number): BotBrain {
  return {
    personality, t: TRAITS[personality], state: 'home', wait: rng() * 0.2,
    exitHeading: rng() * Math.PI * 2, legs: [], legDone: 0, lastX: 0, lastY: 0, desired: 0,
    huntTarget: -1, turnSide: rng() < 0.5 ? 1 : -1,
  };
}

const THINK = 0.1;

function centroid(game: Game, p: Player): [number, number] {
  const g = game.g; let x = 0, y = 0, n = 0;
  for (const c of g.cells) if (game.owner[c] === p.id) { x += g.cx[c]; y += g.cy[c]; n++; }
  return n ? [x / n, y / n] : [p.x, p.y];
}

function nearestOwn(game: Game, p: Player): { c: number; d: number } {
  const g = game.g; let best = -1, bd = Infinity;
  for (const c of g.cells) {
    if (game.owner[c] !== p.id) continue;
    const d = (g.cx[c] - p.x) ** 2 + (g.cy[c] - p.y) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return { c: best, d: Math.sqrt(bd) };
}

/** Distance from the closest enemy head to our trail or to us. */
function threat(game: Game, p: Player): number {
  let best = Infinity;
  const g = game.g;
  for (const o of game.players) {
    if (o === p || !o.alive || game.ally(o, p)) continue;
    let d = Math.hypot(o.x - p.x, o.y - p.y);
    for (let i = 0; i < p.trail.length; i += 2) {
      const c = p.trail[i];
      d = Math.min(d, Math.hypot(o.x - g.cx[c], o.y - g.cy[c]));
    }
    best = Math.min(best, d);
  }
  return best;
}

function findPrey(game: Game, p: Player, range: number): number {
  const g = game.g; let best = -1, bd = range;
  for (const o of game.players) {
    if (o === p || !o.alive || o.trail.length < 3 || game.ally(o, p)) continue;
    if (p.boss ? o !== game.you : !o.isBot && (game.time - o.bornAt < (game.opts.youGrace ?? 8) || game.rng() > (game.opts.huntYou ?? 1))) continue; // the Tyrant only wants the human
    for (const c of o.trail) {
      if (game.trailOf[c] !== o.id) continue; // counted in their loop, but someone else's line
      const d = Math.hypot(g.cx[c] - p.x, g.cy[c] - p.y);
      if (d < bd) { bd = d; best = c; }
    }
  }
  return best;
}

export function botThink(game: Game, p: Player, dt: number) {
  const b = p.brain!;
  b.wait -= dt;
  const g = game.g;
  // Track how far we went along the current leg.
  b.legDone += Math.hypot(p.x - b.lastX, p.y - b.lastY);
  b.lastX = p.x; b.lastY = p.y;
  if (b.wait > 0) { p.target = steer(game, p, b.desired); return; }
  b.wait = (game.opts.botThink ?? THINK) * (0.8 + game.rng() * 0.4);

  const home = game.owner[p.cell] === p.id;
  const t = b.t;

  // Hunting: go for a nearby trail if we're likely to get there first.
  if (t.hunt > 0 && b.state !== 'hunt' && p.trail.length <= 5) {
    const prey = findPrey(game, p, t.huntRange);
    if (prey >= 0 && game.rng() < t.hunt) {
      const owner = game.players[game.trailOf[prey]];
      const preyHome = nearestOwn(game, owner).d;
      const mine = Math.hypot(g.cx[prey] - p.x, g.cy[prey] - p.y);
      if (mine < preyHome + 1) { b.state = 'hunt'; b.huntTarget = prey; }
    }
  }
  if (b.state === 'hunt') {
    if (b.huntTarget < 0 || game.trailOf[b.huntTarget] < 0 || game.trailOf[b.huntTarget] === p.id) {
      b.state = p.trail.length ? 'return' : 'home';
    } else {
      b.desired = Math.atan2(g.cy[b.huntTarget] - p.y, g.cx[b.huntTarget] - p.x);
      if (p.trail.length > t.maxTrail || (p.trail.length > 4 && threat(game, p) < nearestOwn(game, p).d * t.caution * (game.opts.caution ?? 1) + 2)) b.state = 'return';
      p.target = steer(game, p, b.desired);
      return;
    }
  }

  if (home && p.trail.length === 0) {
    if (b.state !== 'home') {
      // Back home: pick a new direction to head out, mostly away from our own land.
      // Cut back across our own land first, so excursions start from the far side.
      b.state = 'home';
      const c = centroid(game, p);
      b.exitHeading = Math.atan2(c[1] - p.y, c[0] - p.x) + (game.rng() - 0.5) * 1.4;
      const y = game.you;
      if (p.boss && y?.alive) b.exitHeading = Math.atan2(y.y - p.y, y.x - p.x) + (game.rng() - 0.5) * 0.8; // the Tyrant carves toward you
    }
    b.desired = b.exitHeading;
    const k = nearPickup(game, p, 7);
    if (k) b.desired = Math.atan2(k.y - p.y, k.x - p.x);
  } else if (!home && b.state === 'home') {
    // Just left: plan the loop.
    b.state = 'out';
    const [lo, hi] = t.leg;
    const len1 = (lo + game.rng() * (hi - lo)) * 1.6;
    const len2 = (lo + game.rng() * (hi - lo)) * 1.6;
    // Head for open ground (neutral or enemy land, no walls, no nearby rivals), then turn to the roomier side.
    let h0 = p.heading, best = -Infinity;
    const bc = nearBeacon(game, p, 15);
    const bh = bc && game.rng() < 0.4 ? Math.atan2(bc.y - p.y, bc.x - p.x) : null; // sometimes a trip is for a beacon
    for (const dh of [0, 0.5, -0.5, 1, -1]) {
      const sc = openness(game, p, p.heading + dh, len1) - Math.abs(dh) * 1.5 + game.rng();
      if (sc > best) { best = sc; h0 = p.heading + dh; }
    }
    const left = openness(game, p, h0 - Math.PI / 2, len2), right = openness(game, p, h0 + Math.PI / 2, len2);
    b.turnSide = left === right ? (game.rng() < 0.5 ? 1 : -1) : right > left ? 1 : -1;
    if (bh !== null) h0 = bh;
    b.legs = [{ h: h0, len: len1 }, { h: h0 + b.turnSide * Math.PI / 2, len: len2 }];
    b.legDone = 0;
  }

  if (b.state === 'out') {
    const leg = b.legs[0];
    const k = nearPickup(game, p, 3) ?? nearBeacon(game, p, 4);
    if (!leg) b.state = 'return';
    else if (k) b.desired = Math.atan2(k.y - p.y, k.x - p.x);
    else {
      b.desired = leg.h;
      if (b.legDone >= leg.len) { b.legs.shift(); b.legDone = 0; }
    }
    const homeD = nearestOwn(game, p).d;
    if (threat(game, p) < homeD * t.caution * (game.opts.caution ?? 1) + 3 || p.trail.length > t.maxTrail) b.state = 'return';
  }
  if (b.state === 'return') {
    const c = safeHome(game, p);
    if (c >= 0) b.desired = Math.atan2(g.cy[c] - p.y, g.cx[c] - p.x);
  }
  p.target = steer(game, p, b.desired);
}

/** The closest power-up within `range`, if any. */
function nearPickup(game: Game, p: Player, range: number) {
  let best = null, bd = range;
  for (const k of game.pickups) { const d = Math.hypot(k.x - p.x, k.y - p.y); if (d < bd) { bd = d; best = k; } }
  return best;
}

/** The closest beacon within `range` that this bot doesn't hold and hasn't already drawn over. */
function nearBeacon(game: Game, p: Player, range: number) {
  let best = null, bd = range;
  for (const k of game.beacons) {
    if (game.owner[k.cell] === p.id || game.trailOf[k.cell] === p.id) continue;
    const o = game.owner[k.cell];
    if (o >= 0 && game.ally(game.players[o], p)) continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y); if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/** How good it looks to head along `h` for about `len` units: open land is good, walls and rivals are bad. */
function openness(game: Game, p: Player, h: number, len: number): number {
  const g = game.g; let score = 0;
  const steps = Math.max(2, Math.round(len / 2));
  for (let s = 1; s <= steps; s++) {
    const x = p.x + Math.cos(h) * s * 2, y = p.y + Math.sin(h) * s * 2;
    const c = cellAt(g, x, y);
    if (c < 0) { score -= 6; break; }
    const o = game.owner[c];
    if (o !== p.id) score += o >= 0 ? 1.4 : 1;
    for (const e of game.players) if (e !== p && e.alive && !game.ally(e, p) && Math.hypot(e.x - x, e.y - y) < 4) score -= 2.5;
  }
  return score;
}

/** Our own cell to run home to: close to us, and not close to the nearest rival. */
function safeHome(game: Game, p: Player): number {
  const g = game.g;
  let foe: Player | null = null, fd = Infinity;
  for (const e of game.players) {
    if (e === p || !e.alive || game.ally(e, p)) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < fd) { fd = d; foe = e; }
  }
  let best = -1, bs = Infinity;
  for (const c of g.cells) {
    if (game.owner[c] !== p.id) continue;
    let s = Math.hypot(g.cx[c] - p.x, g.cy[c] - p.y);
    if (foe && fd < 10) s += Math.max(0, 6 - Math.hypot(g.cx[c] - foe.x, g.cy[c] - foe.y)) * 0.8;
    if (s < bs) { bs = s; best = c; }
  }
  return best;
}

/** Pick the heading closest to `want` that doesn't run into a wall or our own trail. */
export function steer(game: Game, p: Player, want: number): number {
  const g = game.g;
  const recent = new Set(p.trail.slice(-SAFE_TAIL));
  let best = want, bestScore = -Infinity;
  for (let k = 0; k < 16; k++) {
    const h = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
    let diff = Math.abs(Math.atan2(Math.sin(h - p.heading), Math.cos(h - p.heading)));
    let score = -Math.abs(Math.atan2(Math.sin(h - want), Math.cos(h - want))) * 2 - diff * 0.3;
    for (let s = 1; s <= 5; s++) {
      const x = p.x + Math.cos(h) * s * 0.85, y = p.y + Math.sin(h) * s * 0.85;
      const c = cellAt(g, x, y);
      if (c < 0) { score -= 30 / s; break; }
      if (game.trailOf[c] === p.id && !recent.has(c)) { score -= 60 / s; break; }
      const o = game.trailOf[c];
      if (o >= 0 && o !== p.id && p.brain!.state !== 'hunt' && !game.players[o].isBot) {
        score -= (game.shielded(game.players[o]) ? 40 : 25 * (1 - (game.opts.huntYou ?? 1))) / s;
      }
    }
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}
