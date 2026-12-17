import * as THREE from 'three';
import { CONFIG } from './config.js';
import { WEAPONS } from './weapons.js';
import { createEnvironment } from './environment.js';
import { buildDust2 } from './map.js';
import { World } from './world.js';
import { FX } from './fx.js';
import { ViewModel } from './viewmodel.js';
import { AudioSys } from './audio.js';
import { Input } from './input.js';
import { GameUI } from './ui.js';
import { Game } from './game.js';

function showFatal(title, detail) {
  console.error(title, detail);
  let el = document.getElementById('boot-error');
  if (!el) {
    el = document.createElement('div');
    el.id = 'boot-error';
    el.style.cssText =
      'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;' +
      'background:#090b0e;color:#f2e9d8;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:24px;text-align:center;';
    document.body.appendChild(el);
  }
  el.innerHTML =
    `<div style="max-width:720px"><div style="color:#e1a95d;letter-spacing:.18em;font-weight:700;margin-bottom:10px">${title}</div>` +
    `<div style="opacity:.8;white-space:pre-wrap">${String(detail || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</div></div>`;
}

function boot() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    showFatal('BOOT FAILURE', 'The game canvas is missing.');
    return;
  }

  // ---------------------------------------------------------------- renderer
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
  } catch (err) {
    showFatal('WEBGL UNAVAILABLE', 'This browser could not create a WebGL context. Enable hardware acceleration or try a recent Chrome, Edge, Firefox or Safari.');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;

  // ---------------------------------------------------------------- scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    CONFIG.baseFov,
    window.innerWidth / window.innerHeight,
    0.06,
    600,
  );
  camera.rotation.order = 'YXZ';

  const environment = createEnvironment(scene, renderer);

  let map;
  try {
    map = buildDust2(scene);
  } catch (err) {
    showFatal('MAP FAILED TO LOAD', err && err.stack ? err.stack : String(err));
    return;
  }
  const world = new World(scene, map);
  const fx = new FX(scene);
  const audio = new AudioSys();
  const input = new Input(canvas);
  const viewModel = new ViewModel();
  viewModel.setAspect(camera.aspect);

  let game = null;

  const ui = new GameUI({
    onStart: (payload) => {
      if (!game) return;
      audio.unlock();
      audio.ambientStart();
      if (payload && Number.isFinite(payload.volume)) audio.setMasterVolume(payload.volume);
      game.startMatch(payload || {});
      requestLock();
    },
    onBuy: (itemId) => {
      if (game) game.buyItem(itemId);
    },
    onBuyClose: () => closeBuyFlow(),
    onResume: () => requestLock(),
    onRestart: () => {
      if (!game) return;
      audio.unlock();
      game.startMatch(game.settings);
      requestLock();
    },
    onQuitToMenu: () => {
      if (!game) return;
      game.toMenu();
    },
    onSensitivity: (value) => {
      if (game) game.settings.sensitivity = value;
    },
    onVolume: (value) => {
      audio.unlock();
      audio.setMasterVolume(value);
      if (game) game.settings.volume = value;
    },
  });

  game = new Game({
    scene,
    camera,
    renderer,
    world,
    fx,
    ui,
    audio,
    input,
    viewModel,
    canvas,
  });

  // ---------------------------------------------------------------- pointer lock
  let lockFallbackTimer = 0;
  let lastUnlockAt = 0;

  function fallbackToPause() {
    if (document.pointerLockElement === canvas) return;
    if (!game) return;
    if (game.phase === 'menu' || game.phase === 'matchEnd') return;
    if (game.buyOpen) return;
    input.enabled = false;
    game.setPaused(true);
    if (!ui.state.pauseOpen) ui.openPause();
  }

  function requestLock() {
    if (!game) return;
    // Pointer-lock requests always originate from a user gesture; use the
    // opportunity to make sure a suspended AudioContext wakes up.
    audio.unlock();
    if (document.pointerLockElement === canvas) {
      input.enabled = true;
      game.setPaused(false);
      ui.closePause();
      return;
    }
    if (window.clearTimeout) window.clearTimeout(lockFallbackTimer);
    let promise = null;
    try {
      promise = canvas.requestPointerLock();
    } catch (err) {
      promise = null;
    }
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {
        fallbackToPause();
      });
    }
    lockFallbackTimer = window.setTimeout(() => {
      if (document.pointerLockElement !== canvas) fallbackToPause();
    }, 550);
  }

  function closeBuyFlow() {
    if (!game || !game.buyOpen) return;
    game.closeBuy();
    requestLock();
  }

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (locked) {
      window.clearTimeout(lockFallbackTimer);
      input.enabled = true;
      game.setPaused(false);
      ui.closePause();
      return;
    }
    input.enabled = false;
    lastUnlockAt = performance.now();
    if (game) game.onInputSuspended();
    if (!game) return;
    if (game.buyOpen) return;
    if (game.phase === 'menu' || game.phase === 'matchEnd') return;
    game.setPaused(true);
    if (!ui.state.pauseOpen) ui.openPause();
  });

  document.addEventListener('pointerlockerror', () => {
    fallbackToPause();
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (!game) return;
      // The buy menu is mouse-driven and releases pointer lock; B / Escape close it.
      if (game.buyOpen) {
        if (e.code === 'KeyB' || e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeBuyFlow();
        }
        return;
      }
      // Browsers normally consume Escape to exit pointer lock, but some
      // environments deliver the keydown instead. Make pause deterministic.
      if (e.code === 'Escape' && document.pointerLockElement === canvas) {
        e.preventDefault();
        document.exitPointerLock();
        return;
      }
      // On the pause screen, Escape acts like Resume.
      if (
        e.code === 'Escape' &&
        document.pointerLockElement !== canvas &&
        game.paused &&
        game.phase !== 'menu' &&
        game.phase !== 'matchEnd' &&
        performance.now() - lastUnlockAt > 350
      ) {
        // Escape on the pause screen (or after a failed lock) resumes play.
        e.preventDefault();
        requestLock();
      }
    },
    true,
  );

  canvas.addEventListener('click', () => {
    // If pointer lock was lost without the pause overlay for any reason, clicking
    // the canvas (when no modal is open) restores it.
    if (!game) return;
    if (document.pointerLockElement === canvas) return;
    if (ui.state.pauseOpen || game.buyOpen || game.phase === 'menu' || game.phase === 'matchEnd') return;
    requestLock();
  });

  // ---------------------------------------------------------------- sizing
  function onResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewModel.setAspect(camera.aspect);
  }
  window.addEventListener('resize', onResize);

  // The UI restores saved preferences on boot, so seed the game + audio from it.
  game.settings.team = ui.state.team;
  game.settings.difficulty = ui.state.difficulty;
  game.settings.sensitivity = ui.state.sensitivity;
  game.settings.volume = ui.state.volume;
  audio.setMasterVolume(game.settings.volume);

  // Show the menu cleanly (the markup already starts there, but this also makes
  // sure the UI state object is synchronized with it).
  ui.hideHUD();
  ui.closeBuy();
  ui.closePause();
  ui.hideEnd();
  ui.hideScoreboard();
  ui.showMenu();
  ui.setTeam(game.settings.team);
  ui.clearKillFeed();

  // Debug / automation hooks (used by the headless smoke tests; harmless in play).
  window.__cs16 = {
    game,
    ui,
    world,
    map,
    environment,
    fx,
    audio,
    input,
    viewModel,
    renderer,
    camera,
    scene,
    weapons: WEAPONS,
    config: CONFIG,
    requestLock,
    closeBuyFlow,
    forcePlay() {
      // Bypass pointer lock for automated tests / environments without a mouse.
      ui.hideMenu();
      ui.hideEnd();
      ui.closePause();
      ui.showHUD();
      input.enabled = true;
      game.setPaused(false);
    },
    autoStart(opts = {}) {
      ui.hideMenu();
      ui.hideEnd();
      ui.closePause();
      ui.closeBuy();
      audio.unlock();
      audio.ambientStart();
      game.startMatch({ ...game.settings, ...opts });
      input.enabled = true;
      game.setPaused(false);
      return game.phase;
    },
  };

  // ---------------------------------------------------------------- render loop
  const clock = new THREE.Clock();
  let frameErrors = 0;
  let renderLoopPaused = false;

  function step(dt) {
    if (game) game.update(dt);
  }

  function render() {
    // Main scene
    renderer.clear();
    renderer.render(scene, camera);
    // First-person weapon layer
    const showVm =
      game &&
      game.phase !== 'menu' &&
      game.phase !== 'matchEnd' &&
      game.human.alive;
    if (showVm) {
      viewModel.render(renderer);
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    if (renderLoopPaused) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    try {
      step(dt);
      input.endFrame();
      render();
    } catch (err) {
      frameErrors++;
      if (frameErrors <= 3) console.error('[CS16] frame error', err);
      if (frameErrors === 4) {
        showFatal('RUNTIME ERROR', err && err.stack ? err.stack : String(err));
      }
    }
  }

  // Expose a manual tick for deterministic tests.
  window.__cs16.tick = (dt = 1 / 60) => {
    step(dt);
    input.endFrame();
    render();
  };
  window.__cs16.render = render;
  window.__cs16.setRenderLoopPaused = (value) => {
    renderLoopPaused = !!value;
    if (!renderLoopPaused) clock.getDelta();
  };
  /**
   * Deterministically advance the simulation without relying on rAF timing.
   * Does not render; call window.__cs16.render() afterwards for a fresh frame.
   */
  window.__cs16.stepSim = (seconds, dt = 1 / 30) => {
    let remaining = Math.max(0, Number(seconds) || 0);
    let guard = 0;
    while (remaining > 1e-6 && guard++ < 20000) {
      const slice = Math.min(dt, remaining);
      step(slice);
      input.endFrame();
      remaining -= slice;
    }
  };

  frame();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
