// Keyboard / mouse input collection. Game consumes edge-triggered state once per frame.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.enabled = false;
    this.keys = new Set();
    this.pressedKeys = new Set();
    this.releasedKeys = new Set();
    this.buttons = new Set();
    this.pressedButtons = new Set();
    this.releasedButtons = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelDelta = 0;

    document.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Slash' || e.code === 'Quote') {
        e.preventDefault();
      }
      if (!this.keys.has(e.code)) {
        this.keys.add(e.code);
        this.pressedKeys.add(e.code);
      }
    });

    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (this.enabled) this.releasedKeys.add(e.code);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      // Pointer-locked movement is reported as movementX/Y. Filter absurd browser spikes.
      const mx = Number.isFinite(e.movementX) ? e.movementX : 0;
      const my = Number.isFinite(e.movementY) ? e.movementY : 0;
      if (Math.abs(mx) > 800 || Math.abs(my) > 800) return;
      this.mouseDX += mx;
      this.mouseDY += my;
    });

    document.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.buttons.has(e.button)) {
        this.buttons.add(e.button);
        this.pressedButtons.add(e.button);
      }
    });

    document.addEventListener('mouseup', (e) => {
      this.buttons.delete(e.button);
      if (this.enabled) this.releasedButtons.add(e.button);
    });

    document.addEventListener('contextmenu', (e) => {
      // No context menu while playing (or over the canvas).
      if (this.enabled || e.target === this.canvas) e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.wheelDelta += e.deltaY;
    }, { passive: false });

    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  clear() {
    this.keys.clear();
    this.pressedKeys.clear();
    this.releasedKeys.clear();
    this.buttons.clear();
    this.pressedButtons.clear();
    this.releasedButtons.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelDelta = 0;
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressedKeys.has(code);
  }

  wasReleased(code) {
    return this.releasedKeys.has(code);
  }

  isMouseDown(button = 0) {
    return this.buttons.has(button);
  }

  mouseWasPressed(button = 0) {
    return this.pressedButtons.has(button);
  }

  mouseWasReleased(button = 0) {
    return this.releasedButtons.has(button);
  }

  consumeWheel() {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  endFrame() {
    this.pressedKeys.clear();
    this.releasedKeys.clear();
    this.pressedButtons.clear();
    this.releasedButtons.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
