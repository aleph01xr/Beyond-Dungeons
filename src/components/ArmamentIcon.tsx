import React from 'react';
import type { ArmamentSlot } from '../shared/armaments.ts';

interface ArmamentIconProps {
  itemId?: string | null;
  slot: ArmamentSlot;
  size?: number;
  className?: string;
}

interface PixelSpan {
  x: number;
  y: number;
  w: number;
  fill: string;
}

const GRID_SIZE = 32;

class PixelSprite32 {
  private readonly buf: (string | null)[][] = Array.from({ length: GRID_SIZE }, () =>
    Array<string | null>(GRID_SIZE).fill(null)
  );

  px(x: number, y: number, fill: string): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx >= 0 && rx < GRID_SIZE && ry >= 0 && ry < GRID_SIZE) {
      this.buf[ry][rx] = fill;
    }
  }

  get(x: number, y: number): string | null {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx < 0 || rx >= GRID_SIZE || ry < 0 || ry >= GRID_SIZE) return null;
    return this.buf[ry][rx];
  }

  rect(x: number, y: number, w: number, h: number, fill: string): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.px(xx, yy, fill);
      }
    }
  }

  // Symmetric horizontal span around center x=15.5 (cx0..cx1 inclusive)
  symSpan(y: number, halfWidth: number, fill: string, leftHighlight?: string, rightShadow?: string): void {
    const xL = 16 - halfWidth;
    const xR = 15 + halfWidth;
    for (let x = xL; x <= xR; x++) {
      if (leftHighlight && x === xL) this.px(x, y, leftHighlight);
      else if (rightShadow && x === xR) this.px(x, y, rightShadow);
      else this.px(x, y, fill);
    }
  }

  diag(x0: number, y0: number, x1: number, y1: number, fill: string, thickness = 1): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    if (steps === 0) {
      this.rect(x0, y0, thickness, thickness, fill);
      return;
    }
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(x0 + (x1 - x0) * t);
      const y = Math.round(y0 + (y1 - y0) * t);
      this.rect(x, y, thickness, thickness, fill);
    }
  }

  circle(cx: number, cy: number, r: number, fill: string): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) {
          this.px(x, y, fill);
        }
      }
    }
  }

  /**
   * 1px dark hue-shifted pixel outline pass around all currently drawn solid pixels.
   * Call before adding floating 1px enchanted sparkles / wind streaks.
   */
  outline(outlineColor: string): void {
    const mark: Array<[number, number]> = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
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

  sparkle4(x: number, y: number, outer: string, core = '#FFFFFF'): void {
    this.px(x, y, core);
    this.px(x - 1, y, outer);
    this.px(x + 1, y, outer);
    this.px(x, y - 1, outer);
    this.px(x, y + 1, outer);
  }

  sparkleTri(x: number, y: number, color: string): void {
    this.px(x, y, color);
    this.px(x + 2, y, color);
    this.px(x + 1, y + 2, color);
  }

  toSpans(): PixelSpan[] {
    const spans: PixelSpan[] = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      let x = 0;
      while (x < GRID_SIZE) {
        const fill = this.buf[y][x];
        if (!fill) {
          x++;
          continue;
        }
        let end = x + 1;
        while (end < GRID_SIZE && this.buf[y][end] === fill) end++;
        spans.push({ x, y, w: end - x, fill });
        x = end;
      }
    }
    return spans;
  }
}

interface VestmentPalette {
  outline: string;
  base: string;
  light: string;
  shadow: string;
  trim: string;
  trimHighlight: string;
  belt: string;
  crest: string;
  crestCore?: string;
}

function drawContouredArmor(
  p: PixelSprite32,
  pal: VestmentPalette,
  opts: {
    pauldronStyle: 'plate' | 'horned' | 'winged' | 'cape' | 'robed';
    hemStyle: 'tassets' | 'robe' | 'tunic';
    crestStyle: 'cross' | 'diamond' | 'sun' | 'leaf' | 'eye';
  }
): void {
  // Neckline & collar
  p.symSpan(6, 5, pal.trim);
  p.symSpan(7, 6, pal.base, pal.light, pal.shadow);
  p.symSpan(7, 3, pal.outline); // neck opening shadow

  // Shoulders & torso tapering cleanly to waist then flaring out cleanly
  const widths =
    opts.hemStyle === 'robe'
      ? [9, 9, 8, 7, 6, 5, 5, 6, 7, 8, 9, 10, 10, 11, 11]
      : opts.hemStyle === 'tunic'
        ? [8, 8, 7, 7, 6, 5, 5, 6, 6, 7, 8, 8, 7, 6]
        : [9, 9, 8, 7, 6, 5, 5, 6, 7, 7, 8, 8, 7];

  for (let i = 0; i < widths.length; i++) {
    const y = 8 + i;
    const hw = widths[i];
    p.symSpan(y, hw, pal.base, pal.light, pal.shadow);
  }

  // Pauldrons / Sleeves
  if (opts.pauldronStyle === 'horned') {
    p.rect(4, 6, 4, 6, pal.shadow);
    p.rect(3, 5, 2, 4, pal.trim);
    p.px(2, 4, pal.trimHighlight);
    p.rect(24, 6, 4, 6, pal.shadow);
    p.rect(27, 5, 2, 4, pal.trim);
    p.px(29, 4, pal.trimHighlight);
  } else if (opts.pauldronStyle === 'winged') {
    p.rect(4, 6, 4, 5, pal.trim);
    p.rect(3, 5, 3, 2, pal.trimHighlight);
    p.rect(24, 6, 4, 5, pal.trim);
    p.rect(26, 5, 3, 2, pal.trimHighlight);
  } else if (opts.pauldronStyle === 'robed') {
    // Wide wizard sleeves
    p.rect(4, 8, 3, 8, pal.shadow);
    p.rect(5, 8, 2, 6, pal.base);
    p.rect(4, 15, 3, 2, pal.trim);
    p.rect(25, 8, 3, 8, pal.shadow);
    p.rect(25, 8, 2, 6, pal.base);
    p.rect(25, 15, 3, 2, pal.trim);
  } else if (opts.pauldronStyle === 'cape') {
    // Asymmetrical flowing ranger cloak & shoulder guard
    p.rect(4, 7, 4, 11, pal.shadow);
    p.rect(5, 7, 2, 9, pal.trim);
    p.rect(24, 7, 3, 6, pal.base);
    p.px(5, 8, pal.trimHighlight);
  } else {
    // Rounded knight pauldrons
    p.rect(4, 7, 4, 5, pal.light);
    p.rect(5, 11, 3, 2, pal.shadow);
    p.rect(24, 7, 4, 5, pal.base);
    p.rect(24, 11, 3, 2, pal.shadow);
  }

  // Outline entire garment cleanly first
  p.outline(pal.outline);

  // Re-add clean inner details: cel highlights, belt/sash, trim seams, crest
  p.rect(12, 9, 2, 7, pal.light); // left chest bevel
  p.rect(18, 10, 2, 6, pal.shadow); // right chest shadow
  // Belt / sash around waist y=16..17
  p.symSpan(16, 5, pal.belt);
  p.symSpan(17, 5, pal.belt);
  p.rect(14, 16, 4, 2, pal.trimHighlight); // belt buckle

  // Skirt / robe hem trim
  if (opts.hemStyle === 'robe') {
    p.symSpan(22, 10, pal.trim);
    p.rect(14, 18, 4, 5, pal.trim); // center liturgical/arcane stole
    p.rect(15, 18, 2, 5, pal.trimHighlight);
  } else if (opts.hemStyle === 'tassets') {
    // Segmented armored tassets notch
    p.rect(15, 18, 2, 4, pal.shadow);
    p.rect(10, 19, 4, 1, pal.trim);
    p.rect(18, 19, 4, 1, pal.trim);
  } else {
    p.diag(11, 10, 20, 16, pal.belt, 1); // ranger diagonal baldric strap
  }

  // Chest crest
  if (opts.crestStyle === 'cross') {
    p.rect(15, 10, 2, 5, pal.crest);
    p.rect(13, 11, 6, 2, pal.crest);
    if (pal.crestCore) p.rect(15, 11, 2, 2, pal.crestCore);
  } else if (opts.crestStyle === 'diamond') {
    p.rect(15, 10, 2, 5, pal.crest);
    p.rect(14, 11, 4, 3, pal.crest);
    if (pal.crestCore) p.rect(15, 12, 2, 1, pal.crestCore);
  } else if (opts.crestStyle === 'sun') {
    p.rect(14, 10, 4, 4, pal.crest);
    p.px(15, 9, pal.crest); p.px(16, 9, pal.crest);
    p.px(13, 11, pal.crest); p.px(18, 11, pal.crest);
    if (pal.crestCore) p.rect(15, 11, 2, 2, pal.crestCore);
  } else if (opts.crestStyle === 'leaf') {
    p.rect(15, 10, 2, 4, pal.crest);
    p.px(14, 11, pal.crest); p.px(17, 12, pal.crest);
    if (pal.crestCore) p.px(15, 11, pal.crestCore);
  } else {
    p.rect(14, 11, 4, 3, pal.crest);
    p.rect(15, 10, 2, 5, pal.crest);
    if (pal.crestCore) p.rect(15, 11, 2, 2, pal.crestCore);
  }
}

const SPRITE_CACHE = new Map<string, PixelSpan[]>();

function buildArmamentSpans(slot: ArmamentSlot, itemId?: string | null): PixelSpan[] {
  const key = `${slot}:${itemId || '__empty__'}`;
  const cached = SPRITE_CACHE.get(key);
  if (cached) return cached;

  const p = new PixelSprite32();

  if (!itemId) {
    if (slot === 'weapon') {
      // Bare gauntleted fist silhouette
      p.rect(10, 12, 12, 10, '#475569');
      p.rect(10, 9, 3, 4, '#64748B');
      p.rect(14, 8, 3, 5, '#64748B');
      p.rect(18, 9, 3, 4, '#64748B');
      p.outline('#0F172A');
      p.rect(11, 13, 10, 2, '#94A3B8');
      p.rect(10, 20, 12, 2, '#334155');
    } else {
      // Empty cloak outline silhouette
      drawContouredArmor(
        p,
        {
          outline: '#0F172A',
          base: '#1E293B',
          light: '#334155',
          shadow: '#0F172A',
          trim: '#475569',
          trimHighlight: '#64748B',
          belt: '#334155',
          crest: '#475569',
        },
        { pauldronStyle: 'plate', hemStyle: 'tunic', crestStyle: 'diamond' }
      );
    }
    const spans = p.toSpans();
    SPRITE_CACHE.set(key, spans);
    return spans;
  }

  switch (itemId) {
    // ================= VANGUARD WEAPONS =================
    case 'vanguard_sunforged_claymore': {
      // Diagonal sunforged greatsword + heraldic kite shield foreground
      p.diag(25, 4, 8, 21, '#E2E8F0', 3);
      p.diag(27, 4, 10, 21, '#CBD5E1', 2);
      // Point tip
      p.px(27, 3, '#FFFFFF'); p.px(28, 3, '#FFFFFF'); p.px(28, 4, '#FFFFFF');
      // Ornate golden crossguard & grip
      p.diag(5, 18, 12, 25, '#F59E0B', 2);
      p.diag(4, 24, 7, 21, '#78350F', 2);
      p.rect(3, 24, 3, 3, '#FBBF24'); // pommel
      // Mini Sunforged Tower Shield
      p.rect(17, 15, 10, 10, '#64748B');
      p.rect(18, 25, 8, 2, '#64748B');
      p.rect(20, 27, 4, 2, '#64748B');
      p.outline('#181425');
      // Blade gleam ridge + fuller
      p.diag(26, 4, 11, 19, '#FFFFFF', 1);
      p.px(27, 4, '#FFFFFF');
      // Shield heraldry
      p.rect(18, 16, 8, 8, '#334155');
      p.rect(18, 16, 8, 1, '#E2E8F0');
      p.rect(21, 18, 2, 6, '#F59E0B');
      p.rect(19, 20, 6, 2, '#F59E0B');
      p.rect(21, 20, 2, 2, '#FEF08A');
      // Sunburst sparkles
      p.sparkle4(8, 7, '#FDE047');
      p.px(28, 11, '#FEF08A');
      break;
    }

    case 'vanguard_crimson_halberd': {
      // Crimson War Axe: sweeping double-bearded crimson & honed steel head
      p.rect(15, 5, 2, 23, '#7F1D1D'); // haft
      p.rect(14, 26, 4, 3, '#475569'); // pommel spike
      // Main right axe crescent blade
      p.rect(17, 6, 6, 10, '#991B1B');
      p.rect(21, 5, 4, 12, '#DC2626');
      p.rect(24, 4, 2, 14, '#E2E8F0'); // keen edge
      p.px(26, 6, '#F8FAFC'); p.px(26, 15, '#F8FAFC');
      // Left counter-blade
      p.rect(9, 7, 6, 8, '#7F1D1D');
      p.rect(7, 6, 3, 10, '#B91C1C');
      p.rect(6, 5, 1, 12, '#CBD5E1');
      // Top spear finial
      p.rect(15, 2, 2, 4, '#E2E8F0');
      p.outline('#1A0B0E');
      // Internal cel shading & crimson energy veins
      p.rect(15, 6, 1, 20, '#DC2626');
      p.rect(14, 9, 4, 3, '#F59E0B'); // gold collar
      p.rect(15, 10, 2, 1, '#FEF08A');
      p.rect(18, 8, 5, 6, '#EF4444');
      p.rect(24, 5, 2, 11, '#FFFFFF');
      // Floating crimson fury motes
      p.px(4, 10, '#EF4444'); p.px(28, 9, '#F87171'); p.px(27, 17, '#FCA5A5');
      p.sparkle4(9, 21, '#EF4444', '#FECACA');
      break;
    }

    case 'vanguard_stormbreaker_flail': {
      // Stormbreaker Flail: handle, linked chain, spiked crackling blue orb
      p.diag(5, 25, 11, 19, '#334155', 2);
      p.rect(10, 17, 3, 3, '#F59E0B'); // guard
      p.rect(4, 25, 3, 3, '#F59E0B'); // pommel
      // Chain links looping up to spiked head
      p.px(11, 14, '#94A3B8'); p.px(12, 13, '#CBD5E1');
      p.px(13, 11, '#94A3B8'); p.px(15, 10, '#CBD5E1');
      // Morning star sphere
      p.circle(21, 12, 5.4, '#0284C7');
      // Spikes
      p.rect(20, 4, 2, 3, '#FBBF24'); // top
      p.rect(20, 17, 2, 3, '#FBBF24'); // bottom
      p.rect(26, 11, 3, 2, '#FBBF24'); // right
      p.rect(13, 11, 3, 2, '#FBBF24'); // left
      p.rect(25, 6, 2, 2, '#F59E0B'); // NE
      p.rect(25, 16, 2, 2, '#F59E0B'); // SE
      p.outline('#0F172A');
      // Ball cel-highlight + crackling storm core
      p.circle(20, 11, 3.6, '#38BDF8');
      p.rect(18, 9, 3, 3, '#BAE6FD');
      p.rect(18, 9, 2, 2, '#FFFFFF');
      // Lightning arcs
      p.px(15, 6, '#7DD3FC'); p.px(16, 5, '#FFFFFF'); p.px(28, 8, '#7DD3FC');
      p.sparkle4(27, 22, '#38BDF8');
      break;
    }

    // ================= RANGER WEAPONS =================
    case 'ranger_ashwood_recurve': {
      // Graceful S-curved Ashwood Recurve + nocked Emerald-fletched Arrow
      for (let y = 5; y <= 26; y++) {
        const dy = Math.abs(y - 15.5);
        const curveX = Math.round(21 - (dy * dy) * 0.065 + (dy > 8 ? 2 : 0));
        p.rect(curveX, y, 2, 1, y >= 13 && y <= 18 ? '#B45309' : '#78350F');
      }
      // Bowstring & nocked arrow
      p.rect(14, 6, 1, 20, '#E2E8F0');
      p.rect(6, 15, 18, 2, '#D97706'); // arrow shaft
      p.rect(23, 13, 4, 6, '#34D399'); // arrowhead
      p.px(27, 15, '#FFFFFF'); p.px(27, 16, '#FFFFFF');
      p.rect(5, 13, 3, 2, '#10B981'); // upper fletch
      p.rect(5, 17, 3, 2, '#10B981'); // lower fletch
      p.outline('#1C1917');
      // Wood grain highlight
      p.rect(20, 13, 2, 5, '#F59E0B');
      p.px(19, 9, '#B45309'); p.px(19, 22, '#B45309');
      p.rect(24, 15, 2, 2, '#ECFDF5');
      p.sparkleTri(7, 7, '#6EE7B7');
      break;
    }

    case 'ranger_galewind_twinbow': {
      // Aerodynamic cyan twin-limbed composite bow + twin shimmering wind shafts
      for (let y = 4; y <= 27; y++) {
        const dy = Math.abs(y - 15.5);
        const cx = Math.round(22 - (dy * dy) * 0.055);
        p.rect(cx, y, 2, 1, '#0284C7');
        if (dy < 8) p.px(cx + 2, y, '#38BDF8');
      }
      p.rect(14, 5, 1, 22, '#BAE6FD'); // string
      // Twin arrows
      p.rect(6, 12, 18, 2, '#38BDF8');
      p.rect(6, 18, 18, 2, '#38BDF8');
      p.rect(23, 11, 4, 4, '#7DD3FC');
      p.rect(23, 17, 4, 4, '#7DD3FC');
      p.outline('#0F172A');
      // Bright cyan gleam + twin arrowheads
      p.rect(7, 12, 15, 1, '#E0F2FE');
      p.rect(7, 18, 15, 1, '#E0F2FE');
      p.px(27, 12, '#FFFFFF'); p.px(27, 13, '#FFFFFF');
      p.px(27, 18, '#FFFFFF'); p.px(27, 19, '#FFFFFF');
      // Wind trails
      p.rect(3, 9, 6, 1, '#73EFF7'); p.rect(4, 22, 6, 1, '#73EFF7');
      p.sparkle4(9, 6, '#38BDF8');
      break;
    }

    case 'ranger_eclipse_longbow': {
      // Towering Obsidian & Violet Crescent Siege Longbow + Golden Star Arrow
      for (let y = 3; y <= 28; y++) {
        const dy = Math.abs(y - 15.5);
        const cx = Math.round(23 - (dy * dy) * 0.055);
        p.rect(cx, y, 2, 1, '#581C87');
        if (dy > 10) p.rect(cx - 1, y, 2, 1, '#FBBF24'); // golden horn tips
      }
      p.rect(21, 12, 3, 8, '#F59E0B'); // golden grip
      p.rect(13, 4, 1, 24, '#F5D0FE'); // void string
      p.rect(5, 15, 19, 2, '#A855F7'); // heavy shaft
      p.rect(23, 12, 5, 8, '#FBBF24'); // broadhead
      p.outline('#1E1B4B');
      p.rect(6, 15, 17, 1, '#F5D0FE');
      p.rect(25, 14, 2, 4, '#FEF08A');
      p.px(27, 15, '#FFFFFF'); p.px(27, 16, '#FFFFFF');
      p.sparkle4(8, 7, '#C084FC');
      p.sparkleTri(6, 22, '#FDE047');
      break;
    }

    // ================= ARCANIST WEAPONS =================
    case 'arcanist_runebound_spire': {
      // Gilded horned arcane staff cradling a floating luminous sky-blue orb
      p.rect(15, 14, 2, 15, '#581C87');
      p.rect(12, 13, 8, 2, '#D97706'); // gold collar
      // Flanking crescent horns
      p.rect(9, 7, 2, 7, '#F59E0B');
      p.rect(10, 5, 2, 3, '#FBBF24');
      p.rect(21, 7, 2, 7, '#F59E0B');
      p.rect(20, 5, 2, 3, '#FBBF24');
      p.outline('#1E1B4B');
      // Floating crystal arcane core
      p.circle(16, 9, 3.6, '#0284C7');
      p.outline('#1E1B4B');
      p.circle(15.5, 8.5, 2.3, '#38BDF8');
      p.rect(14, 7, 2, 2, '#FFFFFF');
      p.rect(15, 15, 1, 13, '#A855F7'); // staff bevel
      p.sparkle4(6, 8, '#C084FC');
      p.sparkleTri(24, 16, '#7DD3FC');
      break;
    }

    case 'arcanist_cinderflare_rod': {
      // Scorched iron & brass pyro-rod topped by a roaring multi-tone fire crown
      p.rect(15, 14, 2, 15, '#3F3F46');
      p.rect(11, 13, 10, 2, '#D97706');
      p.rect(10, 10, 2, 4, '#F59E0B');
      p.rect(20, 10, 2, 4, '#F59E0B');
      // Flame crown
      p.rect(12, 6, 8, 7, '#DC2626');
      p.rect(13, 4, 6, 8, '#EA580C');
      p.px(15, 2, '#F97316'); p.px(16, 3, '#F97316');
      p.outline('#1C0A09');
      // Inner flame gradient steps + brass rod trim
      p.rect(13, 6, 6, 6, '#F97316');
      p.rect(14, 7, 4, 5, '#FACC15');
      p.rect(15, 9, 2, 3, '#FEF9C3');
      p.rect(15, 15, 1, 13, '#F97316');
      p.px(8, 6, '#FB923C'); p.px(23, 5, '#FDE047'); p.px(24, 9, '#F97316');
      break;
    }

    case 'arcanist_chronostar_scepter': {
      // Celestial Astrolabe Scepter: concentric golden time rings around glowing blue star
      p.rect(15, 15, 2, 14, '#312E81');
      p.rect(12, 14, 8, 2, '#F59E0B');
      // Outer astrolabe ring
      p.circle(16, 9, 6.2, '#D97706');
      p.outline('#1E1B4B');
      p.circle(16, 9, 4.4, '#0F172A'); // hollow center
      // Orbiting celestial studs & star core
      p.rect(8, 8, 2, 2, '#FDE047');
      p.rect(22, 8, 2, 2, '#38BDF8');
      p.rect(15, 2, 2, 2, '#FDE047');
      p.rect(14, 7, 4, 4, '#0284C7');
      p.rect(15, 8, 2, 2, '#FFFFFF');
      p.rect(15, 16, 1, 12, '#818CF8');
      p.sparkle4(7, 17, '#38BDF8');
      p.sparkle4(25, 5, '#FDE047');
      break;
    }

    // ================= CLERIC WEAPONS =================
    case 'cleric_dawnstar_mace': {
      // Heavy Radiant Flanged Morningstar Mace with sunlit core & holy glints
      p.rect(15, 15, 2, 14, '#475569');
      p.rect(14, 24, 4, 5, '#78350F');
      p.rect(13, 14, 6, 2, '#D97706');
      // Mace head + 4 bold flanges
      p.circle(16, 9, 5.2, '#D97706');
      p.rect(15, 2, 2, 3, '#F59E0B');
      p.rect(9, 8, 3, 2, '#F59E0B');
      p.rect(20, 8, 3, 2, '#F59E0B');
      p.outline('#2D180A');
      p.circle(15.5, 8.5, 3.6, '#FACC15');
      p.rect(14, 7, 4, 4, '#FEF08A');
      p.rect(15, 8, 2, 2, '#FFFFFF');
      p.rect(15, 16, 1, 8, '#CBD5E1');
      p.sparkleTri(6, 5, '#FEF08A');
      p.sparkleTri(23, 5, '#FDE047');
      break;
    }

    case 'cleric_solaris_censer': {
      // Temple Shepherd Staff suspending a golden chain & glowing emerald-incense thurible
      p.rect(9, 6, 2, 22, '#475569');
      p.rect(9, 4, 12, 2, '#D97706');
      p.rect(19, 6, 2, 4, '#94A3B8'); // chain
      // Swinging Thurible Censer
      p.rect(16, 10, 8, 9, '#D97706');
      p.rect(18, 19, 4, 3, '#F59E0B');
      p.outline('#18181B');
      p.rect(10, 4, 10, 1, '#FDE047');
      p.rect(9, 22, 2, 6, '#D97706');
      p.rect(17, 12, 6, 5, '#10B981'); // emerald incense chamber
      p.rect(18, 13, 4, 3, '#34D399');
      p.rect(19, 13, 2, 2, '#ECFDF5');
      // Rising healing incense wisps
      p.px(25, 11, '#6EE7B7'); p.px(26, 9, '#A7F3D0'); p.px(25, 7, '#ECFDF5');
      p.sparkle4(6, 12, '#FDE047');
      break;
    }

    case 'cleric_seraphim_crozier': {
      // Winged Golden Shepherd's Crozier + Radiant Sun Orb
      p.rect(15, 10, 2, 19, '#CBD5E1');
      p.rect(14, 24, 4, 5, '#D97706');
      // Golden Shepherd Crook curl at top
      p.rect(15, 3, 2, 8, '#F59E0B');
      p.rect(15, 3, 9, 2, '#F59E0B');
      p.rect(22, 5, 2, 5, '#F59E0B');
      p.rect(19, 8, 4, 2, '#D97706');
      // Spread Seraphim Angel Wings
      p.rect(6, 11, 9, 3, '#FEF08A');
      p.rect(8, 14, 7, 2, '#FACC15');
      p.rect(17, 11, 9, 3, '#FEF08A');
      p.rect(17, 14, 7, 2, '#FACC15');
      p.outline('#3B1D0A');
      // Wing feather tips + radiant sun jewel inside crook
      p.rect(7, 11, 6, 1, '#FFFFFF');
      p.rect(19, 11, 6, 1, '#FFFFFF');
      p.rect(18, 5, 3, 3, '#FEF08A');
      p.px(19, 6, '#FFFFFF');
      p.sparkle4(7, 6, '#FEF08A');
      p.sparkleTri(25, 17, '#FDE047');
      break;
    }

    // ================= VESTMENTS =================
    case 'vanguard_ironcrest_plate':
      drawContouredArmor(
        p,
        {
          outline: '#0F172A',
          base: '#64748B',
          light: '#94A3B8',
          shadow: '#334155',
          trim: '#D97706',
          trimHighlight: '#FBBF24',
          belt: '#7F1D1D',
          crest: '#F59E0B',
          crestCore: '#FEF08A',
        },
        { pauldronStyle: 'plate', hemStyle: 'tassets', crestStyle: 'cross' }
      );
      break;

    case 'vanguard_obsidian_juggernaut':
      drawContouredArmor(
        p,
        {
          outline: '#09090B',
          base: '#1E293B',
          light: '#475569',
          shadow: '#0F172A',
          trim: '#94A3B8',
          trimHighlight: '#E2E8F0',
          belt: '#334155',
          crest: '#CBD5E1',
          crestCore: '#38BDF8',
        },
        { pauldronStyle: 'horned', hemStyle: 'tassets', crestStyle: 'diamond' }
      );
      p.sparkle4(27, 18, '#94A3B8');
      break;

    case 'vanguard_aegis_sovereign_mail':
      drawContouredArmor(
        p,
        {
          outline: '#2A0A0A',
          base: '#991B1B',
          light: '#DC2626',
          shadow: '#450A0A',
          trim: '#F59E0B',
          trimHighlight: '#FEF08A',
          belt: '#B45309',
          crest: '#FBBF24',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'winged', hemStyle: 'tassets', crestStyle: 'sun' }
      );
      p.sparkle4(5, 20, '#FDE047');
      break;

    case 'ranger_thornwood_brigandine':
      drawContouredArmor(
        p,
        {
          outline: '#0A1F12',
          base: '#2D5A3C',
          light: '#4ADE80',
          shadow: '#143320',
          trim: '#78350F',
          trimHighlight: '#D97706',
          belt: '#78350F',
          crest: '#4ADE80',
          crestCore: '#ECFDF5',
        },
        { pauldronStyle: 'cape', hemStyle: 'tunic', crestStyle: 'leaf' }
      );
      break;

    case 'ranger_windrunner_mantle':
      drawContouredArmor(
        p,
        {
          outline: '#09152B',
          base: '#0284C7',
          light: '#38BDF8',
          shadow: '#0C4A6E',
          trim: '#7DD3FC',
          trimHighlight: '#E0F2FE',
          belt: '#1E3A8A',
          crest: '#BAE6FD',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'cape', hemStyle: 'tunic', crestStyle: 'diamond' }
      );
      p.rect(2, 11, 3, 1, '#73EFF7');
      p.rect(26, 20, 4, 1, '#BAE6FD');
      break;

    case 'ranger_briarheart_leather':
      drawContouredArmor(
        p,
        {
          outline: '#042319',
          base: '#059669',
          light: '#34D399',
          shadow: '#064E3B',
          trim: '#92400E',
          trimHighlight: '#F59E0B',
          belt: '#78350F',
          crest: '#6EE7B7',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'winged', hemStyle: 'tunic', crestStyle: 'leaf' }
      );
      p.sparkle4(26, 9, '#6EE7B7');
      break;

    case 'arcanist_astral_vestments':
      drawContouredArmor(
        p,
        {
          outline: '#0F0D2E',
          base: '#312E81',
          light: '#6366F1',
          shadow: '#1E1B4B',
          trim: '#38BDF8',
          trimHighlight: '#BAE6FD',
          belt: '#1E3A8A',
          crest: '#818CF8',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'robed', hemStyle: 'robe', crestStyle: 'diamond' }
      );
      p.sparkleTri(3, 5, '#93C5FD');
      break;

    case 'arcanist_chronomancer_shroud':
      drawContouredArmor(
        p,
        {
          outline: '#09152E',
          base: '#1E3A8A',
          light: '#3B82F6',
          shadow: '#0F172A',
          trim: '#38BDF8',
          trimHighlight: '#FEF08A',
          belt: '#D97706',
          crest: '#FBBF24',
          crestCore: '#E0F2FE',
        },
        { pauldronStyle: 'robed', hemStyle: 'robe', crestStyle: 'sun' }
      );
      p.sparkle4(27, 6, '#38BDF8');
      break;

    case 'arcanist_voidward_robes':
      drawContouredArmor(
        p,
        {
          outline: '#1B0530',
          base: '#581C87',
          light: '#9333EA',
          shadow: '#3B0764',
          trim: '#C084FC',
          trimHighlight: '#F3E8FF',
          belt: '#4C1D95',
          crest: '#D8B4FE',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'horned', hemStyle: 'robe', crestStyle: 'eye' }
      );
      p.sparkle4(5, 22, '#C084FC');
      break;

    case 'cleric_prelate_raiment':
      drawContouredArmor(
        p,
        {
          outline: '#292524',
          base: '#F1F5F9',
          light: '#FFFFFF',
          shadow: '#CBD5E1',
          trim: '#B45309',
          trimHighlight: '#FACC15',
          belt: '#D97706',
          crest: '#F59E0B',
          crestCore: '#FEF08A',
        },
        { pauldronStyle: 'robed', hemStyle: 'robe', crestStyle: 'cross' }
      );
      break;

    case 'cleric_martyr_surplice':
      drawContouredArmor(
        p,
        {
          outline: '#064E3B',
          base: '#ECFDF5',
          light: '#FFFFFF',
          shadow: '#A7F3D0',
          trim: '#10B981',
          trimHighlight: '#6EE7B7',
          belt: '#059669',
          crest: '#F59E0B',
          crestCore: '#FEF08A',
        },
        { pauldronStyle: 'robed', hemStyle: 'robe', crestStyle: 'cross' }
      );
      p.sparkle4(26, 7, '#6EE7B7');
      break;

    case 'cleric_templar_cassock':
      drawContouredArmor(
        p,
        {
          outline: '#1E293B',
          base: '#E2E8F0',
          light: '#FFFFFF',
          shadow: '#94A3B8',
          trim: '#F59E0B',
          trimHighlight: '#FEF08A',
          belt: '#B45309',
          crest: '#FACC15',
          crestCore: '#FFFFFF',
        },
        { pauldronStyle: 'winged', hemStyle: 'robe', crestStyle: 'sun' }
      );
      p.sparkle4(5, 19, '#FDE047');
      break;

    default:
      p.rect(11, 11, 10, 10, '#64748B');
      p.outline('#0F172A');
      p.rect(13, 13, 6, 6, '#CBD5E1');
      break;
  }

  const spans = p.toSpans();
  SPRITE_CACHE.set(key, spans);
  return spans;
}

/**
 * Hand-crafted 32x32 Aseprite-style pixel-art SVG icon renderer for all 12 Permanent Weapons,
 * 12 Vestments, and empty/unarmed slot states.
 */
export const ArmamentIcon: React.FC<ArmamentIconProps> = ({
  itemId,
  slot,
  size = 32,
  className = '',
}) => {
  const spans = buildArmamentSpans(slot, itemId);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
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

interface ArmamentFrameProps {
  itemId?: string | null;
  slot: ArmamentSlot;
  accent?: string;
  rarity?: 'Standard' | 'Forged' | 'Ascendant';
  size?: number;
  boxSize?: number;
  className?: string;
}

export const ArmamentFrame: React.FC<ArmamentFrameProps> = ({
  itemId,
  slot,
  accent = '#475569',
  rarity = 'Standard',
  size = 38,
  boxSize = 52,
  className = '',
}) => {
  const isEmpty = !itemId;
  const cornerColor = isEmpty
    ? '#334155'
    : rarity === 'Ascendant'
      ? '#FDE047'
      : rarity === 'Forged'
        ? '#38BDF8'
        : accent;
  const glowColor = isEmpty
    ? 'rgba(148,163,184,0.06)'
    : rarity === 'Ascendant'
      ? 'rgba(250,204,21,0.22)'
      : rarity === 'Forged'
        ? 'rgba(56,189,248,0.18)'
        : `${accent}26`;

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 bg-[#12111A] border-2 shadow-[inset_0_2px_0_rgba(255,255,255,0.06),inset_0_-2px_0_rgba(0,0,0,0.6)] ${className}`}
      style={{
        width: boxSize,
        height: boxSize,
        borderColor: isEmpty ? '#353442' : accent,
        backgroundImage: `radial-gradient(circle at 50% 45%, ${glowColor} 0%, rgba(18,17,26,0.96) 72%)`,
      }}
    >
      {/* Crisp 2px pixel corner studs */}
      <span className="absolute top-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: cornerColor }} />
      <span className="absolute top-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: cornerColor }} />
      <span className="absolute bottom-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: cornerColor }} />
      <span className="absolute bottom-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: cornerColor }} />
      <ArmamentIcon itemId={itemId} slot={slot} size={size} />
    </div>
  );
};
