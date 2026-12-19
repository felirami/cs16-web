import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { CONFIG } from '../src/config.js';

const baseline = process.argv.includes('--baseline');
for (const hz of [30, 60, 144]) {
  const game = Object.create(Game.prototype);
  game.world = { moveColliders: [] };
  game.audio = { footstep() {} };
  game.phase = 'live';
  game.settings = { team: 'CT' };
  game.time = 0;
  const h = game.human = game._createHuman();
  h.alive = true;
  h.yaw = 0;
  h.pos.set(0, 0, 0);
  function tick(keys = [], jump = false) {
    game.input = { isDown: key => keys.includes(key), wasPressed: key => jump && key === 'Space' };
    game.time += 1 / hz;
    game._updateHumanMovement(1 / hz);
  }
  const forward = ['KeyW'];
  const timings = [];
  for (const keys of [forward, ['KeyW', 'KeyD']]) {
    let start = 0;
    do {
      tick(keys);
      assert.ok(++start < hz);
    } while (h.moveSpeed < CONFIG.runSpeed - 1e-6);
    assert.ok(Math.abs(h.moveSpeed - CONFIG.runSpeed) < 1e-6);
    const origin = h.pos.clone();
    let stop = 0;
    do {
      tick();
      assert.ok(++stop < hz);
    } while (h.moveSpeed > 1e-6);
    timings.push([start, stop, +origin.distanceTo(h.pos).toFixed(4)]);
  }
  h.pos.set(0, 1, 0);
  game.world.moveColliders = [{ minX: -2, maxX: 2, minZ: -1, maxZ: 1, minY: 0, maxY: 1 }];
  for (let i = 0; h.onGround; i++) {
    assert.ok(i < hz);
    tick(forward);
  }
  tick(forward, true);
  const ledge = h.vel.y > 0;
  tick(forward, true);
  if (ledge) assert.ok(h.vel.y < CONFIG.jumpSpeed - CONFIG.gravity / hz);
  game.world.moveColliders = [];
  for (let i = 0; i < hz * 0.12; i++) tick();
  assert.ok(!h.onGround);
  h.pos.y = 0.05;
  h.vel.y = -2;
  tick([], true);
  for (let i = 0; i < hz / 10; i++) tick();
  const buffered = h.vel.y > 0;
  console.log({ hz, timings, ledge, buffered });
  if (!baseline) {
    assert.deepEqual(timings[0], timings[1]);
    assert.ok(timings[0][0] <= Math.ceil(hz * 0.08));
    assert.ok(timings[0][1] <= Math.ceil(hz * 0.06));
    assert.ok(ledge && buffered);
  }
}
