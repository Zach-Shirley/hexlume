// The slow-changing part of the picture (map edge, empty cells, claimed land) is painted once into square tiles.
// Each frame only copies the visible tiles to the screen; a tile is repainted when a cell on it changes hands.
import type { Game } from './game';

const SIZE = 512; // tile size in canvas pixels
const KEEP = 90; // most tiles held in memory (about 1 MB each)
const PAD = 2; // how far (world units) a cell's glow reaches past its centre

interface Tile { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; dirty: boolean; used: number; done?: boolean }

// Corner k of a unit hex; the side facing neighbour direction k runs between two of them.
const COS: number[] = [], SIN: number[] = [];
for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; COS.push(Math.cos(a)); SIN.push(Math.sin(a)); }
const SIDE: [number, number][] = [[5, 0], [4, 5], [3, 4], [2, 3], [1, 2], [0, 1]]; // E, NE, NW, W, SW, SE (DIRS in hex.ts)

export class LandTiles {
  private tiles = new Map<string, Tile>();
  private seen: Int16Array; // the owners the tiles were painted with
  private px = 0; // canvas pixels per world unit the tiles are painted at
  private tick = 0;

  constructor(private game: Game) { this.seen = game.owner.slice(); }

  private hex(path: CanvasRenderingContext2D, c: number, r: number) {
    const x = this.game.g.cx[c], y = this.game.g.cy[c];
    path.moveTo(x + COS[0] * r, y + SIN[0] * r);
    for (let k = 1; k < 6; k++) path.lineTo(x + COS[k] * r, y + SIN[k] * r);
    path.closePath();
  }

  /** Draw the land onto `ctx` (in canvas pixels). (ox, oy) is where the world's origin lands; `s` is canvas pixels per world unit. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, bake: number, W: number, H: number) {
    const { g, owner } = this.game;
    if (bake !== this.px) { this.px = bake; this.tiles.clear(); }
    const T = SIZE / bake; // tile size in world units
    for (const c of g.cells) {
      if (owner[c] === this.seen[c]) continue;
      this.seen[c] = owner[c];
      const x0 = Math.floor((g.cx[c] - PAD) / T), x1 = Math.floor((g.cx[c] + PAD) / T), y0 = Math.floor((g.cy[c] - PAD) / T), y1 = Math.floor((g.cy[c] + PAD) / T);
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const t = this.tiles.get(i + ',' + j); if (t) t.dirty = true; }
    }
    this.tick++;
    let budget = 2; // repaints allowed this frame, so a burst of captures never causes a hitch
    const reachX = g.R * Math.sqrt(3) + PAD, reachY = g.R * 1.5 + PAD;
    const i0 = Math.max(Math.floor(-ox / s / T), Math.floor(-reachX / T)), i1 = Math.min(Math.floor((W - ox) / s / T), Math.floor(reachX / T));
    const j0 = Math.max(Math.floor(-oy / s / T), Math.floor(-reachY / T)), j1 = Math.min(Math.floor((H - oy) / s / T), Math.floor(reachY / T));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const key = i + ',' + j;
      let t = this.tiles.get(key);
      if (!t) {
        let canvas: HTMLCanvasElement | null = null;
        if (this.tiles.size >= KEEP) {
          let old = '', when = this.tick;
          for (const [k, v] of this.tiles) if (v.used < when) { when = v.used; old = k; }
          if (old) { canvas = this.tiles.get(old)!.canvas; this.tiles.delete(old); }
        }
        if (!canvas) { canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE; }
        t = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })!, dirty: true, used: 0 };
        this.tiles.set(key, t);
      }
      t.used = this.tick;
      if (t.dirty && (!t.done || budget-- > 0)) { this.paint(t, i, j, T); t.done = true; }
      // Whole-pixel edges, shared with the next tile, so no seams show.
      const x = Math.round(ox + i * T * s), y = Math.round(oy + j * T * s);
      ctx.drawImage(t.canvas, x, y, Math.round(ox + (i + 1) * T * s) - x, Math.round(oy + (j + 1) * T * s) - y);
    }
  }

  private paint(t: Tile, i: number, j: number, T: number) {
    t.dirty = false;
    const { g, owner, players } = this.game, ctx = t.ctx, px = this.px;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.setTransform(px, 0, 0, px, -i * SIZE, -j * SIZE);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const minX = i * T - PAD, maxX = (i + 1) * T + PAD, minY = j * T - PAD, maxY = (j + 1) * T + PAD;
    const groups = new Map<number, number[]>(), cells: number[] = [];
    for (const c of g.cells) {
      if (g.cx[c] < minX || g.cx[c] > maxX || g.cy[c] < minY || g.cy[c] > maxY) continue;
      cells.push(c);
      const o = owner[c]; let a = groups.get(o); if (!a) groups.set(o, a = []); a.push(c);
    }
    /** The sides of `list` whose neighbour passes `test`, pushed out to radius r. */
    const sides = (list: number[], r: number, test: (n: number) => boolean) => {
      ctx.beginPath();
      for (const c of list) for (let k = 0; k < 6; k++) {
        if (!test(g.nbr[c * 6 + k])) continue;
        const [a, b] = SIDE[k];
        ctx.moveTo(g.cx[c] + COS[a] * r, g.cy[c] + SIN[a] * r); ctx.lineTo(g.cx[c] + COS[b] * r, g.cy[c] + SIN[b] * r);
      }
    };
    const stroke = (style: string, w: number) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.stroke(); };
    const fill = (style: string, list: number[], r: number) => { ctx.fillStyle = style; for (const c of list) { ctx.beginPath(); this.hex(ctx, c, r); ctx.fill(); } };
    // World edge glow: every side of a cell that faces the void (outer rim or a pit)
    sides(cells, 1.08, n => n < 0);
    stroke('rgba(255,60,90,0.13)', 1.2); stroke('rgba(255,90,120,0.6)', 0.14);
    // Same owner order on every tile, so a border shared by two players matches across the join.
    for (const [o, list] of [...groups].sort((a, b) => a[0] - b[0])) {
      if (o < 0) { fill('rgba(160,140,210,0.055)', list, 0.86); continue; }
      const hue = players[o].hue;
      fill(`hsl(${hue} 60% 25%)`, list, 0.99); fill(`hsl(${hue} 75% 39%)`, list, 0.72);
      sides(list, 1, n => n < 0 || owner[n] !== o);
      stroke(`hsla(${hue} 100% 60% / 0.22)`, 0.55); stroke(`hsl(${hue} 100% 68%)`, 0.13);
    }
  }
}
