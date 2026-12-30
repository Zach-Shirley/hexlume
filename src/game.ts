// Hex Territory.io rules, apart from drawing. Fixed-step simulation over a hex grid.
import { Grid, makeGrid, cellAt, disk, MapId } from './hex';
import { BotBrain, makeBrain, botThink, Personality } from './bot';

export const SPEED = 6.4; // world units per second (a hex is ~1.73 wide)
export const TURN = 3.6; // radians per second (bots)
export const TURN_YOU = 7; // the human turns much tighter, so a quick U-turn home is possible
export const SAFE_TAIL = 4; // brushing your newest trail cells never counts as hitting yourself
export const BOT_GRACE = 4; // seconds after dropping in mid-game before a bot can pop anyone
export const SAFE_TAIL_YOU = 8; // the human gets a little more, so a snap U-turn never pops you

export type Cause = 'cut' | 'self' | 'crash' | 'swallowed';

export interface Player {
  id: number;
  name: string;
  color: string; // css colour
  hue: number;
  skin: number; // orb style, see SKINS in render.ts
  isBot: boolean;
  team: number; // -1 = free-for-all
  alive: boolean;
  x: number; y: number;
  heading: number;
  target: number | null; // desired heading; null keeps going straight
  speedMul: number;
  cell: number;
  trail: number[];
  path: number[]; // smooth trail line for drawing: flat x,y pairs from where we left land
  land: number;
  kills: number;
  bestPct: number;
  bornAt: number;
  boostUntil: number; // power-up timers (game seconds)
  shieldUntil: number;
  leftAt: number; // when the current trail started
  respawnAt: number;
  brain: BotBrain | null;
  boss: Boss | null; // the Tyrant: has hearts, and never respawns on its own
  rooted: boolean; // planted inside the human's land (the Tyrant, rebels): enclosing it doesn't swallow it, only a cut does
}
/** The Tyrant's state. Each cut costs a heart instead of its life, until the last one. */
export interface Boss { hearts: number; max: number; level: number }

export type GameEvent =
  | { type: 'capture'; id: number; cells: number[] }
  | { type: 'kill'; killer: number; victim: number; cause: Cause }
  | { type: 'death'; id: number; cells: number[]; x: number; y: number }
  | { type: 'pickup'; id: number; kind: PowerKind; x: number; y: number }
  | { type: 'boss'; what: 'arrive' | 'hit' | 'down' | 'rage'; id: number; by: number; hearts: number }
  | { type: 'revolt' }
  | { type: 'beacon'; kind: BeaconKind; id: number; from: number; x: number; y: number }
  | { type: 'spoils'; id: number; cells: number[] };

export type PowerKind = 'boost' | 'guard' | 'burst';
export interface Pickup { kind: PowerKind; x: number; y: number; cell: number; born: number }
export const POWER_TIME = { boost: 4, guard: 6 };

/** Beacons: four fixed sites. Whoever owns the hex a beacon stands on has its power for as long as they hold it. */
export type BeaconKind = 'wind' | 'bloom' | 'ward' | 'blade';
export const BEACONS: BeaconKind[] = ['wind', 'bloom', 'ward', 'blade'];
export interface Beacon { kind: BeaconKind; x: number; y: number; cell: number; owner: number }
export const WIND = 1.12; // speed multiplier
export const BLOOM_EVERY = 1.2; // seconds for each hex the land grows by itself
export const WARD_TIME = 2; // seconds a trail stays safe after leaving home

export interface BotSpec { name: string; hue: number; personality: Personality; team?: number }

export interface GameOptions {
  radius?: number;
  map?: MapId;
  seed?: number;
  player?: { name: string; hue: number; skin?: number; team?: number } | null;
  bots: BotSpec[];
  botSpeed?: number;
  botThink?: number; // seconds between bot decisions
  respawn?: boolean;
  huntYou?: number; // 0..1, how willing bots are to chase the human's trail
  youGrace?: number; // seconds after spawning before bots will hunt the human
  shield?: number; // seconds after spawning when the human's trail can't be cut
  powerups?: boolean;
  beacons?: boolean;
  caution?: number; // multiplies every bot's caution (difficulty)
  pickupCap?: number; // how many power-ups to keep lying around (default scales with player count)
  turnYou?: number; // radians per second for the human (default TURN_YOU)
  /** Endless end-game. The Tyrant arrives once the human holds `at`% and comes back stronger at `again`%. */
  boss?: { at: number; again: number; hearts: number; speed: number } | null;
  /** The last stand: from `at`% rebels can rise out of the human's land, `budget` of them, keeping at least `floor` bots in play. */
  revolt?: { at: number; budget: number; floor: number } | null;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hsl = (h: number, s = 85, l = 58) => `hsl(${h} ${s}% ${l}%)`;

export class Game {
  g: Grid;
  owner: Int16Array;
  trailOf: Int16Array;
  players: Player[] = [];
  time = 0;
  events: GameEvent[] = [];
  rng: () => number;
  opts: GameOptions;
  you: Player | null = null;
  learning = false; // a brand-new player's first loop: crossing their own trail is forgiven
  private spareNames: BotSpec[] = [];

  constructor(opts: GameOptions) {
    this.opts = opts;
    this.g = makeGrid(opts.radius ?? 30, opts.map ?? 'hive');
    this.owner = new Int16Array(this.g.size).fill(-1);
    this.trailOf = new Int16Array(this.g.size).fill(-1);
    this.rng = mulberry32(opts.seed ?? (Math.random() * 2 ** 32) >>> 0);
    if (opts.player) {
      this.you = this.addPlayer(opts.player.name, opts.player.hue, false, null, opts.player.team ?? -1);
    }
    for (const b of opts.bots) this.addPlayer(b.name, b.hue, true, b.personality, b.team ?? -1);
    if (opts.beacons) this.placeBeacons();
  }

  /** A freshly spawned human's trail is safe for a few seconds. */
  /** Teammates can't hurt or rob each other. */
  ally(a: Player, b: Player) { return a !== b && a.team >= 0 && a.team === b.team; }

  shielded(p: Player) { return (!p.isBot && this.time - p.bornAt < (this.opts.shield ?? 0)) || this.time < p.shieldUntil || this.wardLeft(p) > 0; }
  /** The Ward beacon keeps a fresh trail safe for its first moments. */
  private wardLeft(p: Player) { return p.trail.length && this.beacons.length && this.holds(p, 'ward') ? p.leftAt + WARD_TIME - this.time : 0; }
  /** A bot that dropped in mid-game can't pop anyone for its first few seconds. */
  harmless(p: Player) { return p.isBot && p.bornAt > 0 && this.time - p.bornAt < BOT_GRACE; }
  /** Seconds of shield left, from spawning or a Guard. */
  shieldLeft(p: Player) { return Math.max(0, this.wardLeft(p), p.shieldUntil - this.time, p.isBot ? 0 : p.bornAt + (this.opts.shield ?? 0) - this.time); }
  boosted(p: Player) { return this.time < p.boostUntil; }

  get total() { return this.g.cells.length; }
  pct(p: Player) { return (p.land / this.total) * 100; }

  addPlayer(name: string, hue: number, isBot: boolean, personality: Personality | null, team = -1): Player {
    const p: Player = {
      id: this.players.length, name, hue, color: hsl(hue), isBot, team, alive: false,
      skin: isBot ? Math.floor(this.rng() * 5) : this.opts.player?.skin ?? 0,
      x: 0, y: 0, heading: 0, target: null, speedMul: isBot ? this.opts.botSpeed ?? 0.96 : 1,
      cell: -1, trail: [], path: [], land: 0, kills: 0, bestPct: 0, bornAt: 0, respawnAt: 0, boostUntil: 0, shieldUntil: 0, leftAt: 0,
      brain: personality ? makeBrain(personality, this.rng) : null, boss: null, rooted: false,
    };
    this.players.push(p);
    this.spawn(p, !isBot);
    return p;
  }

  // ---------- beacons ----------
  beacons: Beacon[] = [];
  private bloomAt = 0;
  holds(p: Player, kind: BeaconKind) { return this.beacons.some(b => b.kind === kind && this.owner[b.cell] === p.id); }

  /** Spread the four beacons out on open ground, with one a short trip from the human's start. */
  private placeBeacons() {
    const g = this.g, y = this.you, kinds = BEACONS.slice();
    for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
    for (const kind of kinds) {
      let best = -1, bs = -Infinity;
      const first = !this.beacons.length && !!y;
      for (let t = 0; t < 160; t++) {
        const c = g.cells[Math.floor(this.rng() * g.cells.length)];
        if (this.owner[c] !== -1 || disk(g, c, 2).length < 19) continue; // not on anyone's land, a rim or a pit
        let s = this.rng() * 3;
        if (first) s -= Math.abs(Math.hypot(g.cx[c] - y!.x, g.cy[c] - y!.y) - 11) * 3;
        else s -= Math.max(0, Math.hypot(g.cx[c], g.cy[c]) - g.R * 1.1);
        for (const b of this.beacons) s -= Math.max(0, g.R * 0.95 - Math.hypot(b.x - g.cx[c], b.y - g.cy[c])) * 2;
        for (const p of this.players) if (p.alive && !(first && p === y)) s -= Math.max(0, 8 - Math.hypot(p.x - g.cx[c], p.y - g.cy[c])) * 2;
        if (s > bs) { bs = s; best = c; }
      }
      if (best >= 0) this.beacons.push({ kind, x: g.cx[best], y: g.cy[best], cell: best, owner: -1 });
    }
  }

  private stepBeacons() {
    for (const b of this.beacons) {
      const o = this.owner[b.cell];
      if (o === b.owner) continue;
      this.events.push({ type: 'beacon', kind: b.kind, id: o, from: b.owner, x: b.x, y: b.y });
      b.owner = o;
    }
    if (this.time < this.bloomAt) return;
    this.bloomAt = this.time + BLOOM_EVERY;
    const b = this.beacons.find(k => k.kind === 'bloom'), p = b && b.owner >= 0 ? this.players[b.owner] : null;
    if (p?.alive) this.bloom(p, b!);
  }

  /** The Bloom beacon: its holder's land grows by one open hex, nearest the beacon first. It never takes land from anyone. */
  private bloom(p: Player, b: Beacon) {
    const g = this.g;
    let best = -1, bd = Infinity;
    for (const c of g.cells) {
      if (this.owner[c] !== -1 || this.trailOf[c] !== -1) continue;
      const d = Math.hypot(g.cx[c] - b.x, g.cy[c] - b.y);
      if (d >= bd) continue;
      let touch = false;
      for (let k = 0; k < 6 && !touch; k++) { const n = g.nbr[c * 6 + k]; touch = n >= 0 && this.owner[n] === p.id; }
      if (touch) { bd = d; best = c; }
    }
    if (best >= 0) this.setOwner(best, p.id);
  }

  // ---------- the end-game: the Tyrant and the last stand ----------
  tyrant: Player | null = null;
  bossPhase = 0; // 0 not yet, 1 first visit, 2 beaten once, 3 back for the last stand, 4 beaten for good
  revoltLeft = -1; // rebels still to rise; -1 until the last stand starts
  /** The human's share, counting teammates (Endless has none). */
  private yourPct() { const y = this.you; return y && y.alive ? this.pct(y) : 0; }

  private stepEndgame() {
    const o = this.opts.boss, y = this.you;
    if (!y || !y.alive) return;
    const pc = this.yourPct();
    if (o) {
      if (this.bossPhase === 0 && pc >= o.at) { if (this.summon(o.hearts, 0)) this.bossPhase = 1; }
      else if (this.bossPhase === 2 && pc >= o.again) { if (this.summon(o.hearts + 1, 1)) this.bossPhase = 3; }
      else if (this.bossPhase === 1 && pc >= o.again && this.tyrant?.alive) {
        // Never beaten: it gets angrier instead.
        const t = this.tyrant, b = t.boss!;
        b.level = 1; b.max++; b.hearts++; t.speedMul *= 1.05; this.bossPhase = 3;
        this.events.push({ type: 'boss', what: 'rage', id: t.id, by: -1, hearts: b.hearts });
      }
    }
    const r = this.opts.revolt;
    if (r && this.revoltLeft < 0 && pc >= r.at) { this.revoltLeft = r.budget; this.events.push({ type: 'revolt' }); }
  }

  /** A spot inside the human's land, well away from them and their trail. */
  private carveSpot(minD: number, rad: number): number {
    const g = this.g, y = this.you!;
    let best = -1, bs = -Infinity;
    for (let t = 0; t < 80; t++) {
      const c = g.cells[Math.floor(this.rng() * g.cells.length)];
      if (this.owner[c] !== y.id) continue;
      const d = Math.hypot(g.cx[c] - y.x, g.cy[c] - y.y);
      if (d < minD) continue;
      if (y.trail.some(n => Math.hypot(g.cx[n] - g.cx[c], g.cy[n] - g.cy[c]) < rad + 4)) continue;
      const near = disk(g, c, rad);
      if (near.some(n => this.trailOf[n] !== -1)) continue;
      const s = near.length - d * 0.05 + this.rng() * 4;
      if (s > bs) { bs = s; best = c; }
    }
    return best;
  }
  private plant(p: Player, c: number, rad: number) {
    const g = this.g;
    for (const n of disk(g, c, rad)) if (this.trailOf[n] === -1) this.setOwner(n, p.id);
    p.x = g.cx[c]; p.y = g.cy[c]; p.cell = c; p.trail = []; p.path = []; p.alive = true; p.bornAt = this.time;
    p.boostUntil = 0; p.shieldUntil = 0; p.target = null; p.rooted = true;
    p.heading = Math.atan2(this.you!.y - p.y, this.you!.x - p.x);
    if (p.brain) p.brain.state = 'home';
  }

  /** The Tyrant tears a base out of the human's land and comes for them. */
  summon(hearts: number, level: number): boolean {
    const o = this.opts.boss!, c = this.carveSpot(16, 3);
    if (c < 0) return false;
    let t = this.tyrant;
    if (!t) {
      t = this.tyrant = {
        id: this.players.length, name: 'Tyrant', hue: 45, color: hsl(45), isBot: true, team: -1, alive: false, skin: -1,
        x: 0, y: 0, heading: 0, target: null, speedMul: 1, cell: -1, trail: [], path: [], land: 0, kills: 0, bestPct: 0,
        bornAt: 0, respawnAt: Infinity, boostUntil: 0, shieldUntil: 0, leftAt: 0, brain: makeBrain('hunter', this.rng), boss: null, rooted: false,
      };
      this.players.push(t);
    }
    t.boss = { hearts, max: hearts, level };
    t.brain!.t = { leg: [6, 12], caution: 0.95, hunt: 1, huntRange: 40, maxTrail: 34 };
    t.speedMul = (this.opts.botSpeed ?? 0.96) * o.speed * (1 + 0.05 * level);
    t.respawnAt = Infinity;
    this.plant(t, c, 3);
    this.events.push({ type: 'boss', what: 'arrive', id: t.id, by: -1, hearts });
    return true;
  }

  /** In the last stand a rebel can rise out of the human's land when there's no open ground left. */
  private rebel(p: Player): boolean {
    if (this.revoltLeft <= 0 || !this.you?.alive) return false;
    const c = this.carveSpot(18, 1);
    if (c < 0) return false;
    this.revoltLeft--;
    this.plant(p, c, 1);
    return true;
  }

  /** Find an empty spot and give the player a small hexagon of land. */
  spawn(p: Player, central = false, polite = false): boolean {
    const g = this.g;
    let best = -1, bestScore = -Infinity;
    const tries = central ? 60 : 40;
    for (let t = 0; t < tries; t++) {
      const c = g.cells[Math.floor(this.rng() * g.cells.length)];
      const d = Math.hypot(g.cx[c], g.cy[c]);
      if (d > (g.R - 3) * 1.6) continue;
      if (polite) { // bots joining mid-game need open ground, away from the human and their trail
        if (this.owner[c] !== -1 || this.trailOf[c] !== -1) continue;
        if (disk(g, c, 2).filter(n => this.owner[n] === -1 && this.trailOf[n] === -1).length < 10) continue;
        const y = this.you;
        if (y?.alive && (Math.hypot(y.x - g.cx[c], y.y - g.cy[c]) < 9 || y.trail.some(n => Math.hypot(g.cx[n] - g.cx[c], g.cy[n] - g.cy[c]) < 5))) continue;
      }
      let score = 0;
      const near = disk(g, c, 3);
      score -= (37 - near.length) * 2; // avoid spawning against a wall or pit
      for (const n of near) if (this.owner[n] !== -1 || this.trailOf[n] !== -1) score -= 3;
      for (const o of this.players) if (o.alive && o !== p) {
        const dd = Math.hypot(o.x - g.cx[c], o.y - g.cy[c]);
        const room = o.isBot ? 10 : 16; // keep a little breathing room around the human
        if (dd < room) score -= (room - dd) * 2;
      }
      if (central) score -= d * 0.15;
      score += this.rng();
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best < 0 && polite) return false; // no room right now
    if (best < 0) best = g.cells[Math.floor(g.cells.length / 2)];
    for (const n of disk(g, best, 2)) {
      if (this.trailOf[n] !== -1 || (polite && this.owner[n] !== -1)) continue;
      this.setOwner(n, p.id);
    }
    p.x = g.cx[best]; p.y = g.cy[best];
    p.cell = best; p.trail = []; p.path = []; p.alive = true; p.bornAt = this.time; p.rooted = false;
    p.boostUntil = 0; p.shieldUntil = 0;
    p.heading = this.rng() * Math.PI * 2; p.target = null;
    if (p.brain) p.brain.state = 'home';
    return true;
  }

  /** Bring a popped player back on whatever of their old land is still free (or a fresh spawn), with a short shield. */
  revive(p: Player, cells: number[], shield = 3) {
    const g = this.g;
    const back = cells.filter(c => this.owner[c] === -1 && this.trailOf[c] === -1);
    if (!back.length) { this.spawn(p, true); p.shieldUntil = this.time + shield; return; }
    for (const c of back) this.setOwner(c, p.id);
    let mx = 0, my = 0;
    for (const c of back) { mx += g.cx[c]; my += g.cy[c]; }
    mx /= back.length; my /= back.length;
    let best = back[0], bd = Infinity;
    for (const c of back) { const d = Math.hypot(g.cx[c] - mx, g.cy[c] - my); if (d < bd) { bd = d; best = c; } }
    p.x = g.cx[best]; p.y = g.cy[best];
    p.cell = best; p.trail = []; p.path = []; p.alive = true; p.bornAt = this.time;
    p.boostUntil = 0; p.shieldUntil = this.time + shield;
    p.target = null;
  }

  setOwner(c: number, id: number) {
    const prev = this.owner[c];
    if (prev === id) return;
    if (prev >= 0) this.players[prev].land--;
    this.owner[c] = id;
    if (id >= 0) this.players[id].land++;
  }

  step(dt: number) {
    this.time += dt;
    let alive = 0;
    for (const p of this.players) if (p.isBot && !p.boss && p.alive) alive++;
    for (const p of this.players) {
      if (!p.alive) {
        if (p.isBot && !p.boss && this.opts.respawn !== false && this.time >= p.respawnAt && this.time >= this.nextBot && alive < this.botCap()) { if (this.respawnBot(p)) alive++; }
        continue;
      }
      if (p.brain) botThink(this, p, dt);
      this.move(p, dt);
    }
    if (this.opts.boss || this.opts.revolt) this.stepEndgame();
    if (this.opts.powerups) this.stepPickups();
    if (this.beacons.length) this.stepBeacons();
    for (const p of this.players) if (p.alive) p.bestPct = Math.max(p.bestPct, this.pct(p));
  }

  private nextBot = 0; // when the next bot may drop in

  /** How many bots the map has room for: the arena's full count, shrinking with the share its biggest landowner holds. */
  botCap(): number {
    let all = 0, top: Player | null = null;
    for (const p of this.players) { if (p.isBot && !p.boss) all++; if (p.alive && (!top || p.land > top.land)) top = p; }
    if (!top || top.team >= 0) return all; // teams stay even
    const room = 1 - top.land / this.total;
    const cap = top.isBot ? 1 + Math.max(1, Math.round((all - 1) * room)) : Math.max(1, Math.round(all * room));
    return this.revoltLeft >= 0 ? Math.max(cap, Math.min(all, this.opts.revolt!.floor)) : cap;
  }

  private respawnBot(p: Player): boolean {
    this.nextBot = this.time + 1; // one at a time
    if (!this.spawn(p, false, true) && !this.rebel(p)) return false;
    // A fresh bot takes the slot, sometimes with a new name.
    if (this.spareNames.length && this.rng() < 0.6) {
      const s = this.spareNames.shift()!;
      this.spareNames.push({ name: p.name, hue: p.hue, personality: p.brain!.personality });
      p.name = s.name;
      if (p.team < 0) { p.hue = s.hue; p.color = hsl(s.hue); } // team bots keep their team colour
      p.brain = makeBrain(s.personality, this.rng);
    }
    p.kills = 0; p.bestPct = 0;
    return true;
  }

  setSpareNames(list: BotSpec[]) { this.spareNames = list.slice(); }

  move(p: Player, dt: number) {
    const g = this.g;
    if (p.target !== null) {
      let d = p.target - p.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const m = (p.isBot ? TURN : this.opts.turnYou ?? TURN_YOU) * dt;
      p.heading += Math.max(-m, Math.min(m, d));
    }
    const dist = SPEED * p.speedMul * (this.boosted(p) ? 1.45 : 1) * (this.beacons.length && this.holds(p, 'wind') ? WIND : 1) * dt;
    let nx = p.x + Math.cos(p.heading) * dist, ny = p.y + Math.sin(p.heading) * dist;
    if (cellAt(g, nx, ny) < 0) {
      // Slide along the edge of the world, never more than 90 degrees off course: a slide that turned back
      // could bounce the player into their own trail. Pushing straight into the edge just stops.
      let ok = false;
      for (let k = 1; k <= 6 && !ok; k++) for (const s of [1, -1]) {
        const h = p.heading + s * k * 0.26;
        const tx = p.x + Math.cos(h) * dist, ty = p.y + Math.sin(h) * dist;
        if (cellAt(g, tx, ty) >= 0) { if (p.isBot) p.heading = h; nx = tx; ny = ty; ok = true; break; }
      }
      if (!ok) { nx = p.x; ny = p.y; }
    }
    const ox = p.x, oy = p.y;
    p.x = nx; p.y = ny;
    if (p.trail.length) {
      const n = p.path.length;
      if (!n) p.path.push(ox, oy);
      else if (Math.hypot(nx - p.path[n - 2], ny - p.path[n - 1]) > 0.3) p.path.push(nx, ny);
    }
    const c = cellAt(g, nx, ny);
    if (c >= 0 && c !== p.cell) { p.cell = c; this.enter(p, c); }
  }

  enter(p: Player, c: number) {
    const t = this.trailOf[c];
    if (t >= 0) {
      if (t === p.id) {
        const pos = p.trail.lastIndexOf(c);
        if (pos < p.trail.length - (p.isBot ? SAFE_TAIL : SAFE_TAIL_YOU) && !(this.learning && !p.isBot)) { this.kill(p, p, 'self'); return; }
      } else if (!this.harmless(p) && !this.shielded(this.players[t]) && !this.ally(this.players[t], p)) {
        this.kill(this.players[t], p, 'cut');
      }
    }
    // Two heads in one cell: whoever stands on their own land wins, otherwise the longer trail loses.
    for (const o of this.players) {
      if (o === p || !o.alive || o.cell !== c) continue;
      if (this.shielded(o) || this.shielded(p) || this.ally(o, p)) continue; // the spawn shield covers bumps too
      if (this.harmless(p) || this.harmless(o)) continue; // nor do bumps with a bot that just dropped in
      if (this.owner[c] === p.id) this.kill(o, p, 'crash');
      else if (this.owner[c] === o.id) { this.kill(p, o, 'crash'); return; }
      else if (o.trail.length > p.trail.length) this.kill(o, p, 'crash');
      else if (p.trail.length > o.trail.length) { this.kill(p, o, 'crash'); return; }
      else { this.kill(o, p, 'crash'); this.kill(p, o, 'crash'); return; }
    }
    if (this.owner[c] === p.id) {
      if (p.trail.length) this.capture(p);
    } else if (this.trailOf[c] !== p.id) {
      if (!p.trail.length) { p.path = []; p.leftAt = this.time; }
      const other = this.trailOf[c];
      if (other >= 0 && other !== p.id) {
        // Someone else's trail that survived us crossing it (a teammate's, or one under a shield) stays theirs;
        // we still count the cell in our loop so it closes properly.
        if (!p.trail.includes(c)) p.trail.push(c);
      } else {
        this.trailOf[c] = p.id;
        p.trail.push(c);
      }
    }
  }

  /** Close the loop: the trail becomes land, and so does everything it encloses. */
  capture(p: Player) {
    const g = this.g, id = p.id;
    const gained: number[] = [];
    for (const c of p.trail) {
      if (this.trailOf[c] === id) this.trailOf[c] = -1;
      const was = this.owner[c];
      if (was !== id && !(was >= 0 && this.ally(this.players[was], p))) { this.setOwner(c, id); gained.push(c); }
    }
    p.trail = []; p.path = [];
    // Flood from outside the map through every cell that isn't ours; whatever stays unreached is enclosed.
    const seen = new Uint8Array(g.size);
    const stack: number[] = [];
    for (const b of g.boundary) if (this.owner[b] !== id) { seen[b] = 1; stack.push(b); }
    while (stack.length) {
      const c = stack.pop()!;
      for (let k = 0; k < 6; k++) {
        const n = g.nbr[c * 6 + k];
        if (n < 0 || seen[n] || this.owner[n] === id) continue;
        seen[n] = 1; stack.push(n);
      }
    }
    for (const c of g.cells) {
      if (seen[c] || this.owner[c] === id) continue;
      if (this.owner[c] >= 0 && (this.ally(this.players[this.owner[c]], p) || this.players[this.owner[c]].rooted)) continue;
      this.setOwner(c, id); gained.push(c);
    }
    this.events.push({ type: 'capture', id, cells: gained });
    for (const o of this.players) if (o.alive && o !== p && o.land <= 0 && !this.ally(o, p) && !this.harmless(p)) this.kill(o, p, 'swallowed');
  }

  kill(victim: Player, killer: Player, cause: Cause) {
    if (!victim.alive) return;
    const b = victim.boss;
    if (b && b.hearts > 1) {
      // A cut costs the Tyrant a heart and its trail, then it's untouchable for a moment.
      // Swallowing its whole base costs a heart too: it tears a new one out of your land somewhere else.
      b.hearts--;
      for (const c of victim.trail) if (this.trailOf[c] === victim.id) this.trailOf[c] = -1;
      victim.trail = []; victim.path = [];
      if (cause === 'swallowed') { const c = this.carveSpot(12, 2); if (c >= 0) this.plant(victim, c, 2); else this.setOwner(victim.cell, victim.id); }
      victim.shieldUntil = this.time + 3;
      if (victim.brain) victim.brain.state = 'return';
      this.events.push({ type: 'boss', what: 'hit', id: victim.id, by: killer.id, hearts: b.hearts });
      return;
    }
    victim.alive = false;
    for (const c of victim.trail) if (this.trailOf[c] === victim.id) this.trailOf[c] = -1;
    victim.trail = []; victim.path = [];
    const freed: number[] = [];
    for (const c of this.g.cells) if (this.owner[c] === victim.id) { this.setOwner(c, -1); freed.push(c); }
    if (killer !== victim && killer.alive && freed.length && this.beacons.length && this.holds(killer, 'blade')) {
      // The Blade beacon: the half of their land nearest the cut is yours.
      const far = (c: number) => Math.hypot(this.g.cx[c] - killer.x, this.g.cy[c] - killer.y);
      const won = freed.filter(c => this.trailOf[c] === -1).sort((a, b2) => far(a) - far(b2)).slice(0, Math.ceil(freed.length / 2));
      for (const c of won) this.setOwner(c, killer.id);
      this.events.push({ type: 'spoils', id: killer.id, cells: won });
    }
    victim.respawnAt = this.time + 2.5 + this.rng() * 2;
    if (killer !== victim) killer.kills++;
    if (b) {
      b.hearts = 0; victim.respawnAt = Infinity;
      this.bossPhase = this.bossPhase >= 3 ? 4 : 2;
      this.events.push({ type: 'boss', what: 'down', id: victim.id, by: killer.id, hearts: 0 });
    }
    this.events.push({ type: 'kill', killer: killer.id, victim: victim.id, cause });
    this.events.push({ type: 'death', id: victim.id, cells: freed, x: victim.x, y: victim.y });
  }

  pickups: Pickup[] = [];
  private pickupClock = 0;

  /** Keep a few power-ups lying on open ground, and hand them to whoever touches one. */
  stepPickups() {
    const g = this.g;
    const want = this.opts.pickupCap ?? Math.max(3, Math.round(this.players.length * 0.45));
    this.pickupClock -= 1 / 60;
    if (this.pickups.length < want && this.pickupClock <= 0) {
      this.pickupClock = 1.5;
      for (let t = 0; t < 20; t++) {
        const c = g.cells[Math.floor(this.rng() * g.cells.length)];
        if (this.owner[c] !== -1 || this.trailOf[c] !== -1) continue;
        if (this.pickups.some(k => Math.hypot(k.x - g.cx[c], k.y - g.cy[c]) < 6)) continue;
        const r = this.rng();
        this.pickups.push({ kind: r < 0.4 ? 'boost' : r < 0.7 ? 'guard' : 'burst', x: g.cx[c], y: g.cy[c], cell: c, born: this.time });
        break;
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      // Land that gets claimed under a power-up swallows it.
      if (this.owner[k.cell] !== -1 && this.time - k.born > 0.5) { this.pickups.splice(i, 1); continue; }
      for (const p of this.players) {
        if (!p.alive || Math.hypot(p.x - k.x, p.y - k.y) > 0.95) continue;
        this.pickups.splice(i, 1);
        this.applyPower(p, k.kind);
        this.events.push({ type: 'pickup', id: p.id, kind: k.kind, x: k.x, y: k.y });
        break;
      }
    }
  }

  applyPower(p: Player, kind: PowerKind) {
    if (kind === 'boost') p.boostUntil = this.time + POWER_TIME.boost;
    else if (kind === 'guard') p.shieldUntil = this.time + POWER_TIME.guard;
    else {
      // Burst: claim a small hexagon around you on the spot (never a teammate's land or anyone's trail).
      const gained: number[] = [];
      for (const c of disk(this.g, p.cell, 2)) {
        const o = this.owner[c];
        if (o === p.id || this.trailOf[c] !== -1 || (o >= 0 && this.ally(this.players[o], p))) continue;
        this.setOwner(c, p.id); gained.push(c);
      }
      if (p.trail.length && this.owner[p.cell] === p.id) this.capture(p); // a burst at the edge of home closes your loop
      else {
        this.events.push({ type: 'capture', id: p.id, cells: gained });
        for (const o of this.players) if (o.alive && o !== p && o.land <= 0 && !this.ally(o, p) && !this.harmless(p)) this.kill(o, p, 'swallowed');
      }
    }
  }

  /** Share of the map held by a team. */
  /** Does the human (with their team) own every hex on the map? */
  conquered(): boolean {
    const y = this.you;
    if (!y || !y.alive) return false;
    let n = 0;
    for (const p of this.players) if (p === y || this.ally(p, y)) n += p.land;
    return n >= this.total;
  }

  teamPct(team: number) { let n = 0; for (const p of this.players) if (p.team === team) n += p.land; return (n / this.total) * 100; }

  /** Living players sorted by land. */
  ranking(): Player[] {
    return this.players.filter(p => p.alive).sort((a, b) => b.land - a.land);
  }
}
