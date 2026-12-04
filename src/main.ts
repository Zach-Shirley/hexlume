import './style.css';
import { Game, BotSpec, Player, Cause } from './game';
import type { Personality } from './bot';
import { Renderer } from './render';
import * as audio from './audio';

type Mode = 'chill' | 'classic' | 'frenzy';
const MODES: Record<Mode, { label: string; radius: number; mix: [Personality, number][]; speed: number; think: number; huntYou: number; grace: number; shield: number }> = {
  chill: { label: 'Chill', radius: 28, mix: [['timid', 3], ['builder', 3], ['hunter', 1], ['reckless', 1]], speed: 0.9, think: 0.17, huntYou: 0.25, grace: 20, shield: 15 },
  classic: { label: 'Classic', radius: 31, mix: [['timid', 3], ['builder', 3], ['hunter', 3], ['reckless', 2]], speed: 0.96, think: 0.12, huntYou: 0.6, grace: 14, shield: 10 },
  frenzy: { label: 'Frenzy', radius: 34, mix: [['timid', 3], ['builder', 4], ['hunter', 5], ['reckless', 3]], speed: 1, think: 0.09, huntYou: 1, grace: 8, shield: 6 },
};
const NAMES = ['Zappy', 'Nova', 'Pixel', 'Comet', 'Blitz', 'Echo', 'Mochi', 'Rocket', 'Glimmer', 'Juno', 'Orbit', 'Ziggy', 'Flare', 'Sprocket', 'Kiwi', 'Volt', 'Nimbus', 'Dash', 'Luna', 'Taco', 'Boop', 'Quasar', 'Fizz', 'Ember', 'Wisp', 'Turbo', 'Pebble', 'Halo', 'Sparky', 'Noodle', 'Pogo', 'Astro'];
const HUES = [350, 18, 42, 80, 140, 172, 196, 220, 255, 280, 305, 328];
const YOUR_HUES = [350, 196, 140, 42, 280, 18];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');

// ---------- saved settings ----------
interface Save { name: string; hue: number; mode: Mode; best: Partial<Record<Mode, number>>; music: boolean; sfx: boolean; seenHow: boolean }
const KEY = 'hexlume.v1';
const save: Save = { name: '', hue: 350, mode: 'classic', best: {}, music: true, sfx: true, seenHow: false };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fresh save */ }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode */ } };
audio.setMusic(save.music); audio.setSfx(save.sfx);

// ---------- game setup ----------
function shuffle<T>(a: T[]): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function makeBots(mode: Mode, avoidHue: number | null): { bots: BotSpec[]; spare: BotSpec[] } {
  const m = MODES[mode];
  const kinds: Personality[] = shuffle(m.mix.flatMap(([k, n]) => Array(n).fill(k)));
  const names = shuffle(NAMES.slice());
  const hues = shuffle(HUES.filter(h => avoidHue === null || Math.abs(((h - avoidHue + 540) % 360) - 180) > 22));
  const spec = (i: number): BotSpec => ({ name: names[i % names.length], hue: hues[i % hues.length] + (Math.floor(i / hues.length) * 11), personality: kinds[i % kinds.length] });
  const bots = kinds.map((_, i) => spec(i));
  const spare = Array.from({ length: 10 }, (_, i) => ({ ...spec(kinds.length + i), personality: kinds[i % kinds.length] }));
  return { bots, spare };
}

function newGame(mode: Mode, withPlayer: boolean): Game {
  const m = MODES[mode];
  const { bots, spare } = makeBots(mode, withPlayer ? save.hue : null);
  const g = new Game({
    radius: m.radius, bots, botSpeed: m.speed, botThink: m.think, huntYou: m.huntYou, youGrace: m.grace, shield: m.shield,
    player: withPlayer ? { name: save.name.trim() || 'You', hue: save.hue } : null,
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

function fmtPct(v: number) { return v >= 10 ? v.toFixed(1) : v.toFixed(2); }
function paintMenu() {
  swatches.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.hue! === save.hue)));
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const best = save.best[mode];
  $('best').textContent = best ? `Best in ${MODES[mode].label}: ${fmtPct(best)}% of the map` : 'Light up as much of the map as you can.';
  for (const id of ['music-btn', 'music-btn2']) { $(id).setAttribute('aria-pressed', String(save.music)); $(id).textContent = save.music ? '♪ Music: On' : '♪ Music: Off'; }
  for (const id of ['sfx-btn', 'sfx-btn2']) { $(id).setAttribute('aria-pressed', String(save.sfx)); $(id).textContent = save.sfx ? '🔊 Sound: On' : '🔇 Sound: Off'; }
}
paintMenu();

const toggleMusic = () => { save.music = !save.music; persist(); audio.setMusic(save.music); if (save.music) audio.startMusic(); paintMenu(); };
const toggleSfx = () => { save.sfx = !save.sfx; persist(); audio.setSfx(save.sfx); audio.sfxClick(); paintMenu(); };
$('music-btn').addEventListener('click', toggleMusic); $('music-btn2').addEventListener('click', toggleMusic);
$('sfx-btn').addEventListener('click', toggleSfx); $('sfx-btn2').addEventListener('click', toggleSfx);

function show(id: string | null) {
  for (const o of ['menu', 'how', 'paused', 'over']) $(o).hidden = o !== id;
}
$('how-btn').addEventListener('click', () => { audio.sfxClick(); show('how'); });
$('how-close').addEventListener('click', () => {
  audio.sfxClick(); save.seenHow = true; persist();
  if (pendingStart) { pendingStart = false; start(); } else show('menu');
});
$('play').addEventListener('click', () => start());
$('again').addEventListener('click', () => start());
$('to-menu').addEventListener('click', () => toMenu());
$('resume').addEventListener('click', () => resume());
$('quit').addEventListener('click', () => toMenu());
$('pause').addEventListener('click', () => pause());

let pendingStart = false;
function start() {
  audio.unlock();
  if (save.music) audio.startMusic();
  if (!save.seenHow) { pendingStart = true; show('how'); return; }
  game = newGame(mode, true);
  setRenderer(game);
  renderer.camX = game.you!.x; renderer.camY = game.you!.y; renderer.zoom = 1;
  spectate = null; state = 'play'; runStart = game.time; runBest = 0; runOver = false;
  topToastShown = false; milestones = new Set();
  keyHeading = null; game.you!.target = null;
  $('hud').hidden = false; $('feed').innerHTML = '';
  show(null);
  feed(`🛡️ Shield on for ${MODES[mode].shield}s. Grab land fast!`);
}

function toMenu() {
  audio.sfxClick();
  game = newGame(mode, false);
  setRenderer(game);
  state = 'menu'; spectate = game.players[0];
  $('hud').hidden = true; $('stick').hidden = true;
  paintMenu(); show('menu');
}

function pause() { if (state !== 'play') return; state = 'paused'; show('paused'); }
function resume() { if (state !== 'paused') return; state = 'play'; show(null); last = performance.now(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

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
  const top = rank.slice(0, 5);
  let html = '';
  top.forEach((p, i) => { html += row(p, i + 1); });
  if (you.alive && !top.includes(you)) html += `<div class="sep"></div>${row(you, pos)}`;
  $('board').innerHTML = html;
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
      renderer.onCapture(e.cells, p.hue, game.time);
      if (p === you && state !== 'menu') {
        if (e.cells.length) audio.sfxCapture(e.cells.length);
        const gain = (e.cells.length / game.total) * 100;
        if (gain >= 1.5) toast(`+${gain.toFixed(1)}%`, p.hue);
      }
    } else if (e.type === 'kill') {
      const k = game.players[e.killer], v = game.players[e.victim];
      if (state === 'menu') continue;
      if (v === you) {
        audio.sfxDeath(); renderer.shake = 14;
        runOver = true; deathAt = game.time; spectate = null;
        const cause = CAUSE_TEXT[e.cause](k);
        setTimeout(() => gameOver(cause), 1100);
      } else if (k === you) {
        audio.sfxKill(); renderer.shake = 6;
        toast(e.cause === 'swallowed' ? `Swallowed ${v.name}!` : `Cut! ${v.name} popped`, v.hue);
        feed(`${tag(k)} ${e.cause === 'swallowed' ? 'swallowed' : 'cut'} ${tag(v)}`);
      } else {
        const txt = e.cause === 'self' ? `${tag(v)} crossed their own trail` : e.cause === 'crash' ? `${tag(v)} bumped into ${tag(k)}` : e.cause === 'swallowed' ? `${tag(k)} swallowed ${tag(v)}` : `${tag(k)} cut ${tag(v)}`;
        feed(txt);
      }
    } else if (e.type === 'death') {
      const v = game.players[e.id];
      renderer.burst(e.x, e.y, v.hue, 36, 5);
    }
  }
  game.events.length = 0;
}

function gameOver(cause: string) {
  if (state !== 'play' && state !== 'paused') return;
  state = 'over';
  const you = game.you!;
  const best = Math.max(runBest, you.bestPct);
  const prev = save.best[mode] || 0;
  const record = best > prev;
  if (record) { save.best[mode] = best; persist(); }
  $('cause').textContent = cause;
  $('over-title').textContent = best >= 50 ? 'Legendary run!' : best >= 20 ? 'Great run!' : 'Popped!';
  $('o-pct').textContent = fmtPct(best) + '%';
  $('o-kills').textContent = String(you.kills);
  $('o-time').textContent = fmtTime(deathAt - runStart);
  $('o-best').textContent = record && prev > 0 ? `New best in ${MODES[mode].label}!` : record ? `First score in ${MODES[mode].label}. Beat it!` : `Best in ${MODES[mode].label}: ${fmtPct(prev)}%`;
  show('over');
}

// ---------- loop ----------
const DT = 1 / 60;
let last = performance.now(), acc = 0, demoSwitch = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.25) dt = 0.25;
  const running = state === 'play' || state === 'over' || state === 'menu';
  if (running) {
    acc += dt;
    while (acc >= DT) {
      renderer.savePrev();
      if (state === 'play' && keyHeading !== null && game.you && keys.size) game.you.target = keyHeading;
      game.step(DT); acc -= DT;
      handleEvents();
    }
  }
  const you = game.you;
  if (you && you.alive) runBest = Math.max(runBest, game.pct(you));
  // Camera focus
  let focus: Player | null = null;
  if (state === 'menu') {
    demoSwitch -= dt;
    if (!spectate || !spectate.alive || demoSwitch < 0) { const r = game.ranking(); spectate = r[Math.floor(Math.random() * Math.min(4, r.length))] || null; demoSwitch = 12; }
    focus = spectate; renderer.zoom += (0.8 - renderer.zoom) * Math.min(1, dt);
  } else if (you && you.alive) {
    focus = you; renderer.zoom += (1 - renderer.zoom) * Math.min(1, dt * 2);
  } else {
    renderer.zoom += (0.7 - renderer.zoom) * Math.min(1, dt * 0.8);
  }
  renderer.trackBirths(game.time);
  renderer.draw(game.time, running ? dt : 0, focus, acc / DT);
  if (state !== 'menu' && you) {
    // Milestones
    if (you.alive && state === 'play') {
      const pc = game.pct(you);
      for (const m of [10, 25, 50, 75]) if (pc >= m && !milestones.has(m)) { milestones.add(m); toast(`${m}% lit!`, you.hue); }
      const r = game.ranking();
      if (!topToastShown && r[0] === you && game.time - runStart > 5 && r.length > 1 && you.land > r[1].land) { topToastShown = true; toast('#1 on the board!', you.hue); }
    }
    if (now - hudAt > 150) { hudAt = now; paintHud(); }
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
  get game() { return game; }, get state() { return state; }, start, toMenu,
  setMode: (m: Mode) => { mode = m; paintMenu(); },
};

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ }));
}
