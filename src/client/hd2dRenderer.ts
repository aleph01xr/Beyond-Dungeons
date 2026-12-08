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
  shadowTintColor: string;
  shadowTintAlpha: number;
  bokehCore: string;
  bokehHalo: string;
  shadowColor: string;
  tiltStrength: number;
}

export function getHd2dBiomeAtmosphere(biome: BiomeId, isTavern: boolean): Hd2dBiomeAtmosphere {
  if (isTavern) {
    return {
      rayColor: 'rgba(255, 206, 134, 1)',
      raySecondaryColor: 'rgba(245, 165, 68, 1)',
      rayAlpha: 0.115,
      bloomColor: '#FDE68A',
      bloomAlpha: 0.19,
      vignetteColor: '#120A07',
      vignetteAlpha: 0.34,
      gradeColor: 'rgba(245, 174, 92, 1)',
      gradeAlpha: 0.045,
      shadowTintColor: 'rgba(22, 12, 8, 1)',
      shadowTintAlpha: 0.06,
      bokehCore: 'rgba(255, 232, 170, 0.58)',
      bokehHalo: 'rgba(245, 168, 56, 0.14)',
      shadowColor: 'rgba(20, 11, 7, 0.34)',
      tiltStrength: 0.56,
    };
  }

  switch (biome) {
    case 'overworld':
      // Golden-hour pastoral daylight: warm sunlit top-left wash, soft olive-teal ground shadows,
      // delicate diorama edge framing (never darkening the screen like a cave)
      return {
        rayColor: 'rgba(255, 240, 194, 1)',
        raySecondaryColor: 'rgba(224, 242, 204, 1)',
        rayAlpha: 0.118,
        bloomColor: '#FDF3C7',
        bloomAlpha: 0.11,
        vignetteColor: '#131F17',
        vignetteAlpha: 0.16,
        gradeColor: 'rgba(255, 232, 176, 1)',
        gradeAlpha: 0.06,
        shadowTintColor: 'rgba(24, 42, 48, 1)',
        shadowTintAlpha: 0.045,
        bokehCore: 'rgba(255, 246, 205, 0.46)',
        bokehHalo: 'rgba(218, 236, 174, 0.12)',
        shadowColor: 'rgba(18, 32, 20, 0.28)',
        tiltStrength: 0.54,
      };
    case 'catacombs':
      return {
        rayColor: 'rgba(147, 197, 253, 1)',
        raySecondaryColor: 'rgba(196, 181, 253, 1)',
        rayAlpha: 0.11,
        bloomColor: '#BAE6FD',
        bloomAlpha: 0.18,
        vignetteColor: '#070A14',
        vignetteAlpha: 0.36,
        gradeColor: 'rgba(56, 189, 248, 1)',
        gradeAlpha: 0.035,
        shadowTintColor: 'rgba(10, 14, 30, 1)',
        shadowTintAlpha: 0.06,
        bokehCore: 'rgba(186, 230, 253, 0.56)',
        bokehHalo: 'rgba(56, 189, 248, 0.14)',
        shadowColor: 'rgba(6, 8, 18, 0.38)',
        tiltStrength: 0.56,
      };
    case 'ember':
      return {
        rayColor: 'rgba(253, 186, 116, 1)',
        raySecondaryColor: 'rgba(248, 113, 113, 1)',
        rayAlpha: 0.12,
        bloomColor: '#FED7AA',
        bloomAlpha: 0.2,
        vignetteColor: '#180806',
        vignetteAlpha: 0.35,
        gradeColor: 'rgba(249, 115, 22, 1)',
        gradeAlpha: 0.045,
        shadowTintColor: 'rgba(28, 10, 8, 1)',
        shadowTintAlpha: 0.055,
        bokehCore: 'rgba(254, 215, 170, 0.6)',
        bokehHalo: 'rgba(239, 68, 68, 0.16)',
        shadowColor: 'rgba(22, 8, 5, 0.38)',
        tiltStrength: 0.56,
      };
    case 'void':
      return {
        rayColor: 'rgba(216, 180, 254, 1)',
        raySecondaryColor: 'rgba(244, 114, 182, 1)',
        rayAlpha: 0.115,
        bloomColor: '#E9D5FF',
        bloomAlpha: 0.19,
        vignetteColor: '#0A0516',
        vignetteAlpha: 0.38,
        gradeColor: 'rgba(168, 85, 247, 1)',
        gradeAlpha: 0.04,
        shadowTintColor: 'rgba(14, 6, 26, 1)',
        shadowTintAlpha: 0.06,
        bokehCore: 'rgba(243, 232, 255, 0.56)',
        bokehHalo: 'rgba(192, 132, 252, 0.15)',
        shadowColor: 'rgba(8, 4, 18, 0.40)',
        tiltStrength: 0.56,
      };
    case 'astral':
    case 'hymns':
    case 'nave':
      return {
        rayColor: 'rgba(254, 240, 148, 1)',
        raySecondaryColor: 'rgba(147, 213, 250, 1)',
        rayAlpha: 0.12,
        bloomColor: '#FEF08A',
        bloomAlpha: 0.18,
        vignetteColor: '#080C18',
        vignetteAlpha: 0.32,
        gradeColor: 'rgba(250, 204, 21, 1)',
        gradeAlpha: 0.04,
        shadowTintColor: 'rgba(10, 14, 28, 1)',
        shadowTintAlpha: 0.05,
        bokehCore: 'rgba(254, 249, 195, 0.58)',
        bokehHalo: 'rgba(125, 211, 252, 0.15)',
        shadowColor: 'rgba(7, 10, 22, 0.36)',
        tiltStrength: 0.56,
      };
    default:
      return {
        rayColor: 'rgba(253, 224, 145, 1)',
        raySecondaryColor: 'rgba(196, 181, 253, 1)',
        rayAlpha: 0.11,
        bloomColor: '#FDE68A',
        bloomAlpha: 0.17,
        vignetteColor: '#0A0912',
        vignetteAlpha: 0.32,
        gradeColor: 'rgba(217, 170, 82, 1)',
        gradeAlpha: 0.035,
        shadowTintColor: 'rgba(12, 10, 20, 1)',
        shadowTintAlpha: 0.05,
        bokehCore: 'rgba(254, 243, 199, 0.54)',
        bokehHalo: 'rgba(217, 170, 82, 0.14)',
        shadowColor: 'rgba(8, 7, 15, 0.36)',
        tiltStrength: 0.55,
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
 * Draws angled 2.5D diorama cast shadows in world space along the shared top-left key light vector.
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
  alpha = 0.18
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

const BOKEH_MOTE_SEEDS: BokehMoteSeed[] = Array.from({ length: 16 }, (_, i) => {
  const h1 = ((i * 2654435761) >>> 0) / 4294967296;
  const h2 = (((i + 17) * 2246822519) >>> 0) / 4294967296;
  const h3 = (((i + 41) * 3266489917) >>> 0) / 4294967296;
  return {
    xFrac: h1,
    yFrac: h2,
    speedX: 4 + h3 * 7,
    speedY: -2.5 - h1 * 4.5,
    size: 1.5 + h2 * 1.9,
    phase: h3 * Math.PI * 2,
    parallax: 1.06 + h1 * 0.18,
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
 * Reusable high-res optical post-processing pipeline giving 1:1 pixel art cohesive HD-2D
 * miniature diorama depth without expensive per-frame CSS blur filters:
 * 1) Fast bilinear mip-chain Tilt-Shift DOF (extreme top/bottom soften subtly; center stays 100% crisp)
 * 2) Soft mip-chain atmospheric bloom glow (controlled luminance so sand/terrain never blow out)
 * 3) Feathered multi-stop diagonal volumetric sunlight / hearth shafts (zero hard polygon edges)
 * 4) Subtle drifting atmospheric pollen / dust motes
 * 5) Harmonized top-left warm daylight / cool lower-right shadow grading + gentle perimeter vignette
 */
export class Hd2dCompositor {
  private tiltDownCanvas: HTMLCanvasElement | null = null;
  private tiltBlurCanvas: HTMLCanvasElement | null = null;
  private tiltCompCanvas: HTMLCanvasElement | null = null;
  private bloomMip1Canvas: HTMLCanvasElement | null = null;
  private bloomMip2Canvas: HTMLCanvasElement | null = null;
  private bloomMip3Canvas: HTMLCanvasElement | null = null;
  private vignetteCanvas: HTMLCanvasElement | null = null;
  private vignetteKey = '';
  private shaftSprite: HTMLCanvasElement | null = null;
  private shaftSpriteKey = '';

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

    // 1. Fast Mip-Chain Tilt-Shift Depth of Field (leaves center ~70% razor-sharp)
    this.renderTiltShiftPass(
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
      atmo.tiltStrength
    );

    // 2. Soft Mip-Chain Atmospheric Bloom (gentle glow without oversaturating terrain)
    this.renderBloomPass(mainCtx, worldBuf, bufW, bufH, destX, destY, destW, destH, atmo.bloomAlpha);

    // 3. Soft Feathered Volumetric Sunbeams / Sanctuary Light Shafts
    this.renderLightShafts(mainCtx, cw, ch, camX, zoom, now, atmo);

    // 4. Delicate Atmospheric Pollen / Dust Motes
    this.renderForegroundBokeh(mainCtx, cw, ch, camX, camY, zoom, now, atmo);

    // 5. Cohesive Warm-Key / Cool-Shadow Atmospheric Grading + Gentle Perimeter Vignette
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
    // Two-stage bilinear mip downsample (0.28x -> 0.14x -> 0.35x) gives smooth bokeh-like optical blur
    // without expensive CPU ctx.filter blur() calls on mobile devices.
    const compW = Math.max(64, Math.round(cw * 0.35));
    const compH = Math.max(64, Math.round(ch * 0.35));
    const mip1W = Math.max(48, Math.round(compW * 0.6));
    const mip1H = Math.max(48, Math.round(compH * 0.6));
    const mip2W = Math.max(32, Math.round(compW * 0.35));
    const mip2H = Math.max(32, Math.round(compH * 0.35));

    const downCanvas = this.ensureCanvas(this.tiltDownCanvas, mip1W, mip1H);
    const blurCanvas = this.ensureCanvas(this.tiltBlurCanvas, mip2W, mip2H);
    const compCanvas = this.ensureCanvas(this.tiltCompCanvas, compW, compH);
    if (!downCanvas || !blurCanvas || !compCanvas) return;
    this.tiltDownCanvas = downCanvas;
    this.tiltBlurCanvas = blurCanvas;
    this.tiltCompCanvas = compCanvas;

    const dCtx = downCanvas.getContext('2d');
    const bCtx = blurCanvas.getContext('2d');
    const cCtx = compCanvas.getContext('2d');
    if (!dCtx || !bCtx || !cCtx) return;

    const sxDestX = (destX / cw) * mip1W;
    const sxDestY = (destY / ch) * mip1H;
    const sxDestW = (destW / cw) * mip1W;
    const sxDestH = (destH / ch) * mip1H;

    dCtx.setTransform(1, 0, 0, 1, 0, 0);
    dCtx.clearRect(0, 0, mip1W, mip1H);
    dCtx.imageSmoothingEnabled = true;
    dCtx.drawImage(worldBuf, 0, 0, bufW, bufH, sxDestX, sxDestY, sxDestW, sxDestH);

    bCtx.setTransform(1, 0, 0, 1, 0, 0);
    bCtx.clearRect(0, 0, mip2W, mip2H);
    bCtx.imageSmoothingEnabled = true;
    bCtx.drawImage(downCanvas, 0, 0, mip1W, mip1H, 0, 0, mip2W, mip2H);

    cCtx.save();
    cCtx.setTransform(1, 0, 0, 1, 0, 0);
    cCtx.clearRect(0, 0, compW, compH);
    cCtx.globalCompositeOperation = 'source-over';
    cCtx.imageSmoothingEnabled = true;
    cCtx.drawImage(blurCanvas, 0, 0, mip2W, mip2H, 0, 0, compW, compH);

    // Preserve a wide, crystal-clear middle gameplay focal band (15%..85% height)
    cCtx.globalCompositeOperation = 'destination-out';
    const maskGrad = cCtx.createLinearGradient(0, 0, 0, compH);
    maskGrad.addColorStop(0, 'rgba(0, 0, 0, 0.25)');
    maskGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0.85)');
    maskGrad.addColorStop(0.20, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.80, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.89, 'rgba(0, 0, 0, 0.82)');
    maskGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    cCtx.fillStyle = maskGrad;
    cCtx.fillRect(0, 0, compW, compH);
    cCtx.restore();

    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.globalAlpha = strength;
    mainCtx.drawImage(compCanvas, 0, 0, compW, compH, 0, 0, cw, ch);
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
    // Fast 3-tier bilinear mip chain (no ctx.filter) keeps sand & stone natural while
    // wrapping emissive torches, shrines, spells, and sunlit rims in subtle atmospheric air-glow.
    const w1 = Math.max(48, Math.round(bufW * 0.25));
    const h1 = Math.max(48, Math.round(bufH * 0.25));
    const w2 = Math.max(24, Math.round(bufW * 0.125));
    const h2 = Math.max(24, Math.round(bufH * 0.125));
    const w3 = Math.max(12, Math.round(bufW * 0.0625));
    const h3 = Math.max(12, Math.round(bufH * 0.0625));

    const m1 = this.ensureCanvas(this.bloomMip1Canvas, w1, h1);
    const m2 = this.ensureCanvas(this.bloomMip2Canvas, w2, h2);
    const m3 = this.ensureCanvas(this.bloomMip3Canvas, w3, h3);
    if (!m1 || !m2 || !m3) return;
    this.bloomMip1Canvas = m1;
    this.bloomMip2Canvas = m2;
    this.bloomMip3Canvas = m3;

    const c1 = m1.getContext('2d');
    const c2 = m2.getContext('2d');
    const c3 = m3.getContext('2d');
    if (!c1 || !c2 || !c3) return;

    c1.setTransform(1, 0, 0, 1, 0, 0);
    c1.clearRect(0, 0, w1, h1);
    c1.imageSmoothingEnabled = true;
    c1.drawImage(worldBuf, 0, 0, bufW, bufH, 0, 0, w1, h1);

    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.clearRect(0, 0, w2, h2);
    c2.imageSmoothingEnabled = true;
    c2.drawImage(m1, 0, 0, w1, h1, 0, 0, w2, h2);

    c3.setTransform(1, 0, 0, 1, 0, 0);
    c3.clearRect(0, 0, w3, h3);
    c3.imageSmoothingEnabled = true;
    c3.drawImage(m2, 0, 0, w2, h2, 0, 0, w3, h3);

    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.globalCompositeOperation = 'screen';
    mainCtx.globalAlpha = bloomAlpha;
    mainCtx.drawImage(m3, 0, 0, w3, h3, destX, destY, destW, destH);
    mainCtx.restore();
  }

  private ensureShaftSprite(primary: string, secondary: string): HTMLCanvasElement | null {
    const key = `${primary}|${secondary}`;
    if (this.shaftSprite && this.shaftSpriteKey === key) return this.shaftSprite;
    const w = 96;
    const h = 96;
    const c = this.ensureCanvas(this.shaftSprite, w, h);
    if (!c) return null;
    const sCtx = c.getContext('2d');
    if (!sCtx) return null;

    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.clearRect(0, 0, w, h);

    // Smooth horizontal Gaussian-like cross profile (zero sharp polygon edges)
    const horiz = sCtx.createLinearGradient(0, 0, w, 0);
    horiz.addColorStop(0, 'rgba(0, 0, 0, 0)');
    horiz.addColorStop(0.22, this.withAlpha(secondary, 0.28));
    horiz.addColorStop(0.5, this.withAlpha(primary, 0.92));
    horiz.addColorStop(0.78, this.withAlpha(secondary, 0.28));
    horiz.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = horiz;
    sCtx.fillRect(0, 0, w, h);

    // Vertical atmospheric dissipation from top canopy down toward ground
    sCtx.globalCompositeOperation = 'destination-in';
    const vert = sCtx.createLinearGradient(0, 0, 0, h);
    vert.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
    vert.addColorStop(0.45, 'rgba(0, 0, 0, 0.58)');
    vert.addColorStop(0.82, 'rgba(0, 0, 0, 0.16)');
    vert.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = vert;
    sCtx.fillRect(0, 0, w, h);
    sCtx.globalCompositeOperation = 'source-over';

    this.shaftSprite = c;
    this.shaftSpriteKey = key;
    return c;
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
    const sprite = this.ensureShaftSprite(atmo.rayColor, atmo.raySecondaryColor);

    mainCtx.save();
    mainCtx.globalCompositeOperation = 'screen';

    const shaftCount = 3;
    const parallaxOffset = ((camX * zoom * 0.1) % (cw * 0.5) + cw * 0.5) % (cw * 0.5);
    const tiltRad = 0.42; // Matches top-left -> bottom-right global sunlight vector

    for (let i = 0; i < shaftCount; i++) {
      const pulse = 0.78 + 0.22 * Math.sin(now * 0.00055 + i * 2.1);
      const baseX = -cw * 0.05 + i * (cw * 0.38) - parallaxOffset * 0.28;
      const beamW = cw * (0.18 + (i % 2) * 0.06);
      const beamAlpha = atmo.rayAlpha * pulse * (i === 1 ? 0.78 : 1);

      if (sprite && typeof mainCtx.drawImage === 'function') {
        mainCtx.save();
        mainCtx.translate(baseX + beamW * 0.5, -24);
        mainCtx.transform(1, 0, tiltRad, 1, 0, 0);
        mainCtx.globalAlpha = beamAlpha;
        mainCtx.drawImage(sprite, -beamW * 0.5, 0, beamW, ch * 0.96);
        mainCtx.restore();
      } else {
        // Fallback path for minimal headless mock contexts
        const g = mainCtx.createLinearGradient(baseX, 0, baseX + cw * 0.25, ch * 0.85);
        g.addColorStop(0, this.withAlpha(atmo.rayColor, beamAlpha));
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        mainCtx.fillStyle = g;
        mainCtx.beginPath();
        mainCtx.moveTo(baseX, -8);
        mainCtx.lineTo(baseX + beamW, -8);
        mainCtx.lineTo(baseX + beamW + ch * tiltRad, ch + 8);
        mainCtx.lineTo(baseX + ch * tiltRad, ch + 8);
        mainCtx.closePath();
        mainCtx.fill();
      }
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
    mainCtx.globalCompositeOperation = 'screen';

    for (let i = 0; i < BOKEH_MOTE_SEEDS.length; i++) {
      const m = BOKEH_MOTE_SEEDS[i];
      const rawX = m.xFrac * cw + tSec * m.speedX - camX * zoom * 0.16 * m.parallax;
      const rawY =
        m.yFrac * ch +
        tSec * m.speedY -
        camY * zoom * 0.16 * m.parallax +
        Math.sin(tSec * 1.1 + m.phase) * 10;
      const sx = ((rawX % cw) + cw) % cw;
      const sy = ((rawY % ch) + ch) % ch;
      const twinkle = 0.32 + 0.68 * (0.5 + 0.5 * Math.sin(tSec * 1.6 + m.phase));

      // Subtle soft halo + tiny warm pollen core (never giant soap bubbles)
      mainCtx.globalAlpha = twinkle * 0.42;
      mainCtx.fillStyle = atmo.bokehHalo;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, m.size * 1.75, 0, Math.PI * 2);
      mainCtx.fill();

      mainCtx.globalAlpha = twinkle * 0.56;
      mainCtx.fillStyle = atmo.bokehCore;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, m.size * 0.58, 0, Math.PI * 2);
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
    // 1. Cohesive top-left warm sunlight wash & subtle cool lower-right atmospheric depth
    mainCtx.save();
    mainCtx.globalCompositeOperation = 'screen';
    const warmWash = mainCtx.createLinearGradient(0, 0, cw * 0.85, ch * 0.85);
    warmWash.addColorStop(0, this.withAlpha(atmo.gradeColor, atmo.gradeAlpha));
    warmWash.addColorStop(0.58, 'rgba(0, 0, 0, 0)');
    warmWash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    mainCtx.fillStyle = warmWash;
    mainCtx.fillRect(0, 0, cw, ch);
    mainCtx.restore();

    mainCtx.save();
    mainCtx.globalCompositeOperation = 'multiply';
    const coolShade = mainCtx.createLinearGradient(cw * 0.35, ch * 0.35, cw, ch);
    coolShade.addColorStop(0, 'rgba(255, 255, 255, 1)');
    coolShade.addColorStop(1, this.blendTowardWhite(atmo.shadowTintColor, 1 - atmo.shadowTintAlpha));
    mainCtx.fillStyle = coolShade;
    mainCtx.fillRect(0, 0, cw, ch);
    mainCtx.restore();

    // 2. Cached perimeter diorama vignette (soft, never opaque black)
    const key = `${cw}x${ch}:${isTavern ? 'tavern' : biome}:${atmo.vignetteAlpha}`;
    if (!this.vignetteCanvas || this.vignetteKey !== key) {
      const vig = this.ensureCanvas(this.vignetteCanvas, cw, ch);
      if (vig) {
        const vCtx = vig.getContext('2d');
        if (vCtx) {
          vCtx.setTransform(1, 0, 0, 1, 0, 0);
          vCtx.clearRect(0, 0, cw, ch);
          const cx = cw * 0.5;
          const cy = ch * 0.5;
          const innerR = Math.min(cw, ch) * 0.44;
          const outerR = Math.hypot(cx, cy) * 1.06;
          const rg = vCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
          rg.addColorStop(0, 'rgba(0, 0, 0, 0)');
          rg.addColorStop(0.72, this.withAlpha(atmo.vignetteColor, atmo.vignetteAlpha * 0.32));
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

  private parseColorRgb(color: string): [number, number, number] {
    const trimmed = color.trim();
    if (trimmed.startsWith('#')) {
      const hex = trimmed.slice(1);
      if (hex.length === 3) {
        return [
          parseInt(hex[0] + hex[0], 16) || 0,
          parseInt(hex[1] + hex[1], 16) || 0,
          parseInt(hex[2] + hex[2], 16) || 0,
        ];
      }
      if (hex.length >= 6) {
        return [
          parseInt(hex.slice(0, 2), 16) || 0,
          parseInt(hex.slice(2, 4), 16) || 0,
          parseInt(hex.slice(4, 6), 16) || 0,
        ];
      }
    }
    const m = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
    }
    return [12, 16, 14];
  }

  private blendTowardWhite(color: string, whiteWeight: number): string {
    const [r, g, b] = this.parseColorRgb(color);
    const w = Math.max(0, Math.min(1, whiteWeight));
    const nr = Math.round(r + (255 - r) * w);
    const ng = Math.round(g + (255 - g) * w);
    const nb = Math.round(b + (255 - b) * w);
    return `rgb(${nr}, ${ng}, ${nb})`;
  }

  private withAlpha(color: string, alpha: number): string {
    const safeAlpha = Math.max(0, Math.min(1, alpha));
    const [r, g, b] = this.parseColorRgb(color);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha.toFixed(3)})`;
  }
}
