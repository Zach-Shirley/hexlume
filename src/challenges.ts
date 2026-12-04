// Daily challenges: three missions a day, the same for everyone on that date, picked from a seeded pool.
export type ChalKind = 'pct' | 'cuts' | 'loop' | 'pickups' | 'survive' | 'win';
export interface Chal { id: string; kind: ChalKind; goal: number; text: string }
/** What one game achieved. */
export interface RunStats { pct: number; cuts: number; loop: number; pickups: number; survive: number; win: boolean }

// Three tiers per kind: easy, medium, hard.
const POOL: Record<ChalKind, [number, string][]> = {
  pct: [[5, 'Light up 5% of the map in one game'], [12, 'Light up 12% of the map in one game'], [25, 'Light up 25% of the map in one game']],
  cuts: [[1, 'Cut a rival\'s trail'], [3, 'Cut 3 rivals in one game'], [6, 'Cut 6 rivals in one game']],
  loop: [[25, 'Claim 25 hexes with one loop'], [60, 'Claim 60 hexes with one loop'], [120, 'Claim 120 hexes with one loop']],
  pickups: [[1, 'Grab a power-up'], [3, 'Grab 3 power-ups in one game'], [6, 'Grab 6 power-ups in one game']],
  survive: [[45, 'Stay alive for 45 seconds'], [90, 'Stay alive for 90 seconds'], [180, 'Stay alive for 3 minutes']],
  win: [[1, 'Win a Blitz or Teams round'], [1, 'Win a Blitz or Teams round'], [1, 'Win a Blitz or Teams round']],
};
const KINDS = Object.keys(POOL) as ChalKind[];

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

/** Today's three missions: one easy, one medium, one hard, each a different kind. "win" is only ever the hard one. */
export function dailySet(day: string): Chal[] {
  const r = rng('hexlume:' + day);
  const left: ChalKind[] = KINDS.filter(k => k !== 'win');
  const out: Chal[] = [];
  for (let tier = 0; tier < 3; tier++) {
    const pool = tier === 2 && r() < 0.3 ? ['win' as ChalKind] : left;
    const k = pool[Math.floor(r() * pool.length)];
    if (k !== 'win') left.splice(left.indexOf(k), 1);
    const [goal, text] = POOL[k][tier];
    out.push({ id: `${day}:${k}:${tier}`, kind: k, goal, text });
  }
  return out;
}

export function value(c: Chal, s: RunStats): number {
  return c.kind === 'win' ? (s.win ? 1 : 0) : s[c.kind];
}

export function done(c: Chal, s: RunStats): boolean { return value(c, s) >= c.goal; }

/** "3/6" style progress text, or seconds for survive. */
export function progressText(c: Chal, best: number): string {
  if (c.kind === 'win') return best >= 1 ? 'Done' : 'Not yet';
  if (c.kind === 'pct') return `${Math.min(best, c.goal).toFixed(best >= 10 ? 0 : 1)}/${c.goal}%`;
  if (c.kind === 'survive') return `${Math.min(Math.floor(best), c.goal)}/${c.goal}s`;
  return `${Math.min(best, c.goal)}/${c.goal}`;
}
