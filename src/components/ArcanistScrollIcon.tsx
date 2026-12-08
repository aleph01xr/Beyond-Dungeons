import React from 'react';
import type { ArcanistSpellId } from '../shared/arcanist.ts';

interface ArcanistScrollIconProps {
  scrollId: ArcanistSpellId | string;
  size?: number;
  className?: string;
}

interface PixelSpan {
  x: number;
  y: number;
  w: number;
  fill: string;
}

const GRID = 24;

class PixelSprite24 {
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

  toSpans(): PixelSpan[] {
    const spans: PixelSpan[] = [];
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

interface ScrollPaperTheme {
  paperLight: string;
  paperBase: string;
  paperShadow: string;
  rollerTip: string;
  rollerWood: string;
  ribbon: string;
  ribbonHi: string;
  outline: string;
}

function drawUnfurledScrollBase(p: PixelSprite24, t: ScrollPaperTheme): void {
  // Diagonal / upright partially-unfurled parchment body
  // Top roller rod + finials
  p.rect(3, 4, 15, 3, t.rollerWood);
  p.rect(2, 5, 2, 1, t.rollerTip);
  p.rect(17, 5, 2, 1, t.rollerTip);
  p.rect(4, 3, 13, 1, t.paperLight);
  // Main parchment sheet
  p.rect(5, 7, 11, 10, t.paperBase);
  p.rect(5, 7, 2, 10, t.paperLight);
  p.rect(14, 7, 2, 10, t.paperShadow);
  // Bottom curled roller
  p.rect(3, 17, 15, 3, t.rollerWood);
  p.rect(2, 18, 2, 1, t.rollerTip);
  p.rect(17, 18, 2, 1, t.rollerTip);
  p.rect(5, 17, 11, 1, t.paperShadow);
  // Clasp ribbon band across lower parchment
  p.rect(5, 14, 11, 2, t.ribbon);
  p.rect(9, 13, 3, 3, t.ribbonHi);

  p.outline(t.outline);

  // Subtle top roller bevel gleam
  p.rect(4, 4, 12, 1, t.rollerTip);
  p.rect(4, 17, 12, 1, t.rollerTip);
}

const SCROLL_CACHE = new Map<string, PixelSpan[]>();

function buildScrollSpans(scrollId: string): PixelSpan[] {
  const cached = SCROLL_CACHE.get(scrollId);
  if (cached) return cached;

  const p = new PixelSprite24();

  switch (scrollId) {
    case 'fireball': {
      // Scorched Warm Amber Parchment + Crimson Seal + Roaring Fireball Plume on right
      drawUnfurledScrollBase(p, {
        paperLight: '#FEF3C7',
        paperBase: '#FDE68A',
        paperShadow: '#D97706',
        rollerTip: '#F59E0B',
        rollerWood: '#78350F',
        ribbon: '#DC2626',
        ribbonHi: '#FCA5A5',
        outline: '#1F0B05',
      });
      // Flame glyph on parchment
      p.rect(9, 8, 3, 4, '#EA580C');
      p.rect(10, 9, 1, 3, '#FACC15');
      // Blazing fireball orb & rising flames breaking out upper-right
      p.rect(14, 8, 7, 7, '#DC2626');
      p.rect(15, 6, 5, 8, '#EA580C');
      p.rect(16, 4, 3, 3, '#F97316');
      p.px(18, 2, '#FACC15');
      p.outline('#1F0B05');
      p.rect(15, 9, 5, 5, '#F97316');
      p.rect(16, 10, 3, 3, '#FACC15');
      p.px(17, 11, '#FEF9C3');
      p.px(13, 5, '#FB923C');
      p.px(21, 7, '#FDE047');
      break;
    }

    case 'disintegration': {
      // Obsidian-Violet Arcane Scroll + Prismatic Crystal Emitter + Laser Ray
      drawUnfurledScrollBase(p, {
        paperLight: '#E9D5FF',
        paperBase: '#C084FC',
        paperShadow: '#7E22CE',
        rollerTip: '#D8B4FE',
        rollerWood: '#3B0764',
        ribbon: '#4C1D95',
        ribbonHi: '#F0ABFC',
        outline: '#130521',
      });
      // Violet crystal rune core
      p.rect(6, 9, 4, 4, '#581C87');
      p.rect(7, 10, 2, 2, '#F5D0FE');
      // Concentrated disintegration laser beam cutting across to top-right
      p.rect(9, 9, 12, 3, '#A855F7');
      p.rect(11, 8, 11, 5, '#9333EA');
      p.outline('#130521');
      p.rect(9, 10, 12, 1, '#FFFFFF');
      p.rect(10, 9, 10, 1, '#F5D0FE');
      p.px(22, 10, '#FFFFFF');
      p.px(15, 6, '#E879F9');
      p.px(18, 14, '#C084FC');
      break;
    }

    case 'frost_lance': {
      // Glacial Silver-Blue Parchment + Piercing Ice Spearhead
      drawUnfurledScrollBase(p, {
        paperLight: '#F0F9FF',
        paperBase: '#BAE6FD',
        paperShadow: '#0284C7',
        rollerTip: '#E0F2FE',
        rollerWood: '#1E3A8A',
        ribbon: '#0369A1',
        ribbonHi: '#7DD3FC',
        outline: '#061529',
      });
      // Diagonal jagged frost lance piercing through the scroll
      p.rect(6, 13, 3, 3, '#0284C7');
      p.rect(8, 11, 4, 4, '#38BDF8');
      p.rect(11, 8, 4, 4, '#7DD3FC');
      p.rect(14, 5, 5, 5, '#BAE6FD');
      p.rect(17, 3, 4, 4, '#E0F2FE');
      p.outline('#061529');
      p.px(20, 3, '#FFFFFF');
      p.px(19, 4, '#FFFFFF');
      p.px(16, 6, '#FFFFFF');
      p.px(13, 9, '#E0F2FE');
      p.px(10, 12, '#BAE6FD');
      p.px(19, 12, '#7DD3FC');
      p.px(7, 7, '#E0F2FE');
      break;
    }

    case 'chain_lightning': {
      // Storm-Slate Parchment + Golden Brass Caps + Jagged Yellow Lightning Arc
      drawUnfurledScrollBase(p, {
        paperLight: '#FEF9C3',
        paperBase: '#CBD5E1',
        paperShadow: '#475569',
        rollerTip: '#FACC15',
        rollerWood: '#334155',
        ribbon: '#CA8A04',
        ribbonHi: '#FEF08A',
        outline: '#090C18',
      });
      // Jagged high-voltage golden lightning bolt arcing across the scroll
      p.rect(14, 3, 5, 3, '#FEF08A');
      p.rect(12, 6, 5, 3, '#FACC15');
      p.rect(9, 9, 8, 2, '#FDE047');
      p.rect(13, 11, 5, 3, '#FACC15');
      p.rect(11, 14, 4, 3, '#EAB308');
      p.rect(10, 17, 2, 2, '#FEF08A');
      p.outline('#090C18');
      p.rect(15, 4, 2, 2, '#FFFFFF');
      p.rect(11, 9, 4, 1, '#FFFFFF');
      p.px(6, 9, '#38BDF8');
      p.px(20, 9, '#FEF08A');
      break;
    }

    case 'arcane_meteor': {
      // Charred Plum Parchment + Falling Crimson/Magenta Meteorite
      drawUnfurledScrollBase(p, {
        paperLight: '#FCE7F3',
        paperBase: '#E9D5FF',
        paperShadow: '#86198F',
        rollerTip: '#F472B6',
        rollerWood: '#4A044E',
        ribbon: '#9D174D',
        ribbonHi: '#FDE047',
        outline: '#1A0618',
      });
      // Meteor tail streaks (upper right)
      p.rect(15, 3, 4, 3, '#E879F9');
      p.rect(17, 2, 4, 2, '#F5D0FE');
      // Heavy molten meteor rock
      p.rect(10, 7, 8, 8, '#BE123C');
      p.rect(11, 8, 6, 6, '#EA580C');
      p.outline('#1A0618');
      p.rect(12, 9, 4, 4, '#FACC15');
      p.rect(12, 9, 2, 2, '#FEF9C3');
      p.px(8, 15, '#F97316');
      p.px(19, 15, '#FDE047');
      break;
    }

    case 'arcane_orb': {
      // Deep Celestial Indigo Parchment + Luminous Cyan-Indigo Plasma Sphere
      drawUnfurledScrollBase(p, {
        paperLight: '#E0E7FF',
        paperBase: '#A5B4FC',
        paperShadow: '#4338CA',
        rollerTip: '#38BDF8',
        rollerWood: '#1E1B4B',
        ribbon: '#312E81',
        ribbonHi: '#7DD3FC',
        outline: '#07091F',
      });
      // Glowing floating plasma orb
      p.rect(11, 6, 8, 8, '#0284C7');
      p.rect(10, 7, 10, 6, '#0284C7');
      p.outline('#07091F');
      p.rect(12, 7, 6, 6, '#38BDF8');
      p.rect(13, 8, 4, 4, '#BAE6FD');
      p.rect(13, 8, 2, 2, '#FFFFFF');
      // Orbiting rune sparkles
      p.px(8, 7, '#7DD3FC');
      p.px(21, 5, '#FFFFFF');
      p.px(20, 15, '#818CF8');
      break;
    }

    case 'arcane_barrage':
    default: {
      // Royal Sapphire Parchment + 3 Fanned Arcane Magic Missiles
      drawUnfurledScrollBase(p, {
        paperLight: '#DBEAFE',
        paperBase: '#93C5FD',
        paperShadow: '#1D4ED8',
        rollerTip: '#60A5FA',
        rollerWood: '#172554',
        ribbon: '#1E40AF',
        ribbonHi: '#E879F9',
        outline: '#060D24',
      });
      // Three distinct splayed bolts
      p.rect(12, 4, 6, 3, '#60A5FA');
      p.rect(14, 9, 7, 3, '#E879F9');
      p.rect(12, 14, 6, 3, '#818CF8');
      p.outline('#060D24');
      p.rect(15, 5, 2, 1, '#FFFFFF');
      p.rect(18, 10, 2, 1, '#FFFFFF');
      p.rect(15, 15, 2, 1, '#FFFFFF');
      p.px(9, 6, '#93C5FD');
      p.px(10, 10, '#F5D0FE');
      p.px(9, 15, '#A5B4FC');
      break;
    }
  }

  const spans = p.toSpans();
  SCROLL_CACHE.set(scrollId, spans);
  return spans;
}

/**
 * 24x24 pixel-art Ancient Scroll icon with distinct parchment/elemental design per scroll spell.
 */
export const ArcanistScrollIcon: React.FC<ArcanistScrollIconProps> = ({
  scrollId,
  size = 32,
  className = '',
}) => {
  const spans = buildScrollSpans(scrollId);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      shapeRendering="crispEdges"
      className={`pixelated shrink-0 pointer-events-none ${className}`}
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};

export const ArcanistScrollFrame: React.FC<{
  scrollId: ArcanistSpellId | string;
  accent?: string;
  size?: number;
  boxSize?: number;
  className?: string;
}> = ({ scrollId, accent = '#818CF8', size = 34, boxSize = 46, className = '' }) => (
  <div
    className={`relative flex items-center justify-center shrink-0 bg-[#12111A] border-2 shadow-[inset_0_2px_0_rgba(255,255,255,0.06),inset_0_-2px_0_rgba(0,0,0,0.6)] ${className}`}
    style={{
      width: boxSize,
      height: boxSize,
      borderColor: accent,
      backgroundImage: `radial-gradient(circle at 50% 45%, ${accent}2E 0%, rgba(18,17,26,0.96) 74%)`,
    }}
  >
    <span className="absolute top-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: accent }} />
    <span className="absolute top-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: accent }} />
    <span className="absolute bottom-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: accent }} />
    <span className="absolute bottom-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: accent }} />
    <ArcanistScrollIcon scrollId={scrollId} size={size} />
  </div>
);
