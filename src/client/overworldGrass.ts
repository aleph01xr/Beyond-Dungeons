import { TILE_SIZE, type DungeonMap } from '../shared/types.ts';
import type { WorldViewBounds } from './camera.ts';

export type OverworldGrassVariant = 'meadow' | 'tall_reed' | 'clover_tuft' | 'tall_grass';

export interface GrassTuft {
  id: number;
  tx: number;
  ty: number;
  /** World X coordinate snapped to 2px pixel grid */
  x: number;
  /** World Y root coordinate snapped to 2px pixel grid */
  y: number;
  variant: OverworldGrassVariant;
  /** Standing height in world pixels (even integer: 6..18) */
  height: number;
  /** 0 = pure green, 1 = golden blossom tip, 2 = pink blossom tip, 3 = dew mint tip */
  blossomTone: 0 | 1 | 2 | 3;
  /** Normalized horizontal lean in [-1.25, 1.25] */
  bend: number;
  bendVel: number;
  /** Normalized downward flatten compression in [0, 1] */
  squash: number;
  squashVel: number;
  /** Last timestamp (ms) when a step impulse emitted a rustle fleck */
  lastRustleAt: number;
}

export interface GrassStepperActor {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  radius?: number;
  isLocal?: boolean;
}

interface GrassRustleFleck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  lifeMs: number;
  color: string;
}

const MAX_FLECKS = 64;
const TRAMPLE_BASE_RADIUS = 22;
const SPRING_K = 84;
const SPRING_DAMP = 9.2;

function snap2(v: number): number {
  return Math.round(v / 2) * 2;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Coherent Overworld tall-grass thicket field: forms natural waist-high grass
 * patches across outer meadows and beside woodland/lakeshores while keeping the
 * Crossroads Bastion center (60, 45) and immediate road junctions clear.
 */
export function isOverworldTallGrassTile(tx: number, ty: number): boolean {
  const distFromBastion = Math.hypot(tx - 60, ty - 45);
  if (distFromBastion < 9.5) return false;
  const patchField =
    Math.sin(tx * 0.27 + ty * 0.16) * 0.55 +
    Math.cos(tx * 0.14 - ty * 0.31) * 0.45 +
    Math.sin((tx - ty) * 0.09) * 0.22;
  return patchField > 0.34;
}

/**
 * Spatial-hashed interactive 16-bit pixel-art grass & tall-grass simulation for the Overworld.
 * Reacts smoothly to walking, running, and dashing footsteps with spring recovery
 * and renders strictly as 2px-aligned stepped pixel blocks across ground + foreground passes.
 */
export class OverworldGrassField {
  private readonly mapKey: string;
  private readonly width: number;
  private readonly height: number;
  private readonly tileBuckets: Array<GrassTuft[] | null>;
  private readonly disturbed = new Set<GrassTuft>();
  private readonly flecks: GrassRustleFleck[] = [];
  private tallGrassCount = 0;
  private pendingLocalRustle: { x: number; y: number; speed: number; isTallGrass: boolean } | null = null;

  constructor(map: DungeonMap) {
    this.width = map.width;
    this.height = map.height;
    this.mapKey = `${map.floor}:${map.width}x${map.height}:${map.biome}`;
    this.tileBuckets = new Array<GrassTuft[] | null>(map.width * map.height).fill(null);
    this.populateFromMap(map);
  }

  public matchesMap(map: DungeonMap): boolean {
    return (
      this.mapKey === `${map.floor}:${map.width}x${map.height}:${map.biome}` &&
      this.width === map.width &&
      this.height === map.height
    );
  }

  private populateFromMap(map: DungeonMap): void {
    let nextId = 1;
    const isNeighbor = (tx: number, ty: number, code: number): boolean => {
      if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) return false;
      return map.tiles[ty * map.width + tx] === code;
    };

    for (let ty = 2; ty < map.height - 2; ty++) {
      for (let tx = 2; tx < map.width - 2; tx++) {
        const idx = ty * map.width + tx;
        if (map.tiles[idx] !== 1) continue;

        const hash = ((tx * 73856093) ^ (ty * 19349663) ^ ((tx + ty) * 83492791)) >>> 0;
        const touchesRoad =
          isNeighbor(tx, ty - 1, 4) ||
          isNeighbor(tx, ty + 1, 4) ||
          isNeighbor(tx - 1, ty, 4) ||
          isNeighbor(tx + 1, ty, 4);
        const touchesPlaza =
          isNeighbor(tx, ty - 1, 5) ||
          isNeighbor(tx, ty + 1, 5) ||
          isNeighbor(tx - 1, ty, 5) ||
          isNeighbor(tx + 1, ty, 5);
        const touchesWater =
          isNeighbor(tx, ty - 1, 0) ||
          isNeighbor(tx, ty + 1, 0) ||
          isNeighbor(tx - 1, ty, 0) ||
          isNeighbor(tx + 1, ty, 0);

        const isTallPatch =
          !touchesRoad &&
          !touchesPlaza &&
          (isOverworldTallGrassTile(tx, ty) || (touchesWater && hash % 3 === 0));

        // 4 dense clumps in tall grass thickets; 2-3 crisp tufts across standard meadows
        let tuftCount = isTallPatch
          ? 4 + (hash % 2)
          : (hash % 3 === 0)
            ? 3
            : 2;
        if (touchesRoad && hash % 2 === 1) tuftCount = 1;

        const bucket: GrassTuft[] = [];
        const px = tx * TILE_SIZE;
        const py = ty * TILE_SIZE;

        for (let k = 0; k < tuftCount; k++) {
          const subHash = (hash ^ ((k + 1) * 2654435761)) >>> 0;
          // Place inside tile on 2px grid with natural sub-quadrant spread so tufts never stack
          const cellX = isTallPatch
            ? ((k * 7 + (subHash & 5)) % 24)
            : ((k * 10 + (subHash & 7)) % 24);
          const cellY = isTallPatch
            ? ((k * 6 + ((subHash >>> 4) % 8)) % 22)
            : ((subHash >>> 4) % 20);
          const x = snap2(px + 4 + cellX);
          const y = snap2(py + 8 + cellY);

          const variantRoll = (subHash >>> 9) % 10;
          const variant: OverworldGrassVariant = isTallPatch
            ? 'tall_grass'
            : touchesWater || variantRoll < 2
              ? 'tall_reed'
              : variantRoll < 5
                ? 'clover_tuft'
                : 'meadow';

          const height: number =
            variant === 'tall_grass'
              ? 16 + ((subHash >>> 11) % 2) * 2
              : variant === 'tall_reed'
                ? 10
                : variant === 'meadow'
                  ? 8
                  : 6;

          const blossomRoll = (subHash >>> 13) % (isTallPatch ? 19 : 29);
          const blossomTone: 0 | 1 | 2 | 3 =
            blossomRoll === 0
              ? 1
              : blossomRoll === 7
                ? 2
                : blossomRoll === 14
                  ? 3
                  : 0;

          if (variant === 'tall_grass') {
            this.tallGrassCount++;
          }

          bucket.push({
            id: nextId++,
            tx,
            ty,
            x,
            y,
            variant,
            height,
            blossomTone,
            bend: 0,
            bendVel: 0,
            squash: 0,
            squashVel: 0,
            lastRustleAt: -10000,
          });
        }

        if (bucket.length > 0) {
          this.tileBuckets[idx] = bucket;
        }
      }
    }
  }

  public getTuftCountInTile(tx: number, ty: number): number {
    if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) return 0;
    return this.tileBuckets[ty * this.width + tx]?.length ?? 0;
  }

  public getTallGrassCount(): number {
    return this.tallGrassCount;
  }

  public getActiveDisturbedCount(): number {
    return this.disturbed.size;
  }

  public consumeLocalRustle(): { x: number; y: number; speed: number; isTallGrass: boolean } | null {
    const res = this.pendingLocalRustle;
    this.pendingLocalRustle = null;
    return res;
  }

  /**
   * Applies step impulses from all active actors and integrates damped springs
   * for disturbed tufts. Off-screen resting grass uses zero CPU.
   */
  public update(
    actors: ReadonlyArray<GrassStepperActor>,
    dtSec: number,
    now: number,
    worldView?: WorldViewBounds
  ): void {
    const dt = clamp(dtSec, 0.001, 0.05);

    // 1. Apply step & movement trample impulses from actors
    for (let a = 0; a < actors.length; a++) {
      const actor = actors[a];
      const footX = actor.x;
      const footY = actor.y + 8;

      if (worldView) {
        if (
          footX < worldView.left - 48 ||
          footX > worldView.right + 48 ||
          footY < worldView.top - 48 ||
          footY > worldView.bottom + 48
        ) {
          continue;
        }
      }

      const vx = actor.vx ?? 0;
      const vy = actor.vy ?? 0;
      const speed = Math.hypot(vx, vy);
      const radius = (actor.radius ? actor.radius + 8 : TRAMPLE_BASE_RADIUS) + (speed > 260 ? 5 : 0);
      const radiusSq = radius * radius;

      const minTx = Math.max(0, Math.floor((footX - radius) / TILE_SIZE));
      const maxTx = Math.min(this.width - 1, Math.floor((footX + radius) / TILE_SIZE));
      const minTy = Math.max(0, Math.floor((footY - radius) / TILE_SIZE));
      const maxTy = Math.min(this.height - 1, Math.floor((footY + radius) / TILE_SIZE));

      const moveDirX = speed > 15 ? vx / speed : 0;

      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const bucket = this.tileBuckets[ty * this.width + tx];
          if (!bucket) continue;

          for (let i = 0; i < bucket.length; i++) {
            const tuft = bucket[i];
            const dx = tuft.x - footX;
            const dy = tuft.y - footY;
            const distSq = dx * dx + dy * dy;
            if (distSq > radiusSq) continue;

            const dist = Math.sqrt(distSq);
            const proximity = 1 - dist / radius;
            const speedBoost = speed > 260 ? 1.25 : speed > 40 ? 1.05 : 0.85;

            // Part away horizontally from feet, biased slightly forward/outward by sprint direction
            const sideSign =
              Math.abs(dx) >= 2
                ? dx > 0
                  ? 1
                  : -1
                : tuft.id % 2 === 0
                  ? 1
                  : -1;
            const rawDir = sideSign * 0.82 + moveDirX * 0.45;
            const pushSign = rawDir >= 0 ? 1 : -1;
            const targetBend = clamp(pushSign * (0.48 + proximity * 0.75) * speedBoost, -1.25, 1.25);
            const targetSquash = clamp(proximity * 0.94 * speedBoost, 0.15, 0.96);

            const wasQuiet = Math.abs(tuft.bend) < 0.2 && tuft.squash < 0.2;
            const blend = 1 - Math.exp(-26 * dt);
            tuft.bend += (targetBend - tuft.bend) * blend;
            tuft.squash += (targetSquash - tuft.squash) * blend;
            tuft.bendVel = (targetBend - tuft.bend) * 7.5;
            tuft.squashVel = (targetSquash - tuft.squash) * 6.5;

            this.disturbed.add(tuft);

            if (wasQuiet && speed > 45 && now - tuft.lastRustleAt > 220) {
              tuft.lastRustleAt = now;
              if (actor.isLocal) {
                const isTall = tuft.variant === 'tall_grass' || tuft.variant === 'tall_reed';
                if (!this.pendingLocalRustle || (isTall && !this.pendingLocalRustle.isTallGrass)) {
                  this.pendingLocalRustle = {
                    x: tuft.x,
                    y: tuft.y,
                    speed,
                    isTallGrass: isTall,
                  };
                }
              }
              if (this.flecks.length < MAX_FLECKS) {
                const fleckStartY = tuft.variant === 'tall_grass' ? tuft.y - 10 : tuft.y - 4;
                this.flecks.push({
                  x: snap2(tuft.x + sideSign * 2),
                  y: snap2(fleckStartY),
                  vx: sideSign * (14 + (tuft.id % 3) * 6) + vx * 0.08,
                  vy: (tuft.variant === 'tall_grass' ? -26 : -20) - (tuft.id % 4) * 5,
                  bornAt: now,
                  lifeMs: 320 + (tuft.id % 3) * 60,
                  color: tuft.blossomTone === 1
                    ? '#E4C978'
                    : tuft.blossomTone === 2
                      ? '#DF9EA5'
                      : (tuft.id & 1) === 0
                        ? '#6B9958'
                        : '#90BA72',
                });
              }
            }
          }
        }
      }
    }

    // 2. Step spring recovery on disturbed tufts
    for (const tuft of this.disturbed) {
      const accelBend = -SPRING_K * tuft.bend - SPRING_DAMP * tuft.bendVel;
      const accelSquash = -SPRING_K * 1.15 * tuft.squash - SPRING_DAMP * 1.2 * tuft.squashVel;

      tuft.bendVel += accelBend * dt;
      tuft.bend = clamp(tuft.bend + tuft.bendVel * dt, -1.25, 1.25);

      tuft.squashVel += accelSquash * dt;
      tuft.squash = clamp(tuft.squash + tuft.squashVel * dt, 0, 1);

      if (
        Math.abs(tuft.bend) < 0.015 &&
        Math.abs(tuft.bendVel) < 0.025 &&
        Math.abs(tuft.squash) < 0.015 &&
        Math.abs(tuft.squashVel) < 0.025
      ) {
        tuft.bend = 0;
        tuft.bendVel = 0;
        tuft.squash = 0;
        tuft.squashVel = 0;
        this.disturbed.delete(tuft);
      }
    }

    // 3. Step crisp grass rustle flecks
    for (let i = this.flecks.length - 1; i >= 0; i--) {
      const f = this.flecks[i];
      if (now - f.bornAt >= f.lifeMs) {
        this.flecks.splice(i, 1);
        continue;
      }
      f.vy += 68 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
  }

  /**
   * Renders visible ground-layer grass tufts, tall-grass base stalks, and rustle flecks on the 2px pixel grid.
   */
  public drawVisible(
    ctx: CanvasRenderingContext2D,
    worldView: WorldViewBounds,
    now: number
  ): void {
    const minTx = Math.max(0, Math.floor((worldView.left - 16) / TILE_SIZE));
    const maxTx = Math.min(this.width - 1, Math.ceil((worldView.right + 16) / TILE_SIZE));
    const minTy = Math.max(0, Math.floor((worldView.top - 16) / TILE_SIZE));
    const maxTy = Math.min(this.height - 1, Math.ceil((worldView.bottom + 16) / TILE_SIZE));

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const bucket = this.tileBuckets[ty * this.width + tx];
        if (!bucket) continue;

        for (let i = 0; i < bucket.length; i++) {
          const tuft = bucket[i];
          this.drawTuftPixel(ctx, tuft, now);
        }
      }
    }

    // Draw leaf/petal flecks dislodged by footsteps
    for (let i = 0; i < this.flecks.length; i++) {
      const f = this.flecks[i];
      if (
        f.x < worldView.left - 8 ||
        f.x > worldView.right + 8 ||
        f.y < worldView.top - 8 ||
        f.y > worldView.bottom + 8
      ) {
        continue;
      }
      ctx.fillStyle = f.color;
      ctx.fillRect(snap2(f.x), snap2(f.y), 2, 2);
    }
  }

  /**
   * Renders upper waist-high tall grass blades after characters & enemies so boots
   * and lower legs visibly wade inside parting tall grass patches.
   */
  public drawForegroundVisible(
    ctx: CanvasRenderingContext2D,
    worldView: WorldViewBounds,
    now: number
  ): void {
    const minTx = Math.max(0, Math.floor((worldView.left - 16) / TILE_SIZE));
    const maxTx = Math.min(this.width - 1, Math.ceil((worldView.right + 16) / TILE_SIZE));
    const minTy = Math.max(0, Math.floor((worldView.top - 16) / TILE_SIZE));
    const maxTy = Math.min(this.height - 1, Math.ceil((worldView.bottom + 24) / TILE_SIZE));

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const bucket = this.tileBuckets[ty * this.width + tx];
        if (!bucket) continue;

        for (let i = 0; i < bucket.length; i++) {
          const tuft = bucket[i];
          if (tuft.variant === 'tall_grass') {
            this.drawTallGrassForegroundPixel(ctx, tuft, now);
          }
        }
      }
    }
  }

  private drawTuftPixel(
    ctx: CanvasRenderingContext2D,
    tuft: GrassTuft,
    now: number
  ): void {
    const bx = tuft.x;
    const by = tuft.y;

    // Gentle stepped ambient wind wave across the meadow when tuft isn't heavily trampled
    const windWave = Math.sin(now * 0.0024 + bx * 0.026 + by * 0.015);
    const windLean = tuft.squash > 0.35 ? 0 : windWave > 0.42 ? 1 : windWave < -0.58 ? -1 : 0;

    // Tip horizontal shift in exact 2px steps (-6..+6 px)
    const tipStepOffset = Math.round(tuft.bend * 2.8) * 2 + windLean * 2;
    const midStepOffset = tipStepOffset === 0 ? 0 : Math.sign(tipStepOffset) * Math.floor(Math.abs(tipStepOffset) / 4) * 2;

    // Vertical compression when stepped on
    const squashPx = tuft.squash > 0.55 ? 4 : tuft.squash > 0.2 ? 2 : 0;
    const effectiveHeight = Math.max(4, tuft.height - squashPx);

    if (tuft.variant === 'tall_grass') {
      // Soft translucent thicket ambient occlusion & shaded lower stems
      ctx.fillStyle = 'rgba(20, 38, 22, 0.32)';
      ctx.fillRect(bx - 6, by, 12, 2);

      ctx.fillStyle = '#2E4F2B';
      ctx.fillRect(bx - 6, by - 2, 2, 2);
      ctx.fillRect(bx - 2, by - 4, 2, 4);
      ctx.fillRect(bx + 2, by - 4, 2, 4);
      ctx.fillRect(bx + 4, by - 2, 2, 2);
      return;
    }

    // Soft translucent ground shadow anchor (blends naturally onto meadow macro turf)
    ctx.fillStyle = 'rgba(22, 42, 24, 0.26)';
    ctx.fillRect(bx - 4, by, 8, 2);

    if (tuft.variant === 'tall_reed') {
      // Lower blade cluster
      ctx.fillStyle = '#32562E';
      ctx.fillRect(bx - 4, by - 2, 2, 2);
      ctx.fillRect(bx, by - 2, 2, 2);
      ctx.fillRect(bx + 2, by - 2, 2, 2);

      // Mid blades shifting with lean
      ctx.fillStyle = '#4B7943';
      ctx.fillRect(bx - 4 + midStepOffset, by - 4, 2, 2);
      ctx.fillRect(bx + midStepOffset, by - Math.min(6, effectiveHeight - 2), 2, Math.min(4, Math.max(2, effectiveHeight - 4)));
      ctx.fillRect(bx + 2 + midStepOffset, by - 4, 2, 2);

      // Sunlit olive-meadow upper tips
      ctx.fillStyle = '#6A9857';
      ctx.fillRect(bx - 4 + tipStepOffset, by - Math.max(4, effectiveHeight - 2), 2, 2);
      ctx.fillRect(bx + tipStepOffset, by - effectiveHeight, 2, 2);
      if (effectiveHeight >= 8) {
        ctx.fillStyle = '#84AF69';
        ctx.fillRect(bx + 2 + tipStepOffset, by - (effectiveHeight - 2), 2, 2);
      }
    } else if (tuft.variant === 'clover_tuft') {
      // Compact parting clump
      ctx.fillStyle = '#345830';
      ctx.fillRect(bx - 2, by - 2, 6, 2);

      ctx.fillStyle = '#4D7B44';
      ctx.fillRect(bx - 4 + midStepOffset, by - 4, 2, 2);
      ctx.fillRect(bx + 2 + tipStepOffset, by - 4, 2, 2);

      ctx.fillStyle = '#6C9A58';
      ctx.fillRect(bx + tipStepOffset, by - Math.max(4, effectiveHeight), 2, 2);
    } else {
      // Standard 3-blade warm-meadow tuft
      ctx.fillStyle = '#32562E';
      ctx.fillRect(bx - 2, by - 2, 2, 2);
      ctx.fillRect(bx + 2, by - 2, 2, 2);

      ctx.fillStyle = '#4A7842';
      ctx.fillRect(bx - 4 + midStepOffset, by - 4, 2, 2);
      ctx.fillRect(bx + midStepOffset, by - Math.max(4, effectiveHeight - 2), 2, 2);
      ctx.fillRect(bx + 2 + midStepOffset, by - 4, 2, 2);

      ctx.fillStyle = '#699756';
      ctx.fillRect(bx + tipStepOffset, by - effectiveHeight, 2, 2);
      if (squashPx === 0) {
        ctx.fillRect(bx - 4 + tipStepOffset, by - 6, 2, 2);
      }
    }

    // Optional wildflower blossom pixel riding the center blade tip
    if (tuft.blossomTone !== 0) {
      ctx.fillStyle =
        tuft.blossomTone === 1
          ? '#E4C978'
          : tuft.blossomTone === 2
            ? '#DF9EA5'
            : '#E3EAE0';
      ctx.fillRect(bx + tipStepOffset, by - effectiveHeight, 2, 2);
    }
  }

  private drawTallGrassForegroundPixel(
    ctx: CanvasRenderingContext2D,
    tuft: GrassTuft,
    now: number
  ): void {
    const bx = tuft.x;
    const by = tuft.y;

    // Gentle stepped wind ripple rolling across tall grass thickets
    const windWave = Math.sin(now * 0.0028 + bx * 0.024 + by * 0.017);
    const windLean = tuft.squash > 0.35 ? 0 : windWave > 0.35 ? 1 : windWave < -0.52 ? -1 : 0;

    // Pronounced horizontal parting & tip bend on 2px pixel grid
    const tipStepOffset = Math.round(tuft.bend * 3.2) * 2 + windLean * 2;
    const midStepOffset =
      tipStepOffset === 0 ? 0 : Math.sign(tipStepOffset) * Math.floor(Math.abs(tipStepOffset) / 4) * 2;

    const squashPx = tuft.squash > 0.65 ? 6 : tuft.squash > 0.3 ? 4 : tuft.squash > 0.12 ? 2 : 0;
    const effectiveHeight = Math.max(8, tuft.height - squashPx);

    // Mid-height swaying stalks (shaded woodland sage)
    ctx.fillStyle = '#385E33';
    ctx.fillRect(bx - 6 + midStepOffset, by - 8, 2, 4);
    ctx.fillRect(bx + 4 + midStepOffset, by - 8, 2, 4);
    ctx.fillRect(bx - 2 + midStepOffset, by - 10, 2, 6);
    ctx.fillRect(bx + 2 + midStepOffset, by - 10, 2, 6);

    // Upper blade bodies
    ctx.fillStyle = '#517E46';
    ctx.fillRect(bx - 4 + midStepOffset, by - Math.max(8, effectiveHeight - 4), 2, Math.max(2, effectiveHeight - 10));
    ctx.fillRect(bx + tipStepOffset, by - Math.max(10, effectiveHeight - 2), 2, Math.max(4, effectiveHeight - 10));
    ctx.fillRect(bx + 4 + tipStepOffset, by - Math.max(8, effectiveHeight - 4), 2, 4);

    // Sunlit swaying tips (warm golden-hour olive highlights)
    ctx.fillStyle = '#6D9B59';
    ctx.fillRect(bx - 6 + tipStepOffset, by - Math.max(8, effectiveHeight - 6), 2, 2);
    ctx.fillRect(bx - 2 + tipStepOffset, by - (effectiveHeight - 2), 2, 2);
    ctx.fillRect(bx + 2 + tipStepOffset, by - (effectiveHeight - 2), 2, 2);

    ctx.fillStyle = '#8DB770';
    ctx.fillRect(bx + tipStepOffset, by - effectiveHeight, 2, 2);
    if (squashPx <= 2) {
      ctx.fillRect(bx + 4 + tipStepOffset, by - (effectiveHeight - 4), 2, 2);
    }

    // Optional sunlit seedhead / wildflower fleck on tall grass crest
    if (tuft.blossomTone !== 0) {
      ctx.fillStyle =
        tuft.blossomTone === 1
          ? '#E4C978'
          : tuft.blossomTone === 2
            ? '#DF9EA5'
            : '#E3EAE0';
      ctx.fillRect(bx + tipStepOffset, by - effectiveHeight, 2, 2);
    }
  }
}
