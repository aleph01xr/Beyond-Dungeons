import type { BiomeId, EnemyKind, HeroClassId, ProjectileState } from '../shared/types.ts';
import {
  drawEclipseArrowBeamTrailPixel,
  drawPixelArc,
  drawPixelEllipseRing,
  drawPixelPolyline,
  drawSteppedPixelCrescent,
} from './pixelSkillVfx.ts';

export type ParticlePriority = 'low' | 'normal' | 'high' | 'critical';

export type ParticleShape =
  | 'square'
  | 'circle'
  | 'spark'
  | 'star'
  | 'diamond'
  | 'triangle'
  | 'shard'
  | 'ring'
  | 'crescent'
  | 'cross'
  | 'rune'
  | 'hexagon'
  | 'starburst'
  | 'streak'
  | 'smoke'
  | 'flame'
  | 'ember'
  | 'leaf'
  | 'droplet'
  | 'bolt'
  | 'feather'
  | 'crystal'
  | 'dust'
  | 'petal'
  | 'lightning_fork'
  | 'smoke_puff'
  | 'arc_slash'
  | 'glyph_ring'
  | 'splatter';

export type ParticleSubEmitKind = 'spark' | 'droplet' | 'shard' | 'ember' | 'smoke';

export interface CombatParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  secondaryColor?: string;
  size: number;
  bornAt: number;
  maxAgeMs: number;
  gravity?: number;
  friction?: number;
  shape?: ParticleShape;
  glow?: boolean;
  glowBlur?: number;

  // Transforms & Scale Dynamics
  rotation?: number;
  angularVelocity?: number;
  startScale?: number;
  endScale?: number;
  scaleCurve?: 'linear' | 'easeIn' | 'easeOut' | 'pulse';

  // Physics & Advanced Trajectories
  ax?: number;
  ay?: number;
  drag?: number;
  curveDrift?: number;
  wander?: number;
  turbulence?: number;
  turbulenceFreq?: number;

  // Wave, Orbit & Inward Attraction
  waveAmplitude?: number;
  waveFrequency?: number;
  wavePhase?: number;
  orbitCenterX?: number;
  orbitCenterY?: number;
  orbitRadius?: number;
  orbitSpeed?: number;
  orbitAngle?: number;
  orbitEccentricity?: number;
  attractX?: number;
  attractY?: number;
  attractStrength?: number;
  attractMinDist?: number;
  attractSpiralBias?: number;
  spiralSpeed?: number;
  spiralRadius?: number;
  spiralRadialVelocity?: number;
  spiralTangentialVelocity?: number;

  // Expanding & Contracting Ring
  ringRadius?: number;
  ringMaxRadius?: number;
  ringLineWidth?: number;

  // Visual Styling & Lifetimes
  colorMid?: string;
  colorEnd?: string;
  alphaStart?: number;
  alphaEnd?: number;
  fadeInRatio?: number;
  alphaCurve?: 'linear' | 'easeIn' | 'easeOut' | 'pulse';
  blendMode?: GlobalCompositeOperation;
  priority?: ParticlePriority;
  stretchWithVelocity?: boolean;
  stretchFactor?: number;
  pulseRate?: number;
  flicker?: boolean;
  flutterAmplitude?: number;
  flutterFrequency?: number;
  bounceY?: number;
  squashOnBounce?: boolean;
  squashUntil?: number;

  // Motion Ribbon Trails & Sub-Emitters
  trailLength?: number;
  trailWidth?: number;
  trailColor?: string;
  trailPts?: number[];
  subEmitOnBounce?: ParticleSubEmitKind;
  subEmitOnDeath?: ParticleSubEmitKind;
  subEmitCount?: number;
}

export interface ScreenShakeState {
  intensity: number;
  maxIntensity: number;
}

export interface ParticleBudgetConfig {
  maxParticles: number;
  reserveForCritical: number;
  reserveForHigh: number;
}

export const DEFAULT_PARTICLE_BUDGET: ParticleBudgetConfig = {
  maxParticles: 950,
  reserveForCritical: 240,
  reserveForHigh: 150,
};

// Fast hex/color parsing & interpolation helper without per-frame allocations
interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const colorCache = new Map<string, RgbColor>();

function parseRgb(colorStr: string): RgbColor {
  const cached = colorCache.get(colorStr);
  if (cached) return cached;

  let r = 255;
  let g = 255;
  let b = 255;

  if (colorStr.startsWith('#')) {
    const hex = colorStr.slice(1);
    if (hex.length === 3) {
      const pr = parseInt(hex[0] + hex[0], 16);
      const pg = parseInt(hex[1] + hex[1], 16);
      const pb = parseInt(hex[2] + hex[2], 16);
      r = Number.isNaN(pr) ? 255 : pr;
      g = Number.isNaN(pg) ? 255 : pg;
      b = Number.isNaN(pb) ? 255 : pb;
    } else if (hex.length === 6) {
      const pr = parseInt(hex.slice(0, 2), 16);
      const pg = parseInt(hex.slice(2, 4), 16);
      const pb = parseInt(hex.slice(4, 6), 16);
      r = Number.isNaN(pr) ? 255 : pr;
      g = Number.isNaN(pg) ? 255 : pg;
      b = Number.isNaN(pb) ? 255 : pb;
    }
  } else if (colorStr.startsWith('rgb')) {
    const match = colorStr.match(/(\d+),\s*(\d+),\s*(\d+)/);
    if (match) {
      r = parseInt(match[1], 10);
      g = parseInt(match[2], 10);
      b = parseInt(match[3], 10);
    }
  }

  const res: RgbColor = { r, g, b };
  if (colorCache.size < 256) {
    colorCache.set(colorStr, res);
  }
  return res;
}

/**
 * Quantizes 8-bit RGB channels to 4 bits each (16 steps/channel, 4,096 total buckets)
 * so color-interpolated particles share cached offscreen glow sprites across frames
 * instead of allocating a new <canvas> + radial gradient for every RGB step.
 */
export function quantizeGlowRgbKey(r: number, g: number, b: number): number {
  const rq = Math.max(0, Math.min(15, r >> 4));
  const gq = Math.max(0, Math.min(15, g >> 4));
  const bq = Math.max(0, Math.min(15, b >> 4));
  return (rq << 8) | (gq << 4) | bq;
}

// Offscreen radial sprite cache for particle soft glows & projectile halos
// (eliminates per-frame Gaussian shadowBlur & createRadialGradient allocations)
const glowSpriteCache = new Map<number, HTMLCanvasElement>();
const radialSpriteCache = new Map<string, HTMLCanvasElement>();

function getParticleGlowSpriteRgb(r: number, g: number, b: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = quantizeGlowRgbKey(r, g, b);
  let canvas = glowSpriteCache.get(key);
  if (canvas) return canvas;

  if (glowSpriteCache.size >= 256) {
    const firstKey = glowSpriteCache.keys().next().value;
    if (firstKey !== undefined) glowSpriteCache.delete(firstKey);
  }

  const qr = Math.min(255, ((key >> 8) & 0xf) * 16 + 8);
  const qg = Math.min(255, ((key >> 4) & 0xf) * 16 + 8);
  const qb = Math.min(255, (key & 0xf) * 16 + 8);

  canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const gCtx = canvas.getContext('2d');
  if (gCtx) {
    const grad = gCtx.createRadialGradient(16, 16, 1, 16, 16, 16);
    grad.addColorStop(0, `rgba(${qr},${qg},${qb},0.65)`);
    grad.addColorStop(0.45, `rgba(${qr},${qg},${qb},0.26)`);
    grad.addColorStop(1, `rgba(${qr},${qg},${qb},0)`);
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, 32, 32);
  }
  glowSpriteCache.set(key, canvas);
  return canvas;
}

function getParticleGlowSprite(colorStr: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const { r, g, b } = parseRgb(colorStr);
  return getParticleGlowSpriteRgb(r, g, b);
}

function getCachedRadialSprite(
  key: string,
  size: number,
  buildStops: (grad: CanvasGradient) => void
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let canvas = radialSpriteCache.get(key);
  if (canvas) return canvas;

  canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const sCtx = canvas.getContext('2d');
  if (sCtx) {
    const half = size / 2;
    const grad = sCtx.createRadialGradient(half, half, 1, half, half, half);
    buildStops(grad);
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, size, size);
  }
  radialSpriteCache.set(key, canvas);
  return canvas;
}

// =========================================================================
// REUSABLE MOVEMENT FUNCTIONS: SPIRAL, ORBIT & INWARD ATTRACTION
// =========================================================================

export interface SpiralMovementOptions {
  speed?: number;
  radialVelocity?: number;
  tangentialVelocity?: number;
  decayRate?: number;
}

/**
 * Applies logarithmic/Archimedean spiral movement to a particle based on its age
 * and velocity dynamics, modulating trajectory tangentially and radially.
 */
export function applySpiralMovement(
  p: CombatParticle,
  dtSec: number,
  ageMs: number,
  options?: SpiralMovementOptions
): void {
  const speed = options?.speed ?? p.spiralSpeed ?? 2.0;
  const tanVel = options?.tangentialVelocity ?? p.spiralTangentialVelocity ?? 50;
  const radialVel = options?.radialVelocity ?? p.spiralRadialVelocity ?? 0;
  const decay = options?.decayRate ?? 1.0;

  const angle = (p.bornAt * 0.005) + (ageMs * 0.006 * speed);
  const factor = Math.max(0.2, decay);

  // Tangential velocity component creates the swirling curvature
  p.vx += Math.cos(angle) * tanVel * factor * dtSec;
  p.vy += Math.sin(angle) * tanVel * factor * dtSec;

  // Optional radial component pushes outward or pulls inward
  if (radialVel !== 0) {
    p.vx += Math.sin(angle) * radialVel * dtSec;
    p.vy -= Math.cos(angle) * radialVel * dtSec;
  }
}

export interface OrbitMovementOptions {
  centerX?: number;
  centerY?: number;
  radius?: number;
  speed?: number;
  eccentricity?: number;
}

/**
 * Locks a particle into an orbital revolution around a specified center coordinate
 * with configurable angular speed, orbital radius, and horizontal/vertical eccentricity.
 */
export function applyOrbitMovement(
  p: CombatParticle,
  dtSec: number,
  options?: OrbitMovementOptions
): void {
  const cx = options?.centerX ?? p.orbitCenterX;
  const cy = options?.centerY ?? p.orbitCenterY;
  if (cx === undefined || cy === undefined) return;

  const speed = options?.speed ?? p.orbitSpeed ?? 3.0;
  const radius = options?.radius ?? p.orbitRadius ?? 24;
  const eccentricity = options?.eccentricity ?? p.orbitEccentricity ?? 1.0;

  p.orbitAngle = (p.orbitAngle ?? 0) + speed * dtSec;
  p.x = cx + Math.cos(p.orbitAngle) * radius;
  p.y = cy + Math.sin(p.orbitAngle) * radius * eccentricity;
}

export interface InwardAttractionOptions {
  targetX?: number;
  targetY?: number;
  strength?: number;
  minDistance?: number;
  maxDistance?: number;
  spiralBias?: number;
}

/**
 * Pulls a particle inward toward an attractor coordinate with gravitational scaling
 * and optional tangential spiral swirl bias.
 */
export function applyInwardAttraction(
  p: CombatParticle,
  dtSec: number,
  options?: InwardAttractionOptions
): void {
  const tx = options?.targetX ?? p.attractX;
  const ty = options?.targetY ?? p.attractY;
  if (tx === undefined || ty === undefined) return;

  const strength = options?.strength ?? p.attractStrength ?? 160;
  const minDist = options?.minDistance ?? p.attractMinDist ?? 4;
  const maxDist = options?.maxDistance ?? 450;
  const spiralBias = options?.spiralBias ?? p.attractSpiralBias ?? 0;

  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.hypot(dx, dy);

  if (dist > minDist && dist < maxDist) {
    const normX = dx / dist;
    const normY = dy / dist;
    const force = strength * dtSec;

    // Linear gravitational attraction
    p.vx += normX * force;
    p.vy += normY * force;

    // Swirling vortex bias creates an inward spiraling vortex
    if (spiralBias !== 0) {
      p.vx += -normY * force * spiralBias;
      p.vy += normX * force * spiralBias;
    }
  }
}

/**
 * Composite movement orchestrator updating particle positions and velocities
 * by evaluating inward attraction, spiral drift, and orbit revolution.
 */
export function applyParticleMovement(
  p: CombatParticle,
  dtSec: number,
  ageMs: number
): void {
  // 1. Inward Attraction
  if (p.attractX !== undefined && p.attractY !== undefined && p.attractStrength) {
    applyInwardAttraction(p, dtSec);
  }

  // 2. Spiral Motion
  if (p.spiralSpeed) {
    applySpiralMovement(p, dtSec, ageMs);
  }

  // 3. Orbit Revolution vs Standard Linear Translation
  if (p.orbitCenterX !== undefined && p.orbitCenterY !== undefined && p.orbitSpeed) {
    applyOrbitMovement(p, dtSec);
  } else {
    p.x += p.vx * dtSec;
    p.y += p.vy * dtSec;
  }
}

// =========================================================================
// REUSABLE PROCEDURAL PARTICLE SHAPE DRAWING FUNCTIONS
// =========================================================================

export function drawDiamondShape(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(Math.round(s * 0.75), 0);
  ctx.lineTo(0, s);
  ctx.lineTo(-Math.round(s * 0.75), 0);
  ctx.closePath();
  ctx.fill();
}

export function drawTriangleShape(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(-Math.round(s * 0.6), -Math.round(s * 0.5));
  ctx.lineTo(-Math.round(s * 0.6), Math.round(s * 0.5));
  ctx.closePath();
  ctx.fill();
}

export function drawShardShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  ctx.beginPath();
  ctx.moveTo(0, -Math.round(s * 1.3));
  ctx.lineTo(Math.round(s * 0.6), -Math.round(s * 0.2));
  ctx.lineTo(Math.round(s * 0.3), Math.round(s * 1.1));
  ctx.lineTo(-Math.round(s * 0.4), Math.round(s * 0.8));
  ctx.lineTo(-Math.round(s * 0.5), -Math.round(s * 0.3));
  ctx.closePath();
  ctx.fill();
  if (secondaryColor) {
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -Math.round(s * 1.1));
    ctx.lineTo(Math.round(s * 0.2), Math.round(s * 0.8));
    ctx.stroke();
  }
}

export function drawRingShape(
  ctx: CanvasRenderingContext2D,
  radius: number,
  drawColor: string,
  lineWidth?: number
): void {
  ctx.strokeStyle = drawColor;
  ctx.lineWidth = lineWidth || 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
}

export function drawCrescentShape(ctx: CanvasRenderingContext2D, s: number): void {
  const step = s >= 4 ? 2 : 1;
  const cr = Math.max(3, Math.round(s));
  for (let dy = -cr; dy <= cr; dy += step) {
    for (let dx = -cr; dx <= cr; dx += step) {
      const px = dx + step * 0.5;
      const py = dy + step * 0.5;
      const dOuter = Math.hypot(px, py);
      const dInner = Math.hypot(px + cr * 0.28, py);
      if (dOuter <= cr && dInner >= cr * 0.78 && px > Math.abs(py) * 0.35) {
        ctx.fillRect(dx, dy, step, step);
      }
    }
  }
}

export function drawCrossShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  ctx.fillRect(-0.5, -Math.round(s * 1.3), 1.5, Math.round(s * 2.6));
  ctx.fillRect(-Math.round(s * 0.8), -0.5, Math.round(s * 1.6), 1.5);
  ctx.fillStyle = secondaryColor || '#FFFFFF';
  ctx.fillRect(-1, -1, 2, 2);
}

export function drawRuneShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  bornAt: number
): void {
  const variant = Math.floor(Math.abs(bornAt)) % 3;
  ctx.lineWidth = 1;
  if (variant === 0) {
    // Occult Eye glyph
    ctx.strokeRect(-Math.round(s * 0.5), -Math.round(s * 0.5), s, s);
    ctx.fillRect(-Math.round(s * 0.7), 0, Math.round(s * 1.4), 1);
    ctx.fillRect(-0.5, -0.5, 1.5, 1.5);
  } else if (variant === 1) {
    // Arcane Trident glyph
    ctx.fillRect(-0.5, -s, 1.5, s * 2);
    ctx.fillRect(-Math.round(s * 0.6), -Math.round(s * 0.5), Math.round(s * 1.2), 1);
    ctx.fillRect(-Math.round(s * 0.6), -s, 1, Math.round(s * 0.5));
    ctx.fillRect(Math.round(s * 0.6), -s, 1, Math.round(s * 0.5));
  } else {
    // Delta Ward glyph
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(Math.round(s * 0.7), Math.round(s * 0.7));
    ctx.lineTo(-Math.round(s * 0.7), Math.round(s * 0.7));
    ctx.closePath();
    ctx.stroke();
    ctx.fillRect(-Math.round(s * 0.4), 0, Math.round(s * 0.8), 1);
  }
}

export function drawHexagonShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const ha = (k * Math.PI) / 3;
    const hx = Math.round(Math.cos(ha) * s);
    const hy = Math.round(Math.sin(ha) * s);
    if (k === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
  ctx.fill();
  if (secondaryColor) {
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function drawStarburstShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  // Cardinal beams
  ctx.fillRect(-Math.round(s * 1.8), -0.5, Math.round(s * 3.6), 1.2);
  ctx.fillRect(-0.5, -Math.round(s * 1.8), 1.2, Math.round(s * 3.6));
  // Diagonal beams
  ctx.save();
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-Math.round(s * 1.0), -0.5, Math.round(s * 2.0), 1.2);
  ctx.fillRect(-0.5, -Math.round(s * 1.0), 1.2, Math.round(s * 2.0));
  ctx.restore();
  // Center core
  ctx.fillStyle = secondaryColor || '#FFFFFF';
  ctx.fillRect(-1, -1, 3, 3);
}

export function drawStreakShape(ctx: CanvasRenderingContext2D, curSize: number): void {
  const len = Math.max(3, Math.round(curSize * 2.5));
  ctx.fillRect(-len, -0.5, len * 2, 1.4);
}

export function drawSmokeShape(ctx: CanvasRenderingContext2D, curSize: number): void {
  const r = Math.max(1, Math.round(curSize * 0.7));
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(-Math.round(r * 0.45), -Math.round(r * 0.35), Math.round(r * 0.75), 0, Math.PI * 2);
  ctx.arc(Math.round(r * 0.4), -Math.round(r * 0.4), Math.round(r * 0.65), 0, Math.PI * 2);
  ctx.fill();
}

export function drawFlameShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  now: number,
  bornAt: number,
  secondaryColor?: string
): void {
  const flickerY = Math.sin(now * 0.03 + bornAt) * (s * 0.25);
  ctx.beginPath();
  ctx.moveTo(-Math.round(s * 0.6), Math.round(s * 0.6));
  ctx.quadraticCurveTo(-Math.round(s * 0.7), -Math.round(s * 0.4), 0, -Math.round(s * 1.3) + flickerY);
  ctx.quadraticCurveTo(Math.round(s * 0.7), -Math.round(s * 0.4), Math.round(s * 0.6), Math.round(s * 0.6));
  ctx.closePath();
  ctx.fill();
  // Inner hot core
  ctx.fillStyle = secondaryColor || '#FEF08A';
  ctx.beginPath();
  ctx.moveTo(-Math.round(s * 0.3), Math.round(s * 0.5));
  ctx.quadraticCurveTo(-Math.round(s * 0.35), 0, 0, -Math.round(s * 0.7) + flickerY * 0.5);
  ctx.quadraticCurveTo(Math.round(s * 0.35), 0, Math.round(s * 0.3), Math.round(s * 0.5));
  ctx.closePath();
  ctx.fill();
}

export function drawEmberShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  now: number,
  bornAt: number,
  secondaryColor?: string
): void {
  const pulse = 0.85 + 0.25 * Math.sin(now * 0.035 + bornAt);
  const r = Math.max(1, s * 0.8 * pulse);
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.45);
  ctx.quadraticCurveTo(r * 0.9, -r * 0.2, 0, r);
  ctx.quadraticCurveTo(-r * 0.9, -r * 0.2, 0, -r * 1.45);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = secondaryColor || '#FEF08A';
  ctx.fillRect(-0.7, -0.7, 1.4, 1.4);
}

export function drawLeafShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const l = Math.max(2, s * 1.3);
  const w = Math.max(1, s * 0.68);
  ctx.beginPath();
  ctx.moveTo(-l, 0);
  ctx.quadraticCurveTo(0, -w, l, 0);
  ctx.quadraticCurveTo(0, w, -l, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = secondaryColor || 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-l * 0.75, 0);
  ctx.lineTo(l * 0.75, 0);
  ctx.stroke();
}

export function drawDropletShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const r = Math.max(1.2, s * 0.85);
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.5);
  ctx.quadraticCurveTo(r * 1.1, r * 0.2, 0, r * 1.1);
  ctx.quadraticCurveTo(-r * 1.1, r * 0.2, 0, -r * 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = secondaryColor || 'rgba(255,255,255,0.55)';
  ctx.fillRect(-0.5, -r * 0.2, 1, Math.max(1, r * 0.55));
}

export function drawBoltShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  drawColor: string,
  secondaryColor?: string
): void {
  const h = Math.max(2.5, s * 1.45);
  const w = Math.max(1.5, s * 0.75);
  ctx.strokeStyle = drawColor;
  ctx.lineWidth = Math.max(1.3, s * 0.45);
  ctx.beginPath();
  ctx.moveTo(-w * 0.4, -h);
  ctx.lineTo(w * 0.7, -h * 0.15);
  ctx.lineTo(-w * 0.45, h * 0.12);
  ctx.lineTo(w * 0.55, h);
  ctx.stroke();
  ctx.strokeStyle = secondaryColor || '#FFFFFF';
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

export function drawFeatherShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const l = Math.max(2.5, s * 1.5);
  const w = Math.max(1.2, s * 0.55);
  ctx.beginPath();
  ctx.moveTo(-l, 0);
  ctx.quadraticCurveTo(-l * 0.1, -w, l, -w * 0.15);
  ctx.lineTo(l * 0.6, 0);
  ctx.lineTo(l * 0.95, w * 0.25);
  ctx.quadraticCurveTo(-l * 0.1, w, -l, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = secondaryColor || '#FFFFFF';
  ctx.fillRect(-l * 0.9, -0.4, l * 1.6, 0.8);
}

export function drawCrystalShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const h = Math.max(2, s * 1.35);
  const w = Math.max(1.4, s * 0.8);
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.lineTo(w, -h * 0.28);
  ctx.lineTo(w * 0.68, h * 0.82);
  ctx.lineTo(0, h);
  ctx.lineTo(-w * 0.68, h * 0.82);
  ctx.lineTo(-w, -h * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = secondaryColor || 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.85);
  ctx.lineTo(w * 0.55, -h * 0.2);
  ctx.lineTo(0, h * 0.35);
  ctx.lineTo(-w * 0.25, -h * 0.2);
  ctx.closePath();
  ctx.fill();
}

export function drawDustShape(ctx: CanvasRenderingContext2D, curSize: number): void {
  const r = Math.max(1, curSize * 0.62);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(r * 0.65, r * 0.2, r * 0.72, 0, Math.PI * 2);
  ctx.arc(-r * 0.6, r * 0.15, r * 0.68, 0, Math.PI * 2);
  ctx.fill();
}

export function drawPetalShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const l = Math.max(2, s * 1.25);
  const w = Math.max(1.2, s * 0.75);
  ctx.beginPath();
  ctx.moveTo(0, -l);
  ctx.quadraticCurveTo(w * 1.15, -l * 0.15, 0, l * 0.75);
  ctx.quadraticCurveTo(-w * 1.15, -l * 0.15, 0, -l);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = secondaryColor || 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.moveTo(0, -l * 0.8);
  ctx.quadraticCurveTo(w * 0.45, -l * 0.2, 0, l * 0.2);
  ctx.quadraticCurveTo(-w * 0.45, -l * 0.2, 0, -l * 0.8);
  ctx.closePath();
  ctx.fill();
}

export function drawLightningForkShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  drawColor: string,
  secondaryColor?: string
): void {
  const h = Math.max(3, s * 1.7);
  const w = Math.max(1.8, s * 0.95);
  ctx.strokeStyle = drawColor;
  ctx.lineWidth = Math.max(1.5, s * 0.48);
  ctx.beginPath();
  ctx.moveTo(-w * 0.35, -h);
  ctx.lineTo(w * 0.55, -h * 0.25);
  ctx.lineTo(-w * 0.45, h * 0.1);
  ctx.lineTo(w * 0.4, h);
  // Fork branch
  ctx.moveTo(w * 0.55, -h * 0.25);
  ctx.lineTo(w * 1.15, h * 0.18);
  ctx.stroke();

  ctx.strokeStyle = secondaryColor || '#FFFFFF';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-w * 0.35, -h);
  ctx.lineTo(w * 0.55, -h * 0.25);
  ctx.lineTo(-w * 0.45, h * 0.1);
  ctx.lineTo(w * 0.4, h);
  ctx.stroke();
}

export function drawSmokePuffShape(
  ctx: CanvasRenderingContext2D,
  curSize: number,
  secondaryColor?: string
): void {
  const r = Math.max(1.4, curSize * 0.78);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(-r * 0.55, r * 0.18, r * 0.72, 0, Math.PI * 2);
  ctx.arc(r * 0.58, r * 0.12, r * 0.68, 0, Math.PI * 2);
  ctx.arc(0, -r * 0.45, r * 0.74, 0, Math.PI * 2);
  ctx.fill();
  if (secondaryColor) {
    ctx.fillStyle = secondaryColor;
    ctx.beginPath();
    ctx.arc(-r * 0.18, -r * 0.48, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawArcSlashShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const r = Math.max(3, s * 1.6);
  ctx.beginPath();
  ctx.moveTo(-r * 0.85, -r * 0.55);
  ctx.quadraticCurveTo(r * 0.65, -r * 0.15, r * 0.9, r * 0.55);
  ctx.quadraticCurveTo(r * 0.18, -r * 0.05, -r * 0.85, -r * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = secondaryColor || '#FFFFFF';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-r * 0.65, -r * 0.42);
  ctx.quadraticCurveTo(r * 0.45, -r * 0.1, r * 0.75, r * 0.42);
  ctx.stroke();
}

export function drawGlyphRingShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  drawColor: string,
  secondaryColor?: string
): void {
  const r = Math.max(2.5, s * 1.3);
  ctx.strokeStyle = drawColor;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0.2, Math.PI * 0.88);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI + 0.2, Math.PI * 1.88);
  ctx.stroke();
  ctx.fillStyle = secondaryColor || '#FFFFFF';
  ctx.fillRect(-1, -r - 1, 2, 2);
  ctx.fillRect(-1, r - 1, 2, 2);
}

export function drawSplatterShape(
  ctx: CanvasRenderingContext2D,
  s: number,
  secondaryColor?: string
): void {
  const r = Math.max(1.2, s * 0.65);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(r * 1.1, -r * 0.4, r * 0.48, 0, Math.PI * 2);
  ctx.arc(-r * 0.95, r * 0.65, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  if (secondaryColor) {
    ctx.fillStyle = secondaryColor;
    ctx.fillRect(-0.5, -0.5, 1.2, 1.2);
  }
}

/**
 * Procedurally draws pixel-art shapes on Canvas with sub-pixel precision,
 * custom strokes, secondary accents, and life-cycle scaling.
 */
export function drawParticleShape(
  ctx: CanvasRenderingContext2D,
  shape: ParticleShape,
  curSize: number,
  drawColor: string,
  p: CombatParticle,
  now: number
): void {
  const s = Math.max(1, Math.round(curSize));

  switch (shape) {
    case 'square':
      ctx.fillRect(-Math.floor(s / 2), -Math.floor(s / 2), s, s);
      break;
    case 'circle':
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(0.5, curSize), 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'spark':
      ctx.fillRect(-s, -0.5, s * 2, 1.2);
      break;
    case 'star':
      ctx.fillRect(-s, 0, s * 2, 1);
      ctx.fillRect(0, -s, 1, s * 2);
      break;
    case 'diamond':
      drawDiamondShape(ctx, s);
      break;
    case 'triangle':
      drawTriangleShape(ctx, s);
      break;
    case 'shard':
      drawShardShape(ctx, s, p.secondaryColor);
      break;
    case 'ring': {
      const r = Math.max(1, Math.round(p.ringRadius !== undefined ? p.ringRadius : curSize));
      drawRingShape(ctx, r, drawColor, p.ringLineWidth);
      break;
    }
    case 'crescent':
      drawCrescentShape(ctx, s);
      break;
    case 'cross':
      drawCrossShape(ctx, s, p.secondaryColor);
      break;
    case 'rune':
      drawRuneShape(ctx, s, p.bornAt);
      break;
    case 'hexagon':
      drawHexagonShape(ctx, s, p.secondaryColor);
      break;
    case 'starburst':
      drawStarburstShape(ctx, s, p.secondaryColor);
      break;
    case 'streak':
      drawStreakShape(ctx, curSize);
      break;
    case 'smoke':
      drawSmokeShape(ctx, curSize);
      break;
    case 'flame':
      drawFlameShape(ctx, s, now, p.bornAt, p.secondaryColor);
      break;
    case 'ember':
      drawEmberShape(ctx, s, now, p.bornAt, p.secondaryColor);
      break;
    case 'leaf':
      drawLeafShape(ctx, s, p.secondaryColor);
      break;
    case 'droplet':
      drawDropletShape(ctx, s, p.secondaryColor);
      break;
    case 'bolt':
      drawBoltShape(ctx, s, drawColor, p.secondaryColor);
      break;
    case 'feather':
      drawFeatherShape(ctx, s, p.secondaryColor);
      break;
    case 'crystal':
      drawCrystalShape(ctx, s, p.secondaryColor);
      break;
    case 'dust':
      drawDustShape(ctx, curSize);
      break;
    case 'petal':
      drawPetalShape(ctx, s, p.secondaryColor);
      break;
    case 'lightning_fork':
      drawLightningForkShape(ctx, s, drawColor, p.secondaryColor);
      break;
    case 'smoke_puff':
      drawSmokePuffShape(ctx, curSize, p.secondaryColor);
      break;
    case 'arc_slash':
      drawArcSlashShape(ctx, s, p.secondaryColor);
      break;
    case 'glyph_ring':
      drawGlyphRingShape(ctx, s, drawColor, p.secondaryColor);
      break;
    case 'splatter':
      drawSplatterShape(ctx, s, p.secondaryColor);
      break;
    default:
      ctx.fillRect(-Math.floor(s / 2), -Math.floor(s / 2), s, s);
      break;
  }
}

/**
 * Creates and updates combat particles with object pooling, priority budgets,
 * smooth animation curves, and high performance canvas rendering.
 */
export class ParticleManager {
  private particles: CombatParticle[] = [];
  private pool: CombatParticle[] = [];
  private budget: ParticleBudgetConfig;
  private projectileLastSpawn = new Map<string, number>();
  private armamentMoteLastSpawn = new Map<string, number>();
  private biomeLastSpawn = 0;
  private torchLastSpawn = new Map<string, number>();
  private footstepLastSpawn = new Map<string, number>();
  private statusMoteLastSpawn = new Map<string, number>();

  constructor(budgetConfig: Partial<ParticleBudgetConfig> = {}) {
    this.budget = {
      ...DEFAULT_PARTICLE_BUDGET,
      ...budgetConfig,
    };
  }

  public get count(): number {
    return this.particles.length;
  }

  public get poolSize(): number {
    return this.pool.length;
  }

  public setBudget(newBudget: Partial<ParticleBudgetConfig>): void {
    this.budget = { ...this.budget, ...newBudget };
  }

  public clear(): void {
    while (this.particles.length > 0) {
      const p = this.particles.pop();
      if (p) this.recycleParticle(p);
    }
    this.projectileLastSpawn.clear();
    this.armamentMoteLastSpawn.clear();
    this.biomeLastSpawn = 0;
    this.torchLastSpawn.clear();
    this.footstepLastSpawn.clear();
    this.statusMoteLastSpawn.clear();
  }

  private recycleParticle(p: CombatParticle): void {
    if (p.trailPts) {
      p.trailPts.length = 0;
    }
    p.subEmitOnBounce = undefined;
    p.subEmitOnDeath = undefined;
    p.subEmitCount = undefined;
    p.squashUntil = undefined;
    if (this.pool.length < this.budget.maxParticles + 120) {
      this.pool.push(p);
    }
  }

  /**
   * Acquire a particle from the pool or allocate one, respecting priority budgets.
   * If budget is exceeded, skips lower priority particles or reclaims the oldest low-priority particle.
   */
  private acquireParticle(props: CombatParticle): boolean {
    const priority = props.priority || 'normal';
    const currentCount = this.particles.length;
    const max = this.budget.maxParticles;

    // Check budget availability based on priority
    if (priority === 'low' && currentCount >= max - this.budget.reserveForHigh) {
      return false;
    }
    if (priority === 'normal' && currentCount >= max - this.budget.reserveForCritical) {
      // O(1) swap-and-pop reclaim of a low-priority particle
      let reclaimed = false;
      for (let i = 0; i < currentCount; i++) {
        if (this.particles[i].priority === 'low') {
          const removed = this.particles[i];
          const lastIdx = this.particles.length - 1;
          if (i !== lastIdx) this.particles[i] = this.particles[lastIdx];
          this.particles.pop();
          this.recycleParticle(removed);
          reclaimed = true;
          break;
        }
      }
      if (!reclaimed && currentCount >= max - this.budget.reserveForCritical) {
        return false;
      }
    }
    if (priority === 'high' && currentCount >= max) {
      // O(1) swap-and-pop reclaim low or normal priority particle
      for (let i = 0; i < currentCount; i++) {
        const pPrio = this.particles[i].priority;
        if (pPrio === 'low' || pPrio === 'normal') {
          const removed = this.particles[i];
          const lastIdx = this.particles.length - 1;
          if (i !== lastIdx) this.particles[i] = this.particles[lastIdx];
          this.particles.pop();
          this.recycleParticle(removed);
          break;
        }
      }
      if (this.particles.length >= max) {
        return false;
      }
    }
    if (priority === 'critical' && currentCount >= max + 50) {
      // O(1) swap-and-pop reclaim any non-critical particle
      for (let i = 0; i < currentCount; i++) {
        if (this.particles[i].priority !== 'critical') {
          const removed = this.particles[i];
          const lastIdx = this.particles.length - 1;
          if (i !== lastIdx) this.particles[i] = this.particles[lastIdx];
          this.particles.pop();
          this.recycleParticle(removed);
          break;
        }
      }
    }

    let p = this.pool.pop();
    if (!p) {
      p = { ...props };
    } else {
      p.x = props.x;
      p.y = props.y;
      p.vx = props.vx;
      p.vy = props.vy;
      p.color = props.color;
      p.secondaryColor = props.secondaryColor;
      p.size = props.size;
      p.bornAt = props.bornAt;
      p.maxAgeMs = props.maxAgeMs;
      p.gravity = props.gravity;
      p.friction = props.friction;
      p.shape = props.shape;
      p.glow = props.glow;
      p.glowBlur = props.glowBlur;

      p.rotation = props.rotation;
      p.angularVelocity = props.angularVelocity;
      p.startScale = props.startScale;
      p.endScale = props.endScale;
      p.scaleCurve = props.scaleCurve;

      p.ax = props.ax;
      p.ay = props.ay;
      p.drag = props.drag;
      p.curveDrift = props.curveDrift;
      p.wander = props.wander;
      p.turbulence = props.turbulence;
      p.turbulenceFreq = props.turbulenceFreq;

      p.waveAmplitude = props.waveAmplitude;
      p.waveFrequency = props.waveFrequency;
      p.wavePhase = props.wavePhase;
      p.orbitCenterX = props.orbitCenterX;
      p.orbitCenterY = props.orbitCenterY;
      p.orbitRadius = props.orbitRadius;
      p.orbitSpeed = props.orbitSpeed;
      p.orbitAngle = props.orbitAngle;
      p.orbitEccentricity = props.orbitEccentricity;
      p.attractX = props.attractX;
      p.attractY = props.attractY;
      p.attractStrength = props.attractStrength;
      p.attractMinDist = props.attractMinDist;
      p.attractSpiralBias = props.attractSpiralBias;
      p.spiralSpeed = props.spiralSpeed;
      p.spiralRadius = props.spiralRadius;
      p.spiralRadialVelocity = props.spiralRadialVelocity;
      p.spiralTangentialVelocity = props.spiralTangentialVelocity;

      p.ringRadius = props.ringRadius;
      p.ringMaxRadius = props.ringMaxRadius;
      p.ringLineWidth = props.ringLineWidth;

      p.colorMid = props.colorMid;
      p.colorEnd = props.colorEnd;
      p.alphaStart = props.alphaStart;
      p.alphaEnd = props.alphaEnd;
      p.fadeInRatio = props.fadeInRatio;
      p.alphaCurve = props.alphaCurve;
      p.blendMode = props.blendMode;
      p.priority = props.priority;
      p.stretchWithVelocity = props.stretchWithVelocity;
      p.stretchFactor = props.stretchFactor;
      p.pulseRate = props.pulseRate;
      p.flicker = props.flicker;
      p.flutterAmplitude = props.flutterAmplitude;
      p.flutterFrequency = props.flutterFrequency;
      p.bounceY = props.bounceY;
      p.squashOnBounce = props.squashOnBounce;
      p.squashUntil = undefined;

      p.trailLength = props.trailLength;
      p.trailWidth = props.trailWidth;
      p.trailColor = props.trailColor;
      if (p.trailPts) p.trailPts.length = 0;
      p.subEmitOnBounce = props.subEmitOnBounce;
      p.subEmitOnDeath = props.subEmitOnDeath;
      p.subEmitCount = props.subEmitCount;
    }

    this.particles.push(p);
    return true;
  }

  /**
   * Applies logarithmic/Archimedean spiral movement to a particle based on its age
   * and velocity dynamics, modulating trajectory tangentially and radially.
   */
  public applySpiralMovement(
    p: CombatParticle,
    dtSec: number,
    ageMs: number,
    options?: SpiralMovementOptions
  ): void {
    applySpiralMovement(p, dtSec, ageMs, options);
  }

  /**
   * Locks a particle into an orbital revolution around a specified center coordinate
   * with configurable angular speed, orbital radius, and horizontal/vertical eccentricity.
   */
  public applyOrbitMovement(
    p: CombatParticle,
    dtSec: number,
    options?: OrbitMovementOptions
  ): void {
    applyOrbitMovement(p, dtSec, options);
  }

  /**
   * Pulls a particle inward toward an attractor coordinate with gravitational scaling
   * and optional tangential spiral swirl bias.
   */
  public applyInwardAttraction(
    p: CombatParticle,
    dtSec: number,
    options?: InwardAttractionOptions
  ): void {
    applyInwardAttraction(p, dtSec, options);
  }

  /**
   * Composite movement orchestrator updating particle positions and velocities
   * by evaluating inward attraction, spiral drift, and orbit revolution.
   */
  public applyParticleMovement(
    p: CombatParticle,
    dtSec: number,
    ageMs: number
  ): void {
    applyParticleMovement(p, dtSec, ageMs);
  }

  /**
   * Procedurally draws pixel-art shapes on Canvas with sub-pixel precision,
   * custom strokes, secondary accents, and life-cycle scaling.
   */
  public drawParticleShape(
    ctx: CanvasRenderingContext2D,
    shape: ParticleShape,
    curSize: number,
    drawColor: string,
    p: CombatParticle,
    now: number = performance.now()
  ): void {
    drawParticleShape(ctx, shape, curSize, drawColor, p, now);
  }

  public spawnHitSparks(
    x: number,
    y: number,
    color: string,
    count: number = 8,
    now: number = performance.now(),
    isCrit: boolean = false
  ): void {
    const sparkCount = isCrit ? count * 2 : count;
    const priority: ParticlePriority = isCrit ? 'critical' : 'high';

    if (isCrit) {
      // Impact starburst flash at hit point
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#FFFFFF',
        secondaryColor: '#FEF08A',
        size: 4,
        bornAt: now,
        maxAgeMs: 200,
        shape: 'starburst',
        glow: true,
        glowBlur: 6,
        priority: 'critical',
      });

      // Small kinetic impact ring
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#FDE047',
        size: 3,
        ringRadius: 2,
        ringMaxRadius: 18,
        ringLineWidth: 1.5,
        bornAt: now,
        maxAgeMs: 180,
        shape: 'ring',
        glow: true,
        priority: 'critical',
      });
    }

    for (let i = 0; i < sparkCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (isCrit ? 110 : 65) + Math.random() * (isCrit ? 180 : 110);
      const shape: ParticleShape = isCrit
        ? (i % 3 === 0 ? 'cross' : i % 3 === 1 ? 'streak' : 'diamond')
        : (i % 2 === 0 ? 'spark' : 'triangle');

      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: isCrit ? '#FEF08A' : color,
        secondaryColor: isCrit ? '#F59E0B' : '#FFFFFF',
        colorEnd: isCrit ? '#EA580C' : undefined,
        size: isCrit ? 2.5 + Math.random() * 2 : 1.5 + Math.random() * 1.5,
        startScale: 1.2,
        endScale: 0.3,
        bornAt: now,
        maxAgeMs: (isCrit ? 450 : 300) + Math.random() * 200,
        gravity: 120,
        friction: 0.92,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: (Math.random() - 0.5) * 12,
        stretchWithVelocity: isCrit && shape === 'streak',
        stretchFactor: 0.006,
        shape,
        glow: isCrit,
        glowBlur: isCrit ? 5 : 0,
        priority,
      });
    }
  }

  public spawnEnemyDeathBurst(
    x: number,
    y: number,
    kind: EnemyKind,
    now: number = performance.now()
  ): void {
    let baseColor = '#4ADE80';
    let secondaryColor = '#86EFAC';
    let particleCount = 18;
    const isBoss = kind === 'boss';
    const priority: ParticlePriority = isBoss ? 'critical' : 'high';

    if (isBoss) {
      // Catastrophic boss death shockwave ring & starburst
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#FDE047',
        size: 5,
        ringRadius: 4,
        ringMaxRadius: 56,
        ringLineWidth: 3,
        bornAt: now,
        maxAgeMs: 450,
        shape: 'ring',
        glow: true,
        glowBlur: 8,
        priority: 'critical',
      });

      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#FFFFFF',
        secondaryColor: '#EF4444',
        size: 7,
        bornAt: now,
        maxAgeMs: 320,
        shape: 'starburst',
        glow: true,
        glowBlur: 8,
        priority: 'critical',
      });
    }

    if (kind === 'slime') {
      baseColor = '#22C55E';
      secondaryColor = '#86EFAC';
      particleCount = 20;
    } else if (kind === 'goblin') {
      baseColor = '#65A30D';
      secondaryColor = '#CA8A04';
      particleCount = 18;
    } else if (kind === 'skeleton') {
      baseColor = '#E2E8F0';
      secondaryColor = '#38BDF8';
      particleCount = 22;
    } else if (kind === 'cultist') {
      baseColor = '#7E22CE';
      secondaryColor = '#C084FC';
      particleCount = 24;
    } else if (kind === 'knight') {
      baseColor = '#64748B';
      secondaryColor = '#F59E0B';
      particleCount = 26;
    } else if (kind === 'boss') {
      baseColor = '#EF4444';
      secondaryColor = '#FDE047';
      particleCount = 48;
    }

    for (let i = 0; i < particleCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * (isBoss ? 240 : 150);

      let shape: ParticleShape = 'square';
      if (kind === 'slime') {
        shape = i % 3 === 0 ? 'droplet' : i % 3 === 1 ? 'smoke' : 'ring';
      } else if (kind === 'goblin') {
        shape = i % 3 === 0 ? 'triangle' : i % 3 === 1 ? 'dust' : 'spark';
      } else if (kind === 'skeleton') {
        shape = i % 3 === 0 ? 'shard' : i % 3 === 1 ? 'crystal' : 'dust';
      } else if (kind === 'cultist') {
        shape = i % 3 === 0 ? 'rune' : i % 3 === 1 ? 'crescent' : 'starburst';
      } else if (kind === 'knight') {
        shape = i % 3 === 0 ? 'hexagon' : i % 3 === 1 ? 'ember' : 'streak';
      } else if (kind === 'boss') {
        shape = i % 5 === 0 ? 'ember' : i % 5 === 1 ? 'starburst' : i % 5 === 2 ? 'rune' : i % 5 === 3 ? 'crystal' : 'streak';
      }

      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 12,
        y: y + (Math.random() - 0.5) * 12,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 25,
        color: i % 2 === 0 ? baseColor : secondaryColor,
        secondaryColor: '#FFFFFF',
        colorEnd: isBoss ? '#991B1B' : kind === 'slime' ? '#064E3B' : undefined,
        size: 2 + Math.random() * 2.5,
        startScale: 1.0,
        endScale: 0.2,
        bornAt: now,
        maxAgeMs: 400 + Math.random() * 350,
        gravity: kind === 'slime' ? 110 : 165,
        bounceY: kind === 'slime' || kind === 'skeleton' || kind === 'knight' ? y + 12 : undefined,
        friction: 0.91,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: (Math.random() - 0.5) * 8,
        shape,
        glow: isBoss || kind === 'cultist',
        priority,
      });
    }
  }

  public spawnPortalWisps(
    px: number,
    py: number,
    active: boolean,
    now: number
  ): void {
    if (Math.random() < (active ? 0.45 : 0.15)) {
      const angle = Math.random() * Math.PI * 2;
      const dist = active ? 22 + Math.random() * 26 : 18 + Math.random() * 12;
      const isOrbiting = active && Math.random() > 0.5;

      if (isOrbiting) {
        // Orbiting portal wisp circling the gate threshold
        this.acquireParticle({
          x: px + Math.cos(angle) * dist,
          y: py + Math.sin(angle) * dist,
          vx: 0,
          vy: 0,
          color: Math.random() > 0.5 ? '#38BDF8' : '#818CF8',
          secondaryColor: '#E0F2FE',
          size: 2.2 + Math.random() * 1.4,
          startScale: 0.8,
          endScale: 1.2,
          bornAt: now,
          maxAgeMs: 650,
          orbitCenterX: px,
          orbitCenterY: py,
          orbitRadius: dist,
          orbitSpeed: 3.4 * (Math.random() > 0.5 ? 1 : -1),
          orbitAngle: angle,
          shape: Math.random() > 0.4 ? 'rune' : 'diamond',
          glow: true,
          priority: 'normal',
        });
      } else {
        // Inward spiraling portal wisp drawn toward the rift core
        this.acquireParticle({
          x: px + Math.cos(angle) * dist,
          y: py + Math.sin(angle) * dist,
          vx: -Math.cos(angle) * (active ? 30 : 10),
          vy: -Math.sin(angle) * (active ? 30 : 10),
          color: active ? (Math.random() > 0.5 ? '#38BDF8' : '#818CF8') : '#475569',
          secondaryColor: active ? '#E0F2FE' : '#1E293B',
          size: active ? 2.0 + Math.random() * 1.6 : 1.2,
          startScale: 0.8,
          endScale: 1.2,
          bornAt: now,
          maxAgeMs: active ? 650 : 450,
          friction: 0.95,
          attractX: px,
          attractY: py,
          attractStrength: active ? 140 : 40,
          attractSpiralBias: active ? 0.4 : 0,
          spiralSpeed: active ? 2.2 : 0,
          rotation: Math.random() * Math.PI * 2,
          angularVelocity: active ? 4 : 0,
          shape: active ? (Math.random() > 0.4 ? 'rune' : 'diamond') : 'circle',
          glow: active,
          priority: active ? 'normal' : 'low',
        });
      }
    }
  }

  public spawnShrineMotes(sx: number, sy: number, active: boolean, now: number): void {
    if (active && Math.random() < 0.3) {
      this.acquireParticle({
        x: sx + (Math.random() - 0.5) * 20,
        y: sy - 14 + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 12,
        vy: -25 - Math.random() * 20,
        color: Math.random() > 0.4 ? '#34D399' : '#FDE047',
        secondaryColor: '#A7F3D0',
        size: 1.8 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 700 + Math.random() * 300,
        friction: 0.97,
        wander: 8,
        fadeInRatio: 0.2,
        shape: Math.random() > 0.5 ? 'cross' : 'diamond',
        glow: true,
        priority: 'low',
      });
    }
  }

  public spawnBossShieldSparks(bx: number, by: number, now: number): void {
    if (Math.random() < 0.45) {
      const angle = Math.random() * Math.PI * 2;
      const isOrbiting = Math.random() > 0.35;
      this.acquireParticle({
        x: bx + Math.cos(angle) * 32,
        y: by + Math.sin(angle) * 32,
        vx: isOrbiting ? 0 : Math.cos(angle) * 45 + (Math.random() - 0.5) * 20,
        vy: isOrbiting ? 0 : Math.sin(angle) * 45 - 20,
        color: Math.random() > 0.5 ? '#60A5FA' : '#93C5FD',
        secondaryColor: '#FFFFFF',
        size: 2.2 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 380 + Math.random() * 200,
        friction: 0.92,
        orbitCenterX: isOrbiting ? bx : undefined,
        orbitCenterY: isOrbiting ? by : undefined,
        orbitRadius: 32 + Math.random() * 6,
        orbitSpeed: 4.2 * (Math.random() > 0.5 ? 1 : -1),
        orbitAngle: angle,
        rotation: angle,
        shape: Math.random() > 0.5 ? 'hexagon' : 'spark',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnFrostNovaMotes(fx: number, fy: number, radius: number, now: number): void {
    if (Math.random() < 0.35) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const isOrbit = Math.random() > 0.5;
      this.acquireParticle({
        x: fx + Math.cos(a) * r,
        y: fy + Math.sin(a) * r,
        vx: isOrbit ? 0 : (Math.random() - 0.5) * 15,
        vy: isOrbit ? 0 : -25 - Math.random() * 25,
        color: Math.random() > 0.5 ? '#38BDF8' : '#BAE6FD',
        secondaryColor: '#E0F2FE',
        size: 1.8 + Math.random() * 1.6,
        bornAt: now,
        maxAgeMs: 500 + Math.random() * 250,
        friction: 0.95,
        orbitCenterX: isOrbit ? fx : undefined,
        orbitCenterY: isOrbit ? fy : undefined,
        orbitRadius: r,
        orbitSpeed: 2.6 * (Math.random() > 0.5 ? 1 : -1),
        orbitAngle: a,
        spiralSpeed: isOrbit ? 0 : 2.0,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: 6,
        shape: Math.random() > 0.5 ? 'shard' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnMagmaEmbers(mx: number, my: number, radius: number, now: number): void {
    if (Math.random() < 0.4) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.8;
      this.acquireParticle({
        x: mx + Math.cos(a) * r,
        y: my + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 20,
        vy: -35 - Math.random() * 35,
        color: Math.random() > 0.5 ? '#F97316' : '#EF4444',
        secondaryColor: '#FEF08A',
        colorEnd: '#7F1D1D',
        size: 2.2 + Math.random() * 1.8,
        bornAt: now,
        maxAgeMs: 550 + Math.random() * 300,
        gravity: -20,
        friction: 0.94,
        shape: Math.random() > 0.4 ? 'flame' : 'smoke',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSingularityInwardWisps(sx: number, sy: number, radius: number, now: number): void {
    const count = Math.random() < 0.7 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = radius * (0.65 + Math.random() * 0.72);
      this.acquireParticle({
        x: sx + Math.cos(a) * dist,
        y: sy + Math.sin(a) * dist,
        vx: -Math.cos(a) * 85,
        vy: -Math.sin(a) * 85,
        color: i % 2 === 0 ? '#E879F9' : '#F43F5E',
        secondaryColor: '#581C87',
        colorEnd: '#0F0718',
        size: 2.3 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 180,
        attractX: sx,
        attractY: sy,
        attractStrength: 340,
        attractSpiralBias: 0.65,
        spiralSpeed: 2.8,
        friction: 0.94,
        rotation: a,
        angularVelocity: 10,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: Math.random() > 0.35 ? 'streak' : 'crescent',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSupernovaGlints(sx: number, sy: number, radius: number, now: number): void {
    if (Math.random() < 0.4) {
      const a = Math.random() * Math.PI * 2;
      const isOrbit = Math.random() > 0.35;
      this.acquireParticle({
        x: sx + Math.cos(a) * radius,
        y: sy + Math.sin(a) * radius,
        vx: isOrbit ? 0 : Math.cos(a) * 40 + (Math.random() - 0.5) * 15,
        vy: isOrbit ? 0 : Math.sin(a) * 40 + (Math.random() - 0.5) * 15,
        color: Math.random() > 0.5 ? '#F472B6' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.5 + Math.random() * 1.8,
        bornAt: now,
        maxAgeMs: 400 + Math.random() * 200,
        friction: 0.91,
        orbitCenterX: isOrbit ? sx : undefined,
        orbitCenterY: isOrbit ? sy : undefined,
        orbitRadius: radius,
        orbitSpeed: 3.0 * (Math.random() > 0.5 ? 1 : -1),
        orbitAngle: a,
        shape: Math.random() > 0.5 ? 'starburst' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnBossEnrageBurst(bx: number, by: number, now: number): void {
    // Shockwave ring
    this.acquireParticle({
      x: bx,
      y: by,
      vx: 0,
      vy: 0,
      color: '#EF4444',
      size: 4,
      ringRadius: 2,
      ringMaxRadius: 45,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + (Math.random() - 0.5) * 0.2;
      const speed = 75 + Math.random() * 85;
      this.acquireParticle({
        x: bx,
        y: by,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 15,
        color: i % 2 === 0 ? '#EF4444' : '#FDE047',
        secondaryColor: '#F97316',
        size: 2.2 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 320 + Math.random() * 180,
        gravity: 40,
        friction: 0.92,
        shape: i % 2 === 0 ? 'flame' : 'starburst',
        glow: true,
        priority: 'critical',
      });
    }
  }

  public spawnCleaveShockwaveSparks(x: number, y: number, angle: number, now: number): void {
    for (let i = 0; i < 6; i++) {
      const spread = angle + (Math.random() - 0.5) * 0.6;
      const speed = 140 + Math.random() * 120;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(spread) * speed,
        vy: Math.sin(spread) * speed,
        color: Math.random() > 0.5 ? '#F59E0B' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.2 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 280 + Math.random() * 150,
        friction: 0.9,
        rotation: spread,
        angularVelocity: (Math.random() - 0.5) * 10,
        stretchWithVelocity: true,
        stretchFactor: 0.007,
        shape: i % 3 === 0 ? 'crescent' : i % 3 === 1 ? 'streak' : 'triangle',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnVaultGleam(vx: number, vy: number, active: boolean, now: number): void {
    if (active && Math.random() < 0.25) {
      this.acquireParticle({
        x: vx + (Math.random() - 0.5) * 24,
        y: vy - 8 + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 16,
        vy: -18 - Math.random() * 22,
        color: Math.random() > 0.5 ? '#FBBF24' : '#C084FC',
        secondaryColor: '#FEF08A',
        size: 2.0 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 600 + Math.random() * 250,
        friction: 0.96,
        wander: 6,
        fadeInRatio: 0.2,
        shape: Math.random() > 0.5 ? 'cross' : 'diamond',
        glow: true,
        priority: 'low',
      });
    }
  }

  /**
   * Spawns projectile wakes with time-based emission interval for steady trail density
   * across varying frame rates (30 FPS, 60 FPS, 120 FPS+).
   */
  public spawnProjectileWake(proj: ProjectileState, now: number): void {
    const lastSpawn = this.projectileLastSpawn.get(proj.id) || 0;
    // Continuous high-cadence wake interval (~70 particles/sec) for silky projectile ribbons
    const intervalMs = 14;
    if (now - lastSpawn < intervalMs) {
      return;
    }
    this.projectileLastSpawn.set(proj.id, now);

    let color = '#FDE68A';
    let secondaryColor: string | undefined = undefined;
    let colorEnd: string | undefined = undefined;
    let size = 1.8;
    let shape: ParticleShape = 'spark';
    let wander: number | undefined = undefined;
    let curveDrift: number | undefined = undefined;
    let stretchWithVelocity = false;
    let stretchFactor = 0.006;
    let attractX: number | undefined = undefined;
    let attractY: number | undefined = undefined;
    let attractStrength: number | undefined = undefined;
    let attractSpiralBias: number | undefined = undefined;
    let gravity: number | undefined = undefined;
    let spiralSpeed: number | undefined = undefined;
    let maxAgeMs = 220 + Math.random() * 120;

    if (proj.style === 'arcane') {
      if (proj.ownerType === 'enemy') {
        color = Math.random() > 0.4 ? '#F43F5E' : '#E879F9';
        secondaryColor = '#FECDD3';
        colorEnd = '#4C0519';
        shape = Math.random() > 0.45 ? 'shard' : 'spark';
        size = 2.3;
        wander = 9;
        maxAgeMs = 260 + Math.random() * 120;
      } else if (proj.weaponId === 'arcanist_cinderflare_rod') {
        color = Math.random() > 0.35 ? '#F97316' : '#FBBF24';
        secondaryColor = '#FEF08A';
        colorEnd = '#9A3412';
        shape = Math.random() > 0.45 ? 'flame' : 'spark';
        size = 2.8;
        gravity = -20;
        wander = 10;
        maxAgeMs = 310 + Math.random() * 140;
      } else if (proj.weaponId === 'arcanist_chronostar_scepter') {
        color = Math.random() > 0.45 ? '#FDE047' : '#38BDF8';
        secondaryColor = '#FFFFFF';
        colorEnd = '#1D4ED8';
        shape = Math.random() > 0.45 ? 'diamond' : 'starburst';
        size = 2.5;
        curveDrift = (Math.random() - 0.5) * 42;
        maxAgeMs = 320 + Math.random() * 140;
      } else if (proj.weaponId === 'arcanist_runebound_spire') {
        color = Math.random() > 0.5 ? '#38BDF8' : '#818CF8';
        secondaryColor = '#E0F2FE';
        colorEnd = '#4C1D95';
        shape = Math.random() > 0.4 ? 'rune' : 'diamond';
        size = 2.4;
        curveDrift = (Math.random() - 0.5) * 28;
        maxAgeMs = 300 + Math.random() * 140;
      } else {
        // Unarmed Arcanist hand-spark trail
        color = Math.random() > 0.5 ? '#60A5FA' : '#A5B4FC';
        secondaryColor = '#EFF6FF';
        colorEnd = '#1E3A8A';
        shape = 'spark';
        size = 1.9;
        wander = 7;
        maxAgeMs = 220 + Math.random() * 100;
      }
    } else if (proj.style === 'astral_nova') {
      // Arcanist Tactical Astral Nova: Crystalline cyan-violet prism stardust wake
      color = Math.random() > 0.45 ? '#67E8F9' : '#A78BFA';
      secondaryColor = '#FFFFFF';
      colorEnd = '#4338CA';
      shape = Math.random() > 0.45 ? 'diamond' : 'streak';
      size = 2.3;
      stretchWithVelocity = true;
      stretchFactor = 0.009;
      maxAgeMs = 240 + Math.random() * 110;
    } else if (proj.style === 'radiant') {
      if (proj.ownerType === 'enemy') {
        color = Math.random() > 0.4 ? '#EF4444' : '#F59E0B';
        secondaryColor = '#FEF08A';
        colorEnd = '#7F1D1D';
        shape = Math.random() > 0.45 ? 'shard' : 'streak';
        size = 2.4;
        stretchWithVelocity = true;
        stretchFactor = 0.008;
        maxAgeMs = 260 + Math.random() * 120;
      } else if (proj.weaponId === 'cleric_solaris_censer') {
        color = Math.random() > 0.35 ? '#34D399' : '#FDE047';
        secondaryColor = '#ECFDF5';
        colorEnd = '#059669';
        shape = Math.random() > 0.45 ? 'cross' : 'diamond';
        size = 2.3;
        gravity = -18;
        wander = 10;
        maxAgeMs = 300 + Math.random() * 140;
      } else if (proj.weaponId === 'cleric_seraphim_crozier') {
        color = Math.random() > 0.35 ? '#FEF08A' : '#F59E0B';
        secondaryColor = '#FFFFFF';
        colorEnd = '#B45309';
        shape = Math.random() > 0.4 ? 'starburst' : 'streak';
        size = 2.5;
        stretchWithVelocity = true;
        stretchFactor = 0.008;
        gravity = -12;
        maxAgeMs = 300 + Math.random() * 140;
      } else if (proj.weaponId === 'cleric_dawnstar_mace') {
        color = '#FDE047';
        secondaryColor = '#FEF08A';
        colorEnd = '#F59E0B';
        shape = Math.random() > 0.4 ? 'cross' : 'starburst';
        size = 2.2;
        gravity = -14; // Upward floating holy sparkle
        maxAgeMs = 280 + Math.random() * 140;
      } else {
        // Unarmed Cleric prayer spark wake
        color = '#FEF9C3';
        secondaryColor = '#FFFFFF';
        colorEnd = '#CBD5E1';
        shape = 'spark';
        size = 1.8;
        gravity = -10;
        maxAgeMs = 210 + Math.random() * 100;
      }
    } else if (proj.style === 'arrow') {
      if (proj.slowOnHit) {
        // Ranger Frost Volley crystalline ice-arrow trail
        color = Math.random() > 0.4 ? '#BAE6FD' : '#38BDF8';
        secondaryColor = '#FFFFFF';
        colorEnd = '#0284C7';
        shape = Math.random() > 0.45 ? 'shard' : 'diamond';
        size = 2.0;
        wander = 8;
        maxAgeMs = 260 + Math.random() * 120;
      } else if (proj.weaponId === 'ranger_galewind_twinbow') {
        color = Math.random() > 0.4 ? '#22D3EE' : '#BAE6FD';
        secondaryColor = '#FFFFFF';
        colorEnd = '#0E7490';
        shape = Math.random() > 0.45 ? 'streak' : 'crescent';
        size = 1.9;
        stretchWithVelocity = true;
        stretchFactor = 0.01;
        curveDrift = (Math.random() - 0.5) * 20;
        maxAgeMs = 230 + Math.random() * 110;
      } else if (proj.weaponId === 'ranger_eclipse_longbow') {
        color = Math.random() > 0.35 ? '#C084FC' : '#FDE047';
        secondaryColor = '#FFFFFF';
        colorEnd = '#4C1D95';
        shape = Math.random() > 0.4 ? 'streak' : 'crystal';
        size = 2.35;
        stretchWithVelocity = true;
        stretchFactor = 0.012;
        wander = 4;
        maxAgeMs = 280 + Math.random() * 120;
      } else if (proj.weaponId === 'ranger_ashwood_recurve') {
        // Ashwood Recurve emerald wind wake
        color = '#34D399';
        secondaryColor = '#E2E8F0';
        colorEnd = '#059669';
        shape = Math.random() > 0.4 ? 'streak' : 'triangle';
        size = 1.6;
        stretchWithVelocity = true;
        stretchFactor = 0.008;
        wander = 6;
        maxAgeMs = 200 + Math.random() * 100;
      } else {
        // Unarmed Ranger slate throwing-dart wake
        color = '#94A3B8';
        secondaryColor = '#E2E8F0';
        colorEnd = '#475569';
        shape = 'streak';
        size = 1.4;
        stretchWithVelocity = true;
        stretchFactor = 0.007;
        maxAgeMs = 175 + Math.random() * 80;
      }
    } else if (proj.style === 'voidorb') {
      color = '#A855F7';
      secondaryColor = '#C084FC';
      colorEnd = '#3B0764';
      shape = Math.random() > 0.5 ? 'crescent' : 'smoke';
      size = 2.4;
      // Inward attraction back toward the traveling void orb core
      attractX = proj.x;
      attractY = proj.y;
      attractStrength = 75;
      attractSpiralBias = 0.35;
      maxAgeMs = 320 + Math.random() * 120;
    } else if (proj.style === 'fireball') {
      color = Math.random() > 0.35 ? '#F97316' : '#EF4444';
      secondaryColor = '#FEF08A';
      colorEnd = '#7F1D1D';
      shape = Math.random() > 0.4 ? 'flame' : 'smoke';
      size = 3.2;
      wander = 12;
      gravity = -26;
      maxAgeMs = 380 + Math.random() * 160;
    } else if (proj.style === 'frost_lance') {
      color = Math.random() > 0.45 ? '#BAE6FD' : '#38BDF8';
      secondaryColor = '#FFFFFF';
      colorEnd = '#0284C7';
      shape = Math.random() > 0.4 ? 'shard' : 'diamond';
      size = 2.4;
      wander = 10;
      stretchWithVelocity = true;
      stretchFactor = 0.007;
      maxAgeMs = 290 + Math.random() * 130;
    } else if (proj.style === 'arcane_orb') {
      color = Math.random() > 0.5 ? '#C084FC' : '#38BDF8';
      secondaryColor = '#E0E7FF';
      colorEnd = '#312E81';
      shape = Math.random() > 0.4 ? 'rune' : 'spark';
      size = 2.6;
      attractX = proj.x;
      attractY = proj.y;
      attractStrength = 95;
      attractSpiralBias = 0.45;
      maxAgeMs = 360 + Math.random() * 150;
    } else if (proj.style === 'arcane_barrage') {
      color = Math.random() > 0.5 ? '#60A5FA' : '#E879F9';
      secondaryColor = '#FFFFFF';
      colorEnd = '#4C1D95';
      shape = Math.random() > 0.45 ? 'streak' : 'diamond';
      size = 2.1;
      stretchWithVelocity = true;
      stretchFactor = 0.009;
      curveDrift = (Math.random() - 0.5) * 32;
      maxAgeMs = 220 + Math.random() * 100;
    } else if (proj.style === 'slash') {
      if (proj.ownerType === 'enemy') {
        color = Math.random() > 0.45 ? '#DC2626' : '#FCA5A5';
        secondaryColor = '#FECACA';
        colorEnd = '#7F1D1D';
        shape = Math.random() > 0.45 ? 'crescent' : 'streak';
      } else if (proj.weaponId === 'vanguard_crimson_halberd') {
        color = proj.crit ? '#FEF2F2' : '#EF4444';
        secondaryColor = '#FCA5A5';
        colorEnd = '#7F1D1D';
        shape = Math.random() > 0.45 ? 'crescent' : 'streak';
      } else if (proj.weaponId === 'vanguard_stormbreaker_flail') {
        color = proj.crit ? '#FEF08A' : '#38BDF8';
        secondaryColor = '#E0F2FE';
        colorEnd = '#0284C7';
        shape = Math.random() > 0.45 ? 'starburst' : 'streak';
      } else if (proj.weaponId === 'vanguard_sunforged_claymore') {
        color = proj.crit ? '#FDE047' : Math.random() > 0.5 ? '#F59E0B' : '#FEF08A';
        secondaryColor = '#FFFFFF';
        colorEnd = '#B45309';
        shape = Math.random() > 0.5 ? 'crescent' : 'streak';
      } else {
        // Unarmed Vanguard steel gauntlet shock wake
        color = proj.crit ? '#FFFFFF' : '#CBD5E1';
        secondaryColor = '#E2E8F0';
        colorEnd = '#475569';
        shape = 'streak';
      }
      size = proj.crit ? 2.6 : 2.0;
      stretchWithVelocity = true;
      stretchFactor = 0.009;
      maxAgeMs = 180 + Math.random() * 100;
    } else if (proj.style === 'cyclone_arrow') {
      color = Math.random() > 0.45 ? '#38BDF8' : '#6EE7B7';
      secondaryColor = '#FFFFFF';
      colorEnd = '#0284C7';
      shape = Math.random() > 0.4 ? 'crescent' : 'streak';
      size = 2.8;
      stretchWithVelocity = true;
      stretchFactor = 0.011;
      spiralSpeed = 3.2;
      curveDrift = (Math.random() > 0.5 ? 1 : -1) * 58;
      maxAgeMs = 260 + Math.random() * 110;
    }

    if (proj.reflectedByAegis) {
      color = Math.random() > 0.35 ? '#38BDF8' : '#FDE047';
      secondaryColor = '#FFFFFF';
      colorEnd = '#1D4ED8';
      shape = Math.random() > 0.4 ? 'streak' : 'diamond';
      size = Math.max(size, 2.6);
      stretchWithVelocity = true;
      stretchFactor = 0.01;
      wander = undefined;
      maxAgeMs = 260 + Math.random() * 90;
    }

    this.acquireParticle({
      x: proj.x + (Math.random() - 0.5) * 4,
      y: proj.y + (Math.random() - 0.5) * 4,
      vx: -Math.cos(proj.angle) * 35 + (Math.random() - 0.5) * 15,
      vy: -Math.sin(proj.angle) * 35 + (Math.random() - 0.5) * 15,
      color,
      secondaryColor,
      colorEnd,
      size,
      bornAt: now,
      maxAgeMs,
      shape,
      gravity,
      friction: 0.9,
      rotation: proj.angle,
      wander,
      curveDrift,
      stretchWithVelocity,
      stretchFactor,
      attractX,
      attractY,
      attractStrength,
      attractSpiralBias,
      spiralSpeed: proj.style === 'cyclone_arrow' ? 3.2 : undefined,
      trailLength: proj.style === 'slash' ? 6 : 5,
      trailWidth: Math.max(1.1, size * 0.68),
      fadeInRatio: 0.14,
      alphaCurve: 'easeOut',
      scaleCurve: 'easeOut',
      glow: true,
      priority: 'normal',
    });

    if (proj.style === 'arrow' && proj.weaponId === 'ranger_eclipse_longbow' && !proj.slowOnHit) {
      const cosA = Math.cos(proj.angle);
      const sinA = Math.sin(proj.angle);
      const perpX = -sinA;
      const perpY = cosA;
      for (let k = 0; k < 2; k++) {
        const backDist = 10 + Math.random() * 44;
        const lateral = (Math.random() - 0.5) * 7;
        const isGold = k === 0 || Math.random() > 0.5;
        this.acquireParticle({
          x: proj.x - cosA * backDist + perpX * lateral,
          y: proj.y - sinA * backDist + perpY * lateral,
          vx: -cosA * (24 + Math.random() * 34) + perpX * (Math.random() - 0.5) * 18,
          vy: -sinA * (24 + Math.random() * 34) + perpY * (Math.random() - 0.5) * 18,
          color: isGold ? '#FDE047' : '#C084FC',
          secondaryColor: '#FFFFFF',
          colorEnd: '#4C1D95',
          size: isGold ? 2.4 : 2.1,
          bornAt: now,
          maxAgeMs: 220 + Math.random() * 100,
          shape: isGold ? 'streak' : Math.random() > 0.45 ? 'crystal' : 'diamond',
          friction: 0.91,
          rotation: proj.angle,
          stretchWithVelocity: true,
          stretchFactor: 0.011,
          trailLength: 6,
          trailWidth: 1.5,
          fadeInRatio: 0.08,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          blendMode: 'lighter',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  /**
   * Prune tracking map for expired projectiles to prevent memory leaks.
   */
  public cleanupInactiveProjectiles(activeProjectileIds: Set<string>): void {
    for (const id of this.projectileLastSpawn.keys()) {
      if (!activeProjectileIds.has(id)) {
        this.projectileLastSpawn.delete(id);
      }
    }
  }

  /**
   * Emits subtle rate-limited ambient pixel motes tailored to the hero's equipped
   * permanent Vestment and Weapon so Forged & Ascendant gear visibly radiates in-world.
   */
  public spawnArmamentAmbientMotes(
    playerId: string,
    _heroClass: HeroClassId,
    weaponId: string | null | undefined,
    vestmentId: string | null | undefined,
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    const last = this.armamentMoteLastSpawn.get(playerId) || 0;
    if (now - last < 240) return;
    this.armamentMoteLastSpawn.set(playerId, now);

    const ang = Math.random() * Math.PI * 2;
    const rad = 8 + Math.random() * 9;
    const mx = x + Math.cos(ang) * rad;
    const my = y + Math.sin(ang) * rad * 0.6;

    // Vestment ambient motes
    if (vestmentId === 'vanguard_obsidian_juggernaut') {
      this.acquireParticle({
        x: mx,
        y: my + 4,
        vx: (Math.random() - 0.5) * 12,
        vy: -14 - Math.random() * 14,
        color: Math.random() > 0.4 ? '#FB923C' : '#94A3B8',
        secondaryColor: '#FEF08A',
        colorEnd: '#7C2D12',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 420,
        gravity: -18,
        shape: 'spark',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'vanguard_aegis_sovereign_mail') {
      this.acquireParticle({
        x: mx,
        y: my,
        vx: (Math.random() - 0.5) * 10,
        vy: -18 - Math.random() * 12,
        color: '#FDE047',
        secondaryColor: '#FFFFFF',
        colorEnd: '#B45309',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 440,
        shape: 'starburst',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'ranger_windrunner_mantle') {
      this.acquireParticle({
        x: mx,
        y: my,
        vx: Math.cos(ang) * 26,
        vy: Math.sin(ang) * 14 - 8,
        color: '#38BDF8',
        secondaryColor: '#E0F2FE',
        colorEnd: '#0E7490',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 360,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'ranger_briarheart_leather') {
      this.acquireParticle({
        x: mx,
        y: my - 4,
        vx: (Math.random() - 0.5) * 14,
        vy: -14 - Math.random() * 10,
        color: '#34D399',
        secondaryColor: '#ECFDF5',
        colorEnd: '#065F46',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 460,
        wander: 14,
        shape: 'diamond',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'arcanist_chronomancer_shroud') {
      this.acquireParticle({
        x: mx,
        y: my - 2,
        vx: -Math.sin(ang) * 24,
        vy: Math.cos(ang) * 16 - 10,
        color: Math.random() > 0.5 ? '#FBBF24' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#1E3A8A',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 420,
        shape: 'rune',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'arcanist_voidward_robes') {
      this.acquireParticle({
        x: mx,
        y: my,
        vx: -Math.sin(ang) * 20,
        vy: Math.cos(ang) * 12 - 12,
        color: Math.random() > 0.5 ? '#C084FC' : '#E879F9',
        secondaryColor: '#FFFFFF',
        colorEnd: '#3B0764',
        size: 2.1,
        bornAt: now,
        maxAgeMs: 440,
        shape: 'hexagon',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'cleric_martyr_surplice') {
      this.acquireParticle({
        x: mx,
        y: my,
        vx: (Math.random() - 0.5) * 10,
        vy: -18 - Math.random() * 12,
        color: '#34D399',
        secondaryColor: '#FEF08A',
        colorEnd: '#065F46',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 460,
        shape: 'cross',
        glow: true,
        priority: 'low',
      });
    } else if (vestmentId === 'cleric_templar_cassock') {
      this.acquireParticle({
        x: mx,
        y: my - 2,
        vx: (Math.random() - 0.5) * 12,
        vy: -16 - Math.random() * 12,
        color: '#FACC15',
        secondaryColor: '#FFFFFF',
        colorEnd: '#991B1B',
        size: 2.1,
        bornAt: now,
        maxAgeMs: 440,
        shape: 'starburst',
        glow: true,
        priority: 'low',
      });
    }

    // Signature weapon ambient glints across all 12 catalog weapons
    if (weaponId === 'vanguard_stormbreaker_flail') {
      this.acquireParticle({
        x: x + 10 + (Math.random() - 0.5) * 6,
        y: y - 10 + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 32,
        vy: (Math.random() - 0.5) * 32,
        color: '#38BDF8',
        secondaryColor: '#FEF08A',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 220,
        rotation: ang,
        shape: Math.random() > 0.45 ? 'bolt' : 'spark',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'vanguard_crimson_halberd') {
      this.acquireParticle({
        x: mx,
        y: my + 2,
        vx: (Math.random() - 0.5) * 12,
        vy: 14 + Math.random() * 12,
        color: '#DC2626',
        secondaryColor: '#FCA5A5',
        colorEnd: '#7F1D1D',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 320,
        bounceY: y + 14,
        shape: Math.random() > 0.45 ? 'droplet' : 'ember',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'vanguard_sunforged_claymore') {
      this.acquireParticle({
        x: mx,
        y: my,
        vx: (Math.random() - 0.5) * 10,
        vy: -16 - Math.random() * 10,
        color: '#F59E0B',
        secondaryColor: '#FEF08A',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 360,
        shape: 'ember',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'ranger_galewind_twinbow') {
      this.acquireParticle({
        x: mx,
        y: my - 4,
        vx: Math.cos(ang) * 20,
        vy: Math.sin(ang) * 10 - 10,
        color: '#22D3EE',
        secondaryColor: '#ECFEFF',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 420,
        flutterAmplitude: 4,
        flutterFrequency: 2.2,
        rotation: ang,
        shape: Math.random() > 0.45 ? 'feather' : 'crescent',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'ranger_eclipse_longbow') {
      this.acquireParticle({
        x: mx,
        y: my - 2,
        vx: (Math.random() - 0.5) * 10,
        vy: -12 - Math.random() * 8,
        color: Math.random() > 0.4 ? '#A855F7' : '#FBBF24',
        secondaryColor: '#FEF08A',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 400,
        rotation: ang,
        angularVelocity: 3,
        shape: 'crystal',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'ranger_ashwood_recurve') {
      this.acquireParticle({
        x: mx,
        y: my - 6,
        vx: (Math.random() - 0.5) * 16,
        vy: 10 + Math.random() * 8,
        color: '#4ADE80',
        secondaryColor: '#BBF7D0',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 480,
        flutterAmplitude: 5,
        flutterFrequency: 2.0,
        rotation: ang,
        shape: 'leaf',
        glow: false,
        priority: 'low',
      });
    } else if (weaponId === 'arcanist_cinderflare_rod') {
      this.acquireParticle({
        x: x + 12 + (Math.random() - 0.5) * 4,
        y: y - 18,
        vx: (Math.random() - 0.5) * 14,
        vy: -22 - Math.random() * 12,
        color: '#F97316',
        secondaryColor: '#FEF08A',
        colorEnd: '#7F1D1D',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 340,
        shape: Math.random() > 0.45 ? 'ember' : 'flame',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'arcanist_chronostar_scepter') {
      this.acquireParticle({
        x: mx,
        y: my - 4,
        vx: -Math.sin(ang) * 16,
        vy: Math.cos(ang) * 10 - 10,
        color: Math.random() > 0.5 ? '#FDE047' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 380,
        rotation: ang,
        angularVelocity: 5,
        shape: Math.random() > 0.5 ? 'starburst' : 'rune',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'arcanist_runebound_spire') {
      this.acquireParticle({
        x: mx,
        y: my - 4,
        vx: (Math.random() - 0.5) * 10,
        vy: -14 - Math.random() * 8,
        color: '#818CF8',
        secondaryColor: '#E0E7FF',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 380,
        shape: 'crystal',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'cleric_solaris_censer') {
      this.acquireParticle({
        x: x - 10 + (Math.random() - 0.5) * 5,
        y: y + 2,
        vx: (Math.random() - 0.5) * 10,
        vy: -16 - Math.random() * 10,
        color: '#34D399',
        secondaryColor: '#ECFDF5',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 380,
        wander: 10,
        shape: Math.random() > 0.5 ? 'cross' : 'circle',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'cleric_seraphim_crozier') {
      this.acquireParticle({
        x: mx,
        y: my - 6,
        vx: (Math.random() - 0.5) * 14,
        vy: -12 - Math.random() * 10,
        color: '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.1,
        bornAt: now,
        maxAgeMs: 460,
        flutterAmplitude: 4,
        flutterFrequency: 1.8,
        rotation: ang,
        shape: Math.random() > 0.45 ? 'feather' : 'cross',
        glow: true,
        priority: 'low',
      });
    } else if (weaponId === 'cleric_dawnstar_mace') {
      this.acquireParticle({
        x: mx,
        y: my - 2,
        vx: (Math.random() - 0.5) * 10,
        vy: -14 - Math.random() * 8,
        color: '#FACC15',
        secondaryColor: '#FFFFFF',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 360,
        shape: 'cross',
        glow: true,
        priority: 'low',
      });
    }
  }

  /**
   * Emits weapon- and damage-category-specific impact bursts so Physical, Bleed,
   * Arcane, Fire, Frost, Lightning, Poison, Void, and Divine strikes each look distinct,
   * scaling in intensity, ribbon trails, and secondary sub-bursts on combo finishers and crits.
   */
  public spawnCategorizedHitImpact(
    x: number,
    y: number,
    opts: {
      damageCategory?: string;
      weaponId?: string | null;
      comboStep?: number;
      angle?: number;
      isCrit?: boolean;
      color?: string;
    },
    now: number = performance.now()
  ): void {
    const { damageCategory, weaponId, comboStep = 0, angle = Math.random() * Math.PI * 2, isCrit = false } = opts;
    const isFinisher = comboStep === 2;
    const priority: ParticlePriority = isCrit || isFinisher ? 'critical' : 'high';
    const baseCount = isCrit ? 9 : isFinisher ? 8 : 5;

    // Weapon-tailored & elemental impact choreography
    if (weaponId === 'vanguard_crimson_halberd' || damageCategory === 'bleed') {
      if (isFinisher || isCrit) {
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(angle) * 28,
          vy: Math.sin(angle) * 28,
          color: '#EF4444',
          secondaryColor: '#FECACA',
          size: isCrit ? 6.2 : 5.0,
          bornAt: now,
          maxAgeMs: 185,
          rotation: angle,
          shape: 'arc_slash',
          blendMode: 'lighter',
          glow: true,
          priority,
        });
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: '#EF4444',
          size: 3,
          ringRadius: 3,
          ringMaxRadius: isCrit ? 30 : 24,
          ringLineWidth: 2,
          bornAt: now,
          maxAgeMs: 210,
          shape: 'ring',
          glow: true,
          priority,
        });
      }
      for (let i = 0; i < baseCount; i++) {
        const a = angle + (Math.random() - 0.5) * 1.45;
        const sp = 75 + Math.random() * 125;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 22,
          color: i % 2 === 0 ? '#DC2626' : '#FCA5A5',
          secondaryColor: '#FFFFFF',
          colorMid: '#B91C1C',
          colorEnd: '#450A0A',
          size: isCrit ? 2.8 : 2.1,
          bornAt: now,
          maxAgeMs: 320 + Math.random() * 150,
          gravity: 195,
          bounceY: y + 14,
          squashOnBounce: true,
          subEmitOnBounce: isCrit || i === 0 ? 'droplet' : undefined,
          subEmitCount: 2,
          friction: 0.92,
          rotation: a,
          trailLength: isCrit || isFinisher ? 4 : 0,
          trailWidth: 1.5,
          shape: i % 3 === 0 ? 'splatter' : i % 3 === 1 ? 'crescent' : 'droplet',
          glow: isCrit,
          priority,
        });
      }
      return;
    }

    if (weaponId === 'vanguard_stormbreaker_flail' || damageCategory === 'lightning') {
      const isFlailBeat1 = weaponId === 'vanguard_stormbreaker_flail' && comboStep === 1;
      const isFlailBeat2 = weaponId === 'vanguard_stormbreaker_flail' && isFinisher;
      if (isCrit || isFlailBeat2) {
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: isFlailBeat2 ? '#FFFFFF' : '#38BDF8',
          secondaryColor: '#FEF08A',
          size: isCrit || isFlailBeat2 ? 5.6 : 4.2,
          bornAt: now,
          maxAgeMs: 195,
          rotation: angle,
          angularVelocity: isFlailBeat2 ? 12 : 8,
          shape: 'starburst',
          blendMode: 'lighter',
          glow: true,
          priority,
        });
      }
      if (isFlailBeat2) {
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: '#7DD3FC',
          size: 4,
          ringRadius: 5,
          ringMaxRadius: isCrit ? 44 : 34,
          ringLineWidth: 2.6,
          bornAt: now,
          maxAgeMs: 220,
          shape: 'ring',
          glow: true,
          priority: 'critical',
        });
      }
      for (let i = 0; i < baseCount; i++) {
        const a = isFlailBeat1
          ? angle + (Math.random() - 0.5) * 2.2
          : isFlailBeat2
            ? (i * Math.PI * 2) / Math.max(1, baseCount)
            : angle + (Math.random() - 0.5) * 1.4;
        const sp = (isFlailBeat2 ? 125 : 95) + Math.random() * 140;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          color: isFlailBeat1 ? (i % 2 === 0 ? '#FDE047' : '#60A5FA') : i % 2 === 0 ? '#38BDF8' : '#FDE047',
          secondaryColor: '#FFFFFF',
          colorMid: isFlailBeat1 ? '#818CF8' : '#60A5FA',
          colorEnd: '#1E3A8A',
          size: isCrit || isFlailBeat2 ? 2.9 : 2.2,
          bornAt: now,
          maxAgeMs: 200 + Math.random() * 110,
          drag: 0.12,
          rotation: a,
          trailLength: isFlailBeat2 ? 5 : 4,
          trailWidth: 1.5,
          blendMode: 'lighter',
          shape: isFlailBeat1
            ? i % 2 === 0
              ? 'bolt'
              : 'crescent'
            : isFlailBeat2
              ? i % 2 === 0
                ? 'lightning_fork'
                : 'starburst'
              : i % 3 === 0
                ? 'lightning_fork'
                : 'spark',
          glow: true,
          priority,
        });
      }
      return;
    }

    if (weaponId === 'arcanist_cinderflare_rod' || damageCategory === 'fire') {
      for (let i = 0; i < baseCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 50 + Math.random() * 95;
        const isSmoke = i % 4 === 0;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 26,
          color: isSmoke ? '#6B7280' : i % 2 === 0 ? '#FEF08A' : '#F97316',
          secondaryColor: isSmoke ? '#9CA3AF' : '#FFFFFF',
          colorMid: isSmoke ? '#374151' : '#EF4444',
          colorEnd: isSmoke ? '#111827' : '#7F1D1D',
          size: isSmoke ? 3.4 : isCrit ? 2.8 : 2.1,
          bornAt: now,
          maxAgeMs: (isSmoke ? 420 : 320) + Math.random() * 160,
          gravity: -28,
          turbulence: 45,
          drag: 0.08,
          trailLength: !isSmoke && (isCrit || isFinisher) ? 4 : 0,
          trailWidth: 1.4,
          blendMode: isSmoke ? undefined : 'lighter',
          subEmitOnDeath: !isSmoke && isCrit && i === 1 ? 'ember' : undefined,
          subEmitCount: 2,
          shape: isSmoke ? 'smoke_puff' : i % 2 === 0 ? 'ember' : 'flame',
          glow: !isSmoke,
          priority,
        });
      }
      return;
    }

    if (damageCategory === 'frost') {
      if (isCrit || isFinisher) {
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: '#7DD3FC',
          size: 3,
          ringRadius: 3,
          ringMaxRadius: isCrit ? 28 : 22,
          ringLineWidth: 1.8,
          bornAt: now,
          maxAgeMs: 240,
          shape: 'ring',
          glow: true,
          priority,
        });
      }
      for (let i = 0; i < baseCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 65 + Math.random() * 105;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          color: i % 2 === 0 ? '#E0F2FE' : '#38BDF8',
          secondaryColor: '#FFFFFF',
          colorMid: '#7DD3FC',
          colorEnd: '#0369A1',
          size: isCrit ? 2.7 : 2.1,
          bornAt: now,
          maxAgeMs: 300 + Math.random() * 150,
          friction: 0.92,
          bounceY: y + 12,
          squashOnBounce: true,
          subEmitOnBounce: isCrit && i === 0 ? 'shard' : undefined,
          subEmitCount: 2,
          rotation: a,
          angularVelocity: (Math.random() - 0.5) * 14,
          trailLength: isCrit ? 3 : 0,
          shape: i % 3 === 0 ? 'crystal' : i % 3 === 1 ? 'shard' : 'diamond',
          glow: true,
          priority,
        });
      }
      return;
    }

    if (damageCategory === 'poison') {
      for (let i = 0; i < baseCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 42 + Math.random() * 78;
        const isMist = i % 3 === 0;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 15,
          color: i % 2 === 0 ? '#22C55E' : '#86EFAC',
          secondaryColor: '#ECFDF5',
          colorMid: '#15803D',
          colorEnd: '#064E3B',
          size: isMist ? 3.2 : isCrit ? 2.6 : 2.0,
          bornAt: now,
          maxAgeMs: 360 + Math.random() * 150,
          gravity: isMist ? -12 : 95,
          turbulence: isMist ? 36 : 0,
          bounceY: isMist ? undefined : y + 12,
          squashOnBounce: !isMist,
          shape: isMist ? 'smoke_puff' : i % 2 === 0 ? 'splatter' : 'droplet',
          glow: false,
          priority,
        });
      }
      return;
    }

    if (weaponId === 'ranger_galewind_twinbow') {
      for (let i = 0; i < baseCount; i++) {
        const a = angle + (Math.random() - 0.5) * 1.5;
        const sp = 75 + Math.random() * 105;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 12,
          color: i % 2 === 0 ? '#22D3EE' : '#A7F3D0',
          secondaryColor: '#FFFFFF',
          colorEnd: '#0E7490',
          size: 2.3,
          bornAt: now,
          maxAgeMs: 360 + Math.random() * 140,
          flutterAmplitude: 5,
          flutterFrequency: 2.8,
          rotation: a,
          angularVelocity: (Math.random() - 0.5) * 8,
          trailLength: 4,
          trailWidth: 1.3,
          blendMode: 'lighter',
          shape: i % 3 === 0 ? 'feather' : i % 3 === 1 ? 'arc_slash' : 'crescent',
          glow: true,
          priority,
        });
      }
      return;
    }

    if (weaponId === 'cleric_seraphim_crozier' || weaponId === 'cleric_solaris_censer' || damageCategory === 'divine') {
      const isCenser = weaponId === 'cleric_solaris_censer';
      if (isCrit || isFinisher) {
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: isCenser ? '#34D399' : '#FEF08A',
          secondaryColor: '#FFFFFF',
          size: 4.5,
          bornAt: now,
          maxAgeMs: 220,
          rotation: angle,
          angularVelocity: 4,
          shape: 'glyph_ring',
          blendMode: 'lighter',
          glow: true,
          priority,
        });
      }
      for (let i = 0; i < baseCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 55 + Math.random() * 88;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 18,
          color: isCenser && i % 2 === 0 ? '#34D399' : '#FDE047',
          secondaryColor: '#FFFFFF',
          colorMid: '#FEF08A',
          colorEnd: isCenser ? '#065F46' : '#B45309',
          size: isCrit ? 2.7 : 2.1,
          bornAt: now,
          maxAgeMs: 360 + Math.random() * 150,
          flutterAmplitude: 3.5,
          flutterFrequency: 2.2,
          gravity: -14,
          rotation: a,
          blendMode: 'lighter',
          shape: i % 4 === 0 ? 'petal' : i % 4 === 1 ? 'feather' : i % 4 === 2 ? 'cross' : 'starburst',
          glow: true,
          priority,
        });
      }
      return;
    }

    if (weaponId === 'ranger_eclipse_longbow' || weaponId === 'arcanist_chronostar_scepter' || damageCategory === 'arcane' || damageCategory === 'elemental') {
      const isEclipse = weaponId === 'ranger_eclipse_longbow';
      const isChrono = weaponId === 'arcanist_chronostar_scepter';
      if (isCrit || isFinisher || isChrono) {
        this.acquireParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          color: isChrono || isEclipse ? '#FDE047' : '#C084FC',
          secondaryColor: '#38BDF8',
          size: isCrit ? 5.2 : 4.0,
          bornAt: now,
          maxAgeMs: 240,
          rotation: angle,
          angularVelocity: 7,
          shape: 'glyph_ring',
          blendMode: 'lighter',
          glow: true,
          priority,
        });
      }
      for (let i = 0; i < baseCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 60 + Math.random() * 95;
        this.acquireParticle({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          color: isEclipse && i % 2 === 0 ? '#FBBF24' : isChrono && i % 2 === 0 ? '#FDE047' : i % 2 === 0 ? '#C084FC' : '#38BDF8',
          secondaryColor: '#FFFFFF',
          colorMid: '#818CF8',
          colorEnd: '#312E81',
          size: isCrit ? 2.7 : 2.2,
          bornAt: now,
          maxAgeMs: 340 + Math.random() * 140,
          curveDrift: (Math.random() - 0.5) * 58,
          turbulence: 28,
          rotation: a,
          angularVelocity: 6,
          trailLength: isCrit || isFinisher ? 5 : 4,
          trailWidth: 1.4,
          fadeInRatio: 0.1,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          blendMode: 'lighter',
          shape: i % 3 === 0 ? 'crystal' : i % 3 === 1 ? 'rune' : 'diamond',
          glow: true,
          priority,
        });
      }
      if (isEclipse) {
        for (let p = 0; p < 4; p++) {
          const pa = angle + (Math.random() - 0.5) * 0.42;
          const pSpd = 120 + Math.random() * 110;
          this.acquireParticle({
            x,
            y,
            vx: Math.cos(pa) * pSpd,
            vy: Math.sin(pa) * pSpd,
            color: p % 2 === 0 ? '#FDE047' : '#C084FC',
            secondaryColor: '#FFFFFF',
            size: 2.5,
            bornAt: now,
            maxAgeMs: 210 + Math.random() * 80,
            rotation: pa,
            stretchWithVelocity: true,
            stretchFactor: 0.011,
            trailLength: 5,
            trailWidth: 1.5,
            blendMode: 'lighter',
            shape: 'streak',
            glow: true,
            priority: 'high',
          });
        }
      }
      return;
    }

    // Physical default (with weapon-specific dust/shrapnel/ember/slash flavor)
    const isSunforged = weaponId === 'vanguard_sunforged_claymore';
    if (isFinisher || isCrit) {
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(angle) * 24,
        vy: Math.sin(angle) * 24,
        color: isSunforged ? '#F59E0B' : '#E2E8F0',
        secondaryColor: '#FFFFFF',
        size: isCrit ? 5.5 : 4.4,
        bornAt: now,
        maxAgeMs: 190,
        rotation: angle,
        fadeInRatio: 0.12,
        alphaCurve: 'easeOut',
        scaleCurve: 'easeOut',
        shape: 'arc_slash',
        blendMode: 'lighter',
        glow: true,
        priority,
      });
    }
    for (let i = 0; i < baseCount; i++) {
      const a = angle + (Math.random() - 0.5) * 1.4;
      const sp = 80 + Math.random() * 115;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: isSunforged ? (i % 2 === 0 ? '#F59E0B' : '#FEF08A') : (opts.color || (i % 2 === 0 ? '#F1F5F9' : '#CBD5E1')),
        secondaryColor: '#FFFFFF',
        colorEnd: isSunforged ? '#9A3412' : '#475569',
        size: isCrit ? 2.5 : 1.9,
        bornAt: now,
        maxAgeMs: 260 + Math.random() * 120,
        gravity: 140,
        bounceY: y + 12,
        squashOnBounce: true,
        subEmitOnBounce: isCrit && i === 0 ? 'spark' : undefined,
        subEmitCount: 2,
        friction: 0.91,
        rotation: a,
        angularVelocity: (Math.random() - 0.5) * 12,
        trailLength: isCrit || isFinisher ? 5 : 3,
        trailWidth: 1.35,
        fadeInRatio: 0.1,
        alphaCurve: 'easeOut',
        scaleCurve: 'easeOut',
        shape: isSunforged && i % 2 === 0 ? 'ember' : i % 3 === 0 ? 'dust' : i % 3 === 1 ? 'shard' : 'triangle',
        glow: isCrit || isSunforged,
        priority,
      });
    }
  }

  /**
   * Emits weapon-style and combo-beat-specific swing particles along the hero's attack arc.
   */
  public spawnWeaponComboSwingParticles(
    x: number,
    y: number,
    opts: {
      heroClass: HeroClassId;
      weaponId?: string | null;
      aimAngle: number;
      comboStep: number;
    },
    now: number = performance.now()
  ): void {
    const { heroClass, weaponId, aimAngle, comboStep } = opts;
    const isFinisher = comboStep === 2;
    const stepDir = comboStep === 1 ? -1 : 1;
    const count = isFinisher ? 12 : 8;

    if (heroClass === 'vanguard') {
      const isHalberd = weaponId === 'vanguard_crimson_halberd';
      const isFlail = weaponId === 'vanguard_stormbreaker_flail';
      const isSunforged = weaponId === 'vanguard_sunforged_claymore';

      const isFlailRev = isFlail && comboStep === 1;
      const isFlailSlam = isFlail && isFinisher;

      // Crisp leading crescent / maelstrom particle right along the weapon swing arc
      this.acquireParticle({
        x: x + Math.cos(aimAngle) * 18,
        y: y + Math.sin(aimAngle) * 18,
        vx: Math.cos(aimAngle) * 32,
        vy: Math.sin(aimAngle) * 32,
        color: isHalberd
          ? '#FCA5A5'
          : isFlailSlam
            ? '#FFFFFF'
            : isFlailRev
              ? '#FDE047'
              : isFlail
                ? '#7DD3FC'
                : isSunforged
                  ? '#FDE047'
                  : '#FFFFFF',
        secondaryColor: isHalberd ? '#EF4444' : isFlailRev ? '#60A5FA' : isFlail ? '#FDE047' : '#F59E0B',
        size: isFinisher ? 5.8 : 4.5,
        bornAt: now,
        maxAgeMs: isFinisher ? 265 : 220,
        rotation: aimAngle,
        trailLength: 6,
        trailWidth: 2.2,
        fadeInRatio: 0.12,
        alphaCurve: 'easeOut',
        scaleCurve: 'easeOut',
        shape: isFlailSlam ? 'starburst' : 'crescent',
        blendMode: 'lighter',
        glow: true,
        priority: isFinisher ? 'critical' : 'high',
      });

      for (let i = 0; i < count; i++) {
        const arcOffset = ((i / Math.max(1, count - 1)) - 0.5) * 2.15 * stepDir;
        const a = aimAngle + arcOffset;
        const dist = 18 + Math.random() * 17;
        const spd = (isFinisher ? 118 : 74) + Math.random() * 55;
        this.acquireParticle({
          x: x + Math.cos(a) * dist,
          y: y + Math.sin(a) * dist,
          vx: Math.cos(a + stepDir * 0.68) * spd,
          vy: Math.sin(a + stepDir * 0.68) * spd,
          color: isHalberd
            ? '#EF4444'
            : isFlailSlam
              ? i % 2 === 0
                ? '#FFFFFF'
                : '#FDE047'
              : isFlailRev
                ? i % 2 === 0
                  ? '#FDE047'
                  : '#60A5FA'
                : isFlail
                  ? '#38BDF8'
                  : isSunforged
                    ? '#F59E0B'
                    : '#E2E8F0',
          secondaryColor: isHalberd ? '#FCA5A5' : isFlailRev ? '#E0F2FE' : isFlail ? '#FEF08A' : '#FFFFFF',
          colorEnd: isHalberd ? '#7F1D1D' : isFlailRev ? '#312E81' : isFlail ? '#1D4ED8' : '#64748B',
          size: isFinisher ? 3.2 : 2.5,
          bornAt: now,
          maxAgeMs: isFinisher ? 320 : 260,
          friction: 0.91,
          curveDrift: stepDir * (58 + Math.random() * 44),
          rotation: a + stepDir * 0.85,
          trailLength: isFinisher ? 7 : 5,
          trailWidth: 1.85,
          fadeInRatio: 0.12,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          blendMode: 'lighter',
          shape: isFlailSlam
            ? i % 3 === 0
              ? 'starburst'
              : i % 3 === 1
                ? 'lightning_fork'
                : 'ember'
            : isFlailRev
              ? i % 2 === 0
                ? 'bolt'
                : 'crescent'
              : isFlail
                ? i % 2 === 0
                  ? 'lightning_fork'
                  : 'streak'
                : isHalberd
                  ? i % 2 === 0
                    ? 'arc_slash'
                    : 'splatter'
                  : i % 3 === 0
                    ? 'arc_slash'
                    : isSunforged
                      ? 'ember'
                      : 'streak',
          glow: true,
          priority: isFinisher ? 'high' : 'normal',
        });
      }
      return;
    }

    if (heroClass === 'ranger') {
      const isTwin = weaponId === 'ranger_galewind_twinbow';
      const isEclipse = weaponId === 'ranger_eclipse_longbow';
      const isAshwood = weaponId === 'ranger_ashwood_recurve';
      const muzzleX = x + Math.cos(aimAngle) * 16;
      const muzzleY = y + Math.sin(aimAngle) * 16;
      this.acquireParticle({
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(aimAngle) * 28,
        vy: Math.sin(aimAngle) * 28,
        color: isTwin ? '#67E8F9' : isEclipse ? '#C084FC' : isAshwood ? '#6EE7B7' : '#CBD5E1',
        secondaryColor: '#FFFFFF',
        size: 3,
        ringRadius: 4,
        ringMaxRadius: isFinisher ? 22 : 16,
        ringLineWidth: 1.8,
        bornAt: now,
        maxAgeMs: 185,
        shape: 'ring',
        blendMode: 'lighter',
        glow: true,
        priority: 'high',
      });
      for (let i = 0; i < count; i++) {
        const a = aimAngle + (Math.random() - 0.5) * (isFinisher ? 1.05 : 0.65);
        const spd = 85 + Math.random() * 75;
        this.acquireParticle({
          x: muzzleX,
          y: muzzleY,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          color: isTwin ? '#22D3EE' : isEclipse ? '#A855F7' : isAshwood ? '#34D399' : '#94A3B8',
          secondaryColor: isEclipse ? '#FDE047' : '#FFFFFF',
          size: isFinisher ? 2.8 : 2.2,
          bornAt: now,
          maxAgeMs: 285,
          friction: 0.91,
          curveDrift: (Math.random() - 0.5) * 36,
          rotation: a,
          trailLength: 5,
          trailWidth: 1.45,
          fadeInRatio: 0.1,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          blendMode: 'lighter',
          shape: isTwin
            ? 'feather'
            : isEclipse
              ? 'crystal'
              : isAshwood
                ? (i % 2 === 0 ? 'streak' : 'leaf')
                : 'streak',
          glow: true,
          priority: 'normal',
        });
      }
      if (isEclipse) {
        // Forward cosmic beam discharge streaks upon bowstring release
        for (let b = 0; b < 6; b++) {
          const ba = aimAngle + (Math.random() - 0.5) * 0.1;
          const bSpd = 260 + b * 28 + Math.random() * 45;
          const offsetAlong = b * 7;
          this.acquireParticle({
            x: muzzleX + Math.cos(aimAngle) * offsetAlong,
            y: muzzleY + Math.sin(aimAngle) * offsetAlong,
            vx: Math.cos(ba) * bSpd,
            vy: Math.sin(ba) * bSpd,
            color: b % 2 === 0 ? '#FDE047' : '#C084FC',
            secondaryColor: '#FFFFFF',
            colorEnd: '#581C87',
            size: b === 0 ? 2.8 : 2.2,
            bornAt: now,
            maxAgeMs: 210 + Math.random() * 80,
            friction: 0.9,
            rotation: ba,
            stretchWithVelocity: true,
            stretchFactor: 0.011,
            trailLength: 6,
            trailWidth: 1.6,
            fadeInRatio: 0.06,
            alphaCurve: 'easeOut',
            scaleCurve: 'easeOut',
            blendMode: 'lighter',
            shape: b % 3 === 0 ? 'diamond' : 'streak',
            glow: true,
            priority: 'high',
          });
        }
      }
      // Tactical backstep recoil dust & wind slipstream at feet
      const backAngle = aimAngle + Math.PI;
      const dustCount = isFinisher ? 6 : 4;
      for (let d = 0; d < dustCount; d++) {
        const spread = (Math.random() - 0.5) * 0.95;
        const da = aimAngle + spread;
        const dsp = 48 + Math.random() * 52;
        this.acquireParticle({
          x: x + Math.cos(backAngle) * 4,
          y: y + Math.sin(backAngle) * 4 + 7,
          vx: Math.cos(da) * dsp,
          vy: Math.sin(da) * dsp - 8,
          color: d === 0 ? (isTwin ? '#67E8F9' : isEclipse ? '#FDE047' : isAshwood ? '#A7F3D0' : '#E2E8F0') : '#CBD5E1',
          secondaryColor: '#FFFFFF',
          colorEnd: '#475569',
          size: d === 0 ? 2.4 : 2.8,
          bornAt: now,
          maxAgeMs: 250 + Math.random() * 90,
          friction: 0.9,
          trailLength: d % 2 === 0 ? 4 : 0,
          trailWidth: 1.2,
          fadeInRatio: 0.1,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          shape: d % 2 === 0 ? 'streak' : 'smoke_puff',
          glow: d === 0,
          priority: 'normal',
        });
      }
      return;
    }

    if (heroClass === 'arcanist') {
      const isCinder = weaponId === 'arcanist_cinderflare_rod';
      const isChrono = weaponId === 'arcanist_chronostar_scepter';
      const isRunebound = weaponId === 'arcanist_runebound_spire';
      const tipX = x + Math.cos(aimAngle) * 18;
      const tipY = y + Math.sin(aimAngle) * 18 - 4;
      if (isCinder || isChrono || isRunebound) {
        this.acquireParticle({
          x: tipX,
          y: tipY,
          vx: Math.cos(aimAngle) * 22,
          vy: Math.sin(aimAngle) * 22,
          color: isCinder ? '#F97316' : isChrono ? '#FDE047' : '#818CF8',
          secondaryColor: '#FFFFFF',
          size: isFinisher ? 5.2 : 3.6,
          bornAt: now,
          maxAgeMs: isFinisher ? 285 : 230,
          rotation: aimAngle,
          angularVelocity: 8,
          fadeInRatio: 0.12,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          shape: 'glyph_ring',
          blendMode: 'lighter',
          glow: true,
          priority: 'high',
        });
      }
      for (let i = 0; i < count; i++) {
        const a = aimAngle + (Math.random() - 0.5) * 1.3;
        const spd = 55 + Math.random() * 65;
        this.acquireParticle({
          x: tipX,
          y: tipY,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          color: isCinder ? '#F97316' : isChrono ? '#FDE047' : isRunebound ? '#38BDF8' : '#93C5FD',
          secondaryColor: '#FFFFFF',
          size: isFinisher ? 2.6 : 2.2,
          bornAt: now,
          maxAgeMs: 315,
          turbulence: 36,
          curveDrift: stepDir * (38 + Math.random() * 28),
          rotation: a,
          angularVelocity: 6,
          trailLength: 5,
          trailWidth: 1.5,
          fadeInRatio: 0.12,
          alphaCurve: 'easeOut',
          scaleCurve: 'easeOut',
          blendMode: 'lighter',
          shape: isCinder ? 'flame' : isChrono ? 'starburst' : isRunebound ? 'rune' : 'spark',
          glow: true,
          priority: 'normal',
        });
      }
      return;
    }

    // Cleric
    const isCenser = weaponId === 'cleric_solaris_censer';
    const isCrozier = weaponId === 'cleric_seraphim_crozier';
    const isDawnstar = weaponId === 'cleric_dawnstar_mace';
    const arcX = x + Math.cos(aimAngle) * 16;
    const arcY = y + Math.sin(aimAngle) * 16;
    if (isFinisher && (isCenser || isCrozier || isDawnstar)) {
      this.acquireParticle({
        x: arcX,
        y: arcY,
        vx: Math.cos(aimAngle) * 20,
        vy: Math.sin(aimAngle) * 20,
        color: isCenser ? '#34D399' : isCrozier ? '#FEF08A' : '#FACC15',
        secondaryColor: '#FFFFFF',
        size: 3.4,
        ringRadius: 5,
        ringMaxRadius: 24,
        ringLineWidth: 2,
        bornAt: now,
        maxAgeMs: 255,
        fadeInRatio: 0.1,
        alphaCurve: 'easeOut',
        shape: 'ring',
        blendMode: 'lighter',
        glow: true,
        priority: 'high',
      });
    }
    for (let i = 0; i < count; i++) {
      const a = aimAngle + ((i / Math.max(1, count - 1)) - 0.5) * 1.65 * stepDir;
      const spd = 55 + Math.random() * 60;
      this.acquireParticle({
        x: arcX,
        y: arcY,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 12,
        color: isCenser ? '#34D399' : isCrozier ? '#FEF08A' : isDawnstar ? '#FACC15' : '#E2E8F0',
        secondaryColor: '#FFFFFF',
        size: isFinisher ? 2.9 : 2.3,
        bornAt: now,
        maxAgeMs: 325,
        flutterAmplitude: 3.5,
        flutterFrequency: 2.2,
        curveDrift: stepDir * (40 + Math.random() * 28),
        trailLength: 5,
        trailWidth: 1.5,
        fadeInRatio: 0.12,
        alphaCurve: 'easeOut',
        scaleCurve: 'easeOut',
        blendMode: 'lighter',
        shape: isCenser
          ? i % 2 === 0
            ? 'smoke_puff'
            : 'petal'
          : isCrozier
            ? i % 2 === 0
              ? 'feather'
              : 'cross'
            : isDawnstar
              ? 'starburst'
              : 'spark',
        glow: true,
        priority: 'normal',
      });
    }
  }

  /**
   * Emits subtle viewport-wide ambient atmospheric particles tailored to the active dungeon biome
   * with organic curl turbulence and layered depth.
   */
  public spawnBiomeAmbientMotes(
    biome: BiomeId,
    bounds: { left: number; right: number; top: number; bottom: number },
    now: number = performance.now()
  ): void {
    if (now - this.biomeLastSpawn < 85) return;
    this.biomeLastSpawn = now;

    const w = Math.max(120, bounds.right - bounds.left);
    const h = Math.max(120, bounds.bottom - bounds.top);
    const rx = bounds.left + Math.random() * w;
    const ry = bounds.top + Math.random() * h;

    if (biome === 'ember') {
      const roll = Math.random();
      const isAsh = roll > 0.6;
      const isHaze = roll > 0.84;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: (Math.random() - 0.3) * 16,
        vy: isAsh ? 12 + Math.random() * 12 : -22 - Math.random() * 20,
        color: isHaze ? '#4B5563' : isAsh ? '#6B7280' : roll > 0.3 ? '#F97316' : '#FDE047',
        secondaryColor: isAsh ? '#9CA3AF' : '#FFFFFF',
        colorMid: isAsh || isHaze ? undefined : '#EF4444',
        colorEnd: isAsh || isHaze ? '#1F2937' : '#7F1D1D',
        size: isHaze ? 3.5 : isAsh ? 2.1 : 1.7 + Math.random() * 1.1,
        bornAt: now,
        maxAgeMs: 1450 + Math.random() * 650,
        fadeInRatio: 0.2,
        turbulence: 28,
        flutterAmplitude: isAsh ? 6 : 2.5,
        flutterFrequency: isAsh ? 1.8 : 2.6,
        alphaStart: isHaze ? 0.28 : isAsh ? 0.55 : 0.85,
        alphaEnd: 0,
        blendMode: !isAsh && !isHaze ? 'lighter' : undefined,
        shape: isHaze ? 'smoke_puff' : isAsh ? 'leaf' : 'ember',
        glow: !isAsh && !isHaze,
        priority: 'low',
      });
    } else if (biome === 'catacombs') {
      const isFrostMist = Math.random() > 0.72;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: -8 + (Math.random() - 0.5) * 12,
        vy: isFrostMist ? -4 - Math.random() * 6 : 14 + Math.random() * 16,
        color: isFrostMist ? '#7DD3FC' : Math.random() > 0.4 ? '#BAE6FD' : '#E0F2FE',
        secondaryColor: '#FFFFFF',
        size: isFrostMist ? 3.8 : 1.6 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 1650 + Math.random() * 600,
        fadeInRatio: 0.22,
        turbulence: 22,
        flutterAmplitude: isFrostMist ? 2 : 6,
        flutterFrequency: 1.7,
        alphaStart: isFrostMist ? 0.24 : 0.72,
        alphaEnd: 0,
        rotation: Math.random() * Math.PI,
        angularVelocity: 1.5,
        shape: isFrostMist ? 'smoke_puff' : Math.random() > 0.4 ? 'crystal' : 'diamond',
        glow: !isFrostMist,
        priority: 'low',
      });
    } else if (biome === 'void') {
      const roll = Math.random();
      const isFork = roll > 0.88;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: (Math.random() - 0.5) * 10,
        vy: -10 - Math.random() * 14,
        color: isFork ? '#E879F9' : roll > 0.45 ? '#A855F7' : '#C084FC',
        secondaryColor: isFork ? '#FFFFFF' : '#3B0764',
        size: isFork ? 2.4 : 1.8 + Math.random() * 1.3,
        bornAt: now,
        maxAgeMs: isFork ? 340 : 1400 + Math.random() * 500,
        fadeInRatio: 0.22,
        turbulence: 26,
        alphaStart: 0.68,
        alphaEnd: 0,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: 2.5,
        blendMode: isFork ? 'lighter' : undefined,
        shape: isFork ? 'lightning_fork' : roll > 0.55 ? 'glyph_ring' : roll > 0.25 ? 'crescent' : 'rune',
        glow: true,
        priority: 'low',
      });
    } else if (biome === 'astral') {
      const isGlyph = Math.random() > 0.68;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: (Math.random() - 0.5) * 8,
        vy: -6 - Math.random() * 10,
        color: Math.random() > 0.5 ? '#38BDF8' : '#FDE047',
        secondaryColor: '#FFFFFF',
        size: isGlyph ? 2.4 : 1.7 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 1350 + Math.random() * 600,
        fadeInRatio: 0.3,
        turbulence: 18,
        pulseRate: 0.012,
        alphaStart: 0.75,
        alphaEnd: 0,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: isGlyph ? 3.2 : 1.2,
        blendMode: 'lighter',
        shape: isGlyph ? 'glyph_ring' : Math.random() > 0.45 ? 'starburst' : 'crystal',
        glow: true,
        priority: 'low',
      });
    } else if (biome === 'hymns' || biome === 'reliquary' || biome === 'scripture' || biome === 'nave' || biome === 'wardengate') {
      const isFeather = biome === 'hymns' || biome === 'nave';
      const isPetal = (biome === 'hymns' || biome === 'wardengate') && Math.random() > 0.5;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: (Math.random() - 0.5) * 10,
        vy: isFeather || isPetal ? 10 + Math.random() * 10 : -12 - Math.random() * 10,
        color: biome === 'scripture' ? '#C084FC' : isPetal ? '#FEF08A' : '#FDE68A',
        secondaryColor: '#FFFFFF',
        size: 1.8 + Math.random() * 1.1,
        bornAt: now,
        maxAgeMs: 1500 + Math.random() * 500,
        fadeInRatio: 0.25,
        turbulence: 20,
        flutterAmplitude: isFeather || isPetal ? 6 : 3,
        flutterFrequency: 1.6,
        alphaStart: 0.65,
        alphaEnd: 0,
        shape: isPetal ? 'petal' : isFeather ? 'feather' : biome === 'scripture' ? 'rune' : 'dust',
        glow: biome !== 'reliquary',
        priority: 'low',
      });
    } else if (biome === 'overworld') {
      // Verdant Borderlands open world: subtle sunlit leaves, meadow pollen, lake mist & quarry dust
      const roll = Math.random();
      const inWoods = rx < 1650 && ry < 1350;
      const inQuarry = rx >= 1980 && ry < 1350;
      const inLake = rx < 1700 && ry >= 1450;
      const inSanctum = rx >= 1980 && ry >= 1450;

      if (inSanctum && roll > 0.48) {
        this.acquireParticle({
          x: rx,
          y: ry,
          vx: (Math.random() - 0.5) * 8,
          vy: -8 - Math.random() * 8,
          color: roll > 0.74 ? '#B8A9E0' : '#9B8AC7',
          secondaryColor: '#EAE4F8',
          size: 1.5 + Math.random() * 0.7,
          bornAt: now,
          maxAgeMs: 1700 + Math.random() * 500,
          fadeInRatio: 0.3,
          turbulence: 18,
          flutterAmplitude: 3.5,
          flutterFrequency: 1.7,
          alphaStart: 0.44,
          alphaEnd: 0,
          shape: 'rune',
          glow: false,
          priority: 'low',
        });
      } else if (inLake && roll > 0.5) {
        this.acquireParticle({
          x: rx,
          y: ry,
          vx: 11 + Math.random() * 9,
          vy: (Math.random() - 0.5) * 6,
          color: roll > 0.78 ? '#BCE0E6' : '#96C7D1',
          secondaryColor: '#E4F3F6',
          size: 1.4 + Math.random() * 0.7,
          bornAt: now,
          maxAgeMs: 1550 + Math.random() * 500,
          fadeInRatio: 0.28,
          turbulence: 20,
          flutterAmplitude: 4,
          flutterFrequency: 1.9,
          alphaStart: 0.38,
          alphaEnd: 0,
          shape: 'dust',
          glow: false,
          priority: 'low',
        });
      } else if (inQuarry && roll > 0.48) {
        this.acquireParticle({
          x: rx,
          y: ry,
          vx: 9 + Math.random() * 10,
          vy: -5 - Math.random() * 6,
          color: roll > 0.75 ? '#D6B274' : '#B89459',
          secondaryColor: '#EFE0BE',
          size: 1.4 + Math.random() * 0.7,
          bornAt: now,
          maxAgeMs: 1550 + Math.random() * 500,
          fadeInRatio: 0.28,
          turbulence: 16,
          flutterAmplitude: 2.5,
          flutterFrequency: 1.4,
          alphaStart: 0.4,
          alphaEnd: 0,
          shape: 'dust',
          glow: false,
          priority: 'low',
        });
      } else {
        const isFirefly = inWoods && roll > 0.76;
        const isLeaf = !isFirefly && roll > 0.62;
        const isPetal = !isFirefly && !isLeaf && roll > 0.44;
        this.acquireParticle({
          x: rx,
          y: ry,
          vx: isLeaf || isPetal ? 13 + Math.random() * 11 : (Math.random() - 0.35) * 9,
          vy: isLeaf || isPetal ? 7 + Math.random() * 7 : -6 - Math.random() * 8,
          color: isFirefly ? '#D9EA8C' : isLeaf ? '#679954' : isPetal ? '#EAD68A' : '#E8DCAC',
          secondaryColor: isFirefly ? '#F3F7C6' : isLeaf ? '#8AB46B' : '#F6E8B8',
          size: isFirefly ? 2.0 : isLeaf ? 1.9 : isPetal ? 1.6 : 1.3 + Math.random() * 0.7,
          bornAt: now,
          maxAgeMs: 1650 + Math.random() * 550,
          fadeInRatio: 0.28,
          turbulence: isFirefly ? 22 : 16,
          flutterAmplitude: isLeaf || isPetal ? 6 : 3,
          flutterFrequency: 1.6,
          alphaStart: isFirefly ? 0.52 : isLeaf || isPetal ? 0.48 : 0.36,
          alphaEnd: 0,
          shape: isLeaf ? 'leaf' : isPetal ? 'petal' : 'dust',
          glow: isFirefly,
          priority: 'low',
        });
      }
    } else {
      // 'courtyard' (Tavern / Floor 1 Sunken Courtyard): drifting green leaves, sunlit petals & dust motes
      const roll = Math.random();
      const isLeaf = roll > 0.68;
      const isPetal = !isLeaf && roll > 0.48;
      this.acquireParticle({
        x: rx,
        y: ry,
        vx: isLeaf || isPetal ? 14 + Math.random() * 10 : (Math.random() - 0.5) * 8,
        vy: isLeaf || isPetal ? 11 + Math.random() * 10 : -7 - Math.random() * 8,
        color: isLeaf ? '#4ADE80' : isPetal ? '#FDE68A' : '#FEF3C7',
        secondaryColor: isLeaf ? '#BBF7D0' : '#FFFFFF',
        size: isLeaf ? 2.1 : isPetal ? 1.9 : 1.5 + Math.random(),
        bornAt: now,
        maxAgeMs: 1550 + Math.random() * 500,
        fadeInRatio: 0.25,
        turbulence: 18,
        flutterAmplitude: isLeaf || isPetal ? 6 : 2.5,
        flutterFrequency: 1.8,
        alphaStart: isLeaf || isPetal ? 0.68 : 0.5,
        alphaEnd: 0,
        shape: isLeaf ? 'leaf' : isPetal ? 'petal' : 'dust',
        glow: !isLeaf && !isPetal,
        priority: 'low',
      });
    }
  }

  /**
   * Emits biome-themed rising embers & curling smoke wisps above visible dungeon wall torches.
   */
  public spawnTorchEmbers(
    tx: number,
    ty: number,
    now: number = performance.now(),
    biome: BiomeId = 'courtyard'
  ): void {
    const key = `${Math.round(tx)}_${Math.round(ty)}`;
    const last = this.torchLastSpawn.get(key) || 0;
    if (now - last < 200) return;
    this.torchLastSpawn.set(key, now);
    if (this.torchLastSpawn.size > 160) this.torchLastSpawn.clear();

    const isSmoke = Math.random() > 0.62;
    const isColdSoul = biome === 'catacombs';
    const isVoidTorch = biome === 'void';
    const isHolyTorch = biome === 'hymns' || biome === 'nave' || biome === 'wardengate';

    const emberColor = isColdSoul
      ? '#7DD3FC'
      : isVoidTorch
        ? '#C084FC'
        : isHolyTorch
          ? '#FEF08A'
          : Math.random() > 0.4
            ? '#F97316'
            : '#FDE047';
    const emberEnd = isColdSoul
      ? '#0369A1'
      : isVoidTorch
        ? '#4C1D95'
        : isHolyTorch
          ? '#B45309'
          : '#991B1B';

    this.acquireParticle({
      x: tx + (Math.random() - 0.5) * 4,
      y: ty - 7,
      vx: (Math.random() - 0.5) * 10,
      vy: isSmoke ? -16 - Math.random() * 10 : -24 - Math.random() * 15,
      color: isSmoke ? '#64748B' : emberColor,
      secondaryColor: isSmoke ? '#94A3B8' : '#FFFFFF',
      colorEnd: isSmoke ? '#1E293B' : emberEnd,
      size: isSmoke ? 2.4 : 1.5,
      bornAt: now,
      maxAgeMs: isSmoke ? 540 : 420,
      turbulence: 28,
      alphaStart: isSmoke ? 0.38 : 0.88,
      alphaEnd: 0,
      blendMode: isSmoke ? undefined : 'lighter',
      trailLength: !isSmoke && Math.random() > 0.5 ? 3 : 0,
      shape: isSmoke ? 'smoke_puff' : 'ember',
      glow: !isSmoke,
      priority: 'low',
    });
  }

  /**
   * Emits biome-themed ground dust, crystals, petals, or crimson/haste sparks behind moving players.
   */
  public spawnFootstepDust(
    playerId: string,
    x: number,
    y: number,
    moveAngle: number,
    biome: BiomeId,
    now: number = performance.now(),
    opts?: { crimsonFrenzy?: boolean; hasted?: boolean }
  ): void {
    const last = this.footstepLastSpawn.get(playerId) || 0;
    const interval = opts?.crimsonFrenzy || opts?.hasted ? 110 : 165;
    if (now - last < interval) return;
    this.footstepLastSpawn.set(playerId, now);

    const isCrimson = Boolean(opts?.crimsonFrenzy);
    const isHasted = Boolean(opts?.hasted);

    const color = isCrimson
      ? Math.random() > 0.4
        ? '#EF4444'
        : '#FEF08A'
      : isHasted
        ? '#38BDF8'
        : biome === 'catacombs'
          ? '#BAE6FD'
          : biome === 'ember'
            ? '#FB923C'
            : biome === 'void'
              ? '#A855F7'
              : biome === 'astral'
                ? '#60A5FA'
                : biome === 'hymns' || biome === 'nave'
                  ? '#FDE68A'
                  : '#94A3B8';
    const shape: ParticleShape = isCrimson
      ? 'ember'
      : isHasted
        ? 'streak'
        : biome === 'catacombs'
          ? 'crystal'
          : biome === 'ember' && Math.random() > 0.5
            ? 'ember'
            : biome === 'void' && Math.random() > 0.55
              ? 'rune'
              : biome === 'courtyard' && Math.random() > 0.65
                ? 'leaf'
                : 'dust';

    this.acquireParticle({
      x: x - Math.cos(moveAngle) * 5 + (Math.random() - 0.5) * 4,
      y: y + 10 + (Math.random() - 0.5) * 2,
      vx: -Math.cos(moveAngle) * (isCrimson || isHasted ? 28 : 14) + (Math.random() - 0.5) * 10,
      vy: -6 - Math.random() * 8,
      color,
      secondaryColor: '#FFFFFF',
      colorEnd: isCrimson ? '#7F1D1D' : '#334155',
      size: isCrimson ? 2.3 : 2.1 + Math.random() * 0.8,
      startScale: 0.75,
      endScale: 1.25,
      bornAt: now,
      maxAgeMs: isCrimson ? 320 : 280,
      friction: 0.9,
      turbulence: isCrimson ? 24 : 0,
      alphaStart: isCrimson || isHasted ? 0.72 : 0.45,
      alphaEnd: 0,
      blendMode: isCrimson || isHasted ? 'lighter' : undefined,
      trailLength: isCrimson ? 3 : 0,
      shape,
      glow: shape !== 'dust' && shape !== 'leaf',
      priority: 'low',
    });
  }

  /**
   * Emits varied, rate-limited status particles on afflicted enemies.
   */
  public spawnEnemyStatusMote(
    enemyId: string,
    x: number,
    y: number,
    radius: number,
    status: 'burned' | 'frozen' | 'shocked' | 'poisoned' | 'bleeding' | 'stunned' | 'chrono',
    now: number = performance.now()
  ): void {
    const key = `${enemyId}_${status}`;
    const last = this.statusMoteLastSpawn.get(key) || 0;
    if (now - last < 200) return;
    this.statusMoteLastSpawn.set(key, now);
    if (this.statusMoteLastSpawn.size > 300) this.statusMoteLastSpawn.clear();

    const ox = x + (Math.random() - 0.5) * radius * 1.1;
    const oy = y + (Math.random() - 0.5) * radius * 0.8;

    if (status === 'burned') {
      const isSmoke = Math.random() > 0.55;
      this.acquireParticle({
        x: ox,
        y: oy,
        vx: (Math.random() - 0.5) * 14,
        vy: -26 - Math.random() * 18,
        color: isSmoke ? '#6B7280' : Math.random() > 0.4 ? '#F97316' : '#EF4444',
        secondaryColor: isSmoke ? '#9CA3AF' : '#FEF08A',
        colorEnd: isSmoke ? '#1F2937' : '#7F1D1D',
        size: isSmoke ? 2.4 : 2.0,
        bornAt: now,
        maxAgeMs: 360,
        turbulence: 34,
        blendMode: isSmoke ? undefined : 'lighter',
        shape: isSmoke ? 'smoke_puff' : 'ember',
        glow: !isSmoke,
        priority: 'normal',
      });
    } else if (status === 'frozen') {
      this.acquireParticle({
        x: ox,
        y: oy - 4,
        vx: (Math.random() - 0.5) * 12,
        vy: 12 + Math.random() * 10,
        color: '#BAE6FD',
        secondaryColor: '#FFFFFF',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 420,
        flutterAmplitude: 4,
        flutterFrequency: 2.2,
        shape: Math.random() > 0.4 ? 'crystal' : 'diamond',
        glow: true,
        priority: 'normal',
      });
    } else if (status === 'shocked') {
      this.acquireParticle({
        x: ox,
        y: oy,
        vx: (Math.random() - 0.5) * 38,
        vy: (Math.random() - 0.5) * 38,
        color: Math.random() > 0.5 ? '#FDE047' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.1,
        bornAt: now,
        maxAgeMs: 170,
        rotation: Math.random() * Math.PI * 2,
        blendMode: 'lighter',
        shape: Math.random() > 0.45 ? 'lightning_fork' : 'bolt',
        glow: true,
        priority: 'normal',
      });
    } else if (status === 'poisoned') {
      const isMist = Math.random() > 0.5;
      this.acquireParticle({
        x: ox,
        y: oy,
        vx: (Math.random() - 0.5) * 10,
        vy: -18 - Math.random() * 14,
        color: '#4ADE80',
        secondaryColor: '#BBF7D0',
        colorEnd: '#064E3B',
        size: isMist ? 2.4 : 2.0,
        bornAt: now,
        maxAgeMs: 400,
        turbulence: 26,
        shape: isMist ? 'smoke_puff' : 'splatter',
        glow: false,
        priority: 'normal',
      });
    } else if (status === 'stunned') {
      this.acquireParticle({
        x,
        y: y - radius - 6,
        vx: 0,
        vy: 0,
        color: '#FBBF24',
        secondaryColor: '#FFFFFF',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 360,
        orbitCenterX: x,
        orbitCenterY: y - radius - 6,
        orbitRadius: 10,
        orbitSpeed: 6.5,
        orbitAngle: Math.random() * Math.PI * 2,
        orbitEccentricity: 0.45,
        shape: 'starburst',
        glow: true,
        priority: 'normal',
      });
    } else if (status === 'chrono') {
      this.acquireParticle({
        x,
        y,
        vx: (Math.random() - 0.5) * 10,
        vy: -12,
        color: '#38BDF8',
        secondaryColor: '#FDE047',
        size: 2.4,
        bornAt: now,
        maxAgeMs: 380,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: 5,
        shape: 'glyph_ring',
        glow: true,
        priority: 'normal',
      });
    } else {
      // bleeding
      this.acquireParticle({
        x: ox,
        y: oy,
        vx: (Math.random() - 0.5) * 20,
        vy: 10 + Math.random() * 18,
        color: '#DC2626',
        secondaryColor: '#FCA5A5',
        size: 1.9,
        bornAt: now,
        maxAgeMs: 360,
        gravity: 165,
        bounceY: y + radius * 0.8,
        squashOnBounce: true,
        shape: Math.random() > 0.5 ? 'splatter' : 'droplet',
        glow: false,
        priority: 'normal',
      });
    }
  }

  /**
   * Emits wood/stone splinters and dust clouds when destructible crates or barrels break.
   */
  public spawnPropBreakBurst(
    x: number,
    y: number,
    _kind: string = 'crate',
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 75;
      const isDust = i % 3 === 0;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 28,
        color: isDust ? '#94A3B8' : i % 2 === 0 ? '#B45309' : '#D97706',
        secondaryColor: '#FDE68A',
        colorEnd: '#451A03',
        size: isDust ? 3.2 : 2.1,
        bornAt: now,
        maxAgeMs: isDust ? 380 : 420,
        gravity: isDust ? -10 : 185,
        bounceY: isDust ? undefined : y + 10,
        squashOnBounce: !isDust,
        friction: 0.91,
        rotation: a,
        angularVelocity: (Math.random() - 0.5) * 12,
        shape: isDust ? 'smoke_puff' : 'shard',
        glow: false,
        priority: 'normal',
      });
    }
  }

  /**
   * Emits sparkling bouncing gold glints when collecting coins.
   */
  public spawnGoldPickupBurst(x: number, y: number, now: number = performance.now()): void {
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 28 + Math.random() * 48;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        color: i % 2 === 0 ? '#FDE047' : '#F59E0B',
        secondaryColor: '#FFFFFF',
        size: 2.0 + Math.random() * 0.8,
        bornAt: now,
        maxAgeMs: 440 + Math.random() * 160,
        gravity: 175,
        bounceY: y + 10,
        squashOnBounce: true,
        subEmitOnBounce: i === 0 ? 'spark' : undefined,
        subEmitCount: 2,
        friction: 0.94,
        blendMode: 'lighter',
        shape: i % 2 === 0 ? 'diamond' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * Emits ascending celebratory crystals/runes/feathers for Relic, Scroll, or Level-Up events.
   */
  public spawnLootPickupBurst(
    x: number,
    y: number,
    color: string = '#C084FC',
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color,
      size: 4,
      ringRadius: 4,
      ringMaxRadius: 34,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    const shapes: ParticleShape[] = ['crystal', 'starburst', 'petal', 'glyph_ring'];
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      this.acquireParticle({
        x: x + Math.cos(a) * 10,
        y: y + Math.sin(a) * 6,
        vx: Math.cos(a) * 32,
        vy: -32 - Math.random() * 28,
        color: i % 2 === 0 ? color : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.3,
        bornAt: now,
        maxAgeMs: 520 + Math.random() * 180,
        flutterAmplitude: 4,
        flutterFrequency: 2.0,
        turbulence: 18,
        rotation: a,
        angularVelocity: 4,
        blendMode: 'lighter',
        shape: shapes[i % shapes.length],
        glow: true,
        priority: 'high',
      });
    }
  }

  // =========================================================================
  // HERO CLASS SPECIFIC VISUAL EFFECTS (VANGUARD, RANGER, ARCANIST, CLERIC)
  // =========================================================================

  /**
   * Spawns an inward-attracting suction vortex at the dash starting position.
   * Pulls class-themed energy, dust, or runes radially inward with spiral bias
   * into a collapsing ring and convergence flash.
   */
  public spawnDashInwardSuction(
    heroClass: HeroClassId,
    fromX: number,
    fromY: number,
    now: number = performance.now()
  ): void {
    const primaryColor =
      heroClass === 'vanguard'
        ? '#94A3B8'
        : heroClass === 'ranger'
          ? '#34D399'
          : heroClass === 'arcanist'
            ? '#C084FC'
            : '#FDE047';
    const secondaryColor =
      heroClass === 'vanguard'
        ? '#CBD5E1'
        : heroClass === 'ranger'
          ? '#86EFAC'
          : heroClass === 'arcanist'
            ? '#38BDF8'
            : '#FEF9C3';
    const suctionEndColor =
      heroClass === 'vanguard'
        ? '#334155'
        : heroClass === 'ranger'
          ? '#059669'
          : heroClass === 'arcanist'
            ? '#312E81'
            : '#D97706';

    // 1. Contracting suction ring collapsing toward launch center (subtle grounded dust ring for Vanguard)
    this.acquireParticle({
      x: fromX,
      y: heroClass === 'vanguard' ? fromY + 6 : fromY,
      vx: 0,
      vy: 0,
      color: primaryColor,
      colorEnd: secondaryColor,
      size: 3,
      ringRadius: heroClass === 'vanguard' ? 18 : 26,
      ringMaxRadius: 2,
      ringLineWidth: heroClass === 'vanguard' ? 1.5 : 2,
      bornAt: now,
      maxAgeMs: heroClass === 'vanguard' ? 170 : 220,
      shape: 'ring',
      alphaStart: heroClass === 'vanguard' ? 0.55 : 0.9,
      alphaEnd: 0,
      alphaCurve: 'easeOut',
      glow: heroClass !== 'vanguard',
      priority: 'high',
    });

    // 2. Radial inward-attracted vortex particles spiraling into starting position
    const count = heroClass === 'vanguard' ? 7 : 10;
    const spiralBias =
      heroClass === 'arcanist'
        ? 0.85
        : heroClass === 'ranger'
          ? 0.72
          : heroClass === 'cleric'
            ? 0.58
            : 0.25;

    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.25;
      const dist = (heroClass === 'vanguard' ? 16 : 22) + Math.random() * 10;
      const px = fromX + Math.cos(a) * dist;
      const py = (heroClass === 'vanguard' ? fromY + 6 : fromY) + Math.sin(a) * dist * (heroClass === 'vanguard' ? 0.55 : 1);
      const shape: ParticleShape =
        heroClass === 'vanguard'
          ? i % 2 === 0
            ? 'smoke'
            : 'streak'
          : heroClass === 'ranger'
            ? i % 2 === 0
              ? 'diamond'
              : 'streak'
            : heroClass === 'arcanist'
              ? i % 2 === 0
                ? 'rune'
                : 'diamond'
              : i % 2 === 0
                ? 'cross'
                : 'diamond';

      this.acquireParticle({
        x: px,
        y: py,
        vx: -Math.sin(a) * 28,
        vy: Math.cos(a) * 28,
        color: i % 2 === 0 ? primaryColor : secondaryColor,
        colorEnd: suctionEndColor,
        secondaryColor: '#FFFFFF',
        size: 2.0 + Math.random() * 0.8,
        startScale: 1.25,
        endScale: 0.3,
        scaleCurve: 'easeIn',
        bornAt: now,
        maxAgeMs: 220 + Math.random() * 70,
        attractX: fromX,
        attractY: fromY,
        attractStrength: 390,
        attractMinDist: 3,
        attractSpiralBias: spiralBias,
        friction: 0.92,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        rotation: a,
        angularVelocity: (i % 2 === 0 ? 1 : -1) * 8,
        shape,
        alphaStart: 0.9,
        alphaEnd: 0,
        fadeInRatio: 0.12,
        glow: i % 2 === 0,
        priority: 'high',
      });
    }

    // 3. Delayed center convergence pinpoint flash
    this.acquireParticle({
      x: fromX,
      y: fromY,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      colorEnd: primaryColor,
      secondaryColor,
      size: 3.5,
      startScale: 0.45,
      endScale: 1.35,
      bornAt: now + 65,
      maxAgeMs: 170,
      rotation: Math.PI / 4,
      angularVelocity: 6,
      shape: 'starburst',
      alphaStart: 0.9,
      alphaEnd: 0,
      glow: true,
      priority: 'high',
    });
  }

  /**
   * Emits subtle kinetic wake particles (sparks, dust, wind motes) that complement
   * the hero-silhouette afterimages along an active dash trajectory.
   */
  public spawnClassDashTrailStep(
    heroClass: HeroClassId,
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    const backX = -Math.cos(angle);
    const backY = -Math.sin(angle);
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    const lat = (Math.random() - 0.5) * 14;

    if (heroClass === 'vanguard') {
      this.acquireParticle({
        x: x + backX * 6 + perpX * lat * 0.5,
        y: y + 8 + (Math.random() - 0.5) * 3,
        vx: backX * 26 + (Math.random() - 0.5) * 14,
        vy: backY * 20 - 6,
        color: '#94A3B8',
        colorEnd: '#334155',
        size: 3.1,
        startScale: 0.7,
        endScale: 1.5,
        bornAt: now,
        maxAgeMs: 250,
        friction: 0.89,
        shape: 'smoke',
        alphaStart: 0.45,
        alphaEnd: 0,
        alphaCurve: 'easeOut',
        priority: 'normal',
      });
      this.acquireParticle({
        x: x + backX * 4 + perpX * lat,
        y: y + backY * 4 + perpY * lat,
        vx: backX * (55 + Math.random() * 30),
        vy: backY * (55 + Math.random() * 30),
        color: Math.random() > 0.35 ? '#FDE047' : '#EF4444',
        colorEnd: '#CBD5E1',
        size: 1.8,
        bornAt: now,
        maxAgeMs: 185,
        friction: 0.88,
        rotation: angle,
        stretchWithVelocity: true,
        stretchFactor: 0.009,
        shape: 'streak',
        alphaStart: 0.8,
        alphaEnd: 0,
        glow: true,
        priority: 'normal',
      });
      return;
    }

    const primary =
      heroClass === 'ranger'
        ? '#34D399'
        : heroClass === 'arcanist'
          ? '#C084FC'
          : '#FACC15';
    const secondary =
      heroClass === 'ranger'
        ? '#ECFDF5'
        : heroClass === 'arcanist'
          ? '#38BDF8'
          : '#FEF9C3';

    this.acquireParticle({
      x: x + backX * 6 + perpX * lat,
      y: y + backY * 6 + perpY * lat,
      vx: backX * (38 + Math.random() * 24),
      vy: backY * (38 + Math.random() * 24),
      color: secondary,
      colorEnd: primary,
      size: 2.0,
      bornAt: now,
      maxAgeMs: 240,
      friction: 0.9,
      stretchWithVelocity: true,
      stretchFactor: 0.008,
      shape: 'streak',
      alphaStart: 0.78,
      alphaEnd: 0,
      glow: true,
      priority: 'normal',
    });

    this.acquireParticle({
      x: x + perpX * lat * 0.8,
      y: y + perpY * lat * 0.8,
      vx: backX * 14 + (Math.random() - 0.5) * 18,
      vy: backY * 14 - (heroClass === 'cleric' ? 12 : 4),
      color: primary,
      colorEnd: secondary,
      size: 1.8,
      startScale: 1.0,
      endScale: 0.25,
      bornAt: now,
      maxAgeMs: 280,
      drag: 0.07,
      rotation: Math.random() * Math.PI * 2,
      angularVelocity: (Math.random() - 0.5) * 7,
      shape: heroClass === 'arcanist' ? 'rune' : heroClass === 'cleric' ? 'spark' : 'diamond',
      alphaStart: 0.65,
      alphaEnd: 0,
      glow: true,
      priority: 'normal',
    });
  }

  /**
   * Universal class-themed procedural dash burst paired with sprite afterimages:
   * 1) Inward suction vortex & takeoff dust/sparks at starting point.
   * 2) Kinetic slipstream sparks & wind-slices along the dash trajectory.
   * 3) Snappy arrival shock-ring & skid burst synchronized with landing at (toX, toY).
   */
  public spawnClassDashEffect(
    heroClass: HeroClassId,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 1. Takeoff inward suction vortex
    this.spawnDashInwardSuction(heroClass, fromX, fromY, now);

    const primary =
      heroClass === 'vanguard'
        ? '#CBD5E1'
        : heroClass === 'ranger'
          ? '#34D399'
          : heroClass === 'arcanist'
            ? '#A855F7'
            : '#FACC15';
    const accent =
      heroClass === 'vanguard'
        ? '#F59E0B'
        : heroClass === 'ranger'
          ? '#A7F3D0'
          : heroClass === 'arcanist'
            ? '#38BDF8'
            : '#FEF9C3';
    const fadeEnd =
      heroClass === 'vanguard'
        ? '#334155'
        : heroClass === 'ranger'
          ? '#065F46'
          : heroClass === 'arcanist'
            ? '#312E81'
            : '#B45309';

    // Takeoff kickback dust / wind puff opposite dash direction
    for (let i = 0; i < 4; i++) {
      const kickAngle = angle + Math.PI + (Math.random() - 0.5) * 0.95;
      const spd = 28 + Math.random() * 28;
      this.acquireParticle({
        x: fromX + (Math.random() - 0.5) * 8,
        y: fromY + 6 + (Math.random() - 0.5) * 4,
        vx: Math.cos(kickAngle) * spd,
        vy: Math.sin(kickAngle) * spd - 5,
        color: heroClass === 'vanguard' ? '#94A3B8' : primary,
        colorEnd: fadeEnd,
        size: heroClass === 'vanguard' ? 3.6 : 2.8,
        startScale: 0.75,
        endScale: 1.55,
        bornAt: now,
        maxAgeMs: 250,
        friction: 0.89,
        shape: 'smoke',
        alphaStart: 0.52,
        alphaEnd: 0,
        alphaCurve: 'easeOut',
        priority: 'normal',
      });
    }

    // 2. Kinetic speed streaks & sparkling motes staggered along dash path
    const streakCount = heroClass === 'vanguard' ? 8 : 9;
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    for (let i = 0; i < streakCount; i++) {
      const t = i / (streakCount - 1);
      const lat = (Math.random() - 0.5) * 18;
      const px = fromX + (toX - fromX) * t + perpX * lat;
      const py = fromY + (toY - fromY) * t + perpY * lat;
      const spd = 55 + Math.random() * 48;
      this.acquireParticle({
        x: px,
        y: py,
        vx: -Math.cos(angle) * spd,
        vy: -Math.sin(angle) * spd,
        color: i % 2 === 0 ? accent : primary,
        colorEnd: fadeEnd,
        secondaryColor: '#FFFFFF',
        size: heroClass === 'vanguard' ? 2.1 : 1.9,
        bornAt: now + Math.round(t * 50),
        maxAgeMs: 220 + Math.round(t * 60),
        friction: 0.89,
        rotation: angle,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: 'streak',
        alphaStart: 0.85,
        alphaEnd: 0,
        glow: true,
        priority: 'high',
      });
    }

    // 3. Arrival shockwave ring + crisp landing brake burst (synced with ~75ms visual landing)
    const arrivalAt = now + 72;
    this.acquireParticle({
      x: toX,
      y: heroClass === 'vanguard' ? toY + 6 : toY,
      vx: 0,
      vy: 0,
      color: accent,
      colorEnd: primary,
      secondaryColor: '#FFFFFF',
      size: 2.5,
      ringRadius: 5,
      ringMaxRadius: heroClass === 'vanguard' ? 24 : 28,
      ringLineWidth: heroClass === 'vanguard' ? 2.2 : 1.8,
      bornAt: arrivalAt,
      maxAgeMs: 210,
      shape: 'ring',
      alphaStart: 0.85,
      alphaEnd: 0,
      alphaCurve: 'easeOut',
      glow: true,
      priority: 'high',
    });

    // Forward crescent / blink snap right at arrival
    if (heroClass === 'arcanist') {
      this.acquireParticle({
        x: toX,
        y: toY - 2,
        vx: 0,
        vy: 0,
        color: '#38BDF8',
        colorEnd: '#A855F7',
        secondaryColor: '#FFFFFF',
        size: 4.5,
        startScale: 1.15,
        endScale: 0.3,
        bornAt: arrivalAt,
        maxAgeMs: 220,
        rotation: 0,
        angularVelocity: 11,
        shape: 'starburst',
        alphaStart: 0.92,
        alphaEnd: 0,
        glow: true,
        priority: 'high',
      });
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 + 0.3;
        this.acquireParticle({
          x: toX + Math.cos(a) * 14,
          y: toY + Math.sin(a) * 14,
          vx: Math.cos(a) * 26,
          vy: Math.sin(a) * 26,
          color: i % 2 === 0 ? '#C084FC' : '#38BDF8',
          colorEnd: '#312E81',
          size: 2.1,
          bornAt: arrivalAt,
          maxAgeMs: 250,
          friction: 0.9,
          shape: 'rune',
          glow: true,
          priority: 'normal',
        });
      }
    } else if (heroClass === 'ranger') {
      // Twin flanking wind crescents on landing
      for (const side of [-1, 1]) {
        const sAng = angle + side * 0.65;
        this.acquireParticle({
          x: toX + Math.cos(sAng) * 8,
          y: toY + Math.sin(sAng) * 8,
          vx: Math.cos(sAng) * 58,
          vy: Math.sin(sAng) * 58,
          color: '#A7F3D0',
          colorEnd: '#059669',
          size: 2.8,
          bornAt: arrivalAt,
          maxAgeMs: 210,
          friction: 0.88,
          rotation: sAng,
          shape: 'crescent',
          alphaStart: 0.85,
          alphaEnd: 0,
          glow: true,
          priority: 'high',
        });
      }
    } else if (heroClass === 'cleric') {
      // Radiant golden landing halo motes
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        this.acquireParticle({
          x: toX + Math.cos(a) * 8,
          y: toY + Math.sin(a) * 8,
          vx: Math.cos(a) * 34,
          vy: Math.sin(a) * 24 - 16,
          color: i % 2 === 0 ? '#FEF08A' : '#FACC15',
          colorEnd: '#D97706',
          secondaryColor: '#FFFFFF',
          size: 2.3,
          bornAt: arrivalAt,
          maxAgeMs: 280,
          gravity: -16,
          friction: 0.91,
          shape: i % 2 === 0 ? 'cross' : 'spark',
          glow: true,
          priority: 'high',
        });
      }
    } else {
      // Vanguard heavy boot skid dust + golden/steel impact sparks on arrival
      for (let i = 0; i < 5; i++) {
        const skidAng = angle + (Math.random() - 0.5) * 1.3;
        const spd = 24 + Math.random() * 34;
        this.acquireParticle({
          x: toX + (Math.random() - 0.5) * 8,
          y: toY + 8,
          vx: Math.cos(skidAng) * spd,
          vy: Math.sin(skidAng) * spd - 4,
          color: i % 2 === 0 ? '#CBD5E1' : '#64748B',
          colorEnd: '#1E293B',
          size: 3.4,
          startScale: 0.8,
          endScale: 1.55,
          bornAt: arrivalAt,
          maxAgeMs: 250,
          friction: 0.88,
          shape: 'smoke',
          alphaStart: 0.55,
          alphaEnd: 0,
          priority: 'normal',
        });
      }
      for (let i = 0; i < 4; i++) {
        const spAng = angle + (Math.random() - 0.5) * 1.1;
        this.acquireParticle({
          x: toX,
          y: toY + 2,
          vx: Math.cos(spAng) * (65 + Math.random() * 35),
          vy: Math.sin(spAng) * (65 + Math.random() * 35),
          color: i % 2 === 0 ? '#FDE047' : '#F87171',
          colorEnd: '#991B1B',
          size: 2.0,
          bornAt: arrivalAt,
          maxAgeMs: 185,
          friction: 0.87,
          rotation: spAng,
          stretchWithVelocity: true,
          stretchFactor: 0.008,
          shape: 'spark',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  /**
   * VANGUARD: Heavy kinetic cleave sweep with crescent arcs, steel shrapnel,
   * golden spark streaks, and expanding kinetic shockwave ring.
   */
  public spawnVanguardCleave(
    x: number,
    y: number,
    angle: number,
    isCrit: boolean = false,
    now: number = performance.now(),
    weaponId?: string | null
  ): void {
    const isHalberd = weaponId === 'vanguard_crimson_halberd';
    const isFlail = weaponId === 'vanguard_stormbreaker_flail';
    const isSunforged = weaponId === 'vanguard_sunforged_claymore';
    const count = isCrit ? 16 : 11;
    const ringColor = isHalberd
      ? isCrit
        ? '#FCA5A5'
        : '#EF4444'
      : isFlail
        ? isCrit
          ? '#FEF08A'
          : '#38BDF8'
        : isSunforged
          ? isCrit
            ? '#FDE047'
            : '#F59E0B'
          : isCrit
            ? '#FFFFFF'
            : '#CBD5E1';

    // 1. Kinetic shockwave ring sized to sweeping blade reach
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: ringColor,
      secondaryColor: '#FFFFFF',
      size: 3.5,
      ringRadius: 6,
      ringMaxRadius: isHalberd ? (isCrit ? 54 : 42) : isCrit ? 48 : 36,
      ringLineWidth: isCrit ? 2.8 : 2.2,
      bornAt: now,
      maxAgeMs: 235,
      shape: 'ring',
      priority: 'high',
      glow: true,
    });

    if (isCrit || isFlail) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: isFlail ? '#7DD3FC' : '#FFFFFF',
        secondaryColor: isHalberd ? '#EF4444' : isFlail ? '#FDE047' : isSunforged ? '#F59E0B' : '#94A3B8',
        size: isCrit ? 5.4 : 4.0,
        bornAt: now,
        maxAgeMs: 200,
        rotation: angle,
        angularVelocity: isFlail ? 10 : 6,
        shape: 'starburst',
        priority: isCrit ? 'critical' : 'high',
        glow: true,
      });
    }

    // 2. Heavy steel shards, sweeping crescents & directional spark streaks
    for (let i = 0; i < count; i++) {
      const spread = angle + (Math.random() - 0.5) * (isHalberd ? 1.55 : 1.35);
      const sp = (isCrit ? 145 : 95) + Math.random() * 80;
      const pColor = isHalberd
        ? i % 2 === 0
          ? '#EF4444'
          : '#FCA5A5'
        : isFlail
          ? i % 2 === 0
            ? '#38BDF8'
            : '#FDE047'
          : isSunforged
            ? i % 2 === 0
              ? '#F59E0B'
              : '#FDE047'
            : i % 2 === 0
              ? '#CBD5E1'
              : '#E2E8F0';
      this.acquireParticle({
        x: x + Math.cos(spread) * 6,
        y: y + Math.sin(spread) * 6,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color: pColor,
        secondaryColor: isHalberd ? '#FFFFFF' : isFlail ? '#E0F2FE' : isSunforged ? '#FEF08A' : '#FFFFFF',
        colorEnd: isHalberd ? '#7F1D1D' : isFlail ? '#0284C7' : isSunforged ? '#B45309' : '#64748B',
        size: 2.3 + Math.random() * 1.6,
        bornAt: now,
        maxAgeMs: 255 + Math.random() * 120,
        friction: 0.91,
        curveDrift: (spread >= angle ? 1 : -1) * (48 + Math.random() * 40),
        rotation: spread,
        angularVelocity: (Math.random() - 0.5) * 12,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        trailLength: isCrit ? 6 : 5,
        trailWidth: 1.7,
        fadeInRatio: 0.1,
        alphaCurve: 'easeOut',
        scaleCurve: 'easeOut',
        shape: isFlail
          ? i % 2 === 0
            ? 'spark'
            : 'streak'
          : i % 3 === 0
            ? 'crescent'
            : i % 3 === 1
              ? 'shard'
              : 'streak',
        glow: true,
        priority: isCrit ? 'critical' : 'high',
      });
    }
  }

  /**
   * VANGUARD (Tactical: Bulwark Dash): Heavy shield bash dash with blazing golden-azure
   * speed corridor, triple shockwave rings, steel bastion hexagons, and stun spark arcs.
   */
  public spawnVanguardBulwarkDash(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 1. Heavy boot-plant takeoff dust clouds at origin
    for (let i = 0; i < 5; i++) {
      const spread = angle + Math.PI + (Math.random() - 0.5) * 0.9;
      this.acquireParticle({
        x: fromX + (Math.random() - 0.5) * 10,
        y: fromY + 6 + (Math.random() - 0.5) * 6,
        vx: Math.cos(spread) * (32 + Math.random() * 28),
        vy: Math.sin(spread) * (32 + Math.random() * 28) - 8,
        color: '#CBD5E1',
        colorEnd: '#334155',
        size: 3.6 + Math.random() * 1.8,
        startScale: 0.85,
        endScale: 1.8,
        bornAt: now,
        maxAgeMs: 340,
        shape: 'smoke',
        alphaStart: 0.78,
        alphaEnd: 0,
        priority: 'normal',
      });
    }

    // 2. Twin-edge dash rush streaks between origin and impact
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const lat = (i % 2 === 0 ? 1 : -1) * 7;
      this.acquireParticle({
        x: fromX + (toX - fromX) * t - Math.sin(angle) * lat,
        y: fromY + (toY - fromY) * t + Math.cos(angle) * lat,
        vx: Math.cos(angle) * (75 + Math.random() * 55),
        vy: Math.sin(angle) * (75 + Math.random() * 55),
        color: i % 2 === 0 ? '#FBBF24' : '#60A5FA',
        secondaryColor: '#FFFFFF',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 260,
        rotation: angle,
        stretchWithVelocity: true,
        stretchFactor: 0.012,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }

    // 3. Stun slam & shield-aura shockwave rings at destination
    this.acquireParticle({
      x: toX,
      y: toY,
      vx: 0,
      vy: 0,
      color: '#F59E0B',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: 84,
      ringLineWidth: 3.2,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      alphaStart: 0.96,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x: toX,
      y: toY,
      vx: 0,
      vy: 0,
      color: '#93C5FD',
      size: 4,
      ringRadius: 12,
      ringMaxRadius: 145,
      ringLineWidth: 2.0,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      alphaStart: 0.72,
      alphaEnd: 0,
      priority: 'high',
    });

    // 4. Radial armored hexagons, shield crests & stun starbursts
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12 + angle * 0.2;
      const sp = 120 + Math.random() * 85;
      this.acquireParticle({
        x: toX + Math.cos(a) * 8,
        y: toY + Math.sin(a) * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 3 === 0 ? '#FDE047' : i % 3 === 1 ? '#60A5FA' : '#F59E0B',
        secondaryColor: '#FFFFFF',
        size: i % 3 === 0 ? 3.2 : 2.8,
        bornAt: now,
        maxAgeMs: 340 + Math.random() * 110,
        friction: 0.89,
        rotation: a,
        angularVelocity: 7,
        shape: i % 3 === 0 ? 'starburst' : i % 3 === 1 ? 'hexagon' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD (Sunforged Claymore — Bastion Counter Brace): Golden hexagonal shield-wall
   * activation with converging gilded ward sparks.
   */
  public spawnVanguardBastionBraceCast(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      size: 4,
      ringRadius: 34,
      ringMaxRadius: 16,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      alphaStart: 0.95,
      alphaEnd: 0.15,
      priority: 'critical',
    });

    for (let i = 0; i < 10; i++) {
      const a = angle + (i - 4.5) * 0.28;
      const startR = 38 + Math.random() * 12;
      this.acquireParticle({
        x: x + Math.cos(a) * startR,
        y: y + Math.sin(a) * startR,
        vx: -Math.cos(a) * 55,
        vy: -Math.sin(a) * 55,
        color: i % 2 === 0 ? '#FBBF24' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 380,
        attractX: x,
        attractY: y,
        attractStrength: 220,
        attractSpiralBias: 0.35,
        rotation: a,
        shape: i % 2 === 0 ? 'hexagon' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD (Sunforged Claymore — Bastion Counter Cleave): Radiant forward cone
   * retaliation shockwave with blazing golden crescent arcs & sunburst shrapnel.
   */
  public spawnVanguardBastionCleaveBurst(
    x: number,
    y: number,
    angle: number,
    radius: number = 116,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x: x + Math.cos(angle) * 20,
      y: y + Math.sin(angle) * 20,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      size: 4,
      ringRadius: 10,
      ringMaxRadius: radius,
      ringLineWidth: 3.2,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      alphaStart: 0.95,
      alphaEnd: 0,
      priority: 'critical',
    });

    for (let i = 0; i < 14; i++) {
      const spread = angle + (Math.random() - 0.5) * 1.9;
      const sp = 180 + Math.random() * 140;
      this.acquireParticle({
        x: x + Math.cos(spread) * 14,
        y: y + Math.sin(spread) * 14,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color: i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#FDE047' : '#F59E0B',
        secondaryColor: '#FEF08A',
        size: 2.6 + Math.random() * 1.6,
        bornAt: now,
        maxAgeMs: 270 + Math.random() * 110,
        friction: 0.88,
        rotation: spread,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: i % 3 === 0 ? 'crescent' : i % 3 === 1 ? 'streak' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD (Crimson War Axe — Crimson Frenzy): Explosive crimson battle-frenzy
   * aura eruption with jagged blood crescents, flames, and raging runes.
   */
  public spawnVanguardCrimsonFrenzyCast(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#EF4444',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: 68,
      ringLineWidth: 3.2,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      alphaStart: 0.98,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FCA5A5',
      size: 4,
      ringRadius: 4,
      ringMaxRadius: 42,
      ringLineWidth: 2.0,
      bornAt: now,
      maxAgeMs: 240,
      shape: 'ring',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
      priority: 'high',
    });

    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14 + (Math.random() - 0.5) * 0.2;
      const sp = 95 + Math.random() * 90;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 12,
        color: i % 3 === 0 ? '#FCA5A5' : i % 3 === 1 ? '#EF4444' : '#DC2626',
        secondaryColor: '#FEF2F2',
        colorEnd: '#7F1D1D',
        size: 2.8 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 340 + Math.random() * 140,
        friction: 0.9,
        rotation: a,
        angularVelocity: (i % 2 === 0 ? 1 : -1) * 8,
        shape: i % 3 === 0 ? 'crescent' : i % 3 === 1 ? 'flame' : 'rune',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnCrimsonFrenzyMote(x: number, y: number, now: number): void {
    if (Math.random() < 0.35) {
      const a = Math.random() * Math.PI * 2;
      const r = 10 + Math.random() * 11;
      this.acquireParticle({
        x: Math.round((x + Math.cos(a) * r) / 2) * 2,
        y: Math.round((y - 8 + Math.sin(a) * (r * 0.95)) / 2) * 2,
        vx: (Math.random() - 0.5) * 18,
        vy: -28 - Math.random() * 24,
        color: Math.random() > 0.38 ? '#EF4444' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        colorEnd: '#7F1D1D',
        size: Math.random() > 0.5 ? 2 : 3,
        bornAt: now,
        maxAgeMs: 340,
        gravity: -16,
        shape: Math.random() > 0.35 ? 'square' : 'cross',
        glow: false,
        priority: 'low',
      });
    }
  }

  /**
   * VANGUARD (Ultimate: Aegis Ward): Fortified dome deployment with
   * sapphire-gold barrier ripples and interlocking bastion shield plates.
   */
  public spawnVanguardAegisCast(
    x: number,
    y: number,
    radius: number = 70,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#60A5FA',
      size: 4,
      ringRadius: 12,
      ringMaxRadius: radius,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      alphaStart: 0.95,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FACC15',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: radius * 0.78,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 310,
      shape: 'ring',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
      priority: 'high',
    });

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: x + Math.cos(a) * (radius * 0.9),
        y: y + Math.sin(a) * (radius * 0.9),
        vx: 0,
        vy: 0,
        color: i % 2 === 0 ? '#38BDF8' : '#FACC15',
        secondaryColor: '#FFFFFF',
        size: 3.2,
        bornAt: now,
        maxAgeMs: 520,
        orbitCenterX: x,
        orbitCenterY: y,
        orbitRadius: radius * 0.95,
        orbitSpeed: 2.2,
        orbitAngle: a,
        rotation: a,
        angularVelocity: 4.5,
        shape: 'hexagon',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD: Shield granted shimmer around protected allies (crisp brace ring + steel sparks without lingering trail).
   */
  public spawnVanguardShieldGrant(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#93C5FD',
      size: 3,
      ringRadius: 20,
      ringMaxRadius: 8,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 26,
        vy: Math.sin(a) * 26 - 18,
        color: i % 2 === 0 ? '#93C5FD' : '#CBD5E1',
        secondaryColor: '#FFFFFF',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 220,
        friction: 0.9,
        shape: 'spark',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD: Shield shatter burst when absorbed shield is depleted.
   */
  public spawnVanguardShieldBreak(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + Math.random() * 0.3;
      const sp = 85 + Math.random() * 65;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 15,
        color: i % 2 === 0 ? '#93C5FD' : '#FBBF24',
        secondaryColor: '#FFFFFF',
        size: 2.5,
        bornAt: now,
        maxAgeMs: 320,
        gravity: 90,
        friction: 0.92,
        rotation: a,
        angularVelocity: 9,
        shape: i % 2 === 0 ? 'hexagon' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD: Orbiting metallic golden & slate-blue hexagon shield plates
   * revolving around Aegis Dome or Shield Wall.
   */
  public spawnVanguardAegisMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.28) {
      const a = Math.random() * Math.PI * 2;
      this.acquireParticle({
        x: x + Math.cos(a) * radius,
        y: y + Math.sin(a) * radius,
        vx: 0,
        vy: 0,
        color: Math.random() > 0.5 ? '#FACC15' : '#60A5FA',
        secondaryColor: '#FFFFFF',
        size: 2.4 + Math.random() * 1.1,
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 180,
        orbitCenterX: x,
        orbitCenterY: y,
        orbitRadius: radius,
        orbitSpeed: 2.4 * (Math.random() > 0.5 ? 1 : -1),
        orbitAngle: a,
        rotation: a,
        angularVelocity: 4,
        shape: Math.random() > 0.35 ? 'hexagon' : 'ring',
        glow: false,
        priority: 'low',
      });
    }
  }

  /**
   * VANGUARD (Aegis Ward): Outward ricochet sparks and barrier ripple when an enemy
   * projectile strikes and deflects off the dome rim.
   */
  public spawnVanguardAegisDeflect(
    x: number,
    y: number,
    domeX: number,
    domeY: number,
    now: number = performance.now()
  ): void {
    const normAng = Math.atan2(y - domeY, x - domeX);

    // Luminous cyan-white barrier impact ripple + warm golden ward halo on the dome shell
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#E0F2FE',
      size: 3.4,
      ringRadius: 5,
      ringMaxRadius: 30,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      alphaStart: 0.98,
      alphaEnd: 0,
      priority: 'high',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 2.6,
      ringRadius: 4,
      ringMaxRadius: 22,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
      priority: 'high',
    });

    // Sleek outward-bouncing deflection sparks along the shield surface normal
    for (let i = 0; i < 6; i++) {
      const spread = (i - 2.5) * 0.28 + (Math.random() - 0.5) * 0.14;
      const bounceAng = normAng + spread;
      const speed = 135 + Math.random() * 105;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(bounceAng) * speed,
        vy: Math.sin(bounceAng) * speed,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#7DD3FC' : '#FDE047',
        secondaryColor: '#FFFFFF',
        size: i % 2 === 0 ? 2.5 : 2.0,
        bornAt: now,
        maxAgeMs: 185 + Math.random() * 80,
        friction: 0.9,
        rotation: bounceAng,
        stretchWithVelocity: true,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }

    // Two tangential barrier energy wisps peeling sideways around the shield dome curve
    for (const side of [-1, 1]) {
      const tanAng = normAng + side * (Math.PI * 0.5);
      const speed = 78 + Math.random() * 28;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(tanAng) * speed,
        vy: Math.sin(tanAng) * speed,
        color: '#60A5FA',
        secondaryColor: '#E0F2FE',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 170,
        friction: 0.92,
        rotation: tanAng,
        shape: 'spark',
        glow: true,
        priority: 'normal',
      });
    }
  }

  /**
   * RANGER: Emerald wind arrow impact with leaf/triangle shrapnel and velocity streaks.
   */
  public spawnRangerArrowHit(
    x: number,
    y: number,
    angle: number,
    isCrit: boolean = false,
    now: number = performance.now(),
    weaponId?: string | null
  ): void {
    const isTwinbow = weaponId === 'ranger_galewind_twinbow';
    const isEclipse = weaponId === 'ranger_eclipse_longbow';
    const isAshwood = weaponId === 'ranger_ashwood_recurve';
    if (isCrit || isEclipse || isTwinbow) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: isEclipse ? '#C084FC' : isTwinbow ? '#38BDF8' : isAshwood ? '#FEF08A' : '#CBD5E1',
        secondaryColor: isEclipse ? '#FDE047' : isTwinbow ? '#BAE6FD' : isAshwood ? '#34D399' : '#FFFFFF',
        size: isCrit ? 4.2 : 3.2,
        bornAt: now,
        maxAgeMs: 180,
        shape: isTwinbow ? 'ring' : 'starburst',
        ringRadius: isTwinbow ? 3 : undefined,
        ringMaxRadius: isTwinbow ? 20 : undefined,
        ringLineWidth: isTwinbow ? 1.6 : undefined,
        glow: true,
        priority: isCrit ? 'critical' : 'high',
      });
    }
    const count = isCrit ? 10 : 7;
    for (let i = 0; i < count; i++) {
      const spread = angle + (Math.random() - 0.5) * 1.25;
      const sp = 85 + Math.random() * 105;
      const color = isTwinbow
        ? i % 2 === 0
          ? '#22D3EE'
          : '#BAE6FD'
        : isEclipse
          ? i % 2 === 0
            ? '#A855F7'
            : '#FDE047'
          : isAshwood
            ? i % 2 === 0
              ? '#34D399'
              : '#86EFAC'
            : i % 2 === 0
              ? '#94A3B8'
              : '#CBD5E1';
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color,
        secondaryColor: '#FFFFFF',
        colorEnd: isTwinbow ? '#0E7490' : isEclipse ? '#3B0764' : isAshwood ? '#059669' : '#475569',
        size: 2.1 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 240 + Math.random() * 120,
        friction: 0.91,
        wander: 8,
        stretchWithVelocity: true,
        stretchFactor: 0.007,
        shape: isEclipse
          ? i % 2 === 0
            ? 'shard'
            : 'diamond'
          : !isTwinbow && !isAshwood
            ? i % 2 === 0
              ? 'spark'
              : 'streak'
            : i % 3 === 0
              ? 'triangle'
              : i % 3 === 1
                ? 'diamond'
                : 'streak',
        glow: true,
        priority: isCrit ? 'critical' : 'high',
      });
    }
  }

  /**
   * RANGER (Tactical: Frost Volley): Crisp icy bowstring shockwave, 5 glacial vapor trails,
   * and crystalline frost shards fanning out along the volley cone.
   */
  public spawnRangerFrostVolleyCast(
    x: number,
    y: number,
    aimAngle: number,
    now: number = performance.now()
  ): void {
    // 1. Twin icy bowstring shockwave rings
    this.acquireParticle({
      x: x + Math.cos(aimAngle) * 14,
      y: y + Math.sin(aimAngle) * 14,
      vx: 0,
      vy: 0,
      color: '#BAE6FD',
      size: 3,
      ringRadius: 4,
      ringMaxRadius: 34,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 240,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // 2. 5-arrow fan glacial mist trails & crystalline frost shards
    for (let i = -2; i <= 2; i++) {
      const ang = aimAngle + i * 0.14;
      const sp = 175 + Math.random() * 65;
      this.acquireParticle({
        x: x + Math.cos(ang) * 16,
        y: y + Math.sin(ang) * 16,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        color: i === 0 ? '#FFFFFF' : '#38BDF8',
        secondaryColor: '#BAE6FD',
        colorEnd: '#0284C7',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 290,
        friction: 0.89,
        rotation: ang,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
      this.acquireParticle({
        x: x + Math.cos(ang) * 18,
        y: y + Math.sin(ang) * 18,
        vx: Math.cos(ang) * (sp * 0.72),
        vy: Math.sin(ang) * (sp * 0.72),
        color: '#E0F2FE',
        secondaryColor: '#38BDF8',
        size: 2.4,
        bornAt: now,
        maxAgeMs: 320,
        friction: 0.91,
        rotation: ang,
        angularVelocity: (i % 2 === 0 ? 1 : -1) * 9,
        shape: Math.abs(i) % 2 === 0 ? 'shard' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Galewind Twinbow — Cyclone Greatarrow launch): Wind-snap bowstring flare
   * and compressed emerald-cyan gale jet propelling the big straight arrow.
   */
  public spawnRangerCycloneArrowCast(
    x: number,
    y: number,
    aimAngle: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x: x + Math.cos(aimAngle) * 16,
      y: y + Math.sin(aimAngle) * 16,
      vx: 0,
      vy: 0,
      color: '#6EE7B7',
      size: 4,
      ringRadius: 4,
      ringMaxRadius: 38,
      ringLineWidth: 2.4,
      bornAt: now,
      maxAgeMs: 240,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 10; i++) {
      const spread = aimAngle + (Math.random() - 0.5) * 0.55;
      const sp = 140 + Math.random() * 140;
      this.acquireParticle({
        x: x + Math.cos(aimAngle) * 14,
        y: y + Math.sin(aimAngle) * 14,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color: i % 2 === 0 ? '#38BDF8' : '#6EE7B7',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0D9488',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 280,
        friction: 0.9,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: i % 2 === 0 ? 'crescent' : 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Galewind Twinbow — Cyclone Break whirlwind eruption burst).
   */
  public spawnCycloneWhirlwindBurst(
    x: number,
    y: number,
    radius: number = 132,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#6EE7B7',
      size: 4,
      ringRadius: radius,
      ringMaxRadius: 16,
      ringLineWidth: 3.0,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      alphaStart: 0.92,
      alphaEnd: 0.1,
      priority: 'critical',
    });

    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      const dist = radius * (0.45 + Math.random() * 0.5);
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.sin(a) * 135 - Math.cos(a) * 55,
        vy: Math.cos(a) * 135 - Math.sin(a) * 55,
        color: i % 2 === 0 ? '#38BDF8' : '#6EE7B7',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0F766E',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 420,
        attractX: x,
        attractY: y,
        attractStrength: 340,
        attractSpiralBias: 0.85,
        friction: 0.95,
        stretchWithVelocity: true,
        stretchFactor: 0.009,
        shape: i % 2 === 0 ? 'crescent' : 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * Continuous inward-spiraling wind blades & gale debris for active Cyclone Break whirlwind.
   */
  public spawnCycloneWhirlwindMotes(
    x: number,
    y: number,
    radius: number = 132,
    now: number = performance.now()
  ): void {
    const count = Math.random() < 0.75 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = radius * (0.45 + Math.random() * 0.58);
      // Initial tangential + inward velocity creates natural whirlwind funnel curvature
      const tanSpeed = 125 + Math.random() * 55;
      const inSpeed = 55 + Math.random() * 45;
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.sin(a) * tanSpeed - Math.cos(a) * inSpeed,
        vy: Math.cos(a) * tanSpeed - Math.sin(a) * inSpeed,
        color: i % 2 === 0 ? '#6EE7B7' : '#38BDF8',
        secondaryColor: '#ECFDF5',
        colorEnd: '#0E7490',
        size: 2.2 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 360 + Math.random() * 160,
        attractX: x,
        attractY: y,
        attractStrength: 360,
        attractSpiralBias: 0.82,
        friction: 0.95,
        stretchWithVelocity: true,
        stretchFactor: 0.009,
        shape: Math.random() > 0.35 ? 'streak' : 'crescent',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Galewind Twinbow — Galeburst Nova detonation burst).
   */
  public spawnGaleburstNovaBurst(
    x: number,
    y: number,
    radius: number = 88,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#6EE7B7',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: radius,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10 + (Math.random() - 0.5) * 0.2;
      const sp = 140 + Math.random() * 90;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#6EE7B7' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.5,
        bornAt: now,
        maxAgeMs: 280,
        friction: 0.9,
        stretchWithVelocity: true,
        stretchFactor: 0.009,
        shape: i % 2 === 0 ? 'crescent' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * VANGUARD (Stormbreaker Flail — 3-beat basic attack variety):
   * Beat 0: Forehand cyan lightning whip-cleave sparks
   * Beat 1: Backhand supercharged gold-indigo voltage surge
   * Beat 2: Cataclysmic overhead thunder-bolt crater slam + rock/ember debris
   */
  public spawnVanguardStormbreakerSlamBurst(
    x: number,
    y: number,
    angle: number = 0,
    radius: number = 62,
    comboStep: number = 0,
    now: number = performance.now()
  ): void {
    const beat = ((comboStep % 3) + 3) % 3;
    if (beat === 0) {
      for (let i = 0; i < 8; i++) {
        const a = angle - 1.15 + (i / 7) * 2.3;
        const spd = 95 + Math.random() * 85;
        this.acquireParticle({
          x: x + Math.cos(a) * (radius * 0.35),
          y: y + Math.sin(a) * (radius * 0.35),
          vx: Math.cos(a + 0.45) * spd,
          vy: Math.sin(a + 0.45) * spd,
          color: i % 2 === 0 ? '#38BDF8' : '#E0F2FE',
          secondaryColor: '#FFFFFF',
          size: 2.3,
          bornAt: now,
          maxAgeMs: 220,
          rotation: a + 0.45,
          trailLength: 4,
          trailWidth: 1.4,
          blendMode: 'lighter',
          shape: i % 2 === 0 ? 'lightning_fork' : 'streak',
          glow: true,
          priority: 'high',
        });
      }
      return;
    }
    if (beat === 1) {
      for (let i = 0; i < 10; i++) {
        const a = angle + 1.2 - (i / 9) * 2.4;
        const spd = 105 + Math.random() * 90;
        this.acquireParticle({
          x: x + Math.cos(a) * (radius * 0.42),
          y: y + Math.sin(a) * (radius * 0.42),
          vx: Math.cos(a - 0.5) * spd,
          vy: Math.sin(a - 0.5) * spd,
          color: i % 2 === 0 ? '#FDE047' : '#60A5FA',
          secondaryColor: '#FFFFFF',
          colorEnd: '#312E81',
          size: 2.5,
          bornAt: now,
          maxAgeMs: 245,
          curveDrift: -60,
          rotation: a - 0.5,
          trailLength: 5,
          trailWidth: 1.5,
          blendMode: 'lighter',
          shape: i % 2 === 0 ? 'bolt' : 'crescent',
          glow: true,
          priority: 'high',
        });
      }
      return;
    }

    // Beat 2: Overhead Sky-Bolt & Crater Smash
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      size: 4.5,
      ringRadius: 8,
      ringMaxRadius: radius,
      ringLineWidth: 3,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 6; i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 14,
        y: y - 130 + i * 22,
        vx: (Math.random() - 0.5) * 20,
        vy: 230 + Math.random() * 40,
        color: i % 2 === 0 ? '#FFFFFF' : '#7DD3FC',
        secondaryColor: '#FDE047',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 175,
        rotation: Math.PI / 2,
        stretchWithVelocity: true,
        stretchFactor: 0.012,
        blendMode: 'lighter',
        shape: 'streak',
        glow: true,
        priority: 'critical',
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const spd = 115 + Math.random() * 110;
      const isDebris = i % 3 === 2;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (isDebris ? 36 : 0),
        color: isDebris ? '#94A3B8' : i % 2 === 0 ? '#FDE047' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: isDebris ? 2.5 : 2.8,
        bornAt: now,
        maxAgeMs: isDebris ? 310 : 240,
        gravity: isDebris ? 210 : 0,
        bounceY: isDebris ? y + 10 : undefined,
        rotation: a,
        blendMode: isDebris ? undefined : 'lighter',
        shape: isDebris ? 'shard' : i % 2 === 0 ? 'lightning_fork' : 'starburst',
        glow: !isDebris,
        priority: 'critical',
      });
    }
  }

  /**
   * RANGER (Eclipse Siege Longbow — Black Sun zone activation & continuous motes).
   */
  public spawnRangerBlackSunCast(
    x: number,
    y: number,
    radius: number = 115,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FBBF24',
      size: 4,
      ringRadius: radius,
      ringMaxRadius: 16,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      this.acquireParticle({
        x: x + Math.cos(a) * (radius * 0.72),
        y: y + Math.sin(a) * (radius * 0.72),
        vx: -Math.cos(a) * 55,
        vy: -Math.sin(a) * 55,
        color: i % 2 === 0 ? '#A855F7' : '#FBBF24',
        secondaryColor: '#FEF08A',
        colorEnd: '#1E1B4B',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 420,
        attractX: x,
        attractY: y,
        attractStrength: 240,
        attractSpiralBias: 0.55,
        shape: i % 2 === 0 ? 'rune' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnBlackSunZoneMotes(
    x: number,
    y: number,
    radius: number = 115,
    now: number = performance.now(),
    progress: number = 0
  ): void {
    if (Math.random() < 0.65) {
      const a = Math.random() * Math.PI * 2;
      const dist = radius * (0.35 + Math.random() * 0.6);
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.cos(a) * 40,
        vy: -Math.sin(a) * 40,
        color: Math.random() > 0.35 ? '#C084FC' : '#FDE047',
        secondaryColor: '#FFFFFF',
        colorEnd: '#09090B',
        size: 2.3,
        bornAt: now,
        maxAgeMs: 420,
        attractX: x,
        attractY: y,
        attractStrength: 230,
        attractSpiralBias: 0.52,
        shape: Math.random() > 0.45 ? 'rune' : 'crescent',
        glow: true,
        priority: 'normal',
      });
    }
    if (Math.random() < 0.45) {
      const ca = Math.random() * Math.PI * 2;
      const cd = 18 + Math.random() * 10;
      this.acquireParticle({
        x: x + Math.cos(ca) * cd,
        y: y + Math.sin(ca) * cd,
        vx: -Math.sin(ca) * 32,
        vy: Math.cos(ca) * 32 - 8,
        color: Math.random() > 0.4 ? '#FDE047' : '#F97316',
        secondaryColor: '#FFFFFF',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 260,
        blendMode: 'lighter',
        shape: 'spark',
        glow: true,
        priority: 'normal',
      });
    }
    if (progress >= 0.42 && Math.random() < 0.85) {
      const isPlunging = progress >= 0.62;
      const arrowY = isPlunging
        ? y - 176 * (1 - Math.pow((progress - 0.62) / 0.38, 1.55)) - 6
        : y - 178;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * (isPlunging ? 22 : 28),
        y: arrowY - 12 + (Math.random() - 0.5) * 26,
        vx: (Math.random() - 0.5) * (isPlunging ? 46 : 24),
        vy: isPlunging ? -75 - Math.random() * 55 : -18 - Math.random() * 20,
        color: Math.random() > 0.42 ? '#FDE047' : '#C084FC',
        secondaryColor: '#FFFFFF',
        colorEnd: '#581C87',
        size: isPlunging ? 2.4 : 2.0,
        bornAt: now,
        maxAgeMs: isPlunging ? 260 : 300,
        blendMode: 'lighter',
        trailLength: isPlunging ? 4 : 0,
        trailWidth: 1.4,
        shape: Math.random() > 0.4 ? 'spark' : 'star',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Eclipse Siege Longbow — Black Sun celestial arrow strike detonation).
   */
  public spawnRangerBlackSunStrike(
    x: number,
    y: number,
    radius: number = 115,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FBBF24',
      size: 5,
      ringRadius: 8,
      ringMaxRadius: radius,
      ringLineWidth: 3.4,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      size: 5,
      ringRadius: 4,
      ringMaxRadius: radius * 0.78,
      ringLineWidth: 2.6,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 4,
      ringRadius: 2,
      ringMaxRadius: radius * 0.45,
      ringLineWidth: 2.0,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    // Descending skyward celestial arrow beam ribbons
    for (let i = 0; i < 10; i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 200 + i * 20,
        vx: (Math.random() - 0.5) * 14,
        vy: 195 + Math.random() * 65,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : '#C084FC',
        secondaryColor: '#FFFFFF',
        size: 3.1,
        bornAt: now,
        maxAgeMs: 280,
        stretchWithVelocity: true,
        stretchFactor: 0.011,
        trailLength: 5,
        shape: 'streak',
        blendMode: 'lighter',
        glow: true,
        priority: 'high',
      });
    }
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI * 2) / 18;
      const sp = 140 + Math.random() * 140;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#FDE047' : '#A855F7',
        secondaryColor: '#FFFFFF',
        colorEnd: '#3B0764',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 420,
        friction: 0.89,
        rotation: a,
        trailLength: 4,
        blendMode: 'lighter',
        shape: i % 3 === 0 ? 'starburst' : i % 3 === 1 ? 'shard' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Frost Volley arrow impact): Crystalline ice shatter & chill ring.
   */
  public spawnRangerFrostArrowHit(
    x: number,
    y: number,
    angle: number,
    isCrit: boolean = false,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#BAE6FD',
      size: 3,
      ringRadius: 2,
      ringMaxRadius: isCrit ? 24 : 16,
      ringLineWidth: 1.6,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    const count = isCrit ? 9 : 5;
    for (let i = 0; i < count; i++) {
      const spread = angle + (Math.random() - 0.5) * 1.4;
      const sp = 75 + Math.random() * 85;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color: i % 2 === 0 ? '#E0F2FE' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0284C7',
        size: 2.2 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 280 + Math.random() * 120,
        friction: 0.9,
        rotation: spread,
        angularVelocity: (Math.random() - 0.5) * 12,
        shape: i % 2 === 0 ? 'shard' : 'diamond',
        glow: true,
        priority: isCrit ? 'critical' : 'high',
      });
    }
  }

  /**
   * RANGER (Ultimate: Hunter Quarry): Moonlight sonar wave exposing weak points.
   */
  public spawnRangerQuarryCast(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FBBF24',
      size: 4,
      ringRadius: 10,
      ringMaxRadius: 110,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
      priority: 'critical',
    });

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 95,
        vy: Math.sin(a) * 95,
        color: i % 2 === 0 ? '#FDE047' : '#34D399',
        secondaryColor: '#FFFFFF',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 340,
        friction: 0.9,
        rotation: a,
        angularVelocity: 5,
        shape: i % 2 === 0 ? 'diamond' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER: Quarry mark flash triggered when enemies are branded by Hunter Quarry.
   */
  public spawnRangerQuarryMark(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FBBF24',
      size: 3,
      ringRadius: 24,
      ringMaxRadius: 10,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 240,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      this.acquireParticle({
        x: x + Math.cos(a) * 20,
        y: y + Math.sin(a) * 20,
        vx: -Math.cos(a) * 45,
        vy: -Math.sin(a) * 45,
        color: '#FDE047',
        secondaryColor: '#FFFFFF',
        size: 2.4,
        bornAt: now,
        maxAgeMs: 260,
        attractX: x,
        attractY: y,
        attractStrength: 150,
        shape: 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER: Haste surge wind trail with drifting emerald wind leaves and speed lines.
   */
  public spawnRangerSwiftnessTrail(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    if (Math.random() > 0.45) return;
    this.acquireParticle({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: -Math.cos(angle) * 32 + (Math.random() - 0.5) * 14,
      vy: -Math.sin(angle) * 32 + (Math.random() - 0.5) * 14,
      color: Math.random() > 0.5 ? '#34D399' : '#86EFAC',
      secondaryColor: '#059669',
      size: 2.0 + Math.random() * 1.1,
      bornAt: now,
      maxAgeMs: 280 + Math.random() * 140,
      friction: 0.92,
      wander: 10,
      curveDrift: (Math.random() - 0.5) * 24,
      stretchWithVelocity: true,
      stretchFactor: 0.006,
      shape: Math.random() > 0.5 ? 'diamond' : 'streak',
      glow: false,
      priority: 'low',
    });
  }

  /**
   * ARCANIST (Ultimate: Chrono Well): Temporal gravitational snare field casting burst.
   */
  public spawnArcanistChronoWellCast(
    x: number,
    y: number,
    radius: number = 100,
    now: number = performance.now()
  ): void {
    // 1. Central temporal flash
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#38BDF8',
      secondaryColor: '#FFFFFF',
      size: 5,
      bornAt: now,
      maxAgeMs: 280,
      rotation: 0,
      angularVelocity: 8,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    // 2. Contracting & expanding temporal rings
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#7CC6FE',
      size: 4,
      ringRadius: radius,
      ringMaxRadius: 12,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#818CF8',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: radius,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // 3. Orbiting temporal runes
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: x + Math.cos(a) * (radius * 0.7),
        y: y + Math.sin(a) * (radius * 0.7),
        vx: -Math.sin(a) * 35,
        vy: Math.cos(a) * 35,
        color: i % 2 === 0 ? '#38BDF8' : '#C084FC',
        secondaryColor: '#E0F2FE',
        size: 3,
        bornAt: now,
        maxAgeMs: 480,
        attractX: x,
        attractY: y,
        attractStrength: 140,
        attractSpiralBias: 0.55,
        spiralSpeed: 2.6,
        rotation: a,
        angularVelocity: 7,
        shape: i % 2 === 0 ? 'rune' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANIST (Ultimate: Chrono Well): Continuous inward-spiraling cosmic time shards & runes.
   */
  public spawnArcanistChronoMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.32) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.4 + Math.random() * 0.55);
      this.acquireParticle({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        vx: -Math.sin(a) * 24,
        vy: Math.cos(a) * 24,
        color: Math.random() > 0.5 ? '#38BDF8' : '#818CF8',
        secondaryColor: '#E0F2FE',
        colorEnd: '#4C1D95',
        size: 2.2 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 460 + Math.random() * 180,
        attractX: x,
        attractY: y,
        attractStrength: 120,
        attractSpiralBias: 0.55,
        spiralSpeed: 2.5,
        spiralTangentialVelocity: 35,
        spiralRadialVelocity: -10,
        rotation: a,
        angularVelocity: 6,
        shape: Math.random() > 0.45 ? 'rune' : 'shard',
        glow: false,
        priority: 'low',
      });
    }
  }

  /**
   * Backward-compatible alias forwarding to Arcanist's Chrono Well motes.
   */
  public spawnRangerChronoMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    this.spawnArcanistChronoMotes(x, y, radius, now);
  }

  /**
   * ARCANIST: Wand-dependent impact explosion (Cinderflare Ember Blast, Chronostar
   * Astrolabe Nova, Runebound Crystal Detonation, or compact Unarmed pop).
   */
  public spawnArcanistBoltHit(
    x: number,
    y: number,
    now: number = performance.now(),
    weaponId?: string | null,
    radiusPx?: number
  ): void {
    const isCinder = weaponId === 'arcanist_cinderflare_rod';
    const isChrono = weaponId === 'arcanist_chronostar_scepter';
    const isRunebound = weaponId === 'arcanist_runebound_spire';
    const isUnarmed = !isCinder && !isChrono && !isRunebound;
    const ringMax = isCinder
      ? Math.max(30, Math.round((radiusPx ?? 64) * 0.56))
      : isChrono
        ? Math.max(24, Math.round((radiusPx ?? 48) * 0.54))
        : isUnarmed
          ? 16
          : Math.max(22, Math.round((radiusPx ?? 42) * 0.55));

    // 1. Wand-matched expanding shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: isCinder ? '#F97316' : isChrono ? '#FDE047' : isUnarmed ? '#60A5FA' : '#C084FC',
      secondaryColor: isCinder ? '#FEF08A' : isChrono ? '#38BDF8' : '#E0E7FF',
      size: 3,
      ringRadius: 4,
      ringMaxRadius: ringMax,
      ringLineWidth: isCinder ? 2.4 : isChrono ? 2.0 : isUnarmed ? 1.4 : 1.9,
      bornAt: now,
      maxAgeMs: isUnarmed ? 175 : 245,
      shape: 'ring',
      blendMode: 'lighter',
      glow: true,
      priority: 'high',
    });

    if (!isUnarmed) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: isCinder ? '#FDE047' : isChrono ? '#38BDF8' : '#818CF8',
        secondaryColor: '#FFFFFF',
        size: isCinder ? 6.0 : 5.0,
        bornAt: now,
        maxAgeMs: 220,
        rotation: Math.random() * Math.PI,
        angularVelocity: isChrono ? 9 : 6,
        shape: 'glyph_ring',
        blendMode: 'lighter',
        glow: true,
        priority: 'high',
      });
    }

    // 2. Central starburst detonation flash
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: isCinder ? '#FB923C' : isChrono ? '#FDE047' : isUnarmed ? '#93C5FD' : '#38BDF8',
      size: isCinder ? 5.2 : isChrono ? 4.6 : isUnarmed ? 3.2 : 4.2,
      bornAt: now,
      maxAgeMs: isUnarmed ? 150 : 195,
      shape: 'starburst',
      blendMode: 'lighter',
      glow: true,
      priority: 'high',
    });

    // 3. Wand-specific explosion shrapnel (smoke+flames / clockwork diamonds / rune crystals)
    const shardCount = isCinder ? 11 : isChrono ? 9 : isUnarmed ? 5 : 8;
    for (let i = 0; i < shardCount; i++) {
      const a = (i * Math.PI * 2) / shardCount + (Math.random() - 0.5) * 0.25;
      const sp = isCinder
        ? 68 + Math.random() * 64
        : isUnarmed
          ? 42 + Math.random() * 34
          : 56 + Math.random() * 52;
      const isCinderSmoke = isCinder && i % 4 === 0;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (isCinderSmoke ? 18 : 0),
        color: isCinderSmoke
          ? '#6B7280'
          : isCinder
            ? i % 2 === 0
              ? '#F97316'
              : '#FDE047'
            : isChrono
              ? i % 2 === 0
                ? '#FDE047'
                : '#38BDF8'
              : isUnarmed
                ? '#93C5FD'
                : i % 2 === 0
                  ? '#38BDF8'
                  : '#C084FC',
        secondaryColor: '#FFFFFF',
        colorEnd: isCinderSmoke ? '#111827' : isCinder ? '#7F1D1D' : isChrono ? '#1E3A8A' : '#4C1D95',
        size: isCinderSmoke ? 3.4 : isCinder ? 3.0 : isUnarmed ? 2.1 : 2.7 + Math.random() * 1.1,
        bornAt: now,
        maxAgeMs: (isUnarmed ? 240 : 340) + Math.random() * 150,
        gravity: isCinderSmoke ? -26 : 0,
        friction: 0.92,
        spiralSpeed: isCinder ? 1.0 : isChrono ? 3.6 : 2.6,
        spiralTangentialVelocity: isCinder ? 14 : isChrono ? 48 : 34,
        trailLength: isCinderSmoke || isUnarmed ? 0 : 4,
        trailWidth: 1.4,
        rotation: a,
        angularVelocity: isChrono ? 8 : 6,
        blendMode: isCinderSmoke ? undefined : 'lighter',
        shape: isCinderSmoke
          ? 'smoke_puff'
          : isCinder
            ? i % 2 === 0
              ? 'flame'
              : 'ember'
            : isChrono
              ? i % 2 === 0
                ? 'starburst'
                : 'diamond'
              : isUnarmed
                ? 'spark'
                : i % 2 === 0
                  ? 'crystal'
                  : 'rune',
        glow: !isCinderSmoke,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANIST (Tactical: Astral Nova Shard Impact): Crisp 4-point cyan-violet star-crystal burst.
   */
  public spawnAstralNovaShardHit(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#67E8F9',
      secondaryColor: '#A78BFA',
      size: 3,
      ringRadius: 3,
      ringMaxRadius: 20,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 185,
      shape: 'ring',
      blendMode: 'lighter',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const sp = 54 + Math.random() * 38;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#67E8F9' : '#A78BFA',
        secondaryColor: '#FFFFFF',
        colorEnd: '#312E81',
        size: 2.3,
        bornAt: now,
        maxAgeMs: 220,
        friction: 0.91,
        shape: i % 2 === 0 ? 'diamond' : 'crystal',
        blendMode: 'lighter',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANIST (Tactical: Astral Nova): 8-way radial cosmic rune & starburst explosion.
   */
  public spawnArcanistNovaCast(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // 1. Core flash + nova shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#C084FC',
      size: 5.5,
      bornAt: now,
      maxAgeMs: 220,
      rotation: 0,
      angularVelocity: 10,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: 64,
      ringLineWidth: 2.4,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // 2. 8 radial spiraling rune flares aligned to the 8-shard Astral Nova burst
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const sp = 115 + Math.random() * 35;
      this.acquireParticle({
        x: x + Math.cos(ang) * 12,
        y: y + Math.sin(ang) * 12,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        color: i % 2 === 0 ? '#C084FC' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#4C1D95',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 380,
        friction: 0.91,
        curveDrift: 35,
        spiralSpeed: 2.5,
        rotation: ang,
        angularVelocity: 8,
        shape: i % 2 === 0 ? 'rune' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANIST: Teleport / blink dissipation burst with spiraling runes and starbursts.
   */
  public spawnArcanistTeleportBurst(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10 + (Math.random() - 0.5) * 0.3;
      const sp = 60 + Math.random() * 60;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#C084FC' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#3B0764',
        size: 2.8 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 400 + Math.random() * 200,
        friction: 0.92,
        curveDrift: (Math.random() - 0.5) * 40,
        rotation: a,
        angularVelocity: 8,
        shape: i % 3 === 0 ? 'starburst' : i % 3 === 1 ? 'rune' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANIST: Star Rift inward-spiraling cosmic runes and void crescents.
   */
  public spawnArcanistStarRiftWisps(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.3) {
      const a = Math.random() * Math.PI * 2;
      const dist = radius * 0.8 + Math.random() * 15;
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.cos(a) * 30,
        vy: -Math.sin(a) * 30,
        color: Math.random() > 0.5 ? '#C084FC' : '#38BDF8',
        secondaryColor: '#E0F2FE',
        size: 2.2 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 450 + Math.random() * 200,
        attractX: x,
        attractY: y,
        attractStrength: 130,
        attractSpiralBias: 0.4,
        spiralSpeed: 2.2,
        friction: 0.94,
        shape: Math.random() > 0.4 ? 'rune' : 'crescent',
        glow: false,
        priority: 'low',
      });
    }
  }

  /**
   * SCROLL (Fireball): Muzzle ignition burst when launching an enlarged fireball.
   */
  public spawnFireballCastBurst(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x: x + Math.cos(angle) * 12,
      y: y + Math.sin(angle) * 12,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      secondaryColor: '#F97316',
      size: 4.5,
      bornAt: now,
      maxAgeMs: 170,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 8; i++) {
      const a = angle + (Math.random() - 0.5) * 0.85;
      const sp = 75 + Math.random() * 75;
      this.acquireParticle({
        x: x + Math.cos(angle) * 10,
        y: y + Math.sin(angle) * 10,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#FB923C' : '#FDE047',
        colorEnd: '#991B1B',
        size: 2.8 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 260 + Math.random() * 120,
        friction: 0.9,
        gravity: -18,
        shape: i % 2 === 0 ? 'flame' : 'spark',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * SCROLL (Fireball): Full-radius fiery detonation shockwave + embers + rising smoke.
   */
  public spawnFireballExplosion(
    x: number,
    y: number,
    radius: number = 105,
    now: number = performance.now()
  ): void {
    // 1. Primary incandescent starburst flash
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FEF08A',
      size: 7.5,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    // 2. Dual shockwave rings (inner white-gold + outer orange-crimson)
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 5,
      ringRadius: 8,
      ringMaxRadius: radius * 0.72,
      ringLineWidth: 3.5,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F97316',
      colorEnd: '#DC2626',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: radius,
      ringLineWidth: 3.2,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    // 3. Radial fireball flames
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16 + (Math.random() - 0.5) * 0.25;
      const sp = 90 + Math.random() * 140;
      this.acquireParticle({
        x: x + Math.cos(a) * 6,
        y: y + Math.sin(a) * 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 3 === 0 ? '#FEF08A' : i % 3 === 1 ? '#F97316' : '#EF4444',
        secondaryColor: '#FFFFFF',
        colorEnd: '#7F1D1D',
        size: 3.8 + Math.random() * 2.2,
        bornAt: now,
        maxAgeMs: 380 + Math.random() * 200,
        friction: 0.9,
        gravity: -28,
        shape: 'flame',
        glow: true,
        priority: 'critical',
      });
    }

    // 4. High-speed embers + scorching smoke plumes
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 140 + Math.random() * 120;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: '#FDE047',
        colorEnd: '#EA580C',
        size: 2.2 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 320 + Math.random() * 180,
        friction: 0.92,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * (radius * 0.45);
      this.acquireParticle({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        vx: (Math.random() - 0.5) * 28,
        vy: -22 - Math.random() * 24,
        color: '#57534E',
        colorEnd: '#1C1917',
        size: 4.5 + Math.random() * 2.5,
        bornAt: now,
        maxAgeMs: 520 + Math.random() * 220,
        friction: 0.95,
        shape: 'smoke',
        glow: false,
        alphaStart: 0.55,
        alphaEnd: 0,
        priority: 'normal',
      });
    }
  }

  /**
   * SCROLL (Fireball Burn): Ambient rising flames & glowing embers from the scorched ground zone.
   */
  public spawnFireballBurnEmbers(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.42) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius * 0.85;
      const isFlame = Math.random() > 0.45;
      this.acquireParticle({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 18,
        vy: -26 - Math.random() * 32,
        color: isFlame ? (Math.random() > 0.5 ? '#F97316' : '#EF4444') : '#FDE047',
        secondaryColor: '#FEF9C3',
        colorEnd: '#7C2D12',
        size: isFlame ? 3.2 + Math.random() * 1.4 : 1.8 + Math.random(),
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 240,
        wander: 10,
        friction: 0.95,
        shape: isFlame ? 'flame' : 'spark',
        glow: true,
        priority: 'low',
      });
    }
  }

  /**
   * SCROLL (Frost Lance): Crystalline shatter burst along travel direction.
   */
  public spawnFrostLanceImpact(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#BAE6FD',
      size: 4,
      ringRadius: 4,
      ringMaxRadius: 28,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 10; i++) {
      const a = angle + (Math.random() - 0.5) * 2.2;
      const sp = 70 + Math.random() * 105;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#E0F2FE' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0369A1',
        size: 2.6 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 300 + Math.random() * 160,
        friction: 0.91,
        rotation: a,
        angularVelocity: (Math.random() - 0.5) * 14,
        shape: i % 3 === 0 ? 'diamond' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * SCROLL (Chain Lightning Cone): Electric cone surge streaks + crackling target bolts.
   */
  public spawnLightningConeBurst(
    x: number,
    y: number,
    angle: number,
    range: number = 340,
    halfAngle: number = 0.56,
    chainPoints?: { x: number; y: number }[],
    now: number = performance.now()
  ): void {
    // Muzzle surge flash
    this.acquireParticle({
      x: x + Math.cos(angle) * 14,
      y: y + Math.sin(angle) * 14,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FDE047',
      size: 5.5,
      bornAt: now,
      maxAgeMs: 180,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    // High-velocity electric streaks fanning across the cone
    for (let i = 0; i < 16; i++) {
      const a = angle + ((i / 15) - 0.5) * halfAngle * 1.9 + (Math.random() - 0.5) * 0.08;
      const sp = 280 + Math.random() * 240;
      this.acquireParticle({
        x: x + Math.cos(a) * 16,
        y: y + Math.sin(a) * 16,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#FDE047' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0284C7',
        size: 2.4 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: Math.min(260, (range / sp) * 650),
        friction: 0.93,
        stretchWithVelocity: true,
        stretchFactor: 0.011,
        shape: 'streak',
        glow: true,
        priority: 'critical',
      });
    }

    // Arc to every shocked target in the cone
    if (chainPoints && chainPoints.length >= 2) {
      for (let i = 1; i < chainPoints.length; i++) {
        this.spawnLightningArc(x, y, chainPoints[i].x, chainPoints[i].y, now);
      }
    }
  }

  /**
   * SCROLL (Arcane Meteor): Falling celestial stardust during telegraph descent.
   */
  public spawnArcaneMeteorDescent(
    x: number,
    y: number,
    dropY: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.55) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 20,
        y: y + dropY + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 24,
        vy: -45 - Math.random() * 45,
        color: Math.random() > 0.45 ? '#E879F9' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#6B21A8',
        size: 2.5 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 280 + Math.random() * 150,
        friction: 0.94,
        shape: Math.random() > 0.5 ? 'rune' : 'star',
        glow: true,
        priority: 'normal',
      });
    }
  }

  /**
   * SCROLL (Arcane Meteor): Cataclysmic cosmic starburst impact + double shockwaves + rune shrapnel.
   */
  public spawnArcaneMeteorImpact(
    x: number,
    y: number,
    radius: number = 125,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#F0ABFC',
      size: 8.5,
      bornAt: now,
      maxAgeMs: 250,
      rotation: 0,
      angularVelocity: 8,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#38BDF8',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: radius * 0.8,
      ringLineWidth: 3.4,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#E879F9',
      colorEnd: '#7E22CE',
      size: 5,
      ringRadius: 12,
      ringMaxRadius: radius,
      ringLineWidth: 3.8,
      bornAt: now,
      maxAgeMs: 390,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 20; i++) {
      const a = (i * Math.PI * 2) / 20 + (Math.random() - 0.5) * 0.2;
      const sp = 110 + Math.random() * 165;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 3 === 0 ? '#E879F9' : i % 3 === 1 ? '#38BDF8' : '#FDE047',
        secondaryColor: '#FFFFFF',
        colorEnd: '#4C1D95',
        size: 3.2 + Math.random() * 1.8,
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 200,
        friction: 0.9,
        spiralSpeed: 2.8,
        spiralTangentialVelocity: 40,
        rotation: a,
        angularVelocity: 7,
        shape: i % 3 === 0 ? 'rune' : i % 3 === 1 ? 'diamond' : 'star',
        glow: true,
        priority: 'critical',
      });
    }
  }

  /**
   * SCROLL (Arcane Orb): Cosmic sphere dissipation burst at end of path.
   */
  public spawnArcaneOrbImpact(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#A5B4FC',
      colorEnd: '#38BDF8',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: 42,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const sp = 65 + Math.random() * 65;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#C084FC' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#312E81',
        size: 2.8 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 360 + Math.random() * 160,
        friction: 0.92,
        spiralSpeed: 3.2,
        spiralTangentialVelocity: 50,
        shape: i % 2 === 0 ? 'rune' : 'hexagon',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * SCROLL (Arcane Barrage): Crisp missile launch glint per wave.
   */
  public spawnArcaneBarrageMuzzle(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 3; i++) {
      const a = angle + (Math.random() - 0.5) * 0.7;
      const sp = 70 + Math.random() * 55;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#60A5FA' : '#E879F9',
        secondaryColor: '#FFFFFF',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 180 + Math.random() * 80,
        friction: 0.9,
        shape: 'diamond',
        glow: true,
        priority: 'normal',
      });
    }
  }

  /**
   * SCROLL (Arcane Barrage): High-energy impact pop per barrage missile hit.
   */
  public spawnArcaneBarrageImpact(
    x: number,
    y: number,
    isCrit: boolean = false,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: isCrit ? '#FDE047' : '#E879F9',
      size: isCrit ? 4.8 : 3.8,
      bornAt: now,
      maxAgeMs: 160,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6 + Math.random() * 0.4;
      const sp = 65 + Math.random() * 65;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#60A5FA' : '#E879F9',
        secondaryColor: '#FFFFFF',
        size: 2.2 + Math.random(),
        bornAt: now,
        maxAgeMs: 220 + Math.random() * 100,
        friction: 0.9,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * SCROLL (Disintegration): Continuous beam motes along channel ray and violent terminus sparks.
   */
  public spawnDisintegrationBeamParticles(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    angle: number,
    warmingUp: boolean,
    now: number = performance.now()
  ): void {
    if (warmingUp) {
      if (Math.random() < 0.5) {
        const a = Math.random() * Math.PI * 2;
        const d = 14 + Math.random() * 14;
        this.acquireParticle({
          x: startX + Math.cos(a) * d,
          y: startY + Math.sin(a) * d,
          vx: 0,
          vy: 0,
          color: '#E879F9',
          size: 2.0,
          bornAt: now,
          maxAgeMs: 200,
          attractX: startX,
          attractY: startY,
          attractStrength: 160,
          shape: 'spark',
          glow: true,
          priority: 'normal',
        });
      }
      return;
    }

    // Beam body motes
    if (Math.random() < 0.65) {
      const t = 0.1 + Math.random() * 0.85;
      const px = startX + (endX - startX) * t;
      const py = startY + (endY - startY) * t;
      const perpAngle = angle + (Math.random() > 0.5 ? Math.PI / 2 : -Math.PI / 2);
      const sp = 25 + Math.random() * 45;
      this.acquireParticle({
        x: px,
        y: py,
        vx: Math.cos(perpAngle) * sp + Math.cos(angle) * 40,
        vy: Math.sin(perpAngle) * sp + Math.sin(angle) * 40,
        color: Math.random() > 0.45 ? '#E879F9' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.2 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 220 + Math.random() * 120,
        friction: 0.92,
        shape: Math.random() > 0.5 ? 'rune' : 'spark',
        glow: true,
        priority: 'normal',
      });
    }

    // Terminus dispersion flare
    if (Math.random() < 0.7) {
      const a = angle + Math.PI + (Math.random() - 0.5) * 1.8;
      const sp = 60 + Math.random() * 85;
      this.acquireParticle({
        x: endX,
        y: endY,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: Math.random() > 0.5 ? '#F0ABFC' : '#BAE6FD',
        secondaryColor: '#FFFFFF',
        size: 2.4,
        bornAt: now,
        maxAgeMs: 200 + Math.random() * 100,
        friction: 0.9,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * RANGER (Eclipse Siege Longbow): Continuous inbound charge-gathering & orbiting cosmic motes
   * surrounding the hero and spiraling into the drawn bow muzzle (zero forward beam particles while holding).
   */
  public spawnEclipseChargeParticles(
    playerX: number,
    playerY: number,
    muzzleX: number,
    muzzleY: number,
    chargeRatio: number,
    now: number = performance.now()
  ): void {
    const ch = Math.max(0.02, Math.min(1, chargeRatio));
    const fullDraw = ch >= 0.82;

    // 1. Swirling cosmic violet & solar-gold charge motes surrounding the hero and converging onto the drawn bow
    const gatherChance = 0.65 + ch * 0.35;
    if (Math.random() < gatherChance) {
      const a = Math.random() * Math.PI * 2;
      const dist = 16 + (1 - ch * 0.4) * 16 + Math.random() * 8;
      const isGold = fullDraw ? Math.random() > 0.35 : Math.random() > 0.72;
      this.acquireParticle({
        x: playerX + Math.cos(a) * dist,
        y: playerY + Math.sin(a) * dist,
        vx: 0,
        vy: 0,
        color: isGold ? '#FDE047' : '#C084FC',
        secondaryColor: '#FFFFFF',
        colorEnd: '#581C87',
        size: fullDraw ? 2.4 : 1.9 + ch * 0.45,
        bornAt: now,
        maxAgeMs: 220 + Math.random() * 90,
        attractX: muzzleX,
        attractY: muzzleY,
        attractStrength: 130 + ch * 115,
        attractSpiralBias: 0.48,
        trailLength: 4,
        trailWidth: 1.2,
        blendMode: 'lighter',
        shape: isGold ? 'diamond' : Math.random() > 0.4 ? 'crystal' : 'spark',
        glow: true,
        priority: 'normal',
      });
    }

    // 2. Ambient orbiting aura sparks circling the player silhouette while charging
    if (Math.random() < 0.45 + ch * 0.4) {
      const orbAngle = Math.random() * Math.PI * 2;
      const orbDist = 14 + Math.random() * 14;
      const isGold = fullDraw && Math.random() > 0.45;
      this.acquireParticle({
        x: playerX + Math.cos(orbAngle) * orbDist,
        y: playerY + Math.sin(orbAngle) * orbDist,
        vx: -Math.sin(orbAngle) * (24 + ch * 26),
        vy: Math.cos(orbAngle) * (24 + ch * 26) - 6,
        color: isGold ? '#FDE047' : '#A855F7',
        secondaryColor: '#FFFFFF',
        colorEnd: '#3B0764',
        size: 1.8 + ch * 0.5,
        bornAt: now,
        maxAgeMs: 200 + Math.random() * 90,
        friction: 0.94,
        blendMode: 'lighter',
        shape: Math.random() > 0.5 ? 'crystal' : 'spark',
        glow: true,
        priority: 'normal',
      });
    }

    // 3. Full-draw corona starburst around bow muzzle (localized around hero)
    if (fullDraw && Math.random() < 0.55) {
      const burstAngle = Math.random() * Math.PI * 2;
      const sp = 24 + Math.random() * 34;
      this.acquireParticle({
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(burstAngle) * sp,
        vy: Math.sin(burstAngle) * sp,
        color: Math.random() > 0.4 ? '#FDE047' : '#C084FC',
        secondaryColor: '#FFFFFF',
        size: 2.3,
        bornAt: now,
        maxAgeMs: 160 + Math.random() * 80,
        friction: 0.89,
        rotation: burstAngle,
        blendMode: 'lighter',
        shape: Math.random() > 0.4 ? 'starburst' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * CLERIC: Solar sunburst cross impact with golden halo ring and divine light motes.
   */
  public spawnClericSmiteHit(
    x: number,
    y: number,
    isCrit: boolean = false,
    now: number = performance.now(),
    weaponId?: string | null
  ): void {
    const isCenser = weaponId === 'cleric_solaris_censer';
    const isCrozier = weaponId === 'cleric_seraphim_crozier';
    const isDawnstar = weaponId === 'cleric_dawnstar_mace';
    const isUnarmed = !isCenser && !isCrozier && !isDawnstar;

    // 1. Divine halo ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: isCenser ? '#34D399' : isCrozier ? '#FEF08A' : isDawnstar ? '#FDE047' : '#E2E8F0',
      secondaryColor: '#FFFFFF',
      size: 4,
      ringRadius: 3,
      ringMaxRadius: isUnarmed ? (isCrit ? 22 : 16) : isCrozier ? (isCrit ? 36 : 28) : isCrit ? 32 : 22,
      ringLineWidth: isUnarmed ? 1.4 : isCrozier ? 2.4 : 2,
      bornAt: now,
      maxAgeMs: isUnarmed ? 190 : 250,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    if (isCrozier) {
      // Secondary judgment brand ring
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#F59E0B',
        secondaryColor: '#FEF9C3',
        size: 3,
        ringRadius: 6,
        ringMaxRadius: 18,
        ringLineWidth: 1.4,
        bornAt: now,
        maxAgeMs: 280,
        shape: 'ring',
        glow: true,
        priority: 'high',
      });
    }

    // 2. Radiant sunburst crosses & glints
    const count = isUnarmed ? (isCrit ? 7 : 5) : isCrit ? 10 : 7;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.3;
      const sp = 70 + Math.random() * 70;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 15,
        color: isCenser
          ? i % 2 === 0
            ? '#34D399'
            : '#FDE047'
          : isCrozier
            ? i % 2 === 0
              ? '#FFFFFF'
              : '#FACC15'
            : isDawnstar
              ? i % 2 === 0
                ? '#FACC15'
                : '#FEF08A'
              : i % 2 === 0
                ? '#FEF9C3'
                : '#CBD5E1',
        secondaryColor: '#FFFFFF',
        size: (isUnarmed ? 2.0 : 2.5) + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: (isUnarmed ? 210 : 300) + Math.random() * 140,
        gravity: -15, // Upward floating holy radiance
        friction: 0.92,
        shape: isUnarmed ? 'spark' : i % 2 === 0 ? 'cross' : 'starburst',
        glow: true,
        priority: isCrit ? 'critical' : 'high',
      });
    }
  }

  /**
   * CLERIC (Tactical: Sanctified Pulse): Twin consecration rings (210px emerald heal halo
   * + 135px golden smite pulse), central solar starburst, and ascending holy crosses.
   */
  public spawnClericSanctifiedPulse(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // 1. Outer emerald healing halo wave (210px) + inner golden smite wave (135px)
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#34D399',
      size: 4,
      ringRadius: 12,
      ringMaxRadius: 210,
      ringLineWidth: 2.6,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      alphaStart: 0.85,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: 135,
      ringLineWidth: 3.0,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      alphaStart: 0.96,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: 72,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 240,
      shape: 'ring',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
      priority: 'high',
    });

    // 2. Central radiant starburst
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FACC15',
      size: 6.5,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    // 3. Radial golden crosses & emerald-gold healing glints
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      const sp = 115 + Math.random() * 85;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 14,
        color: i % 3 === 0 ? '#34D399' : i % 3 === 1 ? '#FACC15' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.9,
        bornAt: now,
        maxAgeMs: 400 + Math.random() * 140,
        gravity: -26,
        friction: 0.9,
        shape: i % 2 === 0 ? 'cross' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * CLERIC (Seraphim Crozier — Seraphic Judgment): Celestial judgment pillar descent
   * with twin golden shockwave rings, angelic starbursts, and rising radiant sparks.
   */
  public spawnClericSeraphicJudgmentBurst(
    x: number,
    y: number,
    radius: number = 110,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: radius,
      ringLineWidth: 3.4,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      alphaStart: 0.98,
      alphaEnd: 0,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 5,
      ringRadius: 6,
      ringMaxRadius: radius * 0.62,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      alphaStart: 0.95,
      alphaEnd: 0,
      priority: 'critical',
    });

    // Descending light pillar streaks
    for (let i = 0; i < 6; i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 150 + i * 24,
        vx: 0,
        vy: 130,
        color: i % 2 === 0 ? '#FEF9C3' : '#FACC15',
        size: 3.2,
        bornAt: now,
        maxAgeMs: 240,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }

    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      const sp = 125 + Math.random() * 95;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 18,
        color: i % 2 === 0 ? '#FDE047' : '#F59E0B',
        secondaryColor: '#FFFFFF',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 380 + Math.random() * 120,
        gravity: -28,
        friction: 0.89,
        shape: i % 3 === 0 ? 'starburst' : i % 3 === 1 ? 'cross' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * CLERIC (Ultimate: Solar Beacon): Consecration sun pillar activation burst.
   */
  public spawnClericSolarBeaconCast(
    x: number,
    y: number,
    radius: number = 115,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 4,
      ringRadius: 10,
      ringMaxRadius: radius,
      ringLineWidth: 2.6,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FDE047',
      size: 6.5,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: x + Math.cos(a) * (radius * 0.45),
        y: y + Math.sin(a) * (radius * 0.45),
        vx: Math.cos(a) * 28,
        vy: -35 - Math.random() * 25,
        color: i % 2 === 0 ? '#FDE047' : '#FFFFFF',
        secondaryColor: '#FEF08A',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 520,
        gravity: -20,
        friction: 0.94,
        fadeInRatio: 0.15,
        shape: i % 2 === 0 ? 'cross' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * CLERIC: Divine heal burst with expanding golden halo ring and ascending holy crosses.
   */
  public spawnClericHealBurst(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // 1. Halo expansion ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      secondaryColor: '#FDE047',
      size: 4,
      ringRadius: 2,
      ringMaxRadius: 28,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // 2. Ascending holy cross glints
    for (let i = 0; i < 8; i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 16,
        vy: -25 - Math.random() * 30,
        color: i % 2 === 0 ? '#FDE047' : '#FFFFFF',
        secondaryColor: '#FEF08A',
        size: 2.2 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 480 + Math.random() * 200,
        gravity: -20,
        friction: 0.95,
        fadeInRatio: 0.2,
        shape: i % 2 === 0 ? 'cross' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * CLERIC: Solar Beacon & Radiant Aura ascending divine crosses and celestial glints.
   */
  public spawnClericBeaconMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.22) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.85;
      this.acquireParticle({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 10,
        vy: -20 - Math.random() * 20,
        color: Math.random() > 0.5 ? '#FDE047' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 2.0 + Math.random() * 1.2,
        bornAt: now,
        maxAgeMs: 460 + Math.random() * 180,
        gravity: -18,
        friction: 0.96,
        fadeInRatio: 0.2,
        shape: Math.random() > 0.4 ? 'cross' : 'starburst',
        glow: false,
        priority: 'low',
      });
    }
  }

  // =========================================================================
  // BOSS-SPECIFIC SKILL VISUAL EFFECTS (FLOORS 1-10)
  // =========================================================================

  // --- FLOOR 1: Warden Malakor (Highkeep Iron Knight / Shield Bastion) ---

  public spawnMalakorBulwarkCast(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // Heavy metallic bastion shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#60A5FA',
      colorEnd: '#F59E0B',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: 48,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // Interlocking orbiting steel-gold hexagon shield plates
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: x + Math.cos(a) * 34,
        y: y + Math.sin(a) * 34,
        vx: 0,
        vy: 0,
        color: i % 2 === 0 ? '#60A5FA' : '#F59E0B',
        secondaryColor: '#FFFFFF',
        size: 3.4,
        bornAt: now,
        maxAgeMs: 480,
        orbitCenterX: x,
        orbitCenterY: y,
        orbitRadius: 34,
        orbitSpeed: 4.0,
        orbitAngle: a,
        shape: 'hexagon',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnMalakorTripleCleave(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // Three crimson-steel greatsword crescent waves across the cleave cone
    const offsets = [-0.28, 0, 0.28];
    for (let idx = 0; idx < offsets.length; idx++) {
      const a = angle + offsets[idx];
      for (let k = 0; k < 4; k++) {
        const sp = 140 + k * 40;
        const spread = a + (Math.random() - 0.5) * 0.14;
        this.acquireParticle({
          x: x + Math.cos(a) * 16,
          y: y + Math.sin(a) * 16,
          vx: Math.cos(spread) * sp,
          vy: Math.sin(spread) * sp,
          color: k % 2 === 0 ? '#EF4444' : '#F59E0B',
          secondaryColor: '#FFFFFF',
          colorEnd: '#7F1D1D',
          size: k === 0 ? 4.2 : 2.5,
          bornAt: now,
          maxAgeMs: 300,
          friction: 0.9,
          rotation: spread,
          stretchWithVelocity: true,
          stretchFactor: 0.008,
          shape: k === 0 ? 'crescent' : 'streak',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnMalakorGroundSlamImpact(
    x: number,
    y: number,
    radius: number = 88,
    now: number = performance.now()
  ): void {
    // Highkeep seismic shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F59E0B',
      colorEnd: '#EF4444',
      size: 5,
      ringRadius: 8,
      ringMaxRadius: radius * 0.9,
      ringLineWidth: 3.0,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    // Flying bastion cobblestone shards & dust plumes
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14 + (Math.random() - 0.5) * 0.2;
      const sp = 85 + Math.random() * 105;
      const isDust = i % 3 === 0;
      this.acquireParticle({
        x: x + Math.cos(a) * 10,
        y: y + Math.sin(a) * 10,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (isDust ? 20 : 35),
        color: isDust ? '#94A3B8' : i % 2 === 0 ? '#EF4444' : '#F59E0B',
        secondaryColor: '#FEF08A',
        colorEnd: '#334155',
        size: isDust ? 4.2 : 2.6,
        bornAt: now,
        maxAgeMs: isDust ? 420 : 340,
        gravity: isDust ? -12 : 160,
        friction: 0.9,
        rotation: a,
        angularVelocity: (Math.random() - 0.5) * 10,
        shape: isDust ? 'smoke' : i % 2 === 0 ? 'shard' : 'triangle',
        glow: !isDust,
        priority: 'high',
      });
    }
  }

  public spawnMalakorWarCharge(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // Roaring bull-rush ring + diamond crest
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F59E0B',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: 42,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    for (let i = 0; i < 10; i++) {
      const back = angle + Math.PI + (Math.random() - 0.5) * 0.8;
      const sp = 95 + Math.random() * 90;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(back) * sp,
        vy: Math.sin(back) * sp,
        color: i % 2 === 0 ? '#F59E0B' : '#EF4444',
        secondaryColor: '#FFFFFF',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 320,
        friction: 0.9,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: i % 3 === 0 ? 'smoke' : 'streak',
        glow: i % 3 !== 0,
        priority: 'high',
      });
    }
  }

  public spawnMalakorChargeTrail(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.48) {
      const back = angle + Math.PI + (Math.random() - 0.5) * 0.5;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 10,
        y: y + 8 + (Math.random() - 0.5) * 6,
        vx: Math.cos(back) * 65,
        vy: Math.sin(back) * 65,
        color: Math.random() > 0.5 ? '#F59E0B' : '#94A3B8',
        colorEnd: '#334155',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 260,
        friction: 0.9,
        shape: Math.random() > 0.4 ? 'smoke' : 'streak',
        stretchWithVelocity: true,
        glow: false,
        priority: 'low',
      });
    }
  }

  // --- FLOOR 2: Archlich Vaelor (Sunken Crypt Necromancer-Frost Lich) ---

  public spawnVaelorFrostNovaBurst(
    x: number,
    y: number,
    radius: number = 72,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#BAE6FD',
      colorEnd: '#A855F7',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: radius * 0.95,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12 + (Math.random() - 0.5) * 0.2;
      const sp = 80 + Math.random() * 100;
      this.acquireParticle({
        x: x + Math.cos(a) * 8,
        y: y + Math.sin(a) * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 3 === 0 ? '#A855F7' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#1E1B4B',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 380,
        friction: 0.91,
        rotation: a,
        angularVelocity: 8,
        shape: i % 2 === 0 ? 'shard' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnVaelorSoulSiphonTether(
    targetX: number,
    targetY: number,
    bossX: number,
    bossY: number,
    now: number = performance.now()
  ): void {
    // Victim drain ring
    this.acquireParticle({
      x: targetX,
      y: targetY,
      vx: 0,
      vy: 0,
      color: '#A855F7',
      size: 3,
      ringRadius: 20,
      ringMaxRadius: 4,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    // Stream of stolen souls attracted from victim back to Vaelor's phylactery
    const steps = 9;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const sx = targetX + (bossX - targetX) * t + (Math.random() - 0.5) * 12;
      const sy = targetY + (bossY - targetY) * t + (Math.random() - 0.5) * 12;
      this.acquireParticle({
        x: sx,
        y: sy,
        vx: (bossX - sx) * 1.4,
        vy: (bossY - sy) * 1.4,
        color: i % 2 === 0 ? '#A855F7' : '#34D399',
        secondaryColor: '#E0F2FE',
        size: 2.6,
        bornAt: now + i * 18,
        maxAgeMs: 360,
        attractX: bossX,
        attractY: bossY,
        attractStrength: 340,
        attractMinDist: 6,
        attractSpiralBias: 0.45,
        shape: i % 2 === 0 ? 'rune' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }

    // Phylactery soul absorption starburst at boss
    this.acquireParticle({
      x: bossX,
      y: bossY,
      vx: 0,
      vy: 0,
      color: '#34D399',
      secondaryColor: '#FFFFFF',
      size: 4.5,
      bornAt: now + 90,
      maxAgeMs: 240,
      angularVelocity: 6,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });
  }

  public spawnVaelorSoulHail(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 5 Spectral Soul-Frost Wisps bursting forward
    for (let k = -2; k <= 2; k++) {
      const a = angle + k * 0.24;
      for (let j = 0; j < 2; j++) {
        this.acquireParticle({
          x: x + Math.cos(a) * 14,
          y: y + Math.sin(a) * 14,
          vx: Math.cos(a) * (120 + j * 45),
          vy: Math.sin(a) * (120 + j * 45),
          color: j === 0 ? '#38BDF8' : '#C084FC',
          secondaryColor: '#FFFFFF',
          size: 2.5,
          bornAt: now,
          maxAgeMs: 340,
          friction: 0.92,
          curveDrift: k * 18,
          shape: j === 0 ? 'diamond' : 'rune',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnVaelorDeathRing(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#A855F7',
      colorEnd: '#38BDF8',
      size: 4,
      ringRadius: 10,
      ringMaxRadius: 72,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      this.acquireParticle({
        x: x + Math.cos(a) * 12,
        y: y + Math.sin(a) * 12,
        vx: Math.cos(a) * 130,
        vy: Math.sin(a) * 130,
        color: i % 2 === 0 ? '#A855F7' : '#E2E8F0',
        secondaryColor: '#38BDF8',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 420,
        friction: 0.93,
        spiralSpeed: 2.0,
        shape: i % 2 === 0 ? 'rune' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  // --- FLOOR 3: Ignis, Cinder Sovereign (Obsidian Caldera Fire Titan) ---

  public spawnIgnisMagmaEruption(
    x: number,
    y: number,
    radius: number = 84,
    now: number = performance.now()
  ): void {
    // Superheated molten geyser fountain + cracked obsidian shards
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14 + (Math.random() - 0.5) * 0.25;
      const isFlame = i % 3 !== 0;
      this.acquireParticle({
        x: x + Math.cos(a) * (Math.random() * radius * 0.4),
        y: y + Math.sin(a) * (Math.random() * radius * 0.4),
        vx: Math.cos(a) * (isFlame ? 35 : 95),
        vy: (isFlame ? -95 : Math.sin(a) * 95) - Math.random() * 40,
        color: isFlame ? (i % 2 === 0 ? '#F97316' : '#FEF08A') : '#7F1D1D',
        secondaryColor: '#FEF08A',
        colorEnd: '#450A0A',
        size: isFlame ? 3.4 : 2.6,
        bornAt: now,
        maxAgeMs: isFlame ? 460 : 380,
        gravity: isFlame ? -35 : 140,
        friction: 0.93,
        shape: isFlame ? 'flame' : 'shard',
        glow: isFlame,
        priority: 'high',
      });
    }
  }

  public spawnIgnisFissureWave(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 5-prong ground magma cone
    for (let off = -2; off <= 2; off++) {
      const a = angle + off * 0.18;
      for (let d = 0; d < 2; d++) {
        this.acquireParticle({
          x: x + Math.cos(a) * 16,
          y: y + Math.sin(a) * 16,
          vx: Math.cos(a) * (135 + d * 45),
          vy: Math.sin(a) * (135 + d * 45),
          color: d === 0 ? '#F97316' : '#FEF08A',
          colorEnd: '#991B1B',
          size: d === 0 ? 3.2 : 2.2,
          bornAt: now,
          maxAgeMs: 360,
          friction: 0.91,
          stretchWithVelocity: true,
          shape: d === 0 ? 'flame' : 'triangle',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnIgnisCinderSpiral(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // Swirling Archimedean ember cyclone
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      this.acquireParticle({
        x: x + Math.cos(a) * 16,
        y: y + Math.sin(a) * 16,
        vx: Math.cos(a) * 110,
        vy: Math.sin(a) * 110,
        color: i % 2 === 0 ? '#F59E0B' : '#EF4444',
        secondaryColor: '#FEF08A',
        colorEnd: '#7F1D1D',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 480,
        spiralSpeed: 4.5,
        curveDrift: 55,
        friction: 0.94,
        shape: i % 2 === 0 ? 'flame' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnIgnisCoreDetonation(
    x: number,
    y: number,
    radius: number = 110,
    now: number = performance.now()
  ): void {
    for (let r = 0; r < 2; r++) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: r === 0 ? '#FEF08A' : '#EF4444',
        colorEnd: '#7F1D1D',
        size: 5,
        ringRadius: 8,
        ringMaxRadius: radius * (r === 0 ? 0.65 : 1.0),
        ringLineWidth: r === 0 ? 3.2 : 2.2,
        bornAt: now + r * 40,
        maxAgeMs: 360,
        shape: 'ring',
        glow: true,
        priority: 'critical',
      });
    }

    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      const sp = 100 + Math.random() * 110;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 20,
        color: i % 3 === 0 ? '#FEF08A' : i % 3 === 1 ? '#F97316' : '#EF4444',
        colorEnd: '#450A0A',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 440,
        friction: 0.9,
        shape: i % 3 === 0 ? 'starburst' : i % 3 === 1 ? 'flame' : 'shard',
        glow: true,
        priority: 'critical',
      });
    }
  }

  // --- FLOOR 4: Void-Eater Malice (Shadow Chasm Abyssal Leviathan) ---

  public spawnMaliceSingularityImplosion(
    x: number,
    y: number,
    radius: number = 115,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F43F5E',
      colorEnd: '#581C87',
      size: 5,
      ringRadius: radius * 0.75,
      ringMaxRadius: 4,
      ringLineWidth: 3.2,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      this.acquireParticle({
        x: x + Math.cos(a) * (radius * 0.55),
        y: y + Math.sin(a) * (radius * 0.55),
        vx: -Math.cos(a) * 60,
        vy: -Math.sin(a) * 60,
        color: i % 2 === 0 ? '#E879F9' : '#F43F5E',
        colorEnd: '#0F0718',
        size: 3.2,
        bornAt: now,
        maxAgeMs: 300,
        attractX: x,
        attractY: y,
        attractStrength: 420,
        attractSpiralBias: 0.7,
        shape: i % 2 === 0 ? 'crescent' : 'rune',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnMaliceTendrilFlurry(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 6 whipping shadow tentacles radiating outward
    for (let k = 0; k < 6; k++) {
      const a = angle + (k * Math.PI * 2) / 6;
      for (let j = 0; j < 2; j++) {
        this.acquireParticle({
          x: x + Math.cos(a) * 14,
          y: y + Math.sin(a) * 14,
          vx: Math.cos(a) * (145 + j * 40),
          vy: Math.sin(a) * (145 + j * 40),
          color: j === 0 ? '#A855F7' : '#F43F5E',
          colorEnd: '#0F0718',
          size: 2.8,
          bornAt: now,
          maxAgeMs: 360,
          waveAmplitude: 5,
          waveFrequency: 8,
          curveDrift: (k % 2 === 0 ? 1 : -1) * 45,
          rotation: a,
          shape: j === 0 ? 'crescent' : 'streak',
          stretchWithVelocity: true,
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnMaliceVoidStep(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    now: number = performance.now()
  ): void {
    // Departure implosion at old coordinate
    this.spawnMaliceSingularityImplosion(fromX, fromY, 52, now);
    // Arrival abyssal scythe starburst at new coordinate
    this.acquireParticle({
      x: toX,
      y: toY,
      vx: 0,
      vy: 0,
      color: '#E879F9',
      secondaryColor: '#F43F5E',
      size: 6,
      bornAt: now,
      maxAgeMs: 280,
      angularVelocity: 8,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: toX,
        y: toY,
        vx: Math.cos(a) * 125,
        vy: Math.sin(a) * 125,
        color: i % 2 === 0 ? '#E879F9' : '#A855F7',
        colorEnd: '#0F0718',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 320,
        rotation: a,
        angularVelocity: 10,
        shape: 'crescent',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnMaliceAbyssalNova(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F43F5E',
      colorEnd: '#581C87',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: 78,
      ringLineWidth: 3,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 145,
        vy: Math.sin(a) * 145,
        color: i % 2 === 0 ? '#F43F5E' : '#A855F7',
        colorEnd: '#0F0718',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 420,
        spiralSpeed: 3.0,
        rotation: a,
        shape: i % 2 === 0 ? 'crescent' : 'smoke',
        glow: i % 2 === 0,
        priority: 'high',
      });
    }
  }

  // --- FLOOR 5: Archon of Nothingness (Void Spire Cosmic Celestial) ---

  public spawnArchonSupernovaBurst(
    x: number,
    y: number,
    radius: number = 140,
    now: number = performance.now()
  ): void {
    for (let r = 0; r < 2; r++) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: r === 0 ? '#F472B6' : '#38BDF8',
        size: 5,
        ringRadius: 12,
        ringMaxRadius: radius * (r === 0 ? 1.0 : 0.7),
        ringLineWidth: 3.2,
        bornAt: now + r * 35,
        maxAgeMs: 380,
        shape: 'ring',
        glow: true,
        priority: 'critical',
      });
    }

    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 155,
        vy: Math.sin(a) * 155,
        color: i % 3 === 0 ? '#F472B6' : i % 3 === 1 ? '#38BDF8' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 3.2,
        bornAt: now,
        maxAgeMs: 420,
        friction: 0.91,
        shape: i % 2 === 0 ? 'starburst' : 'cross',
        glow: true,
        priority: 'critical',
      });
    }
  }

  public spawnArchonStarbeamStrike(
    x: number,
    y: number,
    radius: number = 70,
    now: number = performance.now()
  ): void {
    // Descending orbital celestial pillar streaks slamming into ground
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#38BDF8',
      colorEnd: '#FEF08A',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: radius * 0.9,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    for (let i = 0; i < 6; i++) {
      const ox = (Math.random() - 0.5) * radius * 0.8;
      this.acquireParticle({
        x: x + ox,
        y: y - 70 - i * 16,
        vx: 0,
        vy: 360,
        color: i % 2 === 0 ? '#FFFFFF' : '#FEF08A',
        secondaryColor: '#38BDF8',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 240,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: 'streak',
        glow: true,
        priority: 'high',
      });
    }

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      secondaryColor: '#FFFFFF',
      size: 6,
      bornAt: now,
      maxAgeMs: 280,
      angularVelocity: 8,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });
  }

  public spawnArchonCosmicVolley(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    for (let k = -2; k <= 3; k++) {
      const a = angle + k * 0.16;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 165,
        vy: Math.sin(a) * 165,
        color: k % 2 === 0 ? '#818CF8' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 320,
        friction: 0.92,
        rotation: a,
        shape: k % 2 === 0 ? 'shard' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnArchonConstellationSpiral(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 140,
        vy: Math.sin(a) * 140,
        color: i % 2 === 0 ? '#38BDF8' : '#FEF08A',
        secondaryColor: '#818CF8',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 440,
        spiralSpeed: 2.6,
        friction: 0.94,
        shape: i % 2 === 0 ? 'rune' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  // --- FLOOR 6: Elyndor, Keeper of the Last Hymn (Golden Harp Choir Angel) ---

  public spawnElyndorResonantCrescendo(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // Expanding golden harp acoustic rings
    for (let r = 0; r < 2; r++) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: r === 0 ? '#FEF08A' : '#F59E0B',
        size: 4,
        ringRadius: 8,
        ringMaxRadius: 56 + r * 18,
        ringLineWidth: 2.2,
        bornAt: now + r * 45,
        maxAgeMs: 360,
        shape: 'ring',
        glow: true,
        priority: 'high',
      });
    }

    // Harmonic sinusoidal wave notes sweeping outward along lane axis
    for (let i = 0; i < 9; i++) {
      const a = angle + (i - 4) * 0.14;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 130,
        vy: Math.sin(a) * 130,
        color: i % 2 === 0 ? '#FEF08A' : '#FBBF24',
        secondaryColor: '#FFFFFF',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 420,
        waveAmplitude: 6,
        waveFrequency: 9,
        friction: 0.93,
        shape: i % 2 === 0 ? 'diamond' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnElyndorHarpLaneMotes(
    x: number,
    y: number,
    width: number,
    height: number,
    angle: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.28) {
      const along = (Math.random() - 0.5) * width * 0.85;
      const across = (Math.random() - 0.5) * height * 0.7;
      const px = x + Math.cos(angle) * along - Math.sin(angle) * across;
      const py = y + Math.sin(angle) * along + Math.cos(angle) * across;
      this.acquireParticle({
        x: px,
        y: py,
        vx: Math.cos(angle) * 35,
        vy: Math.sin(angle) * 35 - 12,
        color: '#FEF08A',
        colorEnd: '#F59E0B',
        size: 2.0,
        bornAt: now,
        maxAgeMs: 380,
        waveAmplitude: 3,
        waveFrequency: 7,
        shape: Math.random() > 0.5 ? 'diamond' : 'cross',
        glow: false,
        priority: 'low',
      });
    }
  }

  public spawnElyndorLamentBurst(
    x: number,
    y: number,
    radius: number = 65,
    now: number = performance.now()
  ): void {
    // Consecrated golden prayer chime ring + ascending hymn crosses
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      colorEnd: '#F59E0B',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: radius * 0.9,
      ringLineWidth: 2.4,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      const sp = 55 + Math.random() * 65;
      this.acquireParticle({
        x: x + Math.cos(a) * 8,
        y: y + Math.sin(a) * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 24,
        color: i % 2 === 0 ? '#FEF08A' : '#FFFFFF',
        secondaryColor: '#F59E0B',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 420,
        gravity: -22,
        friction: 0.93,
        shape: i % 2 === 0 ? 'cross' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnElyndorDivineChorus(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 3 sweeping harmonic choir chord beams
    for (let c = -1; c <= 1; c++) {
      const beamAngle = angle + c * 0.45;
      for (let j = 0; j < 4; j++) {
        this.acquireParticle({
          x: x + Math.cos(beamAngle) * (16 + j * 14),
          y: y + Math.sin(beamAngle) * (16 + j * 14),
          vx: Math.cos(beamAngle) * 185,
          vy: Math.sin(beamAngle) * 185,
          color: j % 2 === 0 ? '#FBBF24' : '#FFFBEB',
          size: 2.6,
          bornAt: now + j * 18,
          maxAgeMs: 340,
          stretchWithVelocity: true,
          stretchFactor: 0.009,
          shape: j % 2 === 0 ? 'streak' : 'cross',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnElyndorChorusRemembrance(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // Full-arena 5-way harp psalm starburst + grand acoustic resonance
    for (let r = 0; r < 2; r++) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: '#FEF08A',
        size: 5,
        ringRadius: 12,
        ringMaxRadius: 72 + r * 28,
        ringLineWidth: 2.6,
        bornAt: now + r * 55,
        maxAgeMs: 420,
        shape: 'ring',
        glow: true,
        priority: 'critical',
      });
    }
    for (let i = 0; i < 15; i++) {
      const a = (i * Math.PI * 2) / 15;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 125,
        vy: Math.sin(a) * 125 - 15,
        color: i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#FEF08A' : '#F59E0B',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 480,
        gravity: -16,
        friction: 0.93,
        shape: i % 2 === 0 ? 'starburst' : 'cross',
        glow: true,
        priority: 'critical',
      });
    }
  }

  // --- FLOOR 7: Zadkiel, Keeper of the Ashen Reliquary ---

  public spawnZadkielAshenCloudMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.36) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.78;
      const isAsh = Math.random() > 0.35;
      this.acquireParticle({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 16,
        vy: -18 - Math.random() * 20,
        color: isAsh ? '#A8A29E' : '#D9AA52',
        colorEnd: '#44403C',
        secondaryColor: '#FEF08A',
        size: isAsh ? 3.8 : 2.1,
        startScale: isAsh ? 0.9 : 1.0,
        endScale: isAsh ? 1.6 : 0.3,
        bornAt: now,
        maxAgeMs: 560 + Math.random() * 220,
        friction: 0.95,
        wander: 8,
        shape: isAsh ? 'smoke' : 'diamond',
        glow: false,
        priority: 'low',
      });
    }
  }

  public spawnZadkielCenserSweepSparks(
    x: number,
    y: number,
    angle: number,
    radius: number,
    progress: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.55) {
      const startAng = angle - (Math.PI * 3) / 4;
      const sweepCur = startAng + Math.PI * 1.5 * progress;
      const headX = x + Math.cos(sweepCur) * radius;
      const headY = y + Math.sin(sweepCur) * radius;
      const tangAngle = sweepCur + Math.PI / 2;
      this.acquireParticle({
        x: headX + (Math.random() - 0.5) * 6,
        y: headY + (Math.random() - 0.5) * 6,
        vx: -Math.cos(tangAngle) * 45 + (Math.random() - 0.5) * 20,
        vy: -Math.sin(tangAngle) * 45 - 15,
        color: Math.random() > 0.4 ? '#F59E0B' : '#CBD5E1',
        secondaryColor: '#FEF08A',
        colorEnd: '#78716C',
        size: 2.5,
        bornAt: now,
        maxAgeMs: 320,
        friction: 0.92,
        shape: Math.random() > 0.4 ? 'flame' : 'hexagon',
        glow: false,
        priority: 'normal',
      });
    }
  }

  public spawnZadkielReliquaryAwakening(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#CBD5E1',
      colorEnd: '#D9AA52',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: 56,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI * 2) / 9;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 65,
        vy: Math.sin(a) * 65 - 20,
        color: i % 2 === 0 ? '#E2E8F0' : '#D9AA52',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 420,
        gravity: -18,
        friction: 0.94,
        shape: i % 2 === 0 ? 'hexagon' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnZadkielRelicDetonation(
    x: number,
    y: number,
    radius: number = 70,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#D9AA52',
      size: 4,
      ringRadius: 8,
      ringMaxRadius: radius * 0.9,
      ringLineWidth: 2.5,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 85,
        vy: Math.sin(a) * 85 - 24,
        color: i % 2 === 0 ? '#E2E8F0' : '#D9AA52',
        colorEnd: '#57534E',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 400,
        gravity: -20,
        friction: 0.92,
        shape: i % 3 === 0 ? 'smoke' : i % 2 === 0 ? 'diamond' : 'cross',
        glow: i % 3 !== 0,
        priority: 'high',
      });
    }
  }

  public spawnZadkielJudgmentCast(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    for (let off = -1; off <= 1; off++) {
      const a = angle + off * 0.3;
      for (let j = 0; j < 4; j++) {
        this.acquireParticle({
          x: x + Math.cos(a) * 14,
          y: y + Math.sin(a) * 14,
          vx: Math.cos(a) * (130 + j * 30),
          vy: Math.sin(a) * (130 + j * 30),
          color: j % 2 === 0 ? '#FEF08A' : '#D9AA52',
          colorEnd: '#57534E',
          size: 2.8,
          bornAt: now,
          maxAgeMs: 360,
          friction: 0.92,
          stretchWithVelocity: true,
          shape: j % 2 === 0 ? 'flame' : 'shard',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  // --- FLOOR 8: Sariel, Warden of the Veiled Scripture ---

  public spawnSarielScriptureBinding(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // Intersecting calligraphic ink & forbidden purple rune bursts
    for (let axis = 0; axis < 4; axis++) {
      const a = angle + (axis * Math.PI) / 2;
      for (let step = 1; step <= 4; step++) {
        this.acquireParticle({
          x: x + Math.cos(a) * (step * 26),
          y: y + Math.sin(a) * (step * 26),
          vx: Math.cos(a) * 35,
          vy: Math.sin(a) * 35,
          color: step % 2 === 0 ? '#E879F9' : '#FEF08A',
          colorEnd: '#581C87',
          size: 2.8,
          bornAt: now + step * 25,
          maxAgeMs: 360,
          angularVelocity: 5,
          shape: step % 2 === 0 ? 'rune' : 'cross',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnSarielScriptureDetonation(
    x: number,
    y: number,
    width: number,
    angle: number,
    now: number = performance.now()
  ): void {
    const half = width * 0.42;
    for (let i = -4; i <= 4; i++) {
      const dist = (i / 4) * half;
      const px = x + Math.cos(angle) * dist;
      const py = y + Math.sin(angle) * dist;
      this.acquireParticle({
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * 35,
        vy: (Math.random() - 0.5) * 35 - 15,
        color: i % 2 === 0 ? '#E879F9' : '#FEF08A',
        colorEnd: '#581C87',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 320,
        shape: i % 2 === 0 ? 'rune' : 'starburst',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSarielForbiddenPageBurst(
    x: number,
    y: number,
    radius: number = 60,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#E879F9',
      colorEnd: '#FEF08A',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: radius * 0.9,
      ringLineWidth: 2.4,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 95,
        vy: Math.sin(a) * 95 - 15,
        color: i % 3 === 0 ? '#FAF8F5' : i % 3 === 1 ? '#A855F7' : '#F59E0B',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 380,
        friction: 0.91,
        angularVelocity: 8,
        shape: i % 2 === 0 ? 'rune' : 'diamond',
        glow: i % 3 !== 0,
        priority: 'high',
      });
    }
  }

  public spawnSarielSilenceSealMotes(
    x: number,
    y: number,
    radius: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.35) {
      const a = Math.random() * Math.PI * 2;
      const dist = radius * 0.85;
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.cos(a) * 28,
        vy: -Math.sin(a) * 28,
        color: Math.random() > 0.5 ? '#C084FC' : '#FEF08A',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 380,
        attractX: x,
        attractY: y,
        attractStrength: 150,
        attractSpiralBias: 0.65,
        shape: Math.random() > 0.5 ? 'rune' : 'hexagon',
        glow: false,
        priority: 'low',
      });
    }
  }

  public spawnSarielSilenceDetonation(
    x: number,
    y: number,
    radius: number = 75,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      size: 4,
      ringRadius: radius * 0.8,
      ringMaxRadius: 4,
      ringLineWidth: 2.6,
      bornAt: now,
      maxAgeMs: 260,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x: x + Math.cos(a) * 10,
        y: y + Math.sin(a) * 10,
        vx: Math.cos(a) * 85,
        vy: Math.sin(a) * 85,
        color: i % 2 === 0 ? '#E879F9' : '#FEF08A',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 340,
        friction: 0.92,
        shape: i % 2 === 0 ? 'hexagon' : 'rune',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSarielHereticalVolley(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      const isHoly = i % 2 === 0;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 135,
        vy: Math.sin(a) * 135,
        color: isHoly ? '#FEF08A' : '#F43F5E',
        secondaryColor: isHoly ? '#FFFFFF' : '#A855F7',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 420,
        spiralSpeed: isHoly ? 2.8 : -2.8,
        friction: 0.93,
        shape: isHoly ? 'rune' : 'crescent',
        glow: true,
        priority: 'critical',
      });
    }
  }

  // --- FLOOR 9: Seraphel, Sentinel of the Final Seal (Solar Lance Archangel) ---

  public spawnSeraphelPiercingLine(
    x: number,
    y: number,
    angle: number,
    width: number = 380,
    now: number = performance.now()
  ): void {
    // Blinding spearhead starburst at runway end + supersonic streaks down the corridor
    const steps = 8;
    for (let s = 0; s < steps; s++) {
      const dist = (s / (steps - 1)) * width;
      const sx = x + Math.cos(angle) * dist;
      const sy = y + Math.sin(angle) * dist;
      this.acquireParticle({
        x: sx,
        y: sy,
        vx: Math.cos(angle) * 140,
        vy: Math.sin(angle) * 140,
        color: s % 2 === 0 ? '#FFFFFF' : '#FDE047',
        secondaryColor: '#38BDF8',
        size: 3.0,
        bornAt: now + s * 14,
        maxAgeMs: 260,
        stretchWithVelocity: true,
        stretchFactor: 0.01,
        shape: s === steps - 1 ? 'starburst' : 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSeraphelLancefallImpact(
    x: number,
    y: number,
    radius: number = 65,
    now: number = performance.now()
  ): void {
    // High-speed plunging lance streak + solar impact shockwave + sky shards
    this.acquireParticle({
      x,
      y: y - 55,
      vx: 0,
      vy: 380,
      color: '#FFFFFF',
      secondaryColor: '#FDE047',
      size: 3.5,
      bornAt: now,
      maxAgeMs: 180,
      stretchWithVelocity: true,
      stretchFactor: 0.01,
      shape: 'streak',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      colorEnd: '#38BDF8',
      size: 4,
      ringRadius: 6,
      ringMaxRadius: radius * 0.95,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 115,
        vy: Math.sin(a) * 115,
        color: i % 2 === 0 ? '#FBBF24' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        size: 2.6,
        bornAt: now,
        maxAgeMs: 320,
        friction: 0.91,
        rotation: a,
        shape: i % 2 === 0 ? 'shard' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnSeraphelAerialJudgment(
    x: number,
    y: number,
    angle: number,
    now: number = performance.now()
  ): void {
    // 3-way winged sky-blue & solar feather-quill dive trails
    for (let d = -1; d <= 1; d++) {
      const diveAng = angle + d * 0.35;
      for (let j = 0; j < 4; j++) {
        this.acquireParticle({
          x: x + Math.cos(diveAng) * (j * 16),
          y: y + Math.sin(diveAng) * (j * 16),
          vx: Math.cos(diveAng) * 170,
          vy: Math.sin(diveAng) * 170,
          color: j % 2 === 0 ? '#38BDF8' : '#FEF08A',
          secondaryColor: '#FFFFFF',
          size: 2.8,
          bornAt: now,
          maxAgeMs: 320,
          rotation: diveAng,
          stretchWithVelocity: true,
          shape: j % 2 === 0 ? 'triangle' : 'streak',
          glow: true,
          priority: 'high',
        });
      }
    }
  }

  public spawnSeraphelSpearfallCascade(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FBBF24',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: 86,
      ringLineWidth: 2.6,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      this.acquireParticle({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * 110,
        vy: Math.sin(a) * 110,
        color: i % 2 === 0 ? '#FBBF24' : '#38BDF8',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 380,
        friction: 0.92,
        shape: i % 2 === 0 ? 'cross' : 'shard',
        glow: true,
        priority: 'high',
      });
    }
  }

  // --- FLOOR 10: Oriphiel, The Last Warden (Supreme Solar Aegis Archangel) ---

  public spawnOriphielWardenEdictCast(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // Imperial crimson-gold decree starburst + radiating cardinal beams
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#EF4444',
      colorEnd: '#F59E0B',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: 68,
      ringLineWidth: 2.8,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 140,
        vy: Math.sin(a) * 140,
        color: i % 2 === 0 ? '#EF4444' : '#FEF08A',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 360,
        stretchWithVelocity: true,
        shape: i % 2 === 0 ? 'streak' : 'cross',
        glow: true,
        priority: 'high',
      });
    }
  }

  public spawnOriphielEdictExecution(
    x: number,
    y: number,
    radius: number,
    quadrant: number,
    now: number = performance.now()
  ): void {
    // Sweeping guillotine crescent slashes across the condemned arena quadrant
    const startAng = (quadrant * Math.PI) / 2;
    for (let i = 0; i < 5; i++) {
      const a = startAng + ((i + 0.5) / 5) * (Math.PI / 2);
      const dist = radius * (0.45 + (i % 2) * 0.25);
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: Math.cos(a) * 60,
        vy: Math.sin(a) * 60,
        color: i % 2 === 0 ? '#EF4444' : '#FEF08A',
        secondaryColor: '#FFFFFF',
        size: 4.0,
        bornAt: now,
        maxAgeMs: 340,
        rotation: a,
        shape: i % 2 === 0 ? 'crescent' : 'starburst',
        glow: true,
        priority: 'critical',
      });
    }
  }

  public spawnOriphielParryStance(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    if (Math.random() < 0.42) {
      const a = Math.random() * Math.PI * 2;
      this.acquireParticle({
        x: x + Math.cos(a) * 42,
        y: y + Math.sin(a) * 42,
        vx: 0,
        vy: 0,
        color: Math.random() > 0.5 ? '#F59E0B' : '#FEF08A',
        size: 3.0,
        bornAt: now,
        maxAgeMs: 380,
        orbitCenterX: x,
        orbitCenterY: y,
        orbitRadius: 42,
        orbitSpeed: 3.6,
        orbitAngle: a,
        shape: 'hexagon',
        glow: false,
        priority: 'normal',
      });
    }
  }

  public spawnOriphielParryReflectBurst(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // Explosive mirrored solar-aegis counter-rebound burst
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#F59E0B',
      size: 6.5,
      bornAt: now,
      maxAgeMs: 300,
      angularVelocity: 10,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FEF08A',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: 72,
      ringLineWidth: 3.0,
      bornAt: now,
      maxAgeMs: 300,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * 165,
        vy: Math.sin(a) * 165,
        color: i % 2 === 0 ? '#FEF08A' : '#F59E0B',
        size: 2.8,
        bornAt: now,
        maxAgeMs: 340,
        friction: 0.91,
        stretchWithVelocity: true,
        shape: i % 2 === 0 ? 'shard' : 'streak',
        glow: true,
        priority: 'critical',
      });
    }
  }

  public spawnOriphielVerdictStage(
    x: number,
    y: number,
    radius: number,
    stage: number,
    now: number = performance.now()
  ): void {
    const isFinalSlam = stage >= 3;
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: isFinalSlam ? '#EF4444' : '#FEF08A',
      size: 5,
      ringRadius: 10,
      ringMaxRadius: radius * 0.95,
      ringLineWidth: isFinalSlam ? 3.5 : 2.6,
      bornAt: now,
      maxAgeMs: 340,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    const count = isFinalSlam ? 14 : 8;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * (isFinalSlam ? 145 : 105),
        vy: Math.sin(a) * (isFinalSlam ? 145 : 105),
        color: isFinalSlam ? (i % 2 === 0 ? '#EF4444' : '#FEF08A') : '#FBBF24',
        secondaryColor: '#FFFFFF',
        size: isFinalSlam ? 3.4 : 2.8,
        bornAt: now,
        maxAgeMs: 360,
        friction: 0.9,
        rotation: a,
        shape: isFinalSlam ? (i % 2 === 0 ? 'shard' : 'starburst') : 'crescent',
        glow: true,
        priority: 'critical',
      });
    }
  }

  public spawnOriphielBastionShatter(
    x: number,
    y: number,
    radius: number = 190,
    now: number = performance.now()
  ): void {
    // Sovereign alabaster-gold seismic earthquake
    for (let r = 0; r < 2; r++) {
      this.acquireParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        color: r === 0 ? '#FEF08A' : '#F59E0B',
        size: 6,
        ringRadius: 16,
        ringMaxRadius: radius * (r === 0 ? 1.0 : 0.65),
        ringLineWidth: 3.2,
        bornAt: now + r * 45,
        maxAgeMs: 420,
        shape: 'ring',
        glow: true,
        priority: 'critical',
      });
    }
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      const isDust = i % 4 === 0;
      this.acquireParticle({
        x: x + Math.cos(a) * 16,
        y: y + Math.sin(a) * 16,
        vx: Math.cos(a) * (isDust ? 75 : 155),
        vy: Math.sin(a) * (isDust ? 75 : 155) - 18,
        color: isDust ? '#FAF8F5' : i % 2 === 0 ? '#F59E0B' : '#FEF08A',
        colorEnd: '#78716C',
        size: isDust ? 4.4 : 3.2,
        bornAt: now,
        maxAgeMs: 460,
        gravity: isDust ? -14 : 120,
        friction: 0.91,
        rotation: a,
        shape: isDust ? 'smoke' : i % 2 === 0 ? 'shard' : 'cross',
        glow: !isDust,
        priority: 'critical',
      });
    }
  }

  /**
   * ROOM CLEAR & SANCTUM BLESSING: Golden-emerald radiant chime burst with rising runes and starbursts.
   */
  public spawnRoomClearBlessing(
    x: number,
    y: number,
    isGuardian: boolean = false,
    now: number = performance.now()
  ): void {
    const primary = isGuardian ? '#F59E0B' : '#34D399';
    const secondary = isGuardian ? '#FEF08A' : '#A7F3D0';

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: primary,
      secondaryColor: secondary,
      size: 6,
      ringRadius: 8,
      ringMaxRadius: isGuardian ? 68 : 48,
      ringLineWidth: isGuardian ? 3.0 : 2.2,
      bornAt: now,
      maxAgeMs: 420,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    this.acquireParticle({
      x,
      y: y - 4,
      vx: 0,
      vy: -12,
      color: '#FFFFFF',
      secondaryColor: primary,
      size: isGuardian ? 7 : 5,
      bornAt: now,
      maxAgeMs: 320,
      rotation: 0,
      angularVelocity: 5,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });

    const count = isGuardian ? 14 : 10;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count;
      const sp = 35 + Math.random() * 45;
      this.acquireParticle({
        x: x + Math.cos(a) * 8,
        y: y + Math.sin(a) * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 28,
        color: i % 2 === 0 ? primary : secondary,
        colorEnd: '#FFFFFF',
        size: 2.6 + Math.random() * 1.4,
        bornAt: now,
        maxAgeMs: 480 + Math.random() * 180,
        gravity: -22,
        friction: 0.94,
        spiralSpeed: 2.0,
        spiralTangentialVelocity: 24,
        rotation: a,
        angularVelocity: 5,
        shape: i % 3 === 0 ? 'rune' : i % 2 === 0 ? 'cross' : 'diamond',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * BOSS WARD SHATTER: Hexagonal barrier plates and arcane shards exploding outward from Boss.
   */
  public spawnBossWardShatter(
    x: number,
    y: number,
    remainingWards: number = 0,
    now: number = performance.now()
  ): void {
    const allBroken = remainingWards <= 0;
    const ringColor = allBroken ? '#FACC15' : '#38BDF8';
    const shardColor = allBroken ? '#FEF08A' : '#A855F7';

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: ringColor,
      size: 6,
      ringRadius: 24,
      ringMaxRadius: allBroken ? 90 : 66,
      ringLineWidth: allBroken ? 3.5 : 2.5,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      priority: 'critical',
    });

    const count = allBroken ? 16 : 11;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.2;
      const sp = 95 + Math.random() * 65;
      this.acquireParticle({
        x: x + Math.cos(a) * 20,
        y: y + Math.sin(a) * 20,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? ringColor : shardColor,
        secondaryColor: '#FFFFFF',
        colorEnd: '#312E81',
        size: i % 2 === 0 ? 3.6 : 2.8,
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 140,
        friction: 0.90,
        rotation: a,
        angularVelocity: (Math.random() > 0.5 ? 1 : -1) * 9,
        shape: i % 2 === 0 ? 'hexagon' : 'shard',
        glow: true,
        priority: 'critical',
      });
    }
  }

  // =========================================================================
  // REUSABLE PROCEDURAL EFFECT STYLES (ELEMENTAL & COMBAT BUILDING BLOCKS)
  // =========================================================================

  /**
   * FIRE: Fiery explosion with flickering flame tongues, crackling spark streaks,
   * soft expanding dark smoke clouds, and glowing embers.
   */
  public spawnFireBurst(
    x: number,
    y: number,
    count: number = 14,
    now: number = performance.now()
  ): void {
    // 1. Central shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#F97316',
      size: 4,
      ringRadius: 2,
      ringMaxRadius: 28,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 280,
      shape: 'ring',
      priority: 'high',
      glow: true,
      alphaStart: 0.9,
      alphaEnd: 0,
    });

    // 2. Flickering flame tongues rising upward
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.4;
      const sp = 45 + Math.random() * 80;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 25,
        color: i % 2 === 0 ? '#F97316' : '#EF4444',
        secondaryColor: '#FEF08A',
        colorEnd: '#7F1D1D',
        size: 2.2 + Math.random() * 2,
        startScale: 1.2,
        endScale: 0.3,
        scaleCurve: 'easeOut',
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 220,
        gravity: -25, // Upward buoyant smoke/fire
        drag: 0.08,
        shape: 'flame',
        glow: true,
        priority: 'high',
      });
    }

    // 3. Smoke puffs rising and expanding
    for (let i = 0; i < Math.floor(count * 0.5); i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 12,
        y: y - 4 + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 20,
        vy: -20 - Math.random() * 25,
        color: '#4B5563',
        colorEnd: '#1F2937',
        size: 3.5 + Math.random() * 2.5,
        startScale: 0.7,
        endScale: 1.8,
        bornAt: now + 50,
        maxAgeMs: 550 + Math.random() * 200,
        drag: 0.04,
        wander: 8,
        shape: 'smoke',
        alphaStart: 0.65,
        alphaEnd: 0,
        priority: 'normal',
      });
    }

    // 4. Fast crackling spark streaks
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 110 + Math.random() * 90;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: '#FDE047',
        colorEnd: '#EA580C',
        size: 2,
        bornAt: now,
        maxAgeMs: 250 + Math.random() * 120,
        drag: 0.12,
        stretchWithVelocity: true,
        stretchFactor: 0.007,
        shape: 'streak',
        priority: 'high',
        glow: true,
      });
    }
  }

  public spawnFlamePuff(
    x: number,
    y: number,
    vx: number = 0,
    vy: number = -35,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x: x + (Math.random() - 0.5) * 4,
      y: y + (Math.random() - 0.5) * 4,
      vx: vx + (Math.random() - 0.5) * 10,
      vy: vy - Math.random() * 15,
      color: '#F97316',
      secondaryColor: '#FEF08A',
      colorEnd: '#991B1B',
      size: 2.5 + Math.random() * 1.5,
      startScale: 1.1,
      endScale: 0.4,
      bornAt: now,
      maxAgeMs: 380 + Math.random() * 150,
      gravity: -15,
      drag: 0.05,
      shape: 'flame',
      glow: true,
      priority: 'normal',
    });
  }

  /**
   * ICE: Shattering crystalline shards, frost diamonds with angular spin,
   * expanding frost shockwave ring, and snow motes with wave-like drift.
   */
  public spawnIceShatter(
    x: number,
    y: number,
    count: number = 14,
    now: number = performance.now()
  ): void {
    // 1. Expanding pale-blue frost ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#7DD3FC',
      size: 3,
      ringRadius: 3,
      ringMaxRadius: 32,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'high',
      alphaStart: 0.85,
      alphaEnd: 0,
    });

    // 2. Directional crystal shards with angular spin
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.3;
      const sp = 70 + Math.random() * 110;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 4,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#38BDF8' : '#BAE6FD',
        secondaryColor: '#FFFFFF',
        colorEnd: '#0284C7',
        size: 2.2 + Math.random() * 1.8,
        startScale: 1.2,
        endScale: 0.4,
        bornAt: now,
        maxAgeMs: 380 + Math.random() * 200,
        friction: 0.92,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: (Math.random() - 0.5) * 16,
        shape: i % 3 === 0 ? 'diamond' : 'shard',
        glow: true,
        priority: 'high',
      });
    }

    // 3. Gentle drifting snowflake motes with wave oscillation
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      this.acquireParticle({
        x: x + Math.cos(a) * (10 + Math.random() * 15),
        y: y + Math.sin(a) * (10 + Math.random() * 15),
        vx: (Math.random() - 0.5) * 15,
        vy: 10 + Math.random() * 15,
        color: '#E0F2FE',
        secondaryColor: '#38BDF8',
        size: 1.6,
        bornAt: now,
        maxAgeMs: 600 + Math.random() * 250,
        friction: 0.96,
        waveAmplitude: 6,
        waveFrequency: 2.5,
        shape: 'spark',
        priority: 'normal',
      });
    }
  }

  public spawnFrostRing(
    x: number,
    y: number,
    radius: number = 24,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#38BDF8',
      size: 4,
      ringRadius: 4,
      ringMaxRadius: radius,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 360,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      this.acquireParticle({
        x: x + Math.cos(a) * radius,
        y: y + Math.sin(a) * radius,
        vx: 0,
        vy: 0,
        color: '#BAE6FD',
        secondaryColor: '#FFFFFF',
        size: 2,
        bornAt: now,
        maxAgeMs: 400,
        shape: 'diamond',
        orbitCenterX: x,
        orbitCenterY: y,
        orbitRadius: radius,
        orbitSpeed: 3.2,
        orbitAngle: a,
        rotation: a,
        angularVelocity: 4,
        glow: true,
        priority: 'normal',
      });
    }
  }

  /**
   * LIGHTNING: Violent zigzag electric discharge arcs, high-velocity streaks,
   * triangular sparks, and dazzling starburst flashes.
   */
  public spawnLightningArc(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    now: number = performance.now()
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(3, Math.floor(dist / 14));
    let curX = x1;
    let curY = y1;

    for (let i = 1; i <= steps; i++) {
      const targetX = x1 + (dx * i) / steps;
      const targetY = y1 + (dy * i) / steps;
      const perpX = -dy / (dist || 1);
      const perpY = dx / (dist || 1);
      const jitter = i < steps ? (Math.random() - 0.5) * 16 : 0;
      const midX = targetX + perpX * jitter;
      const midY = targetY + perpY * jitter;

      const segVx = (midX - curX) * 2;
      const segVy = (midY - curY) * 2;

      this.acquireParticle({
        x: (curX + midX) / 2,
        y: (curY + midY) / 2,
        vx: segVx,
        vy: segVy,
        color: '#FDE047',
        secondaryColor: '#FFFFFF',
        colorEnd: '#38BDF8',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 140 + Math.random() * 80,
        drag: 0.15,
        stretchWithVelocity: true,
        stretchFactor: 0.008,
        shape: 'streak',
        glow: true,
        priority: 'critical',
      });

      curX = midX;
      curY = midY;
    }

    // Impact flash at end
    this.acquireParticle({
      x: x2,
      y: y2,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FDE047',
      size: 3.5,
      bornAt: now,
      maxAgeMs: 180,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });
  }

  public spawnShockBurst(
    x: number,
    y: number,
    count: number = 12,
    now: number = performance.now()
  ): void {
    // 1. Central electric flash
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      secondaryColor: '#FDE047',
      size: 4.5,
      bornAt: now,
      maxAgeMs: 160,
      shape: 'starburst',
      glow: true,
      priority: 'critical',
    });

    // 2. High-speed directional electric sparks
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.4;
      const sp = 120 + Math.random() * 140;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#FACC15' : '#38BDF8',
        secondaryColor: '#FFFFFF',
        colorEnd: '#60A5FA',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 200 + Math.random() * 120,
        drag: 0.14,
        stretchWithVelocity: true,
        stretchFactor: 0.007,
        shape: i % 3 === 0 ? 'triangle' : 'streak',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * ARCANE MAGIC: Spiraling arcane runes, rotating astral diamonds,
   * and glowing starburst glints with curved drift.
   */
  public spawnArcaneSpiral(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    // 1. Central rotating arcane starburst
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      secondaryColor: '#FFFFFF',
      size: 4,
      bornAt: now,
      maxAgeMs: 350,
      rotation: 0,
      angularVelocity: 8,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });

    // 2. Spiraling arcane glyphs
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const sp = 55 + Math.random() * 45;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#A855F7' : '#38BDF8',
        secondaryColor: '#E9D5FF',
        colorEnd: '#6B21A8',
        size: 3,
        startScale: 1.2,
        endScale: 0.3,
        bornAt: now,
        maxAgeMs: 500 + Math.random() * 200,
        curveDrift: 40,
        spiralSpeed: 3,
        spiralTangentialVelocity: 55,
        spiralRadialVelocity: 12,
        rotation: a,
        angularVelocity: 6,
        shape: 'rune',
        glow: true,
        priority: 'high',
      });
    }

    // 3. Floating astral diamonds
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      this.acquireParticle({
        x: x + Math.cos(a) * 16,
        y: y + Math.sin(a) * 16,
        vx: Math.cos(a) * 25,
        vy: Math.sin(a) * 25 - 15,
        color: '#E879F9',
        secondaryColor: '#FFFFFF',
        size: 2.2,
        bornAt: now,
        maxAgeMs: 450 + Math.random() * 150,
        friction: 0.94,
        shape: 'diamond',
        rotation: Math.random() * Math.PI,
        angularVelocity: 4,
        glow: true,
        priority: 'normal',
      });
    }
  }

  public spawnArcaneRuneBurst(
    x: number,
    y: number,
    count: number = 12,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.3;
      const sp = 60 + Math.random() * 80;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: i % 2 === 0 ? '#C084FC' : '#818CF8',
        secondaryColor: '#FFFFFF',
        size: 2.8 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 420 + Math.random() * 220,
        friction: 0.93,
        curveDrift: (Math.random() - 0.5) * 50,
        rotation: a,
        angularVelocity: (Math.random() - 0.5) * 10,
        shape: 'rune',
        glow: true,
        priority: 'high',
      });
    }
  }

  /**
   * HOLY ENERGY: Radiant sun crosses, expanding golden halo ring,
   * and floating celestial glints with fade-in and high glow.
   */
  public spawnHolyRadiance(
    x: number,
    y: number,
    count: number = 10,
    now: number = performance.now()
  ): void {
    // 1. Divine halo ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 4,
      ringRadius: 2,
      ringMaxRadius: 36,
      ringLineWidth: 2.2,
      bornAt: now,
      maxAgeMs: 380,
      shape: 'ring',
      glow: true,
      glowBlur: 6,
      priority: 'high',
    });

    // 2. Radiant sun crosses
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.25;
      const sp = 50 + Math.random() * 70;
      this.acquireParticle({
        x: x + Math.cos(a) * 6,
        y: y + Math.sin(a) * 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 20,
        color: '#FACC15',
        secondaryColor: '#FFFFFF',
        colorEnd: '#FEF08A',
        size: 2.6 + Math.random() * 1.6,
        startScale: 0.8,
        endScale: 1.2,
        scaleCurve: 'easeOut',
        bornAt: now,
        maxAgeMs: 500 + Math.random() * 250,
        friction: 0.94,
        wander: 10,
        fadeInRatio: 0.15,
        shape: 'cross',
        glow: true,
        glowBlur: 5,
        priority: 'high',
      });
    }
  }

  public spawnHolyCrossGleam(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: -15,
      color: '#FEF08A',
      secondaryColor: '#FFFFFF',
      colorEnd: '#F59E0B',
      size: 4.5,
      startScale: 0.6,
      endScale: 1.4,
      bornAt: now,
      maxAgeMs: 480,
      shape: 'cross',
      glow: true,
      glowBlur: 8,
      fadeInRatio: 0.2,
      priority: 'critical',
    });

    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 3.5,
      bornAt: now,
      maxAgeMs: 250,
      shape: 'starburst',
      glow: true,
      priority: 'high',
    });
  }

  /**
   * SHADOW & VOID: Inward-attracted dark void crescents and purple runes pulled
   * into a gravitational center, ending with an abyssal collapse ring.
   */
  public spawnVoidCollapse(
    x: number,
    y: number,
    radius: number = 40,
    now: number = performance.now()
  ): void {
    // 1. Inward collapsing crescents & runes
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14 + (Math.random() - 0.5) * 0.3;
      const dist = radius + Math.random() * 20;
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: -Math.cos(a) * 40,
        vy: -Math.sin(a) * 40,
        color: i % 2 === 0 ? '#7E22CE' : '#C084FC',
        secondaryColor: '#3B0764',
        size: 2.8 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 380 + Math.random() * 120,
        attractX: x,
        attractY: y,
        attractStrength: 180,
        attractMinDist: 6,
        attractSpiralBias: 0.35,
        spiralSpeed: 2.2,
        friction: 0.95,
        rotation: a,
        angularVelocity: 6,
        shape: i % 2 === 0 ? 'crescent' : 'rune',
        glow: true,
        priority: 'high',
      });
    }

    // 2. Abyssal singularity collapse ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#A855F7',
      size: 3,
      ringRadius: radius,
      ringMaxRadius: 2,
      ringLineWidth: 2,
      bornAt: now,
      maxAgeMs: 320,
      shape: 'ring',
      glow: true,
      priority: 'high',
    });
  }

  public spawnVoidMotes(
    x: number,
    y: number,
    count: number = 10,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 40;
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 12,
        y: y + (Math.random() - 0.5) * 12,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 10,
        color: '#6B21A8',
        secondaryColor: '#C084FC',
        colorEnd: '#0F172A',
        size: 2.5 + Math.random() * 2,
        startScale: 1.0,
        endScale: 0.3,
        bornAt: now,
        maxAgeMs: 500 + Math.random() * 250,
        wander: 12,
        waveAmplitude: 4,
        waveFrequency: 2,
        shape: i % 3 === 0 ? 'smoke' : 'crescent',
        priority: 'normal',
      });
    }
  }

  /**
   * POISON: Toxic emerald vapor clouds, bubbling caustic rings with buoyancy,
   * and dripping acid streaks.
   */
  public spawnPoisonCloud(
    x: number,
    y: number,
    radius: number = 25,
    count: number = 12,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.random() * radius;
      this.acquireParticle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: (Math.random() - 0.5) * 15,
        vy: -15 - Math.random() * 20, // Gentle upward bubbling
        color: i % 2 === 0 ? '#22C55E' : '#15803D',
        secondaryColor: '#86EFAC',
        colorEnd: '#064E3B',
        size: 3.5 + Math.random() * 2.5,
        startScale: 0.6,
        endScale: 1.6,
        bornAt: now,
        maxAgeMs: 650 + Math.random() * 300,
        gravity: -10,
        drag: 0.05,
        wander: 8,
        shape: i % 3 === 0 ? 'ring' : 'smoke',
        alphaStart: 0.7,
        alphaEnd: 0,
        priority: 'high',
      });
    }
  }

  public spawnToxicBubbles(
    x: number,
    y: number,
    now: number = performance.now()
  ): void {
    for (let i = 0; i < 4; i++) {
      this.acquireParticle({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 12,
        vy: -20 - Math.random() * 25,
        color: '#4ADE80',
        secondaryColor: '#BBF7D0',
        size: 2.2 + Math.random() * 1.5,
        bornAt: now,
        maxAgeMs: 450 + Math.random() * 200,
        waveAmplitude: 5,
        waveFrequency: 3,
        shape: 'ring',
        ringRadius: 1.5,
        ringMaxRadius: 3.5,
        ringLineWidth: 1.2,
        priority: 'normal',
      });
    }
  }

  /**
   * PHYSICAL IMPACTS: Directional cone of sharp triangular shrapnel,
   * high-velocity spark streaks, and expanding circular shockwave ring.
   */
  public spawnPhysicalImpact(
    x: number,
    y: number,
    angle: number = 0,
    count: number = 10,
    now: number = performance.now()
  ): void {
    // 1. Kinetic shockwave ring
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#E2E8F0',
      size: 3,
      ringRadius: 2,
      ringMaxRadius: 22,
      ringLineWidth: 1.8,
      bornAt: now,
      maxAgeMs: 220,
      shape: 'ring',
      priority: 'high',
      alphaStart: 0.85,
      alphaEnd: 0,
    });

    // 2. Directional sharp triangular shrapnel and streaks
    for (let i = 0; i < count; i++) {
      const spread = angle + (Math.random() - 0.5) * 1.2;
      const sp = 80 + Math.random() * 120;
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(spread) * sp,
        vy: Math.sin(spread) * sp,
        color: i % 2 === 0 ? '#F1F5F9' : '#CBD5E1',
        secondaryColor: '#64748B',
        size: 2.0 + Math.random() * 1.8,
        bornAt: now,
        maxAgeMs: 260 + Math.random() * 140,
        friction: 0.91,
        rotation: spread,
        angularVelocity: (Math.random() - 0.5) * 14,
        shape: i % 3 === 0 ? 'triangle' : i % 3 === 1 ? 'shard' : 'streak',
        stretchWithVelocity: true,
        stretchFactor: 0.006,
        priority: 'high',
      });
    }
  }

  public spawnImpactRing(
    x: number,
    y: number,
    radius: number = 18,
    now: number = performance.now()
  ): void {
    this.acquireParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      color: '#CBD5E1',
      size: 3,
      ringRadius: 3,
      ringMaxRadius: radius,
      ringLineWidth: 1.6,
      bornAt: now,
      maxAgeMs: 200,
      shape: 'ring',
      priority: 'high',
    });
  }

  // =========================================================================
  // CORE PARTICLE SIMULATION & PROCEDURAL RENDERING ENGINE
  // =========================================================================

  private spawnSubBurst(
    kind: ParticleSubEmitKind,
    x: number,
    y: number,
    baseColor: string,
    secondaryColor: string | undefined,
    count: number,
    now: number
  ): void {
    const safeCount = Math.min(4, Math.max(1, count));
    for (let k = 0; k < safeCount; k++) {
      const ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const spd = 28 + Math.random() * 52;
      const shape: ParticleShape =
        kind === 'droplet'
          ? 'droplet'
          : kind === 'shard'
            ? 'shard'
            : kind === 'ember'
              ? 'ember'
              : kind === 'smoke'
                ? 'smoke_puff'
                : 'spark';
      this.acquireParticle({
        x,
        y,
        vx: Math.cos(ang) * spd * (Math.random() > 0.5 ? 1 : -1),
        vy: Math.sin(ang) * spd,
        color: baseColor,
        secondaryColor: secondaryColor || '#FFFFFF',
        size: kind === 'smoke' ? 2.4 : 1.4,
        bornAt: now,
        maxAgeMs: kind === 'smoke' ? 260 : 180 + Math.random() * 90,
        gravity: kind === 'smoke' ? -18 : 180,
        friction: 0.9,
        alphaStart: 0.8,
        alphaEnd: 0,
        shape,
        glow: kind === 'spark' || kind === 'ember',
        priority: 'normal',
      });
    }
  }

  public updateAndDraw(
    ctx: CanvasRenderingContext2D,
    now: number,
    dtSec: number,
    viewportBounds?: { left: number; right: number; top: number; bottom: number }
  ): void {
    const list = this.particles;
    const len = list.length;
    if (len === 0) return;

    const canDrawSprite = typeof ctx.drawImage === 'function';
    let writeIdx = 0;

    for (let i = 0; i < len; i++) {
      const p = list[i];
      const age = now - p.bornAt;
      if (age < 0) {
        list[writeIdx++] = p;
        continue;
      }
      if (age >= p.maxAgeMs) {
        if (p.subEmitOnDeath) {
          this.spawnSubBurst(
            p.subEmitOnDeath,
            p.x,
            p.y,
            p.colorEnd || p.color,
            p.secondaryColor,
            p.subEmitCount ?? 2,
            now
          );
        }
        this.recycleParticle(p);
        continue;
      }

      const progress = Math.min(1, Math.max(0, age / p.maxAgeMs));

      // --- Advanced Motion Dynamics ---

      // 1. Linear Accelerations
      if (p.ax) p.vx += p.ax * dtSec;
      if (p.ay) p.vy += p.ay * dtSec;

      // 2. Inward Attraction (Gravitational Wells & Vortex Swirl)
      if (p.attractX !== undefined && p.attractY !== undefined && p.attractStrength) {
        applyInwardAttraction(p, dtSec);
      }

      // 3. Lateral Curve Drift (Perpendicular Curvature)
      let cachedSpeed = -1;
      if (p.curveDrift) {
        cachedSpeed = Math.hypot(p.vx, p.vy);
        if (cachedSpeed > 2) {
          p.vx += (-p.vy / cachedSpeed) * p.curveDrift * dtSec;
          p.vy += (p.vx / cachedSpeed) * p.curveDrift * dtSec;
          cachedSpeed = -1; // velocity mutated
        }
      }

      // 4. Spiral Velocity Modulation (Tangential & Radial Trajectories)
      if (p.spiralSpeed) {
        applySpiralMovement(p, dtSec, age);
      }

      // 5. Gentle Wandering / Floating Drift & Multi-Octave Curl Turbulence
      if (p.wander) {
        p.vx += (Math.sin(age * 0.009 + p.bornAt * 0.01) - 0.1) * p.wander * dtSec;
        p.vy += (Math.cos(age * 0.008 + p.bornAt * 0.01) - 0.4) * p.wander * dtSec;
      }
      if (p.turbulence) {
        const tf = p.turbulenceFreq || 0.045;
        const phaseA = p.x * tf + p.y * (tf * 0.7) + now * 0.0035;
        const phaseB = p.y * tf - p.x * (tf * 0.65) + now * 0.0029 + (p.bornAt % 97);
        const curlX = Math.sin(phaseA) + 0.5 * Math.cos(phaseB * 1.9);
        const curlY = Math.cos(phaseA * 1.1) - 0.5 * Math.sin(phaseB * 1.7);
        p.vx += curlX * p.turbulence * dtSec;
        p.vy += curlY * p.turbulence * dtSec;
      }

      // 6. Drag & Friction
      if (p.drag) {
        const d = Math.pow(Math.max(0, 1 - p.drag), dtSec * 60);
        p.vx *= d;
        p.vy *= d;
      } else if (p.friction) {
        const f = Math.pow(p.friction, dtSec * 60);
        p.vx *= f;
        p.vy *= f;
      }

      // 7. Gravity
      if (p.gravity) {
        p.vy += p.gravity * dtSec;
      }

      // 8. Orbiting Revolution vs Standard Linear Translation
      if (p.orbitCenterX !== undefined && p.orbitCenterY !== undefined && p.orbitSpeed) {
        applyOrbitMovement(p, dtSec);
      } else {
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
      }

      // 8b. Floor Bounce Plane + Squash & Sub-Emit
      if (p.bounceY !== undefined && p.y > p.bounceY && p.vy > 0) {
        const impactVy = p.vy;
        p.y = p.bounceY;
        p.vy = -p.vy * 0.44;
        p.vx *= 0.72;
        if (p.squashOnBounce && impactVy > 32) {
          p.squashUntil = now + 75;
        }
        if (p.subEmitOnBounce && impactVy > 40) {
          this.spawnSubBurst(
            p.subEmitOnBounce,
            p.x,
            p.y,
            p.color,
            p.secondaryColor,
            p.subEmitCount ?? 2,
            now
          );
          p.subEmitOnBounce = undefined; // single bounce sub-burst
        }
      }

      // 9. Expanding / Contracting Ring Radius
      if (p.ringRadius !== undefined) {
        const maxR = p.ringMaxRadius !== undefined ? p.ringMaxRadius : 24;
        p.ringRadius += (maxR - p.ringRadius) * Math.min(1, dtSec * 7);
      }

      // 10. Angular Velocity & Rotation
      if (p.angularVelocity) {
        p.rotation = (p.rotation || 0) + p.angularVelocity * dtSec;
      }

      // --- Transverse Wave & Flutter Displacement ---
      let renderX = p.x;
      let renderY = p.y;
      if (p.flutterAmplitude && p.flutterFrequency) {
        renderX += Math.sin(age * 0.004 * p.flutterFrequency + p.bornAt) * p.flutterAmplitude;
        if (!p.angularVelocity) {
          p.rotation = Math.sin(age * 0.004 * p.flutterFrequency + p.bornAt) * 0.55;
        }
      }
      if (p.waveAmplitude && p.waveFrequency) {
        const wAng = (age * 0.001 * p.waveFrequency * Math.PI * 2) + (p.wavePhase || 0);
        const wVal = Math.sin(wAng) * p.waveAmplitude;
        const sp = Math.hypot(p.vx, p.vy);
        cachedSpeed = sp;
        if (sp > 2) {
          renderX += (-p.vy / sp) * wVal;
          renderY += (p.vx / sp) * wVal;
        } else {
          renderX += wVal;
        }
      }

      // 11. Motion Ribbon Trail History (zero-alloc in-place sliding buffer)
      if (p.trailLength && p.trailLength > 1) {
        if (!p.trailPts) {
          p.trailPts = [renderX, renderY];
        } else {
          const pts = p.trailPts;
          const lastIdx = pts.length - 2;
          if (
            lastIdx < 0 ||
            Math.abs(pts[lastIdx] - renderX) + Math.abs(pts[lastIdx + 1] - renderY) >= 1.2
          ) {
            const maxEntries = p.trailLength * 2;
            if (pts.length >= maxEntries) {
              for (let ti = 0; ti < pts.length - 2; ti++) {
                pts[ti] = pts[ti + 2];
              }
              pts[pts.length - 2] = renderX;
              pts[pts.length - 1] = renderY;
            } else {
              pts.push(renderX, renderY);
            }
          }
        }
      }

      // Viewport culling: advance simulation & lifetime offscreen without emitting Canvas draws
      if (viewportBounds) {
        const cullMargin = p.ringRadius !== undefined ? Math.max(24, (p.ringMaxRadius || 24) + 8) : Math.max(20, p.size * 4 + 12);
        if (
          renderX < viewportBounds.left - cullMargin ||
          renderX > viewportBounds.right + cullMargin ||
          renderY < viewportBounds.top - cullMargin ||
          renderY > viewportBounds.bottom + cullMargin
        ) {
          list[writeIdx++] = p;
          continue;
        }
      }

      // --- Visual Properties & Curves ---

      // Alpha Curve Calculation
      let alpha = 1.0;
      if (p.fadeInRatio && progress < p.fadeInRatio) {
        const ramp = progress / p.fadeInRatio;
        alpha = ramp * (p.alphaStart !== undefined ? p.alphaStart : 1.0);
      } else {
        const aStart = p.alphaStart !== undefined ? p.alphaStart : 1.0;
        const aEnd = p.alphaEnd !== undefined ? p.alphaEnd : 0.0;
        const t = p.alphaCurve === 'easeIn'
          ? progress * progress
          : p.alphaCurve === 'easeOut'
            ? 1 - Math.pow(1 - progress, 2)
            : progress;
        alpha = aStart + (aEnd - aStart) * t;
      }

      if (p.alphaCurve === 'pulse' || p.pulseRate) {
        const rate = p.pulseRate || 0.015;
        alpha *= (0.7 + 0.3 * Math.sin(age * rate));
      }

      if (p.flicker && Math.sin(age * 0.04 + p.bornAt) < -0.35) {
        alpha *= 0.35;
      }
      alpha = Math.max(0, Math.min(1, alpha));
      if (alpha <= 0.01) {
        list[writeIdx++] = p;
        continue;
      }

      // Scale Curve Calculation
      const sStart = p.startScale !== undefined ? p.startScale : 1.0;
      const sEnd = p.endScale !== undefined ? p.endScale : 0.55;
      let scaleMultiplier = 1.0;
      if (p.scaleCurve === 'easeOut') {
        const t = 1 - Math.pow(1 - progress, 2);
        scaleMultiplier = sStart + (sEnd - sStart) * t;
      } else if (p.scaleCurve === 'easeIn') {
        const t = progress * progress;
        scaleMultiplier = sStart + (sEnd - sStart) * t;
      } else if (p.scaleCurve === 'pulse') {
        scaleMultiplier = (sStart + (sEnd - sStart) * progress) * (1 + 0.25 * Math.sin(age * 0.02));
      } else {
        scaleMultiplier = sStart + (sEnd - sStart) * progress;
      }
      const curSize = Math.max(0.5, p.size * scaleMultiplier);

      // 2- or 3-Stop Color Transition Over Lifetime
      let drawColor = p.color;
      let glowR_ch = -1;
      let glowG_ch = 0;
      let glowB_ch = 0;
      if (p.colorMid && p.colorEnd) {
        const c1 = parseRgb(p.color);
        const c2 = parseRgb(p.colorMid);
        const c3 = parseRgb(p.colorEnd);
        let cr: number;
        let cg: number;
        let cb: number;
        if (progress < 0.5) {
          const lt = progress * 2;
          cr = Math.round(c1.r + (c2.r - c1.r) * lt);
          cg = Math.round(c1.g + (c2.g - c1.g) * lt);
          cb = Math.round(c1.b + (c2.b - c1.b) * lt);
        } else {
          const lt = (progress - 0.5) * 2;
          cr = Math.round(c2.r + (c3.r - c2.r) * lt);
          cg = Math.round(c2.g + (c3.g - c2.g) * lt);
          cb = Math.round(c2.b + (c3.b - c2.b) * lt);
        }
        drawColor = `rgb(${cr & 0xfc},${cg & 0xfc},${cb & 0xfc})`;
        glowR_ch = cr;
        glowG_ch = cg;
        glowB_ch = cb;
      } else if (p.colorEnd) {
        const c1 = parseRgb(p.color);
        const c2 = parseRgb(p.colorEnd);
        const cr = Math.round(c1.r + (c2.r - c1.r) * progress);
        const cg = Math.round(c1.g + (c2.g - c1.g) * progress);
        const cb = Math.round(c1.b + (c2.b - c1.b) * progress);
        // Quantize particle fill color string slightly to cut GC string churn while preserving smooth fades
        const qr = cr & 0xfc;
        const qg = cg & 0xfc;
        const qb = cb & 0xfc;
        drawColor = `rgb(${qr},${qg},${qb})`;
        glowR_ch = cr;
        glowG_ch = cg;
        glowB_ch = cb;
      }

      // Velocity Stretch & Squash-on-Bounce
      let rot = p.rotation || 0;
      let stretchX = 1.0;
      let stretchY = 1.0;
      if (p.stretchWithVelocity) {
        rot = Math.atan2(p.vy, p.vx);
        const sp = cachedSpeed >= 0 ? cachedSpeed : Math.hypot(p.vx, p.vy);
        stretchX = 1 + sp * (p.stretchFactor || 0.006);
      }
      if (p.squashUntil && now < p.squashUntil) {
        stretchX = Math.max(stretchX, 1.45);
        stretchY = 0.65;
      }

      // --- Context Setup ---
      ctx.save();
      ctx.globalAlpha = alpha;

      if (p.blendMode) {
        ctx.globalCompositeOperation = p.blendMode;
      }

      // Silky Quadratic Midpoint Motion Ribbon Trail in world space (outer soft glow + bright core)
      if (p.trailPts && p.trailPts.length >= 4) {
        const pts = p.trailPts;
        const pointCount = pts.length >> 1;
        const baseW = p.trailWidth || Math.max(1.1, curSize * 0.78);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const hasQuad = typeof ctx.quadraticCurveTo === 'function';
        const traceSmoothPath = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0], pts[1]);
          if (pointCount === 2 || !hasQuad) {
            for (let pi = 1; pi < pointCount; pi++) {
              ctx.lineTo(pts[pi * 2], pts[pi * 2 + 1]);
            }
            return;
          }
          for (let pi = 1; pi < pointCount - 1; pi++) {
            const cx = pts[pi * 2];
            const cy = pts[pi * 2 + 1];
            const nx = (cx + pts[pi * 2 + 2]) * 0.5;
            const ny = (cy + pts[pi * 2 + 3]) * 0.5;
            ctx.quadraticCurveTo(cx, cy, nx, ny);
          }
          const lastX = pts[(pointCount - 1) * 2];
          const lastY = pts[(pointCount - 1) * 2 + 1];
          ctx.lineTo(lastX, lastY);
        };

        // 1. Soft outer glow wash along smoothed curve
        ctx.strokeStyle = p.trailColor || drawColor;
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = Math.max(1.2, baseW * 1.85);
        traceSmoothPath();
        ctx.stroke();

        // 2. Crisp luminous core ribbon
        ctx.strokeStyle = p.secondaryColor || p.trailColor || drawColor;
        ctx.globalAlpha = alpha * 0.74;
        ctx.lineWidth = Math.max(0.7, baseW * 0.88);
        traceSmoothPath();
        ctx.stroke();
        ctx.globalAlpha = alpha;
      }

      const px = Math.round(renderX);
      const py = Math.round(renderY);

      ctx.translate(px, py);

      // Stamp cached radial glow sprite instead of per-particle Gaussian ctx.shadowBlur
      if (p.glow && canDrawSprite) {
        const glowSprite =
          glowR_ch >= 0
            ? getParticleGlowSpriteRgb(glowR_ch, glowG_ch, glowB_ch)
            : getParticleGlowSprite(drawColor);
        if (glowSprite) {
          const glowR = curSize * 2.2 + Math.min(8, p.glowBlur || 4);
          ctx.drawImage(glowSprite, -glowR, -glowR, glowR * 2, glowR * 2);
        }
      }

      ctx.fillStyle = drawColor;
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = 1;

      if (rot !== 0) ctx.rotate(rot);
      if (stretchX !== 1 || stretchY !== 1) ctx.scale(stretchX, stretchY);

      // --- Procedural Pixel-Art Shape Drawing ---
      const shape = p.shape || 'square';
      drawParticleShape(ctx, shape, curSize, drawColor, p, now);

      ctx.restore();

      // Compact in-place without array reallocation
      list[writeIdx++] = p;
    }

    const totalAfterSpawn = list.length;
    if (totalAfterSpawn > len) {
      for (let i = len; i < totalAfterSpawn; i++) {
        list[writeIdx++] = list[i];
      }
    }
    list.length = writeIdx;
  }
}

const slashSheetCache: Record<string, HTMLImageElement> = {};

function getSlashSheet(filename: string): HTMLImageElement | null {
  if (typeof window === 'undefined') return null;
  if (!slashSheetCache[filename]) {
    const img = new Image();
    img.src = `/assets/slash_fx/${filename}`;
    slashSheetCache[filename] = img;
  }
  const img = slashSheetCache[filename];
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * Draws polished pixel-art combat projectiles with luminous cores, trails, and impact flares.
 */
export function drawEnhancedProjectile(
  ctx: CanvasRenderingContext2D,
  proj: ProjectileState,
  now: number
): void {
  ctx.save();

  if (proj.style === 'slash') {
    const px = Math.round(proj.x / 2) * 2;
    const py = Math.round(proj.y / 2) * 2;
    ctx.translate(px, py);

    const ang = proj.angle;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const perpX = -sinA;
    const perpY = cosA;
    const snapPt = (lx: number, ly: number): { x: number; y: number } => ({
      x: Math.round((cosA * lx + perpX * ly) / 2) * 2,
      y: Math.round((sinA * lx + perpY * ly) / 2) * 2,
    });
    const fillLocalPixel = (lx: number, ly: number, size = 2) => {
      const s = Math.max(2, Math.round(size / 2) * 2);
      const pt = snapPt(lx, ly);
      ctx.fillRect(pt.x - s / 2, pt.y - s / 2, s, s);
    };

    const isCrit = Boolean(proj.crit);
    const wId = proj.weaponId;
    const isEnemySlash = proj.ownerType === 'enemy' || Boolean(proj.reflectedByAegis);
    const isHalberd = !isEnemySlash && wId === 'vanguard_crimson_halberd';
    const isFlail = !isEnemySlash && wId === 'vanguard_stormbreaker_flail';
    const isSunforged = !isEnemySlash && wId === 'vanguard_sunforged_claymore';
    const lifeProgress = Math.max(0, Math.min(1, 1 - proj.ttlMs / 160));
    const easeOut = 1 - Math.pow(1 - lifeProgress, 2);
    // Progressive angular whip opening & radial surge so the wave unfolds rather than sliding like static paper
    const openScale = 0.62 + 0.44 * Math.min(1, lifeProgress * 1.45);
    const phaseStep = Math.floor(lifeProgress * 6);

    if (isEnemySlash) {
      // Malakor & enemy heavy cleave wave: stepped obsidian-crimson pixel crescent + racing outer shockwave
      const rOuter = Math.max(24, proj.radius * 0.92) * (0.78 + easeOut * 0.3);
      const span = 1.02 * openScale;
      drawSteppedPixelCrescent(ctx, {
        originX: 0,
        originY: 0,
        radius: rOuter,
        a0: ang - span,
        a1: ang + span,
        progress: lifeProgress,
        thickness: Math.max(7, rOuter * 0.28),
        glowColor: '#7F1D1D',
        coreColor: '#DC2626',
        edgeColor: '#FCA5A5',
        sparkColor: '#FECACA',
        echoShiftX: -cosA * (7 + easeOut * 7),
        echoShiftY: -sinA * (7 + easeOut * 7),
        step: 2,
      });
      ctx.fillStyle = '#FECACA';
      drawPixelArc(ctx, 0, 0, rOuter + 4, ang - span * 0.85, ang + span * 0.85, 2, 2, 2, 2, phaseStep);
      fillLocalPixel(rOuter, -7, 2);
      fillLocalPixel(rOuter + 2, 5, 2);
      if (proj.reflectedByAegis) {
        ctx.fillStyle = '#38BDF8';
        drawPixelArc(ctx, 0, 0, rOuter + 6, ang - span * 0.9, ang + span * 0.9, 2, 2);
        ctx.fillStyle = '#FACC15';
        drawPixelArc(ctx, 0, 0, rOuter + 2, ang - span * 0.5, ang + span * 0.5, 2, 2);
      }
    } else if (isHalberd) {
      // Crimson War Axe: Expanding blood-crimson cleave wave + secondary shockwave crest + swept wing streaks
      const rOuter = Math.max(34, proj.radius * 0.96) * (0.78 + easeOut * 0.32);
      const span = 1.18 * openScale;
      drawSteppedPixelCrescent(ctx, {
        originX: 0,
        originY: 0,
        radius: rOuter,
        a0: ang - span,
        a1: ang + span,
        progress: lifeProgress,
        thickness: Math.max(10, rOuter * 0.34),
        glowColor: '#B91C1C',
        coreColor: '#EF4444',
        innerColor: '#FCA5A5',
        edgeColor: '#FFFFFF',
        sparkColor: '#FEE2E2',
        isFinisher: true,
        echoShiftX: -cosA * (7 + easeOut * 8),
        echoShiftY: -sinA * (7 + easeOut * 8),
        step: 2,
      });
      ctx.fillStyle = '#FCA5A5';
      drawPixelArc(ctx, 0, 0, rOuter + 4, ang - span * 0.9, ang + span * 0.9, 2, 2, 3, 2, phaseStep);
      drawPixelPolyline(ctx, [snapPt(rOuter * 0.55, -rOuter * 0.72), snapPt(rOuter * 0.25, -rOuter * 0.84)], 2, 2);
      drawPixelPolyline(ctx, [snapPt(rOuter * 0.55, rOuter * 0.72), snapPt(rOuter * 0.25, rOuter * 0.84)], 2, 2);
      fillLocalPixel(rOuter + 2, -10, 4);
      fillLocalPixel(rOuter + 4, 0, 4);
      fillLocalPixel(rOuter + 2, 8, 4);
      ctx.fillStyle = '#FFFFFF';
      fillLocalPixel(rOuter - 2, -18, 2);
      fillLocalPixel(rOuter - 2, 16, 2);
    } else if (isFlail) {
      // Stormbreaker Flail: Sweeping sky-lightning whip arc + expanding thunder crater ring + stepped bolt
      const rOuter = Math.max(32, proj.radius * 0.95) * (0.78 + easeOut * 0.32);
      const rSlam = Math.max(22, rOuter * (0.58 + easeOut * 0.14));
      const span = 1.05 * openScale;
      drawSteppedPixelCrescent(ctx, {
        originX: 0,
        originY: 0,
        radius: rOuter,
        a0: ang - span,
        a1: ang + span,
        progress: lifeProgress,
        thickness: Math.max(8, rOuter * 0.28),
        glowColor: '#0284C7',
        coreColor: '#38BDF8',
        innerColor: '#BAE6FD',
        edgeColor: '#FEF08A',
        sparkColor: '#FDE047',
        echoShiftX: -cosA * (6 + easeOut * 7),
        echoShiftY: -sinA * (6 + easeOut * 7),
        step: 2,
      });

      const slamCenter = snapPt(rOuter * 0.38, 0);
      ctx.fillStyle = '#7DD3FC';
      drawPixelEllipseRing(ctx, slamCenter.x, slamCenter.y, rSlam * 0.68, rSlam * 0.9, ang, 4, 2);
      ctx.fillStyle = '#38BDF8';
      drawPixelArc(ctx, 0, 0, rOuter + 4, ang - span * 0.82, ang + span * 0.82, 2, 2, 2, 2, phaseStep);

      ctx.fillStyle = '#FDE047';
      drawPixelPolyline(
        ctx,
        [
          snapPt(rOuter * 0.2, -14),
          snapPt(rOuter * 0.85, -5),
          snapPt(rOuter * 0.52, 2),
          snapPt(rOuter * 0.98, 12),
        ],
        2,
        2
      );

      ctx.fillStyle = '#FFFFFF';
      fillLocalPixel(rOuter * 0.8, 0, 4);
      ctx.fillStyle = '#FEF08A';
      fillLocalPixel(rOuter * 0.55, -18, 2);
      fillLocalPixel(rOuter * 0.55, 16, 2);
    } else if (isSunforged) {
      // Sunforged Claymore: Unfolding golden-white wave crescent + advancing shockwave crest + wingtip trails
      const rOuter = Math.max(30, proj.radius * 0.95) * (0.78 + easeOut * 0.32);
      const span = 1.09 * openScale;
      drawSteppedPixelCrescent(ctx, {
        originX: 0,
        originY: 0,
        radius: rOuter,
        a0: ang - span,
        a1: ang + span,
        progress: lifeProgress,
        thickness: Math.max(9, rOuter * 0.31),
        glowColor: '#F59E0B',
        coreColor: '#FDE047',
        innerColor: '#FEF9C3',
        edgeColor: '#FFFFFF',
        sparkColor: '#FBBF24',
        isFinisher: isCrit,
        echoShiftX: -cosA * (7 + easeOut * 8),
        echoShiftY: -sinA * (7 + easeOut * 8),
        step: 2,
      });
      ctx.fillStyle = '#FEF9C3';
      drawPixelArc(ctx, 0, 0, rOuter + 4, ang - span * 0.86, ang + span * 0.86, 2, 2, 3, 2, phaseStep);
      ctx.fillStyle = '#F59E0B';
      drawPixelPolyline(ctx, [snapPt(rOuter * 0.48, -rOuter * 0.72), snapPt(rOuter * 0.16, -rOuter * 0.84)], 2, 2);
      drawPixelPolyline(ctx, [snapPt(rOuter * 0.48, rOuter * 0.68), snapPt(rOuter * 0.16, rOuter * 0.80)], 2, 2);
      fillLocalPixel(rOuter * 0.45, -rOuter * 0.72, 4);
      fillLocalPixel(rOuter * 0.45, rOuter * 0.68, 4);
      ctx.fillStyle = '#FFFFFF';
      fillLocalPixel(rOuter + 2, 0, 4);
      fillLocalPixel(rOuter * 0.85, -13, 2);
      fillLocalPixel(rOuter * 0.85, 11, 2);
    } else {
      // Unarmed Vanguard: Compact steel-slate gauntlet shock crescent + leading sonic ripple
      const rOuter = Math.max(24, proj.radius * 0.86) * (0.8 + easeOut * 0.28);
      const span = 0.86 * openScale;
      drawSteppedPixelCrescent(ctx, {
        originX: 0,
        originY: 0,
        radius: rOuter,
        a0: ang - span,
        a1: ang + span,
        progress: lifeProgress,
        thickness: Math.max(6, rOuter * 0.24),
        glowColor: '#64748B',
        coreColor: '#CBD5E1',
        edgeColor: '#FFFFFF',
        sparkColor: '#E2E8F0',
        echoShiftX: -cosA * (5 + easeOut * 5),
        echoShiftY: -sinA * (5 + easeOut * 5),
        step: 2,
      });
      ctx.fillStyle = '#E2E8F0';
      drawPixelArc(ctx, 0, 0, rOuter + 3, ang - span * 0.8, ang + span * 0.8, 2, 2, 2, 2, phaseStep);
      fillLocalPixel(rOuter + 1, 0, 4);
    }

    if (isCrit && !isEnemySlash) {
      const rCrit = Math.max(35, proj.radius * 1.04) * (0.94 + easeOut * 0.14);
      ctx.fillStyle = isHalberd
        ? '#FECACA'
        : isFlail
          ? '#E0F2FE'
          : isSunforged
            ? '#FDE047'
            : '#E2E8F0';
      drawPixelArc(ctx, 0, 0, rCrit, ang - 0.98, ang + 0.98, 2, 2, 4, 2);
      ctx.fillStyle = '#FFFFFF';
      fillLocalPixel(rCrit + 2, 0, 4);
    }

    ctx.restore();
    return;
  }

  if (proj.style === 'arrow' && proj.weaponId === 'ranger_eclipse_longbow' && !proj.slowOnHit) {
    drawEclipseArrowBeamTrailPixel(
      ctx,
      proj.x,
      proj.y,
      proj.originX,
      proj.originY,
      proj.angle,
      (proj.radius || 6) >= 8,
      now
    );
  }

  ctx.translate(proj.x, proj.y);
  ctx.rotate(proj.angle);

  if (proj.style === 'arrow') {
    const pulse = Math.sin(now * 0.025 + proj.x * 0.05) * 1.2;
    if (proj.slowOnHit) {
      // Ranger Frost Volley: Sculpted crystalline frosted spear-bolt with icy slipstream wake
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 19, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0284C7';
      ctx.fillRect(-13, -1.6, 22, 3.2);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(8, -5.5);
      ctx.lineTo(11, 0);
      ctx.lineTo(8, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E0F2FE';
      ctx.beginPath();
      ctx.moveTo(21, 0);
      ctx.lineTo(12, -2.8);
      ctx.lineTo(13.5, 0);
      ctx.lineTo(12, 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(16, -1, 5, 2);
      ctx.fillStyle = '#BAE6FD';
      ctx.beginPath();
      ctx.moveTo(-9, -1.5);
      ctx.lineTo(-16, -5.2);
      ctx.lineTo(-18, -5.2);
      ctx.lineTo(-12, -1.5);
      ctx.moveTo(-9, 1.5);
      ctx.lineTo(-16, 5.2);
      ctx.lineTo(-18, 5.2);
      ctx.lineTo(-12, 1.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(186, 230, 253, 0.80)';
      ctx.fillRect(-25, -1 + pulse * 0.3, 8, 2);
      ctx.fillRect(-31, -0.5, 5, 1);
    } else if (proj.weaponId === 'ranger_galewind_twinbow') {
      // Galewind Twinbow: Streamlined cyan gale-arrow with dynamic slipstream cone & dual wind ribbons
      ctx.fillStyle = 'rgba(34, 211, 238, 0.30)';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 20, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(8, 0, 9.5, -0.92, 0.92);
      ctx.stroke();
      ctx.fillStyle = '#0E7490';
      ctx.fillRect(-13, -1.6, 23, 3.2);
      ctx.fillStyle = '#22D3EE';
      ctx.beginPath();
      ctx.moveTo(23, 0);
      ctx.lineTo(9, -5.2);
      ctx.lineTo(12, 0);
      ctx.lineTo(9, 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E0F2FE';
      ctx.beginPath();
      ctx.moveTo(21.5, 0);
      ctx.lineTo(13, -2.4);
      ctx.lineTo(14.5, 0);
      ctx.lineTo(13, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(17, -0.9, 5, 1.8);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(-10, -1.4);
      ctx.lineTo(-17, -5.4);
      ctx.lineTo(-19, -5.4);
      ctx.lineTo(-13, -1.4);
      ctx.moveTo(-10, 1.4);
      ctx.lineTo(-17, 5.4);
      ctx.lineTo(-19, 5.4);
      ctx.lineTo(-13, 1.4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-15, -3.5);
      ctx.quadraticCurveTo(-22, -4.5 + pulse, -29, -2.5);
      ctx.moveTo(-15, 3.5);
      ctx.quadraticCurveTo(-22, 4.5 - pulse, -29, 2.5);
      ctx.stroke();
    } else if (proj.weaponId === 'ranger_eclipse_longbow') {
      // Eclipse Siege Longbow: Ornate obsidian-violet siege lance with carved rune shaft, barbed solar broadhead & swept crystal vanes
      const isChargedShot = (proj.radius || 6) >= 8;
      // Obsidian-indigo fluted lance shaft + amethyst rune collar & glowing inlaid pips
      ctx.fillStyle = '#1E1B4B';
      ctx.fillRect(-18, -2.5, 31, 5);
      ctx.fillStyle = '#5B21B6';
      ctx.fillRect(-16, -1.6, 28, 3.2);
      ctx.fillStyle = '#C084FC';
      ctx.fillRect(-11, -1, 3, 2);
      ctx.fillRect(-4, -1, 3, 2);
      ctx.fillRect(3, -1, 3, 2);

      // Golden eclipse crossguard collar + orbiting energy flare behind arrowhead
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(8, -5.5, 3, 11);
      ctx.fillStyle = isChargedShot ? '#FFFFFF' : '#FDE047';
      ctx.fillRect(9, -3.5, 2, 7);

      // Multi-faceted barbed solar-gold bodkin broadhead
      ctx.fillStyle = '#92400E';
      ctx.beginPath();
      ctx.moveTo(29, 0);
      ctx.lineTo(10, -7.2);
      ctx.lineTo(14.5, -2.2);
      ctx.lineTo(14.5, 2.2);
      ctx.lineTo(10, 7.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(12, -5.6);
      ctx.lineTo(15, 0);
      ctx.lineTo(12, 5.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(27, 0);
      ctx.lineTo(15, -3.2);
      ctx.lineTo(17, 0);
      ctx.lineTo(15, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(19, -1.1, 8, 2.2);

      // Triple-layered swept astral-crystal & gold-tipped fletching vanes
      ctx.fillStyle = '#A855F7';
      ctx.beginPath();
      ctx.moveTo(-11, -2.0);
      ctx.lineTo(-20, -7.4);
      ctx.lineTo(-23, -7.4);
      ctx.lineTo(-15, -2.0);
      ctx.moveTo(-11, 2.0);
      ctx.lineTo(-20, 7.4);
      ctx.lineTo(-23, 7.4);
      ctx.lineTo(-15, 2.0);
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.fillRect(-22, -6.5, 4, 2);
      ctx.fillRect(-22, 4.5, 4, 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-23, -1 + pulse * 0.2, 6, 2);
    } else if (proj.weaponId === 'ranger_ashwood_recurve') {
      // Ashwood Recurve: Tapered ironwood broadhead arrow with feathered emerald vanes & sleek air-wake
      ctx.fillStyle = 'rgba(52, 211, 153, 0.24)';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 18, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#92400E';
      ctx.fillRect(-13, -1.6, 23, 3.2);
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(9, -5.2);
      ctx.lineTo(12, 0);
      ctx.lineTo(9, 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(20.5, 0);
      ctx.lineTo(13, -2.3);
      ctx.lineTo(14.5, 0);
      ctx.lineTo(13, 2.3);
      ctx.closePath();
      ctx.fill();
      // Tapered angled emerald feather fletching
      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.moveTo(-9, -1.4);
      ctx.lineTo(-16, -5.0);
      ctx.lineTo(-18.5, -5.0);
      ctx.lineTo(-12.5, -1.4);
      ctx.moveTo(-9, 1.4);
      ctx.lineTo(-16, 5.0);
      ctx.lineTo(-18.5, 5.0);
      ctx.lineTo(-12.5, 1.4);
      ctx.fill();
      ctx.fillStyle = '#059669';
      ctx.fillRect(-17, -5.2, 3, 1.4);
      ctx.fillRect(-17, 3.8, 3, 1.4);
      ctx.fillStyle = 'rgba(110, 231, 183, 0.78)';
      ctx.fillRect(-25, -1 + pulse * 0.25, 9, 2);
      ctx.fillRect(-30, -0.5, 5, 1);
    } else {
      // Unarmed Ranger: Compact streamlined slate-iron throwing dart without Ashwood emerald fletching
      ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 14, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.fillRect(-10, -1.2, 18, 2.4);
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(7, -3.8);
      ctx.lineTo(9, 0);
      ctx.lineTo(7, 3.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(10, -1, 4.5, 2);
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(-7, -1);
      ctx.lineTo(-12, -3.5);
      ctx.lineTo(-13.5, -3.5);
      ctx.lineTo(-9.5, -1);
      ctx.moveTo(-7, 1);
      ctx.lineTo(-12, 3.5);
      ctx.lineTo(-13.5, 3.5);
      ctx.lineTo(-9.5, 1);
      ctx.fill();
    }

  } else if (proj.style === 'cyclone_arrow') {
    // Galewind Twinbow — Cyclone Greatarrow: Massive wind-wrapped piercing arrow with helical gale cone
    const spin = now * 0.018;
    const canDrawImg = typeof ctx.drawImage === 'function';
    const galeHalo = canDrawImg
      ? getCachedRadialSprite('proj_cyclone_arrow', 64, (grad) => {
          grad.addColorStop(0, 'rgba(236, 253, 245, 0.8)');
          grad.addColorStop(0.45, 'rgba(56, 189, 248, 0.45)');
          grad.addColorStop(0.8, 'rgba(52, 211, 153, 0.2)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        })
      : null;
    if (galeHalo) {
      ctx.drawImage(galeHalo, -28, -16, 56, 32);
    }

    // Outer aerodynamic wind-shear cone ahead of the arrowhead
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(27, 0);
    ctx.quadraticCurveTo(8, -13, -18, -12);
    ctx.moveTo(27, 0);
    ctx.quadraticCurveTo(8, 13, -18, 12);
    ctx.stroke();

    // Helical spinning wind ribbons wrapping the shaft
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.9)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let s = 0; s <= 12; s++) {
      const sx = -20 + s * 3.4;
      const sy = Math.sin(spin + s * 0.75) * (6.5 * (1 - s / 16));
      if (s === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Heavy cyan-emerald shaft & broadhead spearpoint
    ctx.fillStyle = '#0E7490';
    ctx.fillRect(-19, -2.5, 30, 5);
    ctx.fillStyle = '#6EE7B7';
    ctx.fillRect(-17, -1.2, 26, 2.4);

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(25, 0);
    ctx.lineTo(7, -8.5);
    ctx.lineTo(11, 0);
    ctx.lineTo(7, 8.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(23, 0);
    ctx.lineTo(11, -4);
    ctx.lineTo(13, 0);
    ctx.lineTo(11, 4);
    ctx.closePath();
    ctx.fill();

    // Broad feathered tail fins
    ctx.fillStyle = '#34D399';
    ctx.fillRect(-22, -6.5, 7, 3);
    ctx.fillRect(-22, 3.5, 7, 3);

  } else if (proj.style === 'arcane') {
    const spin = now * 0.009;
    const waveOffset = Math.sin(now * 0.022 + proj.x * 0.05) * 2.2;
    if (proj.ownerType === 'enemy' || proj.reflectedByAegis) {
      // Hostile Enemy / Boss Arcane Prism Bolt: Jagged crimson-magenta diamond orb (or reflected prism)
      ctx.fillStyle = 'rgba(244, 63, 94, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(-spin * 0.8);
      ctx.strokeStyle = '#FB7185';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();

      ctx.fillStyle = '#BE123C';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(-9, 0);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#E879F9';
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.fillStyle = '#FFE4E6';
      ctx.fillRect(-1.5, -1.5, 3, 3);
    } else if (proj.weaponId === 'arcanist_cinderflare_rod') {
      // Cinderflare Catalyst: Blazing orange-amber pyromancy comet with faceted star core & fiery wake
      ctx.fillStyle = 'rgba(249, 115, 22, 0.36)';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 15, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(-spin * 0.9);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.92)';
      ctx.lineWidth = 1.7;
      ctx.strokeRect(-6.5, -6.5, 13, 13);
      ctx.restore();

      ctx.save();
      ctx.rotate(spin);
      ctx.fillStyle = '#EA580C';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(2.5, -2.5);
      ctx.lineTo(0, -9.5);
      ctx.lineTo(-2.5, -2.5);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-2.5, 2.5);
      ctx.lineTo(0, 9.5);
      ctx.lineTo(2.5, 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(0, -5);
      ctx.lineTo(-7, 0);
      ctx.lineTo(0, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();

      ctx.strokeStyle = '#F97316';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.quadraticCurveTo(-15, waveOffset, -24, -waveOffset * 0.5);
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-26, -1, 4, 2);
    } else if (proj.weaponId === 'arcanist_chronostar_scepter') {
      // Chronostar Scepter: Seeking golden astrolabe star-lance with orbiting clockwork ticks
      ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(spin * 0.8);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(8, -1.5, 3, 3);
      ctx.fillRect(-11, -1.5, 3, 3);
      ctx.restore();

      ctx.save();
      ctx.rotate(-spin);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(2.4, -2.4);
      ctx.lineTo(0, -9);
      ctx.lineTo(-2.4, -2.4);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-2.4, 2.4);
      ctx.lineTo(0, 9);
      ctx.lineTo(2.4, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(7.5, 0);
      ctx.lineTo(0, -4.5);
      ctx.lineTo(-6.5, 0);
      ctx.lineTo(0, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();

      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.quadraticCurveTo(-16, -waveOffset, -24, waveOffset * 0.5);
      ctx.stroke();
    } else if (proj.weaponId === 'arcanist_runebound_spire') {
      // Runebound Spire: Faceted astral spear-star with rotating diamond rune frame & comet ribbon
      ctx.fillStyle = 'rgba(129, 140, 248, 0.30)';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 14, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(-spin * 0.7);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.90)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();

      ctx.save();
      ctx.rotate(spin);
      ctx.fillStyle = '#818CF8';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(2.2, -2.2);
      ctx.lineTo(0, -9);
      ctx.lineTo(-2.2, -2.2);
      ctx.lineTo(-9.5, 0);
      ctx.lineTo(-2.2, 2.2);
      ctx.lineTo(0, 9);
      ctx.lineTo(2.2, 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(0, -4.5);
      ctx.lineTo(-7, 0);
      ctx.lineTo(0, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();

      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.quadraticCurveTo(-16, waveOffset, -25, 0);
      ctx.stroke();
      ctx.fillStyle = '#E0E7FF';
      ctx.fillRect(-27, -0.8, 4, 1.6);
    } else {
      // Unarmed Arcanist: Compact tapered blue-lavender hand-spark without Runebound diamond rune frame
      ctx.fillStyle = 'rgba(96, 165, 250, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#60A5FA';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(0, -5);
      ctx.lineTo(-7, 0);
      ctx.lineTo(0, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#A5B4FC';
      ctx.fillRect(-5, -1, 10, 2);
      ctx.fillRect(-1, -5, 2, 10);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
      ctx.fillStyle = 'rgba(147, 197, 253, 0.75)';
      ctx.fillRect(-12, -1, 5, 2);
    }

  } else if (proj.style === 'astral_nova') {
    // Arcanist Tactical Astral Nova: Sharp faceted cyan-violet astral crystal shard
    ctx.fillStyle = 'rgba(103, 232, 249, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 14, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#7C3AED';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(1, -6);
    ctx.lineTo(-12, 0);
    ctx.lineTo(1, 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(2, -3.5);
    ctx.lineTo(-8, 0);
    ctx.lineTo(2, 3.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-3, -1.4, 11, 2.8);
    ctx.fillStyle = '#C4B5FD';
    ctx.fillRect(-17, -1, 5, 2);

  } else if (proj.style === 'radiant') {
    const spin = now * 0.006;
    if (proj.ownerType === 'enemy' || proj.reflectedByAegis) {
      // Hostile Enemy / Boss Radiant Lance-Star: Scorching crimson-amber fallen-seraph spear
      ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(0, -6.5);
      ctx.lineTo(-11, 0);
      ctx.lineTo(0, 6.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-8, -2, 16, 4);
      ctx.fillRect(-2, -7.5, 4, 15);
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-2.5, -2.5, 5, 5);
    } else if (proj.weaponId === 'cleric_solaris_censer') {
      // Solaris War-Censer: Sculpted emerald-jade & gold mending sunburst lance + orbiting emerald motes
      ctx.fillStyle = 'rgba(52, 211, 153, 0.36)';
      ctx.beginPath();
      ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(spin);
      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(2, -2);
      ctx.lineTo(0, -10);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-2, 2);
      ctx.lineTo(0, 10);
      ctx.lineTo(2, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#A7F3D0';
      ctx.fillRect(7.5, -1.5, 3, 3);
      ctx.fillRect(-10.5, -1.5, 3, 3);
      ctx.restore();

      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(2.4, -2.4);
      ctx.lineTo(0, -9);
      ctx.lineTo(-2.4, -2.4);
      ctx.lineTo(-11, 0);
      ctx.lineTo(-2.4, 2.4);
      ctx.lineTo(0, 9);
      ctx.lineTo(2.4, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#A7F3D0';
      ctx.fillRect(-3, -3, 6, 6);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
      ctx.fillStyle = 'rgba(110, 231, 183, 0.72)';
      ctx.fillRect(-17, -1.2, 6, 2.4);
    } else if (proj.weaponId === 'cleric_seraphim_crozier') {
      // Seraphim Judgment Crozier: Tapered sunlit lance-cross with swept golden seraph wings
      ctx.fillStyle = 'rgba(254, 240, 138, 0.38)';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(-spin);
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Swept sculpted golden wings
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(-2, -3);
      ctx.lineTo(-10, -13);
      ctx.lineTo(-13, -8);
      ctx.lineTo(-5, -2);
      ctx.moveTo(-2, 3);
      ctx.lineTo(-10, 13);
      ctx.lineTo(-13, 8);
      ctx.lineTo(-5, 2);
      ctx.fill();

      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(2.6, -2.8);
      ctx.lineTo(0, -10.5);
      ctx.lineTo(-2.6, -2.8);
      ctx.lineTo(-13, 0);
      ctx.lineTo(-2.6, 2.8);
      ctx.lineTo(0, 10.5);
      ctx.lineTo(2.6, 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(0, -4);
      ctx.lineTo(-10, 0);
      ctx.lineTo(0, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-2, -2, 4, 4);
    } else if (proj.weaponId === 'cleric_dawnstar_mace') {
      // Dawnstar Flanged Mace: Bold sculpted solar sunburst star-lance with warm trailing wake
      ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(spin);
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(2, -2);
      ctx.lineTo(0, -10);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-2, 2);
      ctx.lineTo(0, 10);
      ctx.lineTo(2, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(12.5, 0);
      ctx.lineTo(2.4, -2.4);
      ctx.lineTo(0, -9);
      ctx.lineTo(-2.4, -2.4);
      ctx.lineTo(-10.5, 0);
      ctx.lineTo(-2.4, 2.4);
      ctx.lineTo(0, 9);
      ctx.lineTo(2.4, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FEF9C3';
      ctx.fillRect(-3, -3, 6, 6);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.fillRect(-17, -1.2, 6, 2.4);
    } else {
      // Unarmed Cleric: Compact tapered pale-ivory prayer spark without Dawnstar's heavy sunburst cross
      ctx.fillStyle = 'rgba(254, 249, 195, 0.30)';
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(1.5, -1.5);
      ctx.lineTo(0, -6.5);
      ctx.lineTo(-1.5, -1.5);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-1.5, 1.5);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(1.5, 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
    }

  } else if (proj.style === 'bone') {
    // Jagged whirling bone projectile
    const rSpin = now * 0.015;
    ctx.save();
    ctx.rotate(rSpin);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(-8, -3, 16, 6);
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(-7, -2, 14, 4);
    ctx.fillStyle = '#64748B';
    ctx.fillRect(-9, -4, 3, 8);
    ctx.fillRect(6, -4, 3, 8);
    ctx.restore();

  } else if (proj.style === 'voidorb') {
    // Abyssal singularity with gravitational distortion
    const pulse = Math.sin(now * 0.01) * 1.5;
    ctx.fillStyle = 'rgba(126, 34, 206, 0.35)';
    ctx.beginPath();
    ctx.arc(0, 0, 8 + pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#581C87';
    ctx.fillRect(-5, -5, 10, 10);
    ctx.fillStyle = '#7E22CE';
    ctx.fillRect(-4, -4, 8, 8);
    ctx.fillStyle = '#C084FC';
    ctx.fillRect(-2, -2, 4, 4);
    // Black hole center
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-1, -1, 2, 2);

  } else if (proj.style === 'frost_lance') {
    // Luminous crystalline piercing spearhead with frosted halo & razor tail
    const canDrawImg = typeof ctx.drawImage === 'function';
    const frostHaloSprite = canDrawImg
      ? getCachedRadialSprite('proj_frost_lance', 64, (grad) => {
          grad.addColorStop(0, 'rgba(224, 242, 254, 0.72)');
          grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.35)');
          grad.addColorStop(1, 'rgba(2, 132, 199, 0)');
        })
      : null;
    if (frostHaloSprite) {
      ctx.drawImage(frostHaloSprite, -22, -10, 44, 20);
    } else {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0284C7';
    ctx.beginPath();
    ctx.moveTo(21, 0);
    ctx.lineTo(3, -7);
    ctx.lineTo(-17, -2.5);
    ctx.lineTo(-17, 2.5);
    ctx.lineTo(3, 7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath();
    ctx.moveTo(19, 0);
    ctx.lineTo(4, -4);
    ctx.lineTo(-13, 0);
    ctx.lineTo(4, 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-8, -1.2, 22, 2.4);

  } else if (proj.style === 'arcane_orb') {
    // Persistent floating cosmic energy sphere with dual counter-rotating rune arcs & orbiting satellites
    const r = Math.max(16, proj.radius || 22);
    const spin = now * 0.0045;
    const canDrawImg = typeof ctx.drawImage === 'function';
    const orbSprite = canDrawImg
      ? getCachedRadialSprite('proj_arcane_orb', 64, (grad) => {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
          grad.addColorStop(0.32, 'rgba(216, 180, 254, 0.9)');
          grad.addColorStop(0.68, 'rgba(99, 102, 241, 0.62)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0.06)');
        })
      : null;
    const orbR = r * 1.15;
    if (orbSprite) {
      ctx.drawImage(orbSprite, -orbR, -orbR, orbR * 2, orbR * 2);
    } else {
      ctx.fillStyle = 'rgba(216, 180, 254, 0.72)';
      ctx.beginPath();
      ctx.arc(0, 0, orbR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner rotating rune ring
    ctx.save();
    ctx.rotate(spin);
    ctx.strokeStyle = 'rgba(224, 231, 255, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 1.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, Math.PI, Math.PI * 2.2);
    ctx.stroke();
    ctx.restore();

    // Counter-rotating orbiting cosmic nodes
    ctx.save();
    ctx.rotate(-spin * 1.4);
    for (let i = 0; i < 3; i++) {
      const ma = (i * Math.PI * 2) / 3;
      const mx = Math.cos(ma) * (r * 0.92);
      const my = Math.sin(ma) * (r * 0.92);
      ctx.fillStyle = i % 2 === 0 ? '#38BDF8' : '#F0ABFC';
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

  } else if (proj.style === 'arcane_barrage') {
    // Sleek cyan-magenta plasma barrage missile with bright streaking tail
    const canDrawImg = typeof ctx.drawImage === 'function';
    const barrageSprite = canDrawImg
      ? getCachedRadialSprite('proj_arcane_barrage', 48, (grad) => {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
          grad.addColorStop(0.5, 'rgba(232, 121, 249, 0.45)');
          grad.addColorStop(1, 'rgba(96, 165, 250, 0)');
        })
      : null;
    if (barrageSprite) {
      ctx.drawImage(barrageSprite, -16, -7, 28, 14);
    } else {
      ctx.fillStyle = 'rgba(232, 121, 249, 0.48)';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 14, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#60A5FA';
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-4, -4.5);
    ctx.lineTo(-11, 0);
    ctx.lineTo(-4, 4.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#E879F9';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-2, -2.5);
    ctx.lineTo(-8, 0);
    ctx.lineTo(-2, 2.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-4, -1.3, 11, 2.6);

  } else {
    // Enlarged Fireball: Blazing molten sphere with rotating flame corona & flickering tail
    const r = Math.max(13, proj.radius || 14);
    const pulse = Math.sin(now * 0.025) * 1.8;
    const coronaR = r + 5 + pulse;
    const canDrawImg = typeof ctx.drawImage === 'function';
    const coronaSprite = canDrawImg
      ? getCachedRadialSprite('proj_fireball_corona', 64, (grad) => {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.28, '#FEF08A');
          grad.addColorStop(0.62, '#F97316');
          grad.addColorStop(0.88, 'rgba(220, 38, 38, 0.72)');
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
        })
      : null;
    if (coronaSprite) {
      ctx.drawImage(coronaSprite, -coronaR, -coronaR, coronaR * 2, coronaR * 2);
    } else {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.52)';
      ctx.beginPath();
      ctx.arc(0, 0, coronaR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner molten core
    ctx.fillStyle = '#EA580C';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(1, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(2, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();

    // Dual trailing flame tongues
    const flicker = Math.sin(now * 0.032) * 3;
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.42);
    ctx.lineTo(-r * 1.45, flicker * 0.5);
    ctx.lineTo(-r * 0.45, r * 0.42);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, -r * 0.24);
    ctx.lineTo(-r * 1.7, -flicker * 0.6);
    ctx.lineTo(-r * 0.75, r * 0.24);
    ctx.closePath();
    ctx.fill();
  }

  if (proj.reflectedByAegis) {
    // Sapphire-gold Aegis counter-barrier ring & leading deflection shield chevron
    const shieldR = Math.max(10, (proj.radius || 7) + 4);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, shieldR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(shieldR - 2, -shieldR * 0.55);
    ctx.lineTo(shieldR + 5, 0);
    ctx.lineTo(shieldR - 2, shieldR * 0.55);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(shieldR + 3, -1, 3, 2);
  }

  if ((proj.chronoSuspendedMs || 0) > 0) {
    ctx.rotate(-proj.angle);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.95)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(10, proj.radius + 3), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}
