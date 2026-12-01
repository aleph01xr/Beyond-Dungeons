import {
  computePlayerMoveSpeed,
  hasMovementInput,
  moveWithCollision,
  stepPlayerMovement,
} from '../shared/playerMovement.ts';
import type {
  DungeonMap,
  PlayerInputState,
  PlayerState,
  PropState,
} from '../shared/types.ts';

export interface PredictedMoveStep {
  seq: number;
  input: PlayerInputState;
  dtSec: number;
}

export interface PredictionStepResult {
  x: number;
  y: number;
  reconciledErrorPx: number;
  snapped: boolean;
}

const MIN_BLEND_ERROR_PX = 4.5;
const HARD_SNAP_ERROR_PX = 48;
const ERROR_DECAY_RATE = 18;
const MAX_PENDING_STEPS = 45;

/**
 * Deterministic client-side movement predictor with server reconciliation.
 * Runs the exact same collision & speed rules as the server every render frame
 * for zero-delay local movement feel while keeping the server authoritative.
 */
export class LocalPredictionController {
  private initialized = false;
  private lastFloor = -999;
  private lastPlayerId = '';
  private predX = 0;
  private predY = 0;
  private predVx = 0;
  private predVy = 0;
  private errorOffsetX = 0;
  private errorOffsetY = 0;
  private backstepVx = 0;
  private backstepVy = 0;
  private backstepMs = 0;
  private backstepTotalMs = 0;
  private pendingSteps: PredictedMoveStep[] = [];

  public reset(): void {
    this.initialized = false;
    this.lastFloor = -999;
    this.lastPlayerId = '';
    this.predX = 0;
    this.predY = 0;
    this.predVx = 0;
    this.predVy = 0;
    this.errorOffsetX = 0;
    this.errorOffsetY = 0;
    this.backstepVx = 0;
    this.backstepVy = 0;
    this.backstepMs = 0;
    this.backstepTotalMs = 0;
    this.pendingSteps.length = 0;
  }

  public triggerBackstep(shotAngle: number, distancePx = 8, durationMs = 80): void {
    if (!this.initialized || distancePx <= 0.5) return;
    const safeDurMs = Math.max(40, durationMs);
    const initSpeed = distancePx / ((safeDurMs / 1000) * 0.6);
    this.backstepVx = -Math.cos(shotAngle) * initSpeed;
    this.backstepVy = -Math.sin(shotAngle) * initSpeed;
    this.backstepMs = safeDurMs;
    this.backstepTotalMs = safeDurMs;
  }

  public getPosition(): { x: number; y: number } | null {
    if (!this.initialized) return null;
    return {
      x: this.predX + this.errorOffsetX,
      y: this.predY + this.errorOffsetY,
    };
  }

  public getPendingCount(): number {
    return this.pendingSteps.length;
  }

  public step(params: {
    me: PlayerState;
    liveInput: PlayerInputState;
    latestSentSeq: number;
    map: DungeonMap;
    props: readonly PropState[];
    npcs?: readonly { x: number; y: number }[];
    dtSec: number;
    nowMs: number;
    isNewSnapshot: boolean;
    oneWayLatencySec?: number;
  }): PredictionStepResult {
    const {
      me,
      liveInput,
      latestSentSeq,
      map,
      props,
      npcs,
      dtSec,
      nowMs,
      isNewSnapshot,
      oneWayLatencySec = 0.015,
    } = params;

    if (
      !this.initialized ||
      me.downed ||
      this.lastFloor !== map.floor ||
      this.lastPlayerId !== me.id
    ) {
      this.initialized = true;
      this.lastFloor = map.floor;
      this.lastPlayerId = me.id;
      this.predX = me.x;
      this.predY = me.y;
      this.predVx = me.vx;
      this.predVy = me.vy;
      this.errorOffsetX = 0;
      this.errorOffsetY = 0;
      this.pendingSteps.length = 0;
      return {
        x: this.predX,
        y: this.predY,
        reconciledErrorPx: 0,
        snapped: true,
      };
    }

    const moveSpeed = computePlayerMoveSpeed(me, map);
    const isDisoriented = Boolean(
      me.statuses && me.statuses.some((s) => s.type === 'disoriented')
    );
    const isCharmed = Boolean(
      me.statuses && me.statuses.some((s) => s.type === 'charmed')
    );
    const isMovementLocked = Boolean(
      me.disintegrationState?.active || (me.chronoSuspendedMs || 0) > 0
    );

    if (isMovementLocked) {
      this.predX = me.x;
      this.predY = me.y;
      this.predVx = 0;
      this.predVy = 0;
      this.errorOffsetX = 0;
      this.errorOffsetY = 0;
      this.backstepVx = 0;
      this.backstepVy = 0;
      this.backstepMs = 0;
      this.backstepTotalMs = 0;
      this.pendingSteps.length = 0;
      return {
        x: this.predX,
        y: this.predY,
        reconciledErrorPx: 0,
        snapped: true,
      };
    }

    let reconciledErrorPx = 0;
    let snapped = false;

    if (isNewSnapshot) {
      const ackSeq = me.lastInputSeq ?? 0;

      // Discard frames whose input sequence the server has already processed
      let dropCount = 0;
      while (
        dropCount < this.pendingSteps.length &&
        this.pendingSteps[dropCount].seq <= ackSeq
      ) {
        dropCount++;
      }
      if (dropCount > 0) {
        this.pendingSteps.splice(0, dropCount);
      }

      const reconciled = {
        x: me.x,
        y: me.y,
        vx: me.vx,
        vy: me.vy,
      };

      if (!isCharmed) {
        if (this.pendingSteps.length > 0) {
          for (let i = 0; i < this.pendingSteps.length; i++) {
            const st = this.pendingSteps[i];
            stepPlayerMovement(reconciled, st.input, map, props, st.dtSec, {
              moveSpeed,
              disoriented: isDisoriented,
              timeMs: nowMs,
              npcs,
            });
          }
        } else if (
          hasMovementInput(liveInput) &&
          (Math.hypot(me.vx, me.vy) > 5 || ackSeq >= latestSentSeq)
        ) {
          const leadSec = Math.min(0.08, Math.max(0.005, oneWayLatencySec + 0.006));
          stepPlayerMovement(reconciled, liveInput, map, props, leadSec, {
            moveSpeed,
            disoriented: isDisoriented,
            timeMs: nowMs,
            npcs,
          });
        }
      }

      const errX = reconciled.x - this.predX;
      const errY = reconciled.y - this.predY;
      reconciledErrorPx = Math.hypot(errX, errY);

      if (reconciledErrorPx > HARD_SNAP_ERROR_PX || isCharmed) {
        // Dash, teleport, large knockback, or Siren pull: snap cleanly to authoritative position
        this.predX = reconciled.x;
        this.predY = reconciled.y;
        this.predVx = reconciled.vx;
        this.predVy = reconciled.vy;
        this.errorOffsetX = 0;
        this.errorOffsetY = 0;
        this.pendingSteps.length = 0;
        snapped = true;
      } else if (reconciledErrorPx > MIN_BLEND_ERROR_PX) {
        const prevVisualX = this.predX + this.errorOffsetX;
        const prevVisualY = this.predY + this.errorOffsetY;
        this.predX = reconciled.x;
        this.predY = reconciled.y;
        // Preserve visual continuity and bleed correction out smoothly
        this.errorOffsetX = prevVisualX - this.predX;
        this.errorOffsetY = prevVisualY - this.predY;
      } else if (reconciledErrorPx > 0.2) {
        // Softly converge sub-threshold phase drift without introducing frame-to-frame rubber-banding
        this.predX += errX * 0.14;
        this.predY += errY * 0.14;
      }
    }

    // Advance prediction for the current render frame immediately
    if (!isCharmed && dtSec > 0) {
      const simEntity = {
        x: this.predX,
        y: this.predY,
        vx: this.predVx,
        vy: this.predVy,
      };
      const moving = hasMovementInput(liveInput);
      stepPlayerMovement(simEntity, liveInput, map, props, dtSec, {
        moveSpeed,
        disoriented: isDisoriented,
        timeMs: nowMs,
        npcs,
      });
      if (this.backstepMs > 0) {
        const dtMs = dtSec * 1000;
        const stepMs = Math.min(dtMs, this.backstepMs);
        const stepSec = Math.min(dtSec, stepMs / 1000);
        const ratio = this.backstepTotalMs > 0 ? this.backstepMs / this.backstepTotalMs : 0;
        const decay = 0.2 + 0.8 * ratio;
        moveWithCollision(
          map,
          props,
          simEntity,
          this.backstepVx * decay * stepSec,
          this.backstepVy * decay * stepSec,
          9,
          npcs
        );
        this.backstepMs = Math.max(0, this.backstepMs - dtMs);
        if (this.backstepMs <= 0) {
          this.backstepVx = 0;
          this.backstepVy = 0;
          this.backstepTotalMs = 0;
        }
      }
      this.predX = simEntity.x;
      this.predY = simEntity.y;
      this.predVx = simEntity.vx;
      this.predVy = simEntity.vy;

      if (moving || latestSentSeq > (me.lastInputSeq ?? 0)) {
        this.pendingSteps.push({
          seq: latestSentSeq,
          input: {
            up: Boolean(liveInput.up),
            down: Boolean(liveInput.down),
            left: Boolean(liveInput.left),
            right: Boolean(liveInput.right),
            attack: Boolean(liveInput.attack),
            aimAngle: liveInput.aimAngle,
            stickX: liveInput.stickX,
            stickY: liveInput.stickY,
          },
          dtSec,
        });
        if (this.pendingSteps.length > MAX_PENDING_STEPS) {
          this.pendingSteps.shift();
        }
      }
    }

    // Exponentially decay any visual reconciliation offset
    if (dtSec > 0 && (this.errorOffsetX !== 0 || this.errorOffsetY !== 0)) {
      const decay = Math.exp(-ERROR_DECAY_RATE * dtSec);
      this.errorOffsetX *= decay;
      this.errorOffsetY *= decay;
      if (Math.abs(this.errorOffsetX) < 0.15) this.errorOffsetX = 0;
      if (Math.abs(this.errorOffsetY) < 0.15) this.errorOffsetY = 0;
    }

    return {
      x: this.predX + this.errorOffsetX,
      y: this.predY + this.errorOffsetY,
      reconciledErrorPx,
      snapped,
    };
  }
}
