export interface StatusPixelSpan {
  x: number;
  y: number;
  w: number;
  fill: string;
}

const GRID = 16;

class PixelSprite16 {
  private readonly buf: (string | null)[][] = Array.from({ length: GRID }, () =>
    Array<string | null>(GRID).fill(null)
  );

  px(x: number, y: number, fill: string): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx >= 0 && rx < GRID && ry >= 0 && ry < GRID) {
      this.buf[ry][rx] = fill;
    }
  }

  get(x: number, y: number): string | null {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx < 0 || rx >= GRID || ry < 0 || ry >= GRID) return null;
    return this.buf[ry][rx];
  }

  rect(x: number, y: number, w: number, h: number, fill: string): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.px(xx, yy, fill);
      }
    }
  }

  outline(outlineColor = '#0A0810'): void {
    const mark: Array<[number, number]> = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (this.buf[y][x] !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          mark.push([x, y]);
        }
      }
    }
    for (const [x, y] of mark) {
      this.buf[y][x] = outlineColor;
    }
  }

  toSpans(): StatusPixelSpan[] {
    const spans: StatusPixelSpan[] = [];
    for (let y = 0; y < GRID; y++) {
      let x = 0;
      while (x < GRID) {
        const fill = this.buf[y][x];
        if (!fill) {
          x++;
          continue;
        }
        let end = x + 1;
        while (end < GRID && this.buf[y][end] === fill) end++;
        spans.push({ x, y, w: end - x, fill });
        x = end;
      }
    }
    return spans;
  }
}

const SPAN_CACHE = new Map<string, StatusPixelSpan[]>();
const CANVAS_CACHE = new Map<string, HTMLCanvasElement>();

export function getStatusIconSpans(statusId: string): StatusPixelSpan[] {
  const cached = SPAN_CACHE.get(statusId);
  if (cached) return cached;

  const p = new PixelSprite16();

  switch (statusId) {
    // --- 10 GUARDIAN / BOSS AFFLICTIONS ---
    case 'guard_broken': {
      // Cracked steel/azure knight shield split cleanly down a jagged fissure
      p.rect(3, 2, 4, 7, '#3B82F6');
      p.rect(9, 2, 4, 7, '#2563EB');
      p.rect(4, 9, 3, 3, '#1D4ED8');
      p.rect(9, 9, 3, 3, '#1E40AF');
      p.px(5, 12, '#1D4ED8');
      p.px(10, 12, '#1E40AF');

      p.outline('#090D1A');

      // Shield highlights & glowing fracture crack
      p.rect(3, 2, 3, 2, '#93C5FD');
      p.rect(10, 2, 3, 2, '#60A5FA');
      p.px(7, 3, '#FFFFFF');
      p.px(8, 5, '#BAE6FD');
      p.px(7, 7, '#FFFFFF');
      p.px(8, 9, '#BAE6FD');
      p.px(7, 11, '#93C5FD');
      break;
    }

    case 'frostbite': {
      // Crystalline frozen snowflake / biting ice star
      p.rect(7, 2, 2, 12, '#0EA5E9');
      p.rect(2, 7, 12, 2, '#0EA5E9');
      p.rect(4, 4, 2, 2, '#38BDF8');
      p.rect(10, 4, 2, 2, '#38BDF8');
      p.rect(4, 10, 2, 2, '#38BDF8');
      p.rect(10, 10, 2, 2, '#38BDF8');

      p.outline('#051221');

      p.rect(7, 3, 1, 10, '#BAE6FD');
      p.rect(3, 7, 10, 1, '#BAE6FD');
      p.rect(7, 7, 2, 2, '#FFFFFF');
      p.px(7, 2, '#FFFFFF');
      p.px(2, 7, '#FFFFFF');
      p.px(13, 8, '#E0F2FE');
      p.px(8, 13, '#E0F2FE');
      break;
    }

    case 'scorched': {
      // Intense scarlet-orange roaring boss flame
      p.rect(7, 2, 2, 3, '#EF4444');
      p.rect(5, 4, 6, 4, '#DC2626');
      p.rect(3, 7, 10, 5, '#EA580C');
      p.rect(4, 12, 8, 2, '#B91C1C');

      p.outline('#1D0604');

      p.rect(6, 5, 4, 6, '#F97316');
      p.rect(6, 8, 4, 4, '#FACC15');
      p.rect(7, 10, 2, 2, '#FEF9C3');
      p.px(4, 4, '#F97316');
      p.px(12, 5, '#FACC15');
      break;
    }

    case 'voidmarked': {
      // Abyssal purple void eye & collapsing rune diamond
      p.rect(6, 3, 4, 2, '#7E22CE');
      p.rect(4, 5, 8, 6, '#9333EA');
      p.rect(2, 7, 12, 2, '#A855F7');
      p.rect(6, 11, 4, 2, '#7E22CE');

      p.outline('#11051D');

      p.rect(5, 6, 6, 4, '#3B0764');
      p.rect(7, 6, 2, 4, '#F0ABFC');
      p.rect(7, 7, 2, 2, '#FFFFFF');
      p.px(3, 7, '#E9D5FF');
      p.px(12, 7, '#E9D5FF');
      break;
    }

    case 'disoriented': {
      // Swirling cosmic indigo vortex spiral & drifting stars
      p.rect(4, 3, 8, 2, '#6366F1');
      p.rect(10, 5, 3, 6, '#818CF8');
      p.rect(4, 11, 8, 2, '#6366F1');
      p.rect(3, 5, 2, 5, '#4F46E5');
      p.rect(6, 6, 4, 2, '#A5B4FC');
      p.rect(6, 8, 2, 2, '#C7D2FE');

      p.outline('#090A1F');

      p.rect(5, 3, 5, 1, '#E0E7FF');
      p.px(7, 7, '#FFFFFF');
      p.px(3, 2, '#FDE047');
      p.px(13, 12, '#FDE047');
      break;
    }

    case 'charmed': {
      // Enchanting luminous rose-gold heart & melody shimmer
      p.rect(3, 4, 4, 4, '#F472B6');
      p.rect(9, 4, 4, 4, '#F472B6');
      p.rect(2, 5, 12, 4, '#EC4899');
      p.rect(4, 9, 8, 2, '#DB2777');
      p.rect(6, 11, 4, 2, '#BE185D');
      p.rect(7, 13, 2, 1, '#9D174D');

      p.outline('#1E0614');

      p.rect(4, 5, 2, 2, '#FDE68A');
      p.px(4, 5, '#FFFFFF');
      p.rect(10, 5, 2, 2, '#FBCFE8');
      p.px(12, 2, '#FDE047');
      p.px(13, 3, '#FEF9C3');
      break;
    }

    case 'ashen_curse': {
      // Cursed ashen-gold skull & mortuary cinder wisps
      p.rect(4, 2, 8, 7, '#9CA3AF');
      p.rect(3, 4, 10, 4, '#D9AA52');
      p.rect(5, 9, 6, 4, '#78716C');

      p.outline('#120D08');

      // Skull highlight, dark eye sockets & golden teeth
      p.rect(5, 3, 5, 2, '#FEF3C7');
      p.rect(5, 6, 2, 2, '#110C08');
      p.rect(9, 6, 2, 2, '#110C08');
      p.px(7, 9, '#110C08');
      p.px(6, 11, '#FDE68A');
      p.px(8, 11, '#FDE68A');
      p.px(10, 11, '#FDE68A');
      break;
    }

    case 'silenced': {
      // Binding magenta-violet arcane padlock / mouth-seal X
      p.rect(5, 2, 6, 4, '#A855F7');
      p.rect(3, 6, 10, 7, '#C026D3');

      p.outline('#16051F');

      // Open shackle arch & sealed X glyph
      p.rect(6, 3, 4, 3, '#16051F');
      p.rect(6, 2, 4, 1, '#F5D0FE');
      p.rect(4, 7, 8, 5, '#86198F');
      p.px(6, 8, '#FFFFFF');
      p.px(9, 8, '#FFFFFF');
      p.rect(7, 9, 2, 1, '#F5D0FE');
      p.px(6, 10, '#FFFFFF');
      p.px(9, 10, '#FFFFFF');
      break;
    }

    case 'impaled': {
      // Piercing golden celestial spearhead skewering downward
      p.rect(7, 1, 2, 5, '#D97706');
      p.rect(5, 5, 6, 2, '#FBBF24');
      p.rect(4, 7, 8, 3, '#F59E0B');
      p.rect(5, 10, 6, 2, '#FBBF24');
      p.rect(6, 12, 4, 2, '#FDE047');
      p.rect(7, 14, 2, 1, '#FFFFFF');

      p.outline('#1A1004');

      p.rect(7, 2, 1, 11, '#FEF9C3');
      p.rect(5, 7, 2, 2, '#FFFFFF');
      p.px(10, 7, '#D97706');
      break;
    }

    case 'condemned': {
      // Judgmental golden wrath sword descending through crimson halo
      p.rect(4, 2, 8, 2, '#FDE047');
      p.rect(7, 4, 2, 9, '#E2E8F0');
      p.rect(5, 5, 6, 2, '#F59E0B');
      p.rect(3, 8, 10, 2, '#DC2626');

      p.outline('#1A0805');

      p.rect(7, 4, 1, 8, '#FFFFFF');
      p.rect(5, 2, 6, 1, '#FEF9C3');
      p.px(4, 8, '#FCA5A5');
      p.px(11, 8, '#FCA5A5');
      p.px(7, 13, '#FFFFFF');
      break;
    }

    // --- 9 COMBAT PROCS (PLAYERS -> ENEMIES & BOSSES) ---
    case 'burn': {
      // Crisp flickering orange campfire flame
      p.rect(7, 2, 2, 3, '#F97316');
      p.rect(5, 5, 6, 4, '#EA580C');
      p.rect(4, 8, 8, 5, '#F97316');
      p.rect(5, 12, 6, 2, '#DC2626');

      p.outline('#1D0903');

      p.rect(6, 7, 4, 5, '#FACC15');
      p.rect(7, 9, 2, 3, '#FEF9C3');
      p.px(11, 4, '#FACC15');
      break;
    }

    case 'freeze': {
      // Faceted cyan glacier ice block / crystal prism
      p.rect(6, 2, 4, 2, '#38BDF8');
      p.rect(4, 4, 8, 8, '#0284C7');
      p.rect(3, 6, 10, 4, '#0EA5E9');
      p.rect(6, 12, 4, 2, '#0369A1');

      p.outline('#051424');

      p.rect(5, 4, 3, 6, '#BAE6FD');
      p.rect(5, 5, 2, 3, '#FFFFFF');
      p.rect(9, 7, 2, 4, '#38BDF8');
      p.px(7, 2, '#E0F2FE');
      break;
    }

    case 'shock': {
      // High-voltage jagged golden lightning bolt
      p.rect(8, 2, 4, 2, '#FEF08A');
      p.rect(6, 4, 5, 3, '#FBBF24');
      p.rect(4, 7, 8, 2, '#FDE047');
      p.rect(7, 9, 4, 3, '#FBBF24');
      p.rect(5, 12, 3, 2, '#F59E0B');

      p.outline('#140E03');

      p.rect(8, 3, 2, 2, '#FFFFFF');
      p.rect(5, 7, 5, 1, '#FFFFFF');
      p.px(8, 10, '#FEF9C3');
      p.px(12, 5, '#38BDF8');
      break;
    }

    case 'poison': {
      // Toxic green venom droplet with rising acid bubbles
      p.rect(7, 2, 2, 3, '#4ADE80');
      p.rect(5, 5, 6, 3, '#22C55E');
      p.rect(4, 8, 8, 5, '#16A34A');
      p.rect(6, 13, 4, 1, '#15803D');
      p.px(3, 4, '#86EFAC');
      p.px(12, 5, '#BEF264');

      p.outline('#04170B');

      p.rect(5, 8, 2, 3, '#BEF264');
      p.px(6, 9, '#FFFFFF');
      p.px(9, 10, '#86EFAC');
      break;
    }

    case 'bleed': {
      // Twin sharp crimson blood drops
      p.rect(5, 3, 2, 3, '#EF4444');
      p.rect(4, 6, 4, 4, '#DC2626');
      p.rect(5, 10, 2, 1, '#991B1B');
      p.rect(10, 6, 2, 2, '#EF4444');
      p.rect(9, 8, 4, 4, '#B91C1C');
      p.rect(10, 12, 2, 1, '#7F1D1D');

      p.outline('#1A0506');

      p.px(5, 6, '#FCA5A5');
      p.px(5, 7, '#FFFFFF');
      p.px(10, 8, '#FCA5A5');
      break;
    }

    case 'stun': {
      // Twin golden dizzy stars & impact sparks
      p.rect(4, 4, 3, 3, '#FACC15');
      p.rect(10, 5, 3, 3, '#F59E0B');
      p.rect(7, 9, 4, 4, '#FDE047');

      p.outline('#1A1104');

      p.px(5, 3, '#FEF9C3');
      p.px(5, 5, '#FFFFFF');
      p.px(11, 6, '#FFFFFF');
      p.rect(8, 10, 2, 2, '#FFFFFF');
      p.px(3, 10, '#C084FC');
      p.px(13, 11, '#C084FC');
      break;
    }

    case 'slow': {
      // Heavy frost-bound iron anchor / weighted ice shackle
      p.rect(6, 2, 4, 3, '#7DD3FC');
      p.rect(7, 5, 2, 4, '#38BDF8');
      p.rect(4, 9, 8, 4, '#0284C7');
      p.rect(5, 13, 6, 1, '#0369A1');

      p.outline('#051424');

      p.rect(7, 3, 2, 1, '#051424');
      p.rect(5, 9, 6, 2, '#BAE6FD');
      p.px(5, 9, '#FFFFFF');
      p.px(3, 6, '#E0F2FE');
      p.px(12, 6, '#E0F2FE');
      break;
    }

    case 'silence': {
      // Crossed violet seal bar over arcane rune
      p.rect(4, 3, 8, 9, '#9333EA');

      p.outline('#13051F');

      p.rect(5, 4, 6, 7, '#4C1D95');
      // Diagonal slash across rune
      p.px(4, 4, '#F5D0FE');
      p.px(5, 5, '#FFFFFF');
      p.px(6, 6, '#F5D0FE');
      p.px(7, 7, '#FFFFFF');
      p.px(8, 8, '#F5D0FE');
      p.px(9, 9, '#FFFFFF');
      p.px(10, 10, '#F5D0FE');
      p.px(11, 11, '#E879F9');
      break;
    }

    case 'marked': {
      // Glowing amber Hunter Quarry sniper crosshair reticle
      p.rect(7, 2, 2, 3, '#FBBF24');
      p.rect(7, 11, 2, 3, '#FBBF24');
      p.rect(2, 7, 3, 2, '#FBBF24');
      p.rect(11, 7, 3, 2, '#FBBF24');
      p.rect(4, 4, 8, 8, '#D97706');

      p.outline('#1A0F03');

      // Hollow ring interior + bright center dot
      p.rect(5, 5, 6, 6, '#1A0F03');
      p.rect(7, 7, 2, 2, '#FEF08A');
      p.px(7, 7, '#FFFFFF');
      p.px(7, 3, '#FEF9C3');
      p.px(3, 7, '#FEF9C3');
      break;
    }

    default: {
      // Generic arcane orb status fallback
      p.rect(5, 4, 6, 8, '#64748B');
      p.rect(4, 5, 8, 6, '#94A3B8');
      p.outline('#0A0810');
      p.rect(6, 6, 4, 4, '#E2E8F0');
      p.px(6, 6, '#FFFFFF');
      break;
    }
  }

  const spans = p.toSpans();
  SPAN_CACHE.set(statusId, spans);
  return spans;
}

function getStatusOffscreenCanvas(statusId: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cached = CANVAS_CACHE.get(statusId);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  const octx = canvas.getContext('2d');
  if (!octx) return null;

  const spans = getStatusIconSpans(statusId);
  for (const s of spans) {
    octx.fillStyle = s.fill;
    octx.fillRect(s.x, s.y, s.w, 1);
  }
  CANVAS_CACHE.set(statusId, canvas);
  return canvas;
}

/**
 * Draws a crisp 16x16 pixel-art status effect icon onto a 2D canvas context.
 */
export function drawStatusPixelIcon(
  ctx: CanvasRenderingContext2D,
  statusId: string,
  dx: number,
  dy: number,
  size: number = 14
): void {
  const sprite = getStatusOffscreenCanvas(statusId);
  const px = Math.round(dx);
  const py = Math.round(dy);
  const ps = Math.round(size);

  if (sprite) {
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, 0, 0, GRID, GRID, px, py, ps, ps);
    ctx.imageSmoothingEnabled = prevSmooth;
    return;
  }

  // Headless / fallback rect draw
  const spans = getStatusIconSpans(statusId);
  const scale = ps / GRID;
  for (const s of spans) {
    ctx.fillStyle = s.fill;
    ctx.fillRect(
      px + Math.round(s.x * scale),
      py + Math.round(s.y * scale),
      Math.max(1, Math.round(s.w * scale)),
      Math.max(1, Math.round(scale))
    );
  }
}
