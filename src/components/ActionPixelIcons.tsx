import React from 'react';
import type { HeroClassId } from '../shared/types.ts';

interface PixelSpan {
  x: number;
  y: number;
  w: number;
  fill: string;
}

class GridSprite {
  private readonly size: number;
  private readonly buf: (string | null)[][];

  constructor(size: number) {
    this.size = size;
    this.buf = Array.from({ length: size }, () => Array<string | null>(size).fill(null));
  }

  px(x: number, y: number, fill: string): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx >= 0 && rx < this.size && ry >= 0 && ry < this.size) {
      this.buf[ry][rx] = fill;
    }
  }

  get(x: number, y: number): string | null {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx < 0 || rx >= this.size || ry < 0 || ry >= this.size) return null;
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
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) {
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
    for (let y = 0; y < this.size; y++) {
      let x = 0;
      while (x < this.size) {
        const fill = this.buf[y][x];
        if (!fill) {
          x++;
          continue;
        }
        let end = x + 1;
        while (end < this.size && this.buf[y][end] === fill) end++;
        spans.push({ x, y, w: end - x, fill });
        x = end;
      }
    }
    return spans;
  }
}

const ACTION_CACHE = new Map<string, PixelSpan[]>();

function getCachedSpans(key: string, size: number, draw: (p: GridSprite) => void): PixelSpan[] {
  const existing = ACTION_CACHE.get(key);
  if (existing) return existing;
  const sprite = new GridSprite(size);
  draw(sprite);
  const spans = sprite.toSpans();
  ACTION_CACHE.set(key, spans);
  return spans;
}

const SpanSvg: React.FC<{
  spans: PixelSpan[];
  gridSize: number;
  size: number | string;
  className?: string;
}> = ({ spans, gridSize, size, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox={`0 0 ${gridSize} ${gridSize}`}
    shapeRendering="crispEdges"
    className={`pixelated shrink-0 pointer-events-none ${className}`}
    aria-hidden="true"
  >
    {spans.map((s, idx) => (
      <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
    ))}
  </svg>
);

export type PixelPadTheme =
  | 'stone'
  | 'gold'
  | 'crimson'
  | 'arcane'
  | 'azure'
  | 'emerald'
  | 'silenced'
  | 'cooldown'
  | 'cancel';

interface PadPalette {
  outer: string;
  bevelLight: string;
  bevelDark: string;
  rim: string;
  fill: string;
  rivet: string;
}

const PAD_PALETTES: Record<PixelPadTheme, PadPalette> = {
  stone: {
    outer: '#09080E',
    bevelLight: '#6F6C87',
    bevelDark: '#232130',
    rim: '#4A4760',
    fill: '#262434',
    rivet: '#9E9BB3',
  },
  gold: {
    outer: '#140E05',
    bevelLight: '#FEF08A',
    bevelDark: '#92400E',
    rim: '#F59E0B',
    fill: '#3B2810',
    rivet: '#FFFBEB',
  },
  crimson: {
    outer: '#180507',
    bevelLight: '#FCA5A5',
    bevelDark: '#7F1D1D',
    rim: '#EF4444',
    fill: '#991B1B',
    rivet: '#FEE2E2',
  },
  arcane: {
    outer: '#0E091E',
    bevelLight: '#C7D2FE',
    bevelDark: '#3730A3',
    rim: '#818CF8',
    fill: '#262344',
    rivet: '#E0E7FF',
  },
  azure: {
    outer: '#071426',
    bevelLight: '#BAE6FD',
    bevelDark: '#075985',
    rim: '#38BDF8',
    fill: '#132B47',
    rivet: '#E0F2FE',
  },
  emerald: {
    outer: '#061D10',
    bevelLight: '#86EFAC',
    bevelDark: '#166534',
    rim: '#22C55E',
    fill: '#143222',
    rivet: '#DCFCE7',
  },
  silenced: {
    outer: '#140822',
    bevelLight: '#D8B4FE',
    bevelDark: '#4C1D95',
    rim: '#A855F7',
    fill: '#241538',
    rivet: '#F3E8FF',
  },
  cooldown: {
    outer: '#07070C',
    bevelLight: '#424054',
    bevelDark: '#13121A',
    rim: '#2B2938',
    fill: '#171620',
    rivet: '#5E5B73',
  },
  cancel: {
    outer: '#180508',
    bevelLight: '#FECACA',
    bevelDark: '#7F1D1D',
    rim: '#EF4444',
    fill: '#45121B',
    rivet: '#FFFFFF',
  },
};

function drawSteppedOctagon(p: GridSprite, inset: number, size: number, fill: string): void {
  const max = size - 1 - inset;
  const cut = Math.max(2, Math.round(size * 0.14));
  for (let y = inset; y <= max; y++) {
    const dyTop = y - inset;
    const dyBot = max - y;
    const edgeInset = dyTop < cut ? cut - dyTop : dyBot < cut ? cut - dyBot : 0;
    const x0 = inset + edgeInset;
    const x1 = max - edgeInset;
    if (x1 >= x0) {
      p.rect(x0, y, x1 - x0 + 1, 1, fill);
    }
  }
}

/**
 * 24x24 crisp stepped-pixel octagonal arcade button housing.
 * Replaces smooth CSS rounded-full circles with authentic 16-bit pixel bevels.
 */
export const PixelPadBackdrop: React.FC<{
  theme: PixelPadTheme;
  active?: boolean;
  customRim?: string;
}> = ({ theme, active = false, customRim }) => {
  const pal = PAD_PALETTES[theme];
  const rimColor = customRim || pal.rim;
  const key = `pad24:${theme}:${active ? '1' : '0'}:${rimColor}`;
  const spans = getCachedSpans(key, 24, (p) => {
    // 1. Dark pixel outer ring
    drawSteppedOctagon(p, 0, 24, pal.outer);
    // 2. Stepped rim ring
    drawSteppedOctagon(p, 1, 24, active ? pal.bevelLight : rimColor);
    // 3. Inner pixel shadow/highlight bevel
    drawSteppedOctagon(p, 2, 24, pal.bevelDark);
    p.rect(5, 2, 14, 1, pal.bevelLight);
    p.rect(3, 3, 2, 1, pal.bevelLight);
    p.rect(2, 5, 1, 12, pal.bevelLight);
    // 4. Center pad well
    drawSteppedOctagon(p, 3, 24, pal.fill);
    // 5. Pixel corner rivets
    p.px(4, 4, pal.rivet);
    p.px(19, 4, pal.rivet);
    p.px(4, 19, pal.bevelDark);
    p.px(19, 19, pal.bevelDark);
  });

  return (
    <svg
      viewBox="0 0 24 24"
      shapeRendering="crispEdges"
      className="pixelated absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};

/**
 * 32x32 stepped-pixel octagonal virtual joystick base socket with 4-way cardinal ticks.
 */
export const PixelJoystickSocketSvg: React.FC<{ active?: boolean }> = ({ active = false }) => {
  const key = `joySocket32:${active ? '1' : '0'}`;
  const spans = getCachedSpans(key, 32, (p) => {
    drawSteppedOctagon(p, 0, 32, '#08070D');
    drawSteppedOctagon(p, 1, 32, active ? '#D9AA52' : '#5B5872');
    drawSteppedOctagon(p, 2, 32, '#282638');
    // Top-left pixel bevel gleam
    p.rect(7, 1, 18, 1, active ? '#FEF08A' : '#8582A1');
    p.rect(1, 7, 1, 18, active ? '#FCD34D' : '#716E8B');
    // Deep socket well
    drawSteppedOctagon(p, 3, 32, '#14131D');
    // Subtle inner socket ring
    drawSteppedOctagon(p, 8, 32, '#1C1B28');
    drawSteppedOctagon(p, 9, 32, '#14131D');
    // Cardinal pixel directional pips (N, S, W, E)
    const pip = active ? '#FCD34D' : '#7C7894';
    p.rect(15, 4, 2, 2, pip); p.px(14, 5, pip); p.px(17, 5, pip); // N arrow
    p.rect(15, 26, 2, 2, pip); p.px(14, 26, pip); p.px(17, 26, pip); // S arrow
    p.rect(4, 15, 2, 2, pip); p.px(5, 14, pip); p.px(5, 17, pip); // W arrow
    p.rect(26, 15, 2, 2, pip); p.px(26, 14, pip); p.px(26, 17, pip); // E arrow
    // Center pixel cross
    p.rect(14, 15, 4, 2, '#2B293B');
    p.rect(15, 14, 2, 4, '#2B293B');
  });

  return (
    <svg
      viewBox="0 0 32 32"
      shapeRendering="crispEdges"
      className="pixelated absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};

/**
 * 16x16 stepped-pixel octagonal thumb puck for the virtual joystick & aim knob.
 */
export const PixelJoystickKnobSvg: React.FC<{
  active?: boolean;
  tint?: string;
}> = ({ active = false, tint }) => {
  const key = `joyKnob16:${active ? '1' : '0'}:${tint || 'default'}`;
  const spans = getCachedSpans(key, 16, (p) => {
    const rim = tint || (active ? '#F59E0B' : '#9490AB');
    const body = tint || (active ? '#B45309' : '#6A6780');
    const hi = active ? '#FEF08A' : '#D5D2E4';
    const lo = active ? '#713F12' : '#353345';
    drawSteppedOctagon(p, 0, 16, '#09080E');
    drawSteppedOctagon(p, 1, 16, rim);
    drawSteppedOctagon(p, 2, 16, body);
    p.rect(4, 1, 8, 1, hi);
    p.rect(1, 4, 1, 8, hi);
    p.rect(4, 14, 8, 1, lo);
    p.rect(14, 4, 1, 8, lo);
    // Crisp 4x4 center stud
    p.rect(6, 6, 4, 4, lo);
    p.rect(6, 6, 3, 3, active ? '#FEF9C3' : '#EBE9F5');
    p.px(6, 6, '#FFFFFF');
  });

  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className="pixelated w-full h-full pointer-events-none"
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};

/**
 * Per-class 16x16 pixel-art Ultimate skill icons.
 */
export const UltimateSkillIcon: React.FC<{
  heroClass: HeroClassId;
  size?: number;
  className?: string;
}> = ({ heroClass, size = 24, className = '' }) => {
  const spans = getCachedSpans(`ult:${heroClass}`, 16, (p) => {
    switch (heroClass) {
      case 'vanguard': {
        // Aegis Ward: Fortified Sapphire-Gold Bastion Shield + Deflecting Barrier Spark
        p.rect(4, 2, 8, 1, '#FACC15');
        p.rect(3, 3, 10, 7, '#2563EB');
        p.rect(4, 10, 8, 2, '#1D4ED8');
        p.rect(5, 12, 6, 1, '#1E40AF');
        p.rect(6, 13, 4, 1, '#1E3A8A');
        p.rect(7, 14, 2, 1, '#1E3A8A');
        p.outline('#090E21');
        // Gold ward trim & crown
        p.rect(4, 2, 8, 1, '#FEF08A');
        p.rect(3, 3, 10, 1, '#F59E0B');
        p.rect(3, 4, 1, 6, '#F59E0B');
        p.rect(12, 4, 1, 6, '#D97706');
        p.px(4, 10, '#F59E0B'); p.px(11, 10, '#D97706');
        p.px(4, 11, '#D97706'); p.px(11, 11, '#B45309');
        p.px(5, 12, '#D97706'); p.px(10, 12, '#B45309');
        p.px(6, 13, '#B45309'); p.px(9, 13, '#92400E');
        p.rect(7, 14, 2, 1, '#D97706');
        // Beveled azure shield plate
        p.rect(4, 4, 4, 6, '#3B82F6');
        p.rect(5, 10, 3, 2, '#2563EB');
        p.rect(6, 12, 2, 1, '#2563EB');
        p.rect(4, 4, 2, 3, '#60A5FA');
        p.px(4, 4, '#BAE6FD');
        p.rect(8, 4, 4, 6, '#1D4ED8');
        p.rect(8, 10, 3, 2, '#1E40AF');
        p.rect(8, 12, 2, 1, '#1E3A8A');
        // Central silver-white sanctuary diamond ward boss
        p.rect(7, 5, 2, 6, '#E0F2FE');
        p.rect(6, 7, 4, 2, '#FFFFFF');
        p.px(7, 6, '#FFFFFF'); p.px(8, 6, '#FFFFFF');
        p.px(7, 9, '#BAE6FD'); p.px(8, 9, '#BAE6FD');
        // Left azure barrier halo arc
        p.px(2, 3, '#7DD3FC');
        p.px(1, 5, '#38BDF8');
        p.px(1, 6, '#7DD3FC');
        p.px(1, 7, '#7DD3FC');
        p.px(1, 8, '#38BDF8');
        p.px(2, 10, '#38BDF8');
        // Deflected projectile spark glancing off upper-right shield rim
        p.px(11, 4, '#E0F2FE');
        p.px(12, 4, '#FFFFFF');
        p.px(12, 5, '#BAE6FD');
        p.px(13, 4, '#7DD3FC');
        p.px(14, 2, '#FFFFFF');
        p.px(15, 1, '#38BDF8');
        p.px(14, 5, '#BAE6FD');
        p.px(15, 6, '#7DD3FC');
        break;
      }
      case 'ranger': {
        // Arrow Tempest: Three Emerald-Gold Arrows Raining From Storm Crest
        p.rect(2, 2, 12, 3, '#F59E0B');
        // Left, center, right descending arrows
        p.rect(3, 6, 2, 5, '#34D399'); p.rect(2, 10, 4, 2, '#6EE7B7'); p.px(3, 12, '#FFFFFF');
        p.rect(7, 5, 2, 7, '#FACC15'); p.rect(6, 11, 4, 2, '#FEF08A'); p.px(7, 13, '#FFFFFF');
        p.rect(11, 6, 2, 5, '#34D399'); p.rect(10, 10, 4, 2, '#6EE7B7'); p.px(11, 12, '#FFFFFF');
        p.outline('#071B14');
        p.rect(3, 2, 10, 1, '#FEF08A');
        p.px(7, 14, '#FFFFFF');
        break;
      }
      case 'arcanist': {
        // Chrono Well: Astral Golden Hourglass & Cyan Time Vortex
        p.rect(4, 2, 8, 2, '#F59E0B'); // top cap
        p.rect(4, 12, 8, 2, '#F59E0B'); // bottom cap
        p.rect(5, 4, 6, 3, '#38BDF8'); // upper glass
        p.rect(6, 7, 4, 2, '#BAE6FD'); // waist
        p.rect(5, 9, 6, 3, '#0284C7'); // lower glass
        p.outline('#0A1229');
        p.rect(5, 2, 6, 1, '#FEF08A');
        p.rect(5, 13, 6, 1, '#FBBF24');
        p.rect(6, 5, 2, 2, '#FFFFFF');
        p.rect(7, 10, 2, 2, '#7DD3FC');
        p.px(2, 7, '#C084FC'); p.px(13, 8, '#38BDF8');
        break;
      }
      case 'cleric': {
        // Sanctuary: Radiant Angel Wings + Golden Halo Cross
        p.rect(7, 2, 2, 12, '#FACC15');
        p.rect(5, 5, 6, 2, '#FACC15');
        // Left wing
        p.rect(2, 4, 3, 5, '#FEF08A');
        p.rect(3, 8, 3, 3, '#FDE047');
        // Right wing
        p.rect(11, 4, 3, 5, '#FEF08A');
        p.rect(10, 8, 3, 3, '#FDE047');
        p.outline('#1E1305');
        p.rect(7, 3, 2, 9, '#FFFFFF');
        p.rect(6, 5, 4, 1, '#FEF08A');
        p.px(3, 12, '#34D399'); p.px(12, 12, '#34D399');
        break;
      }
    }
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * Per-class 16x16 pixel-art Basic Attack icon (sword / bow / arcane wand / mace).
 */
export const AttackActionIcon: React.FC<{
  heroClass: HeroClassId;
  size?: number;
  className?: string;
}> = ({ heroClass, size = 28, className = '' }) => {
  const spans = getCachedSpans(`atk:${heroClass}`, 16, (p) => {
    switch (heroClass) {
      case 'ranger': {
        // Curved Ashwood Bow + Emerald Tipped Arrow
        p.rect(9, 2, 2, 2, '#B45309');
        p.rect(11, 4, 2, 8, '#92400E');
        p.rect(9, 12, 2, 2, '#B45309');
        p.rect(8, 4, 1, 8, '#E2E8F0'); // string
        p.rect(3, 7, 10, 2, '#F59E0B'); // shaft
        p.rect(12, 6, 3, 4, '#34D399'); // tip
        p.outline('#120D08');
        p.px(14, 7, '#FFFFFF'); p.px(14, 8, '#FFFFFF');
        p.px(2, 6, '#34D399'); p.px(2, 9, '#34D399');
        break;
      }
      case 'arcanist': {
        // Diagonal Arcane Staff/Wand with Sparkling Sky-Blue Crystal
        for (let i = 0; i < 8; i++) {
          p.rect(3 + i, 12 - i, 2, 2, '#7C3AED');
        }
        p.rect(10, 2, 4, 4, '#38BDF8');
        p.outline('#0D0824');
        p.rect(11, 3, 2, 2, '#FFFFFF');
        p.px(7, 2, '#FDE047'); p.px(14, 7, '#BAE6FD');
        p.px(2, 13, '#F59E0B');
        break;
      }
      case 'cleric': {
        // Radiant Dawnstar Mace
        for (let i = 0; i < 7; i++) {
          p.rect(3 + i, 12 - i, 2, 2, '#B45309');
        }
        p.rect(8, 2, 5, 5, '#F59E0B');
        p.px(10, 1, '#FEF08A'); p.px(14, 4, '#FEF08A'); p.px(7, 4, '#FEF08A');
        p.outline('#1A1006');
        p.rect(9, 3, 3, 3, '#FEF08A');
        p.px(10, 3, '#FFFFFF');
        p.px(2, 13, '#FDE047');
        break;
      }
      case 'vanguard':
      default: {
        // Classic Diagonal Honed Steel Sword + Gold Crossguard
        for (let i = 0; i < 9; i++) {
          p.rect(5 + i, 10 - i, 2, 2, '#CBD5E1');
        }
        p.px(13, 2, '#FFFFFF'); p.px(13, 3, '#FFFFFF');
        // Crossguard & grip
        p.rect(3, 8, 2, 2, '#F59E0B');
        p.rect(5, 10, 2, 2, '#F59E0B');
        p.rect(7, 12, 2, 2, '#F59E0B');
        p.rect(2, 11, 3, 3, '#78350F');
        p.px(2, 13, '#FBBF24'); // pommel
        p.outline('#0D0B14');
        for (let i = 1; i < 8; i++) {
          p.px(5 + i, 10 - i, '#FFFFFF');
        }
        break;
      }
    }
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 winged evasion boot + golden speed streaks.
 */
export const DashActionIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 22, className = '' }) => {
  const spans = getCachedSpans('dash', 16, (p) => {
    // Speed streaks on left
    p.rect(1, 5, 4, 1, '#FEF08A');
    p.rect(2, 8, 4, 1, '#FDE047');
    p.rect(1, 11, 3, 1, '#F59E0B');
    // Winged boot silhouette
    p.rect(7, 4, 4, 6, '#D97706'); // boot shaft
    p.rect(7, 10, 7, 3, '#B45309'); // foot/sole
    p.rect(12, 11, 3, 2, '#F59E0B'); // toe cap
    // Hermes wing
    p.rect(4, 3, 4, 2, '#FFFFFF');
    p.rect(5, 5, 3, 2, '#BAE6FD');
    p.outline('#1A1006');
    p.rect(8, 5, 2, 4, '#FBBF24');
    p.rect(8, 10, 4, 1, '#FEF08A');
    p.rect(5, 3, 2, 1, '#FFFFFF');
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 RPG Healing Flask icon (glowing ruby potion or empty glass).
 */
export const FlaskActionIcon: React.FC<{
  empty?: boolean;
  size?: number;
  className?: string;
}> = ({ empty = false, size = 22, className = '' }) => {
  const spans = getCachedSpans(`flask:${empty ? 'empty' : 'full'}`, 16, (p) => {
    // Cork & bottle neck
    p.rect(6, 2, 4, 2, '#B45309');
    p.rect(5, 4, 6, 1, '#CBD5E1');
    p.rect(6, 5, 4, 2, empty ? '#475569' : '#94A3B8');
    // Round flask body
    p.rect(4, 7, 8, 6, empty ? '#334155' : '#DC2626');
    p.rect(3, 8, 10, 4, empty ? '#334155' : '#DC2626');
    p.rect(5, 13, 6, 1, empty ? '#1E293B' : '#991B1B');
    p.outline('#14070A');
    // Liquid fill highlight + cross glint
    if (!empty) {
      p.rect(4, 9, 8, 3, '#EF4444');
      p.rect(5, 8, 2, 3, '#FCA5A5');
      p.px(5, 8, '#FFFFFF');
      p.rect(7, 11, 3, 1, '#F87171');
    } else {
      p.rect(5, 8, 2, 3, '#64748B');
    }
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

export type InteractTone = 'idle' | 'normal' | 'danger';

/**
 * 16x16 crisp pixel-art Question Mark (?) Interact icon.
 * Shifts between blue (normal/idle interaction) and red (dangerous interaction).
 */
export const InteractActionIcon: React.FC<{
  tone?: InteractTone;
  danger?: boolean;
  isPortal?: boolean;
  size?: number;
  className?: string;
}> = ({ tone, danger = false, isPortal = false, size = 22, className = '' }) => {
  const resolvedTone: InteractTone =
    tone ?? (danger ? 'danger' : isPortal ? 'normal' : 'idle');

  const spans = getCachedSpans(`interactQ:${resolvedTone}`, 16, (p) => {
    const pal =
      resolvedTone === 'danger'
        ? {
            base: '#EF4444',
            hi: '#FECACA',
            shadow: '#991B1B',
            spark: '#FCA5A5',
            outline: '#240508',
          }
        : resolvedTone === 'normal'
          ? {
              base: '#38BDF8',
              hi: '#E0F2FE',
              shadow: '#0284C7',
              spark: '#7DD3FC',
              outline: '#061529',
            }
          : {
              base: '#60A5FA',
              hi: '#DBEAFE',
              shadow: '#2563EB',
              spark: '#93C5FD',
              outline: '#090E1C',
            };

    // Bold pixel "?" hook
    p.rect(5, 2, 6, 2, pal.base);
    p.rect(4, 3, 2, 3, pal.base);
    p.rect(10, 3, 2, 4, pal.base);
    p.rect(8, 6, 3, 2, pal.base);
    p.rect(7, 7, 2, 3, pal.base);
    // Dot at bottom
    p.rect(7, 12, 2, 2, pal.base);

    p.outline(pal.outline);

    // Inner highlights & shadows for crisp pixel depth
    p.rect(5, 2, 5, 1, pal.hi);
    p.px(4, 3, pal.hi);
    p.px(4, 4, pal.hi);
    p.rect(10, 4, 2, 2, pal.shadow);
    p.rect(7, 9, 2, 1, pal.shadow);
    p.px(7, 12, pal.hi);
    p.px(8, 13, pal.shadow);

    // Subtle active aura sparkles when near a normal (blue) or dangerous (red) target
    if (resolvedTone !== 'idle') {
      p.px(2, 3, pal.spark);
      p.px(13, 5, pal.spark);
      p.px(11, 12, pal.spark);
    }
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 crisp pixel X icon for cancel zones.
 */
export const CancelActionIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 20, className = '' }) => {
  const spans = getCachedSpans('cancelX', 16, (p) => {
    for (let i = 0; i < 8; i++) {
      p.rect(3 + i, 3 + i, 2, 2, '#FCA5A5');
      p.rect(11 - i, 3 + i, 2, 2, '#FCA5A5');
    }
    p.outline('#1F060A');
    for (let i = 0; i < 8; i++) {
      p.px(3 + i, 3 + i, '#FFFFFF');
      p.px(12 - i, 3 + i, '#FFFFFF');
    }
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 pixel settings gear cog.
 */
export const SettingsGearPixelIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 20, className = '' }) => {
  const spans = getCachedSpans('gear', 16, (p) => {
    p.rect(5, 4, 6, 8, '#CBD5E1');
    p.rect(4, 5, 8, 6, '#CBD5E1');
    // Gear teeth
    p.rect(7, 2, 2, 2, '#E2E8F0');
    p.rect(7, 12, 2, 2, '#94A3B8');
    p.rect(2, 7, 2, 2, '#E2E8F0');
    p.rect(12, 7, 2, 2, '#94A3B8');
    p.rect(3, 3, 2, 2, '#E2E8F0');
    p.rect(11, 3, 2, 2, '#CBD5E1');
    p.rect(3, 11, 2, 2, '#94A3B8');
    p.rect(11, 11, 2, 2, '#94A3B8');
    p.outline('#0B0A12');
    p.rect(6, 6, 4, 4, '#242230'); // center axle hole
    p.px(7, 2, '#FFFFFF');
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 pixel rally ping beacon/pennant.
 */
export const PingBeaconPixelIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 20, className = '' }) => {
  const spans = getCachedSpans('ping', 16, (p) => {
    p.rect(4, 2, 2, 12, '#CBD5E1'); // flagpole
    p.rect(6, 3, 7, 5, '#F59E0B'); // banner
    p.rect(12, 4, 2, 3, '#FBBF24');
    p.outline('#0D0A12');
    p.rect(6, 4, 5, 2, '#FEF08A');
    p.px(4, 2, '#FFFFFF');
    p.rect(3, 13, 4, 1, '#94A3B8');
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 crisp 4-way D-pad icon (replaces floating "Touch to Move" text).
 */
export const JoystickDpadPixelIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 24, className = '' }) => {
  const spans = getCachedSpans('dpad', 16, (p) => {
    p.rect(6, 2, 4, 12, '#64748B');
    p.rect(2, 6, 12, 4, '#64748B');
    p.outline('#09080E');
    p.rect(7, 3, 2, 10, '#94A3B8');
    p.rect(3, 7, 10, 2, '#94A3B8');
    p.rect(7, 7, 2, 2, '#FCD34D'); // center pip
    p.px(7, 3, '#FEF08A');
    p.px(3, 7, '#E2E8F0');
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};

/**
 * 16x16 crisp violet padlock overlay for silenced abilities.
 */
export const SilencedLockPixelIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 18, className = '' }) => {
  const spans = getCachedSpans('silencedLock', 16, (p) => {
    p.rect(6, 3, 4, 4, '#E9D5FF');
    p.rect(7, 4, 2, 3, '#1E1133');
    p.rect(4, 7, 8, 6, '#9333EA');
    p.outline('#0E051A');
    p.rect(5, 8, 6, 4, '#C084FC');
    p.rect(7, 9, 2, 2, '#1E1133');
  });
  return <SpanSvg spans={spans} gridSize={16} size={size} className={className} />;
};
