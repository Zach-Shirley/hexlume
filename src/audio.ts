// All sound is synthesised here with Web Audio: an original dark synth loop and short effects.
let ac: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, sfxBus: GainNode;
let musicOn = true, sfxOn = true;
let timer = 0, nextTime = 0, step = 0, playing = false;

function ctx(): AudioContext | null {
  if (!ac) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ac = new C();
    master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
    musicBus = ac.createGain(); musicBus.gain.value = musicOn ? 0.32 : 0; musicBus.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = sfxOn ? 0.55 : 0; sfxBus.connect(master);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

export function unlock() { ctx(); }
export function setMusic(on: boolean) { musicOn = on; if (ac) musicBus.gain.setTargetAtTime(on ? 0.32 : 0, ac.currentTime, 0.1); }
export function setSfx(on: boolean) { sfxOn = on; if (ac) sfxBus.gain.setTargetAtTime(on ? 0.55 : 0, ac.currentTime, 0.05); }

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function tone(freq: number, t: number, dur: number, type: OscillatorType, vol: number, bus: GainNode, attack = 0.01, cutoff = 0) {
  const a = ac!;
  const o = a.createOscillator(), gn = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  gn.gain.setValueAtTime(0, t);
  gn.gain.linearRampToValueAtTime(vol, t + attack);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node: AudioNode = o;
  if (cutoff) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
  node.connect(gn); gn.connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}

function noise(t: number, dur: number, vol: number, bus: GainNode, hp = 800) {
  const a = ac!;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const gn = a.createGain(); gn.gain.value = vol;
  src.connect(f); f.connect(gn); gn.connect(bus); src.start(t);
}

// Music: 96 bpm, 16th-note grid, a four-chord minor loop with a pad, a bass pulse and a twinkling arp.
const BPM = 96, SIXTEENTH = 60 / BPM / 4;
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]]; // Am F G Em
const ARP = [0, 1, 2, 1, 2, 0, 1, 2];

function schedule() {
  const a = ac!;
  while (nextTime < a.currentTime + 0.15) {
    const bar = Math.floor(step / 16) % CHORDS.length, s = step % 16;
    const ch = CHORDS[bar];
    if (s === 0) for (const n of ch) tone(mtof(n), nextTime, SIXTEENTH * 16, 'sawtooth', 0.035, musicBus, 0.6, 900);
    if (s % 4 === 0) {
      tone(mtof(ch[0] - 24), nextTime, SIXTEENTH * 3, 'triangle', 0.22, musicBus, 0.005);
      // soft kick
      const o = a.createOscillator(), gn = a.createGain();
      o.frequency.setValueAtTime(110, nextTime); o.frequency.exponentialRampToValueAtTime(40, nextTime + 0.12);
      gn.gain.setValueAtTime(0.35, nextTime); gn.gain.exponentialRampToValueAtTime(0.0001, nextTime + 0.18);
      o.connect(gn); gn.connect(musicBus); o.start(nextTime); o.stop(nextTime + 0.2);
    }
    if (s % 8 === 4) noise(nextTime, 0.05, 0.05, musicBus, 6000);
    if (s % 2 === 0) {
      const n = ch[ARP[(s / 2) % ARP.length]] + 12 + (Math.floor(step / 64) % 2 ? 12 : 0);
      tone(mtof(n), nextTime, SIXTEENTH * 1.8, 'square', 0.018, musicBus, 0.005, 2400);
    }
    nextTime += SIXTEENTH; step++;
  }
}

export function startMusic() {
  const a = ctx(); if (!a || playing) return;
  playing = true; nextTime = a.currentTime + 0.05;
  timer = window.setInterval(schedule, 40);
}
export function stopMusic() { playing = false; clearInterval(timer); }

export function sfxCapture(size: number) {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  const notes = size > 60 ? [69, 72, 76, 81, 84] : size > 20 ? [69, 72, 76, 81] : [72, 76, 79];
  notes.forEach((n, i) => tone(mtof(n), t + i * 0.055, 0.35, 'triangle', 0.16, sfxBus, 0.005));
}
export function sfxLeave() {
  const a = ctx(); if (!a) return;
  tone(mtof(64), a.currentTime, 0.08, 'sine', 0.06, sfxBus, 0.003);
}
export function sfxKill() {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  const o = tone(1200, t, 0.25, 'sawtooth', 0.12, sfxBus, 0.003, 3000);
  o.frequency.exponentialRampToValueAtTime(300, t + 0.22);
  noise(t, 0.15, 0.12, sfxBus, 2000);
  tone(mtof(84), t + 0.08, 0.3, 'triangle', 0.12, sfxBus);
}
export function sfxDeath() {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  const o = tone(400, t, 0.8, 'sawtooth', 0.16, sfxBus, 0.005, 1400);
  o.frequency.exponentialRampToValueAtTime(50, t + 0.7);
  noise(t, 0.5, 0.18, sfxBus, 300);
}
export function sfxClick() {
  const a = ctx(); if (!a) return;
  tone(mtof(76), a.currentTime, 0.06, 'sine', 0.08, sfxBus, 0.002);
}
export function sfxPower(kind: 'boost' | 'guard' | 'burst') {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  if (kind === 'boost') { const o = tone(300, t, 0.3, 'sawtooth', 0.1, sfxBus, 0.005, 2500); o.frequency.exponentialRampToValueAtTime(1200, t + 0.25); }
  else if (kind === 'guard') { [76, 83, 88].forEach((n, i) => tone(mtof(n), t + i * 0.04, 0.5, 'sine', 0.12, sfxBus, 0.01)); }
  else { noise(t, 0.25, 0.14, sfxBus, 500); [64, 71, 76, 83].forEach((n, i) => tone(mtof(n), t + i * 0.03, 0.3, 'triangle', 0.12, sfxBus)); }
}
// Soft two-note warning blip for a rival near your trail (called about once a second, so quiet and short).
export function sfxDanger() {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  tone(mtof(72), t, 0.09, 'sine', 0.06, sfxBus, 0.006);
  tone(mtof(67), t + 0.1, 0.12, 'sine', 0.05, sfxBus, 0.006);
}
// Bright rising arpeggio for hitting a map-share milestone (10/25/50/75%); higher levels add notes and a sparkle.
export function sfxMilestone(level: number) {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  const l = Math.max(0, Math.min(3, Math.round(level)));
  const notes = [72, 76, 79, 84, 88, 91].slice(0, 3 + l);
  notes.forEach((n, i) => tone(mtof(n), t + i * 0.07, 0.4 + l * 0.08, 'triangle', 0.13, sfxBus, 0.005));
  if (l >= 2) tone(mtof(96), t + notes.length * 0.07, 0.5, 'sine', 0.08, sfxBus, 0.005);
  if (l >= 3) [60, 67].forEach(n => tone(mtof(n), t, 0.7, 'sine', 0.1, sfxBus, 0.02));
}
// Clock tick for the last 10 seconds of a timed round; the final one is higher and louder.
export function sfxTick(final: boolean) {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  tone(mtof(final ? 88 : 81), t, 0.05, 'square', final ? 0.09 : 0.06, sfxBus, 0.001, 3500);
  noise(t, 0.02, final ? 0.05 : 0.03, sfxBus, 4000);
}
// Short sparkly achievement chime, higher and glassier than the capture arpeggio.
export function sfxChallenge() {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  [79, 83, 86, 91, 95].forEach((n, i) => {
    tone(mtof(n), t + i * 0.06, 0.45, 'sine', 0.11, sfxBus, 0.004);
    tone(mtof(n + 12), t + i * 0.06 + 0.02, 0.2, 'sine', 0.04, sfxBus, 0.003);
  });
  tone(mtof(67), t, 0.6, 'triangle', 0.08, sfxBus, 0.02);
}
// Gentle positive two-note confirm for finishing a training step.
export function sfxStep() {
  const a = ctx(); if (!a) return; const t = a.currentTime;
  tone(mtof(72), t, 0.18, 'triangle', 0.1, sfxBus, 0.005);
  tone(mtof(79), t + 0.09, 0.3, 'triangle', 0.1, sfxBus, 0.005);
}
