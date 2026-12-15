/**
 * Browser smoke test for CS 1.6 // WEB.
 *
 * Usage:
 *   npm run dev            (or npm run preview) in one terminal
 *   npm run test:e2e       in another
 *
 * If no server is reachable at CS16_URL (default http://127.0.0.1:4173/) the script
 * starts `vite preview` itself. It needs a locally installed Chrome/Chromium and
 * playwright-core (already in devDependencies). Set CHROME_PATH to override discovery.
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.CS16_URL || 'http://127.0.0.1:4173/').replace(/\/?$/, '/');
let childServer = null;
let passed = 0;
let failed = 0;
const failures = [];
const pageErrors = [];

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}${detail ? '  — ' + detail : ''}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? '  — ' + detail : ''}`);
  }
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  throw new Error('No Chrome/Chromium found. Set CHROME_PATH to a Chromium-based browser executable.');
}

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  let url = BASE;
  if (!(await reachable(url))) {
    const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
      throw new Error('No server reachable and dist/index.html is missing. Run `npm run build` first or start `npm run dev`.');
    }
    childServer = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
      cwd: ROOT,
      stdio: 'ignore',
    });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (await reachable(url)) break;
    }
    if (!(await reachable(url))) throw new Error('Could not start vite preview.');
  }

  const executablePath = findChrome();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (err) => pageErrors.push(`pageerror: ${err.stack || err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(`console.error: ${msg.text()}`);
  });

  console.log(`\nLoading ${url} ...`);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__cs16, null, { timeout: 90000 });
  await page.waitForTimeout(500);

  // ---------------------------------------------------------------- boot + menu
  const boot = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    const stats = c.map.group.userData.dust2Stats;
    return {
      phase: g.phase,
      name: c.world.name,
      floor: c.world.floorSet.size,
      colliders: c.world.colliders.length,
      batches: stats && stats.meshes,
      menuVisible: !document.getElementById('menu').hidden,
      hudHidden: document.getElementById('hud').hidden,
      radar: !!document.getElementById('radar-canvas'),
      menuTitle: document.getElementById('menu-title')?.textContent || document.title,
    };
  });
  console.log('\n[menu + boot]');
  check('game booted and exposes the debug surface', !!boot);
  check('de_dust2 map loaded', boot.name === 'de_dust2' && boot.floor > 3000 && boot.colliders > 150, `${boot.floor} cells, ${boot.colliders} colliders, ${boot.batches} batches`);
  check('menu visible, HUD hidden, radar canvas present', boot.menuVisible && boot.hudHidden && boot.radar);
  check('phase is menu before deploy', boot.phase === 'menu');

  // ---------------------------------------------------------------- deploy / pointer lock
  await page.click('#deploy-btn');
  await page.waitForTimeout(900);
  let flow = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    return {
      phase: g.phase,
      round: g.round,
      team: g.human.team,
      pointerLocked: document.pointerLockElement === document.getElementById('game-canvas'),
      paused: g.paused,
      inputEnabled: c.input.enabled,
      menuHidden: document.getElementById('menu').hidden,
      hudHidden: document.getElementById('hud').hidden,
      pauseOpen: c.ui.state.pauseOpen,
      weapon: g.ws?.id,
      c4: g.inv.c4,
    };
  });
  if (!flow.pointerLocked) {
    // Some automated/remote environments cannot grant Pointer Lock. Keep testing.
    console.log('  note pointer lock was not granted; using the debug play bypass');
    await page.evaluate(() => window.__cs16.forcePlay());
    await page.waitForTimeout(150);
    flow = await page.evaluate(() => {
      const c = window.__cs16;
      const g = c.game;
      return {
        phase: g.phase,
        round: g.round,
        team: g.human.team,
        pointerLocked: document.pointerLockElement === document.getElementById('game-canvas'),
        paused: g.paused,
        inputEnabled: c.input.enabled,
        menuHidden: document.getElementById('menu').hidden,
        hudHidden: document.getElementById('hud').hidden,
        pauseOpen: c.ui.state.pauseOpen,
        weapon: g.ws?.id,
        c4: g.inv.c4,
      };
    });
  }
  const lockOk = !!flow.pointerLocked;
  check('round 1 starts in freeze time', flow.phase === 'freeze' && flow.round === 1, `${flow.phase}, round ${flow.round}`);
  check('HUD shown, menu hidden, simulation running', !flow.hudHidden && flow.menuHidden && !flow.paused && flow.inputEnabled);
  check('Terrorist default loadout (Glock-18 + C4)', flow.team === 'T' && flow.c4 === true && flow.weapon === 'glock18');
  check('pointer lock acquired', flow.pointerLocked, flow.pointerLocked ? '' : 'pointer lock unavailable in this environment');

  // Stop real-time rendering so the software renderer doesn't slow the simulation.
  await page.evaluate(() => window.__cs16.setRenderLoopPaused(true));

  // ---------------------------------------------------------------- buy menu
  console.log('\n[buy menu]');
  await page.keyboard.press('b');
  await page.evaluate(() => window.__cs16.stepSim(0.05, 1 / 30));
  await page.waitForTimeout(200);
  let buy = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    return {
      open: g.buyOpen,
      paused: g.paused,
      overlay: !document.getElementById('buy-menu').hidden,
      pointerLocked: document.pointerLockElement === document.getElementById('game-canvas'),
      pauseOpen: c.ui.state.pauseOpen,
      cards: document.querySelectorAll('#buy-grid .buy-card').length,
      tabs: [...document.querySelectorAll('#buy-tabs .buy-tab')].map((e) => e.textContent.trim()),
    };
  });
  check('B opens the buy menu and releases pointer lock without opening pause', buy.open && buy.overlay && !buy.pauseOpen && !buy.pointerLocked);
  check('buy menu renders categories and items', buy.cards > 0 && buy.tabs.length >= 4, `${buy.tabs.length} tabs, ${buy.cards} cards in default tab`);
  await page.click('#buy-tabs [data-category="equipment"]');
  await page.waitForTimeout(80);
  await page.click('#buy-grid [data-item-id="kevlar"]');
  await page.waitForTimeout(120);
  const purchase = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    return {
      armor: g.inv.armor,
      money: g.inv.money,
      buyOpen: g.buyOpen,
      buyMoneyText: document.getElementById('buy-money')?.textContent,
      hudMoney: document.getElementById('money-value')?.textContent,
    };
  });
  check('clicking Kevlar buys it and updates HUD/buy money', purchase.armor === 100 && purchase.money === 150 && purchase.buyMoneyText === '$150' && purchase.hudMoney === '$150', `armor=${purchase.armor}, money=${purchase.money}`);
  await page.keyboard.press('b');
  await page.waitForTimeout(800);
  const readBuyClosed = () => page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    return {
      open: g.buyOpen,
      paused: g.paused,
      pointerLocked: document.pointerLockElement === document.getElementById('game-canvas'),
      pauseOpen: c.ui.state.pauseOpen,
      inputEnabled: c.input.enabled,
    };
  });
  let buyClosed = await readBuyClosed();
  if (!buyClosed.pointerLocked && !buyClosed.inputEnabled) {
    await page.evaluate(() => window.__cs16.forcePlay());
    await page.waitForTimeout(100);
    buyClosed = await readBuyClosed();
  }
  check('B closes the buy menu and returns to play', !buyClosed.open && buyClosed.inputEnabled, `locked=${buyClosed.pointerLocked}, paused=${buyClosed.paused}`);

  // ---------------------------------------------------------------- go live, move, shoot
  console.log('\n[gameplay]');
  await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    g.freezeRemaining = 0.01;
    c.stepSim(0.35, 1 / 30);
  });
  let live = await page.evaluate(() => {
    const g = window.__cs16.game;
    return { phase: g.phase, time: g.time, pos: g.human.pos.toArray(), mag: g.ws?.mag, timer: document.getElementById('timer')?.textContent };
  });
  check('freeze ends and the round goes live', live.phase === 'live', `timer ${live.timer}`);

  await page.evaluate(() => {
    const c = window.__cs16;
    c.input.keys.add('KeyW');
    c.stepSim(0.35, 1 / 30);
    c.input.keys.delete('KeyW');
    c.stepSim(0.05, 1 / 30);
  });
  const moved = await page.evaluate(() => window.__cs16.game.human.pos.toArray());
  check('W moves the player', Math.hypot(moved[0] - live.pos[0], moved[2] - live.pos[2]) > 0.5, `z ${live.pos[2].toFixed(2)} -> ${moved[2].toFixed(2)}`);

  const magBefore = await page.evaluate(() => {
    const c = window.__cs16;
    const before = c.game.ws.mag;
    c.input.pressedButtons.add(0);
    c.input.buttons.add(0);
    c.stepSim(0.04, 1 / 30);
    c.input.buttons.delete(0);
    c.stepSim(0.05, 1 / 30);
    return { before, after: c.game.ws.mag };
  });
  check('left click fires the equipped pistol', magBefore.after === magBefore.before - 1, `mag ${magBefore.before} -> ${magBefore.after}`);

  // ---------------------------------------------------------------- scoreboard, pause, escape
  console.log('\n[overlays]');
  await page.keyboard.down('Tab');
  await page.evaluate(() => window.__cs16.stepSim(0.05, 1 / 30));
  const sbOpen = await page.evaluate(() => ({ open: !document.getElementById('scoreboard').hidden, rows: document.querySelectorAll('#scoreboard-body .tt-row').length }));
  await page.keyboard.up('Tab');
  await page.evaluate(() => window.__cs16.stepSim(0.05, 1 / 30));
  const sbClosed = await page.evaluate(() => !document.getElementById('scoreboard').hidden);
  check('holding Tab shows the scoreboard with 10 players', sbOpen.open && sbOpen.rows === 10);
  check('releasing Tab hides the scoreboard', sbClosed === false);

  if (await page.evaluate(() => document.pointerLockElement === document.getElementById('game-canvas'))) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    let pause = await page.evaluate(() => {
      const c = window.__cs16;
      const g = c.game;
      return { open: !document.getElementById('pause-menu').hidden, paused: g.paused, pressOpen: c.ui.state.pauseOpen, pointerLocked: document.pointerLockElement === document.getElementById('game-canvas') };
    });
    check('Escape pauses the game and releases pointer lock', pause.open && pause.paused && pause.pressOpen && !pause.pointerLocked);
    await page.click('#pause-resume');
    await page.waitForTimeout(800);
    pause = await page.evaluate(() => {
      const c = window.__cs16;
      const g = c.game;
      return { open: !document.getElementById('pause-menu').hidden, paused: g.paused, pointerLocked: document.pointerLockElement === document.getElementById('game-canvas'), inputEnabled: c.input.enabled };
    });
    check('Resume reacquires pointer lock and resumes the match', !pause.open && !pause.paused && (pause.inputEnabled || !lockOk), `locked=${pause.pointerLocked}`);
    if (!pause.pointerLocked) await page.evaluate(() => window.__cs16.forcePlay());
  } else {
    console.log('  note pointer lock unavailable; skipping Escape/resume assertions');
  }

  // ---------------------------------------------------------------- weapon modes, C4, end screen
  console.log('\n[weapon modes + objective]');
  const mechanics = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    const inp = c.input;
    const step = (s) => c.stepSim(s, 1 / 30);
    const out = {};
    // Keep the bots alive (so elimination logic stays real) but inert and out of the way.
    for (const b of g.bots) {
      b.update = () => {};
      b.mesh.visible = false;
      b.pos.set(300 + b.id * 2, 0, 300);
    }
    g.roundRemaining = 110;
    // AWP scope cycling
    g.inv.primary = g._makeGunSlot('awp');
    g._selectSlot(1);
    step(0.45);
    inp.pressedButtons.add(2);
    inp.buttons.add(2);
    step(0.04);
    inp.buttons.delete(2);
    step(0.04);
    out.scoped1 = g.ws.scoped;
    out.fov1 = c.camera.fov;
    inp.pressedButtons.add(2);
    inp.buttons.add(2);
    step(0.04);
    inp.buttons.delete(2);
    step(0.04);
    out.fov2 = c.camera.fov;
    inp.pressedButtons.add(2);
    inp.buttons.add(2);
    step(0.04);
    inp.buttons.delete(2);
    step(0.06);
    out.scopedOff = !g.ws.scoped && Math.abs(c.camera.fov - 75) < 0.01;
    // AWP one shot
    const awpBefore = g.ws.mag;
    inp.pressedButtons.add(0);
    inp.buttons.add(0);
    step(0.04);
    inp.buttons.delete(0);
    step(0.05);
    out.awpFired = g.ws.mag === awpBefore - 1;
    // FMAS burst mode
    g.inv.primary = g._makeGunSlot('famas');
    g._selectSlot(1);
    step(0.45);
    inp.pressedButtons.add(2);
    inp.buttons.add(2);
    step(0.04);
    inp.buttons.delete(2);
    step(0.05);
    out.burstMode = g.ws.burstMode === true;
    const famasBefore = g.ws.mag;
    inp.pressedButtons.add(0);
    inp.buttons.add(0);
    step(0.04);
    inp.buttons.delete(0);
    step(0.45);
    out.burstRounds = famasBefore - g.ws.mag;
    // C4 plant at bombsite B
    g.inv.primary = g._makeGunSlot('ak47');
    g._selectSlot(1);
    step(0.45);
    g.inv.c4 = true;
    g.human.hasBomb = true;
    g.human.pos.set(g.world.bombsites.B.center.x, 0, g.world.bombsites.B.center.z);
    g._selectSlot(5);
    step(0.45);
    inp.keys.add('KeyE');
    step(3.25);
    inp.keys.delete('KeyE');
    out.planted = g.bombPlanted;
    out.plantSite = g.bombSite;
    out.postPlantWeapon = g.ws?.kind;
    out.bombTimer = +g.bombTimeLeft.toFixed(1);
    out.phaseAfterPlant = g.phase;
    return out;
  });
  check('AWP cycles 2 scope levels and unscopes', mechanics.scoped1 && mechanics.fov1 === 40 && mechanics.fov2 === 10 && mechanics.scopedOff, `fov1=${mechanics.fov1}, fov2=${mechanics.fov2}`);
  check('AWP fires a round', mechanics.awpFired);
  check('FAMAS burst toggle fires a 3-round burst', mechanics.burstMode && mechanics.burstRounds === 3, `rounds=${mechanics.burstRounds}`);
  check('C4 can be planted at bombsite B', mechanics.planted === true && mechanics.plantSite === 'B' && mechanics.postPlantWeapon === 'gun' && mechanics.phaseAfterPlant === 'live', `timer=${mechanics.bombTimer}s, weapon=${mechanics.postPlantWeapon}`);
  check('bomb plant does not prematurely end the round', mechanics.phaseAfterPlant === 'live');

  // Force a match end to check the end screen + Play Again flow.
  const endInfo = await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    g.score.T = 8;
    g.score.CT = 5;
    g.phase = 'live';
    g._endMatch();
    return {
      hidden: document.getElementById('end-screen').hidden,
      title: document.getElementById('end-title')?.textContent,
      subtitle: document.getElementById('end-subtitle')?.textContent,
      rows: document.querySelectorAll('#end-rows .tt-row').length,
      phase: g.phase,
      hudHidden: document.getElementById('hud').hidden,
    };
  });
  check('match end shows VICTORY + score + 10-player table', !endInfo.hidden && endInfo.title === 'VICTORY' && endInfo.subtitle === 'TERRORISTS WIN' && endInfo.rows === 10 && endInfo.phase === 'matchEnd', `${endInfo.title} / ${endInfo.subtitle}`);

  check('no uncaught page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log('Failures: ' + failures.join('; '));
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((err) => {
    console.error('E2E fatal:', err && err.stack ? err.stack : err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (childServer) {
      try {
        childServer.kill();
      } catch {
        /* ignore */
      }
    }
  });
