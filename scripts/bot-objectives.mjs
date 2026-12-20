import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Bot } from '../src/bots.js';

const originalRandom = Math.random;
const dt = 1 / 60;

function scenario(team, count) {
  const game = {
    time: 0, phase: 'live', scene: new THREE.Scene(), bots: [], entities: [],
    bombPos: new THREE.Vector3(), bombSite: 'A', bombPlanted: team === 'CT',
    bombTimeLeft: 35, roundRemaining: 60,
    world: {
      bombsiteAt: () => 'A', findPath: (_, goal) => [goal],
      isFloor: () => true, canStandAt: () => true,
    },
    getDefendSpot: (_, bot) => ({ x: bot.id % 2 ? 4 : -4, z: 3 }),
    getPlantSpot: () => ({ x: 0, z: 0 }),
    getAimPoint: (entity, head, out) => out.copy(entity.pos).setY(head ? 1.6 : 1.3),
    hasLOS: () => true,
    hitscan: () => assert.fail('shot while committed'),
    completeDefuseFromBot(bot) { this.finished = bot; this.phase = 'end'; },
    completePlantFromBot(bot) { this.finished = bot; this.phase = 'end'; },
  };
  for (let id = 1; id <= count; id++) {
    const bot = new Bot(game, { team, id });
    bot.alive = true;
    bot.pos.x = Math.random() * 2 - 1;
    bot.hasBomb = team === 'T';
    game.bots.push(bot);
  }
  game.advance = frames => {
    for (let i = 0; i < frames && game.phase === 'live'; i++) {
      game.time += dt;
      game.roundRemaining -= dt;
      for (const bot of game.bots) bot.update(dt);
      game.bombTimeLeft -= dt;
    }
  };
  return game;
}

function run(seed) {
  let state = seed;
  Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const retake = scenario('CT', 3);
  const kit = retake.bots[seed % 3];
  kit.kit = true;
  retake.advance(30);
  assert.equal(retake.bots.filter(b => b.defusing).length, 1);
  assert.ok(kit.defusing);
  const guards = retake.bots.filter(b => b !== kit);
  assert.ok(guards.every(b => b.goalKind === 'cover' && b.moving));
  kit.die();
  retake.advance(120);
  assert.equal(guards.filter(b => b.defusing).length, 1);
  retake.advance(600);
  assert.ok(guards.includes(retake.finished));

  const assist = scenario('CT', 1);
  assist.human = { alive: true, team: 'CT' };
  assist.action = { type: 'defuse', duration: 10, progress: 3 };
  assist.advance(20);
  assert.equal(assist.bots[0].goalKind, 'cover');
  assert.equal(assist.bots[0].defuseProgress, 0);
  assist.action = null;
  assist.advance(60);
  assert.ok(assist.bots[0].defusing);
  assist.bots[0].blind(1);
  assist.advance(30);
  assert.equal(assist.bots[0].defuseProgress, 0);

  const fallback = scenario('CT', 2);
  fallback.bombTimeLeft = 7;
  fallback.human = { alive: true, team: 'CT' };
  fallback.action = { type: 'defuse', duration: 10, progress: 1 };
  fallback.bots[1].kit = true;
  fallback.advance(1);
  assert.ok(fallback.bots[1].defusing && !fallback.bots[0].defusing);

  const interrupted = scenario('CT', 1);
  const defender = interrupted.bots[0];
  interrupted.advance(60);
  defender.target = { alive: true };
  defender._handlePlantingAndDefusing(dt, interrupted.time);
  assert.equal(defender.defuseProgress, 0);
  assert.equal(defender.action, 'none');

  const clutch = scenario('CT', 1);
  clutch.bots[0].kit = true;
  clutch.bombTimeLeft = 5;
  clutch.entities.push({ alive: true, team: 'T', id: 9, pos: new THREE.Vector3(0, 0, -4) });
  clutch.advance(300);
  assert.equal(clutch.finished, clutch.bots[0]);

  const plant = scenario('T', 1);
  const carrier = plant.bots[0];
  plant.advance(90);
  carrier.target = { alive: true };
  carrier._handlePlantingAndDefusing(dt, plant.time);
  assert.equal(carrier.plantProgress, 0);
  assert.equal(carrier.action, 'none');
  plant.entities.push({ alive: true, team: 'CT', id: 9, pos: new THREE.Vector3(0, 0, -4) });
  plant.roundRemaining = 3.5;
  plant.advance(185);
  assert.equal(plant.finished, carrier);
  console.log(`seed ${seed}: kit + 2 guards, takeover, human cover, blind reset, contested defuse and plant passed`);
}

try {
  for (const seed of [11, 42, 100, 2026]) run(seed);
} finally {
  Math.random = originalRandom;
}
