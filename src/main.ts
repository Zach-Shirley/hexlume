import './style.css';
import { Game, BotSpec, Player, Cause, BEACONS } from './game';
import type { Personality } from './bot';
import { Renderer, SKINS, drawOrb, POWER_LOOK, BEACON_LOOK } from './render';
import { MAPS, MapId, makeGrid, cellAt } from './hex';
import * as audio from './audio';
import { ACHS, PRISM_AT } from './achievements';
import { Chal, RunStats, dailySet, dayKey, done as chalDone, value as chalValue, progressText } from './challenges';

type Mode = 'chill' | 'classic' | 'frenzy';
type Kind = 'endless' | 'blitz' | 'teams';
type Diff = 'easy' | 'normal' | 'hard' | 'expert';
type Size = 'normal' | 'big';
// Difficulty scales the arena's bot settings.
const DIFFS: Record<Diff, { label: string; speed: number; think: number; hunt: number; grace: number; caution: number }> = {
  easy: { label: 'Easy', speed: 0.92, think: 1.4, hunt: 0.4, grace: 1.4, caution: 1.3 },
  normal: { label: 'Normal', speed: 1, think: 1, hunt: 1, grace: 1, caution: 1 },
  hard: { label: 'Hard', speed: 1.06, think: 0.7, hunt: 1.6, grace: 0.6, caution: 0.8 },
  expert: { label: 'Expert', speed: 1.1, think: 0.5, hunt: 2, grace: 0.45, caution: 0.7 },
};
const HEARTS: Record<Diff, number> = { easy: -1, normal: 0, hard: 1, expert: 2 }; // extra Tyrant hearts
const BIG = { radius: 1.35, bots: 1.5 }; // a Big map is this much wider, with this many more bots
const BLITZ_SECS = 180;
interface End { boss: { at: number; again: number; hearts: number; speed: number }; revolt: { at: number; budget: number; floor: number } }
const MODES: Record<Mode, { label: string; radius: number; mix: [Personality, number][]; speed: number; think: number; huntYou: number; grace: number; shield: number; end?: End }> = {
  chill: { label: 'Chill', radius: 28, mix: [['timid', 3], ['builder', 3], ['hunter', 1], ['reckless', 1]], speed: 0.9, think: 0.17, huntYou: 0.25, grace: 20, shield: 15 },
  classic: { label: 'Classic', radius: 31, mix: [['timid', 3], ['builder', 3], ['hunter', 3], ['reckless', 2]], speed: 0.96, think: 0.12, huntYou: 0.6, grace: 14, shield: 10,
    end: { boss: { at: 45, again: 85, hearts: 2, speed: 1 }, revolt: { at: 85, budget: 6, floor: 3 } } },
  frenzy: { label: 'Frenzy', radius: 34, mix: [['timid', 3], ['builder', 4], ['hunter', 5], ['reckless', 3]], speed: 1, think: 0.09, huntYou: 1, grace: 8, shield: 6,
    end: { boss: { at: 35, again: 75, hearts: 3, speed: 1.02 }, revolt: { at: 75, budget: 12, floor: 5 } } },
};
const NAMES = ['Zappy', 'Nova', 'Pixel', 'Comet', 'Blitz', 'Echo', 'Mochi', 'Rocket', 'Glimmer', 'Juno', 'Orbit', 'Ziggy', 'Flare', 'Sprocket', 'Kiwi', 'Volt', 'Nimbus', 'Dash', 'Luna', 'Taco', 'Boop', 'Quasar', 'Fizz', 'Ember', 'Wisp', 'Turbo', 'Pebble', 'Halo', 'Sparky', 'Noodle', 'Pogo', 'Astro'];
const HUES = [350, 18, 42, 80, 140, 172, 196, 220, 255, 280, 305, 328];
const YOUR_HUES = [350, 196, 140, 42, 280, 18];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');

// ---------- saved settings ----------
interface Rec { n: string; p: number; m: Mode; k: Kind; map: MapId; d: string; df?: Diff }
interface Save { size: Size; ach: string[]; tyrants: number; diff: Diff; powerups: boolean; records: Rec[]; name: string; hue: number; mode: Mode; kind: Kind; map: MapId; skin: number; best: Record<string, number>; blitzWins: number; music: boolean; sfx: boolean; seenHow: boolean; seenBeacon?: boolean; trained: boolean; daily: { day: string; best: Record<string, number>; done: string[] }; chals: number }
const KEY = 'hexlume.v1';
const save: Save = { size: 'normal', ach: [], tyrants: 0, diff: 'normal', powerups: true, records: [], name: '', hue: 350, mode: 'classic', kind: 'endless', map: 'hive', skin: 0, best: {}, blitzWins: 0, music: true, sfx: true, seenHow: false, trained: false, daily: { day: '', best: {}, done: [] }, chals: 0 };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fresh save */ }
// Older saves have none of these yet.
if (!Array.isArray(save.ach)) save.ach = [];
if (save.size !== 'big') save.size = 'normal';
if (!DIFFS[save.diff]) save.diff = 'normal';
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode */ } };
audio.setMusic(save.music); audio.setSfx(save.sfx);

// ---------- game setup ----------
function shuffle<T>(a: T[]): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const HUE_NAMES: [number, string][] = [[15, 'Red'], [40, 'Orange'], [65, 'Gold'], [100, 'Lime'], [160, 'Green'], [185, 'Teal'], [215, 'Sky'], [250, 'Blue'], [285, 'Violet'], [330, 'Pink'], [361, 'Red']];
const hueName = (h: number) => HUE_NAMES.find(([lim]) => ((h % 360) + 360) % 360 < lim)![1];
const teamHues = (h: number) => [h, (h + 120) % 360, (h + 240) % 360];
const TEAMS = 3;

/** The arena's bots, scaled up on a Big map. */
const mix = (mode: Mode): [Personality, number][] => MODES[mode].mix.map(([k, n]) => [k, save.size === 'big' ? Math.ceil(n * BIG.bots) : n]);
const radius = (mode: Mode) => Math.round(MODES[mode].radius * (save.size === 'big' ? BIG.radius : 1));
function makeBots(mode: Mode, avoidHue: number | null, teams = false): { bots: BotSpec[]; spare: BotSpec[] } {
  const m = MODES[mode];
  if (teams && avoidHue !== null) {
    const th = teamHues(avoidHue);
    const kinds: Personality[] = shuffle(mix(mode).flatMap(([k, n]) => Array(n).fill(k)));
    const names = shuffle(NAMES.slice());
    const bots = kinds.map((personality, i) => {
      const team = (i + 1) % TEAMS, slot = Math.floor(i / TEAMS);
      return { name: names[i], hue: th[team] + [8, -8, 16, -16, 4, -4][slot % 6], personality, team };
    });
    return { bots, spare: names.slice(kinds.length, kinds.length + 10).map((name, i) => ({ name, hue: 0, personality: kinds[i % kinds.length] })) };
  }
  const kinds: Personality[] = shuffle(mix(mode).flatMap(([k, n]) => Array(n).fill(k)));
  const names = shuffle(NAMES.slice());
  const hues = shuffle(HUES.filter(h => avoidHue === null || Math.abs(((h - avoidHue + 540) % 360) - 180) > 22));
  const spec = (i: number): BotSpec => ({ name: names[i % names.length], hue: hues[i % hues.length] + (Math.floor(i / hues.length) * 11), personality: kinds[i % kinds.length] });
  const bots = kinds.map((_, i) => spec(i));
  const spare = Array.from({ length: 10 }, (_, i) => ({ ...spec(kinds.length + i), personality: kinds[i % kinds.length] }));
  return { bots, spare };
}

function newGame(mode: Mode, withPlayer: boolean): Game {
  const m = MODES[mode];
  const teams = withPlayer && kind === 'teams';
  const D = DIFFS[save.diff] ?? DIFFS.normal;
  const { bots, spare } = makeBots(mode, withPlayer ? save.hue : null, teams);
  const end = withPlayer && kind === 'endless' ? m.end : undefined;
  const g = new Game({
    radius: radius(mode), map: save.map, bots, powerups: save.powerups, beacons: save.powerups,
    boss: end && { ...end.boss, hearts: Math.max(1, end.boss.hearts + HEARTS[save.diff]) }, revolt: end?.revolt,
    botSpeed: m.speed * D.speed, botThink: m.think * D.think, huntYou: Math.min(1, m.huntYou * D.hunt),
    youGrace: m.grace * D.grace, shield: Math.round(m.shield * D.grace) + (withPlayer && !save.seenHow ? 10 : 0), caution: D.caution,
    player: withPlayer ? { name: save.name.trim() || 'You', hue: save.hue, skin: save.skin, team: teams ? 0 : -1 } : null,
  });
  g.setSpareNames(spare);
  return g;
}

let game = newGame('classic', false);
let renderer = new Renderer(canvas, game);
type State = 'menu' | 'play' | 'paused' | 'over';
let state: State = 'menu';
let mode: Mode = save.mode;
let spectate: Player | null = null;
let runStart = 0, runBest = 0, runOver = false, deathAt = 0, topToastShown = false, milestones = new Set<number>();
let kind: Kind = save.kind, blitzEnd = 0, respawnAt = -1, deaths = 0, slowmo = 0;
let killTimes: number[] = [];
let lastTick = 0, lastDangerSfx = -9;
// One revive per Endless run: the game freezes on the pop and offers it.
let reviveUsed = false, reviveAt = -1, reviveOffer = false, reviveCells: number[] = [], reviveCause = '', reviveLeft = 0;
let won = false; // owns the whole map: the game stops and celebrates
let runLoop = 0, runPickups = 0, lifeStart = 0, runSurvive = 0, runDone: Chal[] = [], runAch: string[] = [], tyrantKills = 0;

// ---------- training: a guided first game ----------
interface TStep { text: string; sub: () => string; enter?: () => void; done: () => boolean }
let training: { step: number; captured: boolean; picked: boolean; cut: boolean; dummy: number; stepAt: number } | null = null;
const coarse = () => window.matchMedia?.('(pointer: coarse)').matches;
const TRAIN_PCT = 6;
function placeBoost() {
  const you = game.you!, g = game.g;
  for (const d of [6, 5, 7, 4, 8]) for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, Math.PI]) {
    const a = you.heading + turn, c = makeCellNear(you.x + Math.cos(a) * d, you.y + Math.sin(a) * d);
    if (c < 0 || game.owner[c] !== -1 || game.trailOf[c] !== -1) continue;
    game.pickups = [{ kind: 'boost', x: g.cx[c], y: g.cy[c], cell: c, born: game.time }];
    return;
  }
}
function makeCellNear(x: number, y: number) { return cellAt(game.g, x, y); }
const STEPS: TStep[] = [
  { text: 'Steer out of your land', sub: () => coarse() ? 'Drag anywhere on the screen like a joystick.' : 'Point with your mouse, or use the arrow keys / W A S D.', done: () => !!game.you && game.you.target !== null && game.you.trail.length >= 4 }, // target stays null until the player steers
  { text: 'Curve back home to close the loop', sub: () => 'Everything inside your loop lights up in your colour.', enter: () => { training!.captured = false; }, done: () => training!.captured },
  { text: `Grow to ${TRAIN_PCT}% of the map`, sub: () => 'Bigger loops claim more land, but your trail is out longer.', done: () => !!game.you && game.pct(game.you) >= TRAIN_PCT },
  { text: 'Grab the ⚡ power-up', sub: () => 'Boost makes you faster for 4 seconds.', enter: () => { training!.picked = false; placeBoost(); }, done: () => training!.picked },
  { text: 'Cut Dummy\'s trail!', sub: () => 'Follow the gold arrow and touch the line Dummy draws while it\'s away from home.', enter: () => { training!.cut = false; renderer.pointAt = training!.dummy; }, done: () => training!.cut },
];
function startTraining() {
  audio.unlock();
  if (save.music) audio.startMusic();
  runId++;
  training = { step: 0, captured: false, picked: false, cut: false, dummy: 1, stepAt: 0 };
  game = new Game({
    radius: 18, map: 'hive', powerups: true, pickupCap: 0, respawn: true,
    bots: [{ name: 'Dummy', hue: (save.hue + 180) % 360, personality: 'reckless' }],
    botSpeed: 0.55, botThink: 0.2, huntYou: 0, youGrace: 1e9, shield: 1e9, caution: 1,
    player: { name: save.name.trim() || 'You', hue: save.hue, skin: save.skin },
  });
  setRenderer(game);
  renderer.camX = game.you!.x; renderer.camY = game.you!.y; renderer.zoom = 1;
  spectate = null; state = 'play'; runStart = game.time; runBest = 0; runOver = false;
  topToastShown = true; milestones = new Set([10, 25, 50, 75]);
  respawnAt = -1; deaths = 0; killTimes = []; slowmo = 0; lifeStart = game.time;
  keyHeading = null; game.you!.target = null;
  $('timer').hidden = true; $('respawn').hidden = true;
  $('hud').hidden = false; $('feed').innerHTML = ''; document.body.classList.add('training');
  show(null); paintCoach();
}
function paintCoach() {
  const c = $('coach');
  if (!training || state === 'menu') { c.hidden = true; return; }
  const st = STEPS[training.step];
  c.hidden = false;
  $('coach-step').textContent = `${training.step + 1}/${STEPS.length}`;
  $('coach-text').textContent = st.text;
  $('coach-sub').textContent = st.sub();
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}
function stepTraining() {
  if (!training || state !== 'play' || !game.you?.alive) return;
  const t = training, st = STEPS[t.step];
  if (t.step === 3 && !t.picked && !game.pickups.length) placeBoost(); // swallowed or stolen: put another one down
  if (!st.done() || game.time - t.stepAt < 0.6) return;
  audio.sfxStep(); toast('✓ Nice!', 140);
  t.step++; t.stepAt = game.time;
  if (t.step >= STEPS.length) { finishTraining(); return; }
  STEPS[t.step].enter?.();
  paintCoach();
}
function finishTraining() {
  save.trained = true; persist();
  renderer.pointAt = null; state = 'over';
  $('coach').hidden = true;
  show('trained');
}

// ---------- the first real game: a short guide that never stops play ----------
let guide: { list: TStep[]; step: number; at: number } | null = null;
let looped = false, beaconGot = false;
const GUIDE: TStep[] = [
  STEPS[0],
  { ...STEPS[1], enter: () => { looped = false; }, done: () => looped },
  { text: 'Fly over a beacon, then get home', sub: () => 'It glows. A round badge points the way.', done: () => beaconGot },
  { text: 'Touch a rival\'s trail to pop them', sub: () => 'And don\'t let them touch yours!', done: () => !!guide && game.time - guide.at > 6 },
];
function startGuide() {
  guide = null; looped = beaconGot = false;
  const list = !save.seenHow ? GUIDE.filter((_, i) => i !== 2 || game.beacons.length) : !save.seenBeacon && game.beacons.length ? [GUIDE[2]] : [];
  if (list.length) guide = { list, step: 0, at: game.time };
  game.learning = !!guide && !save.seenHow;
  document.body.classList.toggle('guided', !!guide);
  paintGuide();
}
function endGuide() { if (!guide) return; guide = null; $('coach').hidden = true; document.body.classList.remove('guided'); }
function paintGuide() {
  const c = $('coach');
  if (!guide) { c.hidden = true; return; }
  const st = guide.list[guide.step];
  c.hidden = false;
  $('coach-step').textContent = guide.list.length > 1 ? `${guide.step + 1}/${guide.list.length}` : '✦';
  $('coach-text').textContent = st.text; $('coach-sub').textContent = st.sub();
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}
function stepGuide() {
  if (guide) $('coach').hidden = !game.you?.alive; // no hints over the revive card
  if (!guide || state !== 'play' || !game.you?.alive) return;
  const st = guide.list[guide.step];
  if (st === GUIDE[2] && game.time - guide.at > 45) beaconGot = true; // they've had the hint; don't leave it up all game
  if (!st.done() || game.time - guide.at < 0.6) return;
  if (st === GUIDE[1]) { save.seenHow = true; persist(); game.learning = false; }
  if (st === GUIDE[2]) { save.seenBeacon = true; persist(); }
  audio.sfxStep(); guide.step++; guide.at = game.time;
  if (guide.step >= guide.list.length) { endGuide(); return; }
  guide.list[guide.step].enter?.(); paintGuide();
}
function endTraining() { endGuide(); training = null; renderer.pointAt = null; $('coach').hidden = true; document.body.classList.remove('training'); }

const bestKey = () => (kind === 'endless' ? mode : `${mode}-${kind}`) + (save.diff === 'normal' ? '' : `-${save.diff}`) + (save.size === 'big' ? '-big' : '');
const timed = () => !training && kind !== 'endless';
const KIND_LABEL: Record<Kind, string> = { endless: 'Endless', blitz: 'Blitz 3:00', teams: 'Teams 3:00' };
const bestAny = () => Math.max(0, ...Object.values(save.best));
const COMET = 5, COMET_CHALS = 6, CROWN = 6, SUN = 7, PRISM = 8;
const has = (id: string) => save.ach.includes(id);
const skinOpen = (i: number) => i === COMET ? save.chals >= COMET_CHALS : i === CROWN ? has('tyrant') : i === SUN ? has('conquer') : i === PRISM ? save.ach.length >= PRISM_AT
  : bestAny() >= SKINS[i].unlock || (i === 4 && save.blitzWins > 0);
const skinLock = (i: number) => i === CROWN ? 'Defeat the Tyrant yourself to unlock the Crown.' : i === SUN ? 'Own every hex of a map to unlock the Sun.'
  : i === PRISM ? `Earn ${PRISM_AT} achievements to unlock Prism (${save.ach.length}/${PRISM_AT} so far).` : i === COMET ? `Complete ${COMET_CHALS} daily challenges to unlock Comet (${Math.min(save.chals, COMET_CHALS)}/${COMET_CHALS} so far).` : i === 4 ? `Reach ${SKINS[i].unlock}% in any game, or win a Blitz round.` : `Reach ${SKINS[i].unlock}% of the map in any game to unlock ${SKINS[i].name}.`;

// ---------- daily challenges ----------
let today: Chal[] = [];
function ensureDay() {
  const d = dayKey();
  if (save.daily?.day !== d) save.daily = { day: d, best: {}, done: [] };
  if (!today.length || !today[0].id.startsWith(d + ':')) today = dailySet(d);
}
/** Record a game's stats against today's missions; returns the ones it just completed. */
function creditChallenges(s: RunStats): Chal[] {
  ensureDay();
  const fresh: Chal[] = [];
  for (const c of today) {
    save.daily.best[c.id] = Math.max(save.daily.best[c.id] || 0, chalValue(c, s));
    if (!save.daily.done.includes(c.id) && chalDone(c, s)) { save.daily.done.push(c.id); save.chals = (save.chals || 0) + 1; fresh.push(c); }
  }
  if (fresh.length) persist();
  return fresh;
}
function paintDaily() {
  ensureDay();
  const n = save.daily.done.length;
  $('daily').innerHTML = `<div class="dh"><span>Today's challenges</span><span>${n}/3${save.chals ? ` · ${save.chals} total` : ''}</span></div>` +
    today.map(c => { const ok = save.daily.done.includes(c.id); return `<div class="dc${ok ? ' ok' : ''}"><span class="ck">${ok ? '✓' : '◇'}</span><span class="tx">${c.text}</span><span class="pg">${ok ? '' : progressText(c, save.daily.best[c.id] || 0)}</span></div>`; }).join('') +
    (save.chals < COMET_CHALS ? `<div class="dn">Finish ${COMET_CHALS - save.chals} more to unlock the Comet orb.</div>` : '');
}

// ---------- achievements ----------
function award(id: string) {
  if (training || has(id) || !ACHS.some(a => a.id === id)) return;
  const a = ACHS.find(x => x.id === id)!;
  save.ach.push(id); persist(); runAch.push(a.name);
  toast(`🏅 ${a.name}${a.reward ? ` · ${a.reward} unlocked!` : ''}`, 48); audio.sfxChallenge();
  feed(`🏅 Achievement: <b>${a.name}</b>. ${a.text}.`);
  if (save.ach.length === PRISM_AT) feed('✨ Prism orb unlocked!');
}
function paintGoals() {
  $('goals-sum').textContent = `${save.ach.length} of ${ACHS.length} · ${save.tyrants || 0} Tyrant${save.tyrants === 1 ? '' : 's'} beaten`;
  $('goals-list').innerHTML = ACHS.map(a => `<li class="${has(a.id) ? 'ok' : ''}"><span class="ck">${has(a.id) ? '🏅' : '◇'}</span><span class="tx"><b>${a.name}</b>${a.text}</span>${a.reward ? `<span class="rw">${a.reward}</span>` : ''}</li>`).join('') +
    `<li class="${save.ach.length >= PRISM_AT ? 'ok' : ''}"><span class="ck">✨</span><span class="tx"><b>Collector</b>Earn any ${PRISM_AT} achievements</span><span class="rw">Prism orb</span></li>`;
}
$('goals-btn').addEventListener('click', () => { audio.sfxClick(); paintGoals(); show('goals'); });
$('goals-close').addEventListener('click', () => { audio.sfxClick(); show('menu'); });

function setRenderer(g: Game) {
  const r = new Renderer(canvas, g);
  r.camX = renderer.camX; r.camY = renderer.camY;
  renderer = r;
}

// ---------- menu ----------
const nameInput = $<HTMLInputElement>('name');
nameInput.value = save.name;
nameInput.addEventListener('input', () => { save.name = nameInput.value; persist(); });
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') { nameInput.blur(); start(); } e.stopPropagation(); });

const swatches = $('swatches');
for (const h of YOUR_HUES) {
  const b = document.createElement('button');
  b.type = 'button'; b.style.background = `radial-gradient(circle at 35% 35%, hsl(${h} 100% 85%), hsl(${h} 90% 55%))`; b.style.color = `hsl(${h} 100% 60%)`;
  b.setAttribute('aria-label', `Colour ${h}`); b.dataset.hue = String(h);
  b.addEventListener('click', () => { save.hue = h; persist(); audio.sfxClick(); paintMenu(); });
  swatches.appendChild(b);
}
document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.addEventListener('click', () => {
  mode = b.dataset.mode as Mode; save.mode = mode; persist(); audio.sfxClick(); paintMenu();
}));
document.querySelectorAll<HTMLButtonElement>('#diffs button').forEach(b => b.addEventListener('click', () => {
  save.diff = b.dataset.diff as Diff; persist(); audio.sfxClick(); paintMenu();
}));
document.querySelectorAll<HTMLButtonElement>('#sizes button').forEach(b => b.addEventListener('click', () => {
  save.size = b.dataset.size as Size; persist(); audio.sfxClick(); paintMenu();
  if (state === 'menu') { game = newGame(mode, false); setRenderer(game); spectate = null; }
}));
document.querySelectorAll<HTMLButtonElement>('#powers button').forEach(b => b.addEventListener('click', () => {
  save.powerups = b.dataset.power === 'on'; persist(); audio.sfxClick(); paintMenu();
}));
let recFilter = 'all';
document.querySelectorAll<HTMLButtonElement>('#rec-filter button').forEach(b => b.addEventListener('click', () => {
  recFilter = b.dataset.f!; audio.sfxClick(); showRecords(recordsBack);
}));
document.querySelectorAll<HTMLButtonElement>('#kinds button').forEach(b => b.addEventListener('click', () => {
  kind = b.dataset.kind as Kind; save.kind = kind; persist(); audio.sfxClick(); paintMenu();
}));
const mapsEl = $('maps');
for (const id of Object.keys(MAPS) as MapId[]) {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.map = id; b.title = MAPS[id].blurb;
  const cv = document.createElement('canvas'); cv.width = cv.height = 108;
  const g = makeGrid(20, id), x = cv.getContext('2d')!, k = 108 / (21 * Math.sqrt(3) * 2);
  x.fillStyle = 'rgba(255,110,140,0.75)';
  for (const c of g.cells) { x.beginPath(); x.arc(54 + g.cx[c] * k, 54 + g.cy[c] * k, 1.6, 0, Math.PI * 2); x.fill(); }
  b.append(cv, MAPS[id].name);
  b.addEventListener('click', () => {
    save.map = id; persist(); audio.sfxClick(); paintMenu();
    if (state === 'menu') { game = newGame(mode, false); setRenderer(game); spectate = null; }
  });
  mapsEl.appendChild(b);
}
const skinsEl = $('skins');
SKINS.forEach((sk, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.skin = String(i);
  const cv = document.createElement('canvas'); cv.width = cv.height = 80;
  b.append(cv, sk.name);
  b.addEventListener('click', () => {
    if (!skinOpen(i)) { audio.sfxClick(); $('skin-hint').textContent = `🔒 ${skinLock(i)}`; return; }
    save.skin = i; persist(); audio.sfxClick(); paintMenu();
  });
  skinsEl.appendChild(b);
});
function paintSkins(t: number) {
  skinsEl.querySelectorAll('canvas').forEach((cv, i) => {
    const x = cv.getContext('2d')!; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 80, 80);
    if (i === COMET) { x.setTransform(19, 0, 0, 19, 50, 30); drawOrb(x, i, save.hue, 0, 0, 0.85, t, -Math.PI / 4); return; }
    x.setTransform(22, 0, 0, 22, 40, 40);
    drawOrb(x, i, save.hue, 0, 0, 0.9, t, -Math.PI / 2);
  });
}
let lastRec: Rec | null = null;
function showRecords(back: string) {
  const list = $('records-list');
  const recs = (save.records || []).filter(r => recFilter === 'all' || r.k === recFilter).slice(0, 10);
  document.querySelectorAll<HTMLButtonElement>('#rec-filter button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === recFilter)));
  $('rec-hint').textContent = recFilter === 'all' ? 'Your 10 best games on this device' : `Your best ${recFilter === 'endless' ? 'Endless' : recFilter === 'blitz' ? 'Blitz' : 'Teams'} games`;
  list.innerHTML = recs.length ? recs.map((r, i) => `<li class="${r === lastRec ? 'new' : ''}"><span class="rk">${i + 1}</span><span class="nm">${esc(r.n)}</span><span class="pc">${fmtPct(r.p)}%</span><span class="dt">${MODES[r.m]?.label ?? ''} · ${(KIND_LABEL[r.k] ?? '').replace(' 3:00', '')}${r.k === 'teams' ? ' (your own share)' : ''} · ${MAPS[r.map]?.name ?? ''}${r.df && r.df !== 'normal' ? ` · ${DIFFS[r.df].label}` : ''} · ${new Date(r.d).toLocaleDateString()}</span></li>`).join('')
    : `<li class="empty" style="display:block">${recFilter === 'all' ? 'No games yet. Go light up the map!' : 'No games in this mode yet.'}</li>`;
  recordsBack = back; show('records');
}
let recordsBack = 'menu';
$('records-btn').addEventListener('click', () => { audio.sfxClick(); showRecords('menu'); });
$('over-records').addEventListener('click', () => { audio.sfxClick(); showRecords('over'); });
$('records-close').addEventListener('click', () => { audio.sfxClick(); show(recordsBack); });
$('setup-btn').addEventListener('click', () => { audio.sfxClick(); paintMenu(); show('setup'); });
$('setup-done').addEventListener('click', () => { audio.sfxClick(); show('menu'); });

function fmtPct(v: number) { return v >= 10 ? v.toFixed(1) : v.toFixed(2); }
function paintMenu() {
  swatches.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.hue! === save.hue)));
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  document.querySelectorAll<HTMLButtonElement>('#kinds button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
  mapsEl.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.map === save.map)));
  if (!skinOpen(save.skin)) save.skin = 0;
  skinsEl.querySelectorAll<HTMLButtonElement>('button').forEach((b, i) => {
    b.setAttribute('aria-pressed', String(i === save.skin)); b.classList.toggle('locked', !skinOpen(i));
    b.lastChild!.textContent = (skinOpen(i) ? '' : '🔒 ') + SKINS[i].name;
    b.title = skinOpen(i) ? SKINS[i].name : `Locked: ${skinLock(i)}`;
  });
  paintSkins(performance.now() / 1000);
  if (!$('skin-hint').textContent) $('skin-hint').textContent = SKINS.some((_, i) => !skinOpen(i)) ? 'Tap a 🔒 style to see how to unlock it.' : '';
  document.querySelectorAll<HTMLButtonElement>('#diffs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.diff === save.diff)));
  document.querySelectorAll<HTMLButtonElement>('#sizes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.size === save.size)));
  document.querySelectorAll<HTMLButtonElement>('#modes small').forEach((s, i) => { const m = (['chill', 'classic', 'frenzy'] as Mode[])[i]; s.textContent = `${mix(m).reduce((a, [, n]) => a + n, 0)} bots`; });
  $('goals-btn').textContent = `🏅 Goals ${save.ach.length}/${ACHS.length}`;
  document.querySelectorAll<HTMLButtonElement>('#powers button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.power === 'on') === save.powerups)));
  $('setup-sum').textContent = `${MODES[mode].label} · ${save.size === 'big' ? 'Big ' : ''}${MAPS[save.map].name} · ${KIND_LABEL[kind]}${save.diff !== 'normal' ? ` · ${DIFFS[save.diff].label}` : ''}${save.powerups ? '' : ' · No power-ups'}`;
  const best = save.best[bestKey()];
  const sfx = kind === 'blitz' ? ' Blitz' : kind === 'teams' ? ' Teams' : '';
  $('best').textContent = best ? `Best in ${MODES[mode].label}${sfx}: ${fmtPct(best)}%${kind === 'teams' ? ' team share' : ' of the map'}` : kind === 'blitz' ? 'Own the most land when the clock hits zero.' : kind === 'teams' ? 'Team up and paint the map in your colour.' : 'Light up as much of the map as you can.';
  paintDaily();
  for (const id of ['music-btn', 'music-btn2']) { $(id).setAttribute('aria-pressed', String(save.music)); $(id).textContent = save.music ? '♪ Music: On' : '♪ Music: Off'; }
  for (const id of ['sfx-btn', 'sfx-btn2']) { $(id).setAttribute('aria-pressed', String(save.sfx)); $(id).textContent = save.sfx ? '🔊 Sound: On' : '🔇 Sound: Off'; }
}
paintMenu();

const toggleMusic = () => { save.music = !save.music; persist(); audio.setMusic(save.music); if (save.music) audio.startMusic(); paintMenu(); };
const toggleSfx = () => { save.sfx = !save.sfx; persist(); audio.setSfx(save.sfx); audio.sfxClick(); paintMenu(); };
$('music-btn').addEventListener('click', toggleMusic); $('music-btn2').addEventListener('click', toggleMusic);
$('sfx-btn').addEventListener('click', toggleSfx); $('sfx-btn2').addEventListener('click', toggleSfx);

function show(id: string | null) {
  for (const o of ['menu', 'setup', 'records', 'goals', 'how', 'paused', 'over', 'trained']) $(o).hidden = o !== id;
}
$('how-btn').addEventListener('click', () => { audio.sfxClick(); show('how'); });
$('how-close').addEventListener('click', () => {
  audio.sfxClick(); save.seenHow = true; persist();
  show('menu');
});
$('play').addEventListener('click', () => start());
$('train-btn').addEventListener('click', () => { audio.sfxClick(); save.seenHow = true; persist(); startTraining(); });
$('menu-train').addEventListener('click', () => { audio.sfxClick(); startTraining(); });
$('trained-play').addEventListener('click', () => start());
$('trained-menu').addEventListener('click', () => toMenu());
$('again').addEventListener('click', () => start());
$('to-menu').addEventListener('click', () => toMenu());
$('resume').addEventListener('click', () => resume());
$('quit').addEventListener('click', () => {
  // Leaving an Endless run still counts its best share. Unfinished rounds don't count.
  if (state === 'paused' && !training && (kind === 'endless' || won)) {
    if (!runOver) { runOver = true; deathAt = game.time; }
    gameOver('You left the arena.');
  }
  toMenu();
});
$('pause').addEventListener('click', () => pause());

let goalAt = 0; // when to choose the next beacon to point at
let runId = 0; // bumps every start/menu so a stale game-over timer can't fire into the next game
function start() {
  audio.unlock();
  if (save.music) audio.startMusic();
  endTraining();
  runId++;
  game = newGame(mode, true);
  setRenderer(game);
  renderer.camX = game.you!.x; renderer.camY = game.you!.y; renderer.zoom = 1;
  spectate = null; state = 'play'; runStart = game.time; runBest = 0; runOver = false;
  topToastShown = false; milestones = new Set();
  goalAt = 0; renderer.goal = null; startGuide();
  runLoop = 0; runPickups = 0; lifeStart = game.time; runSurvive = 0; runDone = []; runAch = []; tyrantKills = 0; ensureDay();
  blitzEnd = game.time + BLITZ_SECS; respawnAt = -1; deaths = 0; killTimes = []; slowmo = 0;
  won = false; reviveUsed = false; reviveAt = -1; reviveOffer = false; $('respawn').classList.remove('offer');
  $('timer').hidden = !timed(); $('respawn').hidden = true;
  $('feed').innerHTML = '';
  if (kind === 'teams') feed(`You're on <b style="color:hsl(${save.hue} 100% 72%)">Team ${hueName(save.hue)}</b>. Teammates can't cut you.`);
  keyHeading = null; game.you!.target = null;
  $('hud').hidden = false;
  show(null);
  feed(`🛡️ Shield on for ${game.opts.shield}s. Grab land fast!`);
  if (game.opts.boss) feed(`👑 Hold ${game.opts.boss.at}% and the Tyrant comes for you.`);
}

function toMenu() {
  audio.sfxClick();
  endTraining();
  runId++;
  game = newGame(mode, false);
  setRenderer(game);
  state = 'menu'; spectate = game.players[0];
  won = false; reviveAt = -1; reviveOffer = false; $('respawn').classList.remove('offer');
  $('hud').hidden = true; $('stick').hidden = true; $('respawn').hidden = true; $('power').hidden = true;
  paintMenu(); show('menu');
}

function offerRevive() {
  reviveAt = -1; reviveOffer = true; reviveLeft = 10;
  keys.clear(); keyHeading = null; touchId = null; stick.hidden = true;
  const r = $('respawn');
  r.innerHTML = `${esc(reviveCause)}<span class="rv-row"><button class="btn primary" id="rv-yes" type="button">❤️ Revive</button><button class="btn" id="rv-no" type="button">End run</button></span><em>1 revive per run · you keep the land nobody took</em><small>Run ends in 10…</small>`;
  r.classList.add('offer'); r.hidden = false;
  $('rv-yes').addEventListener('click', doRevive);
  $('rv-no').addEventListener('click', endRun);
}
function doRevive() {
  if (!reviveOffer || !game.you) return;
  reviveOffer = false; reviveUsed = true;
  const r = $('respawn'); r.hidden = true; r.classList.remove('offer');
  game.revive(game.you, reviveCells);
  lifeStart = game.time; keyHeading = null; last = performance.now(); acc = 0;
  audio.sfxPower('guard'); toast('❤️ Revived!', game.you.hue);
  feed(`❤️ Revived with a ${Math.ceil(game.shieldLeft(game.you))}s shield. That was your one revive.`);
}
/** Every hex is yours: freeze the arena, zoom out over the lit map, then show the results. */
function winMap() {
  won = true; renderer.miniAt = -1; runOver = true; deathAt = game.time; runBest = game.pct(game.you!);
  runSurvive = Math.max(runSurvive, game.time - lifeStart);
  audio.sfxMilestone(3); toast('👑 100%! The whole map is yours!', game.you!.hue);
  award('conquer'); if (mode === 'frenzy') award('conquer-frenzy'); if (!reviveUsed) award('flawless'); if (save.diff === 'expert') award('conquer-expert');
  const run = runId;
  setTimeout(() => { if (run === runId) gameOver('👑 You own every hex!'); }, 2600);
}
function endRun() {
  if (!reviveOffer) return;
  reviveOffer = false;
  const r = $('respawn'); r.hidden = true; r.classList.remove('offer');
  runOver = true; deathAt = game.time; endGuide();
  gameOver(reviveCause);
}
function pause() { if (state !== 'play' || reviveOffer) return; state = 'paused'; show('paused'); }
function resume() { if (state !== 'paused') return; state = 'play'; show(null); last = performance.now(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
// on a computer, a round pauses when the window loses focus or the cursor leaves it (say, onto another monitor)
const hasMouse = matchMedia('(any-pointer: fine)').matches;
const pauseAway = () => { if (hasMouse) pause(); };
window.addEventListener('blur', pauseAway);
// the cursor leaving pauses only after a full second outside (brushing the window edge or tab bar doesn't), and never while steering by keyboard
let awayT = 0;
const stopAway = () => { window.clearTimeout(awayT); awayT = 0; };
const keySteer = () => keys.size > 0;
document.documentElement.addEventListener('mouseleave', () => { stopAway(); if (hasMouse && !keySteer()) awayT = window.setTimeout(() => { awayT = 0; if (!keySteer()) pauseAway(); }, 1000); });
document.documentElement.addEventListener('mouseenter', () => { stopAway(); });
window.addEventListener('mousemove', (e) => { if (awayT && e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight) stopAway(); });
window.addEventListener('blur', stopAway);
// full screen: a button on the menu and pause card where the browser allows it; leaving full screen pauses
const fsBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.fs-btn'));
const paintFs = () => { for (const b of fsBtns) { b.hidden = !document.fullscreenEnabled; b.textContent = document.fullscreenElement ? '⛶ Leave full screen' : '⛶ Full screen'; } };
for (const b of fsBtns) b.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); b.blur(); };
document.addEventListener('fullscreenchange', () => { paintFs(); if (!document.fullscreenElement) pause(); });
paintFs();

// ---------- input ----------
const keys = new Set<string>();
let keyHeading: number | null = null;
const KEYMAP: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};
function keyVector() {
  let x = 0, y = 0;
  for (const k of keys) { const v = KEYMAP[k]; if (v) { x += v[0]; y += v[1]; } }
  if (x || y) keyHeading = Math.atan2(y, x);
}
window.addEventListener('keydown', e => {
  if (reviveOffer) {
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyR') { e.preventDefault(); doRevive(); }
    else if (e.code === 'Escape') endRun();
    return;
  }
  if (KEYMAP[e.code]) { e.preventDefault(); keys.add(e.code); keyVector(); if (game.you) game.you.target = keyHeading; }
  else if (e.code === 'KeyP' || e.code === 'Escape') { if (state === 'play') pause(); else if (state === 'paused') resume(); }
  else if (e.code === 'Enter' && state === 'over' && !$('over').hidden) start();
  else if (e.code === 'Enter' && state === 'menu' && !$('menu').hidden) start();
});
window.addEventListener('keyup', e => { keys.delete(e.code); keyVector(); });
window.addEventListener('blur', () => keys.clear());

const stick = $('stick'), knob = $('knob');
let touchId: number | null = null, touchOrigin: [number, number] = [0, 0];
canvas.addEventListener('pointerdown', e => {
  audio.unlock();
  if (e.pointerType === 'mouse') return;
  if (state !== 'play' || touchId !== null) return;
  touchId = e.pointerId; touchOrigin = [e.clientX, e.clientY];
  stick.style.left = e.clientX + 'px'; stick.style.top = e.clientY + 'px'; stick.hidden = false;
  knob.style.transform = '';
});
window.addEventListener('pointermove', e => {
  if (state !== 'play' || !game.you || !game.you.alive) return;
  if (e.pointerType === 'mouse') {
    const [px, py] = renderer.toScreen(game.you.x, game.you.y);
    const dx = e.clientX - px, dy = e.clientY - py;
    if (Math.hypot(dx, dy) > 12) game.you.target = Math.atan2(dy, dx);
    return;
  }
  if (e.pointerId !== touchId) return;
  const dx = e.clientX - touchOrigin[0], dy = e.clientY - touchOrigin[1];
  const d = Math.hypot(dx, dy);
  const k = Math.min(1, 40 / (d || 1));
  knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  if (d > 8) game.you.target = Math.atan2(dy, dx);
});
const endTouch = (e: PointerEvent) => { if (e.pointerId === touchId) { touchId = null; stick.hidden = true; } };
window.addEventListener('pointerup', endTouch); window.addEventListener('pointercancel', endTouch);
window.addEventListener('resize', () => renderer.resize());
document.addEventListener('contextmenu', e => { if (e.target === canvas) e.preventDefault(); });

// ---------- HUD ----------
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let hudAt = 0;
function paintHud() {
  const you = game.you!;
  const rank = game.ranking();
  $('pct').textContent = fmtPct(game.pct(you));
  const pos = rank.indexOf(you) + 1;
  $('rank').textContent = you.alive ? `#${pos} of ${rank.length}` : 'out';
  $('kills').textContent = String(you.kills);
  $('clock').textContent = fmtTime((runOver ? deathAt : game.time) - runStart);
  let html = '';
  if (you.team >= 0) {
    const th = teamHues(save.hue);
    const order = [0, 1, 2].sort((a, b) => game.teamPct(b) - game.teamPct(a));
    $('rank').textContent = `Team #${order.indexOf(you.team) + 1}${you.alive ? '' : ' · out'}`;
    order.forEach((t, i) => {
      const c = `hsl(${th[t]} 85% 58%)`;
      html += `<div class="r team${t === you.team ? ' you' : ''}"><span class="dot" style="background:${c};color:${c}"></span><span class="n">${i + 1}. ${hueName(th[t])}</span><span class="v">${fmtPct(game.teamPct(t))}%</span></div>`;
    });
    html += '<div class="sep"></div>';
    const top = rank.slice(0, 3);
    top.forEach((p, i) => { html += row(p, i + 1); });
    if (you.alive && !top.includes(you)) html += row(you, pos);
  } else {
    const top = rank.slice(0, 5);
    top.forEach((p, i) => { html += row(p, i + 1); });
    if (you.alive && !top.includes(you)) html += `<div class="sep"></div>${row(you, pos)}`;
  }
  $('board').innerHTML = html;
  const bh = BEACONS.map(k => {
    const b = game.beacons.find(x => x.kind === k); if (!b) return '';
    const o = b.owner >= 0 ? game.players[b.owner] : null, look = BEACON_LOOK[k];
    return `<span class="${o === you ? 'mine' : o ? 'held' : ''}" style="${o ? `border-color:${o.color};color:${o.color}` : ''}" title="${look.name}: ${look.does}">${look.icon}</span>`;
  }).join('');
  if ($('beacons').innerHTML !== bh) $('beacons').innerHTML = bh;
}
function esc(s: string) { return s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`); }
function row(p: Player, i: number) {
  return `<div class="r${p === game.you ? ' you' : ''}"><span class="dot" style="background:${p.color};color:${p.color}"></span><span class="n">${i}. ${esc(p.name)}</span><span class="v">${fmtPct(game.pct(p))}%</span></div>`;
}

function feed(html: string) {
  const f = $('feed');
  const d = document.createElement('div'); d.innerHTML = html; f.appendChild(d);
  while (f.children.length > 3) f.firstElementChild!.remove();
  setTimeout(() => d.remove(), 3300);
}
function toast(text: string, hue = 350) {
  const t = $('toast');
  t.textContent = text; t.style.color = `hsl(${hue} 100% 80%)`;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
}
const tag = (p: Player) => `<b style="color:hsl(${p.hue} 100% 72%)">${esc(p.name)}</b>`;
const CAUSE_TEXT: Record<Cause, (k: Player) => string> = {
  cut: k => `${k.name} cut your trail`,
  self: () => 'You crossed your own trail',
  crash: k => `You bumped into ${k.name}`,
  swallowed: k => `${k.name} swallowed all your land`,
};

function handleEvents() {
  const you = game.you;
  for (const e of game.events) {
    if (e.type === 'capture') {
      const p = game.players[e.id];
      renderer.onCapture(e.cells, p.hue, game.time, p.x, p.y);
      if (p === you && state !== 'menu') {
        if (e.cells.length) audio.sfxCapture(e.cells.length);
        runLoop = Math.max(runLoop, e.cells.length);
        if (training && e.cells.length) training.captured = true;
        if (e.cells.length) looped = true;
        const gain = (e.cells.length / game.total) * 100;
        if (gain >= 1.5) toast(`+${gain.toFixed(1)}%`, p.hue);
      }
    } else if (e.type === 'kill') {
      const k = game.players[e.killer], v = game.players[e.victim];
      if (state === 'menu') continue;
      if (v === you) {
        audio.sfxDeath(); renderer.shake = 14; slowmo = 0.9;
        runSurvive = Math.max(runSurvive, game.time - lifeStart);
        const cause = CAUSE_TEXT[e.cause](k);
        if (training) {
          respawnAt = game.time + 2;
          $('respawn').innerHTML = `${esc(cause)}${e.cause === 'self' ? '<em>Turn wider so you don\'t cross your own line.</em>' : ''}<small>Back in 2…</small>`; $('respawn').hidden = false;
        } else if (timed()) {
          deaths++; respawnAt = game.time + 3;
          $('respawn').innerHTML = `${esc(cause)}<small>Back in 3…</small>`; $('respawn').hidden = false;
        } else if (!reviveUsed) {
          reviveAt = game.time + 0.45; reviveCause = cause; spectate = null;
        } else {
          runOver = true; deathAt = game.time; spectate = null;
          const run = runId; setTimeout(() => { if (run === runId) gameOver(cause); }, 1100);
        }
      } else if (k === you) {
        audio.sfxKill(); renderer.shake = 6;
        if (training) training.cut = true;
        killTimes = killTimes.filter(t => game.time - t < 6); killTimes.push(game.time);
        const streak = ['', '', 'Double cut!', 'Triple cut!'][killTimes.length] ?? 'Unstoppable!';
        if (killTimes.length >= 3) award('triple');
        if (you!.kills >= 10) award('cuts10');
        if (!v.boss) toast(streak || (e.cause === 'swallowed' ? `Swallowed ${v.name}!` : `Cut! ${v.name} popped`), v.hue);
        if (streak) renderer.burst(you!.x, you!.y, you!.hue, 50, 7, 80);
        feed(`${tag(k)} ${e.cause === 'swallowed' ? 'swallowed' : 'cut'} ${tag(v)}`);
      } else {
        const txt = e.cause === 'self' ? `${tag(v)} crossed their own trail` : e.cause === 'crash' ? `${tag(v)} bumped into ${tag(k)}` : e.cause === 'swallowed' ? `${tag(k)} swallowed ${tag(v)}` : `${tag(k)} cut ${tag(v)}`;
        feed(txt);
      }
    } else if (e.type === 'death') {
      const v = game.players[e.id];
      renderer.burst(e.x, e.y, v.hue, 36, 5);
      if (v === game.you) reviveCells = e.cells;
    } else if (e.type === 'boss') {
      if (state === 'menu') continue;
      const t = game.players[e.id], by = game.players[e.by];
      if (e.what === 'arrive') {
        renderer.shake = 10; audio.sfxDanger(); toast(e.hearts > (game.opts.boss?.hearts ?? 0) ? '👑 The Tyrant is back for the last stand!' : '👑 The Tyrant has come for your land!', 45);
        feed(`👑 <b style="color:hsl(45 100% 70%)">The Tyrant</b> tore a base out of your land. Cut its trail ${e.hearts} times to beat it.`);
        renderer.burst(t.x, t.y, 45, 60, 8, 70);
      } else if (e.what === 'rage') { toast('👑 The Tyrant grows stronger!', 45); feed(`👑 The Tyrant gained a heart and speed: ${e.hearts} hearts left.`); audio.sfxDanger(); }
      else if (e.what === 'hit') {
        renderer.burst(t.x, t.y, 45, 30, 6, 80); renderer.shake = 7;
        if (by === you) { audio.sfxKill(); toast(`💔 Tyrant hit! ${e.hearts} ${e.hearts === 1 ? 'heart' : 'hearts'} left`, 45); }
        else feed(`💔 ${by === t ? 'The Tyrant tripped on its own trail' : `${tag(by)} hit the Tyrant`}: ${e.hearts} left`);
      } else if (e.what === 'down') {
        renderer.burst(t.x, t.y, 45, 90, 10, 80); renderer.shake = 14;
        if (by === you) {
          tyrantKills++; save.tyrants = (save.tyrants || 0) + 1; persist(); award('tyrant'); if (game.bossPhase === 4) award('tyrant-final');
          audio.sfxMilestone(3); toast(game.bossPhase === 4 ? '👑 The Tyrant is gone for good!' : '👑 Tyrant defeated!', 45);
        } else toast(by === t ? '👑 The Tyrant crashed out!' : `👑 ${by.name} took down the Tyrant!`, 45);
        if (game.bossPhase === 2) feed(`👑 It will be back when you hold ${game.opts.boss!.again}%.`);
      }
    } else if (e.type === 'beacon') {
      const look = BEACON_LOOK[e.kind];
      if (state === 'menu') continue;
      renderer.burst(e.x, e.y, look.hue, 26, 5, 75);
      if (!you || state !== 'play') continue;
      if (e.id === you.id) {
        beaconGot = true; audio.sfxPower('guard');
        toast(`${look.icon} ${look.name}: ${look.does}`, look.hue);
        if (game.beacons.every(b => game.owner[b.cell] === you.id)) award('beacons4');
      } else if (e.from === you.id && you.alive) {
        toast(`${look.icon} ${look.name} lost${e.id >= 0 ? ` to ${game.players[e.id].name}` : ''}!`, 0); audio.sfxDanger();
      }
    } else if (e.type === 'spoils') {
      const p = game.players[e.id];
      renderer.onCapture(e.cells, p.hue, game.time);
      if (p === you && state === 'play') toast(`⚔️ +${((e.cells.length / game.total) * 100).toFixed(1)}% taken!`, 28);
    } else if (e.type === 'revolt') {
      if (state === 'menu') continue;
      toast('⚠ Last stand! Rebels rise from your land', 0); audio.sfxDanger();
      feed('⚠ Rivals can now rise from inside your land. Hold on and finish it.');
    } else if (e.type === 'pickup') {
      const look = POWER_LOOK[e.kind];
      renderer.burst(e.x, e.y, look.hue, 18, 3, 75);
      if (game.players[e.id] === you && state === 'play') {
        audio.sfxPower(e.kind); runPickups++;
        if (training) training.picked = true;
        toast(e.kind === 'boost' ? '⚡ Boost!' : e.kind === 'guard' ? '🛡️ Guard!' : '✸ Burst!', look.hue);
      }
    }
  }
  game.events.length = 0;
}

function runStats(win = false): RunStats {
  const you = game.you!;
  const life = you.alive && !runOver ? game.time - lifeStart : 0;
  return { pct: runBest, cuts: you.kills, loop: runLoop, pickups: runPickups, survive: Math.max(runSurvive, life), win };
}
function checkChallenges() {
  if (training) return;
  for (const c of creditChallenges(runStats())) { runDone.push(c); toast(`✓ Challenge: ${c.text}`, 140); audio.sfxChallenge(); }
}

function gameOver(cause: string) {
  if (state !== 'play' && state !== 'paused') return;
  state = 'over'; endGuide(); touchId = null; stick.hidden = true;
  const you = game.you!;
  const blitz = timed(), teams = kind === 'teams';
  const mineNow = you.alive ? game.pct(you) : 0;
  const final = teams ? game.teamPct(you.team) : blitz ? mineNow : Math.max(runBest, you.bestPct);
  const key = bestKey(), label = `${MODES[mode].label}${blitz ? (teams ? ' Teams' : ' Blitz') : ''}${save.diff !== 'normal' ? ` (${DIFFS[save.diff].label})` : ''}`;
  const prev = save.best[key] || 0;
  const record = final > prev;
  const before = SKINS.map((_, i) => skinOpen(i));
  if (record) save.best[key] = final;
  let place = 0;
  if (teams) {
    place = 1 + [0, 1, 2].filter(t => t !== you.team && game.teamPct(t) > final).length;
  } else if (blitz) {
    // Same ranking as the HUD board: living players by land; a popped player counts as 0.
    const mine = you.alive ? you.land : 0;
    place = 1 + game.players.filter(o => o !== you && o.alive && o.land > mine).length;
    if (place === 1) save.blitzWins++;
    if (place === 1 && (save.diff === 'hard' || save.diff === 'expert')) award('blitz-hard');
  }
  if (teams && place === 1 && mode === 'frenzy') award('teams-frenzy');
  // Local records: your own share of the map, best 10 games.
  const mineRec = teams || blitz ? mineNow : final;
  const rec: Rec = { n: you.name, p: Math.round(Math.max(mineRec, teams ? you.bestPct : 0) * 100) / 100, m: mode, k: kind, map: save.map, d: new Date().toISOString(), df: save.diff };
  save.records = [...(save.records || []), rec].sort((a, b) => b.p - a.p).slice(0, 30);
  const recRank = save.records.indexOf(rec) + 1;
  lastRec = recRank ? rec : null;
  persist();
  const fresh = [...runDone, ...creditChallenges(runStats((blitz || teams) && place === 1))];
  if (save.chals >= 10) award('daily10');
  const unlocked = SKINS.filter((_, i) => !before[i] && skinOpen(i)).map(s => s.name);
  $('cause').textContent = cause;
  const ord = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');
  $('over-title').textContent = won ? '🏆 Total victory!' : teams ? (place === 1 ? '🏆 Your team won!' : `Your team: ${ord(place)}`) : blitz ? (place === 1 ? '🏆 1st place!' : `${ord(place)} place`) : final >= 50 ? 'Legendary run!' : final >= 20 ? 'Great run!' : 'Popped!';
  $('o-pct').textContent = fmtPct(final) + '%';
  ($('o-pct').nextElementSibling as HTMLElement).textContent = teams ? 'Team share' : blitz ? 'Final share' : 'Best share';
  if (teams) $('cause').textContent = `${cause} You held ${fmtPct(mineNow)}% yourself.`;
  $('o-kills').textContent = String(you.kills);
  $('o-time').textContent = blitz ? String(deaths) : fmtTime(deathAt - runStart);
  ($('o-time').nextElementSibling as HTMLElement).textContent = blitz ? 'Pops' : won ? 'Time' : 'Survived';
  $('o-best').textContent = (runAch.length ? `🏅 ${runAch.join(', ')}! ` : '') + (tyrantKills ? `👑 Tyrant beaten${tyrantKills > 1 ? ` ×${tyrantKills}` : ''}. ` : '') + (fresh.length ? `✓ ${fresh.length === 1 ? 'Challenge' : `${fresh.length} challenges`} done: ${fresh.map(c => c.text).join(', ')}. ` : '') + (unlocked.length ? `✨ New orb style: ${unlocked.join(', ')}! ` : '') +
    (recRank === 1 && save.records.length > 1 ? '🏆 Your best game ever! ' : recRank && recRank <= 3 && save.records.length > 3 ? `#${recRank} in your records! ` : '') +
    (record && prev > 0 ? `New best in ${label}!` : record ? `First score in ${label}. Beat it!` : `Best in ${label}: ${fmtPct(prev)}%`);
  $('respawn').hidden = true;
  show('over');
}

// ---------- loop ----------
const DT = 1 / 60;
let last = performance.now(), acc = 0, demoSwitch = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.25) dt = 0.25;
  const rawDt = dt;
  if (slowmo > 0) { slowmo -= dt; dt *= 0.35; }
  const running = (state === 'play' || state === 'over' || state === 'menu') && !reviveOffer;
  if (running) {
    acc += dt;
    if (won) acc = 0;
    while (acc >= DT) {
      renderer.savePrev();
      if (state === 'play' && keyHeading !== null && game.you && keys.size) game.you.target = keyHeading;
      game.step(DT); acc -= DT;
      if (state !== 'play' && state !== 'over' && state !== 'menu') break;
      handleEvents();
      if (state === 'play' && !training && game.conquered()) { winMap(); break; }
      if (reviveAt > 0 && game.time >= reviveAt) { offerRevive(); break; }
    }
  }
  if (reviveOffer) {
    if (!hasMouse || document.hasFocus()) reviveLeft -= rawDt; // it waits while you are in another tab or window
    const s = Math.ceil(reviveLeft);
    const sm = $('respawn').querySelector('small'); if (sm) sm.textContent = `Run ends in ${Math.max(1, s)}…`;
    if (reviveLeft <= 0) endRun();
  }
  const you = game.you;
  if (you && you.alive) runBest = Math.max(runBest, game.pct(you));
  if (won && state === 'play' && you && Math.random() < dt * 9) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * 14;
    renderer.burst(you.x + Math.cos(a) * d, you.y + Math.sin(a) * d, (you.hue + Math.random() * 90 - 45 + 360) % 360, 40, 6, 78);
  }
  if (you && state === 'play' && !won && (timed() || training)) {
    const left = Math.max(0, blitzEnd - game.time);
    if (timed()) {
      const t = $('timer'); t.textContent = fmtTime(Math.ceil(left)); t.classList.toggle('low', left <= 20);
      const sec = Math.ceil(left);
      if (sec <= 10 && sec > 0 && sec !== lastTick) { lastTick = sec; audio.sfxTick(sec === 1); }
    }
    if (respawnAt > 0) {
      const s = Math.ceil(respawnAt - game.time);
      const sm = $('respawn').querySelector('small'); if (sm) sm.textContent = `Back in ${Math.max(1, s)}…`;
      if (game.time >= respawnAt) { respawnAt = -1; game.spawn(you, true); lifeStart = game.time; $('respawn').hidden = true; keyHeading = null; if (training) { if (training.step === 3) placeBoost(); } else feed(`🛡️ Shield on for ${game.opts.shield}s`); }
    }
    stepTraining();
    if (timed() && left <= 0) gameOver(you.alive ? 'Time!' : 'Time! You were popped at the buzzer.');
  }
  // Danger: a rival's head is close to your trail
  // Danger: rivals closing on your trail get a red marker (or an edge arrow when off screen); very close ones also pulse the screen edge.
  let danger = 0;
  const threats: number[] = [];
  if (you && you.alive && you.trail.length && state === 'play' && !game.shielded(you)) {
    const g = game.g;
    for (const o of game.players) {
      if (o === you || !o.alive || game.ally(o, you) || game.harmless(o)) continue;
      let near = Infinity;
      for (let i = 0; i < you.trail.length; i += 2) {
        const c = you.trail[i];
        near = Math.min(near, Math.hypot(o.x - g.cx[c], o.y - g.cy[c]));
      }
      if (near < 9) threats.push(o.id);
      if (near < 4.5) danger = 1;
    }
  }
  renderer.threats = threats.slice(0, 3);
  // Point to the nearest beacon until you hold one.
  if (now > goalAt) {
    goalAt = now + 500; renderer.goal = null;
    if (you?.alive && state === 'play' && !training && !game.beacons.some(b => b.owner === you.id)) {
      let bd = Infinity;
      for (const b of game.beacons) { const d = Math.hypot(b.x - you.x, b.y - you.y); if (d < bd) { bd = d; renderer.goal = b; } }
    }
  }
  stepGuide();
  const ty = game.tyrant;
  renderer.bossId = ty?.alive && state !== 'menu' ? ty.id : null;
  const bb = $('bossbar'), bh = ty?.alive && state !== 'menu' && ty.boss ? `👑 Tyrant <span>${'♥'.repeat(ty.boss.hearts)}<i>${'♥'.repeat(Math.max(0, ty.boss.max - ty.boss.hearts))}</i></span>${game.shielded(ty) ? ' <em>shielded</em>' : ''}` : '';
  if (bb.innerHTML !== bh) bb.innerHTML = bh;
  bb.hidden = !bh;
  if (danger && game.time - lastDangerSfx > 1.2) { lastDangerSfx = game.time; audio.sfxDanger(); }
  renderer.danger += (danger - renderer.danger) * Math.min(1, dt * 6);
  if (you && state !== 'menu') {
    const pw = $('power');
    const b = you.alive ? you.boostUntil - game.time : 0, sh = you.alive && !training ? game.shieldLeft(you) : 0;
    const parts: string[] = [];
    if (b > 0) parts.push(`<span style="color:hsl(48 100% 70%)">⚡ ${Math.ceil(b)}s</span>`);
    if (sh > 0) parts.push(`<span style="color:hsl(190 100% 72%)">🛡️ ${Math.ceil(sh)}s</span>`);
    const html = parts.join(' &nbsp; ');
    if (pw.innerHTML !== html) pw.innerHTML = html;
    pw.hidden = !parts.length;
  }
  if (you && you.alive && you.trail.length && Math.random() < 0.35) {
    renderer.particles.push({ x: you.x, y: you.y, vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8, life: 0.5, max: 0.5, hue: you.hue, size: 0.07, light: 80 });
  }
  // Camera focus
  let focus: Player | null = null;
  if (state === 'menu') {
    demoSwitch -= dt;
    if (!spectate || !spectate.alive || demoSwitch < 0) { const r = game.ranking(); spectate = r[Math.floor(Math.random() * Math.min(4, r.length))] || null; demoSwitch = 12; }
    focus = spectate; renderer.zoom += (0.8 - renderer.zoom) * Math.min(1, dt);
  } else if (you && you.alive) {
    focus = you; renderer.zoom += ((won ? 0.55 : 1) - renderer.zoom) * Math.min(1, dt * 2);
  } else {
    renderer.zoom += (0.7 - renderer.zoom) * Math.min(1, dt * 0.8);
  }
  renderer.trackBirths(game.time);
  renderer.draw(game.time, running ? dt : 0, focus, acc / DT);
  if (state !== 'menu' && you) {
    // Milestones
    if (you.alive && state === 'play') {
      const pc = game.pct(you);
      if (pc >= 50 && mode === 'frenzy') award('half-frenzy');
      if (pc >= 25 && save.size === 'big') award('big');
      if (runLoop >= 300) award('loop300');
      if (save.diff === 'expert' && game.time - lifeStart >= 180) award('expert3');
      for (const m of [10, 25, 50, 75]) if (pc >= m && !milestones.has(m)) { milestones.add(m); toast(`${m}% lit!`, you.hue); audio.sfxMilestone([10, 25, 50, 75].indexOf(m)); }
      const r = game.ranking();
      if (!topToastShown && r[0] === you && game.time - runStart > 5 && r.length > 1 && you.land > r[1].land) { topToastShown = true; toast('#1 on the board!', you.hue); }
    }
    if (now - hudAt > 150) { hudAt = now; paintHud(); if (state === 'play') checkChallenges(); }
    renderer.drawMini(game.time, $<HTMLCanvasElement>('mini'), you);
  }
  // Soft tick when leaving home
  if (you && you.alive && state === 'play') {
    const out = you.trail.length > 0;
    if (out && !wasOut) audio.sfxLeave();
    wasOut = out;
  }
}
let wasOut = false;
requestAnimationFrame(frame);
spectate = game.players[0];

// Dev/test hook used by the automated play-tests.
(window as unknown as Record<string, unknown>).__hex = {
  get game() { return game; }, get state() { return state; }, get training() { return training; }, get renderer() { return renderer; }, startTraining, start, toMenu, get save() { return save; }, get today() { return today; },
  setMode: (m: Mode) => { mode = m; paintMenu(); },
};

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ }));
}
