import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { CONFIG } from '../src/config.js';

const { gravity, jumpSpeed } = CONFIG;

function simulate(hz, drop, obstacle = 0) {
  const game = Object.create(Game.prototype);
  game.settings = { team: 'CT' };
  game.phase = 'live';
  game.time = 0;
  game.audio = { footstep() {} };
  game.world = { moveColliders: obstacle ? [
    { minX: -2, maxX: 2, minZ: -6, maxZ: -2, minY: 0, maxY: obstacle },
  ] : [] };
  const h = game.human = game._createHuman();
  h.alive = true;
  h.yaw = 0;
  h.pos.set(0, drop, 0);
  h.onGround = drop === 0;
  h.vel.z = obstacle ? -CONFIG.runSpeed : 0;
  let lands = 0;
  game._onHumanLand = () => lands++;
  game.input = {
    isDown: key => obstacle && key === 'KeyW',
    wasPressed: key => !drop && key === 'Space' && game.time === 1 / hz,
  };
  let apex = 0;
  for (let tick = 1; tick <= hz; tick++) {
    game.time = tick / hz;
    game._updateHumanMovement(1 / hz);
    apex = Math.max(apex, h.pos.y);
    if (h.onGround) return { apex, tick, lands, floor: h.pos.y };
  }
  assert.fail(`No landing at ${hz} Hz`);
}

for (const hz of [20, 30, 60, 90, 120, 144]) {
  const jump = simulate(hz, 0);
  const ledge = simulate(hz, 0, 0.8).floor;
  const soft = simulate(hz, 0.24).lands;
  const hard = simulate(hz, 0.3).lands;
  console.log({ hz, ...jump, ledge, soft, hard });
  if (process.argv.includes('--baseline')) continue;
  assert.ok(Math.abs(jump.apex - jumpSpeed ** 2 / (2 * gravity)) <= gravity / (8 * hz ** 2));
  assert.equal(jump.tick, Math.ceil(2 * jumpSpeed / gravity * hz));
  assert.equal(jump.lands, 1);
  assert.equal(ledge, 0.8);
  assert.equal(simulate(hz, 0, 0.9).floor, 0);
  assert.equal(soft, 0);
  assert.equal(hard, 1);
}
