// A stand-in for a strong human, used only by the balance probes (scripts/endgame.ts). It sees the whole board,
// plans each trip by testing candidate loops (straight chords across rival pockets, or out-and-back bulges) for how
// much they'd claim against how exposed they'd leave it, rides inside its own land to the start, and runs home the
// moment a rival could beat it back to its trail. It turns like the human does.
import type { Game, Player } from '../src/game';
import { cellAt } from '../src/hex';

export interface Expert { state: 'home' | 'go' | 'path' | 'back' | 'hunt'; path: number[]; start: number; prey: number; wait: number; plan: number }
export const makeExpert = (): Expert => ({ state: 'home', path: [], start: -1, prey: -1, wait: 0, plan: 0 });
export const tune = { margin: 4, maxOut: 26, hunt: true, greed: 1, huntRange: 24, risk: 0.75 };
const SPD = 6.4;

function nearestOwn(game: Game, p: Player, x: number, y: number, avoidTrail: boolean): [number, number] {
  const g = game.g; let best = -1, bd = Infinity;
  for (const c of g.cells) {
    if (game.owner[c] !== p.id) continue;
    const d = Math.hypot(g.cx[c] - x, g.cy[c] - y);
    if (d >= bd) continue;
    if (avoidTrail && crosses(game, p, g.cx[c], g.cy[c])) continue;
    bd = d; best = c;
  }
  return [best, bd];
}
function crosses(game: Game, p: Player, x: number, y: number): boolean {
  const d = Math.hypot(x - p.x, y - p.y), n = Math.ceil(d / 0.6), recent = new Set(p.trail.slice(-6));
  for (let i = 1; i < n; i++) {
    const c = cellAt(game.g, p.x + ((x - p.x) * i) / n, p.y + ((y - p.y) * i) / n);
    if (c >= 0 && game.trailOf[c] === p.id && !recent.has(c)) return true;
  }
  return false;
}
function foes(game: Game, p: Player) { return game.players.filter(o => o !== p && o.alive && !game.ally(o, p)); }
/** Travel a rival needs to touch our trail or us (harmless newcomers are given their grace time as head start). */
function danger(game: Game, p: Player, cells: number[]): number {
  const g = game.g; let best = Infinity;
  for (const o of foes(game, p)) {
    let d = Math.hypot(o.x - p.x, o.y - p.y);
    for (const c of cells) d = Math.min(d, Math.hypot(o.x - g.cx[c], o.y - g.cy[c]));
    best = Math.min(best, d / (o.speedMul || 1) + (game.harmless(o) ? 4 : 0));
  }
  return best;
}
/** Cells along a straight run, until it leaves the map. */
function ray(game: Game, x: number, y: number, h: number, len: number): number[] {
  const out: number[] = [];
  for (let s = 0.5; s <= len; s += 0.5) { const c = cellAt(game.g, x + Math.cos(h) * s, y + Math.sin(h) * s); if (c < 0) break; if (out[out.length - 1] !== c) out.push(c); }
  return out;
}
/** How many cells would closing this trail claim? (Trail plus what it encloses, like Game.capture.) */
function gain(game: Game, p: Player, trail: number[]): number {
  const g = game.g, id = p.id, mine = new Uint8Array(g.size);
  for (const c of g.cells) if (game.owner[c] === id) mine[c] = 1;
  let n = 0; for (const c of trail) if (!mine[c]) { mine[c] = 1; n++; }
  const seen = new Uint8Array(g.size), st: number[] = [];
  for (const b of g.boundary) if (!mine[b]) { seen[b] = 1; st.push(b); }
  while (st.length) { const c = st.pop()!; for (let k = 0; k < 6; k++) { const m = g.nbr[c * 6 + k]; if (m < 0 || seen[m] || mine[m]) continue; seen[m] = 1; st.push(m); } }
  for (const c of g.cells) if (!seen[c] && !mine[c]) n++;
  return n;
}

/** Choose the next trip: a start cell on our border and the trail to draw from it. */
function plan(game: Game, p: Player, e: Expert) {
  const g = game.g, own = (c: number) => game.owner[c] === p.id;
  const border = g.cells.filter(c => own(c) && [0, 1, 2, 3, 4, 5].some(k => { const m = g.nbr[c * 6 + k]; return m >= 0 && !own(m); }));
  let best = -Infinity; e.path = []; e.start = -1;
  const fs = foes(game, p);
  for (let t = 0; t < 70 && border.length; t++) {
    const s = border[Math.floor(Math.random() * border.length)];
    const ride = Math.hypot(g.cx[s] - p.x, g.cy[s] - p.y);
    for (let k = 0; k < 6; k++) {
      const h = (k * Math.PI) / 3 + Math.random() * 0.5, run = ray(game, g.cx[s], g.cy[s], h, tune.maxOut);
      let i = 0; while (i < run.length && own(run[i])) i++;
      if (i >= run.length || i > 2) continue;
      // A chord: straight across until we're home again. Otherwise an out-and-back bulge.
      let j = i; while (j < run.length && !own(run[j])) j++;
      let trail: number[];
      if (j < run.length) trail = run.slice(i, j);
      else {
        const depth = 3 + Math.random() * 9, side = Math.random() < 0.5 ? 1 : -1, out = run.slice(i, i + Math.round(depth));
        if (!out.length) continue;
        const e1 = out[out.length - 1], w = 3 + Math.random() * 8, across = ray(game, g.cx[e1], g.cy[e1], h + side * Math.PI / 2, w).slice(1);
        if (!across.length) continue;
        const e2 = across[across.length - 1], back = ray(game, g.cx[e2], g.cy[e2], h + Math.PI, depth + 2).slice(1);
        let m = 0; while (m < back.length && !own(back[m])) m++;
        if (m >= back.length) continue;
        trail = [...out, ...across, ...back.slice(0, m)];
      }
      if (trail.length < 2) continue;
      // Exposure: how long the trail is out, against how close the rivals are to it.
      let near = Infinity;
      for (const o of fs) for (const c of trail) near = Math.min(near, Math.hypot(o.x - g.cx[c], o.y - g.cy[c]) + (game.harmless(o) ? 4 : 0) - ride);
      const exposure = trail.length * 1.5;
      if (near < exposure * tune.risk + tune.margin) continue;
      const score = gain(game, p, trail) * tune.greed / (exposure + ride * 0.4 + 6) + Math.random() * 0.05;
      if (score > best) { best = score; e.path = trail; e.start = s; }
    }
  }
}

function safe(game: Game, p: Player, want: number): number {
  const recent = new Set(p.trail.slice(-8));
  for (let k = 0; k < 13; k++) {
    const h = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.26;
    let ok = true;
    for (let s = 1; s <= 6 && ok; s++) { const c = cellAt(game.g, p.x + Math.cos(h) * s * 0.7, p.y + Math.sin(h) * s * 0.7); if (c >= 0 && game.trailOf[c] === p.id && !recent.has(c)) ok = false; }
    if (ok) return h;
  }
  return want;
}
const toward = (game: Game, p: Player, c: number) => Math.atan2(game.g.cy[c] - p.y, game.g.cx[c] - p.x);

export function expertThink(game: Game, p: Player, e: Expert, dt: number) {
  think(game, p, e, dt);
  if (p.target !== null) p.target = safe(game, p, p.target);
}
function think(game: Game, p: Player, e: Expert, dt: number) {
  const g = game.g, home = game.owner[p.cell] === p.id;
  e.wait -= dt; e.plan -= dt;
  if (p.trail.length && e.state !== 'back') {
    const [, hd] = nearestOwn(game, p, p.x, p.y, true);
    if (game.shieldLeft(p) < hd / SPD + 0.5 && danger(game, p, p.trail) < hd + tune.margin) e.state = 'back';
  }
  if (e.state === 'back') {
    if (!p.trail.length) { e.state = 'home'; return; }
    let [c] = nearestOwn(game, p, p.x, p.y, true);
    if (c < 0) [c] = nearestOwn(game, p, p.x, p.y, false);
    if (c >= 0) p.target = toward(game, p, c);
    return;
  }
  if (tune.hunt && e.wait <= 0 && p.trail.length < 6) {
    e.wait = 0.15;
    let prey = -1, pd = tune.huntRange;
    for (const o of foes(game, p)) {
      if (o.trail.length < 2 || game.shielded(o)) continue;
      const [, oh] = nearestOwn(game, o, o.x, o.y, false);
      for (const c of o.trail) { if (game.trailOf[c] !== o.id) continue; const d = Math.hypot(g.cx[c] - p.x, g.cy[c] - p.y); if (d < pd && (game.owner[c] === p.id || d < oh * 1.25 + 2)) { pd = d; prey = c; } }
    }
    if (prey >= 0) { e.state = 'hunt'; e.prey = prey; }
  }
  if (e.state === 'hunt') {
    if (game.trailOf[e.prey] < 0 || game.trailOf[e.prey] === p.id || p.trail.length > 10) e.state = p.trail.length ? 'back' : 'home';
    else { p.target = toward(game, p, e.prey); return; }
  }
  if (e.state === 'home') {
    if (e.plan <= 0 || e.start < 0 || !game.owner[e.start] === undefined) { plan(game, p, e); e.plan = 0.5; }
    if (e.start < 0) { const [c] = nearestOwn(game, p, p.x, p.y, false); if (c >= 0 && !home) p.target = toward(game, p, c); return; }
    p.target = toward(game, p, e.start);
    if (Math.hypot(g.cx[e.start] - p.x, g.cy[e.start] - p.y) < 0.9 || (!home && p.trail.length)) e.state = 'path';
    return;
  }
  if (e.state === 'path') {
    while (e.path.length && (Math.hypot(g.cx[e.path[0]] - p.x, g.cy[e.path[0]] - p.y) < 1.1 || game.trailOf[e.path[0]] === p.id)) e.path.shift();
    if (home && !p.trail.length && e.path.length && game.owner[e.path[0]] === p.id) e.path = [];
    if (!e.path.length) { e.state = p.trail.length ? 'back' : 'home'; return; }
    p.target = toward(game, p, e.path[0]);
  }
}
