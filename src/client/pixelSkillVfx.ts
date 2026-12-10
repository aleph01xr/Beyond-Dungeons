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

export function drawDetailedCelestialArrowPixel(
  ctx: CanvasRenderingContext2D,
  zx: number,
  ay: number,
  alpha: number,
  frame: number,
  opts: {
    isDescending: boolean;
    wingSpread: number;
    ghostPass: boolean;
    ghostColor?: string;
  }
): void {
  const { isDescending, wingSpread, ghostPass, ghostColor } = opts;

  if (ghostPass) {
    ctx.fillStyle = ghostColor || 'rgba(168, 85, 247, 0.42)';
    // Stepped motion-afterimage silhouette
    ctx.fillRect(zx - 12, ay - 60, 6, 12);
    ctx.fillRect(zx + 6, ay - 60, 6, 12);
    ctx.fillRect(zx - 4, ay - 64, 8, 48);
    ctx.fillRect(zx - 12 - wingSpread, ay - 20, 24 + wingSpread * 2, 4);
    ctx.fillRect(zx - 10, ay - 14, 20, 12);
    ctx.fillRect(zx - 6, ay - 2, 12, 8);
    ctx.fillRect(zx - 2, ay + 6, 4, 6);
    return;
  }

  const a = Math.max(0.12, Math.min(1, alpha));
  const c = (r: number, g: number, b: number, mul: number = 1) =>
    `rgba(${r}, ${g}, ${b}, ${(a * mul).toFixed(3)})`;

  // 0. Descending aerodynamic wake & Mach V-chevrons trailing behind arrow
  if (isDescending) {
    for (let t = 0; t < 6; t++) {
      const ty = ay - 68 - t * 8;
      const halfW = Math.max(2, snap2(8 - t, 2));
      ctx.fillStyle = t < 2 ? c(255, 255, 255, 0.85) : t < 4 ? c(253, 224, 71, 0.65) : c(192, 132, 252, 0.42);
      ctx.fillRect(zx - halfW, ty, halfW * 2, 6);
    }
    // Swept Mach V-chevrons flaring outward from arrowhead & crossguard
    const chevSpread = 16 + (frame % 3) * 4;
    ctx.fillStyle = c(255, 255, 255, 0.88);
    drawPixelLine(ctx, zx, ay + 12, zx - chevSpread, ay - 10 - (frame % 2) * 4, 2, 2);
    drawPixelLine(ctx, zx, ay + 12, zx + chevSpread, ay - 10 - (frame % 2) * 4, 2, 2);
    ctx.fillStyle = c(192, 132, 252, 0.72);
    drawPixelLine(ctx, zx - 10, ay - 18, zx - chevSpread - 8, ay - 40, 2, 2);
    drawPixelLine(ctx, zx + 10, ay - 18, zx + chevSpread + 8, ay - 40, 2, 2);

    // Alternating left/right supersonic wind-shear pixels
    ctx.fillStyle = c(253, 224, 71, 0.78);
    ctx.fillRect(zx - 18 - (frame % 2) * 2, ay - 36 - (frame % 3) * 6, 2, 14);
    ctx.fillRect(zx + 16 + (frame % 2) * 2, ay - 44 - ((frame + 1) % 3) * 6, 2, 14);
  }

  // 1. Top Astral Nock Jewel & 5-step swept tri-vane violet/gold crystal fletching (ay - 68 to ay - 44)
  ctx.fillStyle = frame % 2 === 0 ? c(255, 255, 255, 0.96) : c(253, 224, 71, 0.96);
  ctx.fillRect(zx - 2, ay - 68, 4, 6);
  ctx.fillStyle = c(251, 191, 36, 0.95);
  ctx.fillRect(zx - 2, ay - 62, 4, 16);

  // Outer swept crystal wing blades
  ctx.fillStyle = c(233, 213, 255, 0.92);
  ctx.fillRect(zx - 6, ay - 64, 4, 4);
  ctx.fillRect(zx + 2, ay - 64, 4, 4);
  ctx.fillStyle = c(192, 132, 252, 0.95);
  ctx.fillRect(zx - 10, ay - 60, 6, 4);
  ctx.fillRect(zx + 4, ay - 60, 6, 4);
  ctx.fillStyle = c(168, 85, 247, 0.95);
  ctx.fillRect(zx - 14, ay - 56, 10, 6);
  ctx.fillRect(zx + 4, ay - 56, 10, 6);
  ctx.fillStyle = c(126, 34, 206, 0.95);
  ctx.fillRect(zx - 12, ay - 50, 8, 6);
  ctx.fillRect(zx + 4, ay - 50, 8, 6);
  ctx.fillStyle = c(88, 28, 135, 0.95);
  ctx.fillRect(zx - 8, ay - 44, 4, 4);
  ctx.fillRect(zx + 4, ay - 44, 4, 4);
  // Gold feather trim + animated wingtip sparkle
  ctx.fillStyle = c(253, 224, 71, 0.95);
  ctx.fillRect(zx - 14, ay - 56, 4, 4);
  ctx.fillRect(zx + 10, ay - 56, 4, 4);
  const wingFlicker = (frame % 3) * 2;
  ctx.fillStyle = c(255, 255, 255, 0.85);
  ctx.fillRect(zx - 16 - wingFlicker, ay - 60, 2, 4);
  ctx.fillRect(zx + 14 + wingFlicker, ay - 60, 2, 4);

  // 2. Fluted Obsidian-Indigo Lance Shaft + Traveling Energy Rune Frames (ay - 46 to ay - 16)
  ctx.fillStyle = c(15, 23, 42, 0.96);
  ctx.fillRect(zx - 6, ay - 46, 12, 30);
  ctx.fillStyle = c(76, 29, 149, 0.96);
  ctx.fillRect(zx - 4, ay - 46, 8, 30);
  ctx.fillStyle = c(139, 92, 246, 0.94);
  ctx.fillRect(zx - 2, ay - 46, 4, 30);
  // Animated traveling golden/white rune pulses surging down shaft
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    const ry = snap2(ay - 44 + ((frame * 4 + rIdx * 10) % 26), 2);
    ctx.fillStyle = rIdx === frame % 3 ? c(255, 255, 255, 0.96) : c(253, 224, 71, 0.92);
    ctx.fillRect(zx - 2, ry, 4, 4);
  }

  // 3. Ornate Winged Solar Crossguard, Void Socket Gem & Orbiting Halo Collar (ay - 24 to ay - 14)
  ctx.fillStyle = c(180, 83, 9, 0.96);
  ctx.fillRect(zx - 12 - wingSpread, ay - 18, 24 + wingSpread * 2, 4);
  ctx.fillStyle = c(251, 191, 36, 0.98);
  ctx.fillRect(zx - 14 - wingSpread, ay - 20, 28 + wingSpread * 2, 4);
  // Upturned gold crossguard wingtips
  ctx.fillStyle = c(253, 224, 71, 0.98);
  ctx.fillRect(zx - 16 - wingSpread, ay - 24, 4, 6);
  ctx.fillRect(zx + 12 + wingSpread, ay - 24, 4, 6);
  // Center Void Eclipse Orb socket + pulsing ring
  ctx.fillStyle = c(9, 9, 11, 0.98);
  ctx.fillRect(zx - 4, ay - 22, 8, 8);
  ctx.fillStyle = frame % 2 === 0 ? c(255, 255, 255, 0.98) : c(253, 224, 71, 0.98);
  ctx.fillRect(zx - 2, ay - 20, 4, 4);
  ctx.fillStyle = c(253, 224, 71, 0.88);
  drawPixelRing(ctx, zx, ay - 26, 14, 2, 2, 3, 2, frame);

  // 4. Heavy Multi-Faceted Barbed Solar-Gold Bodkin Broadhead (ay - 20 to ay + 12)
  // Swept needle barbs + dark bronze outer bevel
  ctx.fillStyle = c(146, 64, 14, 0.98);
  ctx.fillRect(zx - 14, ay - 20, 4, 4);
  ctx.fillRect(zx + 10, ay - 20, 4, 4);
  ctx.fillRect(zx - 14, ay - 16, 28, 4);
  ctx.fillStyle = c(217, 119, 6, 0.98);
  ctx.fillRect(zx - 12, ay - 12, 24, 6);
  // Blazing multi-step solar gold blade bevels
  ctx.fillStyle = c(245, 158, 11, 0.98);
  ctx.fillRect(zx - 10, ay - 14, 20, 6);
  ctx.fillStyle = c(251, 191, 36, 0.98);
  ctx.fillRect(zx - 8, ay - 8, 16, 6);
  ctx.fillStyle = c(253, 224, 71, 0.98);
  ctx.fillRect(zx - 6, ay - 2, 12, 6);
  ctx.fillStyle = c(254, 240, 138, 0.98);
  ctx.fillRect(zx - 4, ay + 4, 8, 4);
  // Razor white-hot central fuller spine & tip
  ctx.fillStyle = c(255, 255, 255, 0.98);
  ctx.fillRect(zx - 2, ay - 14, 4, 24);
  ctx.fillRect(zx - 4, ay - 12, 8, 8);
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
function drawPixelLargeShieldEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  alpha = 0.88
): void {
  const sx = snap2(cx, 2);
  const sy = snap2(cy, 2);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * alpha;

  // Crisp stepped 36x42 tactical heater shield silhouette etched cleanly at dome center
  // Dark navy shield border backing
  ctx.fillStyle = 'rgba(9, 18, 41, 0.72)';
  ctx.fillRect(sx - 18, sy - 20, 36, 22);
  ctx.fillRect(sx - 14, sy + 2, 28, 8);
  ctx.fillRect(sx - 10, sy + 10, 20, 6);
  ctx.fillRect(sx - 6, sy + 16, 12, 4);
  ctx.fillRect(sx - 2, sy + 20, 4, 2);

  // Outer gold-trimmed ward border
  ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
  ctx.fillRect(sx - 16, sy - 18, 32, 20);
  ctx.fillRect(sx - 12, sy + 2, 24, 6);
  ctx.fillRect(sx - 8, sy + 8, 16, 6);
  ctx.fillRect(sx - 4, sy + 14, 8, 4);

  // Inner royal sapphire & sunlit sky-blue beveled shield plate
  ctx.fillStyle = 'rgba(37, 99, 235, 0.56)';
  ctx.fillRect(sx - 12, sy - 14, 24, 16);
  ctx.fillRect(sx - 10, sy + 2, 20, 4);
  ctx.fillRect(sx - 6, sy + 6, 12, 6);
  ctx.fillRect(sx - 2, sy + 12, 4, 4);

  // Left beveled sky-azure reflection half
  ctx.fillStyle = 'rgba(96, 165, 250, 0.58)';
  ctx.fillRect(sx - 12, sy - 14, 12, 16);
  ctx.fillRect(sx - 10, sy + 2, 10, 4);
  ctx.fillRect(sx - 6, sy + 6, 6, 4);

  // Centered white-cyan sanctuary cross & boss glint
  ctx.fillStyle = 'rgba(224, 242, 254, 0.82)';
  ctx.fillRect(sx - 2, sy - 12, 4, 22);
  ctx.fillRect(sx - 8, sy - 4, 16, 4);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillRect(sx - 2, sy - 4, 4, 4);

  ctx.globalAlpha = prevAlpha;
}

/**
 * Stepped pixel glowing hexagonal shield-panel flare rendered at the dome rim where an enemy projectile struck & reflected.
 */
export function drawAegisDeflectionFlarePixel(
  ctx: CanvasRenderingContext2D,
  domeX: number,
  domeY: number,
  domeRadius: number,
  hitAngle: number,
  progress: number
): void {
  const p = Math.max(0, Math.min(1, progress));
  const fade = 1 - p;
  if (fade <= 0.02) return;

  const zx = snap2(domeX, 2);
  const zy = snap2(domeY, 2);
  const arcHalfSpan = 0.54 - p * 0.1;

  // Soft wide cyan barrier glow aura along the struck curved shield section
  ctx.fillStyle = `rgba(56, 189, 248, ${(0.56 * fade).toFixed(3)})`;
  drawPixelArc(ctx, zx, zy, domeRadius + 1, hitAngle - arcHalfSpan, hitAngle + arcHalfSpan, 8, 2);

  // Crisp luminous white-cyan inner rim highlight & expanding barrier ripple wave
  ctx.fillStyle = `rgba(224, 242, 254, ${(0.94 * fade).toFixed(3)})`;
  drawPixelArc(ctx, zx, zy, domeRadius + 2 + p * 8, hitAngle - arcHalfSpan * 0.85, hitAngle + arcHalfSpan * 0.85, 4, 2);
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.98 * fade).toFixed(3)})`;
  drawPixelArc(ctx, zx, zy, domeRadius, hitAngle - arcHalfSpan * 0.55, hitAngle + arcHalfSpan * 0.55, 4, 2);

  // Glowing hexagonal energy-shield cells lighting up around the impact point (pure shield feel, no explosion spikes)
  const hx = snap2(zx + Math.cos(hitAngle) * domeRadius, 2);
  const hy = snap2(zy + Math.sin(hitAngle) * domeRadius, 2);
  ctx.fillStyle = `rgba(125, 211, 252, ${(0.42 * fade).toFixed(3)})`;
  drawPixelDisc(ctx, hx, hy, Math.max(4, 16 * fade + 4), 2);
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * fade).toFixed(3)})`;
  drawPixelPolygonOutline(ctx, hx, hy, 10 + p * 4, 6, hitAngle, 2, 2);
  ctx.fillStyle = `rgba(254, 240, 138, ${(0.88 * fade).toFixed(3)})`;
  drawPixelPolygonOutline(ctx, hx, hy, 6 + p * 2, 6, hitAngle, 2, 2);

  // Flanking glowing barrier hex panels along dome curvature
  for (const side of [-1, 1]) {
    const flAng = hitAngle + side * 0.24;
    const fx = snap2(zx + Math.cos(flAng) * domeRadius, 2);
    const fy = snap2(zy + Math.sin(flAng) * domeRadius, 2);
    ctx.fillStyle = `rgba(186, 230, 253, ${(0.76 * fade).toFixed(3)})`;
    drawPixelPolygonOutline(ctx, fx, fy, 7, 6, flAng, 2, 2);
  }

  // Intense white-gold reflection glint core
  ctx.fillStyle = `rgba(255, 255, 255, ${fade.toFixed(3)})`;
  drawPixelDisc(ctx, hx, hy, Math.max(2, 5 * fade), 2);
}

/**
 * Translucent foreground 3D energy-shield canopy & reactive full-shield hit glow
 * rendered over characters inside Aegis Ward so the dome reads unmistakably as a protective shield.
 */
export function drawAegisShieldForegroundPixel(
  ctx: CanvasRenderingContext2D,
  domeX: number,
  domeY: number,
  domeRadius: number,
  now: number,
  hitGlow = 0
): void {
  const zx = snap2(domeX, 2);
  const zy = snap2(domeY, 2);
  const r = domeRadius || 70;
  const g = Math.max(0, Math.min(1, hitGlow));
  const shimmer = 0.88 + Math.sin(now * 0.006) * 0.12;

  // 1. Subtle overhead arched translucent shield dome sheen (brightens strongly when hit)
  const canopyFillAlpha = (0.045 + g * 0.14) * shimmer;
  ctx.fillStyle = `rgba(96, 165, 250, ${canopyFillAlpha.toFixed(3)})`;
  drawPixelEllipse(ctx, zx, zy - r * 0.16, r * 0.94, r * 0.66, 4);

  // 2. Curved 3D spherical dome meridian & latitude ribs giving unmistakable shield bubble depth
  ctx.fillStyle = `rgba(147, 197, 253, ${(0.28 + g * 0.56).toFixed(3)})`;
  drawPixelEllipseRing(ctx, zx, zy - r * 0.18, r * 0.86, r * 0.48, 0, g > 0.1 ? 4 : 2, 2);
  ctx.fillStyle = `rgba(191, 219, 254, ${(0.34 + g * 0.56).toFixed(3)})`;
  drawPixelEllipseRing(ctx, zx, zy - r * 0.38, r * 0.56, r * 0.26, 0, 2, 2);

  // Vertical curved dome ribs crossing overhead
  ctx.fillStyle = `rgba(186, 230, 253, ${(0.22 + g * 0.52).toFixed(3)})`;
  drawPixelEllipseRing(ctx, zx, zy, r * 0.46, r * 0.96, 0, 2, 2);

  // 3. Curved front lower shield wall barrier lip + glowing upper-left specular dome crescent
  ctx.fillStyle = `rgba(125, 211, 252, ${(0.52 + g * 0.45).toFixed(3)})`;
  drawPixelArc(ctx, zx, zy, r, Math.PI * 0.14, Math.PI * 0.86, g > 0.15 ? 4 : 2, 2);

  // Curved glass/energy shield dome glint highlight at top crown
  ctx.fillStyle = `rgba(224, 242, 254, ${(0.55 + g * 0.42).toFixed(3)})`;
  drawPixelArc(ctx, zx, zy - r * 0.08, r * 0.72, -Math.PI * 0.78, -Math.PI * 0.34, g > 0.15 ? 4 : 2, 2);

  // 4. Whole-shield reactive surge glow whenever a projectile bounces off the dome
  if (g > 0.02) {
    // Full perimeter glowing white-cyan shield shell flare
    ctx.fillStyle = `rgba(186, 230, 253, ${(0.62 * g).toFixed(3)})`;
    drawPixelRing(ctx, zx, zy, r, 6, 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.78 * g).toFixed(3)})`;
    drawPixelRing(ctx, zx, zy, r - 1, 2, 2);

    // Expanding golden-cyan ward shockwave halo hugging the shield boundary
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.72 * g).toFixed(3)})`;
    drawPixelRing(ctx, zx, zy, r + (1 - g) * 10, 2, 2);

    // Glowing overhead shield emblem silhouette pulse during deflection
    drawPixelLargeShieldEmblem(ctx, zx, zy - 6, 0.38 * g);
  }
}

/**
 * Shared pixel-art Zone / Field Skill Renderer (zero smooth gradients/arcs).
 * Returns `true` if handled as crisp pixel VFX.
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
      const rot = now * 0.001;
      const pulse = 0.88 + Math.sin(now * 0.006) * 0.12;
      const r = z.radius || 70;

      // 1. Sanctuary azure protective shield field floor
      ctx.fillStyle = 'rgba(29, 78, 216, 0.16)';
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = 'rgba(96, 165, 250, 0.11)';
      drawPixelDisc(ctx, zx, zy, r * 0.72, 4);

      // 2. Crisp armored shield barrier wall rim (blue outer wall + bright cyan-white inner shell)
      ctx.fillStyle = `rgba(59, 130, 246, ${(0.88 * pulse).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 4, 2);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.92)';
      drawPixelRing(ctx, zx, zy, r - 2, 2, 2);

      // 3. Eight interlocking curved shield-wall barrier plates orbiting smoothly along the rim
      for (let i = 0; i < 8; i++) {
        const segCenter = rot + (i * Math.PI) / 4;
        ctx.fillStyle = 'rgba(147, 197, 253, 0.86)';
        drawPixelArc(ctx, zx, zy, r + 2, segCenter - 0.25, segCenter + 0.25, 4, 2);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.82)';
        drawPixelArc(ctx, zx, zy, r + 4, segCenter - 0.14, segCenter + 0.14, 2, 2);
      }

      // 4. Inner hexagonal forcefield barrier ring + dashed inner containment circle
      const hexR = r * 0.82;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.44)';
      drawPixelPolygonOutline(ctx, zx, zy, hexR, 6, rot, 2, 2);
      ctx.fillStyle = 'rgba(191, 219, 254, 0.56)';
      drawPixelRing(ctx, zx, zy, r * 0.56, 2, 2, 4, 3, Math.floor(-rot * 8));

      // 5. Large unmistakable stepped Heater Shield emblem centered in the dome floor
      drawPixelLargeShieldEmblem(ctx, zx, zy, 0.85);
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
      const beat = (((z.stage ?? 0) % 3) + 3) % 3;
      const faceA = z.angle ?? 0;
      const frame = Math.floor(now / 45) % 4;

      if (beat === 0) {
        // Beat 1: Forehand Sky-Lightning Whip Arc & Sweeping Static Cleave
        const aStart = faceA - 1.25;
        const aEnd = faceA + 1.25;
        const sweepHead = aStart + (aEnd - aStart) * Math.min(1, 0.45 + progress * 0.75);
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.28 * alpha).toFixed(3)})`;
        drawPixelConeSector(ctx, zx, zy, baseR * 0.96, aStart, aEnd, 2);

        ctx.fillStyle = `rgba(125, 211, 252, ${(0.95 * alpha).toFixed(3)})`;
        drawPixelArc(ctx, zx, zy, shockR, aStart, sweepHead, 4, 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * alpha).toFixed(3)})`;
        drawPixelArc(ctx, zx, zy, shockR * 0.86, aStart + 0.15, sweepHead, 2, 2);

        // 3 clockwise whipping chain-lightning arcs snapping along swing path
        for (let b = 0; b < 3; b++) {
          const arcT = (b + 0.5) / 3;
          const midA = aStart + (aEnd - aStart) * arcT;
          const jitter = ((frame + b) % 2 === 0 ? 1 : -1) * 0.14;
          const r1 = baseR * 0.28;
          const r2 = baseR * 0.62;
          const r3 = baseR * 0.94;
          ctx.fillStyle = b === 1 ? `rgba(253, 224, 71, ${(0.94 * alpha).toFixed(3)})` : `rgba(224, 242, 254, ${(0.9 * alpha).toFixed(3)})`;
          drawPixelLine(ctx, zx + Math.cos(midA - 0.18) * r1, zy + Math.sin(midA - 0.18) * r1, zx + Math.cos(midA + jitter) * r2, zy + Math.sin(midA + jitter) * r2, 2, 2);
          drawPixelLine(ctx, zx + Math.cos(midA + jitter) * r2, zy + Math.sin(midA + jitter) * r2, zx + Math.cos(midA + 0.22) * r3, zy + Math.sin(midA + 0.22) * r3, 2, 2);
        }
        return true;
      }

      if (beat === 1) {
        // Beat 2: Backhand Storm Surge — Gold-Indigo High-Voltage Cross-Arc & Twin Tendrils
        const aStart = faceA - 1.32;
        const aEnd = faceA + 1.32;
        const revHead = aEnd - (aEnd - aStart) * Math.min(1, 0.48 + progress * 0.72);
        ctx.fillStyle = `rgba(59, 130, 246, ${(0.24 * alpha).toFixed(3)})`;
        drawPixelConeSector(ctx, zx, zy, baseR * 0.98, aStart, aEnd, 2);

        // Dual counter-sweeping gold + electric-blue voltage crescents
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.94 * alpha).toFixed(3)})`;
        drawPixelArc(ctx, zx, zy, shockR * 1.02, revHead, aEnd, 4, 2);
        ctx.fillStyle = `rgba(96, 165, 250, ${(0.9 * alpha).toFixed(3)})`;
        drawPixelArc(ctx, zx, zy, shockR * 0.66, aStart, aEnd, 2, 2, 3, 2, frame);

        // 4 X-crossing high-voltage plasma tendrils + dancing storm nodes
        for (let b = 0; b < 4; b++) {
          const baseAng = faceA + (b - 1.5) * 0.56;
          const zig = (b % 2 === 0 ? 1 : -1) * (0.18 + (frame % 2) * 0.08);
          const x1 = zx + Math.cos(baseAng - zig) * 10;
          const y1 = zy + Math.sin(baseAng - zig) * 10;
          const x2 = zx + Math.cos(baseAng + zig) * (baseR * 0.58);
          const y2 = zy + Math.sin(baseAng + zig) * (baseR * 0.58);
          const x3 = zx + Math.cos(baseAng - zig * 0.6) * (baseR * 0.96);
          const y3 = zy + Math.sin(baseAng - zig * 0.6) * (baseR * 0.96);
          ctx.fillStyle = b % 2 === 0 ? `rgba(253, 224, 71, ${(0.95 * alpha).toFixed(3)})` : `rgba(125, 211, 252, ${(0.92 * alpha).toFixed(3)})`;
          drawPixelLine(ctx, x1, y1, x2, y2, 2, 2);
          drawPixelLine(ctx, x2, y2, x3, y3, 2, 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * alpha).toFixed(3)})`;
          ctx.fillRect(snap2(x3, 2) - 2, snap2(y3, 2) - 2, 4, 4);
        }
        return true;
      }

      // Beat 3 (Finisher): Overhead Maelstrom Sky-Bolt & Shattered Thunder Crater Slam
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.3 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, baseR * 0.98, 2);
      ctx.fillStyle = `rgba(15, 23, 42, ${(0.56 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, baseR * 0.48, 2);

      // Descending vertical Sky-Thunderbolt Pillar crashing onto crater during early impact
      if (progress < 0.65) {
        const boltFade = 1 - progress / 0.65;
        const beamW = Math.max(4, snap2(16 * boltFade, 2));
        ctx.fillStyle = `rgba(2, 132, 199, ${(0.48 * boltFade).toFixed(3)})`;
        ctx.fillRect(zx - beamW, zy - 150, beamW * 2, 150);
        ctx.fillStyle = `rgba(186, 230, 253, ${(0.82 * boltFade).toFixed(3)})`;
        ctx.fillRect(zx - Math.max(2, snap2(beamW * 0.5, 2)), zy - 150, Math.max(4, snap2(beamW, 2)), 150);
        // Jagged white-gold sky bolt spine crashing from sky
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.96 * boltFade).toFixed(3)})`;
        const jx1 = zx + (frame % 2 === 0 ? -6 : 6);
        const jx2 = zx + (frame % 2 === 0 ? 8 : -8);
        drawPixelLine(ctx, zx, zy - 148, jx1, zy - 96, 2, 2);
        drawPixelLine(ctx, jx1, zy - 96, jx2, zy - 44, 2, 2);
        drawPixelLine(ctx, jx2, zy - 44, zx, zy, 4, 2);
      }

      // Triple expanding shockwave crater rings + 8 radial thunder fractures
      ctx.fillStyle = `rgba(125, 211, 252, ${(0.95 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, shockR, 4, 2);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.92 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, shockR * 0.64, 2, 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.78 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, Math.min(baseR * 1.12, shockR * 1.16), 2, 2, 3, 2, frame);

      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + 0.15;
        const jag = ((i + frame) % 2 === 0 ? 1 : -1) * 0.16;
        const x1 = zx + Math.cos(a) * 10;
        const y1 = zy + Math.sin(a) * 10;
        const x2 = zx + Math.cos(a + jag) * (baseR * 0.58);
        const y2 = zy + Math.sin(a + jag) * (baseR * 0.58);
        const x3 = zx + Math.cos(a - jag * 0.5) * (baseR * 0.98);
        const y3 = zy + Math.sin(a - jag * 0.5) * (baseR * 0.98);
        ctx.fillStyle = i % 2 === 0 ? `rgba(253, 224, 71, ${(0.95 * alpha).toFixed(3)})` : `rgba(224, 242, 254, ${(0.92 * alpha).toFixed(3)})`;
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
      const spin = now * 0.0055;
      const frame = Math.floor(now / 65) % 6;
      const arrowFrame = Math.floor(now / 45) % 6;

      // 1. Deep void gravity well + opening deployment shockwave in Phase 1 (progress < 0.22)
      ctx.fillStyle = `rgba(24, 20, 68, ${(0.42 * alpha + 0.18).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);

      if (progress < 0.22) {
        const openT = progress / 0.22;
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.92 * (1 - openT * 0.5)).toFixed(3)})`;
        drawPixelRing(ctx, zx, zy, Math.max(18, r * openT), 2, 2);
      }

      // 2. Outer perimeter + 12 orbiting eclipse rune teeth
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.88 * alpha + 0.12).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 2, 2);
      for (let i = 0; i < 12; i++) {
        const ra = spin * 0.65 + (i * Math.PI * 2) / 12;
        const rx = snap2(zx + Math.cos(ra) * (r - 2), 2);
        const ry = snap2(zy + Math.sin(ra) * (r - 2), 2);
        ctx.fillStyle = i % 3 === 0 ? '#FDE047' : '#C084FC';
        ctx.fillRect(rx - 2, ry - 2, 4, 4);
      }

      // 3. Dual counter-rotating stepped rune arcs (outer gold/violet, inner bright violet)
      for (let f = 0; f < 4; f++) {
        const fa = spin + (f * Math.PI) / 2;
        ctx.fillStyle = f % 2 === 0 ? 'rgba(253, 224, 71, 0.90)' : 'rgba(192, 132, 252, 0.90)';
        drawPixelArc(ctx, zx, zy, r * 0.84, fa, fa + 0.72, 2, 2);
        const ib = -spin * 1.4 + (f * Math.PI) / 2;
        ctx.fillStyle = 'rgba(167, 139, 250, 0.78)';
        drawPixelArc(ctx, zx, zy, r * 0.58, ib, ib + 0.55, 2, 2);
      }

      // 4. Staggered double collapsing gravity rings rushing inward toward Black Sun core
      for (let k = 0; k < 2; k++) {
        const phase = (progress * 1.8 + k * 0.5) % 1;
        const collapseR = Math.max(18, r * (1 - phase));
        ctx.fillStyle = k === 0 ? 'rgba(192, 132, 252, 0.92)' : 'rgba(253, 224, 71, 0.82)';
        drawPixelRing(ctx, zx, zy, collapseR, 2, 2, 4, 2, Math.floor(spin * 12) + k);
      }

      // 5. Phase 3 Core (Drawn before plunging arrow so arrow descends cleanly in front of totality core)
      const coreR = progress >= 0.42 ? 22 : 18 + (frame % 2) * 2;
      ctx.fillStyle = '#09090B';
      drawPixelDisc(ctx, zx, zy, coreR, 2);
      ctx.fillStyle = progress >= 0.62 ? '#FFFFFF' : '#FACC15';
      drawPixelRing(ctx, zx, zy, coreR, 2, 2);
      for (let sp = 0; sp < 8; sp++) {
        const sa = spin * 1.6 + (sp * Math.PI) / 4;
        const tipDist = coreR + 6 + ((frame + sp) % 3) * 2;
        const sx = snap2(zx + Math.cos(sa) * tipDist, 2);
        const sy = snap2(zy + Math.sin(sa) * tipDist, 2);
        ctx.fillStyle = sp % 2 === 0 ? '#FDE047' : '#F97316';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }

      // 6. Multi-Frame Celestial Sky Gate & Ornate Descending Eclipse Arrow (progress >= 0.42)
      if (progress >= 0.42) {
        const skyT = Math.min(1, (progress - 0.42) / 0.58);
        const isPlunging = progress >= 0.62;
        const lockT = isPlunging ? (progress - 0.62) / 0.38 : 0;
        const lockHalfW = Math.max(2, snap2(12 - skyT * 8, 2));

        // Vertical cosmic lock-on corridor + celestial gate halo high above target
        ctx.fillStyle = `rgba(192, 132, 252, ${(0.18 + skyT * 0.44).toFixed(3)})`;
        ctx.fillRect(zx - lockHalfW, zy - 230, lockHalfW * 2, 230);
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 + skyT * 0.62).toFixed(3)})`;
        ctx.fillRect(zx - 2, zy - 230, 4, 230);

        const gatePulse = isPlunging ? Math.max(0.25, 1 - lockT * 0.7) : Math.min(1, (progress - 0.42) / 0.2);
        const gateRx = snap2(24 + gatePulse * 14, 2);
        const gateRy = snap2(8 + gatePulse * 4, 2);
        ctx.fillStyle = `rgba(168, 85, 247, ${(0.65 * gatePulse).toFixed(3)})`;
        drawPixelEllipse(ctx, zx, zy - 208, gateRx + 6, gateRy + 2, 2);
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.9 * gatePulse).toFixed(3)})`;
        drawPixelEllipse(ctx, zx, zy - 208, gateRx, gateRy, 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.85 * gatePulse).toFixed(3)})`;
        ctx.fillRect(zx - snap2(gateRx * 0.55, 2), zy - 210, snap2(gateRx * 1.1, 2), 4);

        // Closing golden target lock reticle & growing shadow at ground zero
        const retR = snap2(46 - skyT * 28, 2);
        ctx.fillStyle = isPlunging ? '#FFFFFF' : '#FDE047';
        drawPixelRing(ctx, zx, zy, retR, 2, 2, 3, 2, arrowFrame);
        ctx.fillStyle = `rgba(9, 9, 11, ${(0.28 + skyT * 0.45).toFixed(3)})`;
        drawPixelEllipse(ctx, zx, zy + 2, snap2(8 + skyT * 14, 2), snap2(4 + skyT * 6, 2), 2);

        if (!isPlunging) {
          // Stage A (0.42..0.62): Arrow materializes & charges inside high celestial gate with pulsing hover frames
          const manifestT = (progress - 0.42) / 0.2;
          const hoverBob = (arrowFrame % 2 === 0 ? -2 : 2) + snap2((1 - manifestT) * 14, 2);
          const arrowY = zy - 178 - hoverBob;
          const manifestAlpha = Math.min(1, 0.35 + manifestT * 0.75);
          drawDetailedCelestialArrowPixel(ctx, zx, arrowY, manifestAlpha, arrowFrame, {
            isDescending: false,
            wingSpread: snap2(manifestT * 4, 2),
            ghostPass: false,
          });
          // Expanding charge rings around hovering arrow
          const chargeRingR = snap2(28 - ((arrowFrame * 5) % 18), 2);
          ctx.fillStyle = `rgba(253, 224, 71, ${(0.8 * manifestT).toFixed(3)})`;
          drawPixelRing(ctx, zx, arrowY - 22, chargeRingR, 2, 2, 2, 2, arrowFrame);
        } else {
          // Stage B (0.62..1.0): Accelerating plunge with 3 stepped motion-afterimages & Mach chevrons
          const eased = Math.pow(lockT, 1.55);
          const ay = snap2(zy - 176 * (1 - eased) - 6, 2);

          // 3 staggered silhouette motion-afterimage frames trailing above arrow
          const ghostOffsets = [56, 36, 18];
          const ghostColors = [
            'rgba(91, 33, 182, 0.34)',
            'rgba(168, 85, 247, 0.48)',
            'rgba(253, 224, 71, 0.56)',
          ];
          for (let g = 0; g < ghostOffsets.length; g++) {
            const gy = ay - ghostOffsets[g];
            if (gy > zy - 216) {
              drawDetailedCelestialArrowPixel(ctx, zx, gy, 1, (arrowFrame + g) % 6, {
                isDescending: false,
                wingSpread: 2,
                ghostPass: true,
                ghostColor: ghostColors[g],
              });
            }
          }

          // Main blazing full-detail descending arrow + aerodynamic Mach chevrons
          drawDetailedCelestialArrowPixel(ctx, zx, ay, 1, arrowFrame, {
            isDescending: true,
            wingSpread: 4 + (arrowFrame % 2) * 2,
            ghostPass: false,
          });
        }
      }
      return true;
    }

    case 'black_sun_burst': {
      const alpha = Math.max(0.08, Math.min(1, z.ttlMs / Math.max(1, z.maxTtlMs)));
      const progress = 1 - alpha;
      const maxR = z.radius || 115;
      const r = maxR * (0.35 + 0.65 * Math.min(1, progress * 1.45));
      const frame = Math.floor(now / 45) % 6;

      // 1. Expanding outer void aura + triple stepped cosmic shockwave rings
      ctx.fillStyle = `rgba(109, 40, 217, ${(0.34 * alpha).toFixed(3)})`;
      drawPixelDisc(ctx, zx, zy, r, 4);
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.95 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r, 4, 2);
      ctx.fillStyle = `rgba(233, 213, 255, ${(0.88 * alpha).toFixed(3)})`;
      drawPixelRing(ctx, zx, zy, r * 0.68, 2, 2);
      if (progress < 0.65) {
        const waveR = maxR * (0.18 + (progress / 0.65) * 0.82);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * (1 - progress / 0.65)).toFixed(3)})`;
        drawPixelRing(ctx, zx, zy, waveR, 2, 2);
      }

      // 2. Stage 1-3: Towering Eclipse Sky-Pillar Beam + rising shock rings
      const colFade = Math.max(0, 1 - progress * 1.15);
      if (colFade > 0.05) {
        const beamHalfW = Math.max(4, snap2(maxR * 0.24 * colFade, 2));
        ctx.fillStyle = `rgba(147, 51, 234, ${(0.38 * colFade).toFixed(3)})`;
        ctx.fillRect(zx - beamHalfW - 4, zy - 220, (beamHalfW + 4) * 2, 220);
        ctx.fillStyle = `rgba(233, 213, 255, ${(0.58 * colFade).toFixed(3)})`;
        ctx.fillRect(zx - beamHalfW, zy - 220, beamHalfW * 2, 220);
        const innerHalf = Math.max(2, snap2(beamHalfW * 0.48, 2));
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.88 * colFade).toFixed(3)})`;
        ctx.fillRect(zx - innerHalf, zy - 220, innerHalf * 2, 220);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * colFade).toFixed(3)})`;
        ctx.fillRect(zx - 2, zy - 220, 4, 220);

        // Rising halo rings ascending up the beam column
        for (let b = 0; b < 3; b++) {
          const ringY = snap2(zy - ((progress * 260 + b * 68) % 210), 2);
          ctx.fillStyle = b % 2 === 0 ? `rgba(253, 224, 71, ${(0.85 * colFade).toFixed(3)})` : `rgba(255, 255, 255, ${(0.75 * colFade).toFixed(3)})`;
          ctx.fillRect(zx - beamHalfW - 6, ringY, (beamHalfW + 6) * 2, 4);
        }
      }

      // 3. Stage 2-4: 8 radiating stepped ground fracture rays & crater flash
      for (let cr = 0; cr < 8; cr++) {
        const ca = (cr * Math.PI) / 4 + 0.18;
        const innerC = 14;
        const outerC = Math.min(maxR * 0.85, 24 + progress * maxR * 0.9);
        ctx.fillStyle = cr % 2 === 0 ? `rgba(253, 224, 71, ${(0.82 * alpha).toFixed(3)})` : `rgba(192, 132, 252, ${(0.78 * alpha).toFixed(3)})`;
        drawPixelLine(
          ctx,
          zx + Math.cos(ca) * innerC,
          zy + Math.sin(ca) * innerC,
          zx + Math.cos(ca) * outerC,
          zy + Math.sin(ca) * outerC,
          2,
          2
        );
      }

      if (progress < 0.25) {
        const flashR = snap2(28 * (1 - progress / 0.25) + 10, 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        drawPixelDisc(ctx, zx, zy, flashR, 2);
      } else {
        ctx.fillStyle = `rgba(9, 9, 11, ${(0.85 * alpha).toFixed(3)})`;
        drawPixelDisc(ctx, zx, zy, 16, 2);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.92 * alpha).toFixed(3)})`;
        drawPixelRing(ctx, zx, zy, 18, 2, 2);
      }

      // 4. Multi-Frame Slamming, Quivering & Discharging Celestial Eclipse Arrow in crater
      const dropPlunge = progress < 0.1 ? snap2((1 - progress / 0.1) * 76, 2) : 0;
      const slamQuiverX =
        progress >= 0.08 && progress < 0.32
          ? snap2(Math.sin(progress * 90) * 4 * (1 - (progress - 0.08) / 0.24), 2)
          : 0;
      const slamRecoilY = progress >= 0.08 && progress < 0.2 ? (frame % 2 === 0 ? 2 : -2) : 0;
      const ax = zx + slamQuiverX;
      const ay = zy - dropPlunge + slamRecoilY;
      const arrowAlpha = Math.max(0.15, Math.min(1, alpha * 1.15));

      // Horizontal ground-impact shock bar on initial slam frames
      if (progress < 0.22) {
        const slapW = snap2(24 + (progress / 0.22) * 34, 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * (1 - progress / 0.22)).toFixed(3)})`;
        ctx.fillRect(zx - slapW, zy - 2, slapW * 2, 4);
      }

      drawDetailedCelestialArrowPixel(ctx, ax, ay, arrowAlpha, frame, {
        isDescending: progress < 0.1,
        wingSpread: progress < 0.45 ? 6 : 4,
        ghostPass: false,
      });

      // Dissolving crater spark pixels during late fadeout (progress > 0.6)
      if (progress > 0.6) {
        for (let em = 0; em < 6; em++) {
          const ex = snap2(ax + Math.sin(em * 2.1 + frame) * 14, 2);
          const ey = snap2(ay - 8 - ((em * 11 + frame * 6) % 44), 2);
          ctx.fillStyle = em % 2 === 0 ? `rgba(253, 224, 71, ${arrowAlpha.toFixed(3)})` : `rgba(192, 132, 252, ${arrowAlpha.toFixed(3)})`;
          ctx.fillRect(ex - 2, ey - 2, 2, 4);
        }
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
 * Renders the Ranger Eclipse Siege Longbow hold-to-charge sight & cosmic beam
 * in pure 2px pixel-art style with converging solar-violet rails and terminus sight reticle.
 */
export function drawEclipseChargeBeamPixel(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  angle: number,
  finalLen: number,
  chargeRatio: number,
  now: number
): void {
  const ch = Math.max(0.02, Math.min(1, chargeRatio));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;
  const fullDraw = ch >= 0.85;
  const pulse = fullDraw ? 0.85 + 0.15 * Math.sin(now * 0.028) : 0.72 + ch * 0.28;

  const startX = hx + cos * 14;
  const startY = hy + sin * 12;
  const endX = hx + cos * Math.max(22, finalLen);
  const endY = hy + sin * Math.max(22, finalLen);
  const beamLen = Math.hypot(endX - startX, endY - startY);
  if (beamLen < 8) return;

  // 1. Muzzle Eclipse Singularity Ring around drawn bow arrow tip
  ctx.fillStyle = `rgba(147, 51, 234, ${(0.28 + ch * 0.34).toFixed(3)})`;
  drawPixelDisc(ctx, startX, startY, Math.round(6 + ch * 5), 2);
  ctx.fillStyle = fullDraw
    ? `rgba(253, 224, 71, ${(0.95 * pulse).toFixed(3)})`
    : `rgba(192, 132, 252, ${(0.72 + ch * 0.22).toFixed(3)})`;
  drawPixelRing(ctx, startX, startY, Math.round(9 - ch * 3), 2, 2, 2, 2, Math.floor(now * 0.02));

  // 2. Stepped pixel outer cosmic sight corridor (thickens smoothly with charge)
  const outerHalfW = fullDraw ? 6 : ch >= 0.45 ? 4 : 3;
  ctx.fillStyle = `rgba(124, 58, 237, ${((0.18 + ch * 0.28) * pulse).toFixed(3)})`;
  drawPixelOrientedRect(ctx, startX, startY, endX, endY, outerHalfW, 2);

  // 3. Converging dual solar/astral alignment rails pinching onto the center beam line as charge -> 1.0
  const railOffset = Math.max(2, snap2(12 - ch * 10, 2));
  if (ch >= 0.15) {
    ctx.fillStyle = fullDraw
      ? `rgba(251, 191, 36, ${(0.68 * pulse).toFixed(3)})`
      : `rgba(167, 139, 250, ${(0.34 + ch * 0.36).toFixed(3)})`;
    drawPixelLine(
      ctx,
      startX + perpX * railOffset,
      startY + perpY * railOffset,
      endX + perpX * Math.max(2, railOffset * 0.5),
      endY + perpY * Math.max(2, railOffset * 0.5),
      2,
      2
    );
    drawPixelLine(
      ctx,
      startX - perpX * railOffset,
      startY - perpY * railOffset,
      endX - perpX * Math.max(2, railOffset * 0.5),
      endY - perpY * Math.max(2, railOffset * 0.5),
      2,
      2
    );
  }

  // 4. Inner solar-violet needle beam core
  ctx.fillStyle = fullDraw
    ? `rgba(253, 224, 71, ${(0.92 * pulse).toFixed(3)})`
    : `rgba(216, 180, 254, ${(0.52 + ch * 0.42).toFixed(3)})`;
  drawPixelLine(ctx, startX, startY, endX, endY, fullDraw ? 4 : 2, 2);

  if (ch >= 0.5) {
    ctx.fillStyle = `rgba(255, 255, 255, ${((0.45 + (ch - 0.5) * 1.1) * pulse).toFixed(3)})`;
    drawPixelLine(ctx, startX, startY, endX, endY, 2, 2);
  }

  // 5. Traveling telemetry chevrons / energy pulses along beam path
  const spacing = fullDraw ? 34 : 44;
  const speedShift = (now * (0.16 + ch * 0.24)) % spacing;
  const nodeHalf = fullDraw ? 5 : 3;
  ctx.fillStyle = fullDraw ? '#FFFFFF' : '#FDE047';
  for (let d = 18 + speedShift; d < beamLen - 10; d += spacing) {
    const nx = startX + cos * d;
    const ny = startY + sin * d;
    drawPixelLine(
      ctx,
      nx - perpX * nodeHalf,
      ny - perpY * nodeHalf,
      nx + perpX * nodeHalf,
      ny + perpY * nodeHalf,
      2,
      2
    );
  }

  // 6. Stepped pixel terminus sight reticle & eclipse burst node
  const rx = snap2(endX, 2);
  const ry = snap2(endY, 2);
  const retR = Math.round(5 + ch * 5);
  ctx.fillStyle = `rgba(168, 85, 247, ${(0.45 + ch * 0.4).toFixed(3)})`;
  drawPixelRing(ctx, rx, ry, retR, 2, 2);
  ctx.fillStyle = fullDraw ? '#FDE047' : '#E9D5FF';
  ctx.fillRect(rx - 2, ry - retR - 2, 4, 4);
  ctx.fillRect(rx - 2, ry + retR - 2, 4, 4);
  ctx.fillRect(rx - retR - 2, ry - 2, 4, 4);
  ctx.fillRect(rx + retR - 2, ry - 2, 4, 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(rx - 2, ry - 2, 4, 4);
}

/**
 * Renders the cosmic violet & solar-gold pixel beam trail streaking along with
 * a fired Eclipse Siege Longbow arrow in pure 2px fillRect geometry.
 */
export function drawEclipseArrowBeamTrailPixel(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  originX: number | undefined,
  originY: number | undefined,
  angle: number,
  charged: boolean,
  now: number
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;

  const maxTail = charged ? 225 : 150;
  const hasOrigin = originX !== undefined && originY !== undefined;
  const travelDist = hasOrigin ? Math.hypot(tipX - originX, tipY - originY) : maxTail;
  const tailLen = hasOrigin ? Math.max(32, Math.min(maxTail, travelDist)) : maxTail;

  // Front of beam locks just behind arrowhead shaft; stretches back along -angle
  const leadX = tipX + cos * 6;
  const leadY = tipY + sin * 6;
  const tailX = tipX - cos * tailLen;
  const tailY = tipY - sin * tailLen;
  const midX = tipX - cos * (tailLen * 0.45);
  const midY = tipY - sin * (tailLen * 0.45);
  const coreTailX = tipX - cos * (tailLen * 0.78);
  const coreTailY = tipY - sin * (tailLen * 0.78);

  const pulse = 0.88 + 0.12 * Math.sin(now * 0.036);

  // 1. Outer obsidian-violet cosmic beam corridor
  ctx.fillStyle = `rgba(124, 58, 237, ${(charged ? 0.36 : 0.28) * pulse})`;
  drawPixelOrientedRect(ctx, tailX, tailY, leadX, leadY, charged ? 6 : 4, 2);

  // 2. Inner luminous amethyst energy sheath narrowing slightly toward tail
  ctx.fillStyle = `rgba(168, 85, 247, ${(charged ? 0.62 : 0.48) * pulse})`;
  drawPixelOrientedRect(ctx, midX, midY, leadX, leadY, charged ? 4 : 3, 2);

  // 3. Dual converging astral-gold flank rails flanking the beam core
  const railSpread = charged ? 5 : 4;
  ctx.fillStyle = charged ? 'rgba(251, 191, 36, 0.72)' : 'rgba(192, 132, 252, 0.65)';
  drawPixelLine(
    ctx,
    midX + perpX * railSpread,
    midY + perpY * railSpread,
    leadX + perpX * 2,
    leadY + perpY * 2,
    2,
    2
  );
  drawPixelLine(
    ctx,
    midX - perpX * railSpread,
    midY - perpY * railSpread,
    leadX - perpX * 2,
    leadY - perpY * 2,
    2,
    2
  );

  // 4. Dual spiraling cosmic helix pixel ribbons weaving back around the beam spine
  const helixStep = 6;
  const helixAmp = charged ? 8 : 5;
  for (let d = 14; d < tailLen * 0.85; d += helixStep) {
    const fadeTail = Math.max(0.18, 1 - d / (tailLen * 0.9));
    const phase = d * 0.13 - now * 0.022;
    const off1 = Math.sin(phase) * helixAmp;
    const off2 = -off1;
    const hx1 = snap2(tipX - cos * d + perpX * off1, 2);
    const hy1 = snap2(tipY - sin * d + perpY * off1, 2);
    const hx2 = snap2(tipX - cos * d + perpX * off2, 2);
    const hy2 = snap2(tipY - sin * d + perpY * off2, 2);
    ctx.fillStyle = `rgba(192, 132, 252, ${(0.88 * fadeTail).toFixed(3)})`;
    ctx.fillRect(hx1 - 2, hy1 - 2, 2, 2);
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.92 * fadeTail).toFixed(3)})`;
    ctx.fillRect(hx2 - 2, hy2 - 2, 2, 2);
  }

  // 5. Intense solar-gold beam core & scorching white spine behind the arrowhead
  ctx.fillStyle = charged ? `rgba(253, 224, 71, ${(0.95 * pulse).toFixed(3)})` : 'rgba(253, 224, 71, 0.88)';
  drawPixelLine(ctx, coreTailX, coreTailY, leadX, leadY, charged ? 4 : 2, 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  drawPixelLine(
    ctx,
    tipX - cos * (tailLen * 0.58),
    tipY - sin * (tailLen * 0.58),
    leadX,
    leadY,
    2,
    2
  );

  // 6. Stepped cosmic eclipse ring hugging just behind the arrow point + swept sonic chevrons along beam
  const haloX = snap2(tipX - cos * 4, 2);
  const haloY = snap2(tipY - sin * 4, 2);
  ctx.fillStyle = charged ? '#FDE047' : '#C084FC';
  drawPixelRing(ctx, haloX, haloY, charged ? 10 : 8, 2, 2, 2, 2, Math.floor(now * 0.03));

  const ringStep = charged ? 32 : 40;
  const animShift = (now * 0.28) % ringStep;
  for (let d = 18 + animShift; d < tailLen - 14; d += ringStep) {
    const nx = snap2(tipX - cos * d, 2);
    const ny = snap2(tipY - sin * d, 2);
    const chevLen = charged ? 8 : 6;
    ctx.fillStyle = d < tailLen * 0.4 ? '#FFFFFF' : d < tailLen * 0.7 ? '#FDE047' : '#E9D5FF';
    drawPixelLine(
      ctx,
      nx,
      ny,
      nx - cos * chevLen + perpX * chevLen,
      ny - sin * chevLen + perpY * chevLen,
      2,
      2
    );
    drawPixelLine(
      ctx,
      nx,
      ny,
      nx - cos * chevLen - perpX * chevLen,
      ny - sin * chevLen - perpY * chevLen,
      2,
      2
    );
  }

  // 7. Tail dispersion node
  const tx = snap2(tailX, 2);
  const ty = snap2(tailY, 2);
  ctx.fillStyle = 'rgba(192, 132, 252, 0.78)';
  ctx.fillRect(tx - 2, ty - 2, 4, 4);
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


