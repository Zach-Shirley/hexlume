# Hex Territory.io

**Status: v1.11 (December 2026).** Playable on desktop and phones, installable, plays offline.

Hex Territory.io is a territory game on a glowing hex field. You're an orb of light. Leave your land and you draw a trail behind you. Loop back home and the trail, plus every hex inside the loop, lights up in your colour. Touch a rival's trail and they pop. But if anyone touches yours, or you cross it yourself, you pop instead. Your score is the share of the map that glows in your colour.

**Play:** https://zach-shirley.github.io/hexlume/ (mirror: https://hexlume.vercel.app) · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Hex Territory.io: claiming land on the hex field](docs/screenshot.png)

## How to play

- **Keyboard:** arrow keys or W A S D to steer. P or Esc pauses. Enter plays again.
- **Mouse:** point where you want to go.
- **Touch:** drag anywhere on the screen like a joystick.
- **Your first game** teaches as you play: four short prompts at the bottom of the screen, a longer shield, and no penalty for crossing your own trail until you've closed a loop.
- **Training** (🎯 on the menu, also offered from How to play): a guided first game on a small map in five steps: leave your land, close a loop, grow to 6%, grab a power-up, and cut a slow practice bot's trail. Your trail can't be cut while you learn. A gold arrow points the way.
- Close a loop to claim everything inside it. Small loops are safe. Big loops grab more, but your trail is out there longer.
- When you spawn, a dashed ring shields your trail (and stops bumps) for a few seconds (15 in Chill, 10 in Classic, 6 in Frenzy). Use it to grab land fast.
- Cut a rival's trail to pop them. Their land goes free. If you swallow all of someone's land with a loop, they pop too.
- **The Tyrant** (Endless in Classic and Frenzy): once you hold 45% (Classic) or 35% (Frenzy), a crowned rival tears a base out of your land and carves toward you, hunting only your trail. It has hearts (Frenzy 3, Classic 2; one fewer on Easy, one more on Hard, two more on Expert). Each cut of its trail costs it a heart and a few seconds of shield. Looping round its base doesn't swallow it. Beat it and it comes back with an extra heart once you hold 75% (Frenzy) or 85% (Classic); if you never beat it, it gets angrier instead. You can't own every hex while it holds land.
- **The last stand:** from that same share, when there's no open ground left, rebels rise out of your land, far from you (12 in Frenzy, 6 in Classic), and at least 5 (Frenzy) or 3 (Classic) bots stay in play until they run out.
- **Achievements** (🏅 Goals on the menu): 16 lasting goals, such as beating the Tyrant, owning every hex, 10 cuts in a game, or surviving 3 minutes against Expert bots. Some unlock orb styles: **Crown** for beating the Tyrant, **Sun** for owning every hex, and **Prism** for any 8 achievements.
- **Map size:** Normal, or **Big**: 35% wider with half again as many bots (Frenzy Big is 24 bots on 6,487 hexes).
- **Arenas:**
  - **Chill:** 8 slower bots.
  - **Classic:** 11 bots.
  - **Frenzy:** 15 quick bots on a bigger map.
- **Modes:**
  - **Endless:** one life, go as big as you can. When you pop, the game freezes and offers **one revive per run**: you come back on whatever of your land nobody has taken yet, with a short shield. Own all 100% of the map, in any mode, and you win on the spot.
  - **Blitz:** a 3-minute round where you respawn after popping. The most land at the buzzer wins.
  - **Teams:** 3 minutes, three colour teams, you plus bots against bots. Teammates can't cut, bump or rob each other, and the team with the most land wins.
- **Maps:**
  - **Hive:** one big open hex.
  - **Crater:** a pit in the middle.
  - **Petals:** six pits.
  - **Rift:** two halves joined by three bridges.
  - **Atoll:** a ring, a central island and three causeways.
  - **Comb:** lots of little pits.
  - **Star:** six sharp points.
  - **Swirl:** three curling walls.
  - **Lanes:** two long walls split the field into three lanes, open at both ends.
  - **Fins:** six short walls jut in from the rim, with small stubs nearer the middle.
  - Pits count as enclosable: loop around one and you claim the land around it.
- **Daily challenges:** the menu shows three missions for today (easy, medium, hard), the same for everyone on that date. Examples: cut 3 rivals in one game, claim 60 hexes with one loop, stay alive for 90 seconds, win a Blitz or Teams round. Progress counts from any arena or mode, and a toast pops the moment you finish one.
- **Orb styles:** Glow and Halo are free. Star unlocks at 8% of the map, Gem at 15%, Orbit at 25% or a Blitz win, and Comet after 6 daily challenges.
- **Power-ups** float on open ground (you can turn them off in Game setup):
  - **Boost:** 45% faster for 4 s.
  - **Guard:** your trail can't be cut for 6 s.
  - **Burst:** claims the hexes around you on the spot.
  - Bots grab them too.
- **Beacons:** four lights stand on the map, in new places each game. Fly over one and get home, and its power is yours for as long as you hold its hex. Rivals want them too. Until you hold one, a badge points to the nearest. Icons under your score show who holds each.
  - 💨 **Wind:** 12% faster.
  - 🌱 **Bloom:** your land grows into open ground by itself, one hex every 1.2 s.
  - 🛡️ **Ward:** each new trail can't be cut for its first 2 s.
  - ⚔️ **Blade:** cut a rival and take the nearest half of their land.
  - Turning power-ups off in Game setup turns beacons off too.
- **Bot difficulty** (Easy, Normal, Hard or Expert) is set apart from arena size. It scales bot speed, reaction time, how hard they hunt you, how long your spawn shield lasts and how careful they are. Easy, Hard and Expert keep their own best scores, and so do Big maps.
- Sound cues: a soft warning blip when a rival is about to reach your trail, chimes for 10/25/50/75% and finished challenges, and a ticking clock in the last 10 seconds of Blitz and Teams.
- When a rival closes in on your trail, a red ring and **!** mark it. If it's off screen, a red arrow on the screen edge points at it. When it's very close, the screen edge pulses red.
- Each arena and mode saves your best share of the map on your device. **Records** keeps your best games (name, arena, mode, map, difficulty and date), with All, Endless, Blitz and Teams tabs.

## The bots

Every bot has a personality:

- **Timid** bots make small loops and run home early.
- **Builders** make medium loops.
- **Hunters** chase any trail they can reach before its owner gets home.
- **Reckless** bots go for huge loops and often pay for it.

Arenas also set how hard bots hunt you. Chill and Classic bots steer around your trail unless they're hunting, and nobody hunts you right after you spawn.

Each bot plans a loop (out, sideways, home). It heads home early when an enemy gets near its trail, and it steers around its own trail and the world's edge. Popped bots respawn a few seconds later, sometimes under a new name. A bot that joins mid-game lands on open ground away from you, and can't pop anyone for its first 4 seconds (it looks faded until then). Fewer bots come back as one player's share of the map grows: if you own half of a Chill map, about 4 of its 8 bots return. Teams keeps its full count.

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5931
npm test
npm run build      # base "/"
BASE_PATH=/play/hexlume/ npm run build   # or: npx vite build --base=/play/hexlume/
```

On Git Bash for Windows, set `MSYS_NO_PATHCONV=1` before passing `BASE_PATH`.

## How it works

Vite and TypeScript, drawn on a 2D canvas, with no runtime dependencies.

- `src/hex.ts` holds the axial hex grid, a hexagon of radius 28 to 34.
- `src/game.ts` holds the rules on a fixed 60 Hz step: smooth steering with a turn-rate limit (the human turns about twice as tight as bots, tight enough for a U-turn about one hex wide that never crosses its own trail), trails, captures, cuts, head-on bumps and swallowing.
- A capture floods outward from the map's edge through every hex you don't own. Whatever the flood can't reach is enclosed and becomes yours. On a hex grid, any two cells that touch share an edge, so a trail can never leak diagonally.
- `src/bot.ts` holds the bot brains. `src/render.ts` paints trails, orbs and particles, over land that `src/tiles.ts` paints once into tiles and repaints only where it changes hands.
- All music and sound effects are synthesised in code with Web Audio (`src/audio.ts`): an original dark synth loop, plus capture chimes, cuts and pops.
- `build/pwa-plugin.ts` writes a service worker that precaches the build relative to its own scope, so the same build works at `/` or under `/play/hexlume/`.

## Verification

- `npm test` (34 tests):
  - hex grid round-trips;
  - a loop captures its trail and the inside;
  - trails aren't land until the loop closes;
  - crossing your own trail;
  - cutting a rival frees their land;
  - swallowing;
  - the spawn shield;
  - Guard, Boost, Burst and pickup collection;
  - every map (all ten) is one connected piece with room to spawn;
  - teammates can't cut or rob each other;
  - a loop around the Crater pit claims the ring;
  - a 12-bot arena running 4 minutes with land counts that stay consistent;
  - daily challenges are the same for a given date, three different kinds, and score a game correctly.
- `scripts/sim.ts` is a bot balance probe. Bots live about 30 to 60 seconds on average, and reckless bots live less.
- Headless Chromium (`scripts/smoke.mjs`) checked desktop, a 375 px phone and 812×375 landscape, with no horizontal scroll and no console errors.
- A separate AI agent (Sonnet) play-tested the live site in a browser. Fixes for its findings shipped:
  - New players were cut within seconds in Classic and Frenzy. That led to the spawn shield, a later start for bot hunting, and bots that steer around your trail in Chill and Classic.
  - The landscape-phone menu didn't fit. It now uses a two-column layout.
  - The sound toggles now say On or Off.
- A Haiku agent play-tested v1.1 on the live site and said ship. Fixes for its notes shipped: Blitz placing now matches the HUD board, the shield also stops head-on bumps, and locked styles show a 🔒.
- A final Haiku play-test of v1.2 (Teams, Records, Atoll, Comb) found that crossing a teammate's trail took the trail over. Teammate trails now stay with their owner. Team names on the phone board no longer get cut off, and Teams records are labelled as your own share.
- A final Haiku play-test of v1.3 (power-ups, difficulty, Star, Swirl, records tabs) found two problems, both fixed. A rival crossing a Guard-protected trail used to take that cell over. And a stale game-over timer could, in principle, fire into the next game.
- v1.4 daily challenges were checked in headless Chromium: the menu and setup fit at 1280×800, 375×667, 360×640 and 812×375; finishing a mission mid-game shows a toast, the game-over screen lists it, and it's saved.
- v1.5 Training was run start to finish by an autopilot in headless Chromium on desktop and a 375×667 phone. Threat markers were captured in a Hard Frenzy game.
- Not tested: real phones, and how the music sounds on phone speakers.

## Known limitations

- Bots only. There is no online multiplayer yet.
- In Teams, your own play counts: `scripts/teamsim.ts` shows bot-only teams come out even, so a team with an idle player falls behind.
- Best scores are stored per device (localStorage).

## Story

Part of Foundry's set of original takes on well-known genres for the Foundry Arcade, a hub of browser games aimed at roughly 11 to 13 year olds. Claiming land by looping a trail is a familiar .io idea. Hex Territory.io's own pieces are the hex field, the light-orb look, the bot personalities, the arenas and the music.

All rights reserved; source is public to read.
