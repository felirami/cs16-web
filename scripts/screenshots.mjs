/**
 * Regenerate docs/screenshots/*.jpg from the game.
 *
 * Usage:
 *   npm run build && npm run screenshots
 *
 * If no server is reachable at CS16_URL (default http://127.0.0.1:4173/) the script starts
 * `vite preview` itself, like the e2e smoke test. It needs a Chromium/Chrome binary; set
 * CHROME_PATH to override discovery, or use /usr/bin/chromium on a Linux machine.
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const BASE = (process.env.CS16_URL || 'http://127.0.0.1:4173/').replace(/\/?$/, '/');
const VIEWPORT = { width: 1440, height: 900 };
let childServer = null;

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

/** Render a frame and write it, so every shot reflects the state we just set up. */
async function capture(page, name) {
  await page.evaluate(() => window.__cs16.render());
  await page.waitForTimeout(120);
  const file = path.join(OUT, `${name}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
  console.log(`  ${path.relative(ROOT, file)}`);
}

/** Drop the player at (x, z) looking towards (lookX, lookZ), then settle a couple of frames. */
async function stand(page, x, z, lookX, lookZ, pitch = 0) {
  await page.evaluate(
    ([x, z, lookX, lookZ, pitch]) => {
      const c = window.__cs16;
      const h = c.game.human;
      h.pos.set(x, 0, z);
      h.vel.set(0, 0, 0);
      h.yaw = Math.atan2(-(lookX - x), -(lookZ - z));
      h.pitch = pitch;
      c.stepSim(0.4, 1 / 30);
    },
    [x, z, lookX, lookZ, pitch]
  );
}

async function equip(page, id) {
  await page.evaluate((id) => {
    const c = window.__cs16;
    c.game.inv.primary = c.game._makeGunSlot(id);
    c.game._selectSlot(1);
    c.stepSim(0.5, 1 / 30);
  }, id);
}

async function main() {
  let url = BASE;
  if (!(await reachable(url))) {
    const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
      throw new Error('No server reachable and dist/index.html is missing. Run `npm run build` first.');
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

  mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({
    executablePath: findChrome(),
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
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(msg.text());
  });

  // Seed the page's randomness (bot names, round plans, weapon idle sway) so two runs of
  // this script against the same build produce the same images.
  await page.addInitScript(() => {
    let seed = 0x9e3779b9;
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });

  console.log(`\nLoading ${url} ...`);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__cs16, null, { timeout: 90000 });

  console.log('\nWriting screenshots:');
  // Freeze the loop and rewind to a known state: the real-time frames that run between load
  // and this point advance the menu camera and particles by a machine-dependent amount.
  await page.evaluate(() => {
    const c = window.__cs16;
    c.setRenderLoopPaused(true);
    c.game.toMenu();
    c.game.time = 0;
    c.stepSim(1.2, 1 / 30);
  });
  await capture(page, 'menu');

  // Deterministic sim from here: no real-time frames, one render per shot.
  // Gameplay shots are taken with the round live, so the HUD shows the round timer and objective.
  await page.evaluate(() => {
    const c = window.__cs16;
    c.autoStart({ team: 'T' });
    c.game.freezeRemaining = 0.01;
    c.stepSim(1.5, 1 / 30);
  });
  await capture(page, 'spawn');

  await equip(page, 'ak47');
  await stand(page, 17, -11, 24, -20);
  await capture(page, 'a-site');

  await stand(page, -20, -13, -27, -20);
  await capture(page, 'b-site');

  await stand(page, 30, 24, 30, -4);
  await capture(page, 'long');

  await equip(page, 'awp');
  await page.evaluate(() => {
    const c = window.__cs16;
    const inp = c.input;
    inp.pressedButtons.add(2);
    inp.buttons.add(2);
    c.stepSim(0.05, 1 / 30);
    inp.buttons.delete(2);
    c.stepSim(0.35, 1 / 30);
  });
  await capture(page, 'scope');

  // Buy menu needs the freeze-time buy window in the T buy zone: restart the round.
  await page.evaluate(() => {
    const c = window.__cs16;
    const g = c.game;
    c.autoStart({ team: 'T' });
    c.stepSim(0.4, 1 / 30);
    g.inv.money = 4750;
    if (g.buyOpen) g.closeBuy();
    const can = g.canBuyNow();
    if (!can.ok) throw new Error(`cannot open the buy menu: ${can.reason || 'unknown reason'}`);
    g.openBuy();
    c.stepSim(0.2, 1 / 30);
    const tab = [...document.querySelectorAll('#buy-tabs .buy-tab')].find((el) => /rifle/i.test(el.textContent));
    if (!tab) throw new Error('buy menu opened without a rifles tab');
    // Set the tab and hovered card through UI state: driving them with clicks/focus opens a
    // focus -> re-render -> focus cycle in the buy grid, which never settles headless.
    c.ui.state.buyCategory = tab.dataset.category;
    c.ui.state.buyHoverId = 'ak47';
    c.ui._renderBuy();
    if (!document.querySelector('#buy-grid .buy-card[data-item-id="ak47"]')) {
      throw new Error('AK-47 card missing from the rifles tab');
    }
    c.stepSim(0.2, 1 / 30);
  });
  await capture(page, 'buy');
  await page.evaluate(() => {
    const c = window.__cs16;
    // game.closeBuy() leaves paused set (only the UI path resumes), so resume explicitly with
    // forcePlay(). Not closeBuyFlow(): it requests pointer lock, whose rejected/late promise or
    // 550 ms fallback timer calls fallbackToPause() asynchronously and freezes later steps.
    c.game.closeBuy();
    c.forcePlay();
    c.stepSim(0.3, 1 / 30);
  });
  // A deferred pointer-lock fallback would pause the game well after the evaluate above; wait past
  // that window so a frozen round fails here instead of silently producing empty screenshots.
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const c = window.__cs16;
    if (c.game.paused) throw new Error('game paused after closing the buy menu');
    c.stepSim(0.3, 1 / 30);
  });

  await page.evaluate(() => {
    const c = window.__cs16;
    c.game.freezeRemaining = 0.01;
    c.stepSim(1.0, 1 / 30);
  });
  await stand(page, 30, 22, 30, -8);
  await page.keyboard.down('Tab');
  await page.evaluate(() => {
    window.__cs16.stepSim(0.3, 1 / 30);
    if (document.getElementById('scoreboard').hidden) throw new Error('scoreboard did not open');
  });
  await capture(page, 'scoreboard');
  await page.keyboard.up('Tab');
  await page.evaluate(() => window.__cs16.stepSim(0.2, 1 / 30));

  await page.evaluate(() => {
    const g = window.__cs16.game;
    g.score.T = 8;
    g.score.CT = 5;
    g._endMatch();
    window.__cs16.stepSim(0.3, 1 / 30);
    if (document.getElementById('end-screen').hidden) throw new Error('end screen did not open');
  });
  await capture(page, 'end');

  await browser.close();
  if (pageErrors.length) {
    console.error(`\nPage errors:\n  ${pageErrors.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('\nAll screenshots written, no page errors.');
  }
}

main()
  .catch((err) => {
    console.error('Screenshots failed:', err && err.stack ? err.stack : err);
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
