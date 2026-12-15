# CS 1.6 // WEB — de_dust2

An original, fan-made browser FPS tribute to **Counter-Strike 1.6**, built with **Three.js** and **Vite**.
Everything you see and hear is generated in code: the de_dust2-inspired map, procedural textures, all weapon
viewmodels, world models, characters, particles, and the complete Web Audio soundscape. No Valve assets, no
external textures, no network requests, and no Blender files are required.

> Unofficial fan-made tribute · Not affiliated with Valve. Counter-Strike and de_dust2 are trademarks of Valve Corporation.

![Main menu](docs/screenshots/menu.jpg)

## Play now

Requires Node.js 18+ and a desktop browser with WebGL 2 and Pointer Lock (Chrome, Edge, Firefox, or Safari).
Best with a mouse and keyboard. A dedicated GPU is recommended (the headless software renderer is slow, as expected;
real hardware runs the scene at 60 fps).

```bash
npm install
npm run dev
# open http://127.0.0.1:5173/
```

Production build:

```bash
npm run build
npm run preview
# open http://127.0.0.1:4173/
```

Click **DEPLOY** (or press Enter), allow pointer lock, then play. If the browser blocks pointer lock, press
**Resume** on the pause screen or click the canvas again.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move (Quake-style acceleration / counter-strafing) |
| Mouse | Look |
| Left click | Fire / slash / throw overhand |
| Right click | Scope, silencer, burst toggle / stab / underhand throw |
| `R` | Reload |
| `1` `2` `3` `4` `5` | Primary · Secondary · Knife · Grenades (cycles) · C4 |
| `Q` | Last weapon |
| Mouse wheel | Cycle weapons |
| `E` (hold) | Plant C4 (C4 equipped, in a bombsite) / defuse planted C4 |
| `B` | Open / close the buy menu (buy zone + buy window) · `1`–`8` switch tabs · arrows navigate · `Enter` purchases |
| `Tab` (hold) | Scoreboard |
| `Space` | Jump |
| `Ctrl` or `C` | Crouch (hold) |
| `Shift` | Walk silently |
| `Esc` | Pause / release pointer lock |

## What is in the game

### de_dust2, rebuilt as an original Three.js map
- The classic dust2 flow: **T Spawn, Upper Tunnels, Lower Tunnels, Upper B, B Site, CT Spawn, CT→B, Mid,
  Mid Doors, Catwalk/Short A, A Site, Long A, Long Doors, Outside Long, CT→A**.
- A 3477-cell navigation-accurate floor plan with sandstone walls, arches, timber doors, chokepoints, crates,
  cars, the blue cargo container, carpets, signs, palms, a minaret, watchtower, radio mast, and an out-of-bounds
  skyline.
- Fully authored and verified in code: doors, props, spawn points, buy zones, bombsites, callout volumes and
  collision/nav geometry all agree with the visual map. Shadows, warm sun, sky dome and atmospheric haze sell the
  bright North-African town look.

### All 28 CS 1.6 loadout items, implemented
- **Pistols:** Glock-18 (burst), USP .45 (silencer), P228, Desert Eagle, Dual Berettas
- **Shotguns:** M3 Super 90, XM1014
- **SMGs:** MP5 Navy, TMP, P90, MAC-10, UMP45
- **Rifles:** Galil, FAMAS (burst), AK-47, M4A1 (removable silencer), SG 552 (scope), AUG (scope)
- **Snipers:** Scout (2-stage scope), AWP (2-stage scope), G3SG1, SG 550
- **Machine gun:** M249
- **Melee / utility:** Knife (slash + stab + backstab), HE grenade, Flashbang, Smoke grenade, C4

Every gun has its own model, fire rate, magazine, prices, damage, range falloff, armor penetration, recoil pattern,
spread / movement inaccuracy, kill reward, reload timing, and team restrictions. Authentic secondary modes work:
AWP/Scout/auto-sniper dual zoom, AUG/SG552 scopes, M4/USP silencers, Glock/FAMAS burst fire, Dual Elites alternating
hands, knife slash/stab, overhand and underhand grenade throws.

### Real round-based 5v5 play vs bots
- You + 4 bot teammates against 5 enemy bots.
- **Freeze time → live round → round end → next round**; first team to **8 rounds** wins.
- **Terrorist objective:** plant the C4 at A or B and defend it until it detonates (35 s).
- **Counter-Terrorist objective:** stop the plant, or defuse it (10 s, 5 s with a defuse kit) before it explodes.
- **Elimination, timer, defuse, detonation** win conditions; if the bomb is planted the round continues even if
  every Terrorist dies. Bomb carrier death drops the C4, which teammates can recover.
- Bot roles: CT site holders, T execute squads and carrier, post-plant defenders, retakers/defusers. When you
  carry the C4 as a Terrorist, your squad escorts you and automatically adjusts when you commit to a site.
- If you die you can spectate living teammates (click / scroll / arrow keys) while the bots finish the round.

### Economy, buys and equipment
- Start with $800; win $3250, loss bonuses from $1400 to $3400, plant bonus $800, per-weapon kill rewards.
- `B` opens the armory anywhere in your spawn buy zone during freeze time and the first 30 seconds of the round.
- Buy weapons, armor, or utility with full CS 1.6 team restrictions, price tiers, item availability, owned
  states and live affordability. **Kevlar ($650)**, **Kevlar + Helmet ($1000)** and **Defuse Kit ($200, CT only)**.
- Survivors keep their loadout, armor, helmet, kit and grenades; if you die you respawn next round with your
  default sidearm. Grenades are limited to 4 total and per-type carry limits (1 HE, 2 flash, 1 smoke).

### Feel and presentation
- First-person viewmodels for all 28 items with idle sway, walk bob, recoil spring, muzzle flash, reload and equip
  animations, knife swings, and grenade throws ─ drawn as a separate overlay layer so they never clip into walls.
- Procedural HUD: TACMAP radar (rotating map, teammates, spotted enemies, bomb, smokes), round/timer bar, health,
  armor/helmet, money, weapon/ammo, dynamic crosshair, hit-markers, headshot/armor logic, kill feed, bomb banner,
  buy/plant/defuse prompts, action progress bar, damage vignette, flash overlay and red-dot optics with sniper scope
  overlays.
- Full procedural Web Audio: per-weapon gunshots (all 23 guns, including suppressed variants), reload foley,
  footsteps with surfaces, hit markers, knife sounds, grenade bounces/explosions, flashbang tinnitus, C4 beeps,
  defuse timers, round and match stings, and an ambient desert wind/drone bed. Positional panning and distance
  attenuation.
- Bots have **Easy / Normal / Hard** profiles for reaction time, aim error, turn speed, burst discipline, strafing,
  vision range and headshot chance.

## Screenshots

| | |
| --- | --- |
| ![T Spawn](docs/screenshots/spawn.jpg) | ![A Site](docs/screenshots/a-site.jpg) |
| ![B Site](docs/screenshots/b-site.jpg) | ![AWP Scope](docs/screenshots/scope.jpg) |
| ![Long A](docs/screenshots/long.jpg) | ![Buy Menu](docs/screenshots/buy.jpg) |
| ![Scoreboard](docs/screenshots/scoreboard.jpg) | ![Match End](docs/screenshots/end.jpg) |

## How it is built

```
src/
  main.js          Renderer/scene boot, environment, pointer-lock flow, render loop, debug hooks
  game.js          Match/round state machine, human controller, combat, economy, C4, grenades, radar, UI sync
  world.js         Collision queries, ray casts, A* navigation, buy zone/bombsite helpers
  bots.js          Procedural bot character + tactical bot AI (perception, aiming, bursts, objectives, defuse)
  fx.js            Tracers, impact decals, blood/dust particles, explosions, flashbangs, smoke clouds
  weapons.js       All 28 weapon definitions + derived helpers
  viewmodel.js     First-person viewmodel scene/camera/lights and public API
  weapons/         Procedural gun models, gloved hands, parts batching, materials
  map.js, map/     de_dust2 layout, textures, merged geometry, walls, doors, props, skyline, verification
  audio.js         Complete procedural Web Audio engine
  ui.js            GameUI controller (menus, HUD, buy armory, pause, scoreboard, end screen, toasts)
  config.js        Tunables, bot difficulty profiles
  environment.js   Sky dome, sun, shadows, fog, desert backdrop
  input.js         Keyboard/mouse/pointer-lock input
styles.css         Full UI design system (no external fonts/assets)
index.html         UI markup (canvas + overlays + inline SVG icons)
INTERFACES.md      Module contracts used while building the project
```

The map geometry is merged into ~70 batches (≈60 draw calls including the shadow pass on the main scene) and all
textures are generated with `<canvas>`. The audio engine uses layered Web Audio voices with a compressor/limiter,
voice budgets, air-absorption filtering and stereo panning. UI typography uses system font stacks only.

### No Blender needed
Every model is built procedurally in Three.js from boxes, cylinders, capsules, extrusions and merged part batches.
The viewmodels share a self-contained studio-lit scene with a baked PMREM environment for metal reflections. The
map's textures (paving, plaster, brick, wood, crates, signage, carpets, palms, windows, sky) are painted to canvases
at load time.

## Testing

```bash
npm test                # weapon catalogue/model checks + map data/collision/navigation verification
npm run test:e2e        # browser flow smoke test (uses installed Chrome + playwright-core; starts preview if needed)
```

`npm test` currently runs 2691 weapon/catalog/geometry checks and 5639 map/nav/collision checks.

Manual checklist that is covered by the e2e and manual test passes:
- deploy from the menu with either side and all difficulties; pointer lock acquired and released cleanly;
- open/close buy menu with `B`, buy weapons/armor/grenades with the mouse, see money/loadout update;
- move, jump, crouch, shoot, reload, switch slots, scope, toggle silencer/burst, fire all weapon families;
- pause with `Esc`, resume via button/`Esc`, hold `Tab` for the scoreboard;
- plant at A and B, defuse with/without kit, drop/recover C4, experience detonation and match end;
- bots navigate to sites, fight, plant, retake/defuse, and progress through the full first-to-8 match.

## Deliberate differences / known limitations
- This is an original, compact re-imagining, not a reimplementation of GoldSrc. Weapon numbers are tuned in the
  spirit of CS 1.6, not extracted from it.
- Friendly fire is off for bullets and grenades; your own HE grenade and flashbang can still hurt/blind you.
- Bullets do not penetrate walls/doors; shotgun pellets are separate hitscan rays.
- Bots use firearms only (no bot grenades), and buy their round loadout automatically rather than using the economy.
- Bots do not use ladders/boosts; there is no fall damage, no movement-based stamina, and no hostage mode.
- Only **de_dust2** is included; there is no online multiplayer, chat, or map voting.
- Arena architecture, art, names aside from the factual weapon names, and audio are original fan-made work.
- The headless Chromium used for automated screenshots renders in software and is many times slower than a normal
  desktop browser with a GPU.

## Credits
Built as a single-session team project with a lead engineer and four specialist agents (map, weapons, audio, UI).
Engine: Three.js r170. Tooling: Vite 5, playwright-core for verification. All code and procedural assets were created
for this project and are provided for personal/educational use; Counter-Strike is a trademark of Valve Corporation.
