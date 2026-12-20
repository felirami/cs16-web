/**
 * src/audio.js — fully procedural Web Audio engine for CS 1.6 Web.
 *
 * Everything you hear is synthesised at runtime from oscillators, filtered
 * noise and short gain envelopes. No samples, no network, no dependencies.
 *
 * Public contract (see INTERFACES.md §3):
 *   export class AudioSys { ... all methods ... }
 *   export const audio = new AudioSys();
 *
 * Design notes
 * ------------
 *  - The AudioContext is created lazily in `unlock()` (first user gesture).
 *    Every sound method is a safe no-op before unlock, with an unsupported
 *    AudioContext, or with unknown weapon ids. `ambientStart()` remembers the
 *    request and starts the ambience as soon as `unlock()` succeeds.
 *  - Noise buffers (white / pink / brown, seamlessly loopable) are generated
 *    once at unlock and reused by every voice.
 *  - Master chain: sources → input bus → DynamicsCompressor → master gain →
 *    destination. Master volume / mute therefore affect already-playing loops.
 *  - Every voice is a small graph (source → filter → envelope → voice bus →
 *    optional distance low-pass → optional StereoPanner → input bus). A voice
 *    is cleaned up and disconnected when its longest source ends, with a
 *    wall-clock fallback so a suspended context can never leak nodes.
 *  - Gunshot voices are capped (≤ 14) and quiet, distant shots are dropped or
 *    evicted by louder ones (explosions: 4; all one-shots: 40 + small overflow).
 *  - Positional helpers: `computeAttenuation`, `computePan`, `computeSpatial`
 *    are exported for the game loop; `audio.spatial(source, listener, cutoff)`
 *    is an instance shortcut.
 *  - Silencers: `shot(id, { suppressed })` honours an explicit boolean. When
 *    `suppressed` is omitted, `usp` and `m4a1` default to their silenced report
 *    (CS 1.6 default); pass `suppressed: false` for the unsilenced crack.
 *  - Extras beyond the contract (all optional / additive): `unlocked` and
 *    `volume` getters, `dispose()`, `spatial()`, static helper aliases, and
 *    optional `{ volume, pan }` on local sounds.
 *  - `decay` in layer definitions is the approximate time to −40 dB; envelopes
 *    use a 2× exponential ramp so releases fade naturally instead of clicking.
 *
 * Coordinate convention (same as the rest of the game): XZ plane, Y up,
 * camera yaw rotates around +Y, forward = (−sin yaw, 0, −cos yaw), so the
 * listener's right vector is (cos yaw, 0, −sin yaw).
 */

/* ==========================================================================
 * 1. Positional helpers (pure functions, safe to import anywhere)
 * ========================================================================== */

/**
 * Distance attenuation curve. 1 at the source, smoothly falling to 0 at
 * `cutoff` metres. Default power 2 gives a natural inverse-ish rolloff.
 *
 * @param {number} distance metres from listener to source
 * @param {number} [cutoff=60] distance (m) where the sound becomes inaudible
 * @param {number} [power=2] curve steepness
 * @returns {number} linear gain 0..1
 */
export function computeAttenuation(distance, cutoff = 60, power = 2) {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const c = Number.isFinite(cutoff) && cutoff > 0 ? cutoff : 60;
  if (d >= c) return 0;
  const x = 1 - d / c;
  const p = Number.isFinite(power) ? Math.max(0.25, power) : 2;
  return Math.max(0, Math.min(1, Math.pow(x, p)));
}

/**
 * Stereo pan (−1 left … +1 right) of a world-space source relative to a
 * listener. Uses the listener's yaw with the game's convention:
 * forward = (−sin yaw, −cos yaw), right = (cos yaw, −sin yaw).
 *
 * @param {number} sourceX
 * @param {number} sourceZ
 * @param {number} listenerX
 * @param {number} listenerZ
 * @param {number} [listenerYaw=0] radians
 * @returns {number} pan in [−1, 1]
 */
export function computePan(sourceX, sourceZ, listenerX, listenerZ, listenerYaw = 0) {
  const dx = (Number(sourceX) || 0) - (Number(listenerX) || 0);
  const dz = (Number(sourceZ) || 0) - (Number(listenerZ) || 0);
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return 0;
  const yaw = Number.isFinite(listenerYaw) ? listenerYaw : 0;
  const pan = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / len;
  return Math.max(-1, Math.min(1, pan));
}

/**
 * Convenience: distance, pan and attenuation for a source/listener pair.
 *
 * @param {number} sourceX
 * @param {number} sourceZ
 * @param {number} listenerX
 * @param {number} listenerZ
 * @param {number} [listenerYaw=0]
 * @param {number} [cutoff=60]
 * @param {number} [power=2]
 * @returns {{distance:number, pan:number, gain:number}}
 */
export function computeSpatial(sourceX, sourceZ, listenerX, listenerZ, listenerYaw = 0, cutoff = 60, power = 2) {
  const dx = (Number(sourceX) || 0) - (Number(listenerX) || 0);
  const dz = (Number(sourceZ) || 0) - (Number(listenerZ) || 0);
  const distance = Math.hypot(dx, dz);
  return {
    distance,
    pan: computePan(sourceX, sourceZ, listenerX, listenerZ, listenerYaw),
    gain: computeAttenuation(distance, cutoff, power),
  };
}

/* ==========================================================================
 * 2. Tuning constants
 * ========================================================================== */

const MAX_GUN_VOICES = 14;       // simultaneous gunshot voices (contract: ≤ 14)
const MAX_BOOM_VOICES = 4;       // explosions / bomb blast
const MAX_TOTAL_VOICES = 40;     // all one-shot voices
const MAX_TOTAL_OVERFLOW = 8;    // hard ceiling for non-gun / non-boom sounds
const DEFAULT_VOLUME = 0.7;
const AMBIENT_LEVEL = 0.85;      // ambient bus gain at intensity 1
const GUN_CUTOFF = 60;           // metres, contract: gunshots cut off around 60 m
const FOOTSTEP_CUTOFF = 22;      // footsteps die out much closer
const PAN_DEAD_ZONE = 0.002;
const NOISE_SECONDS = 2.0;       // loop length of each pre-generated noise buffer
const NOISE_XFADE_SECONDS = 0.25;
const EPS = 0.0001;              // exponential ramps never touch zero
const FREQ_KEYS = ['freq', 'freqEnd', 'f0', 'f1', 'ping'];

/* ==========================================================================
 * 3. Gunshot profiles
 * ========================================================================== */

/**
 * Layer-based gunshot profiles.
 *
 * Each base profile lists layers:
 *   { kind:'noise', tag, buffer, filter, freq, freqEnd, q, gain, attack, hold, decay, sweep, when, rate }
 *   { kind:'tone',  tag, wave, f0, f1, gain, attack, hold, decay, glide, lowpass, when, detune }
 *   { kind:'click', tag, freq, q, gain, decay, ping, pingGain, pingDecay, pingWave, when }
 *
 * Weapon variants reference a base `family` and tune it:
 *   pitch:        multiplies every frequency (filters, oscillators, pings)
 *   level:        multiplies the overall voice level
 *   cutoff:       overrides distance cutoff (m)
 *   tags:         { tagName: { gain: 1.2, freq: 0.9, decay: 0.8, ... } } multipliers
 *   extra:        extra layers appended (e.g. shotgun pump, second beep)
 *   suppressible / defaultSuppressed / suppressed: silencer handling
 */
const GUN_BASES = {
  // ---- 9 mm / light pistols: bright crack + short snappy body ---------------
  pistol: {
    level: 1.15,
    cutoff: 56,
    jitterPitch: 0.045,
    jitterGain: 0.07,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 3200, gain: 1.0, attack: 0.0006, decay: 0.026 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 6000, gain: 0.28, attack: 0.0008, decay: 0.045 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1650, freqEnd: 680, q: 0.8, gain: 2.8, attack: 0.001, decay: 0.085 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 210, f1: 78, gain: 0.5, attack: 0.0012, decay: 0.07, glide: 0.06 },
      { tag: 'tail', kind: 'noise', buffer: 'pink', filter: 'lowpass', freq: 900, freqEnd: 320, gain: 0.85, attack: 0.004, decay: 0.16 },
      { tag: 'mech', kind: 'click', when: 0.036, freq: 2500, q: 2.6, gain: 1.1, decay: 0.014, ping: 3000, pingGain: 0.3, pingDecay: 0.035 },
      { tag: 'mech', kind: 'click', when: 0.078, freq: 1800, q: 2.2, gain: 0.5, decay: 0.012, ping: 1200, pingGain: 0.14, pingDecay: 0.03 },
    ],
  },

  // ---- .50 AE Desert Eagle: huge crack + deep thump + long tail -------------
  heavy_pistol: {
    level: 1.40,
    cutoff: 68,
    jitterPitch: 0.04,
    jitterGain: 0.06,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2500, gain: 2.1, attack: 0.0006, decay: 0.038 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 5200, gain: 0.7, attack: 0.0008, decay: 0.07 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1000, freqEnd: 340, q: 0.62, gain: 3.4, attack: 0.001, decay: 0.14 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 150, f1: 44, gain: 0.75, attack: 0.0016, decay: 0.19, glide: 0.15 },
      { tag: 'thump2', kind: 'tone', wave: 'triangle', f0: 88, f1: 38, gain: 0.3, attack: 0.002, decay: 0.22, glide: 0.18 },
      { tag: 'tail', kind: 'noise', buffer: 'brown', filter: 'lowpass', freq: 460, freqEnd: 160, gain: 1.1, attack: 0.008, decay: 0.45 },
      { tag: 'mech', kind: 'click', when: 0.07, freq: 1800, q: 2.2, gain: 1.1, decay: 0.02, ping: 1150, pingGain: 0.34, pingDecay: 0.05 },
    ],
  },

  // ---- compact SMGs: tight snappy pop with light action clicks --------------
  smg: {
    level: 1.40,
    cutoff: 48,
    jitterPitch: 0.06,
    jitterGain: 0.09,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 3000, gain: 0.85, attack: 0.0006, decay: 0.022 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 6000, gain: 0.22, attack: 0.0008, decay: 0.04 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1750, freqEnd: 800, q: 0.85, gain: 2.5, attack: 0.001, decay: 0.065 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 220, f1: 90, gain: 0.42, attack: 0.0012, decay: 0.05, glide: 0.04 },
      { tag: 'tail', kind: 'noise', buffer: 'pink', filter: 'lowpass', freq: 900, freqEnd: 340, gain: 0.85, attack: 0.004, decay: 0.11 },
      { tag: 'mech', kind: 'click', when: 0.03, freq: 2500, q: 2.5, gain: 0.9, decay: 0.011, ping: 3000, pingGain: 0.24, pingDecay: 0.025 },
      { tag: 'mech', kind: 'click', when: 0.062, freq: 1900, q: 2.3, gain: 0.6, decay: 0.01, ping: 1500, pingGain: 0.18, pingDecay: 0.025 },
    ],
  },

  // ---- 5.56 carbines / assault rifles ---------------------------------------
  rifle: {
    level: 1.42,
    cutoff: 62,
    jitterPitch: 0.045,
    jitterGain: 0.07,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2600, gain: 1.35, attack: 0.0006, decay: 0.028 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 5800, gain: 0.42, attack: 0.0008, decay: 0.055 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1450, freqEnd: 560, q: 0.75, gain: 2.8, attack: 0.001, decay: 0.09 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 175, f1: 66, gain: 0.55, attack: 0.0014, decay: 0.09, glide: 0.07 },
      { tag: 'tail', kind: 'noise', buffer: 'pink', filter: 'lowpass', freq: 820, freqEnd: 280, gain: 1.05, attack: 0.004, decay: 0.24 },
      { tag: 'mech', kind: 'click', when: 0.042, freq: 2300, q: 2.4, gain: 1.0, decay: 0.014, ping: 2100, pingGain: 0.28, pingDecay: 0.032 },
    ],
  },

  // ---- 7.62 AK-47: heavy low-mid boom + metallic bolt clack -----------------
  ak: {
    level: 1.42,
    cutoff: 68,
    jitterPitch: 0.04,
    jitterGain: 0.06,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2300, gain: 1.75, attack: 0.0007, decay: 0.034 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 5500, gain: 0.55, attack: 0.0009, decay: 0.06 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1000, freqEnd: 340, q: 0.65, gain: 3.2, attack: 0.0012, decay: 0.13 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 140, f1: 48, gain: 0.7, attack: 0.0016, decay: 0.14, glide: 0.11 },
      { tag: 'thump2', kind: 'tone', wave: 'triangle', f0: 82, f1: 42, gain: 0.3, attack: 0.002, decay: 0.17, glide: 0.13 },
      { tag: 'tail', kind: 'noise', buffer: 'brown', filter: 'lowpass', freq: 520, freqEnd: 185, gain: 1.3, attack: 0.006, decay: 0.42 },
      { tag: 'mech', kind: 'click', when: 0.052, freq: 1600, q: 2.1, gain: 1.25, decay: 0.028, ping: 780, pingGain: 0.38, pingDecay: 0.075 },
      { tag: 'mech', kind: 'click', when: 0.09, freq: 2400, q: 2.6, gain: 0.75, decay: 0.016, ping: 1900, pingGain: 0.22, pingDecay: 0.03 },
    ],
  },

  // ---- shotguns: wide low blast + long rumble --------------------------------
  shotgun: {
    level: 1.50,
    cutoff: 72,
    jitterPitch: 0.05,
    jitterGain: 0.07,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2500, gain: 1.05, attack: 0.0008, decay: 0.035 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 4500, gain: 0.65, attack: 0.001, decay: 0.1 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 750, freqEnd: 200, q: 0.5, gain: 4.0, attack: 0.0015, decay: 0.2 },
      { tag: 'boom', kind: 'tone', wave: 'sine', f0: 112, f1: 36, gain: 0.9, attack: 0.002, decay: 0.22, glide: 0.16 },
      { tag: 'tail', kind: 'noise', buffer: 'brown', filter: 'lowpass', freq: 400, freqEnd: 120, gain: 1.7, attack: 0.005, decay: 0.42 },
    ],
  },

  // ---- sniper rifles: sharp crack + long low boom ----------------------------
  sniper: {
    level: 1.28,
    cutoff: 88,
    jitterPitch: 0.035,
    jitterGain: 0.05,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2200, gain: 2.2, attack: 0.0006, decay: 0.045 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 5000, gain: 0.6, attack: 0.0009, decay: 0.09 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1100, freqEnd: 360, q: 0.6, gain: 3.6, attack: 0.0012, decay: 0.17 },
      { tag: 'boom', kind: 'tone', wave: 'sine', f0: 135, f1: 40, gain: 0.95, attack: 0.002, decay: 0.3, glide: 0.22 },
      { tag: 'boom2', kind: 'tone', wave: 'triangle', f0: 78, f1: 34, gain: 0.45, attack: 0.003, decay: 0.36, glide: 0.26 },
      { tag: 'tail', kind: 'noise', buffer: 'brown', filter: 'lowpass', freq: 480, freqEnd: 150, gain: 1.8, attack: 0.008, decay: 0.72 },
      { tag: 'mech', kind: 'click', when: 0.08, freq: 1900, q: 2.2, gain: 1.0, decay: 0.02, ping: 980, pingGain: 0.3, pingDecay: 0.06 },
    ],
  },

  // ---- M249 belt-fed machine gun ---------------------------------------------
  machinegun: {
    level: 1.38,
    cutoff: 65,
    jitterPitch: 0.055,
    jitterGain: 0.07,
    layers: [
      { tag: 'crack', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 2600, gain: 1.25, attack: 0.0007, decay: 0.026 },
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 5800, gain: 0.35, attack: 0.0008, decay: 0.05 },
      { tag: 'body', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 1200, freqEnd: 420, q: 0.68, gain: 2.9, attack: 0.0012, decay: 0.08 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 150, f1: 54, gain: 0.65, attack: 0.0014, decay: 0.08, glide: 0.055 },
      { tag: 'tail', kind: 'noise', buffer: 'pink', filter: 'lowpass', freq: 720, freqEnd: 240, gain: 1.0, attack: 0.004, decay: 0.2 },
      { tag: 'mech', kind: 'click', when: 0.034, freq: 1900, q: 2.2, gain: 1.1, decay: 0.018, ping: 1250, pingGain: 0.32, pingDecay: 0.04 },
      { tag: 'mech', kind: 'click', when: 0.068, freq: 2600, q: 2.6, gain: 0.65, decay: 0.013, ping: 2100, pingGain: 0.2, pingDecay: 0.03 },
    ],
  },

  // ---- suppressed (USP-S / M4A1-S): soft pfft + action clack ----------------
  silenced: {
    level: 0.55,
    cutoff: 26,
    jitterPitch: 0.05,
    jitterGain: 0.08,
    layers: [
      { tag: 'air', kind: 'noise', buffer: 'white', filter: 'highpass', freq: 3600, gain: 0.7, attack: 0.0008, decay: 0.03 },
      { tag: 'hiss', kind: 'noise', buffer: 'white', filter: 'bandpass', freq: 2100, freqEnd: 900, q: 1.2, gain: 2.0, attack: 0.001, decay: 0.06 },
      { tag: 'body', kind: 'noise', buffer: 'pink', filter: 'bandpass', freq: 780, freqEnd: 300, q: 0.85, gain: 2.6, attack: 0.0015, decay: 0.09 },
      { tag: 'thump', kind: 'tone', wave: 'sine', f0: 160, f1: 68, gain: 0.42, attack: 0.0012, decay: 0.06, glide: 0.045 },
      { tag: 'mech', kind: 'click', when: 0.04, freq: 2600, q: 2.6, gain: 1.0, decay: 0.016, ping: 1550, pingGain: 0.3, pingDecay: 0.035 },
      { tag: 'mech', kind: 'click', when: 0.078, freq: 1900, q: 2.2, gain: 0.65, decay: 0.014, ping: 1100, pingGain: 0.18, pingDecay: 0.03 },
    ],
  },
};

/**
 * Per-weapon variants. Unknown ids fall back to a light pistol report.
 * `suppressible` weapons (usp, m4a1) carry a nested `suppressed` variant;
 * `defaultSuppressed` makes the silenced report the default when the caller
 * omits `opts.suppressed`.
 */
const GUN_WEAPONS = {
  // pistols
  glock18: {
    family: 'pistol', pitch: 1.12, level: 0.94,
    tags: { body: { freq: 1.06, decay: 0.92 }, thump: { f0: 1.08, gain: 0.9 }, tail: { gain: 0.85 }, mech: { gain: 0.9 } },
  },
  usp: {
    family: 'pistol', pitch: 0.98, level: 1.12,
    tags: { body: { freq: 0.94, decay: 1.06 }, thump: { gain: 1.08 }, crack: { gain: 1.05 } },
    suppressible: true, defaultSuppressed: true,
    suppressed: {
      family: 'silenced', pitch: 1.06, level: 1.0,
      tags: { body: { gain: 0.9, freq: 1.1 }, hiss: { gain: 1.06 }, mech: { gain: 0.85 } },
    },
  },
  p228: {
    family: 'pistol', pitch: 1.04, level: 1.1,
    tags: { crack: { gain: 1.12 }, body: { freq: 1.04, decay: 0.95 }, mech: { gain: 1.1 } },
  },
  deagle: { family: 'heavy_pistol', pitch: 0.95, level: 0.8 },
  elites: {
    family: 'pistol', pitch: 1.1, level: 1.1,
    tags: { crack: { gain: 0.95, decay: 0.9 }, body: { gain: 0.95 }, tail: { gain: 0.8 }, thump: { gain: 0.88 } },
  },

  // shotguns (pump / auto mechanics added as extra delayed clicks)
  m3: {
    family: 'shotgun', pitch: 0.86, level: 1.1,
    extra: [
      { tag: 'pump', kind: 'click', when: 0.3, freq: 1250, q: 2.2, gain: 1.1, decay: 0.025, ping: 720, pingGain: 0.36, pingDecay: 0.06 },
      { tag: 'pump', kind: 'click', when: 0.41, freq: 2100, q: 2.6, gain: 0.8, decay: 0.018, ping: 1350, pingGain: 0.26, pingDecay: 0.04 },
    ],
  },
  xm1014: {
    family: 'shotgun', pitch: 0.96, level: 0.92,
    tags: { body: { decay: 0.85 }, tail: { decay: 0.8 } },
    extra: [
      { tag: 'pump', kind: 'click', when: 0.1, freq: 1600, q: 2.4, gain: 0.85, decay: 0.018, ping: 900, pingGain: 0.3, pingDecay: 0.045 },
      { tag: 'pump', kind: 'click', when: 0.16, freq: 2300, q: 2.6, gain: 0.55, decay: 0.014, ping: 1500, pingGain: 0.2, pingDecay: 0.03 },
    ],
  },

  // SMGs
  mp5: {
    family: 'smg', pitch: 1.05, level: 0.95,
    tags: { body: { freq: 1.04, decay: 0.92 }, tail: { gain: 0.85 } },
  },
  tmp: {
    family: 'smg', pitch: 1.14, level: 0.86,
    tags: { body: { gain: 0.88, freq: 1.08 }, thump: { gain: 0.85 }, tail: { gain: 0.8 } },
  },
  p90: {
    family: 'smg', pitch: 1.06, level: 0.78,
    tags: { body: { freq: 1.06 }, thump: { gain: 1.0 }, tail: { gain: 0.95 } },
  },
  mac10: {
    family: 'smg', pitch: 0.95, level: 1.05,
    tags: { crack: { gain: 1.35, decay: 1.15 }, body: { freq: 0.86, gain: 1.05 }, thump: { gain: 1.05 }, tail: { gain: 1.15 } },
  },
  ump45: {
    family: 'smg', pitch: 0.86, level: 0.96,
    tags: { body: { freq: 0.76, gain: 1.08 }, thump: { f0: 0.9, gain: 1.3 }, tail: { gain: 1.25, decay: 1.15 }, crack: { gain: 0.85 } },
  },

  // rifles
  galil: {
    family: 'rifle', pitch: 0.94, level: 1.02,
    tags: { body: { freq: 0.88, gain: 1.06 }, thump: { gain: 1.12, f0: 0.95 }, tail: { gain: 1.1 }, crack: { gain: 0.95 } },
  },
  famas: {
    family: 'rifle', pitch: 1.12, level: 0.88,
    tags: { crack: { gain: 1.15, decay: 0.9 }, body: { freq: 1.12, decay: 0.85 }, thump: { gain: 0.85 }, tail: { gain: 0.8, decay: 0.85 } },
  },
  ak47: { family: 'ak', pitch: 0.92, level: 0.92 },
  m4a1: {
    family: 'rifle', pitch: 1.04, level: 1.12,
    tags: { body: { freq: 1.06 }, tail: { gain: 0.88 }, mech: { gain: 1.05 } },
    suppressible: true, defaultSuppressed: true,
    suppressed: {
      family: 'silenced', pitch: 0.93, level: 1.15,
      tags: { body: { gain: 1.12, freq: 0.85 }, thump: { gain: 1.2 }, hiss: { gain: 0.95 }, mech: { gain: 1.12 } },
    },
  },
  sg552: {
    family: 'rifle', pitch: 1.0, level: 1.0,
    tags: { crack: { gain: 1.08 }, body: { freq: 1.02, decay: 1.08 }, tail: { gain: 1.05 } },
  },
  aug: {
    family: 'rifle', pitch: 0.96, level: 0.94,
    tags: { body: { freq: 0.92, gain: 1.04 }, thump: { gain: 1.05 } },
  },

  // snipers
  scout: {
    family: 'sniper', pitch: 1.06, level: 0.74, cutoff: 72,
    tags: {
      crack: { gain: 1.05 },
      body: { gain: 0.92 },
      boom: { f0: 1.15, gain: 0.68, decay: 0.62 },
      boom2: { gain: 0.7 },
      tail: { gain: 0.55, decay: 0.5 },
    },
  },
  awp: {
    family: 'sniper', pitch: 0.88, level: 1.02, cutoff: 100,
    tags: { boom: { gain: 1.05, decay: 1.08 }, body: { decay: 1.1 }, tail: { gain: 1.1, decay: 1.15 } },
  },
  g3sg1: {
    family: 'sniper', pitch: 0.98, level: 0.84, cutoff: 82,
    tags: { crack: { gain: 0.9 }, boom: { gain: 0.88, decay: 0.8 }, tail: { gain: 0.72, decay: 0.62 }, mech: { gain: 1.2 } },
  },
  sg550: {
    family: 'sniper', pitch: 1.02, level: 0.79, cutoff: 80,
    tags: { crack: { gain: 0.95 }, boom: { gain: 0.82, decay: 0.75 }, tail: { gain: 0.68, decay: 0.58 } },
  },

  // machine gun
  m249: {
    family: 'machinegun', pitch: 0.95, level: 1.0,
    tags: { body: { gain: 1.04 }, thump: { gain: 1.05 } },
  },
};

/**
 * Canonical dispatch table: weapon ids, common aliases and the `sound`
 * family keys from `WeaponDef.sound` all resolve to a weapon id (or a
 * special marker handled by `_shot`).
 */
const WEAPON_DISPATCH = {
  // ids
  knife: 'knife',
  glock18: 'glock18', usp: 'usp', p228: 'p228', deagle: 'deagle', elites: 'elites',
  m3: 'm3', xm1014: 'xm1014',
  mp5: 'mp5', tmp: 'tmp', p90: 'p90', mac10: 'mac10', ump45: 'ump45',
  galil: 'galil', famas: 'famas', ak47: 'ak47', m4a1: 'm4a1', sg552: 'sg552', aug: 'aug',
  scout: 'scout', awp: 'awp', g3sg1: 'g3sg1', sg550: 'sg550', m249: 'm249',
  hegrenade: 'hegrenade', flashbang: 'flashbang', smokegrenade: 'smokegrenade', c4: 'c4',
  // WeaponDef.sound family keys
  pistol: 'glock18',
  heavy_pistol: 'deagle',
  smg: 'mp5',
  rifle: 'sg552',
  ak: 'ak47',
  shotgun: 'm3',
  sniper: 'awp',
  machinegun: 'm249',
  silenced: 'm4a1',
  // friendly aliases
  glock: 'glock18', 'glock-18': 'glock18',
  usp45: 'usp', 'usp-s': 'usp',
  eagle: 'deagle', 'desert-eagle': 'deagle', desert_eagle: 'deagle',
  elite: 'elites', dual_elites: 'elites',
  'xm-1014': 'xm1014',
  mp5navy: 'mp5', 'mp5-navy': 'mp5',
  mac: 'mac10', 'mac-10': 'mac10',
  ump: 'ump45', 'ump-45': 'ump45',
  'ak-47': 'ak47',
  m4: 'm4a1', 'm4a1-s': 'm4a1',
  'sg-552': 'sg552', 'sg-550': 'sg550',
  'g3-sg1': 'g3sg1', g3: 'g3sg1',
  mg: 'm249', 'm-249': 'm249',
  he: 'hegrenade', he_grenade: 'hegrenade', grenade: 'hegrenade', throw: 'hegrenade',
  flash: 'flashbang', 'flash-bang': 'flashbang',
  smoke: 'smokegrenade', 'smoke-grenade': 'smokegrenade',
  bomb: 'c4', 'c4-explosive': 'c4',
};

const _gunProfileCache = new Map();

/**
 * Resolve (and cache) a concrete gunshot profile for a weapon id, applying
 * variant tuning, silencer selection and pitch scaling.
 *
 * @param {string} weaponId canonical weapon id
 * @param {boolean} suppressed
 * @returns {{family:string, level:number, cutoff:number, jitterPitch:number, jitterGain:number, layers:Array}}
 */
function resolveGunProfile(weaponId, suppressed) {
  const key = `${weaponId}|${suppressed ? 's' : 'n'}`;
  const cached = _gunProfileCache.get(key);
  if (cached) return cached;

  const spec = GUN_WEAPONS[weaponId] || { family: 'pistol', level: 0.9 };
  let variant = spec;
  if (spec.suppressible && suppressed && spec.suppressed) variant = spec.suppressed;
  const base = GUN_BASES[variant.family] || GUN_BASES.pistol;

  const pitch = variant.pitch == null ? 1 : variant.pitch;
  const layerGain = variant.layerGain == null ? 1 : variant.layerGain;
  const tags = variant.tags || {};
  const layers = [];

  const processLayer = (src, allowTags) => {
    const layer = { ...src };
    if (allowTags && layer.tag && tags[layer.tag]) {
      const ov = tags[layer.tag];
      for (const k in ov) {
        const v = ov[k];
        if (typeof v !== 'number') { layer[k] = v; continue; }
        if (typeof layer[k] === 'number') layer[k] *= v;
        else layer[k] = v;
      }
    }
    for (const k of FREQ_KEYS) {
      if (typeof layer[k] === 'number') layer[k] = Math.max(10, layer[k] * pitch);
    }
    if (typeof layer.gain === 'number') layer.gain *= layerGain;
    if (typeof layer.pingGain === 'number') layer.pingGain *= layerGain;
    layers.push(layer);
  };

  for (const src of base.layers) processLayer(src, true);
  if (variant.extra) for (const src of variant.extra) processLayer(src, true);

  const profile = {
    family: variant.family,
    level: base.level * (variant.level == null ? 1 : variant.level),
    cutoff: variant.cutoff != null ? variant.cutoff : base.cutoff,
    jitterPitch: variant.jitterPitch != null ? variant.jitterPitch : base.jitterPitch,
    jitterGain: variant.jitterGain != null ? variant.jitterGain : base.jitterGain,
    layers,
  };
  _gunProfileCache.set(key, profile);
  return profile;
}

/* ==========================================================================
 * 4. Musical stings (oscillator arpeggios mixed low)
 * ========================================================================== */

/** Note: f = Hz, t = start offset (s), d = decay (s), g = relative gain. */
const STINGS = {
  roundStart: {
    peak: 0.51,
    notes: [
      { f: 220.0, t: 0.0, d: 0.18, g: 0.9 },
      { f: 261.63, t: 0.12, d: 0.18, g: 0.9 },
      { f: 329.63, t: 0.24, d: 0.2, g: 1.0 },
      { f: 440.0, t: 0.38, d: 0.5, g: 1.15 },
    ],
    pads: [{ f: 110.0, t: 0, d: 0.85, g: 0.28 }],
  },
  roundWin: {
    peak: 0.47,
    notes: [
      { f: 293.66, t: 0.0, d: 0.22, g: 0.95 },
      { f: 369.99, t: 0.11, d: 0.22, g: 0.95 },
      { f: 440.0, t: 0.22, d: 0.26, g: 1.0 },
      { f: 587.33, t: 0.35, d: 0.6, g: 1.15 },
      { f: 880.0, t: 0.48, d: 0.5, g: 0.6 },
    ],
    pads: [{ f: 146.83, t: 0, d: 1.0, g: 0.3 }, { f: 220.0, t: 0, d: 0.9, g: 0.16 }],
    shimmer: true,
  },
  roundLose: {
    peak: 0.48,
    dark: true,
    notes: [
      { f: 440.0, t: 0.0, d: 0.24, g: 1.0 },
      { f: 349.23, t: 0.16, d: 0.26, g: 0.95 },
      { f: 293.66, t: 0.32, d: 0.3, g: 0.95 },
      { f: 220.0, t: 0.5, d: 0.7, g: 1.1 },
    ],
    pads: [{ f: 146.83, t: 0, d: 1.05, g: 0.34 }, { f: 110.0, t: 0, d: 1.1, g: 0.22 }],
  },
  matchWin: {
    peak: 0.54,
    notes: [
      { f: 293.66, t: 0.0, d: 0.2, g: 1.0 },
      { f: 369.99, t: 0.11, d: 0.2, g: 1.0 },
      { f: 440.0, t: 0.22, d: 0.22, g: 1.02 },
      { f: 587.33, t: 0.34, d: 0.26, g: 1.1 },
      { f: 739.99, t: 0.47, d: 0.3, g: 1.1 },
      { f: 880.0, t: 0.6, d: 0.9, g: 1.2 },
      { f: 1174.66, t: 0.78, d: 0.8, g: 0.7 },
    ],
    pads: [
      { f: 146.83, t: 0, d: 1.15, g: 0.4 },
      { f: 220.0, t: 0, d: 1.05, g: 0.24 },
      { f: 293.66, t: 0.6, d: 0.8, g: 0.2 },
    ],
    shimmer: true,
  },
  matchLose: {
    peak: 0.52,
    dark: true,
    notes: [
      { f: 440.0, t: 0.0, d: 0.32, g: 1.0 },
      { f: 349.23, t: 0.2, d: 0.34, g: 0.98 },
      { f: 293.66, t: 0.4, d: 0.38, g: 0.96 },
      { f: 220.0, t: 0.62, d: 0.5, g: 0.98 },
      { f: 174.61, t: 0.86, d: 0.8, g: 1.05 },
      { f: 110.0, t: 1.1, d: 1.0, g: 0.8 },
    ],
    pads: [
      { f: 110.0, t: 0, d: 1.2, g: 0.44 },
      { f: 146.83, t: 0.4, d: 1.0, g: 0.24 },
      { f: 73.42, t: 0.8, d: 1.0, g: 0.24 },
    ],
  },
};

/* ==========================================================================
 * 5. Small pure utilities
 * ========================================================================== */

function clampNum(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeWeaponId(raw) {
  if (raw && typeof raw === 'object') {
    const byId = normalizeWeaponId(raw.id);
    if (byId && WEAPON_DISPATCH[byId]) return byId;
    return normalizeWeaponId(raw.sound);
  }
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function normalizeSurface(surface) {
  if (typeof surface !== 'string') return 'sand';
  const s = surface.trim().toLowerCase();
  if (!s) return 'sand';
  if (s.includes('wood') || s.includes('plank')) return 'wood';
  if (s.includes('metal') || s.includes('steel') || s.includes('grate') || s.includes('iron')) return 'metal';
  if (s.includes('stone') || s.includes('concrete') || s.includes('tile') || s.includes('marble') || s.includes('rock')) return 'stone';
  if (s.includes('gravel') || s.includes('pebble') || s.includes('rubble')) return 'gravel';
  if (s.includes('grass') || s.includes('dirt') || s.includes('mud') || s.includes('soil')) return 'dirt';
  return 'sand';
}

/**
 * Build a seamlessly loopable mono noise buffer.
 * Algorithm: generate `len + xf` samples and crossfade the head with the
 * continuation past `len`, so wrapping from the last sample to the first is
 * sample-continuous (no click every loop).
 */
function makeNoiseBuffer(ctx, kind, seconds, xfadeSeconds) {
  const sr = Math.max(8000, Math.floor(ctx.sampleRate || 44100));
  const len = Math.max(64, Math.floor(sr * seconds));
  const xf = Math.max(8, Math.min(len >> 1, Math.floor(sr * xfadeSeconds)));
  const total = len + xf;
  const raw = new Float32Array(total);

  if (kind === 'white') {
    for (let i = 0; i < total; i++) raw[i] = Math.random() * 2 - 1;
  } else if (kind === 'pink') {
    // Paul Kellet's economy pink-noise filter (−3 dB/oct).
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < total; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    // Brown / red noise: leaky integrator (−6 dB/oct).
    let last = 0;
    for (let i = 0; i < total; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      raw[i] = last * 3.5;
    }
  }

  for (let i = 0; i < xf; i++) {
    const t = i / xf;
    raw[i] = raw[i] * t + raw[len + i] * (1 - t);
  }

  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(raw[i]);
    if (a > peak) peak = a;
  }
  const norm = peak > 1e-6 ? 0.97 / peak : 1;

  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  for (let i = 0; i < len; i++) out[i] = raw[i] * norm;
  return buf;
}

/* ==========================================================================
 * 6. AudioSys
 * ========================================================================== */

export class AudioSys {
  constructor() {
    /** @type {AudioContext|null} */
    this._ctx = null;
    /** @type {GainNode|null} */
    this._input = null;
    /** @type {DynamicsCompressorNode|null} */
    this._comp = null;
    /** @type {GainNode|null} */
    this._master = null;
    /** @type {{white:AudioBuffer, pink:AudioBuffer, brown:AudioBuffer}|null} */
    this._noise = null;

    this._volume = DEFAULT_VOLUME;
    this._muted = false;
    this._ambientIntensity = 1;
    this._ambientWanted = false;
    /** @type {object|null} */
    this._ambient = null;

    /** @type {Set<object>} */
    this._voices = new Set();
    /** @type {Set<object>} */
    this._gunVoices = new Set();
    /** @type {Set<object>} */
    this._boomVoices = new Set();

    this._unsupported = false;
    this._hooksInstalled = false;
    this._resumeHandler = null;
    this._visHandler = null;
    this._errorCount = 0;
  }

  /* ------------------------------------------------------------------------
   * 6.1 Public state
   * ---------------------------------------------------------------------- */

  /** @returns {boolean} whether mute is currently active */
  get muted() {
    return this._muted;
  }

  /** @returns {boolean} whether the audio graph has been unlocked */
  get unlocked() {
    return this._ready();
  }

  /** @returns {number} current master volume 0..1 */
  get volume() {
    return this._volume;
  }

  /* ------------------------------------------------------------------------
   * 6.2 Lifecycle: unlock / volume / mute / dispose
   * ---------------------------------------------------------------------- */

  /**
   * Create (first call) or resume (later calls) the AudioContext. Must be
   * triggered from a user gesture; idempotent and safe to call repeatedly.
   * Never rejects.
   *
   * @returns {Promise<boolean>} resolves true once the graph exists
   */
  unlock() {
    try {
      if (this._ctx && this._ctx.state === 'closed') this._teardown();
      if (!this._ctx) {
        if (this._unsupported) return Promise.resolve(false);
        const root = typeof globalThis !== 'undefined' ? globalThis : null;
        const Ctor = root && (root.AudioContext || root.webkitAudioContext);
        if (typeof Ctor !== 'function') {
          this._unsupported = true;
          return Promise.resolve(false);
        }
        let ctx = null;
        try {
          ctx = new Ctor({ latencyHint: 'interactive' });
        } catch {
          try { ctx = new Ctor(); } catch { ctx = null; }
        }
        if (!ctx) return Promise.resolve(false);
        this._ctx = ctx;
        try {
          this._setupGraph();
        } catch (err) {
          this._report(err);
          this._teardown();
          return Promise.resolve(false);
        }
        this._installGestureHooks();
        if (this._ambientWanted) {
          try { this._startAmbient(); } catch (err) { this._report(err); }
        }
      } else if (this._ambientWanted && !this._ambient) {
        try { this._startAmbient(); } catch (err) { this._report(err); }
      }

      const ctx = this._ctx;
      if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try {
          const p = ctx.resume();
          if (p && typeof p.then === 'function') {
            return p.then(() => !!this._ctx, () => !!this._ctx);
          }
        } catch {
          /* resume may throw if the context is unusable; graph may still exist */
        }
      }
      return Promise.resolve(!!this._ctx);
    } catch (err) {
      this._report(err);
      return Promise.resolve(false);
    }
  }

  /**
   * Set master volume (0..1). Applies immediately to everything, including
   * running ambience loops.
   * @param {number} v
   */
  setMasterVolume(v) {
    this._guard(() => {
      const n = Number(v);
      if (!Number.isFinite(n)) return;
      this._volume = Math.min(1, Math.max(0, n));
      this._applyMasterGain(0.04);
    });
  }

  /**
   * Mute / unmute everything without stopping loops (so unmuting resumes
   * ambience in place).
   * @param {boolean} bool
   */
  setMuted(bool) {
    this._guard(() => {
      this._muted = !!bool;
      this._applyMasterGain(0.04);
    });
  }

  /** Tear everything down and close the AudioContext (optional utility). */
  dispose() {
    this._guard(() => {
      this._ambientWanted = false;
      this._stopAmbient(0);
      this._teardown();
    });
  }

  /* ------------------------------------------------------------------------
   * 6.3 One-shots: weapons
   * ---------------------------------------------------------------------- */

  /**
   * Fire report for a weapon (or knife/grenade/c4 fallback). Safe with
   * unknown ids (falls back to a light pistol report) and before unlock.
   *
   * @param {string} weaponId weapon id (`ak47`, `awp`, …) or sound family key
   * @param {{suppressed?:boolean, volume?:number, pan?:number, distance?:number, isLocal?:boolean}} [opts]
   */
  shot(weaponId, opts = {}) {
    this._guard(() => this._shot(weaponId, opts));
  }

  /**
   * Footstep. Local steps are quieter than positional enemy steps.
   * @param {{volume?:number, pan?:number, distance?:number, isLocal?:boolean, surface?:string}} [opts]
   */
  footstep(opts = {}) {
    this._guard(() => this._footstep(opts));
  }

  /**
   * Reload foley (mag out → mag in → bolt/slide), tuned per weapon family.
   * @param {string} weaponId
   * @param {{volume?:number, pan?:number}} [opts]
   */
  reload(weaponId, opts = {}) {
    this._guard(() => this._reload(weaponId, opts));
  }

  /** Weapon draw / raise foley. */
  equip(opts = {}) {
    this._guard(() => this._equip(opts));
  }

  /** Dry-fire click. */
  emptyClick(opts = {}) {
    this._guard(() => this._emptyClick(opts));
  }

  /**
   * Subtle hit-confirmation tick; headshots are brighter and doubled.
   * @param {boolean} [headshot=false]
   * @param {{volume?:number, pan?:number}} [opts]
   */
  hitMarker(headshot = false, opts = {}) {
    this._guard(() => this._hitMarker(!!headshot, opts));
  }

  /**
   * Knife whoosh. `stab` gives a shorter, tighter swish.
   * @param {boolean} [stab=false]
   * @param {{volume?:number, pan?:number, distance?:number, isLocal?:boolean}} [opts]
   */
  knifeSwing(stab = false, opts = {}) {
    this._guard(() => this._knifeSwing(stab, opts));
  }

  /** Wet knife impact thud. */
  knifeHit(opts = {}) {
    this._guard(() => this._knifeHit(opts));
  }

  /** Player took damage: dull thud + muffled body blow. */
  hurt(opts = {}) {
    this._guard(() => this._hurt(opts));
  }

  /* ------------------------------------------------------------------------
   * 6.4 One-shots: world / bomb / flash
   * ---------------------------------------------------------------------- */

  /**
   * HE grenade explosion.
   * @param {{distance?:number, pan?:number, volume?:number}} [opts]
   */
  explosion(opts = {}) {
    this._guard(() => this._explosion(opts));
  }

  /** Grenade bouncing off geometry: short metallic clink. */
  grenadeBounce(opts = {}) {
    this._guard(() => this._grenadeBounce(opts));
  }

  /** Flashbang tinnitus ring + muffled pressure bed. */
  flashRing(opts = {}) {
    this._guard(() => this._flashRing(opts));
  }

  /**
   * C4 beep. `urgent` is higher, slightly longer and doubled.
   * @param {boolean} [urgent=false]
   * @param {{distance?:number, pan?:number, volume?:number}} [opts]
   */
  bombTick(urgent = false, opts = {}) {
    this._guard(() => this._bombTick(urgent, opts));
  }

  /** C4 armed announcement sting. */
  bombPlanted(opts = {}) {
    this._guard(() => this._bombPlanted(opts));
  }

  /** C4 detonation: bigger, longer and deeper than a grenade. */
  bombExploded(opts = {}) {
    this._guard(() => this._bombExploded(opts));
  }

  /** Defuse start: soft electronic ticks + low hum. */
  defuseStart(opts = {}) {
    this._guard(() => this._defuseStart(opts));
  }

  /** Defuse success: rising chime. */
  defused(opts = {}) {
    this._guard(() => this._defused(opts));
  }

  /** Generic positive two-note confirmation (plant complete / pickup). */
  actionDone(opts = {}) {
    this._guard(() => this._actionDone(opts));
  }

  /* ------------------------------------------------------------------------
   * 6.5 One-shots: UI & round stings
   * ---------------------------------------------------------------------- */

  /** Soft UI button click. */
  uiClick(opts = {}) {
    this._guard(() => this._uiClick(opts));
  }

  /** Purchase confirmation: register click + bright two-note ping. */
  buy(opts = {}) {
    this._guard(() => this._buy(opts));
  }

  /** Denied / error: low double buzz. */
  uiDenied(opts = {}) {
    this._guard(() => this._uiDenied(opts));
  }

  /** Round start fanfare (rising four-note arpeggio + low pad). */
  roundStart(opts = {}) {
    this._guard(() => this._sting('roundStart', opts));
  }

  /** Round won: bright major arpeggio. */
  roundWin(opts = {}) {
    this._guard(() => this._sting('roundWin', opts));
  }

  /** Round lost: descending minor figure. */
  roundLose(opts = {}) {
    this._guard(() => this._sting('roundLose', opts));
  }

  /** Match won: extended fanfare. */
  matchWin(opts = {}) {
    this._guard(() => this._sting('matchWin', opts));
  }

  /** Match lost: slow descending minor elegy. */
  matchLose(opts = {}) {
    this._guard(() => this._sting('matchLose', opts));
  }

  /**
   * Subtle freeze-time countdown tick; rises in pitch when ≤ 3 s remain.
   * @param {number} secondsLeft
   * @param {{volume?:number, pan?:number}} [opts]
   */
  freezeTick(secondsLeft, opts = {}) {
    this._guard(() => this._freezeTick(secondsLeft, opts));
  }

  /* ------------------------------------------------------------------------
   * 6.6 Ambience
   * ---------------------------------------------------------------------- */

  /** Start the desert wind + drone loop (fades in). Safe before unlock: it
   *  remembers the request and starts when `unlock()` succeeds. Idempotent. */
  ambientStart() {
    this._guard(() => {
      this._ambientWanted = true;
      if (!this._ready()) return;
      this._tryResume();
      this._startAmbient();
    });
  }

  /** Stop the ambience loop (fades out and disposes its nodes). */
  ambientStop() {
    this._guard(() => {
      this._ambientWanted = false;
      this._stopAmbient(0.7);
    });
  }

  /**
   * Scale ambient loudness 0..1 (applies smoothly to the running loop).
   * @param {number} v
   */
  setAmbientIntensity(v) {
    this._guard(() => {
      this._ambientIntensity = clampNum(v, 1, 0, 1);
      if (this._ambient && !this._ambient.stopping) this._applyAmbientLevel(0.12);
    });
  }

  /* ------------------------------------------------------------------------
   * 6.7 Positional helper (instance convenience)
   * ---------------------------------------------------------------------- */

  /**
   * Compute distance/pan/attenuation for a source and listener object.
   * @param {{x:number, z:number}} source
   * @param {{x:number, z:number, yaw?:number}} listener
   * @param {number} [cutoff=60]
   * @returns {{distance:number, pan:number, gain:number}}
   */
  spatial(source, listener, cutoff = 60) {
    const sx = Number(source && source.x) || 0;
    const sz = Number(source && source.z) || 0;
    const lx = Number(listener && listener.x) || 0;
    const lz = Number(listener && listener.z) || 0;
    const yaw = Number(listener && listener.yaw) || 0;
    return computeSpatial(sx, sz, lx, lz, yaw, cutoff);
  }

  /* ========================================================================
   * 7. Internals: graph, unlock plumbing, voice management
   * ====================================================================== */

  _report(err) {
    this._errorCount = (this._errorCount || 0) + 1;
    if (this._errorCount <= 3 && typeof console !== 'undefined' && console.warn) {
      console.warn('[audio]', err && err.message ? err.message : err);
    }
  }

  _guard(fn) {
    try {
      return fn();
    } catch (err) {
      this._report(err);
      return undefined;
    }
  }

  _ready() {
    return !!(this._ctx && this._input && this._ctx.state !== 'closed');
  }

  _now() {
    return this._ctx ? this._ctx.currentTime : 0;
  }

  _setupGraph() {
    const ctx = this._ctx;
    const input = ctx.createGain();
    input.gain.value = 1;

    const comp = ctx.createDynamicsCompressor();
    // Gentle master bus compression: nearly transparent for normal levels
    // (so the mix design below is predictable), acting as a soft limiter for
    // stacked AWP / explosion / machine-gun peaks.
    comp.threshold.value = -3;
    comp.knee.value = 8;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;

    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : this._volume;

    input.connect(comp);
    comp.connect(master);
    master.connect(ctx.destination);

    this._input = input;
    this._comp = comp;
    this._master = master;
    this._noise = {
      white: makeNoiseBuffer(ctx, 'white', NOISE_SECONDS, NOISE_XFADE_SECONDS),
      pink: makeNoiseBuffer(ctx, 'pink', NOISE_SECONDS, NOISE_XFADE_SECONDS),
      brown: makeNoiseBuffer(ctx, 'brown', NOISE_SECONDS, NOISE_XFADE_SECONDS),
    };
  }

  _teardown() {
    this._removeGestureHooks();
    try { if (this._ambient) this._disposeAmbient(this._ambient); } catch { /* ignore */ }
    for (const v of Array.from(this._voices)) {
      try { this._killVoice(v); } catch { /* ignore */ }
    }
    for (const key of ['_input', '_comp', '_master']) {
      const node = this[key];
      if (node) {
        try { node.disconnect(); } catch { /* ignore */ }
      }
      this[key] = null;
    }
    const ctx = this._ctx;
    this._ctx = null;
    this._noise = null;
    this._ambient = null;
    if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
  }

  _applyMasterGain(ramp = 0.04) {
    const master = this._master;
    if (!master || !this._ctx) return;
    const target = this._muted ? 0 : this._volume;
    const now = this._now();
    const p = master.gain;
    try {
      if (ramp > 0) {
        if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
        else p.cancelScheduledValues(now);
        p.linearRampToValueAtTime(target, now + Math.max(0.01, ramp));
      } else {
        p.cancelScheduledValues(now);
        p.setValueAtTime(target, now);
      }
    } catch {
      try { p.value = target; } catch { /* ignore */ }
    }
  }

  _tryResume() {
    const ctx = this._ctx;
    if (!ctx || ctx.state !== 'suspended' || typeof ctx.resume !== 'function') return;
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  }

  /** Self-heal a context that the browser suspended (tab switch, etc.).
   *  Only ever resumes an existing context; never creates one pre-unlock. */
  _installGestureHooks() {
    if (this._hooksInstalled) return;
    this._hooksInstalled = true;
    const root = typeof globalThis !== 'undefined' ? globalThis : null;
    if (!root || typeof root.addEventListener !== 'function') return;
    this._resumeHandler = () => {
      if (this._ctx && this._ctx.state === 'suspended') this._tryResume();
    };
    for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) {
      try { root.addEventListener(ev, this._resumeHandler, { capture: true, passive: true }); } catch {
        try { root.addEventListener(ev, this._resumeHandler, true); } catch { /* ignore */ }
      }
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._visHandler = () => {
        if (document.visibilityState === 'visible' && this._ctx && this._ctx.state === 'suspended') this._tryResume();
      };
      try { document.addEventListener('visibilitychange', this._visHandler); } catch { /* ignore */ }
    }
  }

  _removeGestureHooks() {
    if (!this._hooksInstalled) return;
    this._hooksInstalled = false;
    const root = typeof globalThis !== 'undefined' ? globalThis : null;
    if (root && typeof root.removeEventListener === 'function' && this._resumeHandler) {
      for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) {
        try { root.removeEventListener(ev, this._resumeHandler, true); } catch { /* ignore */ }
      }
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function' && this._visHandler) {
      try { document.removeEventListener('visibilitychange', this._visHandler); } catch { /* ignore */ }
    }
    this._resumeHandler = null;
    this._visHandler = null;
  }

  /** Create a StereoPanner if available; returns null when panning is not
   *  supported (sound still plays centred). */
  _makePanner(pan) {
    const ctx = this._ctx;
    if (!ctx || typeof ctx.createStereoPanner !== 'function') return null;
    try {
      const p = ctx.createStereoPanner();
      p.pan.value = clampNum(pan, 0, -1, 1);
      return p;
    } catch {
      return null;
    }
  }

  /* ---- options helpers -------------------------------------------------- */

  _localMix(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    return {
      volume: clampNum(o.volume, 1, 0, 2),
      pan: clampNum(o.pan, 0, -1, 1),
    };
  }

  _spatialFor(opts, cutoff, power = 2) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const isLocal = o.isLocal === true;
    const volume = clampNum(o.volume, 1, 0, 2);
    const pan = isLocal ? 0 : clampNum(o.pan, 0, -1, 1);
    const distance = isLocal ? 0 : Math.max(0, clampNum(o.distance, 0, 0, 1e6));
    const att = computeAttenuation(distance, cutoff, power);
    return {
      isLocal,
      volume,
      pan,
      distance,
      attenuation: att,
      gain: att * volume * (!isLocal && Math.abs(pan) <= PAN_DEAD_ZONE ? Math.SQRT1_2 : 1),
      toneHz: this._distanceTone(distance, cutoff),
    };
  }

  /** Air absorption: 0 (no low-pass) when close, rolling down to ~960 Hz at
   *  the cutoff distance. */
  _distanceTone(distance, cutoff) {
    if (!(distance > 3)) return 0;
    const c = cutoff > 0 ? cutoff : 60;
    const x = Math.min(1, Math.max(0, (distance - 3) / Math.max(1, c - 3)));
    return 16000 * Math.pow(0.06, x);
  }

  /* ---- voice management -------------------------------------------------- */

  _pickQuietest(set) {
    let quietest = null;
    for (const v of set) {
      if (!quietest || v.prio < quietest.prio) quietest = v;
    }
    return quietest;
  }

  _ensureCapacity(kind, prio) {
    this._pruneVoices();
    // Category caps: gunshots and explosions can evict a quieter voice, but
    // a quiet incoming voice is dropped when the budget is full.
    if (kind === 'gun' && this._gunVoices.size >= MAX_GUN_VOICES) {
      const q = this._pickQuietest(this._gunVoices);
      if (!q || prio <= q.prio * 1.02) return false;
      this._killVoice(q);
    }
    if (kind === 'boom' && this._boomVoices.size >= MAX_BOOM_VOICES) {
      const q = this._pickQuietest(this._boomVoices);
      if (!q || prio <= q.prio * 1.02) return false;
      this._killVoice(q);
    }
    if (this._voices.size >= MAX_TOTAL_VOICES) {
      const q = this._pickQuietest(this._voices);
      if (q && prio > q.prio * 1.05) {
        this._killVoice(q);
        return true;
      }
      // Guns and explosions are important: drop them rather than exceed the
      // budget. Other quiet one-shots may use the small overflow allowance.
      return this._voices.size < MAX_TOTAL_VOICES + MAX_TOTAL_OVERFLOW && kind !== 'gun' && kind !== 'boom';
    }
    return true;
  }

  _beginVoice(kind, prio, opts = {}) {
    const ctx = this._ctx;
    if (!ctx || !this._input || ctx.state === 'closed') return null;
    if (!this._ensureCapacity(kind, prio)) return null;

    const gain = ctx.createGain();
    gain.gain.value = clampNum(opts.gain, 1, 0, 8);
    const nodes = [gain];
    let tail = gain;

    const toneHz = opts.toneHz || 0;
    if (toneHz && toneHz < 15000) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = clampNum(toneHz, 1200, 80, 18000);
      lp.Q.value = 0.5;
      tail.connect(lp);
      tail = lp;
      nodes.push(lp);
    }

    const pan = clampNum(opts.pan, 0, -1, 1);
    if (Math.abs(pan) > PAN_DEAD_ZONE) {
      const panner = this._makePanner(pan);
      if (panner) {
        tail.connect(panner);
        tail = panner;
        nodes.push(panner);
      }
    }
    tail.connect(this._input);

    return {
      kind,
      prio: Math.max(0, prio),
      input: gain,
      nodes,
      sources: [],
      t0: this._now(),
      cleaned: false,
      ctxEnd: 0,
      wallEnd: 0,
    };
  }

  _finalizeVoice(v) {
    let maxStop = 0;
    let sentinel = null;
    for (const s of v.sources) {
      if (s.stopAt > maxStop) {
        maxStop = s.stopAt;
        sentinel = s;
      }
    }
    v.ctxEnd = maxStop;
    const now = this._now();
    v.wallEnd = Date.now() + Math.max(0, maxStop - now) * 1000 + 900;
    if (sentinel) {
      sentinel.node.onended = () => { this._cleanupVoice(v); };
    }
    this._voices.add(v);
    if (v.kind === 'gun') this._gunVoices.add(v);
    else if (v.kind === 'boom') this._boomVoices.add(v);
  }

  _cleanupVoice(v) {
    if (!v || v.cleaned) return;
    v.cleaned = true;
    for (const s of v.sources) {
      try { s.node.onended = null; } catch { /* ignore */ }
      try { s.node.stop(); } catch { /* already stopped */ }
    }
    for (const n of v.nodes) {
      try { n.disconnect(); } catch { /* ignore */ }
    }
    this._voices.delete(v);
    this._gunVoices.delete(v);
    this._boomVoices.delete(v);
  }

  _killVoice(v) {
    if (!v || v.cleaned) return;
    for (const s of v.sources) {
      try { s.node.onended = null; } catch { /* ignore */ }
      try { s.node.stop(0); } catch { /* ignore */ }
    }
    this._cleanupVoice(v);
  }

  _pruneVoices() {
    if (!this._voices.size) return;
    const ctx = this._ctx;
    if (!ctx) return;
    const nowCtx = ctx.currentTime || 0;
    const nowWall = Date.now();
    for (const v of Array.from(this._voices)) {
      if ((v.ctxEnd && nowCtx > v.ctxEnd + 0.35) || (v.wallEnd && nowWall > v.wallEnd)) {
        this._killVoice(v);
      }
    }
  }

  /** Run a voice builder with automatic error cleanup and finalisation. */
  _playVoice(kind, prio, voiceOpts, build) {
    const v = this._beginVoice(kind, prio, voiceOpts);
    if (!v) return false;
    try {
      build(v);
      if (!v.sources.length) {
        this._cleanupVoice(v);
        return false;
      }
      this._finalizeVoice(v);
      return true;
    } catch (err) {
      this._cleanupVoice(v);
      this._report(err);
      return false;
    }
  }

  /** Local (non-positional) one-shot wrapper: scales by opts.volume. */
  _playLocal(baseLevel, opts, build, kind = 'sfx') {
    const mix = this._localMix(opts);
    const level = baseLevel * mix.volume;
    if (level <= 0.0008) return false;
    return this._playVoice(kind, level, { gain: level, pan: mix.pan }, build);
  }

  /* ========================================================================
   * 8. Synthesis primitives
   * ====================================================================== */

  /**
   * Schedule attack → hold → exponential decay on a gain AudioParam.
   * `ramp` is the exponential ramp duration, chosen by callers as 2× the
   * nominal `decay` so that the envelope is ~-40 dB after `decay` seconds
   * (and effectively silent at 2× decay).
   */
  _scheduleEnv(param, t, peak, atk, hold, ramp) {
    const p = Math.max(0.0002, peak);
    param.setValueAtTime(EPS, t);
    param.linearRampToValueAtTime(p, t + atk);
    if (hold > 0) param.setValueAtTime(p, t + atk + hold);
    param.exponentialRampToValueAtTime(EPS, t + atk + hold + ramp);
  }

  /**
   * Add a filtered-noise layer to a voice (source → filter → envelope → voice).
   * All times are relative to the voice start.
   */
  _addNoise(v, o = {}) {
    const ctx = this._ctx;
    const buf = this._noise && (this._noise[o.buffer] || this._noise.white);
    if (!buf) return;
    const t = v.t0 + Math.max(0, o.when || 0);
    const peak = Math.max(0.0002, o.gain == null ? 0.5 : o.gain);
    const atk = Math.max(0.0008, o.attack == null ? 0.002 : o.attack);
    const hold = Math.max(0, o.hold == null ? 0 : o.hold);
    const dec = Math.max(0.006, o.decay == null ? 0.1 : o.decay);
    const ramp = dec * 2;
    const dur = atk + hold + ramp;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const rate = clampNum(o.rate, 1, 0.25, 4);
    if (rate !== 1) src.playbackRate.value = rate;
    const maxOffset = Math.max(0, buf.duration - 0.05);
    const offset = o.offset != null
      ? Math.max(0, Math.min(maxOffset, o.offset))
      : Math.random() * maxOffset;

    let node = src;
    let filterNode = null;
    if (o.filter) {
      filterNode = ctx.createBiquadFilter();
      filterNode.type = o.filter;
      const f0 = clampNum(o.freq, 1000, 20, 18000);
      filterNode.frequency.setValueAtTime(f0, t);
      if (o.freqEnd != null) {
        const f1 = clampNum(o.freqEnd, f0, 20, 18000);
        if (Math.abs(f1 - f0) > 0.5) {
          const sweep = Math.max(0.01, o.sweep != null ? o.sweep : dur);
          filterNode.frequency.exponentialRampToValueAtTime(f1, t + sweep);
        }
      }
      filterNode.Q.value = clampNum(o.q, 0.8, 0.0001, 30);
      src.connect(filterNode);
      node = filterNode;
    }

    const env = ctx.createGain();
    this._scheduleEnv(env.gain, t, peak, atk, hold, ramp);
    node.connect(env);
    env.connect(v.input);

    src.start(t, offset);
    const stopAt = t + dur + 0.05;
    src.stop(stopAt);

    v.nodes.push(src);
    if (filterNode) v.nodes.push(filterNode);
    v.nodes.push(env);
    v.sources.push({ node: src, stopAt });
  }

  /**
   * Add an oscillator layer to a voice (osc → optional low-pass → env → voice).
   * `f0` glides exponentially to `f1` over `glide` seconds.
   */
  _addTone(v, o = {}) {
    const ctx = this._ctx;
    if (!ctx) return;
    const t = v.t0 + Math.max(0, o.when || 0);
    const peak = Math.max(0.0002, o.gain == null ? 0.4 : o.gain);
    const atk = Math.max(0.0008, o.attack == null ? 0.002 : o.attack);
    const hold = Math.max(0, o.hold == null ? 0 : o.hold);
    const dec = Math.max(0.006, o.decay == null ? 0.12 : o.decay);
    const ramp = dec * 2;
    const dur = atk + hold + ramp;

    const osc = ctx.createOscillator();
    osc.type = o.wave || 'sine';
    const f0 = clampNum(o.f0, 220, 8, 18000);
    osc.frequency.setValueAtTime(f0, t);
    if (o.f1 != null) {
      const f1 = clampNum(o.f1, f0, 8, 18000);
      if (Math.abs(f1 - f0) > 0.5) {
        const glide = Math.max(0.005, o.glide != null ? o.glide : Math.min(dur, dec));
        osc.frequency.exponentialRampToValueAtTime(f1, t + Math.min(glide, dur));
      }
    }
    if (o.detune) osc.detune.value = clampNum(o.detune, 0, -2400, 2400);

    let node = osc;
    let lp = null;
    if (o.lowpass) {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = clampNum(o.lowpass, 1200, 40, 18000);
      lp.Q.value = clampNum(o.lpQ, 0.7, 0.0001, 20);
      osc.connect(lp);
      node = lp;
    }

    const env = ctx.createGain();
    this._scheduleEnv(env.gain, t, peak, atk, hold, ramp);
    node.connect(env);
    env.connect(v.input);

    osc.start(t);
    const stopAt = t + dur + 0.05;
    osc.stop(stopAt);

    v.nodes.push(osc);
    if (lp) v.nodes.push(lp);
    v.nodes.push(env);
    v.sources.push({ node: osc, stopAt });
  }

  /** Mechanical click: band-passed noise tick + optional metallic ping. */
  _addClick(v, o = {}) {
    const when = Math.max(0, o.when || 0);
    this._addNoise(v, {
      buffer: o.buffer || 'white',
      filter: 'bandpass',
      freq: o.freq == null ? 2200 : o.freq,
      q: o.q == null ? 2.4 : o.q,
      gain: o.gain == null ? 0.18 : o.gain,
      attack: 0.0008,
      decay: o.decay == null ? 0.014 : o.decay,
      when,
    });
    if (o.ping) {
      this._addTone(v, {
        wave: o.pingWave || 'triangle',
        f0: o.ping,
        f1: o.ping * 0.82,
        gain: o.pingGain == null ? 0.07 : o.pingGain,
        attack: 0.0008,
        decay: o.pingDecay == null ? 0.04 : o.pingDecay,
        glide: Math.max(0.01, (o.pingDecay == null ? 0.04 : o.pingDecay) * 0.7),
        when,
      });
    }
  }

  /** Dispatch one gun-profile layer with an extra pitch multiplier. */
  _addProfileLayer(v, layer, pitchMul) {
    const p = pitchMul || 1;
    if (layer.kind === 'noise') {
      this._addNoise(v, {
        buffer: layer.buffer,
        filter: layer.filter,
        freq: layer.freq != null ? layer.freq * p : undefined,
        freqEnd: layer.freqEnd != null ? layer.freqEnd * p : undefined,
        sweep: layer.sweep,
        q: layer.q,
        gain: layer.gain,
        attack: layer.attack,
        hold: layer.hold,
        decay: layer.decay,
        when: layer.when,
        rate: (layer.rate == null ? 1 : layer.rate) * p,
        offset: layer.offset,
      });
    } else if (layer.kind === 'tone') {
      this._addTone(v, {
        wave: layer.wave,
        f0: layer.f0 * p,
        f1: layer.f1 != null ? layer.f1 * p : undefined,
        gain: layer.gain,
        attack: layer.attack,
        hold: layer.hold,
        decay: layer.decay,
        glide: layer.glide,
        lowpass: layer.lowpass,
        when: layer.when,
        detune: layer.detune,
      });
    } else if (layer.kind === 'click') {
      this._addClick(v, {
        when: layer.when,
        freq: layer.freq != null ? layer.freq * p : undefined,
        q: layer.q,
        gain: layer.gain,
        decay: layer.decay,
        ping: layer.ping != null ? layer.ping * p : 0,
        pingGain: layer.pingGain,
        pingDecay: layer.pingDecay,
        pingWave: layer.pingWave,
        buffer: layer.buffer,
      });
    }
  }

  /* ========================================================================
   * 9. Sound implementations
   * ====================================================================== */

  _shot(weaponId, opts = {}) {
    if (!this._ready()) return;
    const id = normalizeWeaponId(weaponId);
    const target = WEAPON_DISPATCH[id] || '';
    if (target === 'knife') return this._knifeSwing(false, opts);
    if (target === 'hegrenade' || target === 'flashbang' || target === 'smokegrenade') {
      return this._throwGrenade(target, opts);
    }
    if (target === 'c4') return this._c4Click(opts);

    const gunId = target && GUN_WEAPONS[target] ? target : 'glock18';
    const spec = GUN_WEAPONS[gunId];
    const o = opts && typeof opts === 'object' ? opts : {};
    const suppressed = o.suppressed != null ? !!o.suppressed : !!(spec && spec.defaultSuppressed);
    const profile = resolveGunProfile(gunId, suppressed);
    const sp = this._spatialFor(o, profile.cutoff);
    if (sp.gain <= 0.0001) return;

    const pitchMul = 1 + (Math.random() * 2 - 1) * profile.jitterPitch;
    const gainJitter = 1 + (Math.random() * 2 - 1) * profile.jitterGain;
    const level = sp.gain * profile.level * gainJitter * (sp.isLocal ? 1 : 0.94);
    if (level < 0.005) return;

    this._playVoice('gun', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      for (const layer of profile.layers) this._addProfileLayer(v, layer, pitchMul);
    });
  }

  _footstep(opts = {}) {
    if (!this._ready()) return;
    const o = opts && typeof opts === 'object' ? opts : {};
    const surface = normalizeSurface(o.surface);
    const { isLocal, gain, pan, toneHz } = this._spatialFor(o, FOOTSTEP_CUTOFF, 2.2);
    const base = isLocal ? 0.35 : 0.85 * 0.9;
    const level = base * gain * (0.85 + Math.random() * 0.3);
    if (level < 0.004) return;
    const pitch = 0.86 + Math.random() * 0.3;
    this._playVoice('sfx', level, { gain: level, pan, toneHz }, (v) => {
      this._footstepLayers(v, surface, pitch, isLocal);
    });
  }

  _footstepLayers(v, surface, p, isLocal) {
    const n = (o) => this._addNoise(v, {
      ...o,
      freq: o.freq != null ? o.freq * p : undefined,
      freqEnd: o.freqEnd != null ? o.freqEnd * p : undefined,
      rate: (o.rate == null ? 1 : o.rate) * p,
    });
    const t = (o) => this._addTone(v, {
      ...o,
      f0: o.f0 * p,
      f1: o.f1 != null ? o.f1 * p : undefined,
    });
    const soft = isLocal ? 0.9 : 1;
    switch (surface) {
      case 'stone':
        n({ buffer: 'white', filter: 'bandpass', freq: 1550, freqEnd: 850, q: 1.1, gain: 1.5 * soft, attack: 0.003, decay: 0.045 });
        n({ buffer: 'white', filter: 'highpass', freq: 3200, gain: 0.55, attack: 0.002, decay: 0.018 });
        n({ buffer: 'pink', filter: 'lowpass', freq: 520, gain: 0.85, attack: 0.003, decay: 0.055 });
        t({ wave: 'sine', f0: 115, f1: 72, gain: 0.6, attack: 0.004, decay: 0.045, glide: 0.035 });
        break;
      case 'wood':
        n({ buffer: 'white', filter: 'bandpass', freq: 440, q: 1.6, gain: 1.6 * soft, attack: 0.004, decay: 0.06 });
        n({ buffer: 'white', filter: 'bandpass', freq: 950, q: 2.0, gain: 0.75, attack: 0.003, decay: 0.03 });
        n({ buffer: 'pink', filter: 'lowpass', freq: 700, gain: 0.85, attack: 0.004, decay: 0.07 });
        t({ wave: 'sine', f0: 135, f1: 85, gain: 0.7, attack: 0.004, decay: 0.055, glide: 0.04 });
        break;
      case 'metal':
        t({ wave: 'triangle', f0: 1080, f1: 1020, gain: 0.65, attack: 0.002, decay: 0.11, glide: 0.08 });
        n({ buffer: 'white', filter: 'bandpass', freq: 2200, q: 2.2, gain: 0.95, attack: 0.002, decay: 0.05 });
        n({ buffer: 'white', filter: 'bandpass', freq: 900, q: 1.4, gain: 0.9, attack: 0.003, decay: 0.035 });
        n({ buffer: 'white', filter: 'highpass', freq: 3600, gain: 0.45, attack: 0.002, decay: 0.02 });
        t({ wave: 'sine', f0: 140, f1: 78, gain: 0.6, attack: 0.004, decay: 0.05, glide: 0.035 });
        break;
      case 'gravel':
        n({ buffer: 'white', filter: 'bandpass', freq: 1450, freqEnd: 700, q: 0.6, gain: 1.55 * soft, attack: 0.004, decay: 0.07 });
        n({ buffer: 'white', filter: 'highpass', freq: 3400, gain: 0.6, attack: 0.003, decay: 0.03 });
        n({ buffer: 'white', filter: 'bandpass', freq: 2600, q: 2.4, gain: 0.5, attack: 0.002, decay: 0.018, when: 0.012 });
        n({ buffer: 'pink', filter: 'lowpass', freq: 520, gain: 0.8, attack: 0.004, decay: 0.07 });
        t({ wave: 'sine', f0: 105, f1: 65, gain: 0.48, attack: 0.004, decay: 0.05, glide: 0.035 });
        break;
      case 'dirt':
        n({ buffer: 'white', filter: 'bandpass', freq: 520, freqEnd: 260, q: 0.6, gain: 1.35 * soft, attack: 0.005, decay: 0.085 });
        n({ buffer: 'pink', filter: 'lowpass', freq: 380, gain: 1.0, attack: 0.004, decay: 0.095 });
        t({ wave: 'sine', f0: 85, f1: 55, gain: 0.5, attack: 0.005, decay: 0.06, glide: 0.04 });
        break;
      case 'sand':
      default:
        n({ buffer: 'white', filter: 'bandpass', freq: 820, freqEnd: 420, q: 0.7, gain: 1.65 * soft, attack: 0.004, decay: 0.075 });
        n({ buffer: 'pink', filter: 'lowpass', freq: 480, gain: 0.9, attack: 0.003, decay: 0.085 });
        if (isLocal) {
          n({ buffer: 'white', filter: 'highpass', freq: 2400, gain: 0.35, attack: 0.002, decay: 0.035 });
        } else {
          n({ buffer: 'white', filter: 'bandpass', freq: 2850, freqEnd: 1250, sweep: 0.04, q: 0.8,
            gain: 0.62, when: 0.034 / p, attack: 0.006, hold: 0.005, decay: 0.058 });
        }
        t({ wave: 'sine', f0: 95, f1: 58, gain: 0.55, attack: 0.004, decay: 0.055, glide: 0.04 });
        break;
    }
  }

  _throwGrenade(kind, opts = {}) {
    const sp = this._spatialFor(opts, 20);
    if (sp.gain <= 0.0001) return;
    const pitchBase = kind === 'flashbang' ? 1.12 : kind === 'smokegrenade' ? 1.0 : 0.92;
    const pitch = pitchBase * (1 + (Math.random() * 2 - 1) * 0.04);
    const level = 0.8 * sp.gain * (1 + (Math.random() * 2 - 1) * 0.06);
    if (level < 0.005) return;
    this._playVoice('sfx', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      // pin ping
      this._addTone(v, { wave: 'triangle', f0: 2500 * pitch, f1: 2250 * pitch, gain: 0.45, attack: 0.001, decay: 0.055, glide: 0.04, when: 0.015 });
      this._addClick(v, { freq: 3400 * pitch, q: 3, gain: 0.35, decay: 0.009, ping: 2700 * pitch, pingGain: 0.2, pingDecay: 0.035, when: 0.015 });
      this._addTone(v, { wave: 'triangle', f0: 2900 * pitch, f1: 2650 * pitch, gain: 0.2, attack: 0.001, decay: 0.045, when: 0.1 });
      // arm / cloth whoosh
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 480 * pitch, freqEnd: 1500 * pitch, q: 0.9, gain: 0.85, attack: 0.025, hold: 0.02, decay: 0.16, sweep: 0.17 });
      this._addNoise(v, { buffer: 'pink', filter: 'lowpass', freq: 700, gain: 0.4, attack: 0.025, decay: 0.14 });
      this._addTone(v, { wave: 'sine', f0: 130 * pitch, f1: 75 * pitch, gain: 0.35, attack: 0.006, decay: 0.08, glide: 0.06 });
    });
  }

  _c4Click(opts = {}) {
    const sp = this._spatialFor(opts, 16);
    if (sp.gain <= 0.0001) return;
    const level = 0.55 * sp.gain;
    if (level < 0.004) return;
    this._playVoice('sfx', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      this._addClick(v, { freq: 2800, q: 3, gain: 0.7, decay: 0.01, ping: 1300, pingGain: 0.35, pingDecay: 0.035 });
      this._addTone(v, { wave: 'sine', f0: 1100, f1: 1050, gain: 0.4, attack: 0.003, hold: 0.02, decay: 0.05, when: 0.03 });
      this._addTone(v, { wave: 'sine', f0: 1650, f1: 1600, gain: 0.28, attack: 0.003, decay: 0.05, when: 0.03 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 700, q: 0.8, gain: 0.35, attack: 0.004, decay: 0.05 });
    });
  }

  _reload(weaponId, opts = {}) {
    if (!this._ready()) return;
    const id = normalizeWeaponId(weaponId);
    const target = WEAPON_DISPATCH[id] || '';
    const spec = target && GUN_WEAPONS[target] ? GUN_WEAPONS[target] : null;
    let family = spec ? spec.family : 'rifle';
    if (target === 'knife') family = 'knife';
    else if (target === 'c4' || target === 'hegrenade' || target === 'flashbang' || target === 'smokegrenade') family = 'knife';

    const mix = this._localMix(opts);
    const level = 0.48 * mix.volume;
    if (level <= 0.005) return;

    this._playVoice('sfx', level, { gain: level, pan: mix.pan }, (v) => {
      const c = (when, freq, gain, decay, ping, pingGain, pingDecay, q = 2.3) =>
        this._addClick(v, { when, freq, gain, decay, ping, pingGain, pingDecay, q });
      const scrape = (when, f0, f1, gain, decay, attack = 0.015) =>
        this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: f0, freqEnd: f1, q: 1.3, gain, attack, decay, when });
      const thunk = (when, f0, f1, gain, decay) =>
        this._addTone(v, { wave: 'sine', f0, f1, gain, attack: 0.002, decay, glide: decay * 0.7, when });

      switch (family) {
        case 'pistol': {
          c(0.04, 900, 0.4, 0.02, 520, 0.25, 0.045);
          scrape(0.1, 1600, 750, 0.22, 0.085);
          c(0.34, 1300, 0.52, 0.024, 640, 0.32, 0.055);
          thunk(0.34, 170, 90, 0.3, 0.06);
          scrape(0.56, 2000, 1000, 0.25, 0.08);
          c(0.67, 2400, 0.42, 0.014, 1400, 0.2, 0.04, 2.8);
          break;
        }
        case 'heavy_pistol': {
          c(0.05, 720, 0.5, 0.024, 420, 0.32, 0.06);
          scrape(0.12, 1300, 600, 0.26, 0.09);
          c(0.37, 1050, 0.62, 0.028, 540, 0.4, 0.07);
          thunk(0.37, 140, 70, 0.42, 0.075);
          scrape(0.6, 1700, 850, 0.28, 0.085);
          c(0.72, 2050, 0.5, 0.016, 1100, 0.24, 0.045, 2.8);
          break;
        }
        case 'smg': {
          c(0.04, 1000, 0.4, 0.02, 560, 0.24, 0.04);
          scrape(0.1, 1700, 800, 0.24, 0.08);
          c(0.38, 1450, 0.54, 0.024, 700, 0.3, 0.05);
          thunk(0.38, 180, 95, 0.28, 0.055);
          scrape(0.62, 2100, 1100, 0.26, 0.075);
          c(0.72, 2500, 0.44, 0.014, 1500, 0.2, 0.04, 2.8);
          break;
        }
        case 'shotgun': {
          if (target === 'xm1014') {
            for (let i = 0; i < 3; i++) {
              const w = 0.07 + i * 0.12;
              c(w, 900 + i * 80, 0.42, 0.02, 520, 0.22, 0.05);
              thunk(w, 150, 85, 0.22, 0.045);
              scrape(w - 0.04, 1500, 850, 0.16, 0.06, 0.01);
            }
            c(0.48, 1900, 0.36, 0.016, 1100, 0.16, 0.04, 2.7);
          } else {
            for (let i = 0; i < 4; i++) {
              const w = 0.08 + i * 0.14;
              c(w, 860 + i * 70, 0.44, 0.022, 500, 0.24, 0.055);
              thunk(w, 145, 80, 0.25, 0.05);
              scrape(w - 0.045, 1400, 800, 0.18, 0.065, 0.01);
            }
            scrape(0.66, 1700, 850, 0.3, 0.09, 0.02);
            c(0.74, 1500, 0.46, 0.02, 820, 0.24, 0.06, 2.4);
            c(0.84, 2200, 0.36, 0.016, 1250, 0.16, 0.045, 2.7);
          }
          break;
        }
        case 'sniper': {
          c(0.05, 760, 0.44, 0.022, 440, 0.28, 0.055);
          scrape(0.12, 1400, 650, 0.26, 0.095);
          c(0.46, 1050, 0.58, 0.028, 560, 0.38, 0.07);
          thunk(0.46, 140, 72, 0.42, 0.08);
          scrape(0.68, 1500, 700, 0.34, 0.12, 0.025);
          c(0.8, 1750, 0.56, 0.02, 860, 0.3, 0.07, 2.6);
          scrape(0.87, 2100, 1000, 0.24, 0.07, 0.012);
          c(0.94, 2300, 0.42, 0.016, 1350, 0.2, 0.045, 2.8);
          break;
        }
        case 'machinegun': {
          thunk(0.06, 150, 70, 0.55, 0.1);
          c(0.06, 700, 0.55, 0.026, 420, 0.32, 0.07);
          scrape(0.2, 1100, 1600, 0.28, 0.18, 0.03);
          for (let i = 0; i < 4; i++) c(0.23 + i * 0.055, 1500 + (i % 2) * 500, 0.18, 0.012, 900, 0.08, 0.03);
          c(0.52, 1000, 0.5, 0.024, 560, 0.3, 0.06);
          thunk(0.52, 140, 75, 0.38, 0.07);
          scrape(0.68, 1700, 850, 0.32, 0.1, 0.02);
          c(0.8, 2000, 0.5, 0.018, 1050, 0.26, 0.06, 2.6);
          c(0.87, 1600, 0.34, 0.02, 840, 0.16, 0.055);
          break;
        }
        case 'ak': {
          c(0.05, 680, 0.48, 0.024, 400, 0.3, 0.055);
          scrape(0.12, 1250, 560, 0.28, 0.095);
          c(0.45, 1000, 0.64, 0.028, 520, 0.4, 0.075);
          thunk(0.45, 135, 68, 0.44, 0.075);
          scrape(0.69, 1600, 760, 0.34, 0.11, 0.025);
          c(0.82, 1800, 0.56, 0.018, 820, 0.3, 0.07, 2.6);
          c(0.87, 1300, 0.36, 0.022, 640, 0.18, 0.06);
          break;
        }
        case 'knife': {
          scrape(0.02, 1300, 3200, 0.5, 0.16, 0.02);
          this._addTone(v, { wave: 'triangle', f0: 2100, f1: 2500, gain: 0.22, attack: 0.01, decay: 0.12 });
          break;
        }
        case 'rifle':
        default: {
          c(0.05, 800, 0.42, 0.022, 480, 0.26, 0.05);
          scrape(0.12, 1500, 700, 0.24, 0.09);
          c(0.43, 1200, 0.56, 0.026, 600, 0.34, 0.06);
          thunk(0.43, 160, 85, 0.34, 0.065);
          scrape(0.67, 1900, 900, 0.3, 0.1, 0.02);
          c(0.79, 2300, 0.5, 0.016, 1300, 0.22, 0.045, 2.8);
          c(0.84, 1700, 0.32, 0.02, 850, 0.14, 0.05);
          break;
        }
      }
    });
  }

  _equip(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.52, opts, (v) => {
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 420, freqEnd: 1100, q: 0.7, gain: 0.55, attack: 0.02, decay: 0.13 });
      this._addClick(v, { when: 0.1, freq: 1700, q: 2.2, gain: 0.42, decay: 0.02, ping: 900, pingGain: 0.24, pingDecay: 0.05 });
      this._addTone(v, { wave: 'sine', f0: 150, f1: 80, gain: 0.34, attack: 0.002, decay: 0.07, glide: 0.05, when: 0.1 });
      this._addClick(v, { when: 0.22, freq: 2500, q: 2.6, gain: 0.3, decay: 0.014, ping: 1500, pingGain: 0.16, pingDecay: 0.04 });
    });
  }

  _emptyClick(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(1.1, opts, (v) => {
      this._addClick(v, { freq: 3200, q: 3.2, gain: 1.1, decay: 0.01, ping: 1800, pingGain: 0.65, pingDecay: 0.028 });
      this._addClick(v, { when: 0.002, freq: 950, q: 2.0, gain: 0.5, decay: 0.016, ping: 520, pingGain: 0.25, pingDecay: 0.03 });
      this._addTone(v, { wave: 'sine', f0: 420, f1: 300, gain: 0.28, attack: 0.002, decay: 0.03 });
    });
  }

  _hitMarker(headshot, opts = {}) {
    if (!this._ready()) return;
    const gainJitter = 0.92 + Math.random() * 0.16;
    this._playLocal(0.9 * gainJitter, opts, (v) => {
      if (headshot) {
        this._addClick(v, { freq: 5200, q: 3, gain: 0.5, decay: 0.007, ping: 1550, pingGain: 0.35, pingDecay: 0.045 });
        this._addTone(v, { wave: 'sine', f0: 1400, f1: 1320, gain: 0.75, attack: 0.001, decay: 0.045, glide: 0.04 });
        this._addTone(v, { wave: 'sine', f0: 2080, f1: 1980, gain: 0.55, attack: 0.001, decay: 0.075, glide: 0.06, when: 0.035 });
        this._addTone(v, { wave: 'triangle', f0: 2800, gain: 0.2, attack: 0.001, decay: 0.05, when: 0.035 });
      } else {
        this._addClick(v, { freq: 4200, q: 3, gain: 0.4, decay: 0.007, ping: 1000, pingGain: 0.25, pingDecay: 0.035 });
        this._addTone(v, { wave: 'sine', f0: 920, f1: 860, gain: 0.7, attack: 0.001, decay: 0.04, glide: 0.03 });
        this._addTone(v, { wave: 'sine', f0: 1380, gain: 0.22, attack: 0.001, decay: 0.035, when: 0.018 });
      }
    });
  }

  _knifeSwing(stab = false, opts = {}) {
    if (!this._ready()) return;
    if (stab && typeof stab === 'object') {
      opts = stab;
      stab = false;
    }
    if (opts == null || typeof opts !== 'object') opts = {};
    const isStab = !!stab;
    const sp = this._spatialFor(opts, 18);
    if (sp.gain <= 0.0001) return;
    const pitch = 0.9 + Math.random() * 0.24;
    const level = 0.5 * sp.gain * (0.9 + Math.random() * 0.2);
    if (level < 0.005) return;
    this._playVoice('sfx', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      if (isStab) {
        this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 900 * pitch, freqEnd: 1500 * pitch, q: 1.4, gain: 2.0, attack: 0.01, hold: 0.015, decay: 0.085, sweep: 0.09 });
        this._addNoise(v, { buffer: 'pink', filter: 'lowpass', freq: 700 * pitch, gain: 0.85, attack: 0.015, decay: 0.09 });
        this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 2600 * pitch, gain: 0.6, attack: 0.006, decay: 0.06 });
      } else {
        this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 450 * pitch, freqEnd: 2400 * pitch, q: 1.2, gain: 1.85, attack: 0.03, hold: 0.025, decay: 0.13, sweep: 0.16 });
        this._addNoise(v, { buffer: 'pink', filter: 'lowpass', freq: 800 * pitch, gain: 0.72, attack: 0.03, decay: 0.13 });
        this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 3000 * pitch, gain: 0.48, attack: 0.02, decay: 0.09 });
        this._addTone(v, { wave: 'sine', f0: 240 * pitch, f1: 140 * pitch, gain: 0.28, attack: 0.03, decay: 0.12, glide: 0.1, lowpass: 600 });
      }
    });
  }

  _knifeHit(opts = {}) {
    if (!this._ready()) return;
    const pitch = 0.9 + Math.random() * 0.22;
    this._playLocal(1.55 * (0.9 + Math.random() * 0.2), opts, (v) => {
      this._addTone(v, { wave: 'sine', f0: 150 * pitch, f1: 60 * pitch, gain: 0.55, attack: 0.0015, decay: 0.09, glide: 0.07 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 720 * pitch, freqEnd: 260 * pitch, q: 0.8, gain: 2.2, attack: 0.001, decay: 0.075 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 2400 * pitch, gain: 0.45, attack: 0.0008, decay: 0.024 });
      this._addNoise(v, { buffer: 'pink', filter: 'lowpass', freq: 460 * pitch, gain: 0.55, attack: 0.004, decay: 0.14 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1100 * pitch, q: 1.5, gain: 0.55, attack: 0.002, decay: 0.03, when: 0.005 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 380 * pitch, freqEnd: 180 * pitch, q: 1.0, gain: 0.5, attack: 0.008, decay: 0.08, when: 0.028 });
    });
  }

  _hurt(opts = {}) {
    if (!this._ready()) return;
    const pitch = 0.92 + Math.random() * 0.16;
    this._playLocal(1.1 * (0.92 + Math.random() * 0.16), opts, (v) => {
      this._addTone(v, { wave: 'sine', f0: 125 * pitch, f1: 52 * pitch, gain: 0.45, attack: 0.004, decay: 0.17, glide: 0.14 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 460 * pitch, freqEnd: 180 * pitch, q: 0.7, gain: 2.4, attack: 0.005, decay: 0.17 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 1700 * pitch, gain: 0.5, attack: 0.001, decay: 0.045 });
      this._addTone(v, { wave: 'triangle', f0: 170 * pitch, f1: 100 * pitch, gain: 0.9, attack: 0.012, decay: 0.13, glide: 0.1, lowpass: 520 * pitch });
      this._addTone(v, { wave: 'sine', f0: 60 * pitch, f1: 40 * pitch, gain: 0.2, attack: 0.01, decay: 0.16, glide: 0.12 });
    });
  }

  _explosion(opts = {}) {
    if (!this._ready()) return;
    const sp = this._spatialFor(opts, 92);
    if (sp.gain <= 0.0001) return;
    const pitch = 0.9 + Math.random() * 0.18;
    const level = 1.25 * sp.gain * (0.92 + Math.random() * 0.16);
    if (level < 0.005) return;
    this._playVoice('boom', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      this._addTone(v, { wave: 'sine', f0: 96 * pitch, f1: 26 * pitch, gain: 0.85, attack: 0.004, decay: 0.68, glide: 0.5 });
      this._addTone(v, { wave: 'triangle', f0: 62 * pitch, f1: 22 * pitch, gain: 0.5, attack: 0.006, decay: 0.7, glide: 0.55 });
      this._addNoise(v, { buffer: 'white', filter: 'lowpass', freq: 3800 * pitch, freqEnd: 190 * pitch, q: 0.6, gain: 2.2, attack: 0.002, decay: 0.44, sweep: 0.3 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 2400 * pitch, gain: 1.2, attack: 0.0008, decay: 0.06 });
      this._addNoise(v, { buffer: 'brown', filter: 'lowpass', freq: 280 * pitch, freqEnd: 90 * pitch, q: 0.7, gain: 0.62, attack: 0.02, decay: 0.85 });
      // debris / dirt scatter
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1400 * pitch, q: 2.2, gain: 0.42, attack: 0.002, decay: 0.035, when: 0.11 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 900 * pitch, q: 2.0, gain: 0.36, attack: 0.002, decay: 0.045, when: 0.2 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1800 * pitch, q: 2.5, gain: 0.28, attack: 0.002, decay: 0.03, when: 0.31 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 700 * pitch, q: 1.8, gain: 0.24, attack: 0.003, decay: 0.055, when: 0.42 });
    });
  }

  _grenadeBounce(opts = {}) {
    if (!this._ready()) return;
    const sp = this._spatialFor(opts, 32);
    if (sp.gain <= 0.0001) return;
    const pitch = 0.84 + Math.random() * 0.36;
    const level = 0.9 * sp.gain * (0.85 + Math.random() * 0.3);
    if (level < 0.005) return;
    this._playVoice('sfx', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      this._addTone(v, { wave: 'triangle', f0: 1720 * pitch, f1: 1380 * pitch, gain: 0.6, attack: 0.001, decay: 0.06, glide: 0.04 });
      this._addClick(v, { freq: 2900 * pitch, q: 2.8, gain: 0.55, decay: 0.012, ping: 1600 * pitch, pingGain: 0.32, pingDecay: 0.045 });
      this._addTone(v, { wave: 'sine', f0: 180 * pitch, f1: 90 * pitch, gain: 0.35, attack: 0.002, decay: 0.04, glide: 0.03 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1800 * pitch, q: 1.5, gain: 0.25, attack: 0.001, decay: 0.03 });
    });
  }

  _flashRing(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.25, opts, (v) => {
      // high tinnitus tones with slow fade
      this._addTone(v, { wave: 'sine', f0: 3150, f1: 3080, gain: 0.7, attack: 0.06, hold: 0.5, decay: 1.1, glide: 2.4 });
      this._addTone(v, { wave: 'sine', f0: 4720, f1: 4640, gain: 0.28, attack: 0.08, hold: 0.32, decay: 0.95, glide: 2.3 });
      this._addTone(v, { wave: 'sine', f0: 6280, gain: 0.12, attack: 0.1, hold: 0.22, decay: 0.7 });
      // muffled pressure / underwater bed
      this._addNoise(v, { buffer: 'pink', filter: 'lowpass', freq: 520, gain: 1.5, attack: 0.15, hold: 0.2, decay: 0.9 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 6000, gain: 0.18, attack: 0.06, decay: 0.4 });
      this._addTone(v, { wave: 'sine', f0: 70, f1: 45, gain: 0.8, attack: 0.02, decay: 0.35, glide: 0.3 });
    });
  }

  _bombTick(urgent = false, opts = {}) {
    if (!this._ready()) return;
    if (urgent && typeof urgent === 'object') {
      opts = urgent;
      urgent = false;
    }
    const isUrgent = !!urgent;
    const sp = this._spatialFor(opts, 48);
    if (sp.gain <= 0.0001) return;
    const pitch = 1 + (Math.random() * 2 - 1) * 0.008;
    const level = (isUrgent ? 0.75 : 0.95) * sp.gain;
    if (level < 0.005) return;
    const f = (isUrgent ? 2349.32 : 1760) * pitch;
    this._playVoice('sfx', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      const beep = (when, amp) => {
        this._addTone(v, { wave: 'triangle', f0: f, f1: f * 0.994, gain: 0.9 * amp, attack: 0.003, hold: 0.015, decay: isUrgent ? 0.075 : 0.06, when });
        this._addTone(v, { wave: 'sine', f0: f * 2, gain: 0.24 * amp, attack: 0.003, decay: 0.04, when });
        this._addTone(v, { wave: 'sine', f0: f * 0.5, gain: 0.22 * amp, attack: 0.003, decay: 0.055, when });
        this._addClick(v, { freq: 3200, q: 3, gain: 0.3 * amp, decay: 0.008, ping: f, pingGain: 0.16 * amp, pingDecay: 0.025, when });
      };
      beep(0, 1);
      if (isUrgent) beep(0.085, 0.55);
    });
  }

  _bombPlanted(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.58, opts, (v) => {
      const beep = (when, freq, gain, decay, hold = 0.02) => {
        this._addTone(v, { wave: 'triangle', f0: freq, f1: freq * 0.996, gain, attack: 0.003, hold, decay, when });
        this._addTone(v, { wave: 'sine', f0: freq * 2, gain: gain * 0.26, attack: 0.003, decay: decay * 0.6, when });
        this._addTone(v, { wave: 'sine', f0: freq * 0.5, gain: gain * 0.3, attack: 0.003, decay: decay * 0.9, when });
        this._addClick(v, { freq: 3000, q: 3, gain: 0.3, decay: 0.009, ping: freq, pingGain: 0.16, pingDecay: 0.03, when });
      };
      beep(0.0, 1175, 0.72, 0.085, 0.02);
      beep(0.14, 1175, 0.72, 0.085, 0.02);
      beep(0.28, 1568, 0.85, 0.16, 0.045);
      // low weight + air sweep
      this._addTone(v, { wave: 'sine', f0: 95, f1: 46, gain: 0.7, attack: 0.004, decay: 0.3, glide: 0.22 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 500, freqEnd: 1800, q: 0.8, gain: 0.2, attack: 0.05, decay: 0.35 });
    });
  }

  _bombExploded(opts = {}) {
    if (!this._ready()) return;
    const sp = this._spatialFor(opts, 120);
    if (sp.gain <= 0.0001) return;
    const pitch = 0.9 + Math.random() * 0.18;
    const level = 1.1 * sp.gain * (0.94 + Math.random() * 0.12);
    if (level < 0.005) return;
    this._playVoice('boom', level, { gain: level, pan: sp.pan, toneHz: sp.toneHz }, (v) => {
      this._addTone(v, { wave: 'sine', f0: 102 * pitch, f1: 22 * pitch, gain: 0.9, attack: 0.004, decay: 0.95, glide: 0.7 });
      this._addTone(v, { wave: 'triangle', f0: 58 * pitch, f1: 20 * pitch, gain: 0.58, attack: 0.006, decay: 0.85, glide: 0.7 });
      this._addNoise(v, { buffer: 'white', filter: 'lowpass', freq: 3800 * pitch, freqEnd: 150 * pitch, q: 0.55, gain: 1.7, attack: 0.002, decay: 0.62, sweep: 0.45 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 2300 * pitch, gain: 1.05, attack: 0.0008, decay: 0.06 });
      this._addNoise(v, { buffer: 'brown', filter: 'lowpass', freq: 240 * pitch, freqEnd: 75 * pitch, q: 0.7, gain: 0.78, attack: 0.03, decay: 1.1 });
      // rolling secondary blast
      this._addTone(v, { wave: 'sine', f0: 75 * pitch, f1: 28 * pitch, gain: 0.42, attack: 0.02, decay: 0.65, glide: 0.5, when: 0.16 });
      this._addNoise(v, { buffer: 'white', filter: 'lowpass', freq: 900 * pitch, freqEnd: 160 * pitch, q: 0.6, gain: 0.62, attack: 0.03, decay: 0.5, when: 0.16 });
      // debris
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1300 * pitch, q: 2.2, gain: 0.45, attack: 0.002, decay: 0.04, when: 0.18 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 800 * pitch, q: 2.0, gain: 0.4, attack: 0.002, decay: 0.05, when: 0.3 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1700 * pitch, q: 2.5, gain: 0.32, attack: 0.002, decay: 0.035, when: 0.45 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 620 * pitch, q: 1.8, gain: 0.28, attack: 0.003, decay: 0.06, when: 0.62 });
      this._addNoise(v, { buffer: 'white', filter: 'bandpass', freq: 1100 * pitch, q: 2.2, gain: 0.2, attack: 0.003, decay: 0.05, when: 0.8 });
      // lingering ring
      this._addTone(v, { wave: 'sine', f0: 2900, f1: 2700, gain: 0.06, attack: 0.12, hold: 0.1, decay: 0.85, glide: 1.2, when: 0.1 });
      this._addTone(v, { wave: 'sine', f0: 4300, gain: 0.025, attack: 0.15, decay: 0.7, when: 0.12 });
    });
  }

  _defuseStart(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.5, opts, (v) => {
      this._addClick(v, { freq: 1200, q: 2.2, gain: 0.5, decay: 0.016, ping: 800, pingGain: 0.28, pingDecay: 0.05 });
      this._addClick(v, { when: 0.09, freq: 1500, q: 2.4, gain: 0.42, decay: 0.016, ping: 1000, pingGain: 0.22, pingDecay: 0.045 });
      this._addTone(v, { wave: 'triangle', f0: 220, gain: 0.4, attack: 0.12, hold: 0.08, decay: 0.45, lowpass: 700 });
      this._addTone(v, { wave: 'sine', f0: 330, gain: 0.2, attack: 0.15, hold: 0.08, decay: 0.4 });
      this._addNoise(v, { buffer: 'pink', filter: 'bandpass', freq: 900, q: 1.2, gain: 0.15, attack: 0.15, decay: 0.35 });
    });
  }

  _defused(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.44, opts, (v) => {
      const notes = [
        { f: 880, t: 0, d: 0.3, g: 0.5 },
        { f: 1108.73, t: 0.1, d: 0.32, g: 0.52 },
        { f: 1318.51, t: 0.2, d: 0.36, g: 0.55 },
        { f: 1760, t: 0.32, d: 0.6, g: 0.62 },
      ];
      for (const n of notes) {
        this._addTone(v, { wave: 'triangle', f0: n.f, f1: n.f * 0.998, gain: n.g, attack: 0.01, hold: 0.02, decay: n.d, when: n.t });
        this._addTone(v, { wave: 'sine', f0: n.f * 2, gain: n.g * 0.26, attack: 0.008, hold: 0.01, decay: n.d * 0.7, when: n.t });
        this._addTone(v, { wave: 'sine', f0: n.f * 0.5, gain: n.g * 0.38, attack: 0.012, hold: 0.02, decay: n.d * 1.2, when: n.t });
      }
      this._addTone(v, { wave: 'sine', f0: 220, gain: 0.26, attack: 0.05, hold: 0.05, decay: 0.8, lowpass: 500 });
      this._addTone(v, { wave: 'triangle', f0: 330, gain: 0.16, attack: 0.05, hold: 0.05, decay: 0.75, lowpass: 600 });
      this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 4500, gain: 0.12, attack: 0.1, decay: 0.45 });
      this._addTone(v, { wave: 'sine', f0: 110, f1: 70, gain: 0.32, attack: 0.004, decay: 0.15, glide: 0.1 });
    });
  }

  _actionDone(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.53, opts, (v) => {
      this._addClick(v, { freq: 2200, q: 2.5, gain: 0.35, decay: 0.012, ping: 1200, pingGain: 0.15, pingDecay: 0.03 });
      this._addTone(v, { wave: 'triangle', f0: 880, f1: 878, gain: 0.6, attack: 0.008, hold: 0.02, decay: 0.16 });
      this._addTone(v, { wave: 'sine', f0: 1760, gain: 0.15, attack: 0.008, hold: 0.01, decay: 0.11 });
      this._addTone(v, { wave: 'triangle', f0: 1318.51, f1: 1316, gain: 0.65, attack: 0.008, hold: 0.02, decay: 0.28, when: 0.09 });
      this._addTone(v, { wave: 'sine', f0: 2637, gain: 0.15, attack: 0.008, hold: 0.01, decay: 0.16, when: 0.09 });
      this._addTone(v, { wave: 'sine', f0: 180, f1: 110, gain: 0.28, attack: 0.004, decay: 0.07, glide: 0.05 });
    });
  }

  _uiClick(opts = {}) {
    if (!this._ready()) return;
    const pitch = 1 + (Math.random() * 2 - 1) * 0.03;
    this._playLocal(0.85 * (0.92 + Math.random() * 0.16), opts, (v) => {
      this._addClick(v, { freq: 2800 * pitch, q: 3, gain: 0.9, decay: 0.008, ping: 1350 * pitch, pingGain: 0.55, pingDecay: 0.026 });
      this._addTone(v, { wave: 'sine', f0: 2700 * pitch, gain: 0.25, attack: 0.001, decay: 0.014 });
      this._addTone(v, { wave: 'sine', f0: 675 * pitch, gain: 0.24, attack: 0.002, decay: 0.02 });
    });
  }

  _buy(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.45, opts, (v) => {
      this._addClick(v, { freq: 3200, q: 3, gain: 0.55, decay: 0.01, ping: 1700, pingGain: 0.28, pingDecay: 0.04 });
      this._addTone(v, { wave: 'triangle', f0: 1568, f1: 1540, gain: 0.65, attack: 0.002, hold: 0.01, decay: 0.09, when: 0.02 });
      this._addTone(v, { wave: 'sine', f0: 3136, gain: 0.18, attack: 0.002, decay: 0.05, when: 0.02 });
      this._addTone(v, { wave: 'triangle', f0: 2093, f1: 2060, gain: 0.62, attack: 0.002, hold: 0.01, decay: 0.13, when: 0.1 });
      this._addTone(v, { wave: 'sine', f0: 4186, gain: 0.14, attack: 0.002, decay: 0.06, when: 0.1 });
      this._addTone(v, { wave: 'sine', f0: 220, f1: 120, gain: 0.3, attack: 0.002, decay: 0.06, glide: 0.04 });
      this._addTone(v, { wave: 'sine', f0: 180, f1: 100, gain: 0.22, attack: 0.002, decay: 0.06, glide: 0.04, when: 0.1 });
    });
  }

  _uiDenied(opts = {}) {
    if (!this._ready()) return;
    this._playLocal(0.44, opts, (v) => {
      this._addTone(v, { wave: 'square', f0: 155, f1: 150, gain: 0.55, attack: 0.004, hold: 0.02, decay: 0.085, lowpass: 650 });
      this._addTone(v, { wave: 'square', f0: 130, f1: 124, gain: 0.6, attack: 0.004, hold: 0.02, decay: 0.11, lowpass: 650, when: 0.11 });
      this._addTone(v, { wave: 'sine', f0: 80, gain: 0.24, attack: 0.004, decay: 0.1 });
      this._addClick(v, { freq: 900, q: 2, gain: 0.25, decay: 0.01 });
      this._addClick(v, { when: 0.11, freq: 800, q: 2, gain: 0.22, decay: 0.01 });
    });
  }

  _freezeTick(secondsLeft, opts = {}) {
    if (!this._ready()) return;
    if (secondsLeft && typeof secondsLeft === 'object') {
      opts = secondsLeft;
      secondsLeft = 10;
    }
    const sec = Number(secondsLeft);
    const left = Number.isFinite(sec) ? Math.max(0, sec) : 10;
    const urgent = left <= 3;
    const freq = urgent ? 1180 : 880;
    const pitch = 1 + (Math.random() * 2 - 1) * 0.015;
    const gainJ = 1 + (Math.random() * 2 - 1) * 0.05;
    this._playLocal(0.62 * gainJ, opts, (v) => {
      this._addTone(v, { wave: 'sine', f0: freq * pitch, f1: freq * pitch * 0.97, gain: 0.8, attack: 0.002, decay: urgent ? 0.05 : 0.04, glide: 0.035 });
      this._addTone(v, { wave: 'sine', f0: freq * 2 * pitch, gain: 0.2, attack: 0.002, decay: 0.025 });
      this._addClick(v, { freq: 2600 * pitch, q: 3, gain: 0.38, decay: 0.008, ping: freq * 0.9 * pitch, pingGain: 0.18, pingDecay: 0.025 });
    });
  }

  _sting(name, opts = {}) {
    if (!this._ready()) return;
    const spec = STINGS[name];
    if (!spec) return;
    this._playLocal(spec.peak, opts, (v) => {
      const dark = !!spec.dark;
      for (const note of spec.notes) {
        const f = note.f;
        const g = note.g == null ? 1 : note.g;
        const d = note.d == null ? 0.3 : note.d;
        const t = note.t || 0;
        this._addTone(v, { wave: note.wave || 'triangle', f0: f, f1: f * 0.997, gain: 0.62 * g, attack: 0.014, hold: 0.02, decay: d, lowpass: dark ? 1500 : 0, when: t });
        this._addTone(v, { wave: 'sine', f0: f * 2, f1: f * 2, gain: 0.2 * g, attack: 0.012, hold: 0.01, decay: d * 0.7, lowpass: dark ? 2100 : 0, when: t });
        this._addTone(v, { wave: 'sine', f0: f * 0.5, f1: f * 0.5, gain: 0.24 * g, attack: 0.02, hold: 0.02, decay: d * 1.25, when: t });
      }
      for (const pad of spec.pads || []) {
        const g = pad.g == null ? 0.3 : pad.g;
        const d = pad.d == null ? 0.9 : pad.d;
        const t = pad.t || 0;
        this._addTone(v, { wave: 'sine', f0: pad.f, f1: pad.f, gain: g, attack: 0.14, hold: 0.08, decay: d, lowpass: dark ? 360 : 500, when: t });
        this._addTone(v, { wave: 'triangle', f0: pad.f, gain: g * 0.45, attack: 0.1, hold: 0.06, decay: d * 0.9, lowpass: dark ? 320 : 420, when: t });
      }
      if (spec.shimmer) {
        this._addNoise(v, { buffer: 'white', filter: 'highpass', freq: 5200, gain: 0.12, attack: 0.08, decay: 0.65 });
        const last = spec.notes[spec.notes.length - 1];
        this._addTone(v, { wave: 'triangle', f0: last.f * 2, gain: 0.12, attack: 0.05, decay: 0.7, when: 0.5 });
      }
    });
  }

  /* ========================================================================
   * 10. Ambience: desert wind + faint open-fifth drone
   * ====================================================================== */

  _startAmbient() {
    const ctx = this._ctx;
    if (!ctx || !this._input || ctx.state === 'closed') return;
    if (this._ambient) {
      if (this._ambient.stopping) this._disposeAmbient(this._ambient);
      else {
        this._applyAmbientLevel(0.25);
        return;
      }
    }
    if (!this._noise) return;

    const nodes = [];
    const sources = [];
    const track = (node) => { nodes.push(node); return node; };

    const bus = ctx.createGain();
    bus.gain.value = EPS;
    bus.connect(this._input);
    nodes.push(bus);

    const loopNoise = (bufferKey, offset) => {
      const src = ctx.createBufferSource();
      const buf = this._noise[bufferKey] || this._noise.pink;
      src.buffer = buf;
      src.loop = true;
      const maxOff = Math.max(0, buf.duration - 0.1);
      src.start(0, Math.max(0, Math.min(maxOff, offset || 0)));
      nodes.push(src);
      sources.push(src);
      return src;
    };

    const loopOsc = (type, freq) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.start(0);
      nodes.push(osc);
      sources.push(osc);
      return osc;
    };

    const panner = (pan) => {
      const p = this._makePanner(pan);
      if (p) nodes.push(p);
      return p;
    };

    const link = (list) => {
      for (let i = 0; i < list.length - 1; i++) list[i].connect(list[i + 1]);
    };

    // --- Wind layer A: low desert rumble, slowly breathing -----------------
    const windA = loopNoise('brown', 0.1);
    const fA = track(ctx.createBiquadFilter());
    fA.type = 'bandpass'; fA.frequency.value = 235; fA.Q.value = 0.65;
    const gA = track(ctx.createGain());
    gA.gain.value = 0.1;
    const lfoA = loopOsc('sine', 0.07);
    const lfoAG = track(ctx.createGain());
    lfoAG.gain.value = 0.038;
    lfoA.connect(lfoAG);
    lfoAG.connect(gA.gain);
    const pA = panner(-0.42);
    link([windA, fA, gA, ...(pA ? [pA] : []), bus]);

    // --- Wind layer B: mid gust, opposite side ------------------------------
    const windB = loopNoise('pink', 0.6);
    const fB = track(ctx.createBiquadFilter());
    fB.type = 'bandpass'; fB.frequency.value = 640; fB.Q.value = 0.85;
    const gB = track(ctx.createGain());
    gB.gain.value = 0.062;
    const lfoB = loopOsc('sine', 0.113);
    const lfoBG = track(ctx.createGain());
    lfoBG.gain.value = 0.03;
    lfoB.connect(lfoBG);
    lfoBG.connect(gB.gain);
    const pB = panner(0.48);
    link([windB, fB, gB, ...(pB ? [pB] : []), bus]);

    // --- Wind layer C: airy hiss above the dunes ---------------------------
    const windC = loopNoise('pink', 1.3);
    const fC = track(ctx.createBiquadFilter());
    fC.type = 'bandpass'; fC.frequency.value = 1750; fC.Q.value = 1.1;
    const gC = track(ctx.createGain());
    gC.gain.value = 0.03;
    const lfoC = loopOsc('sine', 0.059);
    const lfoCG = track(ctx.createGain());
    lfoCG.gain.value = 0.018;
    lfoC.connect(lfoCG);
    lfoCG.connect(gC.gain);
    const pC = panner(0.08);
    link([windC, fC, gC, ...(pC ? [pC] : []), bus]);

    // --- Faint tonal drone: A1 + E2 + A2 through a low-pass ----------------
    const droneSum = track(ctx.createGain());
    droneSum.gain.value = 1;
    const droneLP = track(ctx.createBiquadFilter());
    droneLP.type = 'lowpass'; droneLP.frequency.value = 260; droneLP.Q.value = 0.6;
    const droneBus = track(ctx.createGain());
    droneBus.gain.value = 0.8;
    const lfoDG = track(ctx.createGain());
    lfoDG.gain.value = 0.2;
    lfoA.connect(lfoDG);
    lfoDG.connect(droneBus.gain);

    const o1 = loopOsc('sine', 55);
    const og1 = track(ctx.createGain()); og1.gain.value = 0.052;
    o1.connect(og1); og1.connect(droneSum);
    const o2 = loopOsc('triangle', 82.41);
    const og2 = track(ctx.createGain()); og2.gain.value = 0.024;
    o2.connect(og2); og2.connect(droneSum);
    const o3 = loopOsc('sine', 110);
    const og3 = track(ctx.createGain()); og3.gain.value = 0.014;
    o3.connect(og3); og3.connect(droneSum);
    link([droneSum, droneLP, droneBus, bus]);

    // --- Fade in ------------------------------------------------------------
    const now = this._now();
    const target = Math.max(0.0002, this._ambientIntensity * AMBIENT_LEVEL);
    try {
      bus.gain.setValueAtTime(EPS, now);
      // Linear fade-in: exponential from near-zero would stay inaudible for
      // most of the ramp. 1.6 s feels like ambience "arriving" with the round.
      bus.gain.linearRampToValueAtTime(target, now + 1.6);
    } catch {
      bus.gain.value = target;
    }

    this._ambient = { bus, nodes, sources, stopping: false, disposed: false, timer: null, target };
  }

  _applyAmbientLevel(timeConstant = 0.15) {
    const amb = this._ambient;
    if (!amb || !this._ctx || amb.stopping) return;
    const now = this._now();
    const target = Math.max(EPS, this._ambientIntensity * AMBIENT_LEVEL);
    amb.target = target;
    try {
      const p = amb.bus.gain;
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
      else p.cancelScheduledValues(now);
      p.setTargetAtTime(target, now, Math.max(0.02, timeConstant));
    } catch (err) {
      this._report(err);
    }
  }

  _stopAmbient(fade = 0.7) {
    const amb = this._ambient;
    if (!amb || !this._ctx) return;
    if (amb.stopping) return;
    if (fade <= 0) {
      this._disposeAmbient(amb);
      return;
    }
    amb.stopping = true;
    const now = this._now();
    try {
      const p = amb.bus.gain;
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
      else {
        p.cancelScheduledValues(now);
        p.setValueAtTime(Math.max(EPS, p.value), now);
      }
      p.linearRampToValueAtTime(EPS, now + fade);
    } catch { /* ignore */ }
    const stopAt = now + fade + 0.12;
    for (const s of amb.sources) {
      try { s.onended = null; } catch { /* ignore */ }
      try { s.stop(stopAt); } catch { /* ignore */ }
    }
    const sentinel = amb.sources[0];
    if (sentinel) {
      try { sentinel.onended = () => { this._disposeAmbient(amb); }; } catch { /* ignore */ }
    }
    amb.timer = setTimeout(() => { this._disposeAmbient(amb); }, Math.max(120, (fade + 0.7) * 1000));
  }

  _disposeAmbient(amb) {
    if (!amb || amb.disposed) return;
    amb.disposed = true;
    if (amb.timer) {
      clearTimeout(amb.timer);
      amb.timer = null;
    }
    for (const s of amb.sources) {
      try { s.onended = null; } catch { /* ignore */ }
      try { s.stop(); } catch { /* already stopped */ }
    }
    for (const n of amb.nodes) {
      try { n.disconnect(); } catch { /* ignore */ }
    }
    if (this._ambient === amb) this._ambient = null;
  }
}

/* Static access to the positional helpers (optional sugar). */
AudioSys.computeAttenuation = computeAttenuation;
AudioSys.computePan = computePan;
AudioSys.computeSpatial = computeSpatial;

/** Shared singleton used by the game. */
export const audio = new AudioSys();
