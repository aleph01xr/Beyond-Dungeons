import React from 'react';

interface TacticalSkillIconProps {
  tacticalId: string;
  color?: string;
  size?: number;
  className?: string;
}

interface PixelSpan {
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

  outline(outlineColor = '#09080E'): void {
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

const TACTICAL_CACHE = new Map<string, PixelSpan[]>();

function buildTacticalSpans(tacticalId: string, color: string): PixelSpan[] {
  const key = `${tacticalId}:${color}`;
  const cached = TACTICAL_CACHE.get(key);
  if (cached) return cached;

  const p = new PixelSprite16();

  switch (tacticalId) {
    case 'bastion_counter': {
      // Sunforged Kite Shield + golden parry crest
      p.rect(3, 2, 10, 7, '#F59E0B');
      p.rect(4, 9, 8, 2, '#D97706');
      p.rect(5, 11, 6, 2, '#B45309');
      p.rect(7, 13, 2, 1, '#92400E');
      p.outline('#181106');
      // Inner steel plate & radiant sun cross
      p.rect(4, 3, 8, 6, '#334155');
      p.rect(5, 9, 6, 2, '#1E293B');
      p.rect(7, 4, 2, 7, '#FEF08A');
      p.rect(5, 6, 6, 2, '#FDE047');
      p.px(13, 2, '#FFFFFF');
      p.px(14, 3, '#FEF08A');
      break;
    }

    case 'crimson_frenzy': {
      // Twin Crimson War-Axe Crescent + Blood Sparks
      p.rect(7, 3, 2, 11, '#7F1D1D'); // haft
      p.rect(9, 3, 4, 6, '#DC2626'); // right axe blade
      p.rect(12, 2, 2, 8, '#F87171'); // edge
      p.rect(3, 4, 4, 5, '#B91C1C'); // left counter-blade
      p.rect(2, 3, 1, 7, '#FCA5A5');
      p.outline('#1A060A');
      p.rect(7, 4, 1, 9, '#EF4444');
      p.rect(6, 5, 4, 2, '#F59E0B'); // gold collar
      p.px(12, 3, '#FFFFFF');
      p.px(12, 4, '#FFFFFF');
      p.px(3, 12, '#EF4444');
      p.px(13, 12, '#FCA5A5');
      break;
    }

    case 'cyclone_break': {
      // Spinning Stormbreaker Flail + Cyan Lightning Vortex
      p.rect(6, 6, 5, 5, '#0284C7'); // spiked orb
      p.px(8, 4, '#FBBF24'); p.px(8, 12, '#FBBF24');
      p.px(4, 8, '#FBBF24'); p.px(12, 8, '#FBBF24');
      p.outline('#091326');
      p.rect(7, 7, 3, 3, '#38BDF8');
      p.px(7, 7, '#FFFFFF');
      // Swirling cyclone arc pixels
      p.rect(2, 2, 5, 1, '#7DD3FC');
      p.px(2, 3, '#BAE6FD');
      p.rect(9, 13, 5, 1, '#38BDF8');
      p.px(13, 12, '#BAE6FD');
      p.px(13, 3, '#FFFFFF');
      p.px(2, 12, '#38BDF8');
      break;
    }

    case 'black_sun': {
      // Solar Eclipse Orb: dark umbra core ringed in blazing gold
      p.rect(5, 4, 6, 8, '#F59E0B');
      p.rect(4, 5, 8, 6, '#F59E0B');
      // Sunburst rays
      p.rect(7, 1, 2, 2, '#FDE047');
      p.rect(7, 13, 2, 2, '#FDE047');
      p.rect(1, 7, 2, 2, '#FDE047');
      p.rect(13, 7, 2, 2, '#FDE047');
      p.px(3, 3, '#FBBF24'); p.px(12, 3, '#FBBF24');
      p.px(3, 12, '#FBBF24'); p.px(12, 12, '#FBBF24');
      p.outline('#1A1004');
      // Black eclipse core + blazing corona highlight
      p.rect(6, 6, 4, 4, '#181024');
      p.px(5, 6, '#FEF08A'); p.px(6, 5, '#FFFFFF');
      break;
    }

    case 'seraphic_judgment': {
      // Winged Golden Judgment Lance descending
      p.rect(7, 2, 2, 12, '#FEF08A');
      p.rect(4, 5, 8, 2, '#F59E0B');
      p.rect(2, 4, 3, 2, '#FDE047');
      p.rect(11, 4, 3, 2, '#FDE047');
      p.rect(6, 11, 4, 2, '#FACC15');
      p.outline('#241506');
      p.rect(7, 3, 1, 10, '#FFFFFF');
      p.px(7, 14, '#FFFFFF');
      p.px(3, 9, '#FDE047');
      p.px(12, 9, '#FDE047');
      break;
    }

    case 'bulwark_dash': {
      // Iron Shield Charge + Double Impact Chevrons
      p.rect(3, 3, 7, 7, '#94A3B8');
      p.rect(4, 10, 5, 2, '#64748B');
      p.px(6, 12, '#475569');
      // Speed chevrons
      p.px(11, 5, '#FDE047'); p.px(12, 6, '#F59E0B'); p.px(13, 7, '#FDE047');
      p.px(13, 8, '#FDE047'); p.px(12, 9, '#F59E0B'); p.px(11, 10, '#FDE047');
      p.outline('#0F172A');
      p.rect(4, 4, 5, 5, '#475569');
      p.rect(6, 5, 1, 4, '#E2E8F0');
      p.rect(5, 6, 3, 1, '#E2E8F0');
      break;
    }

    case 'frost_volley': {
      // Three Splayed Glacial Arrows
      // Center arrow
      p.rect(2, 7, 10, 2, '#38BDF8');
      p.rect(11, 6, 3, 4, '#BAE6FD');
      // Upper diagonal arrow
      p.px(3, 4, '#7DD3FC'); p.px(5, 4, '#7DD3FC'); p.px(7, 3, '#BAE6FD');
      p.rect(10, 2, 3, 3, '#E0F2FE');
      // Lower diagonal arrow
      p.px(3, 11, '#7DD3FC'); p.px(5, 11, '#7DD3FC'); p.px(7, 12, '#BAE6FD');
      p.rect(10, 11, 3, 3, '#E0F2FE');
      p.outline('#08172E');
      p.px(14, 7, '#FFFFFF');
      p.px(13, 3, '#FFFFFF');
      p.px(13, 12, '#FFFFFF');
      break;
    }

    case 'astral_nova': {
      // Cosmic Starburst Crystal + Orbiting Sparks
      p.rect(7, 2, 2, 12, '#818CF8');
      p.rect(2, 7, 12, 2, '#818CF8');
      p.rect(5, 5, 6, 6, '#6366F1');
      p.outline('#141038');
      p.rect(6, 6, 4, 4, '#C7D2FE');
      p.rect(7, 7, 2, 2, '#FFFFFF');
      p.px(3, 3, '#38BDF8'); p.px(12, 3, '#E0E7FF');
      p.px(3, 12, '#E0E7FF'); p.px(12, 12, '#38BDF8');
      break;
    }

    case 'sanctified_pulse': {
      // Sacred Emerald & Gold Healing Cross + Pulse Brackets
      p.rect(6, 3, 4, 10, '#22C55E');
      p.rect(3, 6, 10, 4, '#22C55E');
      p.outline('#062916');
      p.rect(7, 4, 2, 8, '#86EFAC');
      p.rect(4, 7, 8, 2, '#86EFAC');
      p.rect(7, 7, 2, 2, '#FFFFFF');
      // Corner radiant ticks
      p.px(2, 2, '#FDE047'); p.px(13, 2, '#FDE047');
      p.px(2, 13, '#FDE047'); p.px(13, 13, '#FDE047');
      break;
    }

    case 'arcane_meteor': {
      // Blazing Violet-Amber Falling Meteor
      p.rect(4, 6, 7, 7, '#DC2626');
      p.rect(5, 7, 5, 5, '#F97316');
      // Fiery trail upper-right
      p.rect(9, 3, 3, 3, '#A855F7');
      p.rect(11, 2, 3, 2, '#E9D5FF');
      p.px(7, 3, '#FACC15'); p.px(12, 6, '#FACC15');
      p.outline('#1A0918');
      p.rect(6, 8, 3, 3, '#FACC15');
      p.px(6, 9, '#FEF9C3');
      p.px(3, 13, '#F97316');
      break;
    }

    case 'fireball': {
      // Roaring Crimson-Gold Fireball
      p.rect(4, 5, 8, 8, '#DC2626');
      p.rect(5, 3, 6, 9, '#EA580C');
      p.px(7, 1, '#F97316'); p.px(9, 2, '#FACC15');
      p.outline('#210907');
      p.rect(5, 6, 6, 6, '#F97316');
      p.rect(6, 7, 4, 4, '#FACC15');
      p.rect(7, 8, 2, 2, '#FEF9C3');
      p.px(3, 4, '#FB923C'); p.px(12, 5, '#FDE047');
      break;
    }

    case 'chain_lightning': {
      // Jagged Golden-Yellow Lightning Bolt
      p.rect(8, 1, 4, 2, '#FEF08A');
      p.rect(6, 3, 4, 2, '#FACC15');
      p.rect(4, 5, 4, 2, '#FACC15');
      p.rect(5, 7, 7, 2, '#FDE047');
      p.rect(7, 9, 4, 2, '#FACC15');
      p.rect(5, 11, 4, 2, '#CA8A04');
      p.rect(4, 13, 2, 2, '#FEF08A');
      p.outline('#1A1204');
      p.rect(7, 3, 2, 2, '#FFFFFF');
      p.rect(6, 7, 4, 1, '#FFFFFF');
      p.px(13, 4, '#38BDF8'); p.px(2, 9, '#FEF08A');
      break;
    }

    case 'disintegration': {
      // Violet Prismatic Beam Emitter & Laser Segments
      p.rect(2, 5, 4, 6, '#7C3AED');
      p.rect(6, 6, 8, 4, '#A855F7');
      p.outline('#18082E');
      p.rect(3, 6, 2, 4, '#E9D5FF');
      p.rect(6, 7, 8, 2, '#F5D0FE');
      p.rect(8, 7, 6, 1, '#FFFFFF');
      p.px(11, 4, '#C084FC'); p.px(13, 11, '#C084FC');
      p.px(9, 12, '#E9D5FF');
      break;
    }

    case 'frost_lance': {
      // Sharp Diagonal Glacial Spearhead
      p.rect(10, 2, 4, 4, '#BAE6FD');
      p.rect(8, 4, 4, 4, '#38BDF8');
      p.rect(6, 6, 4, 4, '#0284C7');
      p.rect(4, 8, 4, 4, '#0369A1');
      p.rect(2, 11, 3, 3, '#38BDF8');
      p.outline('#091A33');
      p.px(13, 2, '#FFFFFF'); p.px(12, 3, '#FFFFFF');
      p.px(10, 5, '#E0F2FE'); p.px(8, 7, '#BAE6FD');
      p.px(4, 4, '#BAE6FD'); p.px(11, 11, '#7DD3FC');
      break;
    }

    case 'arcane_orb': {
      // Luminous Turquoise-Blue Plasma Sphere + Orbit Spark
      p.rect(5, 3, 6, 10, '#0284C7');
      p.rect(3, 5, 10, 6, '#0284C7');
      p.outline('#07192E');
      p.rect(5, 5, 6, 6, '#38BDF8');
      p.rect(6, 6, 3, 3, '#BAE6FD');
      p.px(6, 6, '#FFFFFF');
      p.px(2, 3, '#7DD3FC'); p.px(13, 12, '#7DD3FC');
      p.px(13, 3, '#FFFFFF');
      break;
    }

    case 'arcane_barrage':
    default: {
      // Trio of Arcane Magic Bolts
      p.rect(3, 3, 4, 3, '#C084FC');
      p.rect(8, 5, 5, 4, '#E879F9');
      p.rect(3, 10, 4, 3, '#A855F7');
      p.outline('#1A092E');
      p.px(5, 4, '#FFFFFF');
      p.rect(10, 6, 2, 2, '#FFFFFF');
      p.px(5, 11, '#F5D0FE');
      p.px(2, 4, '#7E22CE'); p.px(7, 7, '#C084FC'); p.px(2, 11, '#7E22CE');
      // Fallback subtle accent dot if custom color
      if (color && tacticalId !== 'arcane_barrage') {
        p.px(13, 2, color);
      }
      break;
    }
  }

  const spans = p.toSpans();
  TACTICAL_CACHE.set(key, spans);
  return spans;
}

/**
 * 16x16 crisp pixel-art SVG tactical skill & spell icon renderer.
 */
export const TacticalSkillIcon: React.FC<TacticalSkillIconProps> = ({
  tacticalId,
  color = '#818CF8',
  size = 18,
  className = '',
}) => {
  const spans = buildTacticalSpans(tacticalId, color);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={`pixelated shrink-0 ${className}`}
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};
