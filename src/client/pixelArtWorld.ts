import {
  TILE_SIZE,
  type BiomeId,
  type DungeonDecal,
  type DungeonMap,
  type FieldZoneState,
} from '../shared/types.ts';
import type { WorldViewBounds } from './camera.ts';

/**
 * Draws a crisp 1px/2px stepped pixel-art disc (filled circle) with zero smooth anti-aliasing.
 */
export function drawPixelFilledDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  step = 2
): void {
  const s = Math.max(1, Math.round(step));
  const r2 = radius * radius;
  const rx = Math.round(cx);
  const ry = Math.round(cy);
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
 * Draws a crisp stepped pixel-art ring outline (integer stepped blocks, zero smooth vector arcs).
 */
export function drawPixelCircleOutline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  thickness = 2,
  step = 2,
  dashPeriod = 0
): void {
  const s = Math.max(1, Math.round(step));
  const rx = Math.round(cx);
  const ry = Math.round(cy);
  const rOuter = radius + thickness * 0.5;
  const rInner = Math.max(0, radius - thickness * 0.5);
  const rOuter2 = rOuter * rOuter;
  const rInner2 = rInner * rInner;
  const maxR = Math.ceil(rOuter / s) * s;
  let tick = 0;
  for (let dy = -maxR; dy <= maxR; dy += s) {
    for (let dx = -maxR; dx <= maxR; dx += s) {
      const px = dx + s * 0.5;
      const py = dy + s * 0.5;
      const d2 = px * px + py * py;
      if (d2 <= rOuter2 && d2 >= rInner2) {
        if (dashPeriod > 1) {
          tick++;
          if (Math.floor(tick / dashPeriod) % 2 === 1) continue;
        }
        ctx.fillRect(rx + dx, ry + dy, s, s);
      }
    }
  }
}

/**
 * Creates a compact, clean 1:1 pixel-art torchlight glow canvas (64x64).
 * Uses 5 gentle hole-free stepped bands so light fades smoothly into dungeon stone
 * without static/checkerboard noise or a harsh oversized circle.
 */
export function createSteppedTorchGlowCanvas(): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.imageSmoothingEnabled = false;

  const half = size / 2;
  const step = 2;

  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const dx = x + step * 0.5 - half;
      const dy = (y + step * 0.5 - half) * 0.94;
      const dist = Math.hypot(dx, dy);

      if (dist <= 6) {
        ctx.fillStyle = 'rgba(255, 240, 170, 0.24)';
      } else if (dist <= 11) {
        ctx.fillStyle = 'rgba(255, 206, 108, 0.14)';
      } else if (dist <= 16) {
        ctx.fillStyle = 'rgba(245, 165, 36, 0.085)';
      } else if (dist <= 22) {
        ctx.fillStyle = 'rgba(234, 128, 16, 0.045)';
      } else if (dist <= 28) {
        ctx.fillStyle = 'rgba(217, 119, 6, 0.02)';
      } else {
        continue;
      }
      ctx.fillRect(x, y, step, step);
    }
  }
  return c;
}

/**
 * Creates a quantized 4-band pixel-stepped radial aura sprite for spell zones.
 */
export function createQuantizedRadialZoneSprite(
  size: number,
  stops: readonly [number, string][]
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return c;
  gCtx.imageSmoothingEnabled = false;

  const half = size / 2;
  const step = Math.max(2, Math.round(size / 48));
  const sorted = [...stops].sort((a, b) => a[0] - b[0]);

  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const dx = x + step * 0.5 - half;
      const dy = y + step * 0.5 - half;
      const rNorm = Math.hypot(dx, dy) / half;
      if (rNorm > 1) continue;
      // Quantize radial distance to 5 crisp steps with subtle checkerboard edge dither
      const checker = (((x / step) ^ (y / step)) & 1) === 1;
      const qNorm = Math.min(0.99, Math.floor(rNorm * 5) / 5 + (checker ? 0.04 : 0));
      let chosen = sorted[sorted.length - 1][1];
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (qNorm >= sorted[i][0] * 0.92) {
          chosen = sorted[i][1];
          break;
        }
      }
      gCtx.fillStyle = chosen;
      gCtx.fillRect(x, y, step, step);
    }
  }
  return c;
}

/**
 * Renders the Verdant Borderlands Overworld terrain into the cached map offscreen canvas
 * using 2px pixel-art clusters, Bayer shoreline dithering, multi-tiered pixel trees,
 * and organic cross-tile stone flagstones (ZERO repetitive square tile grids).
 */
export function renderOverworldTileMap(
  ctx: CanvasRenderingContext2D,
  map: DungeonMap
): void {
  const tileAt = (cx: number, cy: number): number => {
    if (cx < 0 || cx >= map.width || cy < 0 || cy >= map.height) return 0;
    return map.tiles[cy * map.width + cx];
  };

  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const code = map.tiles[ty * map.width + tx];
      const px = tx * TILE_SIZE;
      const py = ty * TILE_SIZE;
      const hash = ((tx * 73856093) ^ (ty * 19349663) ^ ((tx + ty) * 83492791)) >>> 0;
      const isOuterBorder = tx < 2 || tx >= map.width - 2 || ty < 2 || ty >= map.height - 2;
      const n = tileAt(tx, ty - 1);
      const s = tileAt(tx, ty + 1);
      const w = tileAt(tx - 1, ty);
      const e = tileAt(tx + 1, ty);
      const ox = (hash & 6); // 0, 2, 4, 6 (aligned to 2px art grid)
      const oy = ((hash >>> 3) & 6);

      const neighborGroundFill = (): string => {
        const counts = { cobble: 0, sand: 0, dirt: 0, grass: 0 };
        for (const nb of [n, s, w, e]) {
          if (nb === 5) counts.cobble++;
          else if (nb === 6) counts.sand++;
          else if (nb === 4) counts.dirt++;
          else if (nb === 1) counts.grass++;
        }
        if (counts.cobble >= 2) return '#535868';
        if (counts.sand >= 2 || (tx >= 64 && ty < 45 && counts.grass === 0)) return '#B59259';
        if (counts.dirt >= 2) return '#775639';
        return '#2B663C';
      };

      if (code === 0) {
        if (isOuterBorder) {
          // Stepped pixel cliff abyss edge
          ctx.fillStyle = '#090F13';
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          if (tx === 1 || tx === map.width - 2 || ty === 1 || ty === map.height - 2) {
            ctx.fillStyle = '#15222B';
            ctx.fillRect(
              px + (tx === 1 ? 24 : 0),
              py + (ty === 1 ? 24 : 0),
              tx === 1 || tx === map.width - 2 ? 8 : TILE_SIZE,
              ty === 1 || ty === map.height - 2 ? 8 : TILE_SIZE
            );
            ctx.fillStyle = '#223642';
            if (hash % 2 === 0) {
              ctx.fillRect(
                px + (tx === 1 ? 24 : tx === map.width - 2 ? 4 : 6 + ox),
                py + (ty === 1 ? 24 : ty === map.height - 2 ? 4 : 6 + oy),
                4,
                4
              );
            }
          }
          if (hash % 4 === 0) {
            ctx.fillStyle = '#142026';
            ctx.fillRect(px + 4 + ox, py + 6 + oy, 8, 2);
            ctx.fillRect(px + 6 + ox, py + 8 + oy, 4, 2);
          }
        } else {
          // Whispering Lake: 3-tone stepped bathymetry + 2px pixel dithering + foam + lilypads
          const touchesLand = n !== 0 || s !== 0 || w !== 0 || e !== 0;
          const touchesBridge = n === 5 || s === 5 || w === 5 || e === 5;
          const diagLand =
            tileAt(tx - 1, ty - 1) !== 0 ||
            tileAt(tx + 1, ty - 1) !== 0 ||
            tileAt(tx - 1, ty + 1) !== 0 ||
            tileAt(tx + 1, ty + 1) !== 0;

          if (touchesLand) {
            ctx.fillStyle = '#256AA8';
          } else if (diagLand) {
            ctx.fillStyle = '#1D538F';
          } else {
            ctx.fillStyle = '#153B6C';
          }
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

          // 2px Bayer dither dots along depth transitions so water bands look handcrafted
          if (touchesLand) {
            ctx.fillStyle = '#1D538F';
            for (let i = 0; i < 4; i++) {
              const bx = px + ((i * 8 + (ty % 2) * 4) % 28);
              const by = py + ((hash >> (i * 2)) & 24);
              ctx.fillRect(bx, by, 2, 2);
            }
          } else if (!diagLand && hash % 3 === 0) {
            ctx.fillStyle = '#1B4982';
            ctx.fillRect(px + ox * 2 + 4, py + oy * 2 + 6, 4, 2);
            ctx.fillRect(px + ox * 2 + 6, py + oy * 2 + 8, 2, 2);
          }

          // Crisp 2px pixel wave highlights
          if (hash % 4 === 0) {
            ctx.fillStyle = touchesLand ? '#4D9BE6' : '#2E6FC2';
            ctx.fillRect(px + 4 + ox, py + 8 + oy, 8, 2);
            ctx.fillRect(px + 6 + ox, py + 6 + oy, 4, 2);
          }

          // Floating pixel lilypads & pink lotus in sheltered shallow water
          if (touchesLand && !touchesBridge && hash % 7 === 0) {
            const lx = px + 8 + ox;
            const ly = py + 8 + oy;
            ctx.fillStyle = '#14532D';
            ctx.fillRect(lx - 4, ly - 2, 8, 6);
            ctx.fillStyle = '#22C55E';
            ctx.fillRect(lx - 4, ly - 4, 8, 6);
            ctx.fillStyle = '#256AA8';
            ctx.fillRect(lx + 2, ly - 2, 2, 2); // Lilypad notch
            if (hash % 14 === 0) {
              ctx.fillStyle = '#FBCFE8';
              ctx.fillRect(lx - 2, ly - 2, 2, 2);
              ctx.fillStyle = '#F472B6';
              ctx.fillRect(lx, ly - 2, 2, 2);
            }
          }

          // Bridge parapet shadow cast onto lake
          if (touchesBridge) {
            ctx.fillStyle = '#0D2240';
            if (n === 5) ctx.fillRect(px, py, TILE_SIZE, 6);
            if (s === 5) ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
            if (w === 5) ctx.fillRect(px, py, 6, TILE_SIZE);
            if (e === 5) ctx.fillRect(px + TILE_SIZE - 4, py, 4, TILE_SIZE);
          }

          // Stepped 2px pixel shoreline seafoam
          ctx.fillStyle = '#BAE6FD';
          if (n !== 0 && n !== 5) {
            ctx.fillRect(px + 2, py, TILE_SIZE - 4, 2);
            ctx.fillStyle = '#E0F2FE';
            ctx.fillRect(px + 6 + ox, py, 8, 2);
          }
          if (s !== 0 && s !== 5) {
            ctx.fillStyle = '#BAE6FD';
            ctx.fillRect(px + 2, py + TILE_SIZE - 2, TILE_SIZE - 4, 2);
          }
          if (w !== 0 && w !== 5) {
            ctx.fillStyle = '#BAE6FD';
            ctx.fillRect(px, py + 2, 2, TILE_SIZE - 4);
          }
          if (e !== 0 && e !== 5) {
            ctx.fillStyle = '#BAE6FD';
            ctx.fillRect(px + TILE_SIZE - 2, py + 2, 2, TILE_SIZE - 4);
          }
        }
      } else if (code === 1) {
        // Lush 16-bit Pixel Meadow: 3-tone grass tufts, clover clusters & pixel wildflowers (NO grid squares)
        ctx.fillStyle = '#2B663C';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Organic 2px grass patches staggered across tile boundaries
        if (hash % 2 === 0) {
          const gx = px + 4 + ox * 2;
          const gy = py + 4 + oy * 2;
          ctx.fillStyle = '#225330';
          ctx.fillRect(gx, gy + 4, 8, 2);
          ctx.fillStyle = '#367D4A';
          ctx.fillRect(gx, gy, 2, 4);
          ctx.fillRect(gx + 4, gy + 2, 2, 2);
          ctx.fillRect(gx + 6, gy, 2, 4);
        }
        if (hash % 3 === 0) {
          const tx2 = px + ((hash >>> 5) & 14) + 6;
          const ty2 = py + ((hash >>> 9) & 14) + 6;
          ctx.fillStyle = '#3F9155';
          ctx.fillRect(tx2, ty2, 2, 4);
          ctx.fillRect(tx2 + 4, ty2 + 2, 2, 2);
          ctx.fillStyle = '#4ADE80';
          ctx.fillRect(tx2, ty2 - 2, 2, 2);
        }
        // Clover clusters
        if (hash % 5 === 0) {
          const cx2 = px + 6 + (ox * 2);
          const cy2 = py + 18 + oy;
          ctx.fillStyle = '#1E4D2B';
          ctx.fillRect(cx2, cy2, 6, 4);
          ctx.fillStyle = '#34D399';
          ctx.fillRect(cx2, cy2, 2, 2);
          ctx.fillRect(cx2 + 4, cy2, 2, 2);
          ctx.fillRect(cx2 + 2, cy2 + 2, 2, 2);
        }
        // Tiny Quarry border stones bleeding into eastern grass
        if (tx >= 60 && ty < 46 && hash % 8 === 0) {
          ctx.fillStyle = '#7C654F';
          ctx.fillRect(px + 10 + ox, py + 12 + oy, 4, 2);
          ctx.fillStyle = '#A68B6D';
          ctx.fillRect(px + 10 + ox, py + 10 + oy, 2, 2);
        }
        // Multi-pixel wildflower sprites
        if (hash % 13 === 0) {
          const fx = px + 8 + ox * 2;
          const fy = py + 8 + oy * 2;
          ctx.fillStyle = '#14532D';
          ctx.fillRect(fx, fy + 2, 4, 2);
          ctx.fillStyle = hash % 3 === 0 ? '#FDE047' : hash % 3 === 1 ? '#F472B6' : '#E0F2FE';
          ctx.fillRect(fx - 2, fy, 2, 2);
          ctx.fillRect(fx + 2, fy, 2, 2);
          ctx.fillRect(fx, fy - 2, 2, 2);
          ctx.fillStyle = '#FEF9C3';
          ctx.fillRect(fx, fy, 2, 2);
        }
        // Stepped pixel dappled canopy shadow below northern/western trees
        if (n === 2) {
          ctx.fillStyle = '#1A4528';
          ctx.fillRect(px + 2, py, TILE_SIZE - 4, 4);
          ctx.fillRect(px + 6, py + 4, TILE_SIZE - 12, 2);
        }
        if (w === 2) {
          ctx.fillStyle = '#1A4528';
          ctx.fillRect(px, py + 4, 4, TILE_SIZE - 8);
        }
      } else if (code === 4) {
        // Packed Earth Road: 2px pebble clusters, wheel ruts, stepped pixel grass tufts at edges
        ctx.fillStyle = '#775639';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Earth shading clusters
        ctx.fillStyle = '#63462D';
        if (hash % 2 === 0) ctx.fillRect(px + 4 + ox, py + 6 + oy, 10, 2);
        if (hash % 3 === 0) ctx.fillRect(px + 12 + ox, py + 18 + oy, 10, 2);

        // 2px pixel pebbles & sunlit dust
        ctx.fillStyle = '#926D4C';
        if (hash % 3 === 0) {
          ctx.fillRect(px + 6 + ox, py + 12 + oy, 4, 2);
          ctx.fillRect(px + 8 + ox, py + 10 + oy, 2, 2);
        }
        ctx.fillStyle = '#4F3621';
        if (hash % 5 === 0) {
          ctx.fillRect(px + 16 + ox, py + 20 + oy, 4, 2);
        }
        ctx.fillStyle = '#A8825E';
        if (hash % 7 === 0) {
          ctx.fillRect(px + 14 + ox, py + 6 + oy, 2, 2);
        }

        // Jagged 2px pixel grass tufts overlapping road borders
        ctx.fillStyle = '#2B663C';
        if (n === 1) {
          ctx.fillRect(px, py, 8, 4);
          ctx.fillRect(px + 10, py, 4, 2);
          ctx.fillRect(px + 16, py, 10, 4);
          ctx.fillRect(px + 28, py, 4, 2);
        }
        if (s === 1) {
          ctx.fillRect(px + 2, py + TILE_SIZE - 4, 10, 4);
          ctx.fillRect(px + 14, py + TILE_SIZE - 2, 4, 2);
          ctx.fillRect(px + 20, py + TILE_SIZE - 4, 8, 4);
        }
        if (w === 1) {
          ctx.fillRect(px, py + 2, 4, 10);
          ctx.fillRect(px, py + 14, 2, 4);
          ctx.fillRect(px, py + 20, 4, 8);
        }
        if (e === 1) {
          ctx.fillRect(px + TILE_SIZE - 4, py + 4, 4, 8);
          ctx.fillRect(px + TILE_SIZE - 2, py + 14, 2, 4);
          ctx.fillRect(px + TILE_SIZE - 4, py + 20, 4, 8);
        }
      } else if (code === 5) {
        // Organic Pixel Ashlar Flagstones & Bridges (NO uniform tile squares!)
        const distCenter = Math.hypot(tx - 60, ty - 45);
        const isCenterInlay =
          distCenter <= 4.3 && (Math.abs(tx - 60) === Math.abs(ty - 45) || tx === 60 || ty === 45);
        ctx.fillStyle = isCenterInlay ? '#686052' : '#535868';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Staggered organic pixel flagstones spanning half-tile offsets
        const shift = ((ty % 2) * 8 + (ox & 6)) & 14;
        ctx.fillStyle = isCenterInlay ? '#8F7338' : '#3C404E';
        ctx.fillRect(px, py + 14 + (ty % 2) * 2, TILE_SIZE, 2);
        ctx.fillRect(px + ((shift + 12) % 30), py, 2, 16);
        ctx.fillRect(px + ((shift + 26) % 30), py + 16, 2, 16);

        // 2px crisp bevel highlights on flagstone top edges
        ctx.fillStyle = isCenterInlay ? '#D9AA52' : '#6F778D';
        if (hash % 2 === 0) ctx.fillRect(px + 4 + ox, py + 2, 8, 2);
        if (hash % 3 === 0) ctx.fillRect(px + 12 + (ox >> 1), py + 18, 8, 2);

        // Subtle stone tone variations & moss crevices near meadow
        if (hash % 5 === 0) {
          ctx.fillStyle = '#474C5C';
          ctx.fillRect(px + 4 + oy, py + 20, 8, 6);
        }
        if ((n === 1 || s === 1 || w === 1 || e === 1) && hash % 4 === 0) {
          ctx.fillStyle = '#367D4A';
          ctx.fillRect(px + 2 + ox, py + 14, 4, 2);
        }

        // Stone bridge parapet curb edges wherever bordering inland water (0)
        const isLakeEdge = (c: number, oxCoord: number, oyCoord: number) =>
          c === 0 && oxCoord >= 2 && oxCoord < map.width - 2 && oyCoord >= 2 && oyCoord < map.height - 2;
        if (isLakeEdge(n, tx, ty - 1)) {
          ctx.fillStyle = '#2B3544';
          ctx.fillRect(px, py, TILE_SIZE, 4);
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(px + 2, py, TILE_SIZE - 4, 2);
        }
        if (isLakeEdge(s, tx, ty + 1)) {
          ctx.fillStyle = '#2B3544';
          ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(px + 2, py + TILE_SIZE - 2, TILE_SIZE - 4, 2);
        }
        if (isLakeEdge(w, tx - 1, ty)) {
          ctx.fillStyle = '#2B3544';
          ctx.fillRect(px, py, 4, TILE_SIZE);
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(px, py + 2, 2, TILE_SIZE - 4);
        }
        if (isLakeEdge(e, tx + 1, ty)) {
          ctx.fillStyle = '#2B3544';
          ctx.fillRect(px + TILE_SIZE - 4, py, 4, TILE_SIZE);
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(px + TILE_SIZE - 2, py + 2, 2, TILE_SIZE - 4);
        }
      } else if (code === 6) {
        // Sunlit Sand: stepped pixel ripples, wet-sand shore checkerboard, tiny shells
        ctx.fillStyle = '#B59259';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Stepped wet-sand band with 2px dithered shore blend
        ctx.fillStyle = '#8F7143';
        if (n === 0) {
          ctx.fillRect(px, py, TILE_SIZE, 4);
          for (let sx = 0; sx < TILE_SIZE; sx += 4) ctx.fillRect(px + sx, py + 4, 2, 2);
        }
        if (s === 0) {
          ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
          for (let sx = 2; sx < TILE_SIZE; sx += 4) ctx.fillRect(px + sx, py + TILE_SIZE - 6, 2, 2);
        }
        if (w === 0) {
          ctx.fillRect(px, py, 4, TILE_SIZE);
          for (let sy = 0; sy < TILE_SIZE; sy += 4) ctx.fillRect(px + 4, py + sy, 2, 2);
        }
        if (e === 0) {
          ctx.fillRect(px + TILE_SIZE - 4, py, 4, TILE_SIZE);
          for (let sy = 2; sy < TILE_SIZE; sy += 4) ctx.fillRect(px + TILE_SIZE - 6, py + sy, 2, 2);
        }
        if (hash % 3 === 0) {
          ctx.fillStyle = '#CBA96E';
          ctx.fillRect(px + 4 + ox, py + 8 + oy, 8, 2);
          ctx.fillRect(px + 6 + ox, py + 6 + oy, 4, 2);
        }
        if (hash % 6 === 0) {
          ctx.fillStyle = '#9E7E4A';
          ctx.fillRect(px + 14 + ox, py + 20 + oy, 6, 2);
        }
        if (hash % 17 === 0) {
          ctx.fillStyle = '#F5E6C8';
          ctx.fillRect(px + 10 + ox, py + 14 + oy, 2, 2);
        }
      } else if (code === 2) {
        // Forest floor undergrowth & dappled root shadow (towering trees are rendered in Pass 2 Y-sorted)
        ctx.fillStyle = neighborGroundFill();
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Stepped moss/leaf litter & wide root shadow under trunk base
        ctx.fillStyle = '#1B4326';
        ctx.fillRect(px + 2, py + 22, TILE_SIZE - 4, 8);
        ctx.fillStyle = '#102A18';
        ctx.fillRect(px + 4, py + 24, TILE_SIZE - 8, 6);
        if (hash % 3 === 0) {
          ctx.fillStyle = '#2B663C';
          ctx.fillRect(px + 2 + ox, py + 16, 6, 4);
        }
      } else if (code === 3) {
        // Faceted Pixel-Art Quarry Boulders & Ivy-Draped Rune Monoliths
        const isQuarryRock = tx >= 64 && ty < 45;
        ctx.fillStyle = neighborGroundFill();
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        // Stepped ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.fillRect(px + 4, py + 24, 24, 4);
        ctx.fillRect(px + 6, py + 28, 20, 2);

        if (isQuarryRock) {
          // Pixel sandstone boulder with dark outline & amber ore crystal vein
          ctx.fillStyle = '#36291E';
          ctx.fillRect(px + 4, py + 8, 24, 18);
          ctx.fillRect(px + 6, py + 4, 20, 22);
          ctx.fillStyle = '#574636';
          ctx.fillRect(px + 6, py + 8, 20, 16);
          ctx.fillStyle = '#7C654F';
          ctx.fillRect(px + 6, py + 6, 18, 12);
          ctx.fillStyle = '#A68B6D';
          ctx.fillRect(px + 8, py + 6, 12, 4);
          ctx.fillStyle = '#D6BC9B';
          ctx.fillRect(px + 10, py + 6, 6, 2);
          // Sparkling amber mineral vein
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(px + 10, py + 16, 6, 2);
          ctx.fillRect(px + 14, py + 18, 4, 2);
          ctx.fillStyle = '#FEF08A';
          ctx.fillRect(px + 12, py + 16, 2, 2);
        } else {
          // Pixel Rune Monolith with hanging ivy & glowing arcane sigil
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(px + 4, py + 6, 24, 20);
          ctx.fillRect(px + 6, py + 4, 20, 22);
          ctx.fillStyle = '#475569';
          ctx.fillRect(px + 6, py + 6, 20, 18);
          ctx.fillStyle = '#64748B';
          ctx.fillRect(px + 6, py + 4, 18, 12);
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(px + 8, py + 4, 12, 4);
          // Stepped ivy cluster
          ctx.fillStyle = '#15803D';
          ctx.fillRect(px + 4, py + 16, 6, 8);
          ctx.fillStyle = '#22C55E';
          ctx.fillRect(px + 4, py + 16, 4, 4);
          // Pixel rune cross
          ctx.fillStyle = hash % 2 === 0 ? '#34D399' : '#38BDF8';
          ctx.fillRect(px + 12, py + 12, 8, 2);
          ctx.fillRect(px + 15, py + 9, 2, 8);
        }
      }
    }
  }

  // Pass 2: Y-Sorted Towering Multi-Species Overworld Trees (56-76px tall, extending smoothly above tiles)
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.tiles[ty * map.width + tx] === 2) {
        drawOverworldTreePixel(ctx, tx, ty, map, 'full');
      }
    }
  }
}

export type OverworldTreeSpecies =
  | 'oak_grand'
  | 'pine_tall'
  | 'elder_broad'
  | 'cypress_tall';

export type OverworldTreeTone =
  | 'emerald'
  | 'woodland'
  | 'pine_sage'
  | 'autumn_olive';

const OVERWORLD_TREE_PALETTES: Record<
  OverworldTreeTone,
  { o: string; d: string; m: string; l: string; h: string }
> = {
  // Deep lush medieval forest green (matches #2B663C meadow seamlessly)
  emerald: {
    o: '#0C2113',
    d: '#153B22',
    m: '#225933',
    l: '#357D47',
    h: '#59A665',
  },
  // Warm sunlit woodland foliage
  woodland: {
    o: '#112612',
    d: '#1E451F',
    m: '#2F692D',
    l: '#478C3E',
    h: '#6EB35B',
  },
  // Cool moss-sage evergreen
  pine_sage: {
    o: '#0C211B',
    d: '#163B30',
    m: '#225747',
    l: '#357862',
    h: '#589E84',
  },
  // Muted golden-olive oak (used sparingly near eastern Sunlit Quarry)
  autumn_olive: {
    o: '#241F0E',
    d: '#3E3616',
    m: '#5E5120',
    l: '#85732E',
    h: '#AB9644',
  },
};

const TREE_SPRITE_OAK_GRAND: readonly string[] = [
  '.........oooooooo.........',
  '.......oohhhlllmmmo.......',
  '......ohhhlllllmmmmo......',
  '.....ohlllmllllmmdddo.....',
  '....oolllmmmmmmmmddddo....',
  '...oohhlmmmmmdmmmmddddo...',
  '..oohhlmmlllmmmmmmdddddo..',
  '..ohllmmlllllmmmmddddmdo..',
  '.ooollmmllllmmmmmmddmdddo.',
  '.ohhlmmmmllmmmmdddddddddo.',
  'oohllmmmmmmmmmddddmddddddo',
  'ohhllmmlllmmmddddmmddddddo',
  'ohllmmllllmmmddddddddddmdo',
  'oolmmmmmmmmmddddddmmdddddo',
  'oommmddddddddddddddmdddddo',
  '.odmmddddddddddddddddmdo..',
  '.oodddddooddddddooddddoo..',
  '..oooooooo..oooo..ooooo...',
  '.........kkbbbkk..........',
  '.........kwbbbbk..........',
  '.........kwbbbkk..........',
  '........kkwbbbbk..........',
  '........kkwbbbbkk.........',
  '........kkwbbbbbkk........',
  '.......kkwwbbbbbbkk.......',
  '.......kkwbbbbbbbbk.......',
  '......kkwbbbkbbbwbbk......',
  '.....sskkkkkkkkkkkkss.....',
  '....ssssssssssssssssss....',
];

const TREE_SPRITE_PINE_TALL: readonly string[] = [
  '..........oo..........',
  '.........ohho.........',
  '.........olmo.........',
  '........ohlmdo........',
  '........ollmmo........',
  '.......oohlmmdo.......',
  '......ohlmmddmdo......',
  '......oomddddmdo......',
  '.......oolmmdoo.......',
  '.....oohllmmddo.......',
  '....ohhlmmmddddo......',
  '....ollmmmmdddddo.....',
  '...oolmmddmddddmdo....',
  '...oomdddddddddddo....',
  '....oooodddddoooo.....',
  '...oohlmmmmmdddo......',
  '..ohhllmmmmdddddo.....',
  '..olllmmmddddddddo....',
  '.oolmmddddmdddddddo...',
  '.oomddddddddddddmdo...',
  '..ooooddddddddoooo....',
  '..oohllmmmmddddmdo....',
  '.ohhllmmmmmddddmddo...',
  '.oollmmmdddddddddddo..',
  'oolmmdddddmddddddmdoo.',
  'oomdddddddddddddddddo.',
  '.ooooooddddddddooooo..',
  '........kkwbbk........',
  '........kkwbbk........',
  '........kkwbbkk.......',
  '.......kkwbbbbk.......',
  '.......skkkkkks.......',
  '......ssssssssss......',
];

const TREE_SPRITE_ELDER_BROAD: readonly string[] = [
  '.......ooooooo..............',
  '.....oohhllllmo.............',
  '....ohhhlllllmmmo...........',
  '...ohllmmllllmddo...........',
  '..oollmmmmmmmmdddo..........',
  '..ohlmmmmmdmmmddddo.........',
  '.oohhlmmmmmmmmddddo.ooooo...',
  '.ohlllmmmmmmmmdddoollllmmmo.',
  '.oolmmmmmmmmmmdddoohllmmdddo',
  'oohlmmmmllmmmmddddohllmmdddo',
  'ohlmmmmmmmmmmmdddddommmmdddo',
  'oolmmmddddmmmmddddddmddddmdo',
  'oolmmddddddddddddddddddddmdo',
  '.odmmdddddddddddddddddddddo.',
  '.oodddddddddddooodddddddoo..',
  '..oooooooooooo..ooooooooo...',
  '........kkwbbk....kkbbk.....',
  '........kkwbbbk..kkbbk......',
  '.........kkwbbbkkwbbk.......',
  '..........kkwbbbbbbk........',
  '..........kkwbbbbbbk........',
  '..........kkwbbbbbbk........',
  '.........kkwbbbbbbbkk.......',
  '........kkwwbbbbbbbbkk......',
  '.......sskkkkkkkkkkkkss.....',
  '......ssssssssssssssssss....',
];

const TREE_SPRITE_CYPRESS_TALL: readonly string[] = [
  '..........oo..........',
  '.........ohho.........',
  '.........olmo.........',
  '........ohlmdo........',
  '........ollmmo........',
  '.......oohlmmdo.......',
  '.......ohllmmmo.......',
  '......oohllmmmdo......',
  '......ohllmmmddo......',
  '.....oohllmmmdddo.....',
  '.....ohlmmmddmmdo.....',
  '....oohlmmddddmdoo....',
  '....ohllmmddddmddo....',
  '...oohllmmddddddmdo...',
  '...ohllmmmddddddddo...',
  '..oohlmmmddddddmmdoo..',
  '..oollmmdddddddddddo..',
  '..oommdddddddddddddo..',
  '...ooodddddddddmdoo...',
  '....ooodddddddddoo....',
  '.....oooodddddooo.....',
  '........kkwbk.........',
  '........kkwbk.........',
  '........kkwbk.........',
  '........kkwbkk........',
  '.......kkwbbbk........',
  '.......skkkkks........',
  '......sssssssss.......',
];

const TREE_SPRITES: Record<OverworldTreeSpecies, readonly string[]> = {
  oak_grand: TREE_SPRITE_OAK_GRAND,
  pine_tall: TREE_SPRITE_PINE_TALL,
  elder_broad: TREE_SPRITE_ELDER_BROAD,
  cypress_tall: TREE_SPRITE_CYPRESS_TALL,
};

export function resolveOverworldTreeMeta(
  tx: number,
  ty: number
): {
  species: OverworldTreeSpecies;
  tone: OverworldTreeTone;
  flipX: boolean;
  jitterX: number;
  yLift: number;
} {
  const hash = ((tx * 73856093) ^ (ty * 19349663) ^ ((tx + ty) * 83492791)) >>> 0;
  const roll = hash % 100;
  const nearLake = tx < 54 && ty > 48;
  const nearSanctum = tx > 64 && ty > 46;
  const nearQuarry = tx >= 60 && ty <= 46;

  let species: OverworldTreeSpecies;
  if (nearLake) {
    species =
      roll < 34
        ? 'oak_grand'
        : roll < 64
          ? 'elder_broad'
          : roll < 84
            ? 'cypress_tall'
            : 'pine_tall';
  } else if (nearSanctum) {
    species =
      roll < 36
        ? 'elder_broad'
        : roll < 68
          ? 'oak_grand'
          : roll < 86
            ? 'pine_tall'
            : 'cypress_tall';
  } else {
    species =
      roll < 36
        ? 'oak_grand'
        : roll < 68
          ? 'pine_tall'
          : roll < 86
            ? 'elder_broad'
            : 'cypress_tall';
  }

  const toneRoll = (hash >>> 5) % 100;
  let tone: OverworldTreeTone;
  if (nearQuarry && toneRoll < 36) {
    tone = 'autumn_olive';
  } else if (species === 'pine_tall' || species === 'cypress_tall') {
    tone = toneRoll < 55 ? 'emerald' : 'pine_sage';
  } else if (nearLake) {
    tone = toneRoll < 50 ? 'pine_sage' : toneRoll < 85 ? 'emerald' : 'woodland';
  } else {
    tone = toneRoll < 48 ? 'emerald' : toneRoll < 84 ? 'woodland' : 'pine_sage';
  }

  const flipX = ((hash >>> 9) & 1) === 1 && species === 'elder_broad';
  const jitterX = (((hash >>> 10) % 5) - 2) * 2; // -4, -2, 0, +2, +4
  const yLift = (((hash >>> 13) % 3) * 2); // 0, 2, or 4px vertical variety
  return { species, tone, flipX, jitterX, yLift };
}

/**
 * Draws a towering 16-bit pixel-art Overworld tree (52-66px tall, ~1.6x-1.9x player height)
 * from hand-authored 2px pixel-grid sprites across 4 cohesive woodland species.
 */
export function drawOverworldTreePixel(
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  _map: DungeonMap,
  mode: 'full' | 'canopy' = 'full'
): void {
  const { species, tone, flipX, jitterX, yLift } = resolveOverworldTreeMeta(tx, ty);
  const rows = TREE_SPRITES[species];
  const pal = OVERWORLD_TREE_PALETTES[tone];
  const cols = rows[0].length;
  const pxW = cols * 2;
  const pxH = rows.length * 2;

  const startX = tx * TILE_SIZE + 16 + jitterX - Math.round(pxW / 2);
  const startY = ty * TILE_SIZE + 30 - yLift - pxH;
  const rowLimit = mode === 'canopy' ? Math.max(0, rows.length - 8) : rows.length;

  const colorForChar = (ch: string): string | null => {
    switch (ch) {
      case 'o':
        return pal.o;
      case 'd':
        return pal.d;
      case 'm':
        return pal.m;
      case 'l':
        return pal.l;
      case 'h':
        return pal.h;
      case 'k':
        return '#26140B';
      case 'b':
        return '#52301C';
      case 'w':
        return '#784A2D';
      case 's':
        return 'rgba(0, 0, 0, 0.25)';
      default:
        return null;
    }
  };

  for (let r = 0; r < rowLimit; r++) {
    const row = rows[r];
    let c = 0;
    while (c < cols) {
      const ch = row[flipX ? cols - 1 - c : c];
      const color = colorForChar(ch);
      if (!color) {
        c++;
        continue;
      }
      let span = 1;
      while (c + span < cols && row[flipX ? cols - 1 - (c + span) : c + span] === ch) {
        span++;
      }
      ctx.fillStyle = color;
      ctx.fillRect(startX + c * 2, startY + r * 2, span * 2, 2);
      c += span;
    }
  }
}

/**
 * Draws the upper overhanging canopy of Overworld trees on top of any player occluded behind them,
 * giving true 2.5D forest depth while leaving unoccluded areas on the cached map at zero extra cost.
 */
export function drawOverworldTreeCanopyForeground(
  ctx: CanvasRenderingContext2D,
  map: DungeonMap,
  worldView: WorldViewBounds,
  players: ReadonlyArray<{ x: number; y: number; downed?: boolean }>
): void {
  if (!players || players.length === 0) return;
  const minTx = Math.max(0, Math.floor((worldView.left - 32) / TILE_SIZE));
  const maxTx = Math.min(map.width - 1, Math.ceil((worldView.right + 32) / TILE_SIZE));
  const minTy = Math.max(0, Math.floor((worldView.top - 16) / TILE_SIZE));
  const maxTy = Math.min(map.height - 1, Math.ceil((worldView.bottom + 72) / TILE_SIZE));

  ctx.save();
  ctx.globalAlpha = 0.88;
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (map.tiles[ty * map.width + tx] !== 2) continue;
      const treeCx = tx * TILE_SIZE + 16;
      const treeBaseY = ty * TILE_SIZE + 20;
      let occluded = false;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.y < treeBaseY && treeBaseY - p.y < 64 && Math.abs(p.x - treeCx) < 34) {
          occluded = true;
          break;
        }
      }
      if (occluded) {
        drawOverworldTreePixel(ctx, tx, ty, map, 'canopy');
      }
    }
  }
  ctx.restore();
}

/**
 * Draws a crisp stepped pixel-art crystal spire cluster.
 */
function drawPixelCrystalSpire(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  darkColor: string,
  midColor: string,
  hiColor: string,
  tipColor: string
): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  // Base shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(rx - 8, ry + 4, 16, 4);
  // Dark crystal silhouette
  ctx.fillStyle = darkColor;
  ctx.fillRect(rx - 6, ry - 4, 12, 10);
  ctx.fillRect(rx - 4, ry - 10, 8, 16);
  ctx.fillRect(rx - 2, ry - 14, 4, 20);
  // Mid facet
  ctx.fillStyle = midColor;
  ctx.fillRect(rx - 4, ry - 4, 8, 8);
  ctx.fillRect(rx - 2, ry - 12, 4, 16);
  // Lit left facet & tip
  ctx.fillStyle = hiColor;
  ctx.fillRect(rx - 2, ry - 10, 2, 12);
  ctx.fillRect(rx - 4, ry - 2, 2, 6);
  ctx.fillStyle = tipColor;
  ctx.fillRect(rx - 2, ry - 12, 2, 4);
}

/**
 * Draws crisp stepped pixel-art Overworld Landmark Centerpieces & Drifting Pixel Clouds.
 * Replaces smooth vector arcs and ellipses with pure 2px pixel-art shapes.
 */
export function drawOverworldPixelLandmarks(
  ctx: CanvasRenderingContext2D,
  worldView: WorldViewBounds,
  now: number
): void {
  const viewPad = 240;
  const inViewPt = (wx: number, wy: number) =>
    wx >= worldView.left - viewPad &&
    wx <= worldView.right + viewPad &&
    wy >= worldView.top - viewPad &&
    wy <= worldView.bottom + viewPad;

  // 1. Crossroads Bastion (60.5, 45.5): Pixel-art Inlaid 8-point Brass Compass Rose
  const cbX = Math.round(60.5 * TILE_SIZE);
  const cbY = Math.round(45.5 * TILE_SIZE);
  if (inViewPt(cbX, cbY)) {
    ctx.fillStyle = 'rgba(217, 170, 82, 0.36)';
    drawPixelCircleOutline(ctx, cbX, cbY, 74, 2, 2);
    drawPixelCircleOutline(ctx, cbX, cbY, 48, 2, 2);

    // Cardinal N/S/E/W stepped pixel spikes
    ctx.fillStyle = 'rgba(245, 158, 11, 0.42)';
    for (let d = 14; d <= 68; d += 2) {
      const halfW = Math.max(2, Math.floor((68 - d) / 10) * 2 + 2);
      ctx.fillRect(cbX - halfW, cbY - d, halfW * 2, 2); // N
      ctx.fillRect(cbX - halfW, cbY + d - 2, halfW * 2, 2); // S
      ctx.fillRect(cbX - d, cbY - halfW, 2, halfW * 2); // W
      ctx.fillRect(cbX + d - 2, cbY - halfW, 2, halfW * 2); // E
    }
    // Diagonal NE/NW/SE/SW stepped pixel spikes
    ctx.fillStyle = 'rgba(253, 224, 71, 0.28)';
    for (let d = 12; d <= 36; d += 2) {
      ctx.fillRect(cbX + d - 2, cbY - d, 4, 4);
      ctx.fillRect(cbX - d - 2, cbY - d, 4, 4);
      ctx.fillRect(cbX + d - 2, cbY + d - 4, 4, 4);
      ctx.fillRect(cbX - d - 2, cbY + d - 4, 4, 4);
    }
    // Central inlaid amber jewel block
    ctx.fillStyle = 'rgba(253, 224, 71, 0.55)';
    ctx.fillRect(cbX - 6, cbY - 6, 12, 12);
    ctx.fillStyle = '#FEF08A';
    ctx.fillRect(cbX - 2, cbY - 2, 4, 4);
  }

  // 2. Emerald Woods (31.5, 22.5): Stepped Pixel Sylvan Runestone Circle
  const ewX = Math.round(31.5 * TILE_SIZE);
  const ewY = Math.round(22.5 * TILE_SIZE);
  if (inViewPt(ewX, ewY)) {
    const glow = 0.34 + Math.sin(now * 0.0025) * 0.12;
    ctx.fillStyle = `rgba(52, 211, 153, ${glow.toFixed(2)})`;
    drawPixelCircleOutline(ctx, ewX, ewY, 56, 2, 2, 3);

    // 6 Mossy Pixel Standing Stones
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + now * 0.00018;
      const sx = Math.round(ewX + Math.cos(a) * 56);
      const sy = Math.round(ewY + Math.sin(a) * 56);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(sx - 4, sy - 6, 8, 12);
      ctx.fillStyle = '#475569';
      ctx.fillRect(sx - 2, sy - 4, 4, 8);
      ctx.fillStyle = '#34D399';
      ctx.fillRect(sx - 2, sy - 2, 4, 2);
      ctx.fillRect(sx, sy - 4, 2, 6);
    }
  }

  // 3. Sunlit Quarry (89.5, 23.5): Faceted Pixel Amberstone Crystal Outcrops
  const sqX = Math.round(89.5 * TILE_SIZE);
  const sqY = Math.round(23.5 * TILE_SIZE);
  if (inViewPt(sqX, sqY)) {
    const crystalSpots = [
      [-64, -36],
      [68, -28],
      [-54, 48],
      [60, 44],
    ] as const;
    for (const [ox, oy] of crystalSpots) {
      drawPixelCrystalSpire(
        ctx,
        sqX + ox,
        sqY + oy,
        '#78350F',
        '#D97706',
        '#FBBF24',
        '#FEF08A'
      );
      drawPixelCrystalSpire(
        ctx,
        sqX + ox + 8,
        sqY + oy + 4,
        '#78350F',
        '#B45309',
        '#F59E0B',
        '#FDE047'
      );
    }
  }

  // 4. Whispering Lake (30.5, 66.5): Stepped Pixel Shore Ripples & Timber Pier Pilings
  const wlX = Math.round(30.5 * TILE_SIZE);
  const wlY = Math.round(66.5 * TILE_SIZE);
  if (inViewPt(wlX, wlY)) {
    for (let r = 0; r < 2; r++) {
      const phase = (now * 0.0004 + r * 0.5) % 1;
      const rad = Math.round((148 + phase * 34) / 2) * 2;
      ctx.fillStyle = `rgba(186, 230, 253, ${((1 - phase) * 0.34).toFixed(2)})`;
      drawPixelCircleOutline(ctx, wlX, wlY, rad, 2, 2, 4);
    }
    const pilingsY = [71.5 * TILE_SIZE, 73.5 * TILE_SIZE, 75.5 * TILE_SIZE];
    for (const py of pilingsY) {
      for (const px of [28 * TILE_SIZE - 4, 32 * TILE_SIZE + 4]) {
        const rx = Math.round(px);
        const ry = Math.round(py);
        ctx.fillStyle = '#291810';
        ctx.fillRect(rx - 4, ry - 4, 8, 10);
        ctx.fillStyle = '#7C5A3C';
        ctx.fillRect(rx - 2, ry - 4, 4, 4);
        ctx.fillStyle = '#A8825E';
        ctx.fillRect(rx - 2, ry - 4, 2, 2);
      }
    }
  }

  // 5. Shattered Sanctum (88.5, 66.5): Pixel Amethyst Arcane Dais Sigil
  const ssX = Math.round(88.5 * TILE_SIZE);
  const ssY = Math.round(66.5 * TILE_SIZE);
  if (inViewPt(ssX, ssY)) {
    const pulse = 0.32 + Math.sin(now * 0.0022) * 0.12;
    ctx.fillStyle = `rgba(167, 139, 250, ${pulse.toFixed(2)})`;
    drawPixelCircleOutline(ctx, ssX, ssY, 62, 2, 2);
    // Rotating 4 corner rune stones in pixel coordinates
    const rot = now * 0.00025;
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2;
      const rx = Math.round(ssX + Math.cos(a) * 44);
      const ry = Math.round(ssY + Math.sin(a) * 44);
      ctx.fillStyle = `rgba(196, 181, 253, ${(pulse + 0.15).toFixed(2)})`;
      ctx.fillRect(rx - 4, ry - 4, 8, 8);
      ctx.fillStyle = '#E9D5FF';
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
    }
  }

  // 6. Stepped Pixel-Art Drifting High-Altitude Cloud Shadows
  ctx.fillStyle = 'rgba(10, 18, 28, 0.075)';
  const driftX = (now * 0.018) % 900;
  const driftY = (now * 0.007) % 700;
  const startCx = Math.floor((worldView.left - 300) / 520) * 520;
  const startCy = Math.floor((worldView.top - 300) / 420) * 420;
  for (let cy = startCy; cy <= worldView.bottom + 300; cy += 420) {
    for (let cx = startCx; cx <= worldView.right + 300; cx += 520) {
      const sx = Math.round((cx + ((driftX + ((cy * 17) % 300)) % 520)) / 4) * 4;
      const sy = Math.round((cy + ((driftY + ((cx * 13) % 240)) % 420)) / 4) * 4;
      // Stepped pixel cloud silhouette (4 horizontal stacked pixel bands)
      ctx.fillRect(sx - 68, sy - 32, 128, 16);
      ctx.fillRect(sx - 96, sy - 16, 192, 24);
      ctx.fillRect(sx - 80, sy + 8, 160, 16);
      ctx.fillRect(sx - 44, sy + 24, 96, 12);
    }
  }
}

/**
 * Renders the Open World War Font zone with crisp pixel-art capture ring pips,
 * stepped runic perimeter, and faceted floating pixel crystal obelisk.
 */
export function drawOverworldFontZonePixel(
  ctx: CanvasRenderingContext2D,
  z: FieldZoneState,
  now: number
): void {
  const fontKind = z.quadrant || 1;
  const baseColor =
    fontKind === 1 ? '#EF4444' : fontKind === 2 ? '#34D399' : '#38BDF8';
  const darkColor =
    fontKind === 1 ? '#7F1D1D' : fontKind === 2 ? '#064E3B' : '#0C4A6E';
  const hiColor =
    fontKind === 1 ? '#FCA5A5' : fontKind === 2 ? '#A7F3D0' : '#BAE6FD';
  const fillTint =
    fontKind === 1
      ? 'rgba(239, 68, 68, 0.13)'
      : fontKind === 2
        ? 'rgba(52, 211, 153, 0.13)'
        : 'rgba(56, 189, 248, 0.13)';
  const isContested = z.ownerId === 'contested';
  const pct = Math.max(0, Math.min(100, z.stage ?? 0));
  const zx = Math.round(z.x);
  const zy = Math.round(z.y);

  // Quantized stepped pixel aura disc
  ctx.fillStyle = fillTint;
  drawPixelFilledDisc(ctx, zx, zy, z.radius, 4);

  // Crisp pixel perimeter ring
  ctx.fillStyle = isContested ? '#F59E0B' : baseColor;
  ctx.globalAlpha = 0.55;
  drawPixelCircleOutline(ctx, zx, zy, z.radius, 2, 2);
  ctx.globalAlpha = 1;

  // 24 discrete pixel capture gauge blocks around outer perimeter
  const segCount = 24;
  const litSegs = Math.round((pct / 100) * segCount);
  for (let i = 0; i < segCount; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / segCount;
    const px = Math.round((zx + Math.cos(a) * (z.radius + 5)) / 2) * 2;
    const py = Math.round((zy + Math.sin(a) * (z.radius + 5)) / 2) * 2;
    ctx.fillStyle =
      i < litSegs
        ? isContested
          ? '#F59E0B'
          : '#FDE047'
        : 'rgba(15, 23, 42, 0.55)';
    ctx.fillRect(px - 2, py - 2, 4, 4);
  }

  // Inner rotating pixel rune circle + 4 orbiting rune blocks
  ctx.fillStyle = baseColor;
  ctx.globalAlpha = 0.72;
  drawPixelCircleOutline(ctx, zx, zy, Math.round(z.radius * 0.56), 2, 2, 3);
  ctx.globalAlpha = 1;
  const rot = now * 0.0014;
  for (let i = 0; i < 4; i++) {
    const a = rot + (i * Math.PI) / 2;
    const rx = Math.round((zx + Math.cos(a) * (z.radius * 0.56)) / 2) * 2;
    const ry = Math.round((zy + Math.sin(a) * (z.radius * 0.56)) / 2) * 2;
    ctx.fillStyle = hiColor;
    ctx.fillRect(rx - 2, ry - 2, 4, 4);
  }

  // Floating faceted pixel crystal obelisk at center
  const bobCrystal = Math.round(Math.sin(now * 0.004) * 3);
  drawPixelCrystalSpire(ctx, zx, zy + bobCrystal, darkColor, baseColor, hiColor, '#FFFFFF');
}

export interface DungeonBiomePalette {
  voidBg: string;
  floorA: string;
  floorB: string;
  moss: string;
  wallTop: string;
  wallFace: string;
  pillar: string;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return [64, 68, 82];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [64, 68, 82];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Renders 2.5D neighbor-aware 16-bit pixel-art dungeon floors, chunky 2px-aligned
 * ashlar masonry walls, clean perimeter parapets, cast floor shadows, and fluted pillars.
 */
export function renderDungeonTileMap(
  ctx: CanvasRenderingContext2D,
  map: DungeonMap,
  palette: DungeonBiomePalette
): void {
  const tileAt = (cx: number, cy: number): number => {
    if (cx < 0 || cy < 0 || cx >= map.width || cy >= map.height) return 0;
    return map.tiles[cy * map.width + cx];
  };
  const isFloorCode = (c: number) => c === 1 || c === 3 || c === 5;

  // Harmonious stone tones derived from each biome palette (never stark black grid lines)
  const wallMortar = mixHex(palette.wallFace, palette.voidBg, 0.28);
  const wallBrickA = mixHex(palette.wallFace, palette.wallTop, 0.48);
  const wallBrickB = mixHex(palette.wallFace, palette.wallTop, 0.30);
  const wallBrickHi = mixHex(palette.wallTop, '#FFFFFF', 0.16);
  const wallCapMid = palette.wallTop;
  const wallCapDark = mixHex(palette.wallTop, palette.voidBg, 0.46);
  const wallCapFleck = mixHex(wallCapDark, palette.wallTop, 0.22);
  const floorMortar = mixHex(palette.floorB, palette.voidBg, 0.18);
  const floorBase = mixHex(palette.floorA, palette.floorB, 0.5);
  const floorSlabA = palette.floorA;
  const floorSlabB = palette.floorB;
  const floorSlabWarm = mixHex(palette.floorA, palette.wallTop, 0.16);
  const floorSlabCool = mixHex(palette.floorB, palette.voidBg, 0.10);
  const floorHi = mixHex(palette.floorA, '#FFFFFF', 0.09);
  const roomTrimColor = mixHex(palette.wallTop, palette.floorA, 0.58);
  const pillarShadow = mixHex(palette.wallFace, palette.voidBg, 0.24);
  const pillarHi = mixHex(palette.pillar, '#FFFFFF', 0.20);

  // Build fast room lookup grid so start/shrine/treasure/boss chambers get bespoke floor inlays
  const roomByTile = new Array<typeof map.rooms[number] | null>(map.width * map.height).fill(null);
  for (const r of map.rooms || []) {
    const x0 = Math.max(0, r.x);
    const y0 = Math.max(0, r.y);
    const x1 = Math.min(map.width - 1, r.x + r.w - 1);
    const y1 = Math.min(map.height - 1, r.y + r.h - 1);
    for (let ry = y0; ry <= y1; ry++) {
      for (let rx = x0; rx <= x1; rx++) {
        roomByTile[ry * map.width + rx] = r;
      }
    }
  }

  // Index procedural floor decals & corner/span cobwebs for proper 2.5D Z-order
  const floorDecalsByTile = new Map<number, DungeonDecal[]>();
  const cobwebDecals: DungeonDecal[] = [];
  if (map.decals && map.decals.length > 0) {
    for (const decal of map.decals) {
      if (decal.x < 0 || decal.y < 0 || decal.x >= map.width || decal.y >= map.height) continue;
      if (decal.kind === 'cobweb_corner' || decal.kind === 'cobweb_span') {
        cobwebDecals.push(decal);
      } else {
        const key = decal.y * map.width + decal.x;
        let bucket = floorDecalsByTile.get(key);
        if (!bucket) {
          bucket = [];
          floorDecalsByTile.set(key, bucket);
        }
        bucket.push(decal);
      }
    }
  }

  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const code = map.tiles[ty * map.width + tx];
      if (code === 0) continue;
      const px = tx * TILE_SIZE;
      const py = ty * TILE_SIZE;
      const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;

      const n = tileAt(tx, ty - 1);
      const s = tileAt(tx, ty + 1);
      const w = tileAt(tx - 1, ty);
      const e = tileAt(tx + 1, ty);
      const nw = tileAt(tx - 1, ty - 1);

      if (code === 1 || code === 5) {
        // 1. Multi-slab 2px-aligned cut flagstone floor (breaks up repetitive 32x32 grid)
        ctx.fillStyle = floorMortar;
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

        const slabColor = (offset: number) => {
          const v = (hash + offset) % 5;
          return v === 0
            ? floorSlabA
            : v === 1
              ? floorSlabB
              : v === 2
                ? floorSlabWarm
                : v === 3
                  ? floorBase
                  : floorSlabCool;
        };

        const pattern = (hash >>> 3) & 3;
        if (pattern === 0) {
          // 2x2 asymmetric cut flagstones
          const sx = (tx & 1) === 0 ? 18 : 14;
          const sy = (ty & 1) === 0 ? 14 : 18;
          ctx.fillStyle = slabColor(0);
          ctx.fillRect(px, py, sx - 2, sy - 2);
          ctx.fillStyle = slabColor(1);
          ctx.fillRect(px + sx, py, TILE_SIZE - sx - 2, sy - 2);
          ctx.fillStyle = slabColor(2);
          ctx.fillRect(px, py + sy, sx - 2, TILE_SIZE - sy - 2);
          ctx.fillStyle = slabColor(3);
          ctx.fillRect(px + sx, py + sy, TILE_SIZE - sx - 2, TILE_SIZE - sy - 2);
          // Subtle top-left bevel highlight on select slabs
          if (hash % 3 === 0) {
            ctx.fillStyle = floorHi;
            ctx.fillRect(px, py, Math.max(4, sx - 4), 2);
          }
        } else if (pattern === 1) {
          // Wide ashlar horizontal slabs (breaks square monotony)
          ctx.fillStyle = slabColor(0);
          ctx.fillRect(px, py, TILE_SIZE - 2, 14);
          ctx.fillStyle = slabColor(2);
          ctx.fillRect(px, py + 16, 12, 14);
          ctx.fillStyle = slabColor(4);
          ctx.fillRect(px + 14, py + 16, 16, 14);
          if (hash % 2 === 0) {
            ctx.fillStyle = floorHi;
            ctx.fillRect(px + 2, py, 10, 2);
          }
        } else if (pattern === 2) {
          // Vertical runner + 2 offset cobbles
          ctx.fillStyle = slabColor(1);
          ctx.fillRect(px, py, 14, TILE_SIZE - 2);
          ctx.fillStyle = slabColor(3);
          ctx.fillRect(px + 16, py, 14, 16);
          ctx.fillStyle = slabColor(0);
          ctx.fillRect(px + 16, py + 18, 14, 12);
          if (hash % 4 === 0) {
            ctx.fillStyle = floorHi;
            ctx.fillRect(px + 16, py, 8, 2);
          }
        } else {
          // Single grand floor slab with corner relief
          ctx.fillStyle = slabColor(0);
          ctx.fillRect(px, py, TILE_SIZE - 2, TILE_SIZE - 2);
          ctx.fillStyle = floorHi;
          ctx.fillRect(px + 2, py + 2, 12, 2);
          ctx.fillRect(px + 2, py + 2, 2, 8);
          if (hash % 2 === 0) {
            ctx.fillStyle = floorMortar;
            ctx.fillRect(px + 10, py + 14, 10, 2);
            ctx.fillRect(px + 14, py + 16, 2, 6);
          }
        }

        // 2. Room-Aware Architectural Floor Trim & Centerpiece Inlays
        const room = roomByTile[ty * map.width + tx];
        if (room && room.w >= 5 && room.h >= 5) {
          const onRoomBorder =
            tx === room.x || tx === room.x + room.w - 1 || ty === room.y || ty === room.y + room.h - 1;
          const distCenter = Math.hypot(tx - room.cx, ty - room.cy);

          if (onRoomBorder) {
            ctx.fillStyle = roomTrimColor;
            if (ty === room.y) ctx.fillRect(px, py + 2, TILE_SIZE, 2);
            if (ty === room.y + room.h - 1) ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 2);
            if (tx === room.x) ctx.fillRect(px + 2, py, 2, TILE_SIZE);
            if (tx === room.x + room.w - 1) ctx.fillRect(px + TILE_SIZE - 4, py, 2, TILE_SIZE);
          }

          if (room.type === 'boss' && distCenter <= 2.4 && distCenter >= 1.1) {
            // Carved boss arena ritual ring border
            ctx.fillStyle = map.biome === 'ember' ? 'rgba(234, 88, 12, 0.24)' : 'rgba(168, 85, 247, 0.20)';
            ctx.fillRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8);
            ctx.fillStyle = roomTrimColor;
            ctx.fillRect(px + 12, py + 12, 8, 8);
          } else if (room.type === 'shrine' && Math.abs(tx - room.cx) <= 1 && Math.abs(ty - room.cy) <= 1) {
            // Sacred emerald sanctum stone dais around shrine (octagonal corner & pedestal trim)
            ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
            ctx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
            if (Math.abs(tx - room.cx) === 1 && Math.abs(ty - room.cy) === 1) {
              ctx.fillStyle = 'rgba(110, 231, 183, 0.22)';
              ctx.fillRect(px + 12, py + 12, 8, 8);
            } else if (tx === room.cx && ty === room.cy) {
              ctx.fillStyle = 'rgba(110, 231, 183, 0.26)';
              ctx.fillRect(px + 6, py + 6, TILE_SIZE - 12, TILE_SIZE - 12);
            }
          } else if (room.type === 'treasure' && Math.abs(tx - room.cx) <= 1 && Math.abs(ty - room.cy) <= 1) {
            // Gilded treasury stone rug
            ctx.fillStyle = 'rgba(180, 83, 9, 0.20)';
            ctx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
            ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
            ctx.fillRect(px + 6, py + 6, 4, 4);
            ctx.fillRect(px + TILE_SIZE - 10, py + TILE_SIZE - 10, 4, 4);
          } else if (room.type === 'start' && distCenter <= 1.5) {
            // Entrance sanctuary compass medallion
            ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
            ctx.fillRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8);
            ctx.fillStyle = floorHi;
            ctx.fillRect(px + 12, py + 12, 8, 8);
          }
        }

        // 3. Biome-Specific Pixel Floor Details (Floors 6-10 kept clean so flagstones, cracks & cobwebs stand out)
        if (map.biome === 'catacombs') {
          if (hash % 17 === 0) {
            // Recessed cast-iron crypt drainage grate
            ctx.fillStyle = wallMortar;
            ctx.fillRect(px + 8, py + 8, 16, 16);
            ctx.fillStyle = '#475569';
            ctx.fillRect(px + 10, py + 8, 2, 16);
            ctx.fillRect(px + 14, py + 8, 2, 16);
            ctx.fillRect(px + 18, py + 8, 2, 16);
            ctx.fillRect(px + 22, py + 8, 2, 16);
          }
        } else if (map.biome === 'ember' && hash % 9 === 0) {
          // Glowing magma seam in basalt flagstones
          ctx.fillStyle = '#EA580C';
          ctx.fillRect(px + 8, py + 14, 8, 2);
          ctx.fillRect(px + 14, py + 16, 6, 2);
          ctx.fillStyle = '#FACC15';
          ctx.fillRect(px + 12, py + 14, 4, 2);
        } else if (map.biome === 'astral' && hash % 8 === 0) {
          // Starlit silver-blue celestial constellation dots
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(px + 8, py + 10, 2, 2);
          ctx.fillRect(px + 18, py + 20, 2, 2);
          ctx.fillStyle = '#BAE6FD';
          ctx.fillRect(px + 12, py + 14, 4, 2);
        } else if (map.biome === 'void' && hash % 8 === 0) {
          // Void rift crystal fleck
          ctx.fillStyle = '#A855F7';
          ctx.fillRect(px + 10, py + 12, 4, 2);
          ctx.fillRect(px + 12, py + 14, 2, 4);
        }

        // 4. Organic Wall-Edge Moss & Scattered Rubble Chips
        if ((n === 2 || w === 2 || e === 2) && hash % 3 === 0) {
          if (map.biome === 'courtyard' || map.biome === 'catacombs' || map.biome === 'reliquary') {
            ctx.fillStyle = palette.moss;
            const mx = w === 2 ? px + 2 : px + 6;
            const my = n === 2 ? py + 4 : py + 18;
            ctx.fillRect(mx, my, 6, 4);
            ctx.fillRect(mx + 4, my + 2, 4, 4);
          } else {
            ctx.fillStyle = wallBrickB;
            ctx.fillRect(px + 6, py + 8, 4, 2);
            ctx.fillRect(px + 20, py + 22, 2, 2);
          }
        } else if (hash % 7 === 0) {
          // Subtle stepped fracture chip
          ctx.fillStyle = floorMortar;
          ctx.fillRect(px + 18, py + 8, 4, 2);
          ctx.fillRect(px + 20, py + 10, 4, 2);
        }

        // 4.5 Procedural Room Floor Decals (cracked tiles, fallen masonry rubble, bones, shards)
        const tileDecals = floorDecalsByTile.get(ty * map.width + tx);
        if (tileDecals) {
          for (const decal of tileDecals) {
            drawDungeonDecalPixel(ctx, decal, map.biome, palette);
          }
        }

        // 5. 2.5D Cast Wall Shadows onto walkable floor (stepped 2px blocks)
        if (n === 2) {
          ctx.fillStyle = 'rgba(0,0,0,0.30)';
          ctx.fillRect(px, py, TILE_SIZE, 4);
          ctx.fillStyle = 'rgba(0,0,0,0.14)';
          ctx.fillRect(px, py + 4, TILE_SIZE, 2);
        }
        if (w === 2) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(px, py, 4, TILE_SIZE);
        }
        if (n !== 2 && w !== 2 && nw === 2) {
          ctx.fillStyle = 'rgba(0,0,0,0.14)';
          ctx.fillRect(px, py, 4, 4);
        }
      } else if (code === 2) {
        const nWall = n === 2;
        const sWall = s === 2;
        const wWall = w === 2;
        const eWall = e === 2;
        const sFloor = isFloorCode(s);
        const nFloor = isFloorCode(n);
        const wFloor = isFloorCode(w);
        const eFloor = isFloorCode(e);

        if (sFloor) {
          // EXPOSED SOUTH-FACING DUNGEON WALL (2px-aligned Parapet Cap + 2 Ashlar Stone Courses)
          // 1. Parapet stone cap (py .. py+10)
          ctx.fillStyle = wallCapMid;
          ctx.fillRect(px, py, TILE_SIZE, 10);

          if (!nWall) {
            ctx.fillStyle = wallMortar;
            ctx.fillRect(px, py, TILE_SIZE, 2);
            ctx.fillStyle = wallBrickHi;
            ctx.fillRect(px + (wWall ? 0 : 2), py + 2, TILE_SIZE - (wWall ? 0 : 2) - (eWall ? 0 : 2), 2);
          }
          if (!wWall) {
            ctx.fillStyle = wallMortar;
            ctx.fillRect(px, py, 2, TILE_SIZE);
          }
          if (!eWall) {
            ctx.fillStyle = wallMortar;
            ctx.fillRect(px + TILE_SIZE - 2, py, 2, TILE_SIZE);
          }
          // Bright pixel parapet brow lip
          ctx.fillStyle = wallBrickHi;
          ctx.fillRect(px + (wWall ? 0 : 2), py + 8, TILE_SIZE - (wWall ? 0 : 2) - (eWall ? 0 : 2), 2);

          // 2. Front Cut-Stone Masonry (py+10 .. py+32): soft stone mortar + 2 chunky 2px-aligned courses
          ctx.fillStyle = wallMortar;
          ctx.fillRect(px, py + 10, TILE_SIZE, 22);

          const leftInset = wWall ? 0 : 2;
          const rightInset = eWall ? 0 : 2;
          const splitTop = tx % 2 === 0 ? 16 : 12;
          const splitBot = tx % 2 === 0 ? 10 : 20;

          // Upper stone course (py+12 .. py+20, 8px tall)
          const u1W = Math.max(4, splitTop - leftInset);
          const u2X = splitTop + 2;
          const u2W = Math.max(4, TILE_SIZE - rightInset - u2X);
          ctx.fillStyle = hash % 3 === 0 ? wallBrickB : wallBrickA;
          ctx.fillRect(px + leftInset, py + 12, u1W, 8);
          ctx.fillStyle = wallBrickHi;
          ctx.fillRect(px + leftInset, py + 12, u1W, 2);

          ctx.fillStyle = hash % 2 === 0 ? wallBrickA : wallBrickB;
          ctx.fillRect(px + u2X, py + 12, u2W, 8);
          ctx.fillStyle = wallBrickHi;
          ctx.fillRect(px + u2X, py + 12, u2W, 2);

          // Lower staggered stone course (py+22 .. py+30, 8px tall)
          const l1W = Math.max(4, splitBot - leftInset);
          const l2X = splitBot + 2;
          const l2W = Math.max(4, TILE_SIZE - rightInset - l2X);
          ctx.fillStyle = hash % 2 === 0 ? wallBrickB : wallBrickA;
          ctx.fillRect(px + leftInset, py + 22, l1W, 8);
          ctx.fillStyle = palette.wallFace;
          ctx.fillRect(px + leftInset, py + 28, l1W, 2);

          ctx.fillStyle = hash % 4 === 0 ? wallBrickB : wallBrickA;
          ctx.fillRect(px + l2X, py + 22, l2W, 8);
          ctx.fillStyle = palette.wallFace;
          ctx.fillRect(px + l2X, py + 28, l2W, 2);

          // 3. Stone plinth base edge (py+30 .. py+32)
          ctx.fillStyle = palette.wallFace;
          ctx.fillRect(px + leftInset, py + 30, TILE_SIZE - leftInset - rightInset, 2);

          // 4. Crisp 2px Biome Wall Reliefs
          if (map.biome === 'hymns' || map.biome === 'wardengate') {
            ctx.fillStyle = '#D4AF37';
            ctx.fillRect(px + leftInset, py + 10, TILE_SIZE - leftInset - rightInset, 2);
            if (hash % 4 === 0) {
              ctx.fillStyle = '#D97706';
              ctx.fillRect(px + 14, py + 18, 4, 6);
              ctx.fillStyle = '#FBBF24';
              ctx.fillRect(px + 12, py + 14, 8, 4);
              ctx.fillStyle = '#FFFBEB';
              ctx.fillRect(px + 14, py + 12, 4, 2);
            } else if (hash % 5 === 0) {
              ctx.fillStyle = wallMortar;
              ctx.fillRect(px + 12, py + 16, 8, 12);
              ctx.fillStyle = '#D4AF37';
              ctx.fillRect(px + 12, py + 16, 8, 2);
            }
          } else if (map.biome === 'ember' && hash % 5 === 0) {
            ctx.fillStyle = '#EA580C';
            ctx.fillRect(px + 10, py + 16, 4, 2);
            ctx.fillRect(px + 12, py + 18, 2, 4);
            ctx.fillStyle = '#FACC15';
            ctx.fillRect(px + 12, py + 16, 2, 2);
          } else if ((map.biome === 'void' || map.biome === 'astral') && hash % 5 === 0) {
            ctx.fillStyle = map.biome === 'void' ? '#C084FC' : '#38BDF8';
            ctx.fillRect(px + 14, py + 14, 4, 2);
            ctx.fillRect(px + 14, py + 16, 4, 2);
            ctx.fillRect(px + 14, py + 18, 4, 2);
          } else if ((map.biome === 'nave' || map.biome === 'scripture') && hash % 4 === 0) {
            ctx.fillStyle = palette.moss;
            ctx.fillRect(px + 6, py + 12, 20, 2);
            ctx.fillRect(px + 12, py + 16, 8, 8);
          } else if (hash % 5 === 0) {
            ctx.fillStyle = palette.moss;
            ctx.fillRect(px + 6, py + 12, 6, 4);
            ctx.fillRect(px + 8, py + 16, 4, 2);
            ctx.fillRect(px + 20, py + 12, 4, 4);
          } else if (hash % 7 === 0) {
            ctx.fillStyle = '#64748B';
            ctx.fillRect(px + 22, py + 16, 4, 4);
            ctx.fillStyle = wallMortar;
            ctx.fillRect(px + 24, py + 18, 2, 2);
          }
        } else {
          // INTERIOR WALL MASS OR SIDE / SOUTH PARAPET WALL (ZERO BLACK CROSSBARS)
          const enclosed = nWall && sWall && wWall && eWall;
          ctx.fillStyle = enclosed ? wallCapDark : wallCapMid;
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

          if (enclosed) {
            // Subtle muted stone mottling (no crossing lines)
            if (hash % 5 === 0) {
              ctx.fillStyle = wallCapFleck;
              ctx.fillRect(px + 6, py + 8, 8, 4);
              ctx.fillRect(px + 18, py + 20, 6, 4);
            }
          } else {
            // Clean 2px stone parapet rims along edges bordering non-wall tiles
            if (!nWall) {
              ctx.fillStyle = wallMortar;
              ctx.fillRect(px, py, TILE_SIZE, 2);
              ctx.fillStyle = wallBrickHi;
              ctx.fillRect(px + (wWall ? 0 : 2), py + 2, TILE_SIZE - (wWall ? 0 : 2) - (eWall ? 0 : 2), 2);
            }
            if (!sWall) {
              ctx.fillStyle = wallMortar;
              ctx.fillRect(px, py + TILE_SIZE - 2, TILE_SIZE, 2);
              ctx.fillStyle = palette.wallFace;
              ctx.fillRect(px + (wWall ? 0 : 2), py + TILE_SIZE - 4, TILE_SIZE - (wWall ? 0 : 2) - (eWall ? 0 : 2), 2);
            }
            if (!wWall) {
              ctx.fillStyle = wallMortar;
              ctx.fillRect(px, py, 2, TILE_SIZE);
              ctx.fillStyle = wFloor ? wallBrickHi : mixHex(wallCapMid, '#FFFFFF', 0.1);
              ctx.fillRect(px + 2, py + (nWall ? 0 : 2), 2, TILE_SIZE - (nWall ? 0 : 2) - (sWall ? 0 : 2));
              if (wFloor) {
                ctx.fillStyle = wallBrickB;
                ctx.fillRect(px + 4, py + 8, 2, 6);
                ctx.fillRect(px + 4, py + 20, 2, 6);
              }
            }
            if (!eWall) {
              ctx.fillStyle = wallMortar;
              ctx.fillRect(px + TILE_SIZE - 2, py, 2, TILE_SIZE);
              ctx.fillStyle = palette.wallFace;
              ctx.fillRect(px + TILE_SIZE - 4, py + (nWall ? 0 : 2), 2, TILE_SIZE - (nWall ? 0 : 2) - (sWall ? 0 : 2));
              if (eFloor) {
                ctx.fillStyle = wallBrickB;
                ctx.fillRect(px + TILE_SIZE - 6, py + 8, 2, 6);
                ctx.fillRect(px + TILE_SIZE - 6, py + 20, 2, 6);
              }
            }
            if (nFloor) {
              ctx.fillStyle = wallBrickHi;
              ctx.fillRect(px + (wWall ? 0 : 2), py + 2, TILE_SIZE - (wWall ? 0 : 2) - (eWall ? 0 : 2), 2);
            }
            if (hash % 5 === 0) {
              ctx.fillStyle = wallBrickB;
              ctx.fillRect(px + 10, py + 12, 8, 4);
            }
            if (hash % 7 === 0) {
              ctx.fillStyle = palette.moss;
              ctx.fillRect(px + 8, py + 8, 4, 4);
            }
          }
        }
      } else if (code === 3) {
        // 2.5D Fluted Carved Dungeon Pillar (2px-aligned pixel art)
        ctx.fillStyle = (tx + ty) % 2 === 0 ? palette.floorA : palette.floorB;
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = floorMortar;
        ctx.fillRect(px, py + TILE_SIZE - 2, TILE_SIZE, 2);
        ctx.fillRect(px + TILE_SIZE - 2, py, 2, TILE_SIZE);

        // Grounded stepped cast shadow
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.fillRect(px + 4, py + 24, TILE_SIZE - 6, 6);
        ctx.fillRect(px + 6, py + 30, TILE_SIZE - 10, 2);

        // Stepped stone plinth base
        ctx.fillStyle = wallMortar;
        ctx.fillRect(px + 4, py + 20, TILE_SIZE - 8, 8);
        ctx.fillStyle = pillarShadow;
        ctx.fillRect(px + 6, py + 24, TILE_SIZE - 12, 4);
        ctx.fillStyle = wallCapMid;
        ctx.fillRect(px + 4, py + 20, TILE_SIZE - 8, 4);
        ctx.fillStyle = wallBrickHi;
        ctx.fillRect(px + 6, py + 20, TILE_SIZE - 12, 2);

        // Fluted stone shaft
        ctx.fillStyle = wallMortar;
        ctx.fillRect(px + 6, py + 8, TILE_SIZE - 12, 12);
        ctx.fillStyle = palette.pillar;
        ctx.fillRect(px + 8, py + 10, TILE_SIZE - 16, 10);
        ctx.fillStyle = pillarHi;
        ctx.fillRect(px + 8, py + 10, 2, 10);
        ctx.fillRect(px + 14, py + 10, 2, 10);
        ctx.fillStyle = pillarShadow;
        ctx.fillRect(px + 12, py + 10, 2, 10);
        ctx.fillRect(px + 20, py + 10, 4, 10);

        // Carved stone capital crown
        ctx.fillStyle = wallMortar;
        ctx.fillRect(px + 4, py + 2, TILE_SIZE - 8, 8);
        ctx.fillStyle = palette.pillar;
        ctx.fillRect(px + 6, py + 4, TILE_SIZE - 12, 6);
        ctx.fillStyle = pillarHi;
        ctx.fillRect(px + 6, py + 2, TILE_SIZE - 12, 2);

        if (map.biome === 'hymns' || map.biome === 'wardengate') {
          ctx.fillStyle = '#FEF08A';
          ctx.fillRect(px + 10, py + 4, 12, 2);
          ctx.fillRect(px + 12, py + 6, 8, 2);
        } else if (map.biome === 'astral' || map.biome === 'void' || map.biome === 'nave') {
          ctx.fillStyle = palette.moss;
          ctx.fillRect(px + 12, py + 6, 8, 2);
        }
      }
    }
  }

  // Pass 2: Corner & Pillar-Span Cobwebs rendered after walls/pillars so silk strands bridge corners naturally
  for (const web of cobwebDecals) {
    drawDungeonDecalPixel(ctx, web, map.biome, palette);
  }
}

/**
 * Renders a single procedural 16-bit pixel-art dungeon decal (cracked stone, rubble pile,
 * skeletal remains, biome shards, or corner/span cobweb) using strictly 2px-aligned fillRects.
 */
export function drawDungeonDecalPixel(
  ctx: CanvasRenderingContext2D,
  decal: DungeonDecal,
  biome: BiomeId,
  palette: DungeonBiomePalette
): void {
  const px = Math.round(decal.x * TILE_SIZE);
  const py = Math.round(decal.y * TILE_SIZE);
  const ori = decal.orientation;
  const variant = decal.variant & 3;

  const crackDark = mixHex(palette.floorB, palette.voidBg, 0.44);
  const crackMid = mixHex(palette.floorB, palette.voidBg, 0.24);
  const crackHi = mixHex(palette.floorA, '#FFFFFF', 0.14);

  const rubbleDark = mixHex(palette.wallFace, palette.voidBg, 0.34);
  const rubbleMid = mixHex(palette.wallFace, palette.wallTop, 0.44);
  const rubbleHi = mixHex(palette.wallTop, '#FFFFFF', 0.18);

  const put2 = (dx: number, dy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(px + Math.round(dx / 2) * 2, py + Math.round(dy / 2) * 2, Math.max(2, Math.round(w / 2) * 2), Math.max(2, Math.round(h / 2) * 2));
  };

  if (decal.kind === 'crack_branch') {
    // Stepped jagged stone fissure with recessed bevel highlight
    if (ori === 0 || ori === 2) {
      const flipY = ori === 2;
      const sy = (y: number) => (flipY ? 28 - y : y);
      const pts: Array<[number, number, number, number]> =
        variant % 2 === 0
          ? [
              [4, sy(8), 6, 2],
              [8, sy(10), 4, 2],
              [10, sy(12), 6, 2],
              [14, sy(14), 4, 2],
              [16, sy(16), 6, 2],
              [20, sy(18), 4, 2],
              [12, sy(14), 2, 4],
              [10, sy(18), 4, 2],
            ]
          : [
              [6, sy(6), 4, 2],
              [8, sy(8), 4, 4],
              [10, sy(12), 6, 2],
              [14, sy(14), 6, 2],
              [18, sy(16), 4, 4],
              [20, sy(20), 6, 2],
              [14, sy(10), 4, 2],
            ];
      for (const [dx, dy, w, h] of pts) {
        put2(dx, dy + 2, w, h, crackHi);
        put2(dx, dy, w, h, crackDark);
      }
      put2(22, sy(22), 2, 2, crackMid);
      put2(6, sy(16), 2, 2, crackMid);
    } else {
      const flipX = ori === 3;
      const sx = (x: number) => (flipX ? 28 - x : x);
      const pts: Array<[number, number, number, number]> = [
        [sx(18), 6, 2, 6],
        [sx(16), 10, 2, 4],
        [sx(14), 14, 2, 6],
        [sx(12), 18, 4, 2],
        [sx(10), 20, 2, 6],
        [sx(16), 16, 4, 2],
        [sx(20), 18, 4, 2],
      ];
      for (const [dx, dy, w, h] of pts) {
        put2(dx + 2, dy, w, h, crackHi);
        put2(dx, dy, w, h, crackDark);
      }
      put2(sx(8), 10, 2, 2, crackMid);
    }
    return;
  }

  if (decal.kind === 'crack_shatter') {
    const big = decal.scale === 2;
    const cx = 14;
    const cy = 14;
    // Recessed crater pit
    put2(cx - 2, cy - 2, 6, 6, crackHi);
    put2(cx - 2, cy - 2, 4, 4, crackDark);
    put2(cx, cy, 2, 2, palette.voidBg);

    // 4 stepped radial fracture arms
    const arms: Array<[number, number, number, number]> = [
      [cx - 6, cy - 4, 4, 2],
      [cx - 10, cy - 6, 4, 2],
      [cx + 4, cy - 4, 4, 2],
      [cx + 8, cy - 8, 4, 2],
      [cx - 6, cy + 4, 4, 2],
      [cx - 8, cy + 6, 2, 4],
      [cx + 4, cy + 4, 4, 2],
      [cx + 6, cy + 6, 4, 4],
    ];
    for (const [dx, dy, w, h] of arms) {
      put2(dx, dy + 2, w, h, crackHi);
      put2(dx, dy, w, h, crackDark);
    }
    if (big) {
      put2(cx - 12, cy - 8, 2, 2, crackMid);
      put2(cx + 12, cy + 10, 2, 2, crackMid);
      put2(cx + 10, cy - 10, 2, 2, crackMid);
      put2(cx - 10, cy + 10, 2, 2, crackMid);
    }
    // Spalled stone grit chips
    put2(cx - 6, cy + 2, 2, 2, rubbleMid);
    put2(cx + 6, cy - 2, 2, 2, rubbleHi);
    return;
  }

  if (decal.kind === 'debris_rubble') {
    // Cluster position biases toward adjacent wall/pillar edge so walkways stay clear & readable
    const ox = ori === 1 ? 14 : ori === 3 ? 4 : variant % 2 === 0 ? 6 : 12;
    const oy = ori === 0 ? 8 : ori === 2 ? 16 : variant % 2 === 0 ? 10 : 14;

    // Grounded drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(px + ox, py + oy + 4, 12, 4);

    // Primary broken ashlar stone chunk
    put2(ox, oy, 8, 6, rubbleDark);
    put2(ox, oy, 6, 4, rubbleMid);
    put2(ox, oy, 6, 2, rubbleHi);

    // Secondary chipped stone & grit pebbles
    put2(ox + 8, oy + 2, 4, 4, rubbleDark);
    put2(ox + 8, oy + 2, 4, 2, rubbleMid);
    put2(ox - 2, oy + 6, 2, 2, rubbleMid);
    put2(ox + 12, oy + 6, 2, 2, rubbleHi);
    if (variant >= 2) {
      put2(ox + 4, oy - 4, 4, 4, rubbleMid);
      put2(ox + 4, oy - 4, 2, 2, rubbleHi);
    }
    return;
  }

  if (decal.kind === 'debris_bones') {
    const ox = ori === 1 ? 14 : 6;
    const oy = ori === 2 ? 16 : 8;
    const boneDark = '#64748B';
    const boneMid = '#CBD5E1';
    const boneHi = '#F1F5F9';

    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(px + ox, py + oy + 6, 12, 2);

    if (variant === 0 || variant === 2) {
      // Pixel mini-skull + femur shard
      put2(ox, oy, 6, 6, boneDark);
      put2(ox, oy, 6, 4, boneMid);
      put2(ox + 2, oy, 4, 2, boneHi);
      put2(ox + 2, oy + 2, 2, 2, '#334155');
      put2(ox + 8, oy + 4, 6, 2, boneMid);
      put2(ox + 10, oy + 4, 4, 2, boneHi);
      put2(ox + 12, oy + 2, 2, 2, boneMid);
    } else {
      // Crossed femurs & splintered rib arcs
      put2(ox, oy + 2, 8, 2, boneMid);
      put2(ox + 2, oy + 2, 4, 2, boneHi);
      put2(ox + 2, oy, 2, 6, boneMid);
      put2(ox + 8, oy + 4, 4, 2, boneDark);
      put2(ox + 10, oy + 2, 2, 2, boneHi);
    }
    return;
  }

  if (decal.kind === 'debris_shards') {
    const ox = variant % 2 === 0 ? 8 : 14;
    const oy = ori === 0 ? 10 : ori === 2 ? 16 : 12;

    let cDark = rubbleDark;
    let cMid = palette.moss;
    let cHi = rubbleHi;
    if (biome === 'ember') {
      cDark = '#7C2D12';
      cMid = '#EA580C';
      cHi = '#FACC15';
    } else if (biome === 'astral') {
      cDark = '#0369A1';
      cMid = '#38BDF8';
      cHi = '#E0F2FE';
    } else if (biome === 'void') {
      cDark = '#5B21B6';
      cMid = '#A855F7';
      cHi = '#F3E8FF';
    } else if (biome === 'hymns' || biome === 'nave' || biome === 'wardengate' || biome === 'reliquary') {
      cDark = '#92400E';
      cMid = '#D97706';
      cHi = '#FEF08A';
    }

    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(px + ox - 2, py + oy + 6, 12, 2);

    put2(ox, oy + 2, 4, 4, cDark);
    put2(ox, oy, 4, 2, cMid);
    put2(ox + 2, oy, 2, 2, cHi);
    put2(ox + 6, oy + 4, 4, 2, cMid);
    put2(ox + 8, oy + 2, 2, 2, cHi);
    put2(ox - 4, oy + 4, 2, 2, cMid);
    put2(ox + 4, oy - 2, 2, 2, cMid);
    put2(ox + 10, oy + 6, 2, 2, cDark);
    return;
  }

  // Cobwebs (cobweb_corner, cobweb_span)
  const webBase =
    biome === 'void'
      ? 'rgba(216, 180, 254, 0.44)'
      : biome === 'hymns' || biome === 'wardengate'
        ? 'rgba(254, 240, 138, 0.38)'
        : 'rgba(226, 232, 240, 0.46)';
  const webHi =
    biome === 'void'
      ? 'rgba(243, 232, 255, 0.62)'
      : biome === 'hymns' || biome === 'wardengate'
        ? 'rgba(254, 249, 195, 0.54)'
        : 'rgba(248, 250, 252, 0.64)';

  if (decal.kind === 'cobweb_corner') {
    // 0=NW, 1=NE, 2=SW, 3=SE anchored cleanly into wall-floor corner seam
    const anchorX = ori === 1 || ori === 3 ? TILE_SIZE - 2 : 0;
    const anchorY = ori === 2 || ori === 3 ? TILE_SIZE - 2 : 0;
    const dirX = ori === 1 || ori === 3 ? -1 : 1;
    const dirY = ori === 2 || ori === 3 ? -1 : 1;

    const plotCorner = (u: number, v: number, hi = false) => {
      const x = px + anchorX + dirX * u;
      const y = py + anchorY + dirY * v;
      ctx.fillStyle = hi ? webHi : webBase;
      ctx.fillRect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, 2, 2);
    };

    // Edge wall anchors + radial stepped silk spokes
    for (let s = 0; s <= 18; s += 2) {
      if (s <= 14) {
        plotCorner(s, 0, s < 6);
        plotCorner(0, s, s < 6);
      }
      // Diagonal primary silk spoke
      plotCorner(s, s, s < 6);
      // Secondary fanned spokes
      if (s <= 16) {
        plotCorner(s, Math.floor(s * 0.5 / 2) * 2, false);
        plotCorner(Math.floor(s * 0.5 / 2) * 2, s, false);
      }
    }

    // Concentric stepped web rungs connecting radial spokes
    const rungs: Array<[number, number]> = [
      [6, 2], [4, 4], [2, 6],
      [12, 4], [10, 8], [8, 10], [4, 12],
      [16, 6], [14, 12], [12, 14], [6, 16],
    ];
    for (const [u, v] of rungs) {
      plotCorner(u, v, u + v <= 10);
    }
    return;
  }

  if (decal.kind === 'cobweb_span') {
    // Draped horizontal/angled silk span near upper wall cornice or pillar edge
    const startX = ori === 1 || ori === 3 ? 10 : 2;
    const arcPts: Array<[number, number, boolean]> = [
      [startX, 2, true],
      [startX + 2, 4, true],
      [startX + 4, 6, false],
      [startX + 6, 8, false],
      [startX + 8, 8, false],
      [startX + 10, 8, false],
      [startX + 12, 6, false],
      [startX + 14, 4, true],
      [startX + 16, 2, true],
      // Upper taut anchor thread & hanging silk filaments
      [startX + 4, 2, false],
      [startX + 8, 2, true],
      [startX + 12, 2, false],
      [startX + 6, 10, false],
      [startX + 6, 12, false],
      [startX + 12, 10, false],
    ];
    for (const [dx, dy, hi] of arcPts) {
      put2(dx, dy, 2, 2, hi ? webHi : webBase);
    }
  }
}
