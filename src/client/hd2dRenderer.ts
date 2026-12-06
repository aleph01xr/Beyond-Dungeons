import type { BiomeId } from '../shared/types.ts';
import type { WorldViewBounds } from './camera.ts';

export const HD2D_STORAGE_KEY = 'beyond_hd2d_enabled';
export const HD2D_CHANGE_EVENT = 'beyond-hd2d-changed';

export function getHd2dEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(HD2D_STORAGE_KEY);
    return raw === null ? true : raw !== 'false';
  } catch {
    return true;
  }
}

export function setHd2dEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HD2D_STORAGE_KEY, String(enabled));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(HD2D_CHANGE_EVENT, { detail: { enabled } }));
    }
  } catch {
    // Ignore storage errors in restricted iframes
  }
}

export interface Hd2dBiomeAtmosphere {
  rayColor: string;
  raySecondaryColor: string;
  rayAlpha: number;
  bloomColor: string;
  bloomAlpha: number;
  vignetteColor: string;
  vignetteAlpha: number;
  gradeColor: string;
  gradeAlpha: number;
  bokehCore: string;
  bokehHalo: string;
  shadowColor: string;
  tiltStrength: number;
}

export function getHd2dBiomeAtmosphere(biome: BiomeId, isTavern: boolean): Hd2dBiomeAtmosphere {
  if (isTavern) {
    return {
      rayColor: 'rgba(255, 206, 128, 1)',
      raySecondaryColor: 'rgba(245, 158, 11, 1)',
      rayAlpha: 0.14,
      bloomColor: '#FDE68A',
      bloomAlpha: 0.34,
      vignetteColor: '#0E0806',
      vignetteAlpha: 0.34,
      gradeColor: 'rgba(245, 165, 72, 1)',
      gradeAlpha: 0.045,
      bokehCore: 'rgba(255, 232, 163, 0.85)',
      bokehHalo: 'rgba(245, 158, 11, 0.24)',
      shadowColor: 'rgba(18, 10, 6, 0.36)',
      tiltStrength: 0.62,
    };
  }

  switch (biome) {
    case 'overworld':
      return {
        rayColor: 'rgba(255, 244, 184, 1)',
        raySecondaryColor: 'rgba(167, 243, 208, 1)',
        rayAlpha: 0.17,
        bloomColor: '#FEF9C3',
        bloomAlpha: 0.30,
        vignetteColor: '#09140E',
        vignetteAlpha: 0.24,
        gradeColor: 'rgba(253, 224, 130, 1)',
        gradeAlpha: 0.045,
        bokehCore: 'rgba(254, 249, 195, 0.86)',
        bokehHalo: 'rgba(134, 239, 172, 0.26)',
        shadowColor: 'rgba(10, 26, 16, 0.34)',
        tiltStrength: 0.68,
      };
    case 'catacombs':
      return {
        rayColor: 'rgba(147, 197, 253, 1)',
        raySecondaryColor: 'rgba(196, 181, 253, 1)',
        rayAlpha: 0.12,
        bloomColor: '#BAE6FD',
        bloomAlpha: 0.33,
        vignetteColor: '#060812',
        vignetteAlpha: 0.38,
        gradeColor: 'rgba(56, 189, 248, 1)',
        gradeAlpha: 0.035,
        bokehCore: 'rgba(186, 230, 253, 0.82)',
        bokehHalo: 'rgba(56, 189, 248, 0.22)',
        shadowColor: 'rgba(6, 8, 18, 0.40)',
        tiltStrength: 0.64,
      };
    case 'ember':
      return {
        rayColor: 'rgba(253, 186, 116, 1)',
        raySecondaryColor: 'rgba(248, 113, 113, 1)',
        rayAlpha: 0.14,
        bloomColor: '#FED7AA',
        bloomAlpha: 0.36,
        vignetteColor: '#160705',
        vignetteAlpha: 0.36,
        gradeColor: 'rgba(249, 115, 22, 1)',
        gradeAlpha: 0.045,
        bokehCore: 'rgba(254, 215, 170, 0.88)',
        bokehHalo: 'rgba(239, 68, 68, 0.26)',
        shadowColor: 'rgba(22, 8, 5, 0.40)',
        tiltStrength: 0.65,
      };
    case 'void':
      return {
        rayColor: 'rgba(216, 180, 254, 1)',
        raySecondaryColor: 'rgba(244, 114, 182, 1)',
        rayAlpha: 0.13,
        bloomColor: '#E9D5FF',
        bloomAlpha: 0.35,
        vignetteColor: '#090414',
        vignetteAlpha: 0.40,
        gradeColor: 'rgba(168, 85, 247, 1)',
        gradeAlpha: 0.04,
        bokehCore: 'rgba(243, 232, 255, 0.84)',
        bokehHalo: 'rgba(192, 132, 252, 0.24)',
        shadowColor: 'rgba(8, 4, 18, 0.42)',
        tiltStrength: 0.66,
      };
    case 'astral':
    case 'hymns':
    case 'nave':
      return {
        rayColor: 'rgba(254, 240, 138, 1)',
        raySecondaryColor: 'rgba(125, 211, 252, 1)',
        rayAlpha: 0.15,
        bloomColor: '#FEF08A',
        bloomAlpha: 0.34,
        vignetteColor: '#070A16',
        vignetteAlpha: 0.33,
        gradeColor: 'rgba(250, 204, 21, 1)',
        gradeAlpha: 0.04,
        bokehCore: 'rgba(254, 249, 195, 0.86)',
        bokehHalo: 'rgba(125, 211, 252, 0.24)',
        shadowColor: 'rgba(7, 10, 22, 0.38)',
        tiltStrength: 0.65,
      };
    default:
      return {
        rayColor: 'rgba(253, 224, 145, 1)',
        raySecondaryColor: 'rgba(196, 181, 253, 1)',
        rayAlpha: 0.12,
        bloomColor: '#FDE68A',
        bloomAlpha: 0.32,
        vignetteColor: '#08070F',
        vignetteAlpha: 0.35,
        gradeColor: 'rgba(217, 170, 82, 1)',
        gradeAlpha: 0.035,
        bokehCore: 'rgba(254, 243, 199, 0.82)',
        bokehHalo: 'rgba(217, 170, 82, 0.22)',
        shadowColor: 'rgba(8, 7, 15, 0.38)',
        tiltStrength: 0.64,
      };
  }
}

export interface Hd2dShadowCaster {
  x: number;
  y: number;
  radius: number;
  heightScale?: number;
}

/**
 * Draws angled 2.5D diorama cast shadows in world space along a crisp top-left directional light vector.
 */
export function drawHd2dDirectionalCastShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  shadowColor: string,
  heightScale = 1
): void {
  const rx = Math.max(4, Math.round(radius * 0.92));
  const ry = Math.max(2, Math.round(radius * 0.42));
  const castX = Math.round(x + 4 * heightScale);
  const castY = Math.round(y + Math.max(4, radius * 0.56));

  ctx.save();
  ctx.fillStyle = shadowColor;
  ctx.translate(castX, castY);
  ctx.transform(1, 0, 0.45, 1, 0, 0);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws subtle world-space additive rim/glow pools beneath high-energy light sources (shrines, vaults, fonts, heroes).
 */
export function drawHd2dWorldGlowPool(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  innerColor: string,
  outerColor: string,
  alpha = 0.22
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(x, y, Math.max(2, radius * 0.12), x, y, radius);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.55, outerColor);
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

interface BokehMoteSeed {
  xFrac: number;
  yFrac: number;
  speedX: number;
  speedY: number;
  size: number;
  phase: number;
  parallax: number;
}

const BOKEH_MOTE_SEEDS: BokehMoteSeed[] = Array.from({ length: 28 }, (_, i) => {
  const h1 = ((i * 2654435761) >>> 0) / 4294967296;
  const h2 = (((i + 17) * 2246822519) >>> 0) / 4294967296;
  const h3 = (((i + 41) * 3266489917) >>> 0) / 4294967296;
  return {
    xFrac: h1,
    yFrac: h2,
    speedX: 7 + h3 * 13,
    speedY: -5 - h1 * 9,
    size: 2.4 + h2 * 4.2,
    phase: h3 * Math.PI * 2,
    parallax: 1.12 + h1 * 0.28,
  };
});

export interface Hd2dCompositeParams {
  mainCtx: CanvasRenderingContext2D;
  worldBuf: HTMLCanvasElement;
  bufW: number;
  bufH: number;
  destX: number;
  destY: number;
  destW: number;
  destH: number;
  cw: number;
  ch: number;
  camX: number;
  camY: number;
  zoom: number;
  now: number;
  biome: BiomeId;
  isTavern: boolean;
  worldView?: WorldViewBounds;
}

/**
 * Reusable high-res optical post-processing pipeline giving 1:1 pixel art authentic HD-2D
 * miniature diorama depth:
 * 1) Tilt-Shift top & bottom shallow depth-of-field (center focal gameplay zone stays 100% crisp)
 * 2) Soft HDR-style bloom glow around torches, spells, aura, shrines & sunlit highlights
 * 3) Biome-tuned diagonal volumetric god rays / light shafts
 * 4) Parallax-drifting out-of-focus foreground dust/firefly bokeh motes
 * 5) Subtle warm/cool atmospheric grading & cinematic diorama vignette
 */
export class Hd2dCompositor {
  private tiltCanvas: HTMLCanvasElement | null = null;
  private tiltCompCanvas: HTMLCanvasElement | null = null;
  private bloomExtractCanvas: HTMLCanvasElement | null = null;
  private bloomBlurCanvas: HTMLCanvasElement | null = null;
  private vignetteCanvas: HTMLCanvasElement | null = null;
  private vignetteKey = '';

  private ensureCanvas(
    existing: HTMLCanvasElement | null,
    w: number,
    h: number
  ): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const c = existing ?? document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  }

  public applyPostProcess(params: Hd2dCompositeParams): void {
    const {
      mainCtx,
      worldBuf,
      bufW,
      bufH,
      destX,
      destY,
      destW,
      destH,
      cw,
      ch,
      camX,
      camY,
      zoom,
      now,
      biome,
      isTavern,
    } = params;

    if (cw <= 0 || ch <= 0 || bufW <= 0 || bufH <= 0) return;

    const atmo = getHd2dBiomeAtmosphere(biome, isTavern);

    // 1. Tilt-Shift Depth of Field (blurs extreme top ~18% & bottom ~16%, center remains pure razor-sharp pixel art)
    this.renderTiltShiftPass(mainCtx, worldBuf, bufW, bufH, destX, destY, destW, destH, cw, ch, atmo.tiltStrength);

    // 2. Soft Emissive Bloom Pass (torches, projectiles, aura, shrines, crystals glow over surrounding pixels)
    this.renderBloomPass(mainCtx, worldBuf, bufW, bufH, destX, destY, destW, destH, atmo.bloomAlpha);

    // 3. Volumetric Diagonal God Rays / Hearth & Sanctuary Light Shafts
    this.renderLightShafts(mainCtx, cw, ch, camX, zoom, now, atmo);

    // 4. Foreground Parallax Atmospheric Dust / Firefly Bokeh Motes
    this.renderForegroundBokeh(mainCtx, cw, ch, camX, camY, zoom, now, atmo);

    // 5. Biome Atmospheric Color Wash + Diorama Vignette Frame
    this.renderGradeAndVignette(mainCtx, cw, ch, biome, isTavern, atmo);
  }

  private renderTiltShiftPass(
    mainCtx: CanvasRenderingContext2D,
    worldBuf: HTMLCanvasElement,
    bufW: number,
    bufH: number,
    destX: number,
    destY: number,
    destW: number,
    destH: number,
    cw: number,
    ch: number,
    strength: number
  ): void {
    const scaleW = Math.max(64, Math.round(cw * 0.5));
    const scaleH = Math.max(64, Math.round(ch * 0.5));
    const blurCanvas = this.ensureCanvas(this.tiltCanvas, scaleW, scaleH);
    const compCanvas = this.ensureCanvas(this.tiltCompCanvas, scaleW, scaleH);
    if (!blurCanvas || !compCanvas) return;
    this.tiltCanvas = blurCanvas;
    this.tiltCompCanvas = compCanvas;

    const bCtx = blurCanvas.getContext('2d');
    const cCtx = compCanvas.getContext('2d');
    if (!bCtx || !cCtx) return;

    const sxDestX = (destX / cw) * scaleW;
    const sxDestY = (destY / ch) * scaleH;
    const sxDestW = (destW / cw) * scaleW;
    const sxDestH = (destH / ch) * scaleH;

    bCtx.save();
    bCtx.setTransform(1, 0, 0, 1, 0, 0);
    bCtx.clearRect(0, 0, scaleW, scaleH);
    bCtx.imageSmoothingEnabled = true;
    if ('filter' in bCtx) {
      bCtx.filter = 'blur(3.2px)';
    }
    bCtx.drawImage(worldBuf, 0, 0, bufW, bufH, sxDestX, sxDestY, sxDestW, sxDestH);
    if ('filter' in bCtx) {
      bCtx.filter = 'none';
    }
    bCtx.restore();

    cCtx.save();
    cCtx.setTransform(1, 0, 0, 1, 0, 0);
    cCtx.clearRect(0, 0, scaleW, scaleH);
    cCtx.globalCompositeOperation = 'source-over';
    cCtx.drawImage(blurCanvas, 0, 0);

    // Carve out the wide crystal-clear middle gameplay focal band (22%..78% height)
    cCtx.globalCompositeOperation = 'destination-out';
    const maskGrad = cCtx.createLinearGradient(0, 0, 0, scaleH);
    maskGrad.addColorStop(0, 'rgba(0, 0, 0, 0.08)');
    maskGrad.addColorStop(0.16, 'rgba(0, 0, 0, 0.72)');
    maskGrad.addColorStop(0.24, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.76, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0.68)');
    maskGrad.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
    cCtx.fillStyle = maskGrad;
    cCtx.fillRect(0, 0, scaleW, scaleH);
    cCtx.restore();

    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.globalAlpha = strength;
    mainCtx.drawImage(compCanvas, 0, 0, scaleW, scaleH, 0, 0, cw, ch);
    mainCtx.restore();
  }

  private renderBloomPass(
    mainCtx: CanvasRenderingContext2D,
    worldBuf: HTMLCanvasElement,
    bufW: number,
    bufH: number,
    destX: number,
    destY: number,
    destW: number,
    destH: number,
    bloomAlpha: number
  ): void {
    const bw = Math.max(48, Math.round(bufW * 0.35));
    const bh = Math.max(48, Math.round(bufH * 0.35));
    const extract = this.ensureCanvas(this.bloomExtractCanvas, bw, bh);
    const blurred = this.ensureCanvas(this.bloomBlurCanvas, bw, bh);
    if (!extract || !blurred) return;
    this.bloomExtractCanvas = extract;
    this.bloomBlurCanvas = blurred;

    const eCtx = extract.getContext('2d');
    const blCtx = blurred.getContext('2d');
    if (!eCtx || !blCtx) return;

    // Emphasize bright specular/emissive pixels cleanly via hardware contrast + brightness filter
    eCtx.save();
    eCtx.setTransform(1, 0, 0, 1, 0, 0);
    eCtx.clearRect(0, 0, bw, bh);
    eCtx.imageSmoothingEnabled = true;
    if ('filter' in eCtx) {
      eCtx.filter = 'brightness(0.82) contrast(2.3) saturate(1.25)';
    }
    eCtx.drawImage(worldBuf, 0, 0, bufW, bufH, 0, 0, bw, bh);
    if ('filter' in eCtx) {
      eCtx.filter = 'none';
    }
    eCtx.restore();

    // Multi-radius soft bloom diffusion
    blCtx.save();
    blCtx.setTransform(1, 0, 0, 1, 0, 0);
    blCtx.clearRect(0, 0, bw, bh);
    blCtx.imageSmoothingEnabled = true;
    if ('filter' in blCtx) {
      blCtx.filter = 'blur(7px)';
    }
    blCtx.drawImage(extract, 0, 0);
    if ('filter' in blCtx) {
      blCtx.filter = 'none';
    }
    blCtx.restore();

    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.globalCompositeOperation = 'lighter';
    mainCtx.globalAlpha = bloomAlpha;
    mainCtx.drawImage(blurred, 0, 0, bw, bh, destX, destY, destW, destH);
    mainCtx.restore();
  }

  private renderLightShafts(
    mainCtx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    camX: number,
    zoom: number,
    now: number,
    atmo: Hd2dBiomeAtmosphere
  ): void {
    mainCtx.save();
    mainCtx.globalCompositeOperation = 'screen';

    const shaftCount = 4;
    const parallaxOffset = ((camX * zoom * 0.14) % (cw * 0.45) + cw * 0.45) % (cw * 0.45);
    for (let i = 0; i < shaftCount; i++) {
      const pulse = 0.72 + 0.28 * Math.sin(now * 0.0008 + i * 1.65);
      const baseX = -cw * 0.18 + i * (cw * 0.34) - parallaxOffset * 0.35;
      const topW = cw * (0.09 + (i % 2) * 0.045);
      const skewX = ch * 0.44;
      const beamAlpha = atmo.rayAlpha * pulse * (i % 2 === 0 ? 1 : 0.72);

      const g = mainCtx.createLinearGradient(baseX, 0, baseX + skewX * 0.7, ch * 0.88);
      g.addColorStop(0, this.withAlpha(i % 2 === 0 ? atmo.rayColor : atmo.raySecondaryColor, beamAlpha));
      g.addColorStop(0.55, this.withAlpha(atmo.rayColor, beamAlpha * 0.48));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');

      mainCtx.fillStyle = g;
      mainCtx.beginPath();
      mainCtx.moveTo(baseX, -8);
      mainCtx.lineTo(baseX + topW, -8);
      mainCtx.lineTo(baseX + topW + skewX, ch + 8);
      mainCtx.lineTo(baseX + skewX * 0.78, ch + 8);
      mainCtx.closePath();
      mainCtx.fill();
    }

    mainCtx.restore();
  }

  private renderForegroundBokeh(
    mainCtx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    camX: number,
    camY: number,
    zoom: number,
    now: number,
    atmo: Hd2dBiomeAtmosphere
  ): void {
    const tSec = now * 0.001;
    mainCtx.save();
    mainCtx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < BOKEH_MOTE_SEEDS.length; i++) {
      const m = BOKEH_MOTE_SEEDS[i];
      const rawX = m.xFrac * cw + tSec * m.speedX - camX * zoom * 0.22 * m.parallax;
      const rawY = m.yFrac * ch + tSec * m.speedY - camY * zoom * 0.22 * m.parallax + Math.sin(tSec * 1.4 + m.phase) * 14;
      const sx = ((rawX % cw) + cw) % cw;
      const sy = ((rawY % ch) + ch) % ch;
      const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(tSec * 2.1 + m.phase));

      mainCtx.globalAlpha = twinkle * 0.55;
      mainCtx.fillStyle = atmo.bokehHalo;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, m.size * 1.9, 0, Math.PI * 2);
      mainCtx.fill();

      mainCtx.globalAlpha = twinkle * 0.72;
      mainCtx.fillStyle = atmo.bokehCore;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, m.size * 0.65, 0, Math.PI * 2);
      mainCtx.fill();
    }

    mainCtx.restore();
  }

  private renderGradeAndVignette(
    mainCtx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    biome: BiomeId,
    isTavern: boolean,
    atmo: Hd2dBiomeAtmosphere
  ): void {
    // Warm/cool directional daylight or hearthwash top-left tint
    mainCtx.save();
    mainCtx.globalCompositeOperation = 'screen';
    const wash = mainCtx.createLinearGradient(0, 0, cw, ch);
    wash.addColorStop(0, this.withAlpha(atmo.gradeColor, atmo.gradeAlpha));
    wash.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    mainCtx.fillStyle = wash;
    mainCtx.fillRect(0, 0, cw, ch);
    mainCtx.restore();

    // Cached perimeter optical vignette
    const key = `${cw}x${ch}:${isTavern ? 'tavern' : biome}`;
    if (!this.vignetteCanvas || this.vignetteKey !== key) {
      const vig = this.ensureCanvas(this.vignetteCanvas, cw, ch);
      if (vig) {
        const vCtx = vig.getContext('2d');
        if (vCtx) {
          vCtx.setTransform(1, 0, 0, 1, 0, 0);
          vCtx.clearRect(0, 0, cw, ch);
          const cx = cw * 0.5;
          const cy = ch * 0.5;
          const innerR = Math.min(cw, ch) * 0.36;
          const outerR = Math.hypot(cx, cy) * 1.05;
          const rg = vCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
          rg.addColorStop(0, 'rgba(0, 0, 0, 0)');
          rg.addColorStop(0.68, this.withAlpha(atmo.vignetteColor, atmo.vignetteAlpha * 0.38));
          rg.addColorStop(1, this.withAlpha(atmo.vignetteColor, atmo.vignetteAlpha));
          vCtx.fillStyle = rg;
          vCtx.fillRect(0, 0, cw, ch);
        }
        this.vignetteCanvas = vig;
        this.vignetteKey = key;
      }
    }

    if (this.vignetteCanvas) {
      mainCtx.save();
      mainCtx.drawImage(this.vignetteCanvas, 0, 0);
      mainCtx.restore();
    }
  }

  private withAlpha(rgbaOrRgb: string, alpha: number): string {
    const idx = rgbaOrRgb.lastIndexOf(',');
    if (rgbaOrRgb.startsWith('rgba(') && idx !== -1) {
      return `${rgbaOrRgb.slice(0, idx + 1)} ${alpha.toFixed(3)})`;
    }
    return rgbaOrRgb;
  }
}
