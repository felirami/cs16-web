# CS 1.6 Web — module contracts

This is an original, fan-made browser FPS inspired by Counter-Strike 1.6, built with Three.js.
No Valve assets (textures, sounds, models, maps-as-binary) are used. Everything is generated in code.
World scale: **1 unit = 1 metre**. Y is up. Ground is y = 0. Camera default looks down −Z at yaw 0.
`yaw` rotates around +Y: forward = (−sin(yaw), 0, −cos(yaw)). Positive yaw turns left (west at yaw 0).

The lead owns: `src/main.js`, `src/game.js`, `src/world.js`, `src/bots.js`, `src/input.js`, `src/fx.js`,
`src/config.js`, `src/utils.js`, `package.json`, `vite.config.js`, `README.md`.

Teammates own disjoint files (do not edit anyone else's files):
- **map**: `src/map.js`, `src/map/**`
- **weapons**: `src/weapons.js`, `src/viewmodel.js`, `src/weapons/**`
- **audio**: `src/audio.js`
- **ui**: `index.html`, `src/ui.js`, `src/styles.css`

Use Three.js `three@0.170.0` (already installed), plain ES modules, Vite 5. Do not add npm dependencies.
Everything must run offline from a local Vite bundle. Do not load external textures/fonts/models from the network.
Write clean, commented, production-quality code. Run `node --check` on your JS and test what you can.

---

## 1. Map module — `src/map.js`

```js
export function buildDust2(scene) -> MapData
export const MAP_NAME = 'de_dust2';
```

`buildDust2(scene)` adds its meshes to `scene` (or a group added to scene) and returns `MapData`.
It must NOT create lights/sky/fog/renderer (the lead does environment). It may add emissive materials and
small point lights for tunnels if desired (keep ≤ 3 lights).

### Coordinates and floor plan (must be exact enough for gameplay & bots)

Cells are 1 m × 1 m squares centred on integer `(x, z)` (footprint `[x-0.5,x+0.5] × [z-0.5,z+0.5]`).
The walkable union below is inclusive integer ranges; every listed rectangle must be walkable, and nothing
outside the union is walkable. Map extents roughly x ∈ [−38, 36], z ∈ [−38, 38].

```
T spawn            x[-8, 8]    z[28, 36]
CT spawn           x[-8, 8]    z[-36, -28]
Mid                x[-5, 5]    z[-28, 28]
Catwalk / short    x[5, 16]    z[-12, -6]       (connects mid to A site)
A site             x[12, 34]   z[-28, -8]
Long A             x[26, 34]   z[-8, 28]
Outside long       x[8, 34]    z[28, 36]
CT -> A corridor   x[8, 20]    z[-35, -28]
CT -> B corridor   x[-34, -8]  z[-35, -28]
B site             x[-36, -14] z[-28, -8]
Upper tunnels:     x[-24, -8]  z[28, 36]  (T spawn -> west)
                   x[-24, -16] z[16, 28]
                   x[-36, -16] z[10, 16]
                   x[-36, -28] z[-8, 10]   (exits into B site from south)
Lower tunnels:     x[-22, -5]  z[2, 8]     (from mid -> west)
                   x[-22, -16] z[-8, 2]    (exits into B site from south)
```

The union is one connected walkable area. Solid cells are everything else. Visual walls should be generated
from the boundary between walkable cells and solid cells (so the collision outline matches the visuals).
Add NO extra floor rectangles to `floorRects` beyond the union above (decoration planes that are not walkable
are fine, but must not look like an open route). Door chokepoints (see below) are still walkable floor; use
prop/wall colliders for the door leaves/frames.

Chokepoints you must build visually and collide:
- **Mid doors** at z ≈ −18, spanning the mid corridor, with a passable opening at x ∈ [−2, 2] (leaves partly open).
- **Long doors** near z ≈ 27.5 across the long corridor, opening at x ∈ [28, 32].
- **B doors** between CT→B corridor and B site near z ≈ −28, opening around x ∈ [−27, −21].
- **CT → A doorway** near z ≈ −28, opening around x ∈ [14, 18].
- Open doorways/archways at T-spawn → mid, T-spawn → outside long, catwalk entries, tunnel mouths, CT spawn
  connections. The walkable union is already the source of truth; just style the openings.

### Required props (visual + colliders)

Use boxes/crates etc. as **cover**, at sensible spots; keep all main routes ≥ 2.5 m clear. Do NOT block a
door opening, spawn, or corridor completely. Suggested: mid "xbox" crate stack near (2, 6); A-site crates and
a car near long/catwalk edges; B-site crates/"car"/barrels; long "blue container"; tunnel barrels. Bombsite
plant zones must stay mostly open. Every prop that should stop bullets/players gets entries in `colliders`.
Wall colliders must fully enclose the walkable union. Colliders are axis-aligned boxes only.

### MapData contract

```js
{
  name: 'de_dust2',
  group: THREE.Group,                  // all meshes added to scene
  floorSet: Set<string>,               // every walkable cell key `${x},${z}` (integers)
  floorRects: [ {minX,maxX,minZ,maxZ}, ... ],   // for radar; the rectangles above
  colliders: [                          // everything bullets/players collide with
    { minX,maxX,minY,maxY,minZ,maxZ,
      kind: 'wall'|'door'|'crate'|'car'|'barrel'|'prop'|'window'|'platform',
      blocksMove: true,                 // false for purely decorative overhead boxes
      blocksBullets: true,              // false only if intentionally shoot-through
      blocksNav: true                   // whether bots' A* must treat the footprint as blocked
    }, ...
  ],
  spawns: {
    T:  [ {x, z, yaw}, ... at least 8, spread inside T spawn, all facing roughly north ],
    CT: [ {x, z, yaw}, ... at least 8, spread inside CT spawn, all facing roughly south ]
  },
  buyZones: {
    T:  {minX,maxX,minZ,maxZ},          // T spawn rect
    CT: {minX,maxX,minZ,maxZ}           // CT spawn rect
  },
  bombsites: {
    A: { minX,maxX,minZ,maxZ, center:{x,z}, label:'A' },  // e.g. x[16,30] z[-25,-11]
    B: { minX,maxX,minZ,maxZ, center:{x,z}, label:'B' }   // e.g. x[-35,-17] z[-27,-11]
  },
  callouts: [ {minX,maxX,minZ,maxZ,label:'A Site'|'Long A'|'Mid'|'Catwalk'|'B Site'|'Upper Tunnels'|'Lower Tunnels'|'CT Spawn'|'T Spawn'|...}, ... ]
}
```

- `floorSet` must be generated from the union above (include every integer cell; walls/colliders then subtract).
- Colliders should be merged where possible (few hundred entries max). Boundary/wall colliders: thickness ~0.6–0.8,
  height 3.5–6. Door leaves should be colliders if they narrow passages. Each collision box should have
  `kind`, `blocksMove`, `blocksBullets`, `blocksNav`. Overhead beams/ceilings are visual only (not colliders unless needed).
- `spawns`: e.g. T at x −6,−3,0,3,6 × z 31/34, facing yaw 0; CT mirrored at z −31/−34, yaw Math.PI. Avoid props.
- `bombsites`: A around the center of A site; B around the center of B site. Keep the plant zone open.

### Visual brief (this is the hero deliverable — make it feel like de_dust2)

- Original procedural textures via `<canvas>` (no network): warm sandstone paving, mud-brick/plaster walls with
  painted patching, wooden crates/doors, worn painted site letters. Aim for a bright, sun-baked North-African town.
- Sand palette: ground #d7b77a → #b99862, walls #dcc495 / #c9a977 / #b98d5d with darker trim, wood #725233,
  dark metal #3c3d3e. Use MeshStandardMaterial (roughness ~0.85–1) with varied albedo/tint, optional bump maps.
- Add vertical interest: walls of varied heights (4–7 m), wall bases/skirting, cornices/parapets, buttresses/pilasters,
  wooden lintels, recessed dark windows with frames/shutters, awnings, archways, hanging signs, crates, barrels,
  crates with stenciled "A"/"B" markings, painted bombsite floor letter + colored spray boundary.
- Add out-of-bounds skyline: clustered sandstone buildings, a minaret/tower and satellite/radio mast, rooftop
  water tanks, subtle haze — visible above the walls. Nothing may be reachable (colliders enclose the map).
- Tunnel interiors (upper/lower) should be darker/covered with roof geometry, arches, hanging lamps; keep enough
  light to play. No physical ceilings blocking player jumps.
- Merge static geometry by material where practical (`BufferGeometryUtils.mergeGeometries` from
  `three/addons/utils/BufferGeometryUtils.js`) to keep the map under ~250 draw calls. Shadow flags: cast+receive
  on major walls/props, receive only on floor. Be mindful of shadow-map performance (map ≤ ~4k tris for colliders,
  merged meshes preferred).
- Add large, readable painted bombsite markers: a red/orange "A" on the A-site floor/crate and "B" on B site.
- Daytime sky is the lead's; keep materials tuned for warm sun + blue sky. Scene units metres; textures should
  use world-scale UVs so bricks/crates aren't blurry or absurdly tiled.

### Navigation expectations (lead builds A*)

- Keep at least 2.5 m clear around door chokepoints after colliders; all spawns and bombsite centers must be in
  walkable cells not covered by colliders.
- Bot blockers are derived from colliders with `blocksNav: true` inflated by ~0.4 m, so don't mark small benches
  as blockers if they'd close a chokepoint.
- Floor is flat y=0; no walkable ramps/platforms required. Raised visual stages are fine only if colliders make
  them non-walkable.

---

## 2. Weapons + viewmodels — `src/weapons.js`, `src/viewmodel.js`

### `src/weapons.js`

```js
export const WEAPONS = { [id]: WeaponDef, ... }   // 28 entries, ids listed below
export const WEAPON_IDS = Object.keys(WEAPONS);
export const BUY_CATEGORIES = [ ... ];            // optional helpers
```

`WeaponDef` fields (all required unless marked optional):

```js
{
  id, name, slot: 1|2|3|4|5,          // 1 primary, 2 pistol, 3 knife, 4 grenade, 5 C4
  category: 'pistol'|'shotgun'|'smg'|'rifle'|'sniper'|'mg'|'knife'|'grenade'|'c4',
  price: number,                       // 0 for knife/C4, grenades 200/300, weapons as CS 1.6
  damage: number,                      // per pellet/projectile (knife slash)
  pellets: number,                     // 1 except shotguns (M3 9, XM1014 6)
  magSize: number, reserveAmmo: number,
  cycleTime: number,                   // seconds between shots
  reloadTime: number,                  // seconds
  spreadDeg: number,                   // base inaccuracy half-angle (deg)
  moveSpreadDeg: number,               // extra spread at full run speed
  recoil: { up: number, side: number },// radians-ish view kick per shot (lead scales)
  rangeModifier: number,               // damage factor per 10 m (e.g. .97 rifles, .85 shotguns)
  armorPenetration: number,            // 0..1 fraction of damage that passes armor (AK .775, M4 .70, AWP .975)
  killReward: number,                  // CS 1.6-ish: pistols 300, SMG 600, shotgun 900, rifle 300, AWP 100, knife 1500
  auto: boolean,                       // hold-to-fire
  speed: number,                       // movement multiplier (rifle 1.0, AWP .82, SMG .95, knife 1.08)
  secondary: null | 'scope' | 'silencer' | 'burst' | 'stab',
  scopeFovs: [number, number]?,        // vertical FOVs for scoped view where secondary==='scope'
  burstCount?: 3, burstCycle?: number, // for secondary==='burst' (FAMAS, Glock 18 burst mode)
  defaultSuppressed?: boolean,         // true for m4a1 (rendered with can)
  teams: ('T'|'CT')[],
  description: string,                 // short flavour/role line for buy menu
  sound: 'pistol'|'heavy_pistol'|'smg'|'rifle'|'ak'|'shotgun'|'sniper'|'machinegun'|'silenced'|'knife',
  modelKey?: string,                   // optional extra hint for your own viewmodel builder
  stats?: { damageLabel, fireRateLabel, ... } // optional shown in buy UI; lead can derive
}
```

Required weapon ids (CS 1.6 set, 26 guns/knife/grenades + C4 = 28):
`knife, glock18, usp, p228, deagle, elites, m3, xm1014, mp5, tmp, p90, mac10, ump45, galil, famas,
ak47, m4a1, sg552, aug, scout, awp, g3sg1, sg550, m249, hegrenade, flashbang, smokegrenade, c4`.

Authentic-ish team restrictions:
- CT only: `usp, tmp, famas, m4a1, aug`
- T only: `glock18, elites, mac10, galil, ak47, sg552, g3sg1, sg550, c4`
- Both: everything else, grenades both sides.
- Secondary: usp/m4a1 `silencer`; scout/awp/g3sg1/sg550/sg552/aug `scope`; famas `burst`; glock18 `burst`; knife `stab`; others null.
- Approximate values (feel free to tune within CS 1.6 spirit):
  - knife: 25 dmg slash (cycle .4), speed 1.08, killReward 1500, secondary stab
  - glock18 25 dmg/20 mag/$400/400rpm; usp 34/12/$500/352rpm; p228 32/13/$600/400rpm; deagle 54/7/$650/267rpm (heavy recoil);
    elites 36/30/$800/300rpm (two pistols, damage per shot 36, alternate hands)
  - m3 20×9 pellets/8 mag/$1700/85rpm; xm1014 20×6/7/$3000/171rpm auto
  - mp5 26/30/$1500/750rpm; tmp 20/30/$1250/857; p90 21/50/$2350/857; mac10 29/30/$1400/800; ump45 30/25/$1700/600
  - galil 30/35/$2000/666; famas 30/25/$2250/666; ak47 36/30/$2500/600; m4a1 33/30/$3100/666;
    sg552 33/30/$3500/727 scope; aug 32/30/$3500/666 scope; scout 75/10/$2750/75rpm; awp 115/10/$4750/41rpm;
    g3sg1 80/20/$5000/240rpm scope; sg550 70/20/$4200/240rpm scope; m249 32/100/$5750/750rpm
  - hegrenade $300, flashbang $200, smokegrenade $300; c4 price 0.
- Grenade defs use sensible dummy weapon values (damage can hold HE max damage 98, etc.). `c4` slot 5.

### `src/viewmodel.js`

Self-contained first-person weapon rendering module (procedural Three.js models — no external assets).

```js
export class ViewModel {
  constructor();                         // builds own THREE.Scene, PerspectiveCamera, lights
  setAspect(aspect);                     // call on resize
  setWeapon(weaponId, opts = {});        // build/show viewmodel for id (opts.suppressed)
  setSuppressed(weaponId, suppressed);   // attach/detach suppressor visuals for usp/m4a1 (if current, rebuild/silencer)
  setVisible(visible);                   // hide completely (scoped)
  triggerFire();                         // kick + muzzle flash (flash for guns only)
  triggerReload(durationSeconds);        // lower/tilt + magazine motion, returns nothing; lead calls over time
  triggerEquip();                        // raise animation (~0.35s)
  triggerMelee(stab = false);            // knife swipe/stab
  triggerThrow();                        // grenade throw
  triggerInspect?();                     // optional
  update(dt, state);                     // state: { speed, onGround, crouch, moving, mouseDX, mouseDY, reloading }
  render(renderer);                      // renderer.clearDepth(); renderer.render(scene, camera)
  dispose?();                            // cleanup textures/geometries
}
export function buildWorldWeapon(weaponId); // THREE.Group for bots/dropped guns, real-world scale (metres),
                                            // barrel along −Z, grip near origin, cheap materials, no lights.
export const VIEWMODEL_META = { ... };      // optional
```

Visual quality bar: recognizable low-poly/distinct silhouettes for every weapon — wooden AK + curved mag,
M4 with carry handle/silencer, AWP green body + big scope, Deagle chunky, Scout slim, P90 bullpup, MP5, dual
Elites (two pistols in viewmodel, alternating fire kick if you track shot parity), shotguns, M249 box mag,
knife, grenades (HE/flash/smoke), C4. Add glove hands/forearms (dark gloves) holding each weapon so it doesn't
float. Use MeshStandardMaterial with metalness/roughness variety, warm-grey lighting, and a subtle gradient
backdrop-free transparent scene. Viewmodel must sit lower-right and look good at 16:9 and 16:10 without covering
the crosshair. Animate: idle sway/bob, walk bob, recoil spring, reload dip, equip raise, muzzle flash sprite/planes.
Keep it performant (reuse geometries/materials where sensible). Use own scene with separate lights (not main scene).
`renderer.autoClear` will be false when you render; call `renderer.clearDepth()` first. In `constructor`, use a
PerspectiveCamera with fov ~55, near .01, far 10, and position weapons roughly around (0.25, −0.25, −0.55)
(fine-tune). The lead calls setAspect on resize and renders viewmodel every frame after the main scene.

World weapon models must be game-ready, low-poly, compact and point forward along −Z, facing so a character
holding it in the right hand looks right. Share geometries/materials safely. Must not throw for any weapon id.

---

## 3. Audio — `src/audio.js`

Fully procedural Web Audio (no audio files, no network). Export a class and a singleton:

```js
export class AudioSys {
  constructor();
  unlock();                              // create/resume AudioContext (call on first user gesture); idempotent
  setMasterVolume(v);                    // 0..1
  setMuted(bool);
  get muted();
  // one-shots
  shot(weaponId, opts = {});             // opts: { suppressed, volume=1, pan=0, distance=0, isLocal=false }
  footstep(opts = {});                   // { volume, pan, distance, isLocal, surface }
  reload(weaponId);
  equip();                               // weapon draw
  emptyClick();
  hitMarker(headshot = false);
  knifeSwing(stab = false);
  knifeHit();
  hurt();                                // player took damage
  explosion(opts = {});                  // { distance, pan }
  grenadeBounce(opts = {});
  flashRing();                           // flashbang ringing
  bombTick(urgent = false, opts = {});   // opts { distance, pan }
  bombPlanted();
  bombExploded(opts = {});
  defuseStart();
  defused();
  actionDone();                          // generic positive sting (plant complete/pickup)
  uiClick();
  buy();
  uiDenied();
  roundStart();
  roundWin();
  roundLose();
  matchWin();
  matchLose();
  freezeTick(secondsLeft);               // optional subtle countdown tick
  ambientStart();                        // low wind / desert drone loop, fade in
  ambientStop();
  setAmbientIntensity(v);
}
export const audio = new AudioSys();     // singleton export
```

- Every method must be safe to call before `unlock()` (queue or no-op), after unlock, and if AudioContext is
  unsupported (no throw). Don't create the AudioContext until unlock() is called from a gesture.
- Gunshot profiles per weapon family (map ids yourself; must cover all gun ids, including suppressed pistols/M4,
  AWP booms, shotgun blasts, knife whoosh, grenade pin/throw). Use layered noise + filtered thump + mechanical
  clicks, a bit of random pitch/level variation, stereo panning. Positional volume should attenuate with
  `distance` (e.g. cutoff around 60 m for gunshots, less for footsteps); pan −1..1.
- Master chain: compressor + master gain to destination. Limit simultaneous gunshot voices sensibly (e.g. ≤ 14,
  drop quiet distant ones). Do not leak nodes; stop/disconnect sources. Pre-generate noise buffers once.
- Ambient loop: subtle desert wind (filtered noise) + faint tonal drone, starts via ambientStart after unlock.
  Provide a short musical sting generator for round start/win/lose (oscillator arpeggio, mixed low).
- Footsteps should have surface variants (sand default) with random pitch. Make local player's footsteps quieter
  than enemies' positional ones. Method signatures above are the complete contract.

---

## 4. UI — `index.html`, `src/ui.js`, `src/styles.css`

Full-screen game UI layered over `<canvas id="game-canvas">`. `index.html` must include:
- `<canvas id="game-canvas"></canvas>` and `<div id="ui-root"></div>` (or equivalent containers),
- `<script type="module" src="/src/main.js"></script>`,
- all overlay DOM the UI needs, loaded before main.js (lead's main initializes).
- `<meta name="viewport">`, page title, no external network fonts/assets (system font stacks + inline SVG/CSS only).

Export from `src/ui.js`:

```js
export class GameUI {
  constructor(callbacks);   // all callbacks optional; lead wires them
  // callback names:
  // onStart({ team:'T'|'CT', difficulty:'easy'|'normal'|'hard', sensitivity:number, volume:number })
  // onBuy(itemId)     // 'ak47' etc. or special 'kevlar'|'assaultsuit'|'defusekit'
  // onBuyClose()      // X / close button / B handled by lead
  // onResume(), onRestart(), onQuitToMenu(), onSensitivity(v), onVolume(v)
  // onPointerLockRequest()? (optional; lead handles lock on resume/deploy)
}
```

Required methods (exact names; lead calls them):

```js
showMenu(); hideMenu();
showHUD(); hideHUD();
setTeam(team);                                  // 'T'|'CT' tint/identity maybe
setScores({ ct, t, round, winsNeeded });        // top bar
setTimer(seconds, phase);                       // formatted mm:ss; phase: 'freeze'|'live'|'bomb'|'ended'; urgent color
setHealth(n); setArmor(n, hasHelmet); setMoney(n); setAmmo(mag, reserve); setWeapon(name, slotLabel);
setHint(text | null);                           // bottom hint / objective line; support newline
setBombBanner(text | null);                     // prominent center-top bomb status e.g. "BOMB PLANTED — 0:32"
setBuyHint(text | null);                        // small "[B] Buy menu" style hint
setAbility(text | null);                        // context prompt e.g. "[E] Hold to defuse the bomb" / "[E] Hold to plant"
setCrosshair({ visible, spread, color });       // spread in px (gap), color css
hitMarker(headshot);                            // brief X hit confirmation (white / red for headshot)
damageFlash(strength = 1);                      // red vignette pulse
flashScreen(strength = 1);                      // white flash fade (duration managed by UI)
setScope({ visible, opacity?, fovLabel? });     // sniper scope overlay with black vignette, reticle & lines
setActionProgress(label, value);                // value 0..1; null hides. Center-lower plant/defuse bar
setAlive(isAlive, message);                     // death overlay "ELIMINATED — spectating" vs clear
killFeed({ killer, victim, weaponName, headshot, killerTeam, victimTeam, playerInvolved, suicide });
clearKillFeed();
showBanner(title, subtitle, kind, durationMs = 2500);   // round intro / result / "BOMB PLANTED"; kind adds styling
hideBanner();
openBuy({ team, money, items, owned, armor, helmet, kit, slotsLeft?, grenadeCount? });
// items: [{ id, name, price, category, slot, description, stats:{...}, available, owned, affordable, special? }]
// Lead prepares items, including special items with category 'equipment': kevlar, assaultsuit, defusekit.
closeBuy();
updateBuy({ money, items });                  // optional refresh while open (lead may just call openBuy again)
openPause(); closePause();
showScoreboard(rows);                         // rows: [{name, team, kills, deaths, alive, money, isPlayer, hasBomb, hasKit}]
hideScoreboard();
showEnd({ winner, scoreCT, scoreT, rows, difficulty });   // match over screen with Play Again / Main Menu
hideEnd();
notify(text, kind = 'info');                  // toast (error/success/info), auto-dismiss ~2.5s
```

UI behavior:
- Main menu: full-screen overlay over the live 3D map background with a strong original visual identity. Game
  title ("CS 1.6 // WEB" or "COUNTER-STRIKE 1.6 WEB", subtitle "de_dust2 · 5v5 · Fan-made Three.js tribute"),
  team selection cards Terrorists / Counter-Terrorists (show which is selected), difficulty selector
  (Easy/Normal/Hard), sensitivity slider (default 1.2, range 0.2–4), volume slider (default 0.7), Deploy button,
  controls reference (WASD, mouse, LMB/RMB, R, 1–5, B, E, Space, Ctrl, Shift, Tab, Q), and a clearly legible
  disclaimer "Unofficial fan-made tribute · Not affiliated with Valve". Internal selection state is passed in
  `onStart`. Pressing Enter on menu can deploy.
- HUD: non-interactive (pointer-events none). Top center scoreboard with team names/scores + timer + round.
  Top-left radar (canvas 180×180 with id `radar-canvas`) — lead draws into it. Health/armor bottom-left,
  money top-left under radar, ammo bottom-right, weapon name. Crosshair centered (4 lines controlled by
  `--crosshair-gap` CSS var + center dot), hitmarker, scope overlay, flash overlay, damage vignette, action
  progress bar, banner, kill feed top-right, hint bottom-center, ability prompt, bomb banner top-center,
  buy hint, alive/spectator overlay. Use CSS transforms/opacity animations; no layout shift jitter.
  Make HUD readable at 1280×720 through 2560×1440 with `clamp()`/vw units. Use `aria-hidden` on decorative bits.
- Radar canvas: lead draws, you style its border and provide `<canvas id="radar-canvas" width="180" height="180">`.
- Buy menu: full-screen semi-transparent modal; header with team + money + time/close; category tabs
  (Pistols, SMGs, Rifles, Snipers, Shotguns, Machine guns, Grenades, Equipment); grid of cards showing weapon
  name, price, mini stat bars/numbers (damage, fire rate, magazine), owned state, owned/one-per-slot rules and
  can't-afford state; equipment cards for Kevlar / Kevlar + Helmet / Defuse Kit; detail panel on hover for
  description/flavor; close button / "B" label; click card emits onBuy(id) but never throws even if callback
  absent. Don't let unavailable items fire onBuy. `openBuy` must render `items` given; lead filters/adds
  specials. Quick keys: number keys maybe not necessary. If openBuy is called while already open, re-render and
  preserve selected category. Buy menu must be fully clickable with normal pointer (lead releases pointer lock).
- Scoreboard: modal table with T and CT sections, K/D, alive status, money, flags (bomb/kit), player highlight.
- Pause menu: "PAUSED" with Resume, sensitivity/volume sliders, controls list, Quit to Menu. Pause shown when
  pointer lock lost; hidden by lead on resume.
- End screen: VICTORY / DEFEAT with score and scoreboard, Play Again and Main Menu buttons. 
- Death overlay: subtle desaturated/dim layer + message, should not block pause or banner readability.
- All overlays hidden via a `hidden` class/attribute (display:none or visibility/opacity + pointer-events none) and
  don't intercept clicks unless visible. Buttons focus-visible outlines. Escape handling is lead's; UI just calls
  callbacks. None of the UI code should request pointer lock itself (lead does on callbacks).
- Keep JS UI code dependency-free (no imports from other project modules) and defensive (elements may exist
  before construction). `constructor(callbacks = {})` should query DOM and wire listeners. expose `.root` if needed.
- Styling: modern tactical HUD, not a generic bootstrap look. Condensed uppercase typography using system fonts
  (`"Bahnschrift", "DIN Alternate", "Arial Narrow", "Helvetica Neue", Arial, sans-serif`), dusty amber/teal
  palette echoing de_dust2 (sand #d9b36c, CT cool blue #69a7c9, T warm orange #d58a45), dark translucent panels,
  subtle scanline/noise texture via CSS gradients, crisp hairlines, restrained glow. Responsive to 16:9 and 16:10.

---

## Integration notes for the lead

- Modules are ES modules imported by lead. Teammates must not import lead files that don't exist yet.
- Do not edit `INTERFACES.md`, package files, or any file outside your scope. If a contract is ambiguous or
  impossible, implement the most reasonable version and note it in your final report. Report exactly what you
  built, the files, and how you checked it.
