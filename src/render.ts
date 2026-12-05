// Canvas drawing: the hex field, glowing land, trails, players and particles.
import type { Game, Player } from './game';
import { SQRT3 } from './hex';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; hue: number; size: number; light: number }

export class Renderer {
  ctx: CanvasRenderingContext2D;
  w = 0; h = 0; dpr = 1;
  camX = 0; camY = 0; scale = 24; zoom = 1;
  particles: Particle[] = [];
  flash: Float32Array;
  shake = 0;
  waves: { x: number; y: number; r: number; hue: number; t: number }[] = [];
  danger = 0; // 0..1, red edge pulse when a rival is near your trail
  threats: number[] = []; // rivals closing on your trail: marked on screen, or by an edge arrow when off screen
  pointAt: number | null = null; // a player to point a gold guide arrow at (training)
  mini: HTMLCanvasElement; miniCtx: CanvasRenderingContext2D; miniAt = -1;
  hex: Path2D;
  prev = new Map<number, [number, number]>();

  constructor(public canvas: HTMLCanvasElement, public game: Game) {
    this.ctx = canvas.getContext('2d')!;
    this.flash = new Float32Array(game.g.size).fill(-99);
    this.mini = document.createElement('canvas');
    this.mini.width = this.mini.height = 160;
    this.miniCtx = this.mini.getContext('2d')!;
    this.hex = new Path2D();
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 6 + (k * Math.PI) / 3;
      const x = Math.cos(a), y = Math.sin(a);
      k ? this.hex.lineTo(x, y) : this.hex.moveTo(x, y);
    }
    this.hex.closePath();
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
    this.scale = Math.max(15, Math.min(34, Math.min(this.w, this.h) / 21));
  }

  /** Screen position of a world point. */
  toScreen(x: number, y: number): [number, number] {
    const s = this.scale * this.zoom;
    return [(x - this.camX) * s + this.w / 2, (y - this.camY) * s + this.h / 2];
  }

  burst(x: number, y: number, hue: number, n: number, speed = 3, light = 65) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
      const max = 0.5 + Math.random() * 0.7;
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, hue, size: 0.08 + Math.random() * 0.14, light });
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }

  onCapture(cells: number[], hue: number, now: number, x?: number, y?: number) {
    const g = this.game.g;
    for (const c of cells) this.flash[c] = now;
    if (x !== undefined && y !== undefined && cells.length > 4) this.waves.push({ x, y: y!, r: Math.min(14, 2 + Math.sqrt(cells.length) * 1.1), hue, t: now });
    const n = Math.min(cells.length, 40);
    for (let i = 0; i < n; i++) {
      const c = cells[Math.floor(Math.random() * cells.length)];
      this.particles.push({ x: g.cx[c], y: g.cy[c], vx: (Math.random() - 0.5) * 0.6, vy: -0.8 - Math.random() * 1.2, life: 1, max: 1, hue, size: 0.1 + Math.random() * 0.1, light: 75 });
    }
  }

  draw(now: number, dt: number, focus: Player | null, alpha: number) {
    const { ctx, game } = this; const g = game.g;
    // Interpolated player positions.
    const pos = new Map<number, [number, number]>();
    for (const p of game.players) {
      const pr = this.prev.get(p.id);
      pos.set(p.id, pr && Math.hypot(pr[0] - p.x, pr[1] - p.y) < 2 ? [pr[0] + (p.x - pr[0]) * alpha, pr[1] + (p.y - pr[1]) * alpha] : [p.x, p.y]);
    }
    if (focus) {
      const [fx, fy] = pos.get(focus.id)!;
      const k = 1 - Math.exp(-dt * 8);
      this.camX += (fx - this.camX) * k; this.camY += (fy - this.camY) * k;
    }
    const s = this.scale * this.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Background
    const bg = ctx.createRadialGradient(this.w / 2, this.h / 2, 0, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    bg.addColorStop(0, '#120c18'); bg.addColorStop(1, '#050408');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, this.w, this.h);

    let sx = 0, sy = 0;
    if (this.shake > 0) { sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake; this.shake = Math.max(0, this.shake - dt * 40); }
    ctx.setTransform(this.dpr * s, 0, 0, this.dpr * s, this.dpr * (this.w / 2 - this.camX * s + sx), this.dpr * (this.h / 2 - this.camY * s + sy));

    const halfW = this.w / 2 / s + 2, halfH = this.h / 2 / s + 2;
    const minX = this.camX - halfW, maxX = this.camX + halfW, minY = this.camY - halfH, maxY = this.camY + halfH;
    const vis: number[] = [];
    for (const c of g.cells) {
      const x = g.cx[c], y = g.cy[c];
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      vis.push(c);
    }

    // World edge glow: every side of a cell that faces the void (outer rim or a pit)
    const voidEdge = new Path2D();
    for (const c of vis) for (let k = 0; k < 6; k++) {
      if (g.nbr[c * 6 + k] >= 0) continue;
      const a = dirAngle(k), c1 = a - Math.PI / 6, c2 = a + Math.PI / 6;
      voidEdge.moveTo(g.cx[c] + Math.cos(c1) * 1.08, g.cy[c] + Math.sin(c1) * 1.08);
      voidEdge.lineTo(g.cx[c] + Math.cos(c2) * 1.08, g.cy[c] + Math.sin(c2) * 1.08);
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,60,90,0.13)'; ctx.lineWidth = 1.2; ctx.stroke(voidEdge);
    ctx.strokeStyle = 'rgba(255,90,120,0.6)'; ctx.lineWidth = 0.14; ctx.stroke(voidEdge);

    // Neutral cells
    ctx.fillStyle = 'rgba(160,140,210,0.055)';
    ctx.beginPath();
    const hexAt = (path: CanvasRenderingContext2D | Path2D, c: number, r: number) => {
      const x = g.cx[c], y = g.cy[c];
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 6 + (k * Math.PI) / 3;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        k ? path.lineTo(px, py) : path.moveTo(px, py);
      }
      path.closePath();
    };
    for (const c of vis) if (game.owner[c] < 0 && game.trailOf[c] < 0) hexAt(ctx, c, 0.86);
    ctx.fill();

    // Land, grouped by owner
    const groups = new Map<number, number[]>();
    for (const c of vis) { const o = game.owner[c]; if (o >= 0) { let a = groups.get(o); if (!a) groups.set(o, a = []); a.push(c); } }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const [o, cells] of groups) {
      const p = game.players[o];
      ctx.fillStyle = `hsl(${p.hue} 60% 25%)`;
      ctx.beginPath(); for (const c of cells) hexAt(ctx, c, 0.99); ctx.fill();
      ctx.fillStyle = `hsl(${p.hue} 75% 39%)`;
      ctx.beginPath(); for (const c of cells) hexAt(ctx, c, 0.72); ctx.fill();
      // Freshly captured cells shimmer
      ctx.fillStyle = `hsla(${p.hue} 100% 80% / 0.5)`;
      ctx.beginPath(); let any = false;
      for (const c of cells) { const t = now - this.flash[c]; if (t < 0.6) { hexAt(ctx, c, 0.9 * (1 - t / 0.6) + 0.1); any = true; } }
      if (any) ctx.fill();
      // Border edges
      const edge = new Path2D();
      for (const c of cells) {
        for (let k = 0; k < 6; k++) {
          const n = g.nbr[c * 6 + k];
          if (n >= 0 && game.owner[n] === o) continue;
          // neighbour direction k → edge between corners
          const a = dirAngle(k);
          const c1 = a - Math.PI / 6, c2 = a + Math.PI / 6;
          edge.moveTo(g.cx[c] + Math.cos(c1), g.cy[c] + Math.sin(c1));
          edge.lineTo(g.cx[c] + Math.cos(c2), g.cy[c] + Math.sin(c2));
        }
      }
      ctx.strokeStyle = `hsla(${p.hue} 100% 60% / 0.22)`; ctx.lineWidth = 0.55; ctx.stroke(edge);
      ctx.strokeStyle = `hsl(${p.hue} 100% 68%)`; ctx.lineWidth = 0.13; ctx.stroke(edge);
    }

    // Trails
    const pulse = 0.5 + 0.5 * Math.sin(now * 8);
    for (const p of game.players) {
      if (!p.alive || !p.trail.length) continue;
      ctx.fillStyle = `hsla(${p.hue} 90% 55% / ${0.18 + pulse * 0.08})`;
      ctx.beginPath(); for (const c of p.trail) hexAt(ctx, c, 0.86); ctx.fill();
      const path = new Path2D();
      const pts = p.path;
      if (pts.length >= 2) { path.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]); }
      else path.moveTo(g.cx[p.trail[0]], g.cy[p.trail[0]]);
      const [hx, hy] = pos.get(p.id)!;
      path.lineTo(hx, hy);
      ctx.strokeStyle = `hsla(${p.hue} 100% 60% / 0.25)`; ctx.lineWidth = 0.7; ctx.stroke(path);
      ctx.strokeStyle = `hsl(${p.hue} 100% 75%)`; ctx.lineWidth = 0.18; ctx.stroke(path);
    }

    // Capture shockwaves
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]; const t = (now - w.t) / 0.7;
      if (t >= 1 || t < 0) { this.waves.splice(i, 1); continue; }
      ctx.strokeStyle = `hsla(${w.hue} 100% 75% / ${(1 - t) * 0.8})`; ctx.lineWidth = 0.25 * (1 - t) + 0.05;
      ctx.beginPath(); ctx.arc(w.x, w.y, 1 + t * w.r, 0, Math.PI * 2); ctx.stroke();
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life -= dt; if (q.life <= 0) { this.particles.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.96; q.vy *= 0.96;
      const a = q.life / q.max;
      ctx.fillStyle = `hsla(${q.hue} 100% ${q.light}% / ${a})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
    }

    // Power-ups: a floating token per kind
    for (const k of game.pickups) {
      if (k.x < minX || k.x > maxX || k.y < minY || k.y > maxY) continue;
      drawPickup(ctx, k.kind, k.x, k.y + Math.sin(now * 3 + k.x) * 0.12, now, Math.min(1, (game.time - k.born) / 0.4));
    }

    // Players
    for (const p of game.players) {
      if (!p.alive) continue;
      const [x, y] = pos.get(p.id)!;
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const born = Math.min(1, (now - (this.bornSeen.get(p.id) ?? now)) / 0.4);
      const r = 0.62 * (0.4 + 0.6 * born);
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
      glow.addColorStop(0, `hsla(${p.hue} 100% 65% / 0.55)`); glow.addColorStop(1, `hsla(${p.hue} 100% 50% / 0)`);
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, Math.PI * 2); ctx.fill();
      if (game.boosted(p)) {
        // Speed streaks behind a boosted orb
        ctx.strokeStyle = `hsla(${p.hue} 100% 80% / 0.5)`; ctx.lineWidth = 0.09;
        for (let s = -1; s <= 1; s++) {
          const ox = Math.cos(p.heading + Math.PI / 2) * s * 0.35, oy = Math.sin(p.heading + Math.PI / 2) * s * 0.35;
          ctx.beginPath(); ctx.moveTo(x - Math.cos(p.heading) * 0.8 + ox, y - Math.sin(p.heading) * 0.8 + oy);
          ctx.lineTo(x - Math.cos(p.heading) * (1.8 + Math.random() * 0.6) + ox, y - Math.sin(p.heading) * (1.8 + Math.random() * 0.6) + oy); ctx.stroke();
        }
      }
      drawOrb(ctx, p.skin, p.hue, x, y, r, now, p.heading);
      // Heading chevron
      const hx = x + Math.cos(p.heading) * r * 1.45, hy = y + Math.sin(p.heading) * r * 1.45;
      ctx.fillStyle = `hsl(${p.hue} 100% 88%)`;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(x + Math.cos(p.heading + 0.5) * r * 1.08, y + Math.sin(p.heading + 0.5) * r * 1.08);
      ctx.lineTo(x + Math.cos(p.heading - 0.5) * r * 1.08, y + Math.sin(p.heading - 0.5) * r * 1.08);
      ctx.closePath(); ctx.fill();
      if (game.shielded(p)) {
        const left = (game.opts.shield ?? 0) - (game.time - p.bornAt);
        const blink = left < 2 ? (Math.sin(now * 20) > 0 ? 1 : 0.2) : 1;
        ctx.strokeStyle = `hsla(${p.hue} 100% 85% / ${0.55 * blink})`; ctx.lineWidth = 0.1;
        ctx.setLineDash([0.35, 0.25]); ctx.lineDashOffset = -now * 1.5;
        ctx.beginPath(); ctx.arc(x, y, r + 0.55, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (p === game.you) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 0.08;
        ctx.beginPath(); ctx.arc(x, y, r + 0.18 + pulse * 0.05, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // Names (screen space so text stays crisp)
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.font = `600 ${Math.round(Math.max(11, s * 0.5))}px system-ui, -apple-system, Segoe UI, sans-serif`;
    for (const p of game.players) {
      if (!p.alive) continue;
      const [x, y] = pos.get(p.id)!;
      const [px, py] = this.toScreen(x, y);
      if (px < -50 || px > this.w + 50 || py < -50 || py > this.h + 50) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(p.name, px + sx + 1, py + sy - s * 0.95 + 1);
      ctx.fillStyle = p === game.you ? '#fff' : `hsl(${p.hue} 100% 86%)`;
      ctx.fillText(p.name, px + sx, py + sy - s * 0.95);
    }
    // Vignette
    const vg = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, this.w, this.h);
    for (const id of this.threats) this.marker(pos.get(id), now, 355, true, sx, sy);
    if (this.pointAt !== null && game.players[this.pointAt]?.alive) this.marker(pos.get(this.pointAt), now, 48, false, sx, sy);
    if (this.danger > 0.01) {
      const a = this.danger * (0.35 + 0.25 * Math.sin(now * 14));
      const dg = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.72);
      dg.addColorStop(0, 'rgba(255,30,60,0)'); dg.addColorStop(1, `rgba(255,30,60,${a})`);
      ctx.fillStyle = dg; ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  /** On screen: a pulsing ring round the player's head. Off screen: an arrow on the screen edge pointing at them. */
  private marker(at: [number, number] | undefined, now: number, hue: number, alarm: boolean, sx: number, sy: number) {
    if (!at) return;
    const { ctx } = this, s = this.scale * this.zoom;
    const [px, py] = this.toScreen(at[0], at[1]);
    const pad = 34, cx = this.w / 2, cy = this.h / 2;
    const col = (a: number) => `hsla(${hue} 100% ${alarm ? 62 : 66}% / ${a})`;
    const pulse = 0.5 + 0.5 * Math.sin(now * (alarm ? 12 : 5));
    if (px > pad && px < this.w - pad && py > pad && py < this.h - pad) {
      ctx.strokeStyle = col(0.6 + 0.4 * pulse); ctx.lineWidth = alarm ? 4 : 3;
      ctx.beginPath(); ctx.arc(px + sx, py + sy, s * (1.05 + 0.2 * pulse), 0, Math.PI * 2); ctx.stroke();
      if (alarm) { ctx.fillStyle = col(0.95); ctx.font = `900 ${Math.round(s * 1.05)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', px + sx + s * 1.25, py + sy - s * 1.0); }
      return;
    }
    const dx = px - cx, dy = py - cy, a = Math.atan2(dy, dx);
    const k = Math.min((cx - pad) / Math.max(1e-6, Math.abs(dx)), (cy - pad) / Math.max(1e-6, Math.abs(dy)));
    const ex = cx + dx * k, ey = cy + dy * k, r = 13 + 3 * pulse;
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
    ctx.shadowColor = col(0.9); ctx.shadowBlur = 14;
    ctx.fillStyle = col(0.9);
    ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, r * 0.75); ctx.lineTo(-r * 0.35, 0); ctx.lineTo(-r * 0.7, -r * 0.75); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  bornSeen = new Map<number, number>();
  trackBirths(now: number) {
    for (const p of this.game.players) {
      const key = p.bornAt;
      if (p.alive && this.bornKey.get(p.id) !== key) { this.bornKey.set(p.id, key); this.bornSeen.set(p.id, now); }
    }
  }
  bornKey = new Map<number, number>();

  savePrev() { for (const p of this.game.players) this.prev.set(p.id, [p.x, p.y]); }

  drawMini(now: number, target: HTMLCanvasElement, focus: Player | null) {
    const g = this.game.g, game = this.game;
    if (now - this.miniAt > 0.25) {
      this.miniAt = now;
      const m = this.miniCtx, W = this.mini.width;
      m.clearRect(0, 0, W, W);
      const k = W / ((g.R + 1) * SQRT3 * 2);
      m.fillStyle = 'rgba(170,150,220,0.14)';
      for (const c of g.cells) m.fillRect(W / 2 + g.cx[c] * k - 1.3, W / 2 + g.cy[c] * k - 1.3, 2.6, 2.6);
      for (const c of g.cells) {
        const o = game.owner[c], t = game.trailOf[c];
        if (o < 0 && t < 0) continue;
        const p = game.players[o >= 0 ? o : t];
        m.fillStyle = o >= 0 ? `hsl(${p.hue} 80% ${p === game.you ? 62 : 45}%)` : `hsla(${p.hue} 100% 75% / 0.8)`;
        m.fillRect(W / 2 + g.cx[c] * k - 1.3, W / 2 + g.cy[c] * k - 1.3, 2.6, 2.6);
      }
    }
    const t = target.getContext('2d')!;
    const S = target.width;
    t.clearRect(0, 0, S, S);
    t.save();
    t.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; const x = S / 2 + Math.cos(a) * S * 0.49, y = S / 2 + Math.sin(a) * S * 0.49; i ? t.lineTo(x, y) : t.moveTo(x, y); }
    t.closePath();
    t.fillStyle = 'rgba(10,6,14,0.75)'; t.fill();
    t.strokeStyle = 'rgba(255,90,120,0.45)'; t.lineWidth = 1.5; t.stroke();
    t.clip();
    t.drawImage(this.mini, 0, 0, S, S);
    if (focus && focus.alive) {
      const k = S / ((g.R + 1) * SQRT3 * 2);
      t.fillStyle = '#fff';
      t.beginPath(); t.arc(S / 2 + focus.x * k, S / 2 + focus.y * k, 3, 0, Math.PI * 2); t.fill();
    }
    t.restore();
  }
}

/** Angle from a cell centre toward neighbour direction k (matches DIRS in hex.ts). */
function dirAngle(k: number): number {
  // DIRS: [1,0] E, [1,-1] NE, [0,-1] NW, [-1,0] W, [-1,1] SW, [0,1] SE
  return [0, -Math.PI / 3, -2 * Math.PI / 3, Math.PI, 2 * Math.PI / 3, Math.PI / 3][k];
}

export const SKINS = [
  { name: 'Glow', unlock: 0 },
  { name: 'Halo', unlock: 0 },
  { name: 'Star', unlock: 8 },
  { name: 'Gem', unlock: 15 },
  { name: 'Orbit', unlock: 25 },
  { name: 'Comet', unlock: 999 }, // unlocked by daily challenges, not by share
];

/** Draw an orb body in one of the skin styles. */
export function drawOrb(ctx: CanvasRenderingContext2D, skin: number, hue: number, x: number, y: number, r: number, now: number, heading = 0) {
  const body = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  body.addColorStop(0, `hsl(${hue} 100% 92%)`); body.addColorStop(0.45, `hsl(${hue} 95% 62%)`); body.addColorStop(1, `hsl(${hue} 80% 38%)`);
  if (skin === 1) { // Halo: dark core, bright rim
    ctx.fillStyle = `hsl(${hue} 60% 14%)`; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `hsl(${hue} 100% 72%)`; ctx.lineWidth = r * 0.32; ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `hsl(${hue} 100% 92%)`; ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (skin === 2) { // Star: a spinning five-point star
    ctx.fillStyle = body; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = now * 1.5 + (i * Math.PI) / 5 - Math.PI / 2, rr = i % 2 ? r * 0.55 : r * 1.15;
      i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
    return;
  }
  if (skin === 3) { // Gem: faceted hexagon that faces where it's going
    const pts: [number, number][] = [];
    for (let k = 0; k < 6; k++) { const a = heading + (k * Math.PI) / 3; pts.push([x + Math.cos(a) * r * 1.08, y + Math.sin(a) * r * 1.08]); }
    for (let k = 0; k < 6; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % 6];
      ctx.fillStyle = `hsl(${hue} 90% ${42 + ((k * 37) % 5) * 9}%)`;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ax, ay); ctx.lineTo(bx, by); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = `hsla(${hue} 100% 95% / 0.8)`; ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.18, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (skin === 5) { // Comet: a bright head with a flickering tail streaming behind it
    const bx = -Math.cos(heading), by = -Math.sin(heading), px = -by, py = bx, L = r * 2.3, w = Math.sin(now * 11) * r * 0.12;
    const tail = ctx.createLinearGradient(x, y, x + bx * L, y + by * L);
    tail.addColorStop(0, `hsla(${hue} 100% 72% / 0.95)`); tail.addColorStop(1, `hsla(${hue + 35} 100% 60% / 0)`);
    ctx.fillStyle = tail; ctx.beginPath();
    ctx.moveTo(x + px * r * 0.95, y + py * r * 0.95);
    ctx.quadraticCurveTo(x + bx * L * 0.5 + px * (r * 0.75 + w), y + by * L * 0.5 + py * (r * 0.75 + w), x + bx * L, y + by * L);
    ctx.quadraticCurveTo(x + bx * L * 0.5 - px * (r * 0.75 - w), y + by * L * 0.5 - py * (r * 0.75 - w), x - px * r * 0.95, y - py * r * 0.95);
    ctx.closePath(); ctx.fill();
    for (let k = 0; k < 3; k++) {
      const t = (now * 1.7 + k / 3) % 1, sx = x + bx * L * t + px * Math.sin(now * 5 + k * 2) * r * 0.4 * (1 - t), sy = y + by * L * t + py * Math.sin(now * 5 + k * 2) * r * 0.4 * (1 - t);
      ctx.fillStyle = `hsla(${hue + 30} 100% 88% / ${1 - t})`; ctx.beginPath(); ctx.arc(sx, sy, r * 0.13 * (1 - t * 0.5), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = body; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (skin === 5) { ctx.fillStyle = `hsl(${hue} 100% 96%)`; ctx.beginPath(); ctx.arc(x - r * 0.15 * Math.cos(heading) * -1, y - r * 0.15 * Math.sin(heading) * -1, r * 0.38, 0, Math.PI * 2); ctx.fill(); }
  if (skin === 4) { // Orbit: two little moons
    for (let k = 0; k < 2; k++) {
      const a = now * 3 + k * Math.PI;
      ctx.fillStyle = `hsl(${hue + 40} 100% 85%)`;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 0.9, r * 0.22, 0, Math.PI * 2); ctx.fill();
    }
  }
}

export const POWER_LOOK = {
  boost: { hue: 48, label: 'Boost' },
  guard: { hue: 190, label: 'Guard' },
  burst: { hue: 300, label: 'Burst' },
} as const;

/** A glowing hex token with a symbol: bolt (boost), shield ring (guard), star burst (burst). */
export function drawPickup(ctx: CanvasRenderingContext2D, kind: keyof typeof POWER_LOOK, x: number, y: number, now: number, grow = 1) {
  const hue = POWER_LOOK[kind].hue, r = 0.62 * grow;
  const gl = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
  gl.addColorStop(0, `hsla(${hue} 100% 60% / 0.45)`); gl.addColorStop(1, `hsla(${hue} 100% 50% / 0)`);
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  for (let k = 0; k < 6; k++) { const a = now * 0.8 + (k * Math.PI) / 3; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 70% 18%)`; ctx.fill();
  ctx.strokeStyle = `hsl(${hue} 100% 65%)`; ctx.lineWidth = 0.09; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = `hsl(${hue} 100% 82%)`; ctx.strokeStyle = `hsl(${hue} 100% 82%)`;
  const s = r * 0.62;
  if (kind === 'boost') {
    ctx.beginPath();
    ctx.moveTo(x + s * 0.15, y - s); ctx.lineTo(x - s * 0.55, y + s * 0.12); ctx.lineTo(x - s * 0.02, y + s * 0.12);
    ctx.lineTo(x - s * 0.2, y + s); ctx.lineTo(x + s * 0.55, y - s * 0.15); ctx.lineTo(x + s * 0.02, y - s * 0.15); ctx.closePath(); ctx.fill();
  } else if (kind === 'guard') {
    ctx.lineWidth = 0.1; ctx.setLineDash([0.18, 0.12]);
    ctx.beginPath(); ctx.arc(x, y, s * 0.85, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, s * 0.35, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.beginPath();
    for (let i = 0; i < 12; i++) { const a = -now * 1.2 + (i * Math.PI) / 6, rr = i % 2 ? s * 0.4 : s; i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }
}
