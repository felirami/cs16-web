import { CONFIG } from './config.js';
import { WEAPONS } from './weapons.js';

export function defuseDuration(bot) {
  return bot.kit
    ? WEAPONS.c4?.defuseKitTime || CONFIG.bombDefuseKitTime
    : WEAPONS.c4?.defuseTime || CONFIG.bombDefuseTime;
}

export function shouldCommit(bot, duration, progress, timeLeft) {
  return !bot.target?.alive || timeLeft <= duration + 0.75 || duration - progress <= 0.6;
}

export function inDefuseRange(bot, bomb) {
  return Math.hypot(bot.pos.x - bomb.x, bot.pos.z - bomb.z) < 1.9;
}

export function chooseDefuser(game) {
  const { action, human, bombTimeLeft } = game;
  if (human?.alive && action?.type === 'defuse' && action.duration - action.progress <= bombTimeLeft) {
    return human;
  }

  let best = null;
  for (const bot of game.bots) {
    if (!bot.alive || bot.team !== 'CT' || game.time < bot.blindUntil) continue;
    if (!inDefuseRange(bot, game.bombPos)) continue;
    const duration = defuseDuration(bot);
    if (duration - bot.defuseProgress > bombTimeLeft + 1e-6) continue;
    if (!shouldCommit(bot, duration, bot.defuseProgress, bombTimeLeft)) continue;
    if (bot.defusing) return bot;
    if (!best || bot.kit && !best.kit) best = bot;
  }
  return best;
}
