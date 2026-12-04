# Hexlume

**Status: v1.0 (December 2026).** Playable on desktop and phones, installable, plays offline.

Hexlume is a territory game on a glowing hex field. You're an orb of light. Leave your land and you draw a trail behind you. Loop back home and the trail, plus every hex inside the loop, lights up in your colour. Touch a rival's trail and they pop. But if anyone touches yours, or you cross it yourself, you pop instead. Your score is the share of the map that glows in your colour.

**Play:** https://hexlume.vercel.app · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Hexlume: claiming land on the hex field](docs/screenshot.png)

## How to play

- **Keyboard:** arrow keys or W A S D to steer. P or Esc pauses. Enter plays again.
- **Mouse:** point where you want to go.
- **Touch:** drag anywhere on the screen like a joystick.
- Close a loop to claim everything inside it. Small loops are safe. Big loops grab more, but your trail is out there longer.
- Cut a rival's trail to pop them. Their land goes free. If you swallow all of someone's land with a loop, they pop too.
- **Arenas:**
  - **Chill:** 8 slower bots.
  - **Classic:** 11 bots.
  - **Frenzy:** 15 quick bots on a bigger map.
- Each arena saves your best share of the map on your device.

## The bots

Every bot has a personality:

- **Timid** bots make small loops and run home early.
- **Builders** make medium loops.
- **Hunters** chase any trail they can reach before its owner gets home.
- **Reckless** bots go for huge loops and often pay for it.

Each bot plans a loop (out, sideways, home). It heads home early when an enemy gets near its trail, and it steers around its own trail and the world's edge. Popped bots respawn a few seconds later, sometimes under a new name.

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5471
npm test
npm run build      # base "/"
BASE_PATH=/play/hexlume/ npm run build   # or: npx vite build --base=/play/hexlume/
```

On Git Bash for Windows, set `MSYS_NO_PATHCONV=1` before passing `BASE_PATH`.

## How it works

Vite and TypeScript, drawn on a 2D canvas, with no runtime dependencies.

- `src/hex.ts` holds the axial hex grid, a hexagon of radius 28 to 34.
- `src/game.ts` holds the rules on a fixed 60 Hz step: smooth steering with a turn-rate limit, trails, captures, cuts, head-on bumps and swallowing.
- A capture floods outward from the map's edge through every hex you don't own. Whatever the flood can't reach is enclosed and becomes yours. On a hex grid, any two cells that touch share an edge, so a trail can never leak diagonally.
- `src/bot.ts` holds the bot brains. `src/render.ts` paints the glowing land, trails, orbs and particles.
- All music and sound effects are synthesised in code with Web Audio (`src/audio.ts`): an original dark synth loop, plus capture chimes, cuts and pops.
- `build/pwa-plugin.ts` writes a service worker that precaches the build relative to its own scope, so the same build works at `/` or under `/play/hexlume/`.

## Verification

- `npm test` (7 tests):
  - hex grid round-trips;
  - a loop captures its trail and the inside;
  - trails aren't land until the loop closes;
  - crossing your own trail;
  - cutting a rival frees their land;
  - swallowing;
  - a 12-bot arena running 4 minutes with land counts that stay consistent.
- `scripts/sim.ts` is a bot balance probe. Bots live about 30 to 60 seconds on average, and reckless bots live less.
- Headless Chromium (`scripts/smoke.mjs`) checked desktop, a 375 px phone and 812×375 landscape, with no horizontal scroll and no console errors.
- A separate AI agent play-tested the live site in a browser.
- Not tested: real phones, and how the music sounds on phone speakers.

## Known limitations

- Bots only. There is no online multiplayer yet.
- Best scores are stored per device (localStorage).

## Story

Part of Foundry's set of original takes on well-known genres for the Foundry Arcade, a hub of browser games aimed at roughly 11 to 13 year olds. Claiming land by looping a trail is a familiar .io idea. Hexlume's own pieces are the hex field, the light-orb look, the bot personalities, the arenas and the music.

All rights reserved; source is public to read.
