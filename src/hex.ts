// Pointy-top axial hex grid laid out as one big hexagon of radius R.
// Cells are stored in flat arrays of size (2R+1)^2; `valid` marks the cells inside the hexagon.
export const SQRT3 = Math.sqrt(3);

export interface Grid {
  R: number;
  W: number; // 2R+1
  size: number; // W*W
  valid: Uint8Array;
  cells: number[]; // list of valid indices
  boundary: number[]; // valid cells on the outer ring
  cx: Float32Array; // world x of each cell centre
  cy: Float32Array; // world y
  nbr: Int32Array; // 6 neighbours per cell, -1 when outside
}

export const DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export function makeGrid(R: number): Grid {
  const W = 2 * R + 1, size = W * W;
  const valid = new Uint8Array(size), cx = new Float32Array(size), cy = new Float32Array(size);
  const nbr = new Int32Array(size * 6).fill(-1);
  const cells: number[] = [], boundary: number[] = [];
  const ok = (q: number, r: number) => Math.abs(q) <= R && Math.abs(r) <= R && Math.abs(q + r) <= R;
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) {
    if (!ok(q, r)) continue;
    const i = (q + R) * W + (r + R);
    valid[i] = 1; cells.push(i);
    cx[i] = SQRT3 * (q + r / 2); cy[i] = 1.5 * r;
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === R) boundary.push(i);
    DIRS.forEach(([dq, dr], k) => { if (ok(q + dq, r + dr)) nbr[i * 6 + k] = (q + dq + R) * W + (r + dr + R); });
  }
  return { R, W, size, valid, cells, boundary, cx, cy, nbr };
}

export function qr(g: Grid, i: number): [number, number] {
  return [Math.floor(i / g.W) - g.R, (i % g.W) - g.R];
}

export function index(g: Grid, q: number, r: number): number {
  const R = g.R;
  if (Math.abs(q) > R || Math.abs(r) > R || Math.abs(q + r) > R) return -1;
  return (q + R) * g.W + (r + R);
}

/** World position to cell index (-1 when outside the map). */
export function cellAt(g: Grid, x: number, y: number): number {
  const fq = (SQRT3 / 3) * x - y / 3, fr = (2 / 3) * y, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr); const s = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return index(g, q, r);
}

export function hexDist(g: Grid, a: number, b: number): number {
  const [q1, r1] = qr(g, a), [q2, r2] = qr(g, b);
  return (Math.abs(q1 - q2) + Math.abs(r1 - r2) + Math.abs(q1 + r1 - q2 - r2)) / 2;
}

/** All valid cells within `rad` steps of `c`. */
export function disk(g: Grid, c: number, rad: number): number[] {
  const [q0, r0] = qr(g, c); const out: number[] = [];
  for (let dq = -rad; dq <= rad; dq++) for (let dr = Math.max(-rad, -dq - rad); dr <= Math.min(rad, -dq + rad); dr++) {
    const i = index(g, q0 + dq, r0 + dr); if (i >= 0) out.push(i);
  }
  return out;
}
