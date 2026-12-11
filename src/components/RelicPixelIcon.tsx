import React from 'react';

export interface RelicPixelSpan {
  x: number;
  y: number;
  w: number;
  fill: string;
}

interface RelicPixelIconProps {
  relicId: string;
  size?: number;
  className?: string;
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

  toSpans(): RelicPixelSpan[] {
    const spans: RelicPixelSpan[] = [];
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

const RELIC_CACHE = new Map<string, RelicPixelSpan[]>();

export function getRelicIconSpans(relicId: string): RelicPixelSpan[] {
  const cached = RELIC_CACHE.get(relicId);
  if (cached) return cached;

  const p = new PixelSprite24();

  switch (relicId) {
    case 'crimson_fang': {
      // Curved bone/ivory vampire fang dipped in crimson blood + falling droplets
      // Root & upper ivory curve
      p.rect(6, 3, 5, 3, '#94A3B8');
      p.rect(5, 4, 7, 4, '#E2E8F0');
      p.rect(6, 7, 7, 4, '#CBD5E1');
      p.rect(8, 10, 6, 4, '#E2E8F0');
      // Blood-dipped lower half & curved tip
      p.rect(10, 12, 5, 4, '#B91C1C');
      p.rect(12, 14, 4, 4, '#DC2626');
      p.rect(14, 16, 3, 3, '#991B1B');
      p.px(16, 18, '#DC2626');
      // Falling crimson droplets
      p.rect(16, 20, 2, 2, '#DC2626');
      p.rect(9, 17, 2, 2, '#B91C1C');

      p.outline('#1A070A');

      // Shading & highlights
      p.rect(6, 4, 2, 4, '#FFFFFF');
      p.rect(8, 8, 2, 3, '#F8FAFC');
      p.rect(10, 5, 2, 4, '#64748B');
      p.rect(11, 13, 2, 3, '#EF4444');
      p.px(13, 15, '#FCA5A5');
      p.px(16, 20, '#FCA5A5');
      p.px(9, 17, '#F87171');
      break;
    }

    case 'twinstring_charm': {
      // Celestial talisman charm: knotted crimson-gold cord at top, royal sapphire constellation tablet, twin dangling tassels at bottom
      // Top suspension loop & crimson charm bow-knot
      p.rect(10, 1, 4, 1, '#FDE047');
      p.px(9, 2, '#D97706');
      p.px(14, 2, '#D97706');
      p.rect(8, 3, 8, 2, '#B91C1C');
      p.rect(10, 3, 4, 2, '#DC2626');

      // Chamfered gold amulet frame
      p.rect(7, 5, 10, 13, '#B45309');
      p.rect(5, 6, 14, 11, '#D97706');
      p.rect(4, 8, 16, 7, '#B45309');

      // Twin dangling charm strings & flared gold tassels at bottom
      p.rect(8, 18, 1, 2, '#DC2626');
      p.rect(7, 20, 2, 2, '#F59E0B');
      p.rect(15, 18, 1, 2, '#DC2626');
      p.rect(15, 20, 2, 2, '#F59E0B');

      p.outline('#120B06');

      // Keep top cord eyelet hollow dark & brighten cord knot + gold bevels
      p.rect(10, 2, 4, 1, '#120B06');
      p.rect(10, 1, 4, 1, '#FEF08A');
      p.px(8, 3, '#F87171');
      p.px(15, 3, '#F87171');
      p.rect(11, 3, 2, 2, '#F59E0B');
      p.px(11, 3, '#FEF08A');

      // Gold bezel highlights & corner studs
      p.rect(7, 5, 10, 1, '#FDE047');
      p.px(5, 6, '#FEF08A');
      p.px(18, 6, '#FEF08A');
      p.px(5, 16, '#F59E0B');
      p.px(18, 16, '#F59E0B');
      p.rect(4, 8, 1, 7, '#F59E0B');
      p.rect(19, 8, 1, 7, '#92400E');

      // Bright gold tassel flares at bottom
      p.px(8, 19, '#FBBF24');
      p.px(7, 20, '#FDE047');
      p.px(7, 21, '#FEF08A');
      p.px(15, 19, '#FBBF24');
      p.px(16, 20, '#FDE047');
      p.px(16, 21, '#FEF08A');

      // Royal sapphire night-sky enamel face (x: 6..17, y: 7..15)
      p.rect(6, 7, 12, 9, '#172554');
      p.rect(6, 7, 7, 6, '#1E3A8A');

      // Castor (left twin, higher) constellation stick lines
      p.px(8, 9, '#93C5FD');
      p.px(7, 10, '#60A5FA');
      p.px(8, 10, '#E0F2FE');
      p.px(8, 11, '#93C5FD');
      p.px(8, 12, '#93C5FD');
      p.px(7, 13, '#60A5FA');
      p.px(9, 13, '#60A5FA');

      // Pollux (right twin, staggered lower) constellation stick lines
      p.px(15, 10, '#FCD34D');
      p.px(16, 11, '#F59E0B');
      p.px(15, 11, '#FEF9C3');
      p.px(15, 12, '#FCD34D');
      p.px(14, 13, '#F59E0B');
      p.px(16, 13, '#F59E0B');

      // Diagonal joined-arms constellation bridge between Castor & Pollux
      p.px(9, 10, '#93C5FD');
      p.px(10, 10, '#E2E8F0');
      p.px(11, 11, '#FEF08A');
      p.px(12, 11, '#FEF08A');
      p.px(13, 11, '#FCD34D');
      p.px(14, 11, '#F59E0B');

      // Bright Castor star (cool sapphire-white, higher left)
      p.px(8, 7, '#7DD3FC');
      p.px(7, 8, '#BAE6FD');
      p.px(8, 8, '#FFFFFF');
      p.px(6, 10, '#E0F2FE');
      p.px(7, 14, '#E0F2FE');
      p.px(10, 14, '#BAE6FD');

      // Bright Pollux star (warm amber-white, staggered lower right)
      p.px(15, 8, '#FDE047');
      p.px(16, 9, '#FEF08A');
      p.px(15, 9, '#FFFFFF');
      p.px(17, 11, '#FEF08A');
      p.px(13, 14, '#FDE047');
      p.px(16, 14, '#FFFFFF');
      break;
    }

    case 'zephyr_greaves': {
      // Winged emerald-teal armored greave/boot with wind wing on heel
      // Boot shin & cuff
      p.rect(6, 4, 6, 3, '#0D9488');
      p.rect(6, 7, 6, 8, '#10B981');
      // Boot foot & armored toe
      p.rect(6, 15, 11, 4, '#059669');
      p.rect(15, 14, 4, 5, '#0D9488');
      p.rect(6, 19, 13, 2, '#064E3B');
      // Swept Hermes wind wing sprouting from ankle
      p.rect(12, 7, 6, 3, '#BAE6FD');
      p.rect(14, 5, 6, 3, '#E0F2FE');
      p.rect(12, 10, 5, 3, '#7DD3FC');

      p.outline('#051B16');

      // Shin armor glint & feather shading
      p.rect(7, 4, 4, 2, '#A7F3D0');
      p.rect(7, 8, 2, 7, '#6EE7B7');
      p.rect(15, 15, 3, 2, '#6EE7B7');
      p.rect(15, 5, 4, 1, '#FFFFFF');
      p.rect(13, 8, 4, 1, '#FFFFFF');
      p.px(12, 11, '#38BDF8');
      break;
    }

    case 'sunfire_signet': {
      // Gold signet ring crowned with blazing solar amber-ruby gem & sun rays
      // Gold ring hoop
      p.rect(7, 10, 10, 10, '#B45309');
      p.rect(6, 12, 12, 6, '#D97706');
      // Clear hollow inside of ring
      p.rect(9, 13, 6, 4, '#0A0810');
      // Ornate crown bezel & solar ruby
      p.rect(8, 5, 8, 6, '#F59E0B');
      p.rect(9, 6, 6, 4, '#EA580C');
      // 4 crisp solar rays
      p.rect(11, 2, 2, 2, '#FACC15');
      p.rect(4, 7, 2, 2, '#F97316');
      p.rect(18, 7, 2, 2, '#F97316');

      p.outline('#1A0904');

      // Re-open ring interior cleanly with dark background contrast
      p.rect(9, 13, 6, 4, '#110C14');
      p.rect(10, 14, 4, 2, '#1A1320');
      // Highlights & fire jewel core
      p.rect(7, 12, 2, 5, '#FDE047');
      p.rect(15, 12, 2, 5, '#F59E0B');
      p.rect(8, 18, 8, 1, '#FBBF24');
      p.rect(10, 6, 4, 3, '#F97316');
      p.rect(11, 7, 2, 2, '#FEF08A');
      p.px(11, 6, '#FFFFFF');
      p.px(11, 2, '#FEF9C3');
      break;
    }

    case 'bastion_pauldron': {
      // Layered steel knight shoulder armor pauldron with brass trim & rivets
      p.rect(7, 4, 10, 4, '#64748B');
      p.rect(5, 7, 14, 5, '#94A3B8');
      p.rect(4, 11, 15, 5, '#64748B');
      p.rect(4, 15, 13, 4, '#475569');
      p.rect(6, 18, 8, 2, '#334155');

      p.outline('#0A0D14');

      // Brass crest rim & steel highlight ridges
      p.rect(8, 4, 8, 2, '#CBD5E1');
      p.rect(6, 7, 11, 2, '#E2E8F0');
      p.rect(7, 7, 4, 1, '#FFFFFF');
      // Lame plate seam lines
      p.rect(5, 11, 13, 1, '#334155');
      p.rect(5, 15, 11, 1, '#1E293B');
      // Brass shoulder trim & rivets
      p.rect(5, 12, 2, 6, '#D97706');
      p.px(5, 13, '#FDE047');
      p.px(5, 16, '#FDE047');
      p.px(10, 9, '#FBBF24');
      p.px(14, 13, '#FBBF24');
      p.px(12, 17, '#FBBF24');
      break;
    }

    case 'hourglass_shard': {
      // Brass-and-azure hourglass with luminous temporal cyan sand
      // Top & bottom brass endcaps
      p.rect(5, 3, 14, 2, '#D97706');
      p.rect(5, 19, 14, 2, '#D97706');
      // Brass side pillars
      p.rect(6, 5, 1, 14, '#B45309');
      p.rect(17, 5, 1, 14, '#B45309');
      // Glass bulbs
      p.rect(8, 5, 8, 5, '#1E3A8A');
      p.rect(10, 10, 4, 4, '#0284C7');
      p.rect(8, 14, 8, 5, '#1E3A8A');

      p.outline('#071022');

      // Brass gleam
      p.rect(6, 3, 12, 1, '#FEF08A');
      p.rect(6, 19, 12, 1, '#FBBF24');
      // Glass specular rim & glowing cyan sand
      p.rect(9, 6, 6, 2, '#7DD3FC');
      p.rect(10, 8, 4, 2, '#38BDF8');
      p.rect(11, 10, 2, 5, '#E0F2FE');
      p.rect(10, 15, 4, 3, '#38BDF8');
      p.rect(9, 17, 6, 2, '#0EA5E9');
      p.px(9, 6, '#FFFFFF');
      p.px(11, 12, '#FFFFFF');
      p.px(20, 6, '#7DD3FC');
      break;
    }

    case 'keen_arrowhead': {
      // Razor-edged gilded barbed broadhead arrowhead pointing top-right
      // Socket & tang
      p.rect(4, 16, 4, 4, '#92400E');
      p.rect(6, 14, 4, 4, '#B45309');
      // Barbed triangular blade
      p.rect(8, 10, 6, 6, '#CA8A04');
      p.rect(10, 8, 7, 6, '#EAB308');
      p.rect(12, 6, 7, 6, '#FACC15');
      p.rect(15, 4, 5, 5, '#E2E8F0');
      p.rect(18, 3, 3, 3, '#FFFFFF');
      // Sharp side barbs
      p.rect(6, 9, 4, 3, '#FACC15');
      p.rect(12, 15, 3, 4, '#CA8A04');

      p.outline('#1A1104');

      // Razor bevel edge & gleam
      p.rect(14, 5, 5, 1, '#FFFFFF');
      p.rect(11, 7, 4, 2, '#FEF08A');
      p.rect(9, 11, 4, 2, '#FEF08A');
      p.rect(7, 13, 3, 1, '#FDE047');
      p.px(19, 4, '#FFFFFF');
      p.px(5, 18, '#F59E0B');
      break;
    }

    case 'oathbound_censer': {
      // Hanging golden censer/thurible releasing soft sacred incense wisps
      // Hanging chain & ring
      p.rect(10, 2, 4, 2, '#CBD5E1');
      p.rect(11, 4, 2, 3, '#94A3B8');
      // Domed pierced gold cap & bowl
      p.rect(8, 7, 8, 3, '#D97706');
      p.rect(6, 10, 12, 6, '#F59E0B');
      p.rect(8, 16, 8, 3, '#B45309');
      p.rect(10, 19, 4, 2, '#92400E');
      // Incense wisps floating left & right
      p.rect(4, 6, 2, 3, '#FEF9C3');
      p.rect(18, 5, 2, 3, '#FEF9C3');

      p.outline('#1A1003');

      // Pierced glowing censer vents & gold highlights
      p.rect(9, 7, 6, 1, '#FEF08A');
      p.rect(7, 11, 10, 2, '#FDE047');
      p.rect(8, 12, 2, 2, '#FFFBEB');
      p.rect(11, 12, 2, 2, '#FFFBEB');
      p.rect(14, 12, 2, 2, '#FFFBEB');
      p.px(4, 6, '#FFFFFF');
      p.px(18, 5, '#FFFFFF');
      break;
    }

    case 'runic_carapace': {
      // Cobalt armored carapace shell etched with glowing sky-blue rune sigil
      p.rect(8, 4, 8, 3, '#4F46E5');
      p.rect(6, 6, 12, 4, '#6E85C9');
      p.rect(5, 10, 14, 6, '#4F46E5');
      p.rect(6, 16, 12, 3, '#3730A3');
      p.rect(8, 19, 8, 2, '#312E81');

      p.outline('#090C1E');

      // Shell ridge plating & highlight
      p.rect(8, 5, 8, 2, '#93C5FD');
      p.rect(6, 8, 12, 1, '#312E81');
      p.rect(5, 13, 14, 1, '#312E81');
      // Glowing sky-blue rune sigil etched down center
      p.rect(11, 6, 2, 12, '#7DD3FC');
      p.rect(8, 10, 8, 2, '#7DD3FC');
      p.rect(9, 14, 6, 1, '#38BDF8');
      p.rect(11, 10, 2, 2, '#FFFFFF');
      p.px(11, 7, '#E0F2FE');
      break;
    }

    case 'piercing_prism': {
      // Faceted amethyst prism refracting a sharp white/violet piercing beam
      // Incoming thin beam (left)
      p.rect(2, 11, 5, 2, '#C4B5FD');
      // Crystal prism diamond
      p.rect(11, 4, 2, 16, '#7C3AED');
      p.rect(9, 6, 6, 12, '#8B5CF6');
      p.rect(7, 9, 10, 6, '#A855F7');
      // Outgoing piercing concentrated ray (right)
      p.rect(16, 10, 6, 4, '#D946EF');

      p.outline('#120624');

      // Bright white laser beam through prism & crystal facets
      p.rect(2, 11, 4, 1, '#FFFFFF');
      p.rect(10, 6, 2, 4, '#DDD6FE');
      p.rect(8, 10, 4, 3, '#EDE9FE');
      p.rect(12, 12, 3, 5, '#6D28D9');
      p.rect(16, 11, 6, 2, '#FFFFFF');
      p.px(15, 11, '#F5D0FE');
      p.px(11, 5, '#FFFFFF');
      break;
    }

    case 'cinder_heart': {
      // Obsidian volcanic shell split around an incandescent molten magma heart
      // Heart silhouette
      p.rect(5, 5, 5, 5, '#292524');
      p.rect(14, 5, 5, 5, '#292524');
      p.rect(4, 8, 16, 6, '#44403C');
      p.rect(6, 14, 12, 4, '#292524');
      p.rect(9, 18, 6, 3, '#1C1917');
      // Rising flame ember crown
      p.rect(11, 2, 2, 3, '#F97316');

      p.outline('#140805');

      // Cracked volcanic glow & molten magma heart center
      p.rect(7, 7, 3, 3, '#EA580C');
      p.rect(14, 7, 3, 3, '#EA580C');
      p.rect(8, 10, 8, 5, '#F97316');
      p.rect(10, 11, 4, 4, '#FACC15');
      p.rect(11, 12, 2, 2, '#FEF9C3');
      p.px(11, 3, '#FDE047');
      p.px(11, 16, '#EA580C');
      p.px(6, 11, '#DC2626');
      p.px(17, 11, '#DC2626');
      break;
    }

    case 'rimefrost_shard': {
      // Jagged glacier ice spire cluster with frost sparkles
      // Left & right side crystal spires
      p.rect(5, 10, 4, 9, '#0284C7');
      p.rect(15, 9, 4, 10, '#0284C7');
      // Central tall glacier shard
      p.rect(10, 3, 4, 18, '#0EA5E9');
      p.rect(9, 6, 6, 14, '#38BDF8');
      p.rect(8, 12, 8, 7, '#7DD3FC');
      // Frost sparkle pixels
      p.px(5, 5, '#E0F2FE');
      p.px(19, 5, '#E0F2FE');

      p.outline('#051424');

      // Glacial facet shading & bright highlights
      p.rect(11, 4, 2, 13, '#BAE6FD');
      p.rect(10, 7, 2, 7, '#FFFFFF');
      p.rect(12, 10, 3, 8, '#0284C7');
      p.rect(6, 11, 2, 6, '#7DD3FC');
      p.rect(16, 10, 2, 7, '#BAE6FD');
      p.px(11, 4, '#FFFFFF');
      p.px(6, 11, '#FFFFFF');
      break;
    }

    case 'stormcaller_lodestone': {
      // Magnetized U-shaped storm stone crackling with golden lightning arcs
      // U-magnet arms & base
      p.rect(5, 6, 4, 10, '#475569');
      p.rect(15, 6, 4, 10, '#475569');
      p.rect(6, 15, 12, 5, '#334155');
      // Polarized silver/crimson/cyan tips
      p.rect(5, 5, 4, 3, '#DC2626');
      p.rect(15, 5, 4, 3, '#38BDF8');
      // Lightning bolt arcing between poles
      p.rect(10, 4, 4, 3, '#FACC15');
      p.rect(9, 7, 5, 3, '#FDE047');
      p.rect(11, 10, 3, 3, '#FACC15');

      p.outline('#090C14');

      // Stone & steel highlights + blinding bolt core
      p.rect(6, 9, 1, 7, '#94A3B8');
      p.rect(17, 9, 1, 7, '#94A3B8');
      p.rect(8, 18, 8, 1, '#64748B');
      p.rect(6, 5, 2, 1, '#FCA5A5');
      p.rect(16, 5, 2, 1, '#BAE6FD');
      p.rect(11, 5, 2, 2, '#FFFFFF');
      p.rect(10, 8, 2, 1, '#FFFFFF');
      p.px(12, 11, '#FEF9C3');
      break;
    }

    case 'viper_crucible': {
      // Emerald alchemical poison flask with cork stopper & bubbling green venom
      // Cork & bottleneck
      p.rect(10, 3, 4, 2, '#92400E');
      p.rect(9, 5, 6, 2, '#16A34A');
      p.rect(10, 7, 4, 3, '#22C55E');
      // Round flask belly
      p.rect(6, 10, 12, 9, '#15803D');
      p.rect(5, 12, 14, 5, '#16A34A');
      p.rect(8, 19, 8, 2, '#14532D');
      // Bubbling toxic droplets above flask
      p.px(7, 5, '#4ADE80');
      p.px(17, 6, '#86EFAC');

      p.outline('#04170B');

      // Toxic glowing venom liquid & glass gleam
      p.rect(7, 13, 10, 5, '#22C55E');
      p.rect(8, 14, 8, 3, '#4ADE80');
      p.rect(10, 15, 4, 2, '#BEF264');
      p.rect(7, 11, 2, 3, '#FFFFFF');
      p.px(10, 3, '#FBBF24');
      p.px(15, 11, '#86EFAC');
      break;
    }

    case 'bloodletter_talisman': {
      // Forged iron ritual pendant with faceted ruby blood-drop gem & crimson sigil prongs
      // Suspension loop
      p.rect(10, 2, 4, 3, '#9CA3AF');
      // Iron spiked talisman frame
      p.rect(8, 5, 8, 3, '#4B5563');
      p.rect(5, 8, 14, 7, '#374151');
      p.rect(7, 15, 10, 4, '#4B5563');
      p.rect(10, 19, 4, 3, '#1F2937');
      // Spikes left/right
      p.rect(3, 10, 2, 2, '#9CA3AF');
      p.rect(19, 10, 2, 2, '#9CA3AF');

      p.outline('#110608');

      // Crimson ruby blood-drop centerpiece
      p.rect(11, 7, 2, 2, '#FCA5A5');
      p.rect(9, 9, 6, 7, '#DC2626');
      p.rect(10, 16, 4, 2, '#991B1B');
      p.rect(10, 10, 2, 3, '#F87171');
      p.px(10, 10, '#FFFFFF');
      // Iron edge rivets
      p.px(6, 9, '#D1D5DB');
      p.px(17, 9, '#D1D5DB');
      p.px(11, 20, '#DC2626');
      break;
    }

    case 'thorned_aegis': {
      // Violet-steel spiked bastion shield studded with thorny perimeter spikes
      // Perimeter thorny steel spikes
      p.rect(11, 2, 2, 2, '#CBD5E1');
      p.rect(3, 7, 2, 2, '#E2E8F0');
      p.rect(19, 7, 2, 2, '#E2E8F0');
      p.rect(3, 13, 2, 2, '#CBD5E1');
      p.rect(19, 13, 2, 2, '#CBD5E1');
      p.rect(11, 20, 2, 2, '#CBD5E1');
      // Shield body
      p.rect(6, 4, 12, 4, '#7E22CE');
      p.rect(5, 7, 14, 8, '#9333EA');
      p.rect(7, 15, 10, 3, '#6B21A8');
      p.rect(9, 18, 6, 2, '#581C87');

      p.outline('#11051D');

      // Metallic rim, shield bevel & glowing thorny boss
      p.rect(7, 5, 10, 2, '#C084FC');
      p.rect(6, 7, 2, 7, '#D8B4FE');
      p.rect(16, 7, 2, 7, '#581C87');
      // Center diamond boss
      p.rect(10, 9, 4, 5, '#E9D5FF');
      p.rect(9, 10, 6, 3, '#D8B4FE');
      p.rect(11, 10, 2, 2, '#FFFFFF');
      break;
    }

    default: {
      // Fallback mystic relic orb
      p.rect(8, 5, 8, 14, '#D97706');
      p.rect(5, 8, 14, 8, '#F59E0B');
      p.outline('#161005');
      p.rect(8, 8, 8, 8, '#FACC15');
      p.rect(9, 9, 4, 4, '#FEF08A');
      p.px(10, 10, '#FFFFFF');
      break;
    }
  }

  const spans = p.toSpans();
  RELIC_CACHE.set(relicId, spans);
  return spans;
}

/**
 * 24x24 pixel-art Relic icon with distinct 16-bit silhouette and shading per relic ID.
 */
export const RelicPixelIcon: React.FC<RelicPixelIconProps> = ({
  relicId,
  size = 32,
  className = '',
}) => {
  const spans = getRelicIconSpans(relicId);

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

export const RelicPixelFrame: React.FC<{
  relicId: string;
  accent?: string;
  size?: number;
  boxSize?: number;
  className?: string;
}> = ({ relicId, accent = '#F59E0B', size = 32, boxSize = 44, className = '' }) => (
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
    <RelicPixelIcon relicId={relicId} size={size} />
  </div>
);
