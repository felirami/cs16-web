export function bindPointerLock({ canvas, game, input, ui, audio }) {
  let pending = null;
  let lastUnlockAt = -Infinity;
  const locked = () => document.pointerLockElement === canvas;
  const playable = () => !game.buyOpen && game.phase !== 'menu' && game.phase !== 'matchEnd';

  function cancelRequest() {
    if (pending) window.clearTimeout(pending.timer);
    pending = null;
  }

  function suspend() {
    cancelRequest();
    input.enabled = false;
    game.onInputSuspended();
    if (locked()) document.exitPointerLock();
    if (!playable()) return;
    game.setPaused(true);
    if (!ui.state.pauseOpen) ui.openPause();
  }

  function resume() {
    if (!playable() || document.hidden || !document.hasFocus()) return suspend();
    cancelRequest();
    input.clear();
    input.enabled = true;
    game.setPaused(false);
    ui.closePause();
  }

  async function acquire(request, raw) {
    try {
      const result = raw
        ? canvas.requestPointerLock({ unadjustedMovement: true })
        : canvas.requestPointerLock();
      request.legacy = !result;
      await result;
    } catch (error) {
      if (pending !== request) return;
      if (raw && error.name === 'NotSupportedError') return acquire(request, false);
      suspend();
    }
  }

  function requestLock() {
    if (!playable() || pending || document.hidden) return;
    audio.unlock();
    if (locked()) return resume();
    game.setPaused(true);
    input.enabled = false;
    game.onInputSuspended();
    pending = { timer: window.setTimeout(() => locked() ? resume() : suspend(), 1500) };
    acquire(pending, true);
  }

  document.addEventListener('pointerlockchange', () => {
    if (locked()) {
      if (pending) resume();
      else if (!input.enabled || !playable()) suspend();
      return;
    }
    lastUnlockAt = performance.now();
    suspend();
  });
  document.addEventListener('pointerlockerror', () => {
    if (pending?.legacy && !locked()) suspend();
  });
  window.addEventListener('blur', suspend);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
  });

  return { requestLock, canResume: () => performance.now() - lastUnlockAt > 350 };
}
