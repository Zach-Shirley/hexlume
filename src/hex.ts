// Pointy-top axial hex grid laid out as one big hexagon of radius R.
// Maps can cut holes in it. Cells are stored in flat arrays of size (2R+1)^2; `valid` marks the cells inside the hexagon.
export const SQRT3 = Math.sqrt(3);

export interface Grid {
  R: number;
  W: number; // 2R+1
  size: number; // W*W
  valid: Uint8Array;
  cells: number[]; // list of valid indices
  boundary: number[]; // valid cells on the outer rim (where the capture flood starts)
  cx: Float32Array; // world x of each cell centre
  cy: Float32Array; // world y
  nbr: Int32Array; // 6 neighbours per cell, -1 when outside
}

export const DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export type MapId = 'hive' | 'crater' | 'petals' | 'rift' | 'atoll' | 'comb' | 'star' | 'swirl' | 'lanes' | 'fins';

export const MAPS: Record<MapId, { name: string; blurb: string }> = {
  hive: { name: 'Hive', blurb: 'One big open hex' },
  crater: { name: 'Crater', blurb: 'A hole in the middle' },
  petals: { name: 'Petals', blurb: 'Six pits to loop around' },
  rift: { name: 'Rift', blurb: 'Two halves, three bridges' },
  atoll: { name: 'Atoll', blurb: 'A ring, an island, three causeways' },
  comb: { name: 'Comb', blurb: 'Lots of little pits' },
  star: { name: 'Star', blurb: 'Six sharp points' },
  swirl: { name: 'Swirl', blurb: 'Three curling walls' },
  lanes: { name: 'Lanes', blurb: 'Three wide lanes, open at the ends' },
  fins: { name: 'Fins', blurb: 'Short walls jutting in from the rim' },
};

/** Which cells of the big hexagon a map keeps. */
function keep(map: MapId, R: number, q: number, r: number): boolean {
  const x = SQRT3 * (q + r / 2), y = 1.5 * r;
  const d = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  if (map === 'crater') return d >= Math.round(R * 0.22);
  if (map === 'petals') {
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 6 + (k * Math.PI) / 3, px = Math.cos(a) * R * 0.95, py = Math.sin(a) * R * 0.95;
      if (Math.hypot(x - px, y - py) < R * 0.2) return false;
    }
    return true;
  }
  if (map === 'atoll') {
    if (d >= Math.round(R * 0.62) || d <= Math.round(R * 0.2)) return true;
    const a = Math.atan2(y, x);
    return [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 - (2 * Math.PI) / 3].some(c => {
      const da = Math.atan2(Math.sin(a - c), Math.cos(a - c));
      return Math.abs(Math.hypot(x, y) * Math.sin(da)) < 1.8 && Math.abs(da) < Math.PI / 2;
    });
  }
  if (map === 'comb') {
    const sp = R * 0.42, rx = SQRT3 * sp, ry = 1.5 * sp; // pits on a wide hex lattice
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
      const px = (i + (j & 1) * 0.5) * rx * 0.58, py = j * ry * 0.67;
      const pd = Math.hypot(px, py);
      if (pd < 4 || pd > R * 1.3) continue;
      if (Math.hypot(x - px, y - py) < 2.7) return false;
    }
    return true;
  }
  if (map === 'star') {
    // Two overlapping triangles (a hexagram); the six tips are cut off by the big hexagon.
    const ri = R * 1.5 * 0.65;
    const inside = (rot: number) => [0, 1, 2].every(k => {
      const a = rot + (k * 2 * Math.PI) / 3;
      return x * Math.cos(a) + y * Math.sin(a) <= ri;
    });
    return inside(Math.PI / 2) || inside(-Math.PI / 2);
  }
  if (map === 'swirl') {
    // Three walls that curl out from near the middle; their ends stay open so everything connects.
    const rad = Math.hypot(x, y), ang = Math.atan2(y, x);
    if (rad < 5 || rad > R * 1.5 * 0.82) return true;
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + rad * 0.06;
      const da = Math.atan2(Math.sin(ang - a), Math.cos(ang - a));
      if (Math.abs(da) * rad < 1.9) return false;
    }
    return true;
  }
  if (map === 'lanes') {
    // Two long horizontal walls split the board into three lanes; both ends stay open.
    const span = R * SQRT3;
    return !([-R * 0.5, R * 0.5].some(wy => Math.abs(y - wy * 1.5 * 0.7) < 1.9) && Math.abs(x) < span * 0.62);
  }
  if (map === 'fins') {
    // Six short walls poke in from the rim and six tiny stubs sit nearer the middle; nothing closes off.
    const rad = Math.hypot(x, y), ang = Math.atan2(y, x), Rw = R * 1.5;
    const near = (a: number) => Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a))) * rad;
    for (let k = 0; k < 6; k++) {
      if (rad > Rw * 0.5 && rad < Rw * 0.88 && near(Math.PI / 6 + (k * Math.PI) / 3) < 1.6) return false;
      if (rad > 8 && rad < 15 && near((k * Math.PI) / 3) < 1.6) return false;
    }
    return true;
  }
  if (map === 'rift') {
    if (Math.abs(y) > 2.2) return true;
    const span = R * SQRT3; // three bridges: left, middle, right
    return [-span * 0.62, 0, span * 0.62].some(bx => Math.abs(x - bx) < 3.2);
  }
  return true;
}

export function makeGrid(R: number, map: MapId = 'hive'): Grid {
  const W = 2 * R + 1, size = W * W;
  const valid = new Uint8Array(size), cx = new Float32Array(size), cy = new Float32Array(size);
  const nbr = new Int32Array(size * 6).fill(-1);
  const cells: number[] = [], boundary: number[] = [];
  const ok = (q: number, r: number) => Math.abs(q) <= R && Math.abs(r) <= R && Math.abs(q + r) <= R && keep(map, R, q, r);
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) {
    if (!ok(q, r)) continue;
    const i = (q + R) * W + (r + R);
    valid[i] = 1; cells.push(i);
    cx[i] = SQRT3 * (q + r / 2); cy[i] = 1.5 * r;
    DIRS.forEach(([dq, dr], k) => { if (ok(q + dq, r + dr)) nbr[i * 6 + k] = (q + dq + R) * W + (r + dr + R); });
    // Cells on the outer rim seed the capture flood. Holes don't, so a loop around a pit claims the land around it.
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === R) boundary.push(i);
  }
  return { R, W, size, valid, cells, boundary, cx, cy, nbr };
}

export function qr(g: Grid, i: number): [number, number] {
  return [Math.floor(i / g.W) - g.R, (i % g.W) - g.R];
}

export function index(g: Grid, q: number, r: number): number {
  const R = g.R;
  if (Math.abs(q) > R || Math.abs(r) > R || Math.abs(q + r) > R) return -1;
  const i = (q + R) * g.W + (r + R);
  return g.valid[i] ? i : -1;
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
