import type { DungeonMap, FieldZoneState } from '../shared/types.ts';

function snap2(v: number, step = 2): number {
  return Math.round(v / step) * step;
}

/**
 * Crisp integer-stepped pixel-art filled disc (O(r/step) horizontal scanlines).
 */
export function drawPixelDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  step = 2
): void {
  if (radius <= 0) return;
  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const r2 = radius * radius;
  const maxR = Math.ceil(radius / s) * s;
  for (let dy = -maxR; dy <= maxR; dy += s) {
    const py = dy + s * 0.5;
    if (py * py > r2) continue;
    const span = Math.sqrt(Math.max(0, r2 - py * py));
    const halfSpan = Math.floor(span / s) * s;
    if (halfSpan > 0) {
      ctx.fillRect(rx - halfSpan, ry + dy, halfSpan * 2, s);
    }
  }
}

/**
 * Crisp stepped pixel-art filled ellipse (horizontal scanlines).
 */
export function drawPixelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radX: number,
  radY: number,
  step = 2
): void {
  if (radX <= 0 || radY <= 0) return;
  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const maxY = Math.ceil(radY / s) * s;
  for (let dy = -maxY; dy <= maxY; dy += s) {
    const yn = (dy + s * 0.5) / radY;
    if (Math.abs(yn) >= 1) continue;
    const span = radX * Math.sqrt(Math.max(0, 1 - yn * yn));
    const halfSpan = Math.floor(span / s) * s;
    if (halfSpan > 0) {
      ctx.fillRect(rx - halfSpan, ry + dy, halfSpan * 2, s);
    }
  }
}

/**
 * Crisp stepped pixel-art ellipse outline (supports arbitrary world rotation without ctx.rotate or ctx.ellipse).
 */
export function drawPixelEllipseRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radX: number,
  radY: number,
  rotAngle = 0,
  thickness = 2,
  step = 2
): void {
  if (radX <= 0.5 || radY <= 0.5) return;
  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const approxCirc = Math.PI * (radX + radY);
  const numSamples = Math.max(12, Math.ceil(approxCirc / (s * 0.72)));
  const blockSize = Math.max(s, Math.round(thickness / s) * s);
  const halfBlock = blockSize <= s ? 0 : Math.floor(blockSize / (2 * s)) * s;
  const cosR = Math.cos(rotAngle);
  const sinR = Math.sin(rotAngle);

  let prevGx = 1e9;
  let prevGy = 1e9;

  for (let i = 0; i <= numSamples; i++) {
    const a = (i * Math.PI * 2) / numSamples;
    const lx = Math.cos(a) * radX;
    const ly = Math.sin(a) * radY;
    const wx = rx + lx * cosR - ly * sinR;
    const wy = ry + lx * sinR + ly * cosR;
    const gx = Math.round(wx / s) * s;
    const gy = Math.round(wy / s) * s;
    if (gx === prevGx && gy === prevGy) continue;
    prevGx = gx;
    prevGy = gy;
    ctx.fillRect(gx - halfBlock, gy - halfBlock, blockSize, blockSize);
  }
}

/**
 * Crisp stepped pixel-art circular arc or full ring (O(arcLength / step)).
 * Supports optional dashed pixel segments and phase rotation without ctx.rotate or ctx.arc.
 */
export function drawPixelArc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  endAng: number,
  thickness = 2,
  step = 2,
  dashOn = 0,
  dashOff = 0,
  phaseBlocks = 0
): void {
  if (radius <= 0.5) return;
  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const span = Math.max(0.01, Math.abs(endAng - startAng));
  const dir = endAng >= startAng ? 1 : -1;
  const arcLen = radius * span;
  const numSamples = Math.max(8, Math.ceil(arcLen / (s * 0.72)));
  const dAng = (span / numSamples) * dir;
  const blockSize = Math.max(s, Math.round(thickness / s) * s);
  const halfBlock = Math.floor(blockSize / 2);
  const period = dashOn > 0 && dashOff > 0 ? dashOn + dashOff : 0;

  let prevGx = 1e9;
  let prevGy = 1e9;
  let blockIdx = 0;

  for (let i = 0; i <= numSamples; i++) {
    const a = startAng + i * dAng;
    const gx = Math.round((rx + Math.cos(a) * radius) / s) * s;
    const gy = Math.round((ry + Math.sin(a) * radius) / s) * s;
    if (gx === prevGx && gy === prevGy) continue;
    prevGx = gx;
    prevGy = gy;

    if (period > 0) {
      const idx = ((blockIdx + Math.floor(phaseBlocks)) % period + period) % period;
      blockIdx++;
      if (idx >= dashOn) continue;
    } else {
      blockIdx++;
    }
    ctx.fillRect(gx - halfBlock, gy - halfBlock, blockSize, blockSize);
  }
}

/**
 * Crisp stepped pixel-art full circle ring outline.
 */
export function drawPixelRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  thickness = 2,
  step = 2,
  dashOn = 0,
  dashOff = 0,
  phaseBlocks = 0
): void {
  drawPixelArc(
    ctx,
    cx,
    cy,
    radius,
    0,
    Math.PI * 2,
    thickness,
    step,
    dashOn,
    dashOff,
    phaseBlocks
  );
}

/**
 * Fast O(r/step) horizontal scanline stepped pixel cone/wedge sector fill.
 * Automatically splits sectors wider than PI so arbitrary angles work cleanly.
 */
export function drawPixelConeSector(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  endAng: number,
  step = 2
): void {
  if (radius <= 0) return;
  let span = endAng - startAng;
  if (span <= 0) return;
  if (span >= Math.PI * 2 - 1e-4) {
    drawPixelDisc(ctx, cx, cy, radius, step);
    return;
  }
  if (span > Math.PI * 0.96) {
    const mid = startAng + span * 0.5;
    drawPixelConeSector(ctx, cx, cy, radius, startAng, mid, step);
    drawPixelConeSector(ctx, cx, cy, radius, mid, endAng, step);
    return;
  }

  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const r2 = radius * radius;
  const maxR = Math.ceil(radius / s) * s;

  // Half-plane 1: cross(u, p) = ux * py - uy * px >= 0
  const ux = Math.cos(startAng);
  const uy = Math.sin(startAng);
  // Half-plane 2: cross(p, v) = px * vy - py * vx >= 0
  const vx = Math.cos(endAng);
  const vy = Math.sin(endAng);
  const eps = 1e-6;

  for (let dy = -maxR; dy <= maxR; dy += s) {
    const py = dy + s * 0.5;
    if (py * py > r2) continue;
    const spanCircle = Math.sqrt(Math.max(0, r2 - py * py));
    let xMin = -spanCircle;
    let xMax = spanCircle;

    if (Math.abs(uy) > eps) {
      const bound1 = (ux * py) / uy;
      if (uy > 0) xMax = Math.min(xMax, bound1);
      else xMin = Math.max(xMin, bound1);
    } else if (ux * py < 0) {
      continue;
    }

    if (Math.abs(vy) > eps) {
      const bound2 = (vx * py) / vy;
      if (vy > 0) xMin = Math.max(xMin, bound2);
      else xMax = Math.min(xMax, bound2);
    } else if (-py * vx < 0) {
      continue;
    }

    const qStart = Math.ceil(xMin / s) * s;
    const qEnd = Math.floor(xMax / s) * s;
    if (qEnd > qStart) {
      ctx.fillRect(rx + qStart, ry + dy, qEnd - qStart, s);
    }
  }
}

/**
 * Zero-overlap scanline stepped pixel-art oriented rectangle (great for dash/line aiming corridors).
 */
export function drawPixelOrientedRect(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  halfWidth: number,
  step = 2
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 0.5 || halfWidth <= 0) return;

  const s = Math.max(1, Math.round(step));
  const ux = dx / len;
  const uy = dy / len;
  const vx = -uy;
  const vy = ux;
  const hl = len * 0.5;
  const hw = halfWidth;
  const cx = snap2((x1 + x2) * 0.5, s);
  const cy = snap2((y1 + y2) * 0.5, s);
  const maxY = Math.ceil((Math.abs(hl * uy) + Math.abs(hw * vy)) / s) * s;
  const eps = 1e-6;

  for (let rowY = -maxY; rowY <= maxY; rowY += s) {
    const py = rowY + s * 0.5;
    let xMin = -1e9;
    let xMax = 1e9;

    if (Math.abs(ux) > eps) {
      const a = (-hl - py * uy) / ux;
      const b = (hl - py * uy) / ux;
      xMin = Math.max(xMin, Math.min(a, b));
      xMax = Math.min(xMax, Math.max(a, b));
    } else if (Math.abs(py * uy) > hl) {
      continue;
    }

    if (Math.abs(vx) > eps) {
      const a = (-hw - py * vy) / vx;
      const b = (hw - py * vy) / vx;
      xMin = Math.max(xMin, Math.min(a, b));
      xMax = Math.min(xMax, Math.max(a, b));
    } else if (Math.abs(py * vy) > hw) {
      continue;
    }

    const qStart = Math.ceil(xMin / s) * s;
    const qEnd = Math.floor(xMax / s) * s;
    if (qEnd > qStart) {
      ctx.fillRect(cx + qStart, cy + rowY, qEnd - qStart, s);
    }
  }
}

/**
 * Stepped integer-aligned pixel line (Bresenham/DDA on `step` grid).
 * Zero anti-aliased ctx.stroke() paths.
 */
export function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness = 2,
  step = 2,
  dashOn = 0,
  dashOff = 0,
  phaseBlocks = 0
): void {
  const s = Math.max(1, Math.round(step));
  const ix1 = Math.round(x1 / s);
  const iy1 = Math.round(y1 / s);
  const ix2 = Math.round(x2 / s);
  const iy2 = Math.round(y2 / s);
  const dx = ix2 - ix1;
  const dy = iy2 - iy1;
  const steps = Math.max(1, Math.max(Math.abs(dx), Math.abs(dy)));
  const blockSize = Math.max(s, Math.round(thickness / s) * s);
  const halfBlock = Math.floor(blockSize / 2);
  const period = dashOn > 0 && dashOff > 0 ? dashOn + dashOff : 0;

  let prevX = 1e9;
  let prevY = 1e9;
  let idx = 0;

  for (let i = 0; i <= steps; i++) {
    const gx = (ix1 + Math.round((dx * i) / steps)) * s;
    const gy = (iy1 + Math.round((dy * i) / steps)) * s;
    if (gx === prevX && gy === prevY) continue;
    prevX = gx;
    prevY = gy;

    if (period > 0) {
      const mod = ((idx + Math.floor(phaseBlocks)) % period + period) % period;
      idx++;
      if (mod >= dashOn) continue;
    } else {
      idx++;
    }
    ctx.fillRect(gx - halfBlock, gy - halfBlock, blockSize, blockSize);
  }
}

/**
 * Stepped pixel regular polygon outline (e.g. Aegis Dome hexagon lattice).
 */
export function drawPixelPolygonOutline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation: number,
  thickness = 2,
  step = 2
): void {
  if (sides < 3 || radius <= 0) return;
  for (let i = 0; i < sides; i++) {
    const a1 = rotation + (i * Math.PI * 2) / sides;
    const a2 = rotation + ((i + 1) * Math.PI * 2) / sides;
    drawPixelLine(
      ctx,
      cx + Math.cos(a1) * radius,
      cy + Math.sin(a1) * radius,
      cx + Math.cos(a2) * radius,
      cy + Math.sin(a2) * radius,
      thickness,
      step
    );
  }
}

/**
 * Crisp stepped directional chevron (`>`) in world coordinates.
 */
export function drawPixelChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  armLen: number,
  thickness = 2,
  step = 2
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;
  const tipX = cx + cos * (armLen * 0.4);
  const tipY = cy + sin * (armLen * 0.4);
  const backX = cx - cos * (armLen * 0.55);
  const backY = cy - sin * (armLen * 0.55);
  const wing = armLen * 0.75;
  drawPixelLine(ctx, backX + perpX * wing, backY + perpY * wing, tipX, tipY, thickness, step);
  drawPixelLine(ctx, backX - perpX * wing, backY - perpY * wing, tipX, tipY, thickness, step);
}

/**
 * Crisp 4-corner pixel lock-on target brackets around an entity.
 */
export function drawPixelCornerBrackets(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfSpan: number,
  armLen: number,
  thickness = 2,
  step = 2
): void {
  const s = Math.max(1, Math.round(step));
  const rx = snap2(cx, s);
  const ry = snap2(cy, s);
  const hs = Math.max(6, snap2(halfSpan, s));
  const len = Math.max(4, snap2(armLen, s));
  const t = Math.max(s, Math.round(thickness / s) * s);

  // Top-left
  ctx.fillRect(rx - hs, ry - hs, len, t);
  ctx.fillRect(rx - hs, ry - hs, t, len);
  // Top-right
  ctx.fillRect(rx + hs - len, ry - hs, len, t);
  ctx.fillRect(rx + hs - t, ry - hs, t, len);
  // Bottom-left
  ctx.fillRect(rx - hs, ry + hs - t, len, t);
  ctx.fillRect(rx - hs, ry + hs - len, t, len);
  // Bottom-right
  ctx.fillRect(rx + hs - len, ry + hs - t, len, t);
  ctx.fillRect(rx + hs - t, ry + hs - len, t, len);
}

/**
 * Stepped pixel jagged lightning bolt with 3 high-contrast 16-bit layers.
 */
export function drawPixelJaggedBolt(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  now: number,
  seedOffset: number,
  amp: number,
  alpha: number,
  step = 2
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const segs = 7;
  // Quantize animation ticks to ~18fps stepped frames for punchy retro lightning
  const quantNow = Math.floor(now / 55) * 55;
  const pts: { x: number; y: number }[] = [{ x: x1, y: y1 }];
  for (let s = 1; s < segs; s++) {
    const t = s / segs;
    const jitter = Math.sin(quantNow * 0.065 + seedOffset * 5.7 + s * 3.1) * amp;
    pts.push({
      x: x1 + dx * t + nx * jitter,
      y: y1 + dy * t + ny * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });

  ctx.fillStyle = `rgba(56, 189, 248, ${(0.75 * alpha).toFixed(3)})`;
  for (let i = 0; i < pts.length - 1; i++) {
    drawPixelLine(ctx, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 4, step);
  }

  ctx.fillStyle = `rgba(253, 224, 71, ${(0.95 * alpha).toFixed(3)})`;
  for (let i = 0; i < pts.length - 1; i++) {
    drawPixelLine(ctx, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 2, step);
  }

  ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
  for (let i = 0; i < pts.length - 1; i++) {
    drawPixelLine(ctx, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 2, step, 2, 1);
  }
}

/**
 * Stepped integer-aligned pixel polyline using horizontal/vertical pixel blocks.
 */
export function drawPixelPolyline(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
  thickness = 2,
  step = 2
): void {
  for (let i = 0; i < points.length - 1; i++) {
    drawPixelLine(ctx, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, thickness, step);
  }
}

export interface SteppedPixelCrescentOptions {
  originX: number;
  originY?: number;
  radius: number;
  a0: number;
  a1: number;
  reverse?: boolean;
  progress: number;
  thickness: number;
  glowColor: string;
  coreColor: string;
  edgeColor: string;
  innerColor?: string;
  sparkColor: string;
  isFinisher?: boolean;
  hitStopActive?: boolean;
  step?: number;
  echoShiftX?: number;
  echoShiftY?: number;
  baseAlpha?: number;
}

function normalizeSignedAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Renders a crisp 16-bit pixel-art crescent slash ribbon locked to an integer pixel grid (step = 2).
 * Uses zero smooth vector arcs, ellipses, or canvas rotation; emits single-pass stepped runs
 * with dithered checkerboard smear echo, bright bevel rim, tip gleam, and square sparks.
 */
export function drawSteppedPixelCrescent(
  ctx: CanvasRenderingContext2D,
  opts: SteppedPixelCrescentOptions
): void {
  const {
    originX,
    originY = 0,
    radius,
    a0,
    a1,
    reverse = false,
    progress,
    thickness,
    glowColor,
    coreColor,
    edgeColor,
    innerColor,
    sparkColor,
    isFinisher = false,
    hitStopActive = false,
    step = 2,
    echoShiftX,
    echoShiftY,
    baseAlpha = 1,
  } = opts;

  const minA = Math.min(a0, a1);
  const maxA = Math.max(a0, a1);
  const rawSpan = maxA - minA;
  if (rawSpan <= 0.03 || radius <= 2) return;

  const s = Math.max(2, Math.round(step));
  const span = Math.min(Math.PI * 1.98, rawSpan);
  const midA = (minA + maxA) * 0.5;
  const halfSpan = span * 0.5;
  const clamped = Math.max(0, Math.min(1, progress));
  const bloomIn = Math.min(1, Math.max(0.22, clamped / 0.14));
  const fadeOut = Math.pow(Math.max(0, 1 - clamped * 0.92), 1.3);
  const fade = Math.max(0.05, Math.min(1, bloomIn * fadeOut * 1.24)) * baseAlpha;

  const rx = snap2(originX, s);
  const ry = snap2(originY, s);
  const expandBoost = Math.sin(clamped * Math.PI * 0.55) * 3.8;
  const velSwell = Math.sin(Math.min(1, clamped * 1.15) * Math.PI) * (isFinisher ? 2.6 : 1.8);
  const activeThickness = thickness + velSwell;
  const outerR = Math.max(6, snap2(radius + activeThickness * 0.36 + expandBoost, s));
  const leadA = reverse ? minA : maxA;

  const echoOffsetX = echoShiftX !== undefined ? echoShiftX : -Math.cos(midA) * 4;
  const echoOffsetY = echoShiftY !== undefined ? echoShiftY : -Math.sin(midA) * 4;
  const farEchoX = echoOffsetX * 2.05;
  const farEchoY = echoOffsetY * 2.05;
  const maxEchoShift = Math.max(
    Math.abs(farEchoX),
    Math.abs(farEchoY),
    Math.abs(echoOffsetX),
    Math.abs(echoOffsetY)
  );

  const maxScanR = Math.ceil((outerR + s * 2 + maxEchoShift) / s) * s;
  const minMainInnerR2 = Math.pow(Math.max(0, outerR - activeThickness * 1.3 - s * 2), 2);
  const maxMainOuterR2 = Math.pow(outerR + s * 2 + maxEchoShift, 2);

  const echoLag = span * 0.28;
  const echoMinRel = -halfSpan - (reverse ? -echoLag * 0.3 : echoLag * 0.7);
  const echoMaxRel = halfSpan + (reverse ? echoLag * 0.7 : -echoLag * 0.3);
  const echoSpan = Math.max(0.05, echoMaxRel - echoMinRel);
  const rimThick = (isFinisher ? 1.6 : 1.2) * s * (1 - clamped * 0.2);

  const runs0: number[] = [];
  const runs1: number[] = [];
  const runs2: number[] = [];
  const runs3: number[] = [];
  const runs4: number[] = [];

  for (let dy = -maxScanR; dy <= maxScanR; dy += s) {
    const py = dy + s * 0.5;
    const py2 = py * py;
    if (py2 > maxMainOuterR2) continue;
    const xBound = Math.ceil(Math.sqrt(Math.max(0, maxMainOuterR2 - py2)) / s) * s;
    const iy = Math.round(dy / s);

    let runLayer = 0;
    let runStartDx = 0;

    const flushRun = (endDx: number) => {
      if (runLayer === 0) return;
      const w = endDx - runStartDx;
      if (w <= 0) return;
      const target =
        runLayer === 5
          ? runs0
          : runLayer === 1
            ? runs1
            : runLayer === 2
              ? runs2
              : runLayer === 3
                ? runs3
                : runs4;
      target.push(rx + runStartDx, ry + dy, w);
    };

    for (let dx = -xBound; dx <= xBound; dx += s) {
      const px = dx + s * 0.5;
      const d2 = px * px + py2;
      let layer = 0;

      if (d2 <= maxMainOuterR2 && d2 >= minMainInnerR2 * 0.45) {
        const dist = Math.sqrt(d2);
        const ix = Math.round(dx / s);
        const checker = ((ix + iy) & 1) === 0;

        if (dist >= outerR - activeThickness * 1.18 - s * 2 && dist <= outerR + s * 1.6) {
          const rel = normalizeSignedAngle(Math.atan2(py, px) - midA);
          if (Math.abs(rel) <= halfSpan) {
            const u = (rel + halfSpan) / span;
            const headProg = reverse ? 1 - u : u;
            const arch = Math.sin(Math.pow(Math.max(0, Math.min(1, headProg)), 1.32) * Math.PI);
            const localThick = Math.max(s, Math.round((activeThickness * arch) / s) * s);
            const innerHere = outerR - localThick;

            if (dist >= outerR - rimThick && dist <= outerR + s * 0.2 && headProg > 0.08) {
              layer = 4;
            } else if (
              innerColor &&
              localThick >= s * 2.4 &&
              dist >= outerR - localThick * 0.56 &&
              dist < outerR - rimThick
            ) {
              layer = 3;
            } else if (dist >= innerHere && dist <= outerR) {
              layer = 2;
            } else if (
              dist >= innerHere - s * 1.6 &&
              dist <= outerR + s * 1.4 &&
              (checker || (dist > outerR && headProg > 0.22))
            ) {
              layer = 1;
            }
          }
        }

        if (layer === 0 && checker) {
          const ex = px - echoOffsetX;
          const ey = py - echoOffsetY;
          const edist = Math.hypot(ex, ey);
          if (edist >= outerR - activeThickness * 0.92 && edist <= outerR + s * 0.5) {
            const erel = normalizeSignedAngle(Math.atan2(ey, ex) - midA);
            if (erel >= echoMinRel && erel <= echoMaxRel) {
              const eu = (erel - echoMinRel) / echoSpan;
              const ehead = reverse ? 1 - eu : eu;
              const earch = Math.sin(Math.pow(Math.max(0, Math.min(1, ehead)), 1.35) * Math.PI);
              const ethick = Math.max(s, activeThickness * 0.74 * earch);
              if (edist >= outerR - ethick && edist <= outerR) {
                layer = 1;
              }
            }
          }
        }

        // Far trailing wind-wake dither layer for multi-frame motion depth
        if (layer === 0 && ((ix + iy * 2) & 3) === 0) {
          const fx = px - farEchoX;
          const fy = py - farEchoY;
          const fdist = Math.hypot(fx, fy);
          if (fdist >= outerR - activeThickness * 0.8 && fdist <= outerR) {
            const frel = normalizeSignedAngle(Math.atan2(fy, fx) - midA);
            if (frel >= echoMinRel && frel <= echoMaxRel) {
              const fu = (frel - echoMinRel) / echoSpan;
              const fhead = reverse ? 1 - fu : fu;
              const farch = Math.sin(Math.pow(Math.max(0, Math.min(1, fhead)), 1.4) * Math.PI);
              const fthick = Math.max(s, activeThickness * 0.52 * farch);
              if (fdist >= outerR - fthick && fdist <= outerR - s * 0.5) {
                layer = 5;
              }
            }
          }
        }
      }

      if (layer !== runLayer) {
        flushRun(dx);
        runLayer = layer;
        runStartDx = dx;
      }
    }
    flushRun(xBound + s);
  }

  const prevAlpha = ctx.globalAlpha;

  if (runs0.length > 0) {
    ctx.globalAlpha = Math.max(0.02, 0.22 * fade);
    ctx.fillStyle = glowColor;
    for (let i = 0; i < runs0.length; i += 3) {
      ctx.fillRect(runs0[i], runs0[i + 1], runs0[i + 2], s);
    }
  }

  if (runs1.length > 0) {
    ctx.globalAlpha = Math.max(0.03, 0.42 * fade);
    ctx.fillStyle = glowColor;
    for (let i = 0; i < runs1.length; i += 3) {
      ctx.fillRect(runs1[i], runs1[i + 1], runs1[i + 2], s);
    }
  }

  if (runs2.length > 0) {
    ctx.globalAlpha = Math.min(1, 0.94 * fade);
    ctx.fillStyle = coreColor;
    for (let i = 0; i < runs2.length; i += 3) {
      ctx.fillRect(runs2[i], runs2[i + 1], runs2[i + 2], s);
    }
  }

  if (runs3.length > 0 && innerColor) {
    ctx.globalAlpha = Math.min(1, 0.96 * fade);
    ctx.fillStyle = innerColor;
    for (let i = 0; i < runs3.length; i += 3) {
      ctx.fillRect(runs3[i], runs3[i + 1], runs3[i + 2], s);
    }
  }

  if (runs4.length > 0) {
    ctx.globalAlpha = Math.min(1, 0.98 * fade + (hitStopActive ? 0.2 : 0));
    ctx.fillStyle = hitStopActive ? '#FFFFFF' : edgeColor;
    for (let i = 0; i < runs4.length; i += 3) {
      ctx.fillRect(runs4[i], runs4[i + 1], runs4[i + 2], s);
    }
  }

  // Leading tip pixel gleam cross-flare (snapped to s-grid)
  const tipX = rx + snap2(Math.cos(leadA) * outerR, s);
  const tipY = ry + snap2(Math.sin(leadA) * outerR, s);
  const gleamSz = clamped > 0.7 ? s : s * 2;
  ctx.globalAlpha = Math.min(1, fade * 1.1);
  ctx.fillStyle = sparkColor;
  ctx.fillRect(tipX - s * 2, tipY - Math.floor(s / 2), s * 4, s);
  ctx.fillRect(tipX - Math.floor(s / 2), tipY - s * 2, s, s * 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(tipX - s, tipY - s, gleamSz, gleamSz);

  // Outward-drifting square pixel sparks + trailing motes along the cutting wake
  const sparkCount = isFinisher ? 8 : 6;
  for (let i = 0; i < sparkCount; i++) {
    const frac = (i + 1) / (sparkCount + 1);
    const sa = leadA + (reverse ? 1 : -1) * span * frac * 0.72;
    const radialDrift = clamped * (5.2 + i * 1.6);
    const sr = outerR + 2 + (i % 2) * 3 + radialDrift;
    const sz = i % 2 === 0 && clamped < 0.72 ? s * 2 : s;
    const sx = rx + snap2(Math.cos(sa) * sr, s);
    const sy = ry + snap2(Math.sin(sa) * sr, s);
    ctx.globalAlpha = Math.min(1, fade * (1 - frac * 0.3));
    ctx.fillStyle = i === 0 ? '#FFFFFF' : sparkColor;
    ctx.fillRect(sx - Math.floor(sz / 2), sy - Math.floor(sz / 2), sz, sz);
    if (i < 3) {
      const tx = rx + snap2(Math.cos(sa - (reverse ? -0.06 : 0.06)) * (sr - s * 1.5), s);
      const ty = ry + snap2(Math.sin(sa - (reverse ? -0.06 : 0.06)) * (sr - s * 1.5), s);
      ctx.globalAlpha = Math.min(1, fade * 0.55);
      ctx.fillStyle = coreColor;
      ctx.fillRect(tx, ty, s, s);
    }
  }

  // Outer stepped finisher shockwave pixel arc
  if (isFinisher) {
    ctx.globalAlpha = 0.72 * fade;
    ctx.fillStyle = sparkColor;
    drawPixelArc(
      ctx,
      rx + Math.cos(midA) * 2,
      ry + Math.sin(midA) * 2,
      outerR + 6 + clamped * 3.5,
      minA,
      maxA,
      s,
      s,
      3,
      2
    );
  }

  ctx.globalAlpha = prevAlpha;
}


/**
 * Draws a tapered stepped pixel beam/ray (used for Solar Beacon sunrays & meteor tails).
 */
function drawPixelSunRay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  innerR: number,
  outerR: number,
  maxHalfThick: number,
  step = 2
): void {
  const s = Math.max(1, Math.round(step));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;
  const samples = Math.max(4, Math.ceil((outerR - innerR) / s));
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const dist = innerR + (outerR - innerR) * t;
    // Peak thickness at t=0.25, taper to tip at t=1.0
    const widthProfile = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
    const halfW = Math.max(0, Math.round((maxHalfThick * widthProfile) / s) * s);
    const px = cx + cos * dist;
    const py = cy + sin * dist;
    for (let w = -halfW; w <= halfW; w += s) {
      const bx = snap2(px + perpX * w, s);
      const by = snap2(py + perpY * w, s);
      ctx.fillRect(bx, by, s, s);
    }
  }
}

export interface TacticalPixelSprites {
  fireballCraterSprite?: HTMLCanvasElement;
  meteorFloorSprite?: HTMLCanvasElement;
  meteorCoreSprite?: HTMLCanvasElement;
  meteorTailSprite?: HTMLCanvasElement;
  coneGlowSprite?: HTMLCanvasElement;
}

export const TACTICAL_PIXEL_ZONE_KINDS = new Set([
  'aegis_dome',
  'solar_beacon',
  'chrono_well',
  'star_rift',
  'arcane_meteor',
  'chain_lightning_arc',
  'sunforged_shockwave',
  'stormbreaker_slam',
  'bastion_counter_cleave',
  'cyclone_break',
  'black_sun_zone',
  'black_sun_burst',
  'galeburst_nova',
  'cinderflare_blast',
  'runebound_blast',
  'chronostar_blast',
  'seraphim_holy_burst',
  'sacred_retribution',
  'bulwark_dash_shockwave',
  'frost_volley_cone',
  'sanctified_pulse_wave',
  'cleric_smite_pulse',
  'fireball_burn',
]);

/**
 * Renders player tactical skills, class ultimates, weapon/armament effects, and spell zones
 * as pure 16-bit 2px-aligned pixel art with zero smooth vector arcs, rotations, or radial blurs.
 */
export function drawTacticalSkillZonePixel(
  ctx: CanvasRenderingContext2D,
  z: FieldZoneState,
  now: number,
  _map?: DungeonMap,
  sprites?: TacticalPixelSprites
): boolean {
  const zx = snap2(z.x, 2);
  const zy = snap2(z.y, 2);

  switch (z.kind) {
    case 'aegis_dome': {
      const rot = now * 0.0012;
      const r = z.radius || 96;
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      drawPixelDisc(ctx, zx, zy, r, 4);

      ctx.fillStyle = 'rgba(147, 197, 253, 0.85)';
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      // Rotating golden-blue hexagonal sanctuary lattice (zero ctx.rotate)
      const hexR = r * 0.86;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.55)';
      drawPixelPolygonOutline(ctx, zx, zy, hexR, 6, rot, 2, 2);

      // 6 crisp shield anchor pips at hexagon vertices
      ctx.fillStyle = '#FEF08A';
      for (let i = 0; i < 6; i++) {
        const ha = rot + (i * Math.PI) / 3;
        const vx = snap2(zx + Math.cos(ha) * hexR, 2);
        const vy = snap2(zy + Math.sin(ha) * hexR, 2);
        ctx.fillRect(vx - 2, vy - 2, 4, 4);
      }

      // Inner counter-rotating bastion ring + shield cross
      ctx.fillStyle = 'rgba(191, 219, 254, 0.65)';
      drawPixelRing(ctx, zx, zy, r * 0.38, 2, 2, 3, 2, Math.floor(-rot * 8));
      const crossR = snap2(r * 0.18, 2);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.fillRect(zx - crossR, zy - 1, crossR * 2, 2);
      ctx.fillRect(zx - 1, zy - crossR, 2, crossR * 2);
      return true;
    }

    case 'solar_beacon': {
      const rot = now * 0.0018;
      const pulse = 0.85 + Math.sin(now * 0.007) * 0.15;
      const r = z.radius || 90;

      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      drawPixelDisc(ctx, zx, zy, r, 4);

      ctx.fillStyle = `rgba(253, 224, 71, ${(0.82 * pulse).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      ctx.fillStyle = 'rgba(254, 249, 195, 0.6)';
      drawPixelRing(ctx, zx, zy, r * 0.62, 2, 2, 4, 2, Math.floor(rot * 10));

      // Rotating 4-point stepped pixel solar cross rays
      ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
      for (let i = 0; i < 4; i++) {
        const ra = rot + (i * Math.PI) / 2;
        drawPixelSunRay(ctx, zx, zy, ra, r * 0.22, r * 0.9, 6, 2);
      }

      // Center sun core emblem
      ctx.fillStyle = '#FEF08A';
      drawPixelDisc(ctx, zx, zy, 6, 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(zx - 2, zy - 2, 4, 4);
      return true;
    }

    case 'chrono_well': {
      const rot = now * 0.0028;
      const r = z.radius || 96;

      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      drawPixelDisc(ctx, zx, zy, r, 4);

      ctx.fillStyle = 'rgba(125, 211, 252, 0.84)';
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      // Counter-rotating cosmic clockwork arcs
      ctx.fillStyle = 'rgba(192, 132, 252, 0.82)';
      drawPixelArc(ctx, zx, zy, r * 0.72, rot, rot + Math.PI * 0.82, 2, 2);
      drawPixelArc(ctx, zx, zy, r * 0.72, rot + Math.PI, rot + Math.PI * 1.82, 2, 2);

      ctx.fillStyle = 'rgba(224, 242, 254, 0.86)';
      drawPixelArc(ctx, zx, zy, r * 0.42, -rot * 1.6, -rot * 1.6 + Math.PI * 1.35, 2, 2);

      // Rotating pixel clock hand & 4 temporal pips
      const handX = zx + Math.cos(rot * 1.4) * (r * 0.34);
      const handY = zy + Math.sin(rot * 1.4) * (r * 0.34);
      ctx.fillStyle = '#E0F2FE';
      drawPixelLine(ctx, zx, zy, handX, handY, 2, 2);
      for (let i = 0; i < 4; i++) {
        const pa = (i * Math.PI) / 2;
        const px = snap2(zx + Math.cos(pa) * (r * 0.9), 2);
        const py = snap2(zy + Math.sin(pa) * (r * 0.9), 2);
        ctx.fillStyle = '#C084FC';
        ctx.fillRect(px - 2, py - 2, 4, 4);
      }
      return true;
    }

    case 'star_rift': {
      const rot = now * 0.003;
      const r = z.radius || 80;

      ctx.fillStyle = 'rgba(126, 34, 206, 0.24)';
      drawPixelDisc(ctx, zx, zy, r, 4);

      ctx.fillStyle = 'rgba(192, 132, 252, 0.9)';
      drawPixelArc(ctx, zx, zy, r * 0.78, rot, rot + Math.PI * 1.45, 2, 2);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.92)';
      drawPixelArc(ctx, zx, zy, r * 0.46, -rot * 1.8, -rot * 1.8 + Math.PI * 1.45, 2, 2);

      // Orbiting pixel star flecks
      for (let i = 0; i < 4; i++) {
        const sa = rot * 1.5 + (i * Math.PI) / 2;
        const sx = snap2(zx + Math.cos(sa) * (r * 0.62), 2);
        const sy = snap2(zy + Math.sin(sa) * (r * 0.62), 2);
        ctx.fillStyle = i % 2 === 0 ? '#F0ABFC' : '#BAE6FD';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(zx - 2, zy - 2, 4, 4);
      return true;
    }

    case 'arcane_meteor': {
      const progress = 1 - Math.max(0, z.ttlMs) / Math.max(1, z.maxTtlMs);
      const r = z.radius || 96;

      if (sprites?.meteorFloorSprite) {
        ctx.save();
        ctx.globalAlpha = 0.45 + progress * 0.55;
        ctx.drawImage(sprites.meteorFloorSprite, zx - r, zy - r, r * 2, r * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(147, 51, 234, ${(0.24 + progress * 0.22).toFixed(3)})`;
        drawPixelDisc(ctx, zx, zy, r, 4);
      }

      // Rotating dashed outer rune pixel ring
      ctx.fillStyle = 'rgba(232, 121, 249, 0.92)';
      drawPixelRing(ctx, zx, zy, r, 2, 2, 5, 3, Math.floor(now * 0.015));

      // Dark pixel impact shadow ellipse growing underneath
      ctx.fillStyle = `rgba(15, 23, 42, ${(0.22 + progress * 0.36).toFixed(3)})`;
      drawPixelEllipse(ctx, zx, zy, Math.max(8, r * 0.32 * progress), Math.max(6, r * 0.18 * progress), 2);

      // Shrinking lock-on pixel ring
      const shrinkR = Math.max(6, r * (1 - progress));
      ctx.fillStyle = 'rgba(186, 230, 253, 0.95)';
      drawPixelRing(ctx, zx, zy, shrinkR, 2, 2);

      // Descending pixel comet & stepped cosmic flame tail
      const dropY = snap2(zy - (1 - progress) * 210, 2);
      const mRad = 10 + Math.round(progress * 14);
      for (let ty = 0; ty < 68; ty += 4) {
        const taper = 1 - ty / 68;
        const halfW = Math.max(2, snap2(mRad * 0.8 * taper, 2));
        ctx.fillStyle =
          ty < 22
            ? 'rgba(232, 121, 249, 0.78)'
            : ty < 46
              ? 'rgba(56, 189, 248, 0.48)'
              : 'rgba(186, 230, 253, 0.22)';
        ctx.fillRect(zx - halfW, dropY - ty - 4, halfW * 2, 4);
      }
      ctx.fillStyle = '#A855F7';
      drawPixelDisc(ctx, zx, dropY, mRad, 2);
      ctx.fillStyle = '#F0ABFC';
      drawPixelDisc(ctx, zx, dropY, Math.max(6, mRad * 0.65), 2);
      ctx.fillStyle = '#FFFFFF';
      drawPixelDisc(ctx, zx, dropY, Math.max(4, mRad * 0.35), 2);
      return true;
    }

    case 'chain_lightning_arc': {
      const alpha = Math.max(0.15, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const coneAngle = z.angle ?? 0;
      const coneRange = z.radius || 340;
      const halfArc = z.coneHalfAngleRad ?? 0.56;
      const minA = coneAngle - halfArc;
      const maxA = coneAngle + halfArc;

      // 1. Stepped pixel cone sector glow
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.2 * alpha).toFixed(3)})`;
      drawPixelConeSector(ctx, zx, zy, coneRange, minA, maxA, 4);
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.18 * alpha).toFixed(3)})`;
      drawPixelConeSector(ctx, zx, zy, coneRange * 0.55, minA, maxA, 4);

      // Cone boundary edge pixel lines & outer arc
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.72 * alpha).toFixed(3)})`;
      drawPixelLine(ctx, zx, zy, zx + Math.cos(minA) * coneRange, zy + Math.sin(minA) * coneRange, 2, 2);
      drawPixelLine(ctx, zx, zy, zx + Math.cos(maxA) * coneRange, zy + Math.sin(maxA) * coneRange, 2, 2);
      drawPixelArc(ctx, zx, zy, coneRange, minA, maxA, 2, 2, 4, 2);

      // 2. 5 animated stepped pixel forked bolts across cone
      for (let f = 0; f < 5; f++) {
        const frac = f / 4 - 0.5;
        const rayA = coneAngle + frac * halfArc * 1.78;
        const rayLen = coneRange * (0.86 + (f % 2) * 0.12);
        drawPixelJaggedBolt(
          ctx,
          zx,
          zy,
          zx + Math.cos(rayA) * rayLen,
          zy + Math.sin(rayA) * rayLen,
          now,
          f + 1,
          12,
          alpha,
          2
        );
      }

      // 3. Direct chain discharge bolts locking onto hit targets
      if (z.chainPoints && z.chainPoints.length >= 2) {
        const originPt = z.chainPoints[0];
        for (let i = 1; i < z.chainPoints.length; i++) {
          const targetPt = z.chainPoints[i];
          drawPixelJaggedBolt(
            ctx,
            originPt.x,
            originPt.y,
            targetPt.x,
            targetPt.y,
            now,
            20 + i * 3,
            13,
            alpha,
            2
          );
          ctx.fillStyle = `rgba(253, 224, 71, ${(0.88 * alpha).toFixed(3)})`;
          drawPixelDisc(ctx, targetPt.x, targetPt.y, 9, 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
          drawPixelDisc(ctx, targetPt.x, targetPt.y, 4, 2);
        }
      }
      return true;
    }

    case 'sunforged_shockwave': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const coneAng = z.angle ?? 0;
      const halfArc = z.coneHalfAngleRad ?? 0.58;
      const r = (z.radius || 118) * (0.45 + 0.55 * progress);

      ctx.fillStyle = `rgba(251, 191, 36, ${(0.26 * alpha).toFixed(3)})`;
      drawPixelConeSector(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 2);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 4, 2);
      return true;
    }

    case 'stormbreaker_slam': {
      const alpha = Math.max(0.14, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const baseR = z.radius || 62;
      const shockR = baseR * (0.48 + 0.52 * progress);

      ctx.fillStyle = `rgba(56, 189, 248, ${(0.26 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, baseR * 0.92, 2);
      ctx.fillStyle = `rgba(15, 23, 42, ${(0.48 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, baseR * 0.42, 2);

      ctx.fillStyle = `rgba(125, 211, 252, ${(0.95 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, shockR, 4, 2);

      ctx.fillStyle = `rgba(253, 224, 71, ${(0.92 * alpha).toFixed(3)})`;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + 0.2;
        const x1 = zx + Math.cos(a) * 8;
        const y1 = zy + Math.sin(a) * 8;
        const x2 = zx + Math.cos(a + 0.14) * (baseR * 0.55);
        const y2 = zy + Math.sin(a + 0.14) * (baseR * 0.55);
        const x3 = zx + Math.cos(a - 0.08) * (baseR * 0.9);
        const y3 = zy + Math.sin(a - 0.08) * (baseR * 0.9);
        drawPixelLine(ctx, x1, y1, x2, y2, 2, 2);
        drawPixelLine(ctx, x2, y2, x3, y3, 2, 2);
      }
      return true;
    }

    case 'bastion_counter_cleave': {
      const alpha = Math.max(0.14, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const coneAng = z.angle ?? 0;
      const halfArc = z.coneHalfAngleRad ?? 1.05;
      const maxR = z.radius || 116;
      const r = maxR * (0.42 + 0.58 * progress);

      ctx.fillStyle = `rgba(245, 158, 11, ${(0.3 * alpha).toFixed(3)})`;
      drawPixelConeSector(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 2);

      ctx.fillStyle = `rgba(254, 249, 195, ${(0.62 * alpha).toFixed(3)})`;
      for (let ray = -2; ray <= 2; ray++) {
        const ra = coneAng + (ray / 2) * (halfArc * 0.85);
        drawPixelLine(
          ctx,
          zx + Math.cos(ra) * 14,
          zy + Math.sin(ra) * 14,
          zx + Math.cos(ra) * (r * 0.96),
          zy + Math.sin(ra) * (r * 0.96),
          2,
          2
        );
      }

      ctx.fillStyle = `rgba(251, 191, 36, ${(0.88 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r * 0.92, coneAng - halfArc, coneAng + halfArc, 6, 2);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.98 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 4, 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r * 0.72, coneAng - halfArc * 0.85, coneAng + halfArc * 0.85, 2, 2);
      return true;
    }

    case 'cyclone_break': {
      const alpha = Math.max(0.22, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const r = z.radius || 132;
      const spin = now * 0.015;

      ctx.fillStyle = `rgba(14, 116, 144, ${(0.2 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = `rgba(52, 211, 153, ${(0.14 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r * 0.62, 4);

      ctx.fillStyle = `rgba(56, 189, 248, ${(0.82 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2, 5, 3, Math.floor(spin * 8));

      // 6 stepped inward-spiraling gale blades
      for (let arm = 0; arm < 6; arm++) {
        const baseA = spin + (arm * Math.PI) / 3;
        ctx.fillStyle =
          arm % 2 === 0
            ? `rgba(110, 231, 183, ${(0.92 * alpha).toFixed(3)})`
            : `rgba(56, 189, 248, ${(0.88 * alpha).toFixed(3)})`;
        const thick = arm % 2 === 0 ? 4 : 2;
        let prevX = zx + Math.cos(baseA) * (r * 0.96);
        let prevY = zy + Math.sin(baseA) * (r * 0.96);
        for (let stepIdx = 1; stepIdx <= 10; stepIdx++) {
          const t = stepIdx / 10;
          const rStep = r * (0.96 - t * 0.88);
          const aStep = baseA + t * 2.35;
          const sx = zx + Math.cos(aStep) * rStep;
          const sy = zy + Math.sin(aStep) * rStep;
          drawPixelLine(ctx, prevX, prevY, sx, sy, thick, 2);
          prevX = sx;
          prevY = sy;
        }
      }

      ctx.fillStyle = `rgba(236, 253, 245, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r * 0.24, -spin * 1.4, -spin * 1.4 + Math.PI * 1.4, 2, 2);
      ctx.fillStyle = `rgba(167, 243, 208, ${(0.72 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, 12, 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, 4, 2);
      return true;
    }

    case 'black_sun_zone': {
      const alpha = Math.max(0.2, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = z.radius || 115;
      const spin = now * 0.005;

      ctx.fillStyle = `rgba(30, 27, 75, ${(0.44 * alpha + 0.16).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);

      ctx.fillStyle = `rgba(251, 191, 36, ${(0.9 * alpha + 0.1).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      for (let f = 0; f < 4; f++) {
        const fa = spin + (f * Math.PI) / 2;
        ctx.fillStyle = f % 2 === 0 ? 'rgba(253, 224, 71, 0.88)' : 'rgba(192, 132, 252, 0.88)';
        drawPixelArc(ctx, zx, zy, r * 0.86, fa, fa + 0.72, 2, 2);
      }

      const collapseR = Math.max(16, r * (1 - progress));
      ctx.fillStyle = 'rgba(192, 132, 252, 0.94)';
      drawPixelRing(ctx, zx, zy, collapseR, 2, 2, 4, 2, Math.floor(spin * 12));

      ctx.fillStyle = '#09090B';
      drawPixelDisc(ctx, zx, zy, 20, 2);
      ctx.fillStyle = '#FACC15';
      drawPixelRing(ctx, zx, zy, 20, 2, 2);
      return true;
    }

    case 'black_sun_burst': {
      const alpha = Math.max(0.14, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 115) * (0.42 + 0.58 * progress);

      ctx.fillStyle = `rgba(124, 58, 237, ${(0.36 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.96 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 4, 2);
      ctx.fillStyle = `rgba(233, 213, 255, ${(0.9 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.65, 2, 2);

      // Stepped pixel eclipse beam column & arrow embedded at impact
      const beamHalfW = Math.max(6, snap2((z.radius || 115) * 0.22 * alpha, 2));
      ctx.fillStyle = `rgba(233, 213, 255, ${(0.52 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - beamHalfW, zy - 200, beamHalfW * 2, 200);
      const innerHalf = Math.max(2, snap2(beamHalfW * 0.45, 2));
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.8 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - innerHalf, zy - 200, innerHalf * 2, 200);

      // Crisp stepped pixel arrowhead at zy
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * alpha).toFixed(3)})`;
      for (let row = 0; row < 28; row += 2) {
        const w = Math.max(2, snap2((row / 28) * 14, 2));
        ctx.fillRect(zx - w, zy + 10 - row, w * 2, 2);
      }
      return true;
    }

    case 'galeburst_nova': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 88) * (0.35 + 0.65 * progress);

      ctx.fillStyle = `rgba(52, 211, 153, ${(0.24 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(110, 231, 183, ${(0.95 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);
      ctx.fillStyle = `rgba(186, 230, 253, ${(0.85 * alpha).toFixed(3)})`;
      for (let i = 0; i < 4; i++) {
        const a = progress * 2.5 + (i * Math.PI) / 2;
        drawPixelArc(ctx, zx, zy, r * 0.68, a, a + 0.9, 2, 2);
      }
      return true;
    }

    case 'cinderflare_blast': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 64) * (0.38 + 0.62 * progress);

      ctx.fillStyle = `rgba(234, 88, 12, ${(0.32 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.96 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);
      ctx.fillStyle = `rgba(249, 115, 22, ${(0.88 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.68, 2, 2);

      // 6 radiating pixel flame tongues
      for (let f = 0; f < 6; f++) {
        const fa = (z.angle ?? 0) + (f * Math.PI) / 3 + progress * 0.45;
        const fx = snap2(zx + Math.cos(fa) * (r * 0.72), 2);
        const fy = snap2(zy + Math.sin(fa) * (r * 0.72), 2);
        ctx.fillStyle = f % 2 === 0 ? `rgba(253, 224, 71, ${(0.95 * alpha).toFixed(3)})` : `rgba(239, 68, 68, ${(0.9 * alpha).toFixed(3)})`;
        ctx.fillRect(fx - 2, fy - 2, 4, 4);
      }

      ctx.fillStyle = `rgba(239, 68, 68, ${(0.52 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r * 0.42, 2);
      if (alpha > 0.45) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * alpha).toFixed(3)})`;
        drawPixelDisc(ctx, zx, zy, Math.max(4, r * 0.18), 2);
      }
      return true;
    }

    case 'runebound_blast': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 42) * (0.36 + 0.64 * progress);

      ctx.fillStyle = `rgba(99, 102, 241, ${(0.28 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(192, 132, 252, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.9 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.56, 2, 2, 3, 2);

      // 6 hexagonal crystal rune sparks snapping outward
      for (let k = 0; k < 6; k++) {
        const ka = (z.angle ?? 0) + (k * Math.PI) / 3;
        const kx = snap2(zx + Math.cos(ka) * (r * 0.78), 2);
        const ky = snap2(zy + Math.sin(ka) * (r * 0.78), 2);
        ctx.fillStyle = k % 2 === 0 ? `rgba(186, 230, 253, ${(0.95 * alpha).toFixed(3)})` : `rgba(216, 180, 254, ${(0.92 * alpha).toFixed(3)})`;
        ctx.fillRect(kx - 2, ky - 2, 4, 4);
      }
      if (alpha > 0.45) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * alpha).toFixed(3)})`;
        ctx.fillRect(zx - 2, zy - 2, 4, 4);
      }
      return true;
    }

    case 'chronostar_blast': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 48) * (0.35 + 0.65 * progress);
      const rot = (z.angle ?? 0) + progress * 2.2;

      ctx.fillStyle = `rgba(56, 189, 248, ${(0.24 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      // Golden astrolabe dashed clock-ring
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.96 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2, 4, 2, Math.floor(now * 0.02));
      // Inner cyan temporal ring
      ctx.fillStyle = `rgba(103, 232, 249, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.6, 2, 2);

      // 4 cardinal astrolabe starburst rays
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.92 * alpha).toFixed(3)})`;
      for (let ray = 0; ray < 4; ray++) {
        const ra = rot + (ray * Math.PI) / 2;
        drawPixelLine(
          ctx,
          zx + Math.cos(ra) * 4,
          zy + Math.sin(ra) * 4,
          zx + Math.cos(ra) * (r * 0.85),
          zy + Math.sin(ra) * (r * 0.85),
          2,
          2
        );
      }
      if (alpha > 0.4) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * alpha).toFixed(3)})`;
        drawPixelDisc(ctx, zx, zy, Math.max(4, r * 0.16), 2);
      }
      return true;
    }

    case 'seraphim_holy_burst': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = z.radius || 110;
      const spin = now * 0.005;

      ctx.fillStyle = `rgba(250, 204, 21, ${(0.24 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.96 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * (0.52 + 0.48 * progress), 4, 2);

      // 8 rotating white stepped pixel sunburst rays
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.85 * alpha).toFixed(3)})`;
      for (let ray = 0; ray < 8; ray++) {
        const ra = spin + (ray * Math.PI) / 4;
        drawPixelLine(
          ctx,
          zx + Math.cos(ra) * 10,
          zy + Math.sin(ra) * 10,
          zx + Math.cos(ra) * (r * 0.72),
          zy + Math.sin(ra) * (r * 0.72),
          2,
          2
        );
      }

      const beamHalfW = Math.max(6, snap2(r * 0.25 * alpha, 2));
      ctx.fillStyle = `rgba(254, 249, 195, ${(0.48 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - beamHalfW, zy - 196, beamHalfW * 2, 196);
      const coreHalf = Math.max(2, snap2(beamHalfW * 0.42, 2));
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.76 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - coreHalf, zy - 196, coreHalf * 2, 196);

      ctx.fillStyle = `rgba(245, 158, 11, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.56, 2, 2);
      return true;
    }

    case 'sacred_retribution': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 145) * (0.25 + 0.75 * progress);

      ctx.fillStyle = `rgba(253, 224, 71, ${(0.18 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 4, 2);
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.84 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.65, 2, 2);
      return true;
    }

    case 'bulwark_dash_shockwave': {
      const alpha = Math.max(0.14, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const bashR = (z.radius || 84) * (0.38 + 0.62 * progress);
      const shieldR = (z.width || 170) * (0.3 + 0.7 * progress);
      const aim = z.angle ?? 0;

      ctx.fillStyle = `rgba(147, 197, 253, ${(0.78 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, shieldR, 2, 2, 4, 3);

      ctx.fillStyle = `rgba(245, 158, 11, ${(0.2 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, bashR, 2);
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.95 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, bashR, 4, 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, bashR * 0.78, aim - 0.9, aim + 0.9, 4, 2);
      return true;
    }

    case 'frost_volley_cone': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const coneAng = z.angle ?? 0;
      const halfArc = z.coneHalfAngleRad ?? 0.34;
      const r = (z.radius || 190) * (0.45 + 0.55 * progress);

      ctx.fillStyle = `rgba(56, 189, 248, ${(0.2 * alpha).toFixed(3)})`;
      drawPixelConeSector(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 2);

      // 5 crystalline frost pixel ray streaks
      for (let k = -2; k <= 2; k++) {
        const ka = coneAng + k * 0.14;
        const tx = zx + Math.cos(ka) * r;
        const ty = zy + Math.sin(ka) * r;
        ctx.fillStyle = `rgba(224, 242, 254, ${(0.9 * alpha).toFixed(3)})`;
        drawPixelLine(ctx, zx + Math.cos(ka) * 16, zy + Math.sin(ka) * 16, tx, ty, 2, 2);
        // Crystalline tip pixel diamond
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(snap2(tx, 2) - 2, snap2(ty, 2) - 2, 4, 4);
      }

      ctx.fillStyle = `rgba(186, 230, 253, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelArc(ctx, zx, zy, r, coneAng - halfArc, coneAng + halfArc, 2, 2);
      return true;
    }

    case 'sanctified_pulse_wave': {
      const alpha = Math.max(0.14, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const healR = (z.radius || 210) * (0.32 + 0.68 * progress);
      const smiteR = (z.width || 135) * (0.35 + 0.65 * progress);
      const spin = now * 0.004;

      // Outer emerald healing wave
      ctx.fillStyle = `rgba(52, 211, 153, ${(0.13 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, healR, 4);
      ctx.fillStyle = `rgba(52, 211, 153, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, healR, 2, 2);

      // Inner golden smite wave
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.22 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, smiteR, 4);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.96 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, smiteR, 4, 2);

      // 8 rotating pixel sunburst spokes
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 * alpha).toFixed(3)})`;
      for (let s = 0; s < 8; s++) {
        const sa = spin + (s * Math.PI) / 4;
        drawPixelLine(
          ctx,
          zx + Math.cos(sa) * 14,
          zy + Math.sin(sa) * 14,
          zx + Math.cos(sa) * (smiteR * 0.92),
          zy + Math.sin(sa) * (smiteR * 0.92),
          2,
          2
        );
      }
      return true;
    }

    case 'cleric_smite_pulse': {
      const alpha = Math.max(0.12, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const r = (z.radius || 62) * (0.38 + 0.62 * progress);

      ctx.fillStyle = `rgba(250, 204, 21, ${(0.22 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);
      ctx.fillStyle = `rgba(254, 249, 195, ${(0.9 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.58, 2, 2, 3, 2, Math.floor(now * 0.015));

      const crossArm = Math.max(8, snap2(r * 0.62, 2));
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.92 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - crossArm, zy - 2, crossArm * 2, 4);
      ctx.fillRect(zx - 2, zy - crossArm, 4, crossArm * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * alpha).toFixed(3)})`;
      ctx.fillRect(zx - 4, zy - 2, 8, 4);
      ctx.fillRect(zx - 2, zy - 4, 4, 8);
      return true;
    }

    case 'fireball_burn': {
      const lifeRatio = Math.max(0, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const fadeOut = lifeRatio < 0.25 ? lifeRatio / 0.25 : 1;
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.012);
      const r = z.radius || 76;

      if (sprites?.fireballCraterSprite) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, fadeOut * pulse));
        ctx.drawImage(sprites.fireballCraterSprite, zx - r, zy - r, r * 2, r * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(220, 38, 38, ${(0.28 * fadeOut * pulse).toFixed(3)})`;
        drawPixelDisc(ctx, zx, zy, r, 4);
      }

      // Stepped magma fissure cracks
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.62 * fadeOut * pulse).toFixed(3)})`;
      for (let c = 0; c < 6; c++) {
        const baseA = (c * Math.PI) / 3 + 0.25;
        const bend = Math.sin(c * 2.3) * 0.22;
        const mx = zx + Math.cos(baseA + bend) * (r * 0.45);
        const my = zy + Math.sin(baseA + bend) * (r * 0.45);
        const ex = zx + Math.cos(baseA - bend * 0.6) * (r * 0.84);
        const ey = zy + Math.sin(baseA - bend * 0.6) * (r * 0.84);
        drawPixelLine(ctx, zx, zy, mx, my, 2, 2);
        drawPixelLine(ctx, mx, my, ex, ey, 2, 2);
      }

      ctx.fillStyle = `rgba(249, 115, 22, ${(0.78 * fadeOut * pulse).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.96, 2, 2, 4, 3);
      return true;
    }

    case 'acid_pool': {
      const alpha = Math.max(0.18, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const r = z.radius || 34;
      const pulse = Math.sin(now * 0.008 + z.x * 0.05) * 2;

      ctx.fillStyle = `rgba(21, 128, 61, ${(0.38 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(132, 204, 22, ${(0.3 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, Math.max(8, r * 0.62 + pulse * 0.5), 2);
      ctx.fillStyle = `rgba(163, 230, 53, ${(0.9 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      ctx.fillStyle = `rgba(217, 249, 157, ${(0.82 * alpha).toFixed(3)})`;
      for (let b = 0; b < 4; b++) {
        const ba = b * 1.57 + now * 0.002;
        const bx = snap2(zx + Math.cos(ba) * (r * 0.48), 2);
        const by = snap2(zy + Math.sin(ba) * (r * 0.48), 2);
        const sz = Math.abs(Math.sin(now * 0.006 + b)) > 0.5 ? 4 : 2;
        ctx.fillRect(bx - sz / 2, by - sz / 2, sz, sz);
      }
      return true;
    }

    case 'seismic_ring': {
      const alpha = Math.max(0.16, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - Math.max(0, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const maxR = z.radius || 76;
      const r = maxR * (0.28 + 0.72 * progress);

      ctx.fillStyle = `rgba(217, 119, 6, ${(0.22 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, maxR, 4);
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 4, 2);
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.62 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, maxR, 2, 2, 3, 3);

      ctx.fillStyle = `rgba(254, 240, 138, ${(0.86 * alpha).toFixed(3)})`;
      for (let f = 0; f < 6; f++) {
        const fa = (f * Math.PI) / 3 + 0.35;
        const x1 = zx + Math.cos(fa) * 8;
        const y1 = zy + Math.sin(fa) * 8;
        const x2 = zx + Math.cos(fa + 0.16) * (r * 0.56);
        const y2 = zy + Math.sin(fa + 0.16) * (r * 0.56);
        const x3 = zx + Math.cos(fa - 0.1) * (r * 0.92);
        const y3 = zy + Math.sin(fa - 0.1) * (r * 0.92);
        drawPixelLine(ctx, x1, y1, x2, y2, 2, 2);
        drawPixelLine(ctx, x2, y2, x3, y3, 2, 2);
      }
      return true;
    }

    case 'void_sigil': {
      const alpha = Math.max(0.2, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - Math.max(0, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const r = z.radius || 44;
      const spin = now * 0.0045;

      ctx.fillStyle = `rgba(107, 33, 168, ${(0.32 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 2);
      ctx.fillStyle = `rgba(217, 70, 239, ${(0.94 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);

      const innerR = Math.max(6, r * (1 - progress * 0.78));
      ctx.fillStyle = `rgba(244, 63, 94, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, innerR, 2, 2, 3, 2, Math.floor(spin * 8));

      ctx.fillStyle = `rgba(240, 171, 252, ${(0.88 * alpha).toFixed(3)})`;
      for (let g = 0; g < 4; g++) {
        const ga = spin + (g * Math.PI) / 2;
        drawPixelLine(
          ctx,
          zx + Math.cos(ga) * (r * 0.25),
          zy + Math.sin(ga) * (r * 0.25),
          zx + Math.cos(ga) * (r * 0.85),
          zy + Math.sin(ga) * (r * 0.85),
          2,
          2
        );
      }
      return true;
    }

    default:
      return false;
  }
}

/**
 * Renders the Arcanist Disintegration channel beam in pure 2px pixel-art style
 * without canvas rotation or smooth anti-aliased ribbons.
 */
export function drawDisintegrationBeamPixel(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  angle: number,
  finalLen: number,
  beamWidth: number,
  warmingUp: boolean,
  now: number
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;
  const widthScale = warmingUp ? 0.34 : 1.0 + Math.sin(now * 0.03) * 0.09;
  const outerW = Math.max(6, snap2(beamWidth * widthScale, 2));
  const midW = Math.max(4, snap2(outerW * 0.54, 2));
  const coreW = Math.max(4, snap2(outerW * 0.24, 2));

  const startX = hx + cos * 8;
  const startY = hy + sin * 8;
  const endX = hx + cos * finalLen;
  const endY = hy + sin * finalLen;

  // 1. Casting muzzle focal pixel cross-ring
  const muzzleX = hx + cos * 10;
  const muzzleY = hy + sin * 10;
  const muzzleHalf = warmingUp ? 10 : 18;
  ctx.fillStyle = warmingUp ? 'rgba(232, 121, 249, 0.78)' : 'rgba(56, 189, 248, 0.92)';
  drawPixelLine(
    ctx,
    muzzleX - perpX * muzzleHalf,
    muzzleY - perpY * muzzleHalf,
    muzzleX + perpX * muzzleHalf,
    muzzleY + perpY * muzzleHalf,
    4,
    2
  );
  drawPixelRing(ctx, muzzleX, muzzleY, warmingUp ? 8 : 12, 2, 2);

  // 2. Stepped pixel plasma beam bands (zero-overlap scanlines: violet outer -> magenta mid -> white core)
  ctx.fillStyle = warmingUp ? 'rgba(192, 132, 252, 0.38)' : 'rgba(147, 51, 234, 0.44)';
  drawPixelOrientedRect(ctx, startX, startY, endX, endY, outerW * 0.5, 2);

  ctx.fillStyle = warmingUp ? 'rgba(232, 121, 249, 0.6)' : 'rgba(217, 70, 239, 0.8)';
  drawPixelOrientedRect(ctx, startX, startY, endX, endY, midW * 0.5, 2);

  ctx.fillStyle = '#FFFFFF';
  drawPixelOrientedRect(ctx, startX, startY, endX, endY, coreW * 0.5, 2);

  // 3. Dual braided pixel energy nodes & moving pulse ribs
  if (!warmingUp) {
    const amp = outerW * 0.38;
    for (let strand = 0; strand < 2; strand++) {
      const phaseShift = strand * Math.PI;
      ctx.fillStyle = strand === 0 ? 'rgba(56, 189, 248, 0.95)' : 'rgba(240, 171, 252, 0.95)';
      let prevPx = 0;
      let prevPy = 0;
      for (let rx = 10; rx <= finalLen; rx += 12) {
        const ry = Math.sin(rx * 0.08 - now * 0.022 + phaseShift) * amp;
        const px = hx + cos * rx + perpX * ry;
        const py = hy + sin * rx + perpY * ry;
        if (rx > 10) {
          drawPixelLine(ctx, prevPx, prevPy, px, py, 2, 2);
        }
        prevPx = px;
        prevPy = py;
      }
    }

    ctx.fillStyle = 'rgba(186, 230, 253, 0.9)';
    const ringOffset = (now * 0.35) % 52;
    const ribHalf = outerW * 0.46;
    for (let rx = 20 + ringOffset; rx < finalLen - 10; rx += 52) {
      const cxBeam = hx + cos * rx;
      const cyBeam = hy + sin * rx;
      drawPixelLine(
        ctx,
        cxBeam - perpX * ribHalf,
        cyBeam - perpY * ribHalf,
        cxBeam + perpX * ribHalf,
        cyBeam + perpY * ribHalf,
        2,
        2
      );
    }
  }

  // 4. Stepped pixel terminus dispersion flare
  ctx.fillStyle = 'rgba(232, 121, 249, 0.78)';
  drawPixelDisc(ctx, endX, endY, Math.max(8, outerW * 0.48), 2);
  ctx.fillStyle = '#38BDF8';
  drawPixelDisc(ctx, endX, endY, Math.max(5, outerW * 0.28), 2);
  ctx.fillStyle = '#FFFFFF';
  drawPixelDisc(ctx, endX, endY, Math.max(3, coreW * 0.9), 2);
}

/**
 * Renders the Cleric passive healing pulse wave in pure 2px pixel art.
 */
export function drawClericPulseWavePixel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  alpha: number
): void {
  const zx = snap2(x, 2);
  const zy = snap2(y, 2);
  ctx.fillStyle = `rgba(34, 197, 94, ${(alpha * 0.14).toFixed(3)})`;
  drawPixelDisc(ctx, zx, zy, radius, 4);
  ctx.fillStyle = `rgba(34, 197, 94, ${(alpha * 0.78).toFixed(3)})`;
  drawPixelRing(ctx, zx, zy, radius, alpha > 0.45 ? 4 : 2, 2);
}

/**
 * Renders the back layer of the Vanguard Crimson Frenzy Dragon Ball ki aura:
 * a towering, upward-surging 2px pixel-art energy mantle enveloping the entire body
 * from boots to above the helmet with jagged flaring ki spikes and zero floor puddles.
 */
export function drawCrimsonFrenzyAuraPixel(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  now: number
): void {
  const s = 2;
  const zx = snap2(hx, s);
  const zy = snap2(hy, s);
  // Quantized ~18fps pixel animation frame for punchy anime/arcade ki surge
  const frameTick = Math.floor(now / 55);
  const qTime = frameTick * 0.55;
  const pulse = 0.94 + 0.08 * Math.sin(frameTick * 0.9);

  ctx.save();

  // Subtle ki air-pressure shockwave ring right around the boots (broken pixel rim, no burning floor puddle)
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#F87171';
  drawPixelEllipseRing(ctx, zx, zy + 10, Math.round(22 * pulse), 8, 0, 2, 2);

  // 1. Towering Dragon Ball Teardrop-Flame Ki Mantle surrounding the entire character silhouette
  // Spans vertically from boots (zy + 12) up past helmet/plume (zy - 42)
  const botY = zy + 12;
  const topY = zy - 42;
  const totalH = botY - topY;

  for (let ry = botY - s; ry >= topY; ry -= s) {
    const hNorm = (botY - ry) / totalH; // 0 = feet, 0.35 = torso/shoulders, 1.0 = crown tip

    // Teardrop envelope: hugs ankles, swells widest around waist/torso/head, tapers to blazing spire
    const baseProfile =
      hNorm < 0.22
        ? 0.62 + (hNorm / 0.22) * 0.38
        : hNorm < 0.56
          ? 1.0 - ((hNorm - 0.22) / 0.34) * 0.14
          : Math.max(0.08, 0.86 * Math.pow(1 - (hNorm - 0.56) / 0.44, 0.82));

    const crownJitter =
      hNorm > 0.68
        ? Math.sin(hNorm * 22 - qTime * 3.8) * 3 + Math.cos(qTime * 2.7 + hNorm * 14) * 2
        : 0;
    const rippleL = snap2(
      Math.sin(hNorm * 10 - qTime * 2.8 + 0.4) * 3 + Math.sin(hNorm * 19 - qTime * 4.4) * 2 + crownJitter,
      s
    );
    const rippleR = snap2(
      Math.sin(hNorm * 10 - qTime * 2.8 + 2.5) * 3 + Math.cos(hNorm * 18 - qTime * 4.2) * 2 - crownJitter,
      s
    );

    const maxBodyHalfW = 20 * pulse;
    const rawHalf = Math.max(2, snap2(maxBodyHalfW * baseProfile, s));
    const leftW = Math.max(2, rawHalf + Math.max(-4, Math.min(6, rippleL)));
    const rightW = Math.max(2, rawHalf + Math.max(-4, Math.min(6, rippleR)));

    // Checkerboard-dither fade at topmost flame tip
    const rowIdx = Math.round((botY - ry) / s);
    if (hNorm > 0.86 && (rowIdx & 1) === 1) {
      continue;
    }

    // Outer crimson ki aura silhouette
    ctx.globalAlpha = hNorm > 0.78 ? 0.56 : 0.74;
    ctx.fillStyle = hNorm > 0.72 ? '#EF4444' : '#DC2626';
    ctx.fillRect(zx - leftW, ry, leftW + rightW, s);

    // Mid bright scarlet-crimson ki glow band hugging body silhouette
    const midLeft = leftW - 4;
    const midRight = rightW - 4;
    if (midLeft + midRight >= 4 && hNorm >= 0.06 && hNorm <= 0.84) {
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = '#F87171';
      ctx.fillRect(zx - midLeft, ry, midLeft + midRight, s);
    }

    // Hot white-gold inner ki rim outlining torso/head
    const coreLeft = leftW - 8;
    const coreRight = rightW - 8;
    if (coreLeft + coreRight >= 4 && hNorm >= 0.14 && hNorm <= 0.68) {
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = hNorm > 0.48 ? '#FEF08A' : '#FCA5A5';
      ctx.fillRect(zx - coreLeft, ry, coreLeft + coreRight, s);
    }
  }

  // 2. Jagged Upward-Blasting Dragon Ball Ki Spires along left/right flanks & crown
  const spireXOffsets = [-18, -14, -8, 0, 8, 14, 18];
  for (let i = 0; i < spireXOffsets.length; i++) {
    const phase = (frameTick * 0.24 + i * 0.43) % 1.0;
    const sx = zx + spireXOffsets[i] + snap2(Math.sin(qTime * 1.6 + i * 2.1) * 2, s);
    const baseAtFlank = zy + 6 - snap2(Math.abs(spireXOffsets[i]) * 0.5 + phase * 18, s);
    const spireH = snap2(12 + (1 - Math.abs(spireXOffsets[i]) / 24) * 10 + (i % 2) * 4, s);

    for (let row = 0; row < spireH; row += s) {
      const t = row / spireH;
      const w = t < 0.45 ? 6 : 2;
      const py = baseAtFlank - row;
      if (py < zy - 46 || py > zy + 10) continue;
      ctx.globalAlpha = Math.max(0.22, (1 - t * 0.72) * 0.86);
      ctx.fillStyle = t < 0.35 ? '#EF4444' : t < 0.72 ? '#FCA5A5' : '#FEF08A';
      ctx.fillRect(sx - (w === 6 ? 2 : 0), py, w, s);
    }
  }

  // 3. Fast upward-rising vertical ki energy streaks behind shoulders/head
  for (let k = 0; k < 6; k++) {
    const cycle = (frameTick * 0.16 + k * 0.19) % 1.0;
    const side = k % 2 === 0 ? -1 : 1;
    const kx = zx + side * (10 + (k % 3) * 4);
    const ky = zy + 8 - snap2(cycle * 44, s);
    const len = k % 3 === 0 ? 10 : 6;
    ctx.globalAlpha = Math.max(0.2, Math.sin(cycle * Math.PI) * 0.9);
    ctx.fillStyle = k % 2 === 0 ? '#FEF08A' : '#FCA5A5';
    ctx.fillRect(kx, ky - len, s, len);
  }

  ctx.restore();
}

/**
 * Renders the foreground wrap-around layer of the Vanguard Crimson Frenzy Dragon Ball ki aura
 * AFTER drawHeroSprite, enveloping the hero's outer silhouette with rising ki streaks,
 * translucent edge flames, and electric static sparks so the character stands INSIDE the aura.
 */
export function drawCrimsonFrenzyAuraForegroundPixel(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  now: number
): void {
  const s = 2;
  const zx = snap2(hx, s);
  const zy = snap2(hy, s);
  const frameTick = Math.floor(now / 55);
  const qTime = frameTick * 0.55;

  ctx.save();

  // 1. Translucent ki flame wisps curling across the lower body & side edges of the hero
  const sideFlames = [
    { ox: -12, oy: 6, h: 16, phase: 0.0 },
    { ox: 10, oy: 6, h: 16, phase: 1.7 },
    { ox: -10, oy: -4, h: 14, phase: 3.1 },
    { ox: 8, oy: -4, h: 14, phase: 4.5 },
  ];
  for (const sf of sideFlames) {
    const sway = snap2(Math.sin(qTime * 2.1 + sf.phase) * 2, s);
    for (let r = 0; r < sf.h; r += s) {
      const t = r / sf.h;
      const w = t < 0.5 ? 4 : 2;
      ctx.globalAlpha = (1 - t * 0.65) * 0.48;
      ctx.fillStyle = t < 0.4 ? '#EF4444' : '#FCA5A5';
      ctx.fillRect(zx + sf.ox + sway, zy + sf.oy - r, w, s);
    }
  }

  // 2. Crisp fast-rising 2px Dragon Ball power-up speed streaks in front of shoulders/torso rim
  for (let i = 0; i < 6; i++) {
    const et = (frameTick * 0.18 + i * 0.23) % 1.0;
    const xSlot = [-14, -8, -4, 4, 8, 14][i];
    const sx = zx + xSlot;
    const sy = zy + 10 - snap2(et * 42, s);
    const streakH = i % 2 === 0 ? 8 : 6;
    ctx.globalAlpha = Math.max(0.15, Math.sin(et * Math.PI) * 0.78);
    ctx.fillStyle = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FEF08A' : '#FCA5A5';
    ctx.fillRect(sx, sy - streakH, s, streakH);
  }

  // 3. Electric pixel ki crackle pips snapping around body silhouette
  for (let c = 0; c < 5; c++) {
    const stepIdx = (frameTick + c * 3) % 10;
    if (stepIdx > 6) continue; // flicker on/off crisply
    const angle = c * 1.25 + qTime * 0.9;
    const rx = zx + snap2(Math.cos(angle) * 14, s);
    const ry = zy - 8 + snap2(Math.sin(angle) * 18, s);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = c % 2 === 0 ? '#FFFFFF' : '#FEF08A';
    ctx.fillRect(rx, ry, s, s);
    if (c % 2 === 0) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(rx - 2, ry, s, s);
      ctx.fillRect(rx + 2, ry, s, s);
    }
  }

  ctx.restore();
}


