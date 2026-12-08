/**
 * Web Audio API Sound Engine for "Beyond"
 * Preserves SoundManager routing and public `sfx` APIs while synthesizing:
 * - Organic pitch, volume, timing, and timbre variations (no repetitive robotic loops)
 * - Multi-layered combat SFX (transients, body, harmonic tail, stereo spread)
 * - Distinct acoustic identities per class (Vanguard, Ranger, Arcanist, Cleric) & weapon
 * - Movement- & stride-synced footsteps across 5 surfaces (stone, dirt, grass, wood, metal)
 * - Spatial audio culling, distance attenuation, and stereo panning for nearby players & enemies
 * - Distinct procedural ambient soundscapes for Tavern (Floor 0) + all 10 Dungeon Floors
 * - Dynamic multi-layered Boss Ability SFX for Floors 1–10
 * - Strict AudioNode disconnect cleanup and voice/concurrency budgeting
 */

import { soundManager, type SpatialRouteHandle } from './soundManager.ts';
import { playBossAbilitySfx } from './bossSfxRedesign_v2.ts';
import { TILE_SIZE, type BiomeId, type DungeonMap } from '../shared/types.ts';

export type UiSoundType = 'default' | 'confirm' | 'cancel' | 'toggle' | 'hover';
export type AttackHeroStyle = 'vanguard' | 'ranger' | 'arcanist' | 'cleric' | string;
export type FootstepSurface = 'stone' | 'dirt' | 'grass' | 'wood' | 'metal';
export type ExplosionKind = 'fire' | 'arcane' | 'frost' | 'void' | 'holy' | 'physical';

export interface SpatialSfxOptions {
  worldPos?: { x: number; y: number } | null;
  volume?: number;
  pitch?: number;
  isLocal?: boolean;
}

export interface PlayAttackOptions extends SpatialSfxOptions {
  comboStep?: number;
  weaponId?: string | null;
  playerId?: string;
}

export interface PlaySkillOptions extends SpatialSfxOptions {
  heroClass?: AttackHeroStyle;
  skillId?: string | null;
}

export interface PlayDashOptions extends SpatialSfxOptions {
  heroClass?: AttackHeroStyle;
}

export interface PlayHitOptions extends SpatialSfxOptions {
  damageCategory?: string;
  comboStep?: number;
  weaponId?: string | null;
  heroClass?: AttackHeroStyle;
  isKill?: boolean;
}

export interface PlayFootstepOptions extends SpatialSfxOptions {
  playerId?: string;
  surface?: FootstepSurface;
  heroClass?: AttackHeroStyle;
  speed?: number;
  isRunning?: boolean;
  strideIndex?: number;
  nearWater?: boolean;
  inDungeon?: boolean;
}

export interface PlayGrassRustleOptions extends SpatialSfxOptions {
  speed?: number;
  isTallGrass?: boolean;
}

export interface EnvironmentAudioContext {
  biome: string;
  floor: number;
  x?: number;
  y?: number;
  regionId?: string | null;
  nearWaterDist?: number;
  nearTorchDist?: number;
}

type NoiseColor = 'white' | 'pink' | 'pinkNorm' | 'brown' | 'crackle' | 'crackleNorm';

interface AmbientSession {
  floor: number;
  biome: string;
  gain: GainNode;
  sources: AudioBufferSourceNode[];
  oscillators: OscillatorNode[];
  nodesToDisconnect: AudioNode[];
  musicInterval: ReturnType<typeof setInterval> | null;
  accentInterval: ReturnType<typeof setInterval> | null;
  scatterTimer: ReturnType<typeof setTimeout> | null;
  waterLayerGain?: GainNode | null;
  windFilter?: BiquadFilterNode | null;
  windBaseFreq?: number;
  regionId?: string | null;
  nearWaterDist?: number;
  nearTorchDist?: number;
  active: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const randRange = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const randJitter = (base: number, pct: number) => base * (1 + (Math.random() * 2 - 1) * pct);
const pickOne = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

function safeDisconnect(nodes: Array<AudioNode | null | undefined>): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // ignore
    }
  }
}

/**
 * Deterministically resolves the ground surface material under a world coordinate
 * across Floor 0 (Tavern) and Floors 1–10 (Dungeon biomes).
 */
export function resolveFootstepSurface(
  map:
    | Pick<DungeonMap, 'floor' | 'biome' | 'width' | 'height' | 'tiles' | 'portalPos' | 'rooms'>
    | null
    | undefined,
  worldX: number,
  worldY: number
): FootstepSurface {
  if (!map || !map.tiles || map.width <= 0 || map.height <= 0) {
    return 'stone';
  }

  const tx = clamp(Math.floor(worldX / TILE_SIZE), 0, map.width - 1);
  const ty = clamp(Math.floor(worldY / TILE_SIZE), 0, map.height - 1);
  const code = map.tiles[ty * map.width + tx] ?? 1;
  const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;

  // Floor 0 Tavern: wood floorboards, velvet carpet, cobblestone hearth, sand training pit
  if (map.floor === 0) {
    if (code === 5) return 'stone'; // Fireplace cobblestone hearth
    if (code === 6) return 'dirt'; // Training grounds sand/dirt ring
    if (code === 4) return 'dirt'; // Muffled woven velvet rug
    return 'wood'; // Polished oak planks
  }

  const biome = map.biome as BiomeId;

  // Open World Overworld: meadow grass, packed dirt roads, sand clearings, cobblestone bridges
  if (biome === 'overworld') {
    if (code === 5) return 'stone';
    if (code === 4 || code === 6) return 'dirt';
    return 'grass';
  }

  // Grand descent portal dais always features runic metalwork
  if (map.portalPos) {
    const portalDist = Math.hypot(worldX - map.portalPos.x, worldY - map.portalPos.y);
    if (portalDist <= TILE_SIZE * 1.45) {
      return 'metal';
    }
  }

  // Check room context if available
  const room = map.rooms?.find(
    (r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h
  );
  if (room?.type === 'treasure' && (hash % 3 === 0 || code === 5)) {
    return 'wood';
  }
  if (room?.type === 'shrine' && hash % 4 === 0) {
    return 'metal';
  }

  if (code === 5) {
    if (biome === 'ember' || biome === 'reliquary' || biome === 'wardengate') {
      return 'metal';
    }
    return 'stone';
  }

  if (biome === 'courtyard') {
    if (hash % 11 === 0) return 'grass';
    if (hash % 7 === 0) return 'dirt';
    return 'stone';
  }

  if (biome === 'catacombs') {
    if (hash % 11 === 0) return 'dirt';
    if (hash % 17 === 0) return 'grass'; // damp crypt moss
    return 'stone';
  }

  if (biome === 'ember') {
    if (hash % 13 === 0) return 'metal'; // forged iron floor grates
    if (hash % 9 === 0) return 'dirt'; // volcanic ash/cinders
    return 'stone';
  }

  if (biome === 'reliquary') {
    if (hash % 11 === 0) return 'metal'; // reliquary brass plates
    if (hash % 7 === 0) return 'dirt'; // thick bone/ash dust
    return 'stone';
  }

  if (biome === 'wardengate') {
    if (hash % 6 === 0) return 'metal'; // bastion iron inlays
    return 'stone';
  }

  if (biome === 'hymns' || biome === 'nave') {
    if (hash % 13 === 0) return 'metal'; // gilded floor plates
    if (biome === 'hymns' && hash % 19 === 0) return 'grass'; // overgrown sanctuary moss
    return 'stone';
  }

  if (biome === 'scripture') {
    if (hash % 9 === 0) return 'wood'; // archive floorboard inlays
    return 'stone';
  }

  // void, astral, default
  if (hash % 15 === 0) return 'dirt';
  return 'stone';
}

interface AudioContextBufferCache {
  white: AudioBuffer;
  pink: AudioBuffer;
  pinkNorm: AudioBuffer;
  brown: AudioBuffer;
  crackle: AudioBuffer;
  crackleNorm: AudioBuffer;
  warmCurve: Float32Array<ArrayBuffer>;
}

class RetroAudioEngine {
  private noiseCache = new WeakMap<AudioContext, AudioContextBufferCache>();
  private ambientSession: AmbientSession | null = null;

  // Per-channel / per-key throttling & overload guards
  private lastAttackSfxByActor = new Map<string, number>();
  private attackVariationCounter = new Map<string, number>();
  private hitVariationCounter = 0;
  private lastFootstepSfxByActor = new Map<string, number>();
  private lastGrassRustleAt = 0;
  private lastEnemyHitSfxAt = 0;
  private lastEnemyCritSfxAt = 0;
  private lastEnemyDeathSfxAt = 0;
  private lastExplosionSfxAt = 0;
  private lastHealSfxAt = 0;
  private lastCoinSfxAt = 0;
  private lastBossSfxByKey = new Map<string, number>();

  constructor() {
    try {
      const saved = localStorage.getItem('beyond_sfx_muted');
      if (saved === 'true') {
        soundManager.setMasterMuted(true);
      }
    } catch {
      // ignore
    }
  }

  public ensureContext(): AudioContext | null {
    if (soundManager.isMasterMuted() || soundManager.isSfxMuted()) return null;
    return soundManager.ensureContext();
  }

  public unlockAudio(): void {
    soundManager.unlockAudio();
  }

  public isMuted(): boolean {
    return soundManager.isMasterMuted() || soundManager.isSfxMuted();
  }

  public toggleMute(): boolean {
    return soundManager.toggleMasterMute();
  }

  public setVolume(vol: number): void {
    soundManager.setMasterVolume(vol);
    soundManager.setSfxVolume(vol);
  }

  private getDestination(): AudioNode | null {
    return soundManager.getSfxDestination() || soundManager.getMasterDestination();
  }

  private ensureBufferCache(ctx: AudioContext): AudioContextBufferCache {
    let entry = this.noiseCache.get(ctx);
    if (!entry) {
      const sr = ctx.sampleRate || 44100;

      // White noise (0.75s) for crisp short foley taps
      const whiteLen = Math.max(1, Math.floor(sr * 0.75));
      const white = ctx.createBuffer(1, whiteLen, sr);
      const wData = white.getChannelData(0);
      for (let i = 0; i < whiteLen; i++) {
        wData[i] = Math.random() * 2 - 1;
      }

      // Pink noise (4.2s, Paul Kellet 7-pole approximation with loop crossfade so long beds never pulse)
      const pinkLen = Math.max(1, Math.floor(sr * 4.2));
      const pink = ctx.createBuffer(1, pinkLen, sr);
      const pData = pink.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < pinkLen; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.105;
        b6 = w * 0.115926;
        pData[i] = clamp(out, -1, 1);
      }
      const xfadePink = Math.min(2048, Math.floor(pinkLen * 0.05));
      for (let i = 0; i < xfadePink; i++) {
        const t = i / xfadePink;
        pData[i] = pData[i] * t + pData[pinkLen - xfadePink + i] * (1 - t);
      }

      // Brown noise (4.8s, crossfaded for seamless warm air/hearth beds)
      const brownLen = Math.max(1, Math.floor(sr * 4.8));
      const brown = ctx.createBuffer(1, brownLen, sr);
      const bData = brown.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < brownLen; i++) {
        const w = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * w) / 1.02;
        bData[i] = clamp(lastOut * 3.2, -1, 1);
      }
      const xfadeBrown = Math.min(2048, Math.floor(brownLen * 0.05));
      for (let i = 0; i < xfadeBrown; i++) {
        const t = i / xfadeBrown;
        bData[i] = bData[i] * t + bData[brownLen - xfadeBrown + i] * (1 - t);
      }

      // Mellow hearth crackle buffer (5.4s, sparse gentle warm pops over deep ember bed)
      const crackleLen = Math.max(1, Math.floor(sr * 5.4));
      const crackle = ctx.createBuffer(1, crackleLen, sr);
      const cData = crackle.getChannelData(0);
      let cBrown = 0;
      let popEnv = 0;
      let popPol = 1;
      for (let i = 0; i < crackleLen; i++) {
        const w = Math.random() * 2 - 1;
        cBrown = (cBrown + 0.015 * w) / 1.015;
        if (popEnv < 0.015 && Math.random() < 0.00022) {
          popEnv = randRange(0.22, 0.56);
          popPol = Math.random() < 0.5 ? 1 : -1;
        }
        const popSample = popEnv * popPol * (0.35 + 0.65 * w);
        popEnv *= 0.982;
        cData[i] = clamp(cBrown * 1.4 + popSample * 0.68, -1, 1);
      }

      // Normalized combat/foley copies of pink & crackle so bandpass sweeps cut cleanly without drowning in low oscillators
      const normalizeCopy = (srcData: Float32Array, length: number, targetRms: number) => {
        const buf = ctx.createBuffer(1, length, sr);
        const dst = buf.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < length; i++) {
          sumSq += srcData[i] * srcData[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, length));
        const scale = rms > 1e-6 ? targetRms / rms : 1;
        for (let i = 0; i < length; i++) {
          dst[i] = clamp(srcData[i] * scale, -0.98, 0.98);
        }
        return buf;
      };
      const pinkNorm = normalizeCopy(pData, pinkLen, 0.44);
      const crackleNorm = normalizeCopy(cData, crackleLen, 0.4);

      // Gentle symmetric soft saturation curve (warm body without buzzy harshness)
      const curveLen = 256;
      const warmCurve = new Float32Array(new ArrayBuffer(curveLen * 4));
      const drive = 1.35;
      for (let i = 0; i < curveLen; i++) {
        const x = (i * 2) / (curveLen - 1) - 1;
        warmCurve[i] = Math.tanh(x * drive) / Math.tanh(drive);
      }

      entry = { white, pink, pinkNorm, brown, crackle, crackleNorm, warmCurve };
      this.noiseCache.set(ctx, entry);
    }
    return entry;
  }

  /**
   * Returns a cached noise buffer for the current AudioContext (avoiding per-SFX buffer churn).
   */
  public getNoiseBuffer(color: NoiseColor = 'white'): AudioBuffer | null {
    const ctx = this.ensureContext() || soundManager.getAudioContext();
    if (!ctx) return null;
    const entry = this.ensureBufferCache(ctx);
    return entry[color] ?? entry.white;
  }

  private acquireSpatialBus(
    opts?: SpatialSfxOptions,
    priority = 50,
    spatialCfg: { minDistance?: number; maxDistance?: number; panSpread?: number } = {}
  ): { ctx: AudioContext; route: SpatialRouteHandle; doneVoice: () => void } | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (!soundManager.canPlayProceduralVoice(priority)) return null;

    const useSpatial = Boolean(opts?.worldPos && !opts?.isLocal);
    const route = useSpatial
      ? soundManager.acquireSpatialDestination(opts?.worldPos, spatialCfg, 'sfx')
      : soundManager.acquireSpatialDestination(null, spatialCfg, 'sfx');
    if (!route) return null;

    const doneVoice = soundManager.trackProceduralVoice(0.28);
    return { ctx, route, doneVoice };
  }

  private scheduleTone(
    ctx: AudioContext,
    dest: AudioNode,
    t: number,
    opts: {
      type?: OscillatorType;
      from: number;
      to?: number;
      duration: number;
      peak: number;
      attack?: number;
      bodyHold?: number;
      detuneCents?: number;
      filterType?: BiquadFilterType;
      filterFreq?: number;
      filterTo?: number;
      filterQ?: number;
      saturate?: boolean;
      pan?: number;
      onClean?: () => void;
    }
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    let filter: BiquadFilterNode | null = null;
    let shaper: WaveShaperNode | null = null;
    let panner: StereoPannerNode | null = null;

    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(18, opts.from), t);
    if (opts.to !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(18, opts.to),
        t + Math.max(0.01, opts.duration)
      );
    }
    if (opts.detuneCents && osc.detune) {
      osc.detune.setValueAtTime(opts.detuneCents, t);
    }

    const atk = Math.max(0.002, opts.attack ?? 0.004);
    const dur = Math.max(atk + 0.015, opts.duration);
    const peak = clamp(opts.peak, 0.0005, 0.36);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + atk);
    if (opts.bodyHold && opts.bodyHold > 0.02 && dur > atk + 0.024) {
      const midT = t + atk + (dur - atk) * 0.48;
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0004, peak * opts.bodyHold), midT);
      gain.gain.exponentialRampToValueAtTime(0.0002, t + dur);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    let head: AudioNode = osc;
    if (opts.saturate && typeof ctx.createWaveShaper === 'function') {
      try {
        shaper = ctx.createWaveShaper();
        shaper.curve = this.ensureBufferCache(ctx).warmCurve;
        shaper.oversample = 'none';
        head.connect(shaper);
        head = shaper;
      } catch {
        shaper = null;
      }
    }

    if (opts.filterType && opts.filterFreq) {
      filter = ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.frequency.setValueAtTime(Math.max(25, opts.filterFreq), t);
      if (opts.filterTo !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(25, opts.filterTo), t + dur);
      }
      if (opts.filterQ !== undefined) {
        filter.Q.setValueAtTime(opts.filterQ, t);
      }
      head.connect(filter);
      head = filter;
    }

    head.connect(gain);

    if (
      opts.pan !== undefined &&
      Math.abs(opts.pan) > 0.01 &&
      typeof ctx.createStereoPanner === 'function'
    ) {
      try {
        panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), t);
        gain.connect(panner);
        panner.connect(dest);
      } catch {
        panner = null;
        gain.connect(dest);
      }
    } else {
      gain.connect(dest);
    }

    osc.onended = () => {
      safeDisconnect([osc, shaper, filter, gain, panner]);
      opts.onClean?.();
    };
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private scheduleNoise(
    ctx: AudioContext,
    dest: AudioNode,
    t: number,
    opts: {
      color?: NoiseColor;
      filterType: BiquadFilterType;
      fromFreq: number;
      toFreq?: number;
      q?: number;
      duration: number;
      peak: number;
      attack?: number;
      bodyHold?: number;
      playbackRate?: number;
      offsetSec?: number;
      pan?: number;
      onClean?: () => void;
    }
  ): void {
    const buffer = this.getNoiseBuffer(opts.color ?? 'white');
    if (!buffer) {
      opts.onClean?.();
      return;
    }

    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    let panner: StereoPannerNode | null = null;

    src.buffer = buffer;
    if (opts.playbackRate && src.playbackRate) {
      src.playbackRate.setValueAtTime(clamp(opts.playbackRate, 0.35, 2.2), t);
    }

    const dur = Math.max(0.015, opts.duration);
    const atk = Math.max(0.002, opts.attack ?? 0.003);
    const peak = clamp(opts.peak, 0.0005, 0.62);

    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(Math.max(30, opts.fromFreq), t);
    if (opts.toFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.toFreq), t + dur);
    }
    if (opts.q !== undefined) {
      filter.Q.setValueAtTime(opts.q, t);
    }

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + atk);
    if (opts.bodyHold && opts.bodyHold > 0.02 && dur > atk + 0.024) {
      const midT = t + atk + (dur - atk) * 0.48;
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0004, peak * opts.bodyHold), midT);
      gain.gain.exponentialRampToValueAtTime(0.0002, t + dur);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    src.connect(filter);
    filter.connect(gain);

    if (
      opts.pan !== undefined &&
      Math.abs(opts.pan) > 0.01 &&
      typeof ctx.createStereoPanner === 'function'
    ) {
      try {
        panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), t);
        gain.connect(panner);
        panner.connect(dest);
      } catch {
        panner = null;
        gain.connect(dest);
      }
    } else {
      gain.connect(dest);
    }

    src.onended = () => {
      safeDisconnect([src, filter, gain, panner]);
      opts.onClean?.();
    };
    const maxOffset = Math.max(0, (buffer.length / (ctx.sampleRate || 44100)) - dur - 0.04);
    const offset = opts.offsetSec !== undefined ? clamp(opts.offsetSec, 0, maxOffset) : Math.random() * maxOffset;
    try {
      (src as AudioBufferSourceNode).start(t, offset, dur + 0.02);
    } catch {
      src.start(t);
    }
    src.stop(t + dur + 0.02);
  }

  // ==========================================
  // UI SOUND EFFECTS
  // ==========================================

  public playUiClick(tone: UiSoundType = 'default'): void {
    const ctx = this.ensureContext();
    const dest = this.getDestination();
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const pMul = randJitter(1, 0.035);

    if (tone === 'hover') {
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 880 * pMul,
        duration: 0.028,
        peak: 0.018,
      });
      return;
    }

    if (tone === 'toggle') {
      this.scheduleTone(ctx, dest, now, {
        type: 'triangle',
        from: 690 * pMul,
        to: 960 * pMul,
        duration: 0.072,
        peak: 0.055,
      });
      return;
    }

    if (tone === 'confirm') {
      [587.33, 880].forEach((freq, i) => {
        this.scheduleTone(ctx, dest, now + i * 0.062, {
          type: 'triangle',
          from: freq * pMul,
          to: freq * pMul * 1.01,
          duration: 0.145,
          peak: 0.065,
        });
      });
      return;
    }

    if (tone === 'cancel') {
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 460 * pMul,
        to: 270 * pMul,
        duration: 0.088,
        peak: 0.055,
      });
      return;
    }

    this.scheduleTone(ctx, dest, now, {
      type: 'triangle',
      from: 540 * pMul,
      to: 780 * pMul,
      duration: 0.065,
      peak: 0.068,
    });
  }

  public playUiHover(): void {
    this.playUiClick('hover');
  }

  public playUiConfirm(): void {
    this.playUiClick('confirm');
  }

  public playUiCancel(): void {
    this.playUiClick('cancel');
  }

  // ==========================================
  // CLASS-DISTINCT LAYERED ATTACK SOUND EFFECTS
  // ==========================================

  public wasRecentAttackForActor(actorId: string, withinMs = 175): boolean {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastAt = this.lastAttackSfxByActor.get(actorId) ?? 0;
    return perfNow - lastAt < withinMs;
  }

  public playAttack(style: AttackHeroStyle = 'vanguard', opts: PlayAttackOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const actorKey = opts.playerId || (opts.isLocal === false ? `remote_${style}` : 'local');
    const lastAt = this.lastAttackSfxByActor.get(actorKey) ?? 0;
    if (perfNow - lastAt < 55) return;

    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 48 : 72, {
      minDistance: 130,
      maxDistance: 980,
      panSpread: 520,
    });
    if (!bus) return;

    this.lastAttackSfxByActor.set(actorKey, perfNow);
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;

    const comboStep = Math.max(0, opts.comboStep ?? 0);
    const isStep2 = comboStep === 1;
    const isFinisher = comboStep >= 2;
    const varStep = (this.attackVariationCounter.get(actorKey) ?? 0) % 5;
    this.attackVariationCounter.set(actorKey, varStep + 1);
    const cycleContour = [0.84, 1.16, 0.94, 1.28, 0.78][varStep];
    const comboPitchBias = isStep2 ? 1.11 : isFinisher ? 0.86 : 1.0;
    const pVar = (opts.pitch ?? 1) * cycleContour * comboPitchBias * randJitter(1, 0.04);
    const vVar =
      (opts.volume ?? 1) *
      (opts.isLocal === false ? 0.68 : 1) *
      (isFinisher ? 1.14 : 1.0) *
      randJitter(1, 0.07);
    const dVar = randJitter(1, 0.07);
    const wpn = (opts.weaponId || '').toLowerCase();
    // Only apply subtle internal stereo offset for local attacks so remote spatial panners remain accurate
    const allowLocalPan = opts.isLocal !== false;
    const stepPan = allowLocalPan ? (varStep % 2 === 0 ? -0.15 : 0.15) : 0;

    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    if (style === 'vanguard') {
      const isAxe = wpn.includes('crimson') || wpn.includes('axe') || wpn.includes('halberd');
      const isFlail = wpn.includes('stormbreaker') || wpn.includes('flail');

      if (isAxe) {
        // CRIMSON HALBERD / GREAT AXE: Heavy slower wind-up chop + deep iron air *WHOOM* + low steel edge
        this.scheduleTone(ctx, dest, now + 0.01, {
          type: 'sawtooth',
          from: 215 * pVar,
          to: 78 * pVar,
          duration: (isFinisher ? 0.145 : 0.115) * dVar,
          peak: (isFinisher ? 0.072 : 0.058) * vVar,
          attack: 0.016,
          bodyHold: 0.5,
          filterType: 'lowpass',
          filterFreq: 420 * pVar,
          filterTo: 135 * pVar,
          pan: stepPan,
        });
        this.scheduleTone(ctx, dest, now + 0.012, {
          type: 'triangle',
          from: 920 * pVar,
          to: 360 * pVar,
          duration: 0.075 * dVar,
          peak: 0.032 * vVar,
          filterType: 'bandpass',
          filterFreq: 680 * pVar,
          filterQ: 1.5,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 1450 * pVar,
          toFreq: 190 * pVar,
          q: 1.05,
          duration: (isFinisher ? 0.19 : 0.16) * dVar,
          attack: 0.022,
          bodyHold: 0.56,
          peak: (isFinisher ? 0.54 : 0.48) * vVar,
          pan: -stepPan,
          onClean: releaseAll,
        });
      } else if (isFlail) {
        // STORMBREAKER FLAIL: Spinning doppler *WHIR-WHOOSH* + 4 staggered steel chain-link clinks
        this.scheduleTone(ctx, dest, now, {
          type: 'sine',
          from: 520 * pVar,
          to: 980 * pVar,
          duration: 0.065 * dVar,
          peak: 0.028 * vVar,
          bodyHold: 0.55,
          pan: stepPan,
        });
        [0, 0.022, 0.044, 0.068].forEach((delay, idx) => {
          const linkFreq = (2850 + idx * 420) * pVar;
          this.scheduleTone(ctx, dest, now + delay, {
            type: 'sine',
            from: linkFreq,
            to: linkFreq * 0.74,
            duration: 0.022,
            peak: (0.045 - idx * 0.005) * vVar,
            pan: allowLocalPan ? (idx % 2 === 0 ? -0.18 : 0.18) : 0,
          });
          this.scheduleNoise(ctx, dest, now + delay, {
            color: 'white',
            filterType: 'bandpass',
            fromFreq: linkFreq * 1.15,
            toFreq: linkFreq * 0.72,
            q: 4.5,
            duration: 0.02,
            peak: 0.22 * vVar,
          });
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 720 * pVar,
          toFreq: 1750 * pVar,
          q: 1.5,
          duration: 0.075 * dVar,
          attack: 0.01,
          bodyHold: 0.6,
          peak: 0.34 * vVar,
        });
        this.scheduleNoise(ctx, dest, now + 0.048, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 1850 * pVar,
          toFreq: 310 * pVar,
          q: 1.35,
          duration: 0.115 * dVar,
          attack: 0.008,
          bodyHold: 0.45,
          peak: 0.4 * vVar,
          onClean: releaseAll,
        });
      } else {
        // SUNFORGED CLAYMORE / SWORD: Razor steel blade *ZING!* harmonic ring + crisp high air slice
        this.scheduleTone(ctx, dest, now, {
          type: 'sine',
          from: 2180 * pVar,
          to: 1460 * pVar,
          duration: (isFinisher ? 0.105 : 0.078) * dVar,
          peak: (isFinisher ? 0.052 : 0.042) * vVar,
          bodyHold: 0.42,
          pan: stepPan,
        });
        this.scheduleTone(ctx, dest, now + 0.004, {
          type: 'sine',
          from: 3360 * pVar,
          to: 2240 * pVar,
          duration: (isFinisher ? 0.095 : 0.068) * dVar,
          peak: 0.026 * vVar,
          bodyHold: 0.38,
          pan: -stepPan,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 4200 * pVar,
          toFreq: 860 * pVar,
          q: 1.9,
          duration: (isFinisher ? 0.135 : 0.098) * dVar,
          attack: 0.006,
          bodyHold: 0.48,
          peak: (isFinisher ? 0.48 : 0.42) * vVar,
          pan: -stepPan,
          onClean: !isFinisher ? releaseAll : undefined,
        });
        if (isFinisher) {
          this.scheduleNoise(ctx, dest, now + 0.015, {
            color: 'white',
            filterType: 'bandpass',
            fromFreq: 5200 * pVar,
            toFreq: 1350 * pVar,
            q: 2.2,
            duration: 0.115 * dVar,
            bodyHold: 0.4,
            peak: 0.24 * vVar,
            onClean: releaseAll,
          });
        }
      }
    } else if (style === 'ranger') {
      const isTwin = wpn.includes('galewind');
      const isEclipse = wpn.includes('eclipse');

      if (isEclipse) {
        // ECLIPSE LONGBOW: Deep warbow string *THRUM* + eerie shadow-wind whistle + heavy bodkin flight
        this.scheduleNoise(ctx, dest, now, {
          color: 'white',
          filterType: 'bandpass',
          fromFreq: 2200 * pVar,
          toFreq: 950 * pVar,
          q: 1.6,
          duration: 0.022,
          peak: 0.28 * vVar,
        });
        this.scheduleTone(ctx, dest, now, {
          type: 'sawtooth',
          from: 152 * pVar,
          to: 108 * pVar,
          duration: 0.135 * dVar,
          peak: 0.095 * vVar,
          bodyHold: 0.52,
          filterType: 'lowpass',
          filterFreq: 520 * pVar,
          filterTo: 185 * pVar,
          filterQ: 1.8,
        });
        this.scheduleTone(ctx, dest, now + 0.01, {
          type: 'sine',
          from: 780 * pVar,
          to: 410 * pVar,
          duration: 0.13 * dVar,
          peak: 0.042 * vVar,
          bodyHold: 0.48,
        });
        this.scheduleNoise(ctx, dest, now + 0.008, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 2600 * pVar,
          toFreq: 540 * pVar,
          q: 2.0,
          duration: 0.15 * dVar,
          attack: 0.006,
          bodyHold: 0.52,
          peak: 0.48 * vVar,
          onClean: releaseAll,
        });
      } else if (isTwin) {
        // GALEWIND TWINBOW: Rapid stereo double-shot *twip-fshw, twip-fshw!*
        [0, 0.045].forEach((delay, idx) => {
          const shotPitch = pVar * (idx === 0 ? 1.08 : 1.24);
          const panSide = allowLocalPan ? (idx === 0 ? -0.24 : 0.24) : 0;
          this.scheduleNoise(ctx, dest, now + delay, {
            color: 'white',
            filterType: 'bandpass',
            fromFreq: 3600 * shotPitch,
            toFreq: 1450 * shotPitch,
            q: 1.9,
            duration: 0.016,
            peak: 0.28 * vVar,
            pan: panSide,
          });
          this.scheduleTone(ctx, dest, now + delay, {
            type: 'sawtooth',
            from: 275 * shotPitch,
            to: 195 * shotPitch,
            duration: 0.048 * dVar,
            peak: 0.055 * vVar,
            filterType: 'bandpass',
            filterFreq: 620 * shotPitch,
            filterQ: 2.0,
            pan: panSide,
          });
          this.scheduleNoise(ctx, dest, now + delay + 0.004, {
            color: 'pinkNorm',
            filterType: 'bandpass',
            fromFreq: 4100 * shotPitch,
            toFreq: 1200 * shotPitch,
            q: 2.3,
            duration: 0.082 * dVar,
            attack: 0.003,
            bodyHold: 0.48,
            peak: 0.44 * vVar,
            pan: panSide,
            onClean: idx === 1 ? releaseAll : undefined,
          });
        });
      } else {
        // ASHWOOD RECURVE BOW: Distinct plucked bowstring *TWANG* + high-Q whistling arrow zip
        this.scheduleNoise(ctx, dest, now, {
          color: 'white',
          filterType: 'highpass',
          fromFreq: 2400 * pVar,
          toFreq: 1500 * pVar,
          q: 1.0,
          duration: 0.015,
          peak: 0.14 * vVar,
        });
        this.scheduleTone(ctx, dest, now, {
          type: 'sawtooth',
          from: 245 * pVar,
          to: 175 * pVar,
          duration: 0.075 * dVar,
          peak: 0.078 * vVar,
          bodyHold: 0.45,
          filterType: 'bandpass',
          filterFreq: 540 * pVar,
          filterTo: 260 * pVar,
          filterQ: 2.2,
        });
        this.scheduleNoise(ctx, dest, now + 0.005, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 3800 * pVar,
          toFreq: 1750 * pVar,
          q: 6.2,
          duration: 0.088 * dVar,
          attack: 0.004,
          bodyHold: 0.52,
          peak: 0.26 * vVar,
        });
        this.scheduleNoise(ctx, dest, now + 0.004, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 4600 * pVar,
          toFreq: 1250 * pVar,
          q: 2.4,
          duration: 0.092 * dVar,
          attack: 0.004,
          bodyHold: 0.48,
          peak: 0.36 * vVar,
          onClean: releaseAll,
        });
      }
    } else if (style === 'arcanist') {
      const isFire = wpn.includes('cinder');
      const isChrono = wpn.includes('chrono');

      if (isFire) {
        // CINDERFLARE ROD: Roaring firebolt *FWWOOOSH-CRACK!* + ember snap + rising heat roar
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 480 * pVar,
          toFreq: 2050 * pVar,
          q: 1.2,
          duration: 0.062 * dVar,
          attack: 0.005,
          bodyHold: 0.65,
          peak: 0.46 * vVar,
        });
        this.scheduleNoise(ctx, dest, now + 0.024, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 1850 * pVar,
          toFreq: 340 * pVar,
          q: 1.1,
          duration: 0.14 * dVar,
          attack: 0.01,
          bodyHold: 0.5,
          peak: 0.38 * vVar,
        });
        this.scheduleNoise(ctx, dest, now + 0.008, {
          color: 'crackleNorm',
          filterType: 'highpass',
          fromFreq: 1450 * pVar,
          toFreq: 1050 * pVar,
          q: 0.9,
          duration: 0.13 * dVar,
          bodyHold: 0.48,
          peak: 0.34 * vVar,
        });
        this.scheduleTone(ctx, dest, now, {
          type: 'sawtooth',
          from: 185 * pVar,
          to: 325 * pVar,
          duration: 0.088 * dVar,
          peak: 0.052 * vVar,
          bodyHold: 0.45,
          filterType: 'lowpass',
          filterFreq: 620 * pVar,
          onClean: releaseAll,
        });
      } else if (isChrono) {
        // CHRONOSTAR SCEPTER: Celestial glass bell chord + time-warp pitch bend + stardust sweep
        this.scheduleTone(ctx, dest, now, {
          type: 'sine',
          from: 880 * pVar,
          to: 1174 * pVar,
          duration: 0.095 * dVar,
          peak: 0.072 * vVar,
          bodyHold: 0.45,
          pan: allowLocalPan ? -0.1 : 0,
        });
        this.scheduleTone(ctx, dest, now + 0.016, {
          type: 'sine',
          from: 1480 * pVar,
          to: 1318 * pVar,
          duration: 0.11 * dVar,
          peak: 0.055 * vVar,
          bodyHold: 0.42,
          pan: allowLocalPan ? 0.1 : 0,
        });
        this.scheduleTone(ctx, dest, now + 0.032, {
          type: 'sine',
          from: 1975 * pVar,
          to: 2349 * pVar,
          duration: 0.09 * dVar,
          peak: 0.038 * vVar,
          bodyHold: 0.38,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 2600 * pVar,
          toFreq: 4800 * pVar,
          q: 2.2,
          duration: 0.095 * dVar,
          attack: 0.008,
          bodyHold: 0.45,
          peak: 0.22 * vVar,
          onClean: releaseAll,
        });
      } else {
        // RUNEBOUND SPIRE (ARCANE WAND): Bright crystalline RPG magic bolt cast ("TWINK-ZIIING!")
        this.scheduleTone(ctx, dest, now, {
          type: 'sine',
          from: 620 * pVar,
          to: 930 * pVar,
          duration: 0.095 * dVar,
          peak: 0.082 * vVar,
          bodyHold: 0.5,
          pan: allowLocalPan ? -0.09 : 0,
        });
        this.scheduleTone(ctx, dest, now + 0.016, {
          type: 'triangle',
          from: 930 * pVar,
          to: 1395 * pVar,
          duration: 0.105 * dVar,
          peak: 0.058 * vVar,
          bodyHold: 0.45,
          filterType: 'lowpass',
          filterFreq: 2400 * pVar,
          pan: allowLocalPan ? 0.09 : 0,
        });
        this.scheduleTone(ctx, dest, now + 0.03, {
          type: 'sine',
          from: 1560 * pVar,
          to: 2180 * pVar,
          duration: 0.085 * dVar,
          peak: 0.036 * vVar,
          bodyHold: 0.4,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 2200 * pVar,
          toFreq: 4200 * pVar,
          q: 2.1,
          duration: 0.095 * dVar,
          attack: 0.006,
          bodyHold: 0.45,
          peak: 0.22 * vVar,
          onClean: releaseAll,
        });
      }
    } else {
      // CLERIC: Distinct Mace bell-ring, Solaris brass censer chain jingle, or Seraphim angelic chime
      const isSeraphim = wpn.includes('seraph');
      const isCenser = wpn.includes('solaris') || wpn.includes('censer');

      if (isCenser) {
        // SOLARIS CENSER: Swinging brass thurible chain jingle + bright golden chime arc
        [0, 0.022, 0.046].forEach((delay, idx) => {
          const chimeHz = [2637, 3520, 4186][idx] * pVar;
          this.scheduleTone(ctx, dest, now + delay, {
            type: 'sine',
            from: chimeHz,
            to: chimeHz * 0.94,
            duration: 0.038,
            peak: (0.048 - idx * 0.008) * vVar,
            pan: allowLocalPan ? (idx % 2 === 0 ? -0.15 : 0.15) : 0,
          });
          this.scheduleNoise(ctx, dest, now + delay, {
            color: 'white',
            filterType: 'bandpass',
            fromFreq: chimeHz * 1.1,
            toFreq: chimeHz * 0.8,
            q: 4.0,
            duration: 0.024,
            peak: 0.18 * vVar,
          });
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 1850 * pVar,
          toFreq: 420 * pVar,
          q: 1.45,
          duration: (isFinisher ? 0.135 : 0.11) * dVar,
          attack: 0.008,
          bodyHold: 0.48,
          peak: 0.34 * vVar,
          onClean: releaseAll,
        });
      } else if (isSeraphim) {
        // SERAPHIM CROZIER: Radiant angelic dual-chime chord + bright light wind
        this.scheduleTone(ctx, dest, now, {
          type: 'sine',
          from: 784 * pVar,
          to: 988 * pVar,
          duration: 0.125 * dVar,
          peak: 0.068 * vVar,
          bodyHold: 0.48,
          pan: stepPan,
        });
        this.scheduleTone(ctx, dest, now + 0.014, {
          type: 'sine',
          from: 1174 * pVar,
          to: 1480 * pVar,
          duration: 0.135 * dVar,
          peak: 0.052 * vVar,
          bodyHold: 0.44,
          pan: -stepPan,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 2200 * pVar,
          toFreq: 650 * pVar,
          q: 1.6,
          duration: 0.12 * dVar,
          attack: 0.008,
          bodyHold: 0.46,
          peak: 0.32 * vVar,
          onClean: releaseAll,
        });
      } else {
        // DAWNSTAR MACE: Heavy weighted mace swing + solid bronze bell resonance
        this.scheduleTone(ctx, dest, now, {
          type: 'triangle',
          from: 587 * pVar,
          to: 523 * pVar,
          duration: (isFinisher ? 0.125 : 0.095) * dVar,
          peak: 0.055 * vVar,
          bodyHold: 0.45,
          filterType: 'lowpass',
          filterFreq: 1450 * pVar,
          pan: stepPan,
        });
        this.scheduleTone(ctx, dest, now + 0.006, {
          type: 'sine',
          from: 880 * pVar,
          to: 784 * pVar,
          duration: 0.11 * dVar,
          peak: 0.042 * vVar,
          bodyHold: 0.42,
          pan: -stepPan,
        });
        this.scheduleNoise(ctx, dest, now, {
          color: 'pinkNorm',
          filterType: 'bandpass',
          fromFreq: 1500 * pVar,
          toFreq: 300 * pVar,
          q: 1.3,
          duration: (isFinisher ? 0.14 : 0.115) * dVar,
          attack: 0.01,
          bodyHold: 0.5,
          peak: 0.38 * vVar,
          onClean: releaseAll,
        });
      }
    }
  }

  // ==========================================
  // CLASS-DISTINCT SKILLS, SPELLS, DASHES & EXPLOSIONS
  // ==========================================

  public playSkill(kind: 'tactical' | 'ult', opts: PlaySkillOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 58 : 85, {
      minDistance: 150,
      maxDistance: 1120,
      panSpread: 560,
    });
    if (!bus) return;

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const hero = (opts.heroClass || '').toLowerCase();
    const skillId = (opts.skillId || '').toLowerCase();
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.045);
    const vVar = (opts.volume ?? 1) * (opts.isLocal === false ? 0.72 : 1) * randJitter(1, 0.07);

    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    if (kind === 'tactical') {
      if (hero === 'vanguard' || skillId.includes('bulwark') || skillId.includes('bastion') || skillId.includes('crimson')) {
        // Vanguard tactical: heavy plate surge + battle roar / shield brace clang
        const isCrimson = skillId.includes('crimson');
        const isBastion = skillId.includes('bastion');
        this.scheduleNoise(ctx, dest, now, {
          color: 'brown',
          filterType: 'bandpass',
          fromFreq: (isCrimson ? 380 : 680) * pVar,
          toFreq: (isCrimson ? 1850 : 1400) * pVar,
          q: 1.8,
          duration: 0.22,
          peak: 0.09 * vVar,
        });
        this.scheduleTone(ctx, dest, now, {
          type: 'sawtooth',
          from: (isCrimson ? 165 : 220) * pVar,
          to: (isCrimson ? 460 : 520) * pVar,
          duration: 0.21,
          peak: 0.078 * vVar,
          filterType: 'lowpass',
          filterFreq: 1600,
        });
        this.scheduleTone(ctx, dest, now + 0.025, {
          type: 'triangle',
          from: (isBastion ? 920 : 640) * pVar,
          to: (isBastion ? 580 : 420) * pVar,
          duration: 0.24,
          peak: 0.055 * vVar,
          onClean: releaseAll,
        });
        return;
      }

      if (hero === 'ranger' || skillId.includes('frost_volley') || skillId.includes('cyclone') || skillId.includes('black_sun')) {
        // Ranger tactical: crisp multi-arrow wind burst / eclipse hum
        const isBlackSun = skillId.includes('black_sun');
        this.scheduleNoise(ctx, dest, now, {
          color: 'white',
          filterType: 'bandpass',
          fromFreq: (isBlackSun ? 900 : 2800) * pVar,
          toFreq: (isBlackSun ? 280 : 1200) * pVar,
          q: 2.0,
          duration: 0.21,
          peak: 0.075 * vVar,
        });
        [0, 1, 2].forEach((i) => {
          this.scheduleTone(ctx, dest, now + i * 0.032, {
            type: isBlackSun ? 'sine' : 'triangle',
            from: (isBlackSun ? 360 - i * 45 : 940 + i * 110) * pVar,
            to: (isBlackSun ? 130 : 380) * pVar,
            duration: 0.14,
            peak: 0.048 * vVar,
            onClean: i === 2 ? releaseAll : undefined,
          });
        });
        return;
      }

      if (hero === 'cleric' || skillId.includes('sanctified') || skillId.includes('seraph')) {
        // Cleric tactical: sacred harmonic bell swell
        const chord = skillId.includes('seraph') ? [523.25, 783.99, 1046.5] : [440, 659.25, 880];
        this.scheduleNoise(ctx, dest, now, {
          color: 'white',
          filterType: 'bandpass',
          fromFreq: 1800 * pVar,
          toFreq: 3200 * pVar,
          q: 2.4,
          duration: 0.22,
          peak: 0.036 * vVar,
        });
        chord.forEach((f, idx) => {
          this.scheduleTone(ctx, dest, now + idx * 0.022, {
            type: idx === 0 ? 'triangle' : 'sine',
            from: f * pVar,
            to: f * pVar * 1.02,
            duration: 0.26,
            peak: (0.056 - idx * 0.01) * vVar,
            onClean: idx === chord.length - 1 ? releaseAll : undefined,
          });
        });
        return;
      }

      // Generic / Arcanist astral nova tactical
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'highpass',
        fromFreq: 1600 * pVar,
        toFreq: 4200 * pVar,
        duration: 0.18,
        peak: 0.05 * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: 310 * pVar,
        to: 780 * pVar,
        duration: 0.22,
        peak: 0.068 * vVar,
        filterType: 'lowpass',
        filterFreq: 2100,
        onClean: releaseAll,
      });
      return;
    }

    // ULTIMATE SKILLS (multi-layered power surge + harmonic chord + sub anchor)
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: (hero === 'vanguard' ? 110 : 145) * pVar,
      to: 55 * pVar,
      duration: 0.34,
      peak: 0.11 * vVar,
    });
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'bandpass',
      fromFreq: 340 * pVar,
      toFreq: 2200 * pVar,
      q: 1.4,
      duration: 0.3,
      peak: 0.075 * vVar,
    });

    const ultChord =
      hero === 'vanguard'
        ? [130.81, 196.0, 261.63, 392.0]
        : hero === 'ranger'
          ? [293.66, 440.0, 587.33, 880.0]
          : hero === 'cleric'
            ? [261.63, 329.63, 392.0, 523.25]
            : [196.0, 293.66, 392.0, 587.33];

    ultChord.forEach((freq, idx) => {
      this.scheduleTone(ctx, dest, now + idx * 0.036, {
        type: hero === 'cleric' ? 'sine' : 'triangle',
        from: freq * pVar,
        to: freq * pVar * (hero === 'ranger' ? 1.25 : 1.48),
        duration: 0.31,
        peak: 0.058 * vVar,
        onClean: idx === ultChord.length - 1 ? releaseAll : undefined,
      });
    });
  }

  public playArcanistSpell(spellId: string, opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 56 : 80, {
      minDistance: 140,
      maxDistance: 1080,
      panSpread: 550,
    });
    if (!bus) return;

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.05);
    const vVar = (opts.volume ?? 1) * (opts.isLocal === false ? 0.72 : 1) * randJitter(1, 0.08);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    if (spellId === 'fireball' || spellId === 'arcane_meteor') {
      const isMeteor = spellId === 'arcane_meteor';
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: (isMeteor ? 150 : 225) * pVar,
        to: 44 * pVar,
        duration: isMeteor ? 0.32 : 0.26,
        peak: 0.095 * vVar,
        filterType: 'lowpass',
        filterFreq: 1100,
      });
      this.scheduleNoise(ctx, dest, now, {
        color: 'brown',
        filterType: 'lowpass',
        fromFreq: (isMeteor ? 1200 : 950) * pVar,
        toFreq: 160,
        duration: 0.25,
        peak: 0.088 * vVar,
        onClean: releaseAll,
      });
    } else if (spellId === 'frost_lance') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'highpass',
        fromFreq: 4200 * pVar,
        toFreq: 1900,
        duration: 0.14,
        peak: 0.042 * vVar,
      });
      [880, 1320].forEach((freq, i) => {
        this.scheduleTone(ctx, dest, now + i * 0.028, {
          type: 'triangle',
          from: freq * pVar,
          to: freq * pVar * 1.42,
          duration: 0.14,
          peak: 0.056 * vVar,
          onClean: i === 1 ? releaseAll : undefined,
        });
      });
    } else if (spellId === 'chain_lightning') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: 5200 * pVar,
        toFreq: 1400,
        q: 1.9,
        duration: 0.16,
        peak: 0.058 * vVar,
      });
      [1120, 780, 1520].forEach((freq, i) => {
        this.scheduleTone(ctx, dest, now + i * 0.03, {
          type: 'square',
          from: freq * pVar,
          to: freq * pVar * 0.48,
          duration: 0.09,
          peak: 0.044 * vVar,
          filterType: 'lowpass',
          filterFreq: 2800,
          onClean: i === 2 ? releaseAll : undefined,
        });
      });
    } else if (spellId === 'disintegration') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: 1800 * pVar,
        toFreq: 3400 * pVar,
        q: 2.2,
        duration: 0.22,
        peak: 0.045 * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: 225 * pVar,
        to: 465 * pVar,
        duration: 0.22,
        peak: 0.068 * vVar,
        filterType: 'lowpass',
        filterFreq: 1900,
        onClean: releaseAll,
      });
    } else if (spellId === 'arcane_barrage') {
      [520, 690, 880].forEach((freq, i) => {
        this.scheduleTone(ctx, dest, now + i * 0.028, {
          type: 'sine',
          from: freq * pVar,
          to: freq * pVar * 1.52,
          duration: 0.115,
          peak: 0.048 * vVar,
          onClean: i === 2 ? releaseAll : undefined,
        });
      });
    } else {
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 315 * pVar,
        to: 640 * pVar,
        duration: 0.24,
        peak: 0.072 * vVar,
        onClean: releaseAll,
      });
    }
  }

  public playChronoWell(opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 58 : 84, {
      minDistance: 150,
      maxDistance: 1100,
      panSpread: 540,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.035);
    const vVar = (opts.volume ?? 1) * (opts.isLocal === false ? 0.72 : 1);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'bandpass',
      fromFreq: 2400 * pVar,
      toFreq: 520 * pVar,
      q: 2.6,
      duration: 0.34,
      peak: 0.04 * vVar,
    });
    [523.25, 392.0, 261.63].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.048, {
        type: 'sine',
        from: freq * pVar,
        to: freq * pVar * 0.5,
        duration: 0.36,
        peak: 0.068 * vVar,
        onClean: i === 2 ? releaseAll : undefined,
      });
    });
  }

  public playDash(opts: PlayDashOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 42 : 68, {
      minDistance: 120,
      maxDistance: 920,
      panSpread: 500,
    });
    if (!bus) return;

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const hero = (opts.heroClass || '').toLowerCase();
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.07);
    const vVar = (opts.volume ?? 1) * (opts.isLocal === false ? 0.65 : 1) * randJitter(1, 0.08);

    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleNoise(ctx, dest, now, {
      color: hero === 'vanguard' ? 'brown' : 'white',
      filterType: 'bandpass',
      fromFreq: (hero === 'vanguard' ? 300 : 480) * pVar,
      toFreq: (hero === 'arcanist' ? 2400 : 1850) * pVar,
      q: hero === 'arcanist' ? 3.2 : 2.6,
      duration: 0.16,
      peak: 0.074 * vVar,
    });

    if (hero === 'vanguard') {
      // Heavy iron rush + faint plate clack
      this.scheduleTone(ctx, dest, now, {
        type: 'triangle',
        from: 210 * pVar,
        to: 460 * pVar,
        duration: 0.13,
        peak: 0.064 * vVar,
      });
      this.scheduleTone(ctx, dest, now + 0.015, {
        type: 'sine',
        from: 1380 * pVar,
        to: 920 * pVar,
        duration: 0.06,
        peak: 0.018 * vVar,
        onClean: releaseAll,
      });
    } else if (hero === 'arcanist') {
      // Ethereal phase warp shimmer
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 460 * pVar,
        to: 1120 * pVar,
        duration: 0.14,
        peak: 0.056 * vVar,
        onClean: releaseAll,
      });
    } else if (hero === 'cleric') {
      // Radiant glide breeze + soft harmonic
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 360 * pVar,
        to: 840 * pVar,
        duration: 0.14,
        peak: 0.056 * vVar,
        onClean: releaseAll,
      });
    } else {
      // Ranger nimble wind-step
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 330 * pVar,
        to: 760 * pVar,
        duration: 0.13,
        peak: 0.058 * vVar,
        onClean: releaseAll,
      });
    }
  }

  public playExplosion(
    kind: ExplosionKind = 'fire',
    radius = 90,
    opts: SpatialSfxOptions = {}
  ): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastExplosionSfxAt < 65) return;

    const bus = this.acquireSpatialBus(opts, 76, {
      minDistance: 160,
      maxDistance: 1200,
      panSpread: 560,
    });
    if (!bus) return;

    this.lastExplosionSfxAt = perfNow;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const scale = clamp(radius / 95, 0.72, 1.35);
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.06);
    const vVar = (opts.volume ?? 1) * randJitter(1, 0.08);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    // Layer 1: Sub-bass detonation punch
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: (kind === 'void' ? 95 : 135) * pVar,
      to: 28 * pVar,
      duration: 0.28 * scale,
      peak: 0.135 * vVar,
    });

    // Layer 2: Combustion / shockwave roar
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: (kind === 'frost' ? 3200 : kind === 'holy' ? 2800 : 1900) * pVar,
      toFreq: 85,
      q: 0.85,
      duration: 0.34 * scale,
      peak: 0.115 * vVar,
      onClean: kind !== 'frost' && kind !== 'holy' && kind !== 'arcane' ? releaseAll : undefined,
    });

    // Layer 3: Elemental tail (ice shatter / celestial ring / arcane spark)
    if (kind === 'frost' || kind === 'holy' || kind === 'arcane') {
      this.scheduleTone(ctx, dest, now + 0.02, {
        type: kind === 'frost' ? 'triangle' : 'sine',
        from: (kind === 'frost' ? 1680 : kind === 'holy' ? 980 : 720) * pVar,
        to: (kind === 'frost' ? 840 : 490) * pVar,
        duration: 0.24,
        peak: 0.042 * vVar,
        onClean: releaseAll,
      });
    }
  }

  public playPropBreak(kind = 'crate', opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, 40, {
      minDistance: 110,
      maxDistance: 860,
      panSpread: 480,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.08);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    if (kind === 'chest' || kind === 'relic_chest') {
      this.scheduleTone(ctx, dest, now, {
        type: 'triangle',
        from: 640 * pVar,
        to: 960 * pVar,
        duration: 0.11,
        peak: 0.055,
      });
      this.scheduleTone(ctx, dest, now + 0.04, {
        type: 'sine',
        from: 1280 * pVar,
        duration: 0.14,
        peak: 0.036,
        onClean: releaseAll,
      });
      return;
    }

    // Wooden crate shatter crunch
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'bandpass',
      fromFreq: 1400 * pVar,
      toFreq: 380 * pVar,
      q: 1.4,
      duration: 0.12,
      peak: 0.075,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'triangle',
      from: 230 * pVar,
      to: 85 * pVar,
      duration: 0.095,
      peak: 0.058,
      onClean: releaseAll,
    });
  }

  // ==========================================
  // PROCEDURAL FOOTSTEPS & FOLIAGE RUSTLES
  // ==========================================

  public playFootstep(opts: PlayFootstepOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const actorKey = opts.playerId || (opts.isLocal === false ? 'remote' : 'local');
    const isRunning = Boolean(opts.isRunning || (opts.speed ?? 0) > 215);
    const minCooldown = opts.isLocal === false ? 150 : isRunning ? 105 : 135;
    const lastStepAt = this.lastFootstepSfxByActor.get(actorKey) ?? 0;
    if (perfNow - lastStepAt < minCooldown) return;

    const bus = this.acquireSpatialBus(opts, opts.isLocal === false ? 20 : 35, {
      minDistance: 95,
      maxDistance: 720,
      panSpread: 440,
    });
    if (!bus) return;

    this.lastFootstepSfxByActor.set(actorKey, perfNow);
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;

    const surface: FootstepSurface = opts.surface ?? 'stone';
    const hero = (opts.heroClass || '').toLowerCase();
    const strideParity = ((opts.strideIndex ?? 0) % 2 === 0) ? 1.0 : 0.94;
    const runGainScale = isRunning ? 1.12 : 0.88;
    const runPitchScale = isRunning ? 1.05 : 1.0;

    const classWeight =
      hero === 'vanguard' ? 1.15 : hero === 'arcanist' ? 0.78 : hero === 'ranger' ? 0.86 : 0.96;
    const classDurationScale =
      hero === 'vanguard' ? 1.08 : hero === 'ranger' ? 0.86 : hero === 'arcanist' ? 0.9 : 1.0;

    const pVar = (opts.pitch ?? 1) * strideParity * runPitchScale * randJitter(1, 0.08);
    const vVar =
      (opts.volume ?? 1) *
      (opts.isLocal === false ? 0.28 : 0.56) *
      runGainScale *
      classWeight *
      randJitter(1, 0.1);
    const dVar = classDurationScale * randJitter(1, 0.08);

    const releaseAll = () => {
      doneVoice();
      route.release();
    };
    const hasHeavyBoot = hero === 'vanguard';
    const hasWaterTap = Boolean(opts.nearWater && (surface === 'dirt' || surface === 'grass'));

    if (surface === 'stone') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'pink',
        filterType: 'lowpass',
        fromFreq: 780 * pVar,
        toFreq: 320 * pVar,
        q: 0.9,
        duration: 0.042 * dVar,
        peak: 0.022 * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 145 * pVar,
        to: 64 * pVar,
        duration: 0.044 * dVar,
        peak: 0.022 * vVar,
        onClean: !hasHeavyBoot && !opts.inDungeon ? releaseAll : undefined,
      });
      if (opts.inDungeon) {
        this.scheduleNoise(ctx, dest, now + 0.055, {
          color: 'pink',
          filterType: 'lowpass',
          fromFreq: 540 * pVar,
          toFreq: 240 * pVar,
          q: 0.8,
          duration: 0.045,
          peak: 0.006 * vVar,
          onClean: !hasHeavyBoot ? releaseAll : undefined,
        });
      }
    } else if (surface === 'dirt') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'brown',
        filterType: 'lowpass',
        fromFreq: 560 * pVar,
        toFreq: 210 * pVar,
        q: 0.85,
        duration: 0.062 * dVar,
        peak: 0.024 * vVar,
      });
      this.scheduleTone(ctx, dest, now + 0.004, {
        type: 'sine',
        from: 96 * pVar,
        to: 48 * pVar,
        duration: 0.046 * dVar,
        peak: 0.018 * vVar,
        onClean: !hasHeavyBoot && !hasWaterTap ? releaseAll : undefined,
      });
    } else if (surface === 'grass') {
      // Soft muffled meadow turf step (no sandy high-frequency hiss)
      this.scheduleNoise(ctx, dest, now, {
        color: 'brown',
        filterType: 'lowpass',
        fromFreq: 680 * pVar,
        toFreq: 260 * pVar,
        q: 0.8,
        duration: 0.064 * dVar,
        attack: 0.008,
        peak: 0.018 * vVar,
      });
      this.scheduleTone(ctx, dest, now + 0.003, {
        type: 'sine',
        from: 88 * pVar,
        to: 46 * pVar,
        duration: 0.042 * dVar,
        peak: 0.014 * vVar,
        onClean: !hasHeavyBoot && !hasWaterTap ? releaseAll : undefined,
      });
    } else if (surface === 'wood') {
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 132 * pVar,
        to: 62 * pVar,
        duration: 0.056 * dVar,
        peak: 0.026 * vVar,
      });
      this.scheduleNoise(ctx, dest, now, {
        color: 'brown',
        filterType: 'lowpass',
        fromFreq: 380 * pVar,
        toFreq: 160 * pVar,
        q: 1.0,
        duration: 0.048 * dVar,
        peak: 0.016 * vVar,
        onClean: !hasHeavyBoot ? releaseAll : undefined,
      });
    } else {
      this.scheduleNoise(ctx, dest, now, {
        color: 'pink',
        filterType: 'bandpass',
        fromFreq: 1250 * pVar,
        toFreq: 520 * pVar,
        q: 1.2,
        duration: 0.032 * dVar,
        peak: 0.016 * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'triangle',
        from: 340 * pVar,
        to: 160 * pVar,
        duration: 0.052 * dVar,
        peak: 0.016 * vVar,
        onClean: !hasHeavyBoot ? releaseAll : undefined,
      });
    }

    // Gentle damp shoreline step when walking right alongside lake water
    if (hasWaterTap) {
      this.scheduleNoise(ctx, dest, now + 0.006, {
        color: 'pink',
        filterType: 'bandpass',
        fromFreq: 540 * pVar,
        toFreq: 920 * pVar,
        q: 1.15,
        duration: 0.055,
        attack: 0.006,
        peak: 0.012 * vVar,
        onClean: !hasHeavyBoot ? releaseAll : undefined,
      });
    }

    // Heavy armored boot thud for Vanguard (zero high-pitched sine beeps)
    if (hasHeavyBoot) {
      this.scheduleTone(ctx, dest, now + 0.004, {
        type: 'sine',
        from: 95 * pVar,
        to: 48 * pVar,
        duration: 0.036,
        peak: 0.011 * vVar,
        onClean: releaseAll,
      });
    }
  }

  /**
   * Soft Overworld blade-swish sound when brushing through tall grass thickets or reeds.
   */
  public playGrassRustle(opts: PlayGrassRustleOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const minGap = opts.isTallGrass ? 240 : 320;
    if (perfNow - this.lastGrassRustleAt < minGap) return;

    const bus = this.acquireSpatialBus(opts, 22, {
      minDistance: 90,
      maxDistance: 620,
      panSpread: 420,
    });
    if (!bus) return;

    this.lastGrassRustleAt = perfNow;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const speedFactor = clamp((opts.speed ?? 150) / 190, 0.55, 1.25);
    const tallScale = opts.isTallGrass ? 1.0 : 0.48;
    const pVar = randJitter(1, 0.12);
    const vVar = (opts.volume ?? 1) * speedFactor * tallScale * randJitter(1, 0.12);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    // Warm, low-fatigue pink-noise leaf brush (zero harsh white-noise hiss)
    this.scheduleNoise(ctx, dest, now, {
      color: 'pink',
      filterType: 'bandpass',
      fromFreq: 720 * pVar,
      toFreq: 1220 * pVar,
      q: 0.95,
      duration: (opts.isTallGrass ? 0.115 : 0.075) * randJitter(1, 0.1),
      attack: 0.018,
      peak: 0.016 * vVar,
      onClean: releaseAll,
    });
  }

  /**
   * Immediately halts any ongoing footstep cadence tracking for a player when they stop moving.
   */
  public stopFootstepsForPlayer(playerId?: string): void {
    if (!playerId) {
      this.lastFootstepSfxByActor.clear();
      return;
    }
    this.lastFootstepSfxByActor.delete(playerId);
  }

  // ==========================================
  // DAMAGE, HITS & REWARDS
  // ==========================================

  public playHurt(opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, 88, {
      minDistance: 140,
      maxDistance: 900,
      panSpread: 500,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.05);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleTone(ctx, dest, now, {
      type: 'sawtooth',
      from: 178 * pVar,
      to: 44 * pVar,
      duration: 0.165,
      peak: 0.115,
      filterType: 'lowpass',
      filterFreq: 850,
    });

    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: 700 * pVar,
      toFreq: 130,
      duration: 0.13,
      peak: 0.095,
      onClean: releaseAll,
    });
  }

  public playShieldBreak(opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, 82, {
      minDistance: 140,
      maxDistance: 960,
      panSpread: 520,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.045);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'highpass',
      fromFreq: 3800 * pVar,
      toFreq: 1100,
      duration: 0.14,
      peak: 0.055,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'triangle',
      from: 1060 * pVar,
      to: 270 * pVar,
      duration: 0.19,
      peak: 0.08,
      onClean: releaseAll,
    });
  }

  public playPlayerDowned(opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, 95, {
      minDistance: 180,
      maxDistance: 1200,
      panSpread: 540,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    [220, 185, 146.83, 110].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.095, {
        type: 'sawtooth',
        from: freq,
        to: freq * 0.95,
        duration: 0.23,
        peak: 0.068,
        filterType: 'lowpass',
        filterFreq: 950,
        onClean: i === 3 ? releaseAll : undefined,
      });
    });
  }

  public playEnemyHit(isCrit = false, opts: PlayHitOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (isCrit) {
      if (perfNow - this.lastEnemyCritSfxAt < 55) return;
    } else if (perfNow - this.lastEnemyHitSfxAt < 55) {
      return;
    }

    const bus = this.acquireSpatialBus(opts, isCrit ? 70 : 52, {
      minDistance: 130,
      maxDistance: 960,
      panSpread: 520,
    });
    if (!bus) return;

    if (isCrit) {
      this.lastEnemyCritSfxAt = perfNow;
      this.lastEnemyHitSfxAt = perfNow;
    } else {
      this.lastEnemyHitSfxAt = perfNow;
    }

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const cat = (opts.damageCategory || 'physical').toLowerCase();
    const wpn = (opts.weaponId || '').toLowerCase();
    const hero = (opts.heroClass || '').toLowerCase();
    const isFinisher = (opts.comboStep ?? 0) >= 2;
    const hitStep = this.hitVariationCounter % 5;
    this.hitVariationCounter++;
    const hitCycle = [0.85, 1.17, 0.94, 1.26, 0.80][hitStep];
    const pVar = (opts.pitch ?? 1) * hitCycle * (isFinisher ? 0.91 : 1.0) * randJitter(1, 0.045);
    const vVar = (opts.volume ?? 1) * (isFinisher ? 1.1 : 1.0) * randJitter(1, 0.07);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    const isMeleeHero = hero === 'vanguard' || wpn.includes('vanguard');
    const isArrowHero = hero === 'ranger' || wpn.includes('ranger');
    const isArcanistHero = hero === 'arcanist' || wpn.includes('arcanist');
    const isClericHero = hero === 'cleric' || wpn.includes('cleric');
    const isFlail = wpn.includes('flail') || wpn.includes('stormbreaker');
    const isAxe = wpn.includes('crimson') || wpn.includes('axe') || wpn.includes('halberd');

    if (cat === 'fire') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'crackleNorm',
        filterType: 'bandpass',
        fromFreq: 2200 * pVar,
        toFreq: 480 * pVar,
        q: 1.3,
        duration: 0.082,
        bodyHold: 0.48,
        peak: (isCrit ? 0.44 : 0.36) * vVar,
        onClean: !isCrit ? releaseAll : undefined,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: 240 * pVar,
        to: 410 * pVar,
        duration: 0.055,
        peak: 0.036 * vVar,
        filterType: 'lowpass',
        filterFreq: 680 * pVar,
      });
    } else if (cat === 'frost') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'highpass',
        fromFreq: 2200 * pVar,
        toFreq: 1400 * pVar,
        q: 1.1,
        duration: 0.058,
        bodyHold: 0.42,
        peak: (isCrit ? 0.38 : 0.3) * vVar,
      });
      this.scheduleTone(ctx, dest, now + 0.003, {
        type: 'sine',
        from: 1760 * pVar,
        to: 1396 * pVar,
        duration: 0.068,
        peak: 0.048 * vVar,
        onClean: !isCrit ? releaseAll : undefined,
      });
    } else if (cat === 'lightning') {
      this.scheduleNoise(ctx, dest, now, {
        color: 'crackleNorm',
        filterType: 'bandpass',
        fromFreq: 3800 * pVar,
        toFreq: 1100 * pVar,
        q: 1.8,
        duration: 0.05,
        bodyHold: 0.42,
        peak: (isCrit ? 0.42 : 0.35) * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: 960 * pVar,
        to: 380 * pVar,
        duration: 0.038,
        peak: 0.044 * vVar,
        filterType: 'lowpass',
        filterFreq: 1800 * pVar,
        onClean: !isCrit ? releaseAll : undefined,
      });
    } else if (isArrowHero) {
      // Feathered arrow stick ("THWK!") — crisp percussive dart hit + wooden shaft tick
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: 2500 * pVar,
        toFreq: 820 * pVar,
        q: 1.9,
        duration: 0.032,
        bodyHold: 0.42,
        peak: (isCrit ? 0.42 : 0.35) * vVar,
        onClean: !isCrit ? releaseAll : undefined,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sawtooth',
        from: 460 * pVar,
        to: 210 * pVar,
        duration: 0.022,
        peak: (isCrit ? 0.052 : 0.042) * vVar,
        filterType: 'bandpass',
        filterFreq: 680 * pVar,
        filterQ: 1.8,
      });
    } else if (isArcanistHero || cat === 'arcane') {
      // Crystalline arcane wand bolt burst (*PING-POP!*)
      this.scheduleNoise(ctx, dest, now, {
        color: 'pinkNorm',
        filterType: 'bandpass',
        fromFreq: 3000 * pVar,
        toFreq: 1100 * pVar,
        q: 1.8,
        duration: 0.062,
        bodyHold: 0.45,
        peak: (isCrit ? 0.38 : 0.3) * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 1174 * pVar,
        to: 1568 * pVar,
        duration: 0.074,
        peak: (isCrit ? 0.068 : 0.055) * vVar,
        bodyHold: 0.44,
        onClean: !isCrit ? releaseAll : undefined,
      });
    } else if (isClericHero || cat === 'holy' || cat === 'divine' || cat === 'radiant') {
      // Solid heavy mace hit + warm sacred bell ring
      this.scheduleNoise(ctx, dest, now, {
        color: 'pinkNorm',
        filterType: 'bandpass',
        fromFreq: 1550 * pVar,
        toFreq: 420 * pVar,
        q: 1.25,
        duration: 0.058,
        bodyHold: 0.44,
        peak: (isCrit ? 0.4 : 0.33) * vVar,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: 659 * pVar,
        to: 587 * pVar,
        duration: 0.075,
        peak: 0.052 * vVar,
        bodyHold: 0.42,
        onClean: !isCrit ? releaseAll : undefined,
      });
    } else {
      // Vanguard sword cut / axe chop / flail iron smash
      this.scheduleNoise(ctx, dest, now, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: (isAxe ? 2400 : isMeleeHero ? 3600 : 2800) * pVar,
        toFreq: (isAxe ? 520 : isMeleeHero ? 920 : 760) * pVar,
        q: isAxe ? 1.2 : 1.6,
        duration: isAxe ? 0.068 : 0.052,
        bodyHold: 0.42,
        peak: (isCrit ? 0.42 : 0.35) * vVar,
        onClean: !isCrit ? releaseAll : undefined,
      });
      this.scheduleTone(ctx, dest, now, {
        type: 'sine',
        from: (isFlail ? 2900 : isAxe ? 840 : 1980) * pVar,
        to: (isFlail ? 1950 : isAxe ? 380 : 1080) * pVar,
        duration: 0.036,
        peak: (isCrit ? 0.055 : 0.044) * vVar,
      });
    }

    // Critical hit bright steel/spark slice accent
    if (isCrit) {
      this.scheduleNoise(ctx, dest, now + 0.004, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: 4200 * pVar,
        toFreq: 1600 * pVar,
        q: 2.0,
        duration: 0.06,
        bodyHold: 0.4,
        peak: 0.24 * vVar,
      });
      this.scheduleTone(ctx, dest, now + 0.005, {
        type: 'sine',
        from: 1568 * pVar,
        to: 2093 * pVar,
        duration: 0.082,
        peak: 0.045 * vVar,
        onClean: releaseAll,
      });
    }
  }

  public playEnemyDeath(kind = 'skeleton', opts: SpatialSfxOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const isBoss = kind === 'boss';
    if (!isBoss && perfNow - this.lastEnemyDeathSfxAt < 85) return;

    const bus = this.acquireSpatialBus(opts, isBoss ? 88 : 56, {
      minDistance: 150,
      maxDistance: isBoss ? 1300 : 960,
      panSpread: 540,
    });
    if (!bus) return;

    this.lastEnemyDeathSfxAt = perfNow;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.07);
    const vVar = (opts.volume ?? 1) * (isBoss ? 1.15 : 0.85);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    // Deep collapse thump
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: (isBoss ? 115 : 138) * pVar,
      to: (isBoss ? 28 : 42) * pVar,
      duration: isBoss ? 0.38 : 0.14,
      peak: (isBoss ? 0.125 : 0.064) * vVar,
    });

    // Warm lowpassed crumble / exhale
    this.scheduleNoise(ctx, dest, now + 0.012, {
      color: 'pink',
      filterType: 'lowpass',
      fromFreq: (kind === 'skeleton' ? 1100 : 820) * pVar,
      toFreq: 240 * pVar,
      q: 1.0,
      duration: isBoss ? 0.42 : 0.15,
      peak: (isBoss ? 0.068 : 0.032) * vVar,
    });

    // Gentle descending spirit tone
    this.scheduleTone(ctx, dest, now + 0.018, {
      type: 'sine',
      from: (isBoss ? 440 : 390) * pVar,
      to: (isBoss ? 165 : 195) * pVar,
      duration: isBoss ? 0.46 : 0.145,
      peak: (isBoss ? 0.044 : 0.016) * vVar,
      onClean: releaseAll,
    });
  }

  public playHeal(opts: SpatialSfxOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastHealSfxAt < 75) return;

    const bus = this.acquireSpatialBus(opts, 55, {
      minDistance: 140,
      maxDistance: 920,
      panSpread: 500,
    });
    if (!bus) return;
    this.lastHealSfxAt = perfNow;

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.03);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.scheduleTone(ctx, dest, now + idx * 0.048, {
        type: 'sine',
        from: freq * pVar,
        duration: 0.165,
        peak: 0.058,
        onClean: idx === notes.length - 1 ? releaseAll : undefined,
      });
    });
  }

  public playCoin(opts: SpatialSfxOptions = {}): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastCoinSfxAt < 45) return;

    const bus = this.acquireSpatialBus(opts, 45, {
      minDistance: 140,
      maxDistance: 900,
      panSpread: 480,
    });
    if (!bus) return;
    this.lastCoinSfxAt = perfNow;

    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.055);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleTone(ctx, dest, now, {
      type: 'triangle',
      from: 987.77 * pVar,
      duration: 0.055,
      peak: 0.044,
    });
    this.scheduleTone(ctx, dest, now + 0.048, {
      type: 'sine',
      from: 1318.51 * pVar,
      duration: 0.145,
      peak: 0.046,
      onClean: releaseAll,
    });
  }

  public playRelicChime(opts: SpatialSfxOptions = {}): void {
    const bus = this.acquireSpatialBus(opts, 75, {
      minDistance: 160,
      maxDistance: 1100,
      panSpread: 540,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const pVar = randJitter(1, 0.025);
    const releaseAll = () => {
      doneVoice();
      route.release();
    };
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.068, {
        type: 'triangle',
        from: freq * pVar,
        duration: 0.25,
        peak: 0.068,
        onClean: i === notes.length - 1 ? releaseAll : undefined,
      });
    });
  }

  public playFloorTransition(floor: number, biome?: string): void {
    const bus = this.acquireSpatialBus({}, 85, {
      minDistance: 160,
      maxDistance: 1100,
      panSpread: 540,
    });
    if (!bus) return;
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;
    const now = ctx.currentTime;
    const resolvedBiome = (biome || '').toLowerCase();
    const isDark = resolvedBiome === 'void' || resolvedBiome === 'catacombs' || floor === 2 || floor === 4;
    const isSacred =
      resolvedBiome === 'astral' ||
      resolvedBiome === 'hymns' ||
      resolvedBiome === 'nave' ||
      resolvedBiome === 'wardengate' ||
      floor >= 5;

    // Deep stone-portal sub rumble + ancient fifth chord
    const rootHz = isDark ? 98.0 : isSacred ? 130.81 : 110.0; // G2 / C3 / A2
    const fifthHz = rootHz * 1.498;
    const octaveHz = rootHz * 2;
    const colorHz = isDark ? rootHz * 2.378 : rootHz * 3.0; // minor 3rd upper or radiant fifth

    const releaseAll = () => {
      doneVoice();
      route.release();
    };

    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: rootHz,
      to: rootHz * 0.78,
      duration: 0.85,
      peak: 0.085,
    });
    this.scheduleTone(ctx, dest, now + 0.04, {
      type: 'triangle',
      from: fifthHz,
      duration: 0.65,
      peak: 0.055,
    });
    this.scheduleTone(ctx, dest, now + 0.14, {
      type: 'triangle',
      from: octaveHz,
      duration: 0.58,
      peak: 0.048,
    });
    this.scheduleTone(ctx, dest, now + 0.26, {
      type: 'sine',
      from: colorHz,
      duration: 0.72,
      peak: 0.042,
      onClean: releaseAll,
    });
  }

  // ==========================================
  // BOSS ABILITY SFX — FLOORS 1 TO 10
  // ==========================================

  public playBossAbility(boss: string, ability: string, opts: SpatialSfxOptions = {}): void {
    const key = `${boss.toLowerCase()}_${ability.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, '_')}`;
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastAt = this.lastBossSfxByKey.get(key) ?? 0;
    if (perfNow - lastAt < 85) return;

    const bus = this.acquireSpatialBus(opts, 92, {
      minDistance: 220,
      maxDistance: 1450,
      panSpread: 650,
    });
    if (!bus) return;

    this.lastBossSfxByKey.set(key, perfNow);
    const { ctx, route, doneVoice } = bus;
    const dest = route.destination;

    if (
      playBossAbilitySfx(ctx, dest, boss, ability, {
        pan: route.pan,
        gainScale: opts.volume ?? 1,
        pitchScale: opts.pitch ?? 1,
      })
    ) {
      const releaseTimer = setTimeout(() => {
        doneVoice();
        route.release();
      }, 950);
      if (typeof (releaseTimer as unknown as { unref?: () => void }).unref === 'function') {
        (releaseTimer as unknown as { unref: () => void }).unref();
      }
      return;
    }

    const releaseAll = () => {
      doneVoice();
      route.release();
    };
    const pVar = (opts.pitch ?? 1) * randJitter(1, 0.04);
    const vVar = (opts.volume ?? 1) * randJitter(1, 0.06);

    switch (key) {
      // ——— FLOOR 6: Elyndor, Keeper of the Last Hymn ———
      case 'elyndor_resonant_crescendo':
        this.playElyndorResonantCrescendo(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'elyndor_lament_of_the_forgotten':
        this.playElyndorLamentOfTheForgotten(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'elyndor_divine_chorus_beams':
        this.playElyndorDivineChorusBeams(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'elyndor_chorus_of_remembrance':
        this.playElyndorChorusOfRemembrance(ctx, dest, pVar, vVar, releaseAll);
        break;

      // ——— FLOOR 7: Zadkiel, Keeper of the Ashen Reliquary ———
      case 'zadkiel_ashen_procession':
        this.playZadkielAshenProcession(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'zadkiel_chain_of_the_departed':
        this.playZadkielChainOfTheDeparted(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'zadkiel_reliquary_awakening':
        this.playZadkielReliquaryAwakening(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'zadkiel_judgment_of_the_departed':
        this.playZadkielJudgmentOfTheDeparted(ctx, dest, pVar, vVar, releaseAll);
        break;

      // ——— FLOOR 8: Sariel, Warden of the Veiled Scripture ———
      case 'sariel_scripture_of_binding':
        this.playSarielScriptureOfBinding(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'sariel_forbidden_verses':
        this.playSarielForbiddenVerses(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'sariel_seal_of_silence':
        this.playSarielSealOfSilence(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'sariel_heretical_volley':
        this.playSarielHereticalVolley(ctx, dest, pVar, vVar, releaseAll);
        break;

      // ——— FLOOR 9: Seraphel, Sentinel of the Final Seal ———
      case 'seraphel_heavens_piercing_line':
      case 'seraphel_heavens_piercing_line!':
        this.playSeraphelHeavensPiercingLine(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'seraphel_lancefall_sequence':
        this.playSeraphelLancefallSequence(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'seraphel_aerial_judgment':
        this.playSeraphelAerialJudgment(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'seraphel_sentinel_spearfall_cascade':
        this.playSeraphelSentinelSpearfallCascade(ctx, dest, pVar, vVar, releaseAll);
        break;

      // ——— FLOOR 10: Oriphiel, The Last Warden ———
      case 'oriphiel_wardens_edict':
      case 'oriphiel_wardens_edict!_find_safe_quadrant!':
        this.playOriphielWardensEdict(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'oriphiel_unbroken_judgment':
      case 'oriphiel_unbroken_judgment!_(aegis_parry)':
        this.playOriphielUnbrokenJudgment(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'oriphiel_the_final_verdict_combo':
        this.playOriphielTheFinalVerdictCombo(ctx, dest, pVar, vVar, releaseAll);
        break;
      case 'oriphiel_bastion_ground_shatter':
        this.playOriphielBastionGroundShatter(ctx, dest, pVar, vVar, releaseAll);
        break;

      default:
        releaseAll();
        console.warn(`[sfx] Unknown boss ability: ${boss} / ${ability}`);
    }
  }

  // ——— FLOOR 6: Elyndor (Sacred Cathedral Hymn, Golden Organ & Bell Resonance) ———

  private playElyndorResonantCrescendo(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: 130.81 * p,
      to: 65.4 * p,
      duration: 0.52,
      peak: 0.11 * v,
    });
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'bandpass',
      fromFreq: 680 * p,
      toFreq: 2400 * p,
      q: 2.8,
      duration: 0.45,
      peak: 0.048 * v,
    });
    [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.07, {
        type: 'triangle',
        from: freq * p,
        to: freq * p * 1.03,
        duration: 0.56,
        peak: 0.072 * v,
        onClean: i === 3 ? onDone : undefined,
      });
    });
  }

  private playElyndorLamentOfTheForgotten(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'bandpass',
      fromFreq: 1400 * p,
      toFreq: 320 * p,
      q: 3.2,
      duration: 0.65,
      peak: 0.052 * v,
    });
    [440, 293.66].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.04, {
        type: i === 0 ? 'sine' : 'triangle',
        from: freq * p,
        to: freq * p * 0.52,
        duration: 0.68,
        peak: (0.068 - i * 0.018) * v,
        onClean: i === 1 ? onDone : undefined,
      });
    });
  }

  private playElyndorDivineChorusBeams(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'highpass',
      fromFreq: 4800 * p,
      toFreq: 1600 * p,
      duration: 0.36,
      peak: 0.045 * v,
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.045, {
        type: 'sine',
        from: freq * p,
        to: freq * p * 1.18,
        duration: 0.42,
        peak: 0.058 * v,
        onClean: i === 3 ? onDone : undefined,
      });
    });
  }

  private playElyndorChorusOfRemembrance(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.06;
      this.scheduleTone(ctx, dest, t, {
        type: i % 2 === 0 ? 'triangle' : 'sine',
        from: (340 + i * 58) * p,
        to: (175 + i * 18) * p,
        duration: 0.3,
        peak: 0.052 * v,
        onClean: i === 5 ? onDone : undefined,
      });
    }
  }

  // ——— FLOOR 7: Zadkiel (Ashen Reliquary, Heavy Iron Chains & Deep Censer Tolls) ———

  private playZadkielAshenProcession(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: 760 * p,
      toFreq: 110 * p,
      q: 1.1,
      duration: 0.56,
      peak: 0.125 * v,
    });
    this.scheduleTone(ctx, dest, now + 0.03, {
      type: 'sine',
      from: 112 * p,
      to: 46 * p,
      duration: 0.48,
      peak: 0.092 * v,
      onClean: onDone,
    });
  }

  private playZadkielChainOfTheDeparted(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.068;
      this.scheduleNoise(ctx, dest, t, {
        color: 'white',
        filterType: 'highpass',
        fromFreq: 3600 * p,
        toFreq: 1200 * p,
        duration: 0.075,
        peak: 0.045 * v,
      });
      this.scheduleTone(ctx, dest, t, {
        type: 'triangle',
        from: (620 - i * 48) * p,
        to: 165 * p,
        duration: 0.14,
        peak: 0.062 * v,
        onClean: i === 3 ? onDone : undefined,
      });
    }
  }

  private playZadkielReliquaryAwakening(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'bandpass',
      fromFreq: 220 * p,
      toFreq: 1400 * p,
      q: 1.5,
      duration: 0.58,
      peak: 0.078 * v,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'sawtooth',
      from: 82 * p,
      to: 245 * p,
      duration: 0.58,
      peak: 0.092 * v,
      filterType: 'lowpass',
      filterFreq: 1150,
    });
    this.scheduleTone(ctx, dest, now + 0.14, {
      type: 'sine',
      from: 587.33 * p,
      to: 572 * p,
      duration: 0.48,
      peak: 0.048 * v,
      onClean: onDone,
    });
  }

  private playZadkielJudgmentOfTheDeparted(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleTone(ctx, dest, now, {
      type: 'sawtooth',
      from: 148 * p,
      to: 34 * p,
      duration: 0.52,
      peak: 0.125 * v,
      filterType: 'lowpass',
      filterFreq: 900,
    });
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: 1800 * p,
      toFreq: 95,
      duration: 0.45,
      peak: 0.105 * v,
      onClean: onDone,
    });
  }

  // ——— FLOOR 8: Sariel (Veiled Scripture, Tome Whisper, Arcane Seals & Silence) ———

  private playSarielScriptureOfBinding(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'bandpass',
      fromFreq: 2800 * p,
      toFreq: 720 * p,
      q: 2.6,
      duration: 0.36,
      peak: 0.052 * v,
    });
    [600, 900].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.02, {
        type: 'triangle',
        from: freq * p,
        to: (freq * 0.35) * p,
        duration: 0.4,
        peak: (0.068 - i * 0.024) * v,
        onClean: i === 1 ? onDone : undefined,
      });
    });
  }

  private playSarielForbiddenVerses(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const t = now + i * 0.055;
      this.scheduleNoise(ctx, dest, t, {
        color: 'white',
        filterType: 'bandpass',
        fromFreq: (2200 + i * 240) * p,
        toFreq: 750 * p,
        q: 2.2,
        duration: 0.1,
        peak: 0.032 * v,
      });
      this.scheduleTone(ctx, dest, t, {
        type: 'sawtooth',
        from: (310 + i * 58) * p,
        to: 95 * p,
        duration: 0.16,
        peak: 0.052 * v,
        filterType: 'lowpass',
        filterFreq: 1600,
        onClean: i === 4 ? onDone : undefined,
      });
    }
  }

  private playSarielSealOfSilence(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'bandpass',
      fromFreq: 4200 * p,
      toFreq: 190 * p,
      q: 3.4,
      duration: 0.36,
      peak: 0.058 * v,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: 1180 * p,
      to: 88 * p,
      duration: 0.38,
      peak: 0.088 * v,
      onClean: onDone,
    });
  }

  private playSarielHereticalVolley(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.042;
      this.scheduleTone(ctx, dest, t, {
        type: i % 2 === 0 ? 'square' : 'triangle',
        from: (420 + i * 38) * p,
        to: 145 * p,
        duration: 0.125,
        peak: 0.042 * v,
        filterType: 'lowpass',
        filterFreq: 1900,
        onClean: i === 5 ? onDone : undefined,
      });
    }
  }

  // ——— FLOOR 9: Seraphel (Radiant Spears, Aerial Sonic Booms, Divine Choir) ———

  private playSeraphelHeavensPiercingLine(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'bandpass',
      fromFreq: 4600 * p,
      toFreq: 680 * p,
      q: 1.8,
      duration: 0.42,
      peak: 0.082 * v,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'sawtooth',
      from: 890 * p,
      to: 165 * p,
      duration: 0.48,
      peak: 0.105 * v,
      filterType: 'lowpass',
      filterFreq: 2400,
    });
    this.scheduleTone(ctx, dest, now + 0.01, {
      type: 'sine',
      from: 1760 * p,
      to: 880 * p,
      duration: 0.32,
      peak: 0.045 * v,
      onClean: onDone,
    });
  }

  private playSeraphelLancefallSequence(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const t = now + i * 0.068;
      this.scheduleNoise(ctx, dest, t, {
        color: 'white',
        filterType: 'highpass',
        fromFreq: 3800 * p,
        toFreq: 1200 * p,
        duration: 0.09,
        peak: 0.04 * v,
      });
      this.scheduleTone(ctx, dest, t, {
        type: 'triangle',
        from: (680 - i * 48) * p,
        to: 118 * p,
        duration: 0.16,
        peak: 0.074 * v,
        onClean: i === 4 ? onDone : undefined,
      });
    }
  }

  private playSeraphelAerialJudgment(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'bandpass',
      fromFreq: 520 * p,
      toFreq: 2800 * p,
      q: 1.5,
      duration: 0.42,
      peak: 0.072 * v,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'sawtooth',
      from: 210 * p,
      to: 760 * p,
      duration: 0.25,
      peak: 0.092 * v,
      filterType: 'lowpass',
      filterFreq: 2100,
    });
    this.scheduleTone(ctx, dest, now + 0.24, {
      type: 'sine',
      from: 320 * p,
      to: 58 * p,
      duration: 0.34,
      peak: 0.11 * v,
      onClean: onDone,
    });
  }

  private playSeraphelSentinelSpearfallCascade(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 8; i++) {
      const t = now + i * 0.042;
      this.scheduleTone(ctx, dest, t, {
        type: i % 2 === 0 ? 'sawtooth' : 'triangle',
        from: (720 - i * 32) * p,
        to: 145 * p,
        duration: 0.125,
        peak: 0.052 * v,
        filterType: 'lowpass',
        filterFreq: 2200,
        onClean: i === 7 ? onDone : undefined,
      });
    }
  }

  // ——— FLOOR 10: Oriphiel, The Last Warden (Sanctuary Brass, Parry Clangs, Tectonic Judgment) ———

  private playOriphielWardensEdict(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: 1600 * p,
      toFreq: 240,
      duration: 0.55,
      peak: 0.08 * v,
    });
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      this.scheduleTone(ctx, dest, now + i * 0.015, {
        type: i < 2 ? 'triangle' : 'sine',
        from: freq * p,
        to: freq * p * 0.99,
        duration: 0.56,
        peak: (0.058 - i * 0.01) * v,
        onClean: i === 3 ? onDone : undefined,
      });
    });
  }

  private playOriphielUnbrokenJudgment(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleNoise(ctx, dest, now, {
      color: 'white',
      filterType: 'highpass',
      fromFreq: 4200 * p,
      toFreq: 1200 * p,
      duration: 0.16,
      peak: 0.058 * v,
    });
    this.scheduleTone(ctx, dest, now, {
      type: 'triangle',
      from: 880 * p,
      to: 440 * p,
      duration: 0.24,
      peak: 0.092 * v,
    });
    this.scheduleTone(ctx, dest, now + 0.08, {
      type: 'sine',
      from: 320 * p,
      to: 95 * p,
      duration: 0.34,
      peak: 0.088 * v,
      onClean: onDone,
    });
  }

  private playOriphielTheFinalVerdictCombo(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    [0, 0.145, 0.29].forEach((delay, i) => {
      const t = now + delay;
      this.scheduleNoise(ctx, dest, t, {
        color: 'brown',
        filterType: 'bandpass',
        fromFreq: (1500 + i * 350) * p,
        toFreq: 260 * p,
        q: 1.5,
        duration: 0.18,
        peak: 0.078 * v,
      });
      this.scheduleTone(ctx, dest, t, {
        type: 'sawtooth',
        from: (150 + i * 55) * p,
        to: 38 * p,
        duration: 0.26,
        peak: 0.105 * v,
        filterType: 'lowpass',
        filterFreq: 1250,
        onClean: i === 2 ? onDone : undefined,
      });
    });
  }

  private playOriphielBastionGroundShatter(
    ctx: AudioContext,
    dest: AudioNode,
    p: number,
    v: number,
    onDone: () => void
  ): void {
    const now = ctx.currentTime;
    this.scheduleTone(ctx, dest, now, {
      type: 'sine',
      from: 95 * p,
      to: 24 * p,
      duration: 0.72,
      peak: 0.16 * v,
    });
    this.scheduleTone(ctx, dest, now + 0.01, {
      type: 'sawtooth',
      from: 78 * p,
      to: 20 * p,
      duration: 0.65,
      peak: 0.095 * v,
      filterType: 'lowpass',
      filterFreq: 680,
    });
    this.scheduleNoise(ctx, dest, now, {
      color: 'brown',
      filterType: 'lowpass',
      fromFreq: 1300 * p,
      toFreq: 55,
      duration: 0.78,
      peak: 0.14 * v,
      onClean: onDone,
    });
  }

  // ==========================================
  // FLOOR, OVERWORLD & TAVERN AMBIENT SOUNDSCAPES
  // ==========================================

  /**
   * Feeds real-time Overworld sub-region and proximity cues (water shore, braziers/torches)
   * into the active ambient soundscape so environments react naturally as the player explores.
   */
  public updateEnvironmentContext(ctxInfo: EnvironmentAudioContext): void {
    const session = this.ambientSession;
    if (!session || !session.active) return;

    session.regionId = ctxInfo.regionId ?? session.regionId ?? null;
    session.nearWaterDist = ctxInfo.nearWaterDist;
    session.nearTorchDist = ctxInfo.nearTorchDist;

    const audioCtx = soundManager.getAudioContext();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;

    // Modulate lakeshore water swell gain dynamically as player approaches/leaves water
    if (session.waterLayerGain) {
      const waterDist = ctxInfo.nearWaterDist ?? 9999;
      const inLake = session.regionId === 'whispering_lake';
      const proximity = clamp(1 - waterDist / 380, 0, 1);
      const targetWaterGain = clamp((inLake ? 0.095 : 0) + proximity * 0.24, 0.0001, 0.3);
      try {
        session.waterLayerGain.gain.setTargetAtTime(targetWaterGain, now, 0.35);
      } catch {
        session.waterLayerGain.gain.setValueAtTime(targetWaterGain, now);
      }
    }

    // Shift Overworld wind tone subtly between canopy woods, open quarry, lake, and ruins
    if (session.windFilter && session.biome === 'overworld') {
      const targetFreq =
        session.regionId === 'emerald_woods'
          ? 620
          : session.regionId === 'sunlit_quarry'
            ? 430
            : session.regionId === 'shattered_sanctum'
              ? 340
              : session.regionId === 'whispering_lake'
                ? 520
                : 490;
      if (session.windBaseFreq !== targetFreq) {
        session.windBaseFreq = targetFreq;
        try {
          session.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.6);
        } catch {
          session.windFilter.frequency.setValueAtTime(targetFreq, now);
        }
      }
    }
  }

  /**
   * Starts unique atmospheric ambient soundscapes for Floor 0 (Tavern), Overworld, and Floors 1–10.
   * Uses breathing filtered noise beds + jittered spatial scatter rather than static sine drones.
   */
  public startFloorAmbience(floor: number, biome?: string, forceUnmute = false): void {
    if (forceUnmute) {
      soundManager.setMasterMuted(false);
      soundManager.setMusicMuted(false);
    }
    if (soundManager.isMasterMuted() || soundManager.isMusicMuted()) return;

    const resolvedBiome = (biome || (floor === 0 ? 'tavern' : 'courtyard')).toLowerCase();
    if (
      this.ambientSession &&
      this.ambientSession.active &&
      this.ambientSession.floor === floor &&
      this.ambientSession.biome === resolvedBiome
    ) {
      return;
    }

    // Stop any previous floor ambience immediately before starting the new one
    this.stopFloorAmbience(0.2);

    const ctx = soundManager.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (floor === 0) {
      this.startTavernAmbience(false);
      return;
    }

    const dest = soundManager.getMusicDestination() || this.getDestination();
    if (!dest) return;

    const now = ctx.currentTime;
    const isOverworld = resolvedBiome === 'overworld';
    const sessionGain = ctx.createGain();
    sessionGain.gain.setValueAtTime(0.001, now);
    sessionGain.gain.linearRampToValueAtTime(isOverworld ? 0.088 : 0.082, now + 0.9);
    sessionGain.connect(dest);

    const session: AmbientSession = {
      floor,
      biome: resolvedBiome,
      gain: sessionGain,
      sources: [],
      oscillators: [],
      nodesToDisconnect: [sessionGain],
      musicInterval: null,
      accentInterval: null,
      scatterTimer: null,
      waterLayerGain: null,
      windFilter: null,
      windBaseFreq: 490,
      regionId: isOverworld ? 'crossroads_bastion' : null,
      active: true,
    };
    this.ambientSession = session;

    const cache = this.ensureBufferCache(ctx);
    const isEmber = resolvedBiome === 'ember' || floor === 3;
    const isVoid = resolvedBiome === 'void' || floor === 4;
    const isReliquary = resolvedBiome === 'reliquary' || floor === 7;

    // 1. Subtle warm lowpassed room air / distant wind bed (zero static hiss)
    const airBuf = isEmber ? cache.crackle : isVoid || isReliquary || isOverworld ? cache.brown : cache.pink;
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = airBuf;
    airSrc.loop = true;

    const filterMap: Record<string, { type: BiquadFilterType; freq: number; q: number; lfoRate: number; bedVol: number }> = {
      overworld: { type: 'lowpass', freq: 490, q: 0.45, lfoRate: 0.075, bedVol: 0.19 },
      courtyard: { type: 'lowpass', freq: 380, q: 0.5, lfoRate: 0.08, bedVol: 0.18 },
      catacombs: { type: 'lowpass', freq: 240, q: 0.7, lfoRate: 0.06, bedVol: 0.2 },
      ember: { type: 'lowpass', freq: 340, q: 0.65, lfoRate: 0.11, bedVol: 0.22 },
      void: { type: 'lowpass', freq: 185, q: 0.8, lfoRate: 0.05, bedVol: 0.22 },
      astral: { type: 'lowpass', freq: 420, q: 0.5, lfoRate: 0.07, bedVol: 0.16 },
      hymns: { type: 'lowpass', freq: 310, q: 0.6, lfoRate: 0.065, bedVol: 0.17 },
      reliquary: { type: 'lowpass', freq: 240, q: 0.7, lfoRate: 0.07, bedVol: 0.2 },
      scripture: { type: 'lowpass', freq: 360, q: 0.55, lfoRate: 0.07, bedVol: 0.16 },
      nave: { type: 'lowpass', freq: 410, q: 0.5, lfoRate: 0.065, bedVol: 0.16 },
      wardengate: { type: 'lowpass', freq: 260, q: 0.7, lfoRate: 0.08, bedVol: 0.2 },
    };
    const fSpec = filterMap[resolvedBiome] || filterMap.courtyard;

    const airFilter = ctx.createBiquadFilter();
    airFilter.type = fSpec.type;
    airFilter.frequency.setValueAtTime(fSpec.freq, now);
    airFilter.Q.setValueAtTime(fSpec.q, now);

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(fSpec.bedVol, now);

    // Very gentle slow breeze modulation (no wah-wah pumping)
    const breezeLfo = ctx.createOscillator();
    const breezeDepth = ctx.createGain();
    breezeLfo.frequency.setValueAtTime(fSpec.lfoRate, now);
    breezeDepth.gain.setValueAtTime(fSpec.freq * 0.16, now);
    breezeLfo.connect(breezeDepth);
    breezeDepth.connect(airFilter.frequency);
    breezeLfo.start(now);

    const swellLfo = ctx.createOscillator();
    const swellDepth = ctx.createGain();
    swellLfo.frequency.setValueAtTime(fSpec.lfoRate * 0.58, now);
    swellDepth.gain.setValueAtTime(fSpec.bedVol * 0.18, now);
    swellLfo.connect(swellDepth);
    swellDepth.connect(airGain.gain);
    swellLfo.start(now);

    airSrc.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(sessionGain);
    airSrc.start(now);

    session.windFilter = airFilter;
    session.windBaseFreq = fSpec.freq;
    session.sources.push(airSrc);
    session.oscillators.push(breezeLfo, swellLfo);
    session.nodesToDisconnect.push(
      airSrc,
      airFilter,
      airGain,
      breezeLfo,
      breezeDepth,
      swellLfo,
      swellDepth
    );

    // 2. Overworld calm lakeshore water-lapping swell layer (warm lowpass <= 240 Hz, scales smoothly near Whispering Lake)
    if (isOverworld) {
      const waterSrc = ctx.createBufferSource();
      waterSrc.buffer = cache.brown;
      waterSrc.loop = true;

      const waterFilter = ctx.createBiquadFilter();
      waterFilter.type = 'lowpass';
      waterFilter.frequency.setValueAtTime(240, now);
      waterFilter.Q.setValueAtTime(0.55, now);

      const waterWaveLfo = ctx.createOscillator();
      const waterWaveDepth = ctx.createGain();
      waterWaveLfo.frequency.setValueAtTime(0.16, now);
      waterWaveDepth.gain.setValueAtTime(95, now);
      waterWaveLfo.connect(waterWaveDepth);
      waterWaveDepth.connect(waterFilter.frequency);
      waterWaveLfo.start(now);

      const waterGain = ctx.createGain();
      waterGain.gain.setValueAtTime(0.0001, now);

      waterSrc.connect(waterFilter);
      waterFilter.connect(waterGain);
      waterGain.connect(sessionGain);
      waterSrc.start(now);

      session.waterLayerGain = waterGain;
      session.sources.push(waterSrc);
      session.oscillators.push(waterWaveLfo);
      session.nodesToDisconnect.push(
        waterSrc,
        waterFilter,
        waterWaveLfo,
        waterWaveDepth,
        waterGain
      );
    }

    // 3. Soft sub-level room tone harmonic (barely audible warmth, zero droning buzz)
    const padFreqs: Record<string, number[]> = {
      courtyard: [110.0],
      catacombs: [82.41],
      ember: [73.42],
      void: [55.0],
      astral: [146.83],
      hymns: [130.81],
      reliquary: [82.41],
      scripture: [110.0],
      nave: [164.81],
      wardengate: [73.42],
      overworld: [110.0],
    };
    const chord = padFreqs[resolvedBiome] || [110.0];
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscFilter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      oscFilter.type = 'lowpass';
      oscFilter.frequency.setValueAtTime(220, now);

      const baseAmp = isOverworld ? 0.0018 : 0.0038;
      g.gain.setValueAtTime(baseAmp, now);

      const breathLfo = ctx.createOscillator();
      const breathDepth = ctx.createGain();
      breathLfo.frequency.setValueAtTime(0.055 + idx * 0.025, now);
      breathDepth.gain.setValueAtTime(baseAmp * 0.65, now);
      breathLfo.connect(breathDepth);
      breathDepth.connect(g.gain);
      breathLfo.start(now);

      osc.connect(oscFilter);
      oscFilter.connect(g);
      g.connect(sessionGain);
      osc.start(now);

      session.oscillators.push(osc, breathLfo);
      session.nodesToDisconnect.push(osc, oscFilter, g, breathLfo, breathDepth);
    });

    // 4. Sparse, warm, non-intrusive environmental accents (no piercing 2-3kHz chirps!)
    if (typeof window !== 'undefined') {
      const emitScatterEvent = () => {
        if (!session.active || soundManager.isMasterMuted() || soundManager.isMusicMuted()) return;
        const c = soundManager.ensureContext();
        if (!c || c.state === 'suspended') return;
        const t = c.currentTime + 0.03;
        const pan = randRange(-0.65, 0.65);

        if (resolvedBiome === 'overworld') {
          const region = session.regionId || 'crossroads_bastion';
          const nearWater = (session.nearWaterDist ?? 999) < 260 || region === 'whispering_lake';
          const nearTorch = (session.nearTorchDist ?? 999) < 230;
          const roll = Math.random();

          if (nearWater && roll < 0.52) {
            // Gentle muted lakeshore lap + soft deep water bubble
            this.scheduleNoise(c, sessionGain, t, {
              color: 'pink',
              filterType: 'lowpass',
              fromFreq: randRange(240, 340),
              toFreq: randRange(130, 190),
              q: 0.7,
              duration: randRange(0.85, 1.35),
              attack: 0.3,
              peak: 0.032,
              pan,
            });
            if (Math.random() < 0.4) {
              const plip = randRange(360, 520);
              this.scheduleTone(c, sessionGain, t + randRange(0.18, 0.45), {
                type: 'sine',
                from: plip,
                to: plip * 1.18,
                duration: 0.08,
                peak: 0.009,
                pan: -pan * 0.5,
              });
            }
          } else if (region === 'emerald_woods' || (region === 'crossroads_bastion' && roll < 0.55)) {
            if (Math.random() < 0.32) {
              // Soft distant wood-dove coo / mellow forest note (low-mid, falling gently, never shrill)
              const baseBird = randRange(620, 860);
              for (let i = 0; i < 2; i++) {
                const ct = t + i * randRange(0.16, 0.24);
                const f0 = baseBird * (i === 1 ? 0.92 : 1.0);
                this.scheduleTone(c, sessionGain, ct, {
                  type: 'sine',
                  from: f0,
                  to: f0 * 0.88,
                  duration: randRange(0.11, 0.16),
                  attack: 0.025,
                  peak: 0.009,
                  pan,
                });
              }
            } else {
              // Soft warm canopy leaf sigh
              this.scheduleNoise(c, sessionGain, t, {
                color: 'pink',
                filterType: 'lowpass',
                fromFreq: randRange(760, 1100),
                toFreq: randRange(360, 520),
                q: 0.75,
                duration: randRange(0.65, 1.05),
                attack: 0.25,
                peak: 0.022,
                pan,
              });
            }
          } else if (region === 'sunlit_quarry') {
            // Warm open canyon breeze swell (no resonant whistle or sharp pebble clicks)
            this.scheduleNoise(c, sessionGain, t, {
              color: 'brown',
              filterType: 'lowpass',
              fromFreq: randRange(340, 480),
              toFreq: randRange(180, 260),
              q: 0.9,
              duration: randRange(0.95, 1.45),
              attack: 0.32,
              peak: 0.026,
              pan,
            });
          } else if (region === 'shattered_sanctum') {
            // Soft low-octave crystal resonance
            const chime = pickOne([293.66, 329.63, 392.0, 440.0]);
            this.scheduleTone(c, sessionGain, t, {
              type: 'sine',
              from: chime,
              to: chime * 0.996,
              duration: 1.05,
              attack: 0.09,
              peak: 0.011,
              pan,
            });
          } else if (nearTorch) {
            // Soft hearth brazier log pop
            this.scheduleNoise(c, sessionGain, t, {
              color: 'crackle',
              filterType: 'lowpass',
              fromFreq: randRange(580, 920),
              toFreq: 240,
              q: 0.9,
              duration: 0.32,
              peak: 0.024,
              pan,
            });
          } else {
            // Calm meadow air swell
            this.scheduleNoise(c, sessionGain, t, {
              color: 'brown',
              filterType: 'lowpass',
              fromFreq: randRange(260, 420),
              toFreq: randRange(380, 540),
              q: 0.7,
              duration: randRange(0.9, 1.4),
              attack: 0.35,
              peak: 0.024,
              pan,
            });
          }
        } else if (resolvedBiome === 'catacombs' || floor === 2) {
          // Soft distant cavern droplet (warm mid-range, zero harsh ping)
          const drop = randRange(460, 680);
          this.scheduleTone(c, sessionGain, t, {
            type: 'sine',
            from: drop,
            to: drop * 1.18,
            duration: 0.095,
            peak: 0.012,
            pan,
          });
        } else if (resolvedBiome === 'ember' || floor === 3) {
          this.scheduleNoise(c, sessionGain, t, {
            color: 'crackle',
            filterType: 'lowpass',
            fromFreq: randRange(580, 940),
            toFreq: 260,
            q: 0.9,
            duration: randRange(0.28, 0.48),
            peak: 0.032,
            pan,
          });
        } else if (resolvedBiome === 'astral' || resolvedBiome === 'nave' || floor === 5 || floor === 9) {
          const note = pickOne([293.66, 329.63, 392.0, 440.0]);
          this.scheduleTone(c, sessionGain, t, {
            type: 'sine',
            from: note,
            to: note * 1.002,
            duration: 0.9,
            attack: 0.09,
            peak: 0.011,
            pan,
          });
        } else if (resolvedBiome === 'reliquary' || resolvedBiome === 'hymns' || floor === 6 || floor === 7) {
          const bell = pickOne([196.0, 220.0, 261.63]);
          this.scheduleTone(c, sessionGain, t, {
            type: 'sine',
            from: bell,
            to: bell * 0.994,
            duration: 1.05,
            attack: 0.05,
            peak: 0.014,
            pan,
          });
        } else if (resolvedBiome === 'scripture' || floor === 8) {
          this.scheduleNoise(c, sessionGain, t, {
            color: 'pink',
            filterType: 'lowpass',
            fromFreq: randRange(780, 1200),
            toFreq: 420,
            q: 1.0,
            duration: 0.22,
            attack: 0.05,
            peak: 0.016,
            pan,
          });
        } else {
          this.scheduleNoise(c, sessionGain, t, {
            color: 'brown',
            filterType: 'lowpass',
            fromFreq: randRange(240, 380),
            toFreq: 160,
            q: 0.8,
            duration: 0.8,
            attack: 0.24,
            peak: 0.02,
            pan,
          });
        }
      };

      const scheduleNextScatter = () => {
        if (!session.active) return;
        const baseMs =
          resolvedBiome === 'overworld'
            ? 5200
            : resolvedBiome === 'catacombs' || resolvedBiome === 'ember'
              ? 5600
              : 6800;
        const delayMs = Math.round(baseMs * randRange(0.7, 1.45));
        const timer = setTimeout(() => {
          emitScatterEvent();
          scheduleNextScatter();
        }, delayMs);
        if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
          (timer as unknown as { unref: () => void }).unref();
        }
        session.scatterTimer = timer;
      };
      scheduleNextScatter();
    }
  }

  public stopFloorAmbience(fadeSec = 0.45): void {
    const session = this.ambientSession;
    if (!session) return;
    this.ambientSession = null;
    session.active = false;

    if (session.musicInterval !== null) {
      clearInterval(session.musicInterval);
      session.musicInterval = null;
    }
    if (session.accentInterval !== null) {
      clearInterval(session.accentInterval);
      session.accentInterval = null;
    }
    if (session.scatterTimer !== null) {
      clearTimeout(session.scatterTimer);
      session.scatterTimer = null;
    }

    const cleanupNow = () => {
      for (const src of session.sources) {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }
      for (const osc of session.oscillators) {
        try {
          osc.stop();
        } catch {
          // ignore
        }
      }
      safeDisconnect(session.nodesToDisconnect);
    };

    const ctx = soundManager.getAudioContext();
    if (ctx && fadeSec > 0.02) {
      try {
        const now = ctx.currentTime;
        session.gain.gain.setValueAtTime(session.gain.gain.value || 0.05, now);
        session.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        const timer = setTimeout(cleanupNow, Math.ceil(fadeSec * 1000) + 40);
        if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
          (timer as unknown as { unref: () => void }).unref();
        }
        return;
      } catch {
        // fallback immediate cleanup
      }
    }
    cleanupNow();
  }

  /**
   * Floor 0 Tavern Ambience: cozy low hearth embers & gentle acoustic lute chords (zero static or shrill loop).
   */
  public startTavernAmbience(forceUnmute = false): void {
    if (forceUnmute) {
      soundManager.setMasterMuted(false);
      soundManager.setMusicMuted(false);
    }
    if (soundManager.isMasterMuted() || soundManager.isMusicMuted()) return;
    if (this.ambientSession?.active && this.ambientSession.floor === 0) return;

    this.stopFloorAmbience(0.2);

    const ctx = soundManager.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const dest = soundManager.getMusicDestination() || this.getDestination();
    if (!dest) return;

    const now = ctx.currentTime;
    const ambientGain = ctx.createGain();
    ambientGain.gain.setValueAtTime(0.001, now);
    ambientGain.gain.linearRampToValueAtTime(0.11, now + 0.65);
    ambientGain.connect(dest);

    const session: AmbientSession = {
      floor: 0,
      biome: 'tavern',
      gain: ambientGain,
      sources: [],
      oscillators: [],
      nodesToDisconnect: [ambientGain],
      musicInterval: null,
      accentInterval: null,
      scatterTimer: null,
      active: true,
    };
    this.ambientSession = session;

    const cache = this.ensureBufferCache(ctx);

    // 1. Cozy Low-Passed Fireplace Hearth Embers (soft rumble, zero static hiss)
    const hearthSrc = ctx.createBufferSource();
    hearthSrc.buffer = cache.crackle;
    hearthSrc.loop = true;

    const hearthFilter = ctx.createBiquadFilter();
    hearthFilter.type = 'lowpass';
    hearthFilter.frequency.setValueAtTime(360, now);

    const hearthGain = ctx.createGain();
    hearthGain.gain.setValueAtTime(0.24, now);

    hearthSrc.connect(hearthFilter);
    hearthFilter.connect(hearthGain);
    hearthGain.connect(ambientGain);
    hearthSrc.start(now);

    session.sources.push(hearthSrc);
    session.nodesToDisconnect.push(hearthSrc, hearthFilter, hearthGain);

    // 2. Sparse Warm Wood Log Pops
    if (typeof window !== 'undefined') {
      const scheduleTavernScatter = () => {
        if (!session.active) return;
        const delayMs = Math.round(randRange(4200, 8200));
        const timer = setTimeout(() => {
          if (session.active && !soundManager.isMasterMuted() && !soundManager.isMusicMuted()) {
            const c = soundManager.ensureContext();
            if (c && c.state !== 'suspended') {
              const t = c.currentTime + 0.02;
              this.scheduleNoise(c, ambientGain, t, {
                color: 'crackle',
                filterType: 'lowpass',
                fromFreq: randRange(480, 780),
                toFreq: 220,
                q: 0.9,
                duration: 0.16,
                peak: 0.026,
                pan: -0.28,
              });
            }
          }
          scheduleTavernScatter();
        }, delayMs);
        if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
          (timer as unknown as { unref: () => void }).unref();
        }
        session.scatterTimer = timer;
      };
      scheduleTavernScatter();
    }

    // 3. Gentle Sparse Plucked Acoustic Lute Chords (replaces fatiguing sine vibrato loop)
    this.startTavernMusic(session);
  }

  public startTavernMusic(existingSession?: AmbientSession): void {
    const session = existingSession ?? this.ambientSession;
    if (!session || !session.active || session.musicInterval !== null) return;

    const acousticChords = [
      [146.83, 220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63, 329.63],
      [130.81, 196.0, 246.94, 329.63],
      [196.0, 246.94, 293.66, 392.0],
    ];

    const gentleMotifs = [
      [
        { note: 329.63, dur: 0.95, delay: 0.6 },
        { note: 392.0, dur: 0.85, delay: 1.8 },
        { note: 440.0, dur: 1.35, delay: 2.8 },
        { note: 392.0, dur: 1.2, delay: 4.5 },
      ],
      [
        { note: 349.23, dur: 0.95, delay: 0.7 },
        { note: 329.63, dur: 1.0, delay: 1.9 },
        { note: 293.66, dur: 1.35, delay: 3.1 },
        { note: 329.63, dur: 1.25, delay: 4.7 },
      ],
    ];

    let phraseIdx = 0;
    const playTavernBar = () => {
      if (!session.active || soundManager.isMasterMuted() || soundManager.isMusicMuted()) return;
      const ctx = soundManager.ensureContext();
      if (!ctx || ctx.state === 'suspended') return;
      const now = ctx.currentTime;

      const busFilter = ctx.createBiquadFilter();
      busFilter.type = 'lowpass';
      busFilter.frequency.setValueAtTime(640, now);

      const busGain = ctx.createGain();
      busGain.gain.setValueAtTime(0.036, now);

      const dest = soundManager.getMusicDestination() || this.getDestination() || ctx.destination;
      busFilter.connect(busGain);
      busGain.connect(dest);

      const chord = acousticChords[phraseIdx % acousticChords.length];
      const melody = gentleMotifs[phraseIdx % gentleMotifs.length];
      phraseIdx++;

      // Warm mellow fingerpicked lute arpeggio (no harsh high harmonics)
      chord.forEach((freq, idx) => {
        this.scheduleTone(ctx, busFilter, now + idx * 0.42, {
          type: 'triangle',
          from: freq,
          duration: 1.95,
          attack: 0.025,
          peak: 0.24,
          filterType: 'lowpass',
          filterFreq: 860,
          filterTo: 240,
        });
      });

      // Soft warm acoustic harp/lute top note (no jarring 4.8Hz sine vibrato ringtone)
      melody.forEach((m, mIdx) => {
        this.scheduleTone(ctx, busFilter, now + m.delay, {
          type: 'triangle',
          from: m.note,
          duration: m.dur + 0.45,
          attack: 0.03,
          peak: 0.16,
          filterType: 'lowpass',
          filterFreq: 760,
          filterTo: 220,
          onClean: mIdx === melody.length - 1 ? () => safeDisconnect([busFilter, busGain]) : undefined,
        });
      });
    };

    playTavernBar();
    if (typeof window !== 'undefined') {
      const interval = setInterval(playTavernBar, 8200);
      if (typeof (interval as unknown as { unref?: () => void }).unref === 'function') {
        (interval as unknown as { unref: () => void }).unref();
      }
      session.musicInterval = interval;
    }
  }

  public stopTavernAmbience(): void {
    this.stopFloorAmbience(0.6);
  }
}

export const sfx = new RetroAudioEngine();
export { soundManager };

if (typeof window !== 'undefined') {
  const handleFirstInteraction = () => {
    sfx.unlockAudio();
    soundManager.unlockAudio();
    window.removeEventListener('pointerdown', handleFirstInteraction);
    window.removeEventListener('touchstart', handleFirstInteraction);
    window.removeEventListener('keydown', handleFirstInteraction);
  };
  window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
  window.addEventListener('touchstart', handleFirstInteraction, { passive: true });
  window.addEventListener('keydown', handleFirstInteraction, { passive: true });
}
