import {
  computeGroundTargetPosition,
  getAbilityTargetSpec,
  getPrimaryAttackRange,
  simulateDashEndpoint,
  type AbilityAimState,
} from '../shared/abilityTargeting.ts';
import { resolveActiveTacticalDef } from '../shared/armaments.ts';
import { distancePointToSegment } from '../shared/arcanist.ts';
import type {
  DungeonMap,
  GameSnapshot,
  HeroClassId,
  PlayerState,
} from '../shared/types.ts';
import {
  drawPixelArc,
  drawPixelChevron,
  drawPixelConeSector,
  drawPixelCornerBrackets,
  drawPixelDisc,
  drawPixelJaggedBolt,
  drawPixelLine,
  drawPixelOrientedRect,
  drawPixelRing,
} from './pixelSkillVfx.ts';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawTargetBracket(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  now: number
): void {
  const pulseStep = Math.sin(now * 0.012) > 0 ? 6 : 4;
  const halfSpan = Math.round(r + pulseStep);
  const armLen = Math.max(4, Math.min(8, Math.round(halfSpan * 0.42)));
  ctx.save();
  ctx.fillStyle = color;
  drawPixelCornerBrackets(ctx, x, y, halfSpan, armLen, 2, 2);
  ctx.restore();
}

export function drawAbilityTargetingIndicator(
  ctx: CanvasRenderingContext2D,
  map: DungeonMap,
  snap: GameSnapshot,
  player: PlayerState,
  playerX: number,
  playerY: number,
  aim: AbilityAimState,
  now: number
): void {
  const spec = getAbilityTargetSpec(
    player.heroClass,
    aim.action,
    player.equippedScrollId,
    player.equippedWeapon
  );
  const cancelled = aim.cancelled;
  const primary = cancelled ? '#EF4444' : spec.accentColor;
  const secondary = cancelled
    ? '#FCA5A5'
    : spec.secondaryColor || spec.accentColor;
  const pulse = 0.88 + 0.12 * Math.sin(now * 0.01);

  ctx.save();

  if (spec.kind === 'dash') {
    const dashDist =
      spec.action === 'tactical'
        ? spec.range
        : Math.max(24, Math.min(spec.range, aim.aimDistance || spec.defaultDist));
    const end = simulateDashEndpoint(
      map,
      snap.props,
      snap.npcs,
      playerX,
      playerY,
      aim.aimAngle,
      dashDist,
      spec.collisionRadius ?? 14
    );
    const actualDx = end.x - playerX;
    const actualDy = end.y - playerY;
    const actualLen = Math.hypot(actualDx, actualDy);
    const dirAngle = actualLen > 1 ? Math.atan2(actualDy, actualDx) : aim.aimAngle;
    const cos = Math.cos(dirAngle);
    const sin = Math.sin(dirAngle);
    const perpX = -sin;
    const perpY = cos;

    // Max dash range guide ring for variable-distance evasion dash
    if (spec.action === 'dash') {
      ctx.fillStyle = hexToRgba(primary, 0.3);
      drawPixelRing(ctx, playerX, playerY, spec.range, 2, 2, 3, 3);
    }

    // Pixelated trajectory corridor from player to collision-clamped landing point
    const corridorHalfW = 10;
    const endPosX = playerX + cos * actualLen;
    const endPosY = playerY + sin * actualLen;
    if (actualLen > 4) {
      ctx.fillStyle = hexToRgba(primary, 0.2 * pulse);
      drawPixelOrientedRect(ctx, playerX, playerY, endPosX, endPosY, corridorHalfW, 2);

      ctx.fillStyle = hexToRgba(primary, 0.88);
      drawPixelLine(
        ctx,
        playerX + perpX * corridorHalfW,
        playerY + perpY * corridorHalfW,
        endPosX + perpX * corridorHalfW,
        endPosY + perpY * corridorHalfW,
        2,
        2
      );
      drawPixelLine(
        ctx,
        playerX - perpX * corridorHalfW,
        playerY - perpY * corridorHalfW,
        endPosX - perpX * corridorHalfW,
        endPosY - perpY * corridorHalfW,
        2,
        2
      );

      // Dashed center pixel spine + animated pixel chevrons
      ctx.fillStyle = hexToRgba(secondary, 0.85);
      drawPixelLine(ctx, playerX, playerY, endPosX, endPosY, 2, 2, 3, 2);

      const step = 22;
      const offset = (now * 0.06) % step;
      ctx.fillStyle = hexToRgba(secondary, 0.95);
      for (let d = 14 + offset; d < actualLen - 6; d += step) {
        drawPixelChevron(ctx, playerX + cos * d, playerY + sin * d, dirAngle, 7, 2, 2);
      }
    }

    // Bulwark Dash impact stun & shield wave rings at landing location
    if (spec.secondaryRadius && spec.secondaryRadius > spec.aoeRadius) {
      ctx.fillStyle = hexToRgba(secondary, 0.52);
      drawPixelRing(ctx, end.x, end.y, spec.secondaryRadius, 2, 2, 4, 3);
    }

    if (spec.aoeRadius > 24) {
      ctx.fillStyle = hexToRgba(primary, 0.15 * pulse);
      drawPixelDisc(ctx, end.x, end.y, spec.aoeRadius, 4);

      ctx.fillStyle = hexToRgba(primary, 0.9);
      drawPixelRing(ctx, end.x, end.y, spec.aoeRadius, 2, 2);

      for (const en of snap.enemies) {
        if (en.hp <= 0) continue;
        if (Math.hypot(en.x - end.x, en.y - end.y) <= spec.aoeRadius) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
        }
      }
      if (snap.pvpEnabled) {
        for (const rival of snap.players) {
          if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
          if (Math.hypot(rival.x - end.x, rival.y - end.y) <= spec.aoeRadius + 12) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    }

    // Landing destination pixel marker
    ctx.fillStyle = hexToRgba(primary, 0.28);
    drawPixelDisc(ctx, end.x, end.y, 14, 2);
    ctx.fillStyle = hexToRgba(secondary, 0.95);
    drawPixelRing(ctx, end.x, end.y, 14, 2, 2);
    ctx.fillStyle = secondary;
    drawPixelDisc(ctx, end.x, end.y, 4, 2);
  } else if (spec.kind === 'cone_volley') {
    const offsets = spec.coneRayOffsets || [-0.28, -0.14, 0, 0.14, 0.28];
    const halfSpread = Math.abs(offsets[offsets.length - 1]) + 0.04;
    const minAng = aim.aimAngle - halfSpread;
    const maxAng = aim.aimAngle + halfSpread;

    // Quantized 2-band pixel cone sector fill
    ctx.fillStyle = hexToRgba(primary, 0.08 * pulse);
    drawPixelConeSector(ctx, playerX, playerY, spec.range, minAng, maxAng, 4);
    ctx.fillStyle = hexToRgba(primary, 0.14 * pulse);
    drawPixelConeSector(ctx, playerX, playerY, spec.range * 0.55, minAng, maxAng, 4);

    // Outer pixel cone borders & dashed arc
    ctx.fillStyle = hexToRgba(primary, 0.78);
    drawPixelLine(
      ctx,
      playerX + Math.cos(minAng) * 16,
      playerY + Math.sin(minAng) * 16,
      playerX + Math.cos(minAng) * spec.range,
      playerY + Math.sin(minAng) * spec.range,
      2,
      2
    );
    drawPixelLine(
      ctx,
      playerX + Math.cos(maxAng) * 16,
      playerY + Math.sin(maxAng) * 16,
      playerX + Math.cos(maxAng) * spec.range,
      playerY + Math.sin(maxAng) * spec.range,
      2,
      2
    );
    drawPixelArc(ctx, playerX, playerY, spec.range, minAng, maxAng, 2, 2, 4, 3);

    // 5 stepped arrow trajectory lines + pixel arrowheads
    for (const off of offsets) {
      const ang = aim.aimAngle + off;
      const sx = playerX + Math.cos(ang) * 16;
      const sy = playerY + Math.sin(ang) * 16;
      const tx = playerX + Math.cos(ang) * spec.range;
      const ty = playerY + Math.sin(ang) * spec.range;
      ctx.fillStyle = hexToRgba(secondary, off === 0 ? 0.94 : 0.68);
      drawPixelLine(ctx, sx, sy, tx, ty, 2, 2, 3, 2);
      drawPixelChevron(ctx, tx - Math.cos(ang) * 3, ty - Math.sin(ang) * 3, ang, 10, 2, 2);
    }

    // Highlight enemies inside the volley cone
    for (const en of snap.enemies) {
      if (en.hp <= 0) continue;
      const dx = en.x - playerX;
      const dy = en.y - playerY;
      const d = Math.hypot(dx, dy);
      if (d <= spec.range + en.radius) {
        const diff = Math.atan2(
          Math.sin(Math.atan2(dy, dx) - aim.aimAngle),
          Math.cos(Math.atan2(dy, dx) - aim.aimAngle)
        );
        if (Math.abs(diff) <= halfSpread) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
        }
      }
    }
    if (snap.pvpEnabled) {
      for (const rival of snap.players) {
        if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
        const dx = rival.x - playerX;
        const dy = rival.y - playerY;
        const d = Math.hypot(dx, dy);
        if (d <= spec.range + 14) {
          const diff = Math.atan2(
            Math.sin(Math.atan2(dy, dx) - aim.aimAngle),
            Math.cos(Math.atan2(dy, dx) - aim.aimAngle)
          );
          if (Math.abs(diff) <= halfSpread) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    }
  } else if (spec.kind === 'cone') {
    const halfSpread = spec.coneHalfAngleRad ?? 0.56;
    const minAng = aim.aimAngle - halfSpread;
    const maxAng = aim.aimAngle + halfSpread;

    // Quantized stepped pixel cone bands (replaces smooth radial gradient)
    ctx.fillStyle = hexToRgba(primary, 0.08 * pulse);
    drawPixelConeSector(ctx, playerX, playerY, spec.range, minAng, maxAng, 4);
    ctx.fillStyle = hexToRgba(secondary, 0.14 * pulse);
    drawPixelConeSector(ctx, playerX, playerY, spec.range * 0.62, minAng, maxAng, 4);
    ctx.fillStyle = hexToRgba(primary, 0.16 * pulse);
    drawPixelConeSector(ctx, playerX, playerY, spec.range * 0.28, minAng, maxAng, 4);

    // Cone edges & dashed outer pixel arc
    ctx.fillStyle = hexToRgba(primary, 0.88);
    drawPixelLine(
      ctx,
      playerX + Math.cos(minAng) * 14,
      playerY + Math.sin(minAng) * 14,
      playerX + Math.cos(minAng) * spec.range,
      playerY + Math.sin(minAng) * spec.range,
      2,
      2
    );
    drawPixelLine(
      ctx,
      playerX + Math.cos(maxAng) * 14,
      playerY + Math.sin(maxAng) * 14,
      playerX + Math.cos(maxAng) * spec.range,
      playerY + Math.sin(maxAng) * spec.range,
      2,
      2
    );

    ctx.fillStyle = hexToRgba(secondary, 0.88);
    drawPixelArc(ctx, playerX, playerY, spec.range, minAng, maxAng, 2, 2, 4, 3);

    // Tactical cone interior accents
    if (player.heroClass === 'vanguard') {
      for (let arc = 0.45; arc <= 0.95; arc += 0.25) {
        ctx.fillStyle = hexToRgba(arc > 0.8 ? primary : secondary, 0.78);
        drawPixelArc(ctx, playerX, playerY, spec.range * arc, minAng, maxAng, 2, 2);
      }
    } else {
      for (let r = 0; r < 3; r++) {
        const frac = r === 0 ? -0.55 : r === 1 ? 0 : 0.55;
        const rayAng = aim.aimAngle + frac * halfSpread;
        drawPixelJaggedBolt(
          ctx,
          playerX + Math.cos(rayAng) * 18,
          playerY + Math.sin(rayAng) * 18,
          playerX + Math.cos(rayAng) * spec.range,
          playerY + Math.sin(rayAng) * spec.range,
          now,
          r + 3,
          8,
          r === 1 ? 0.88 : 0.62,
          2
        );
      }
    }

    // Highlight enemies inside the cone
    for (const en of snap.enemies) {
      if (en.hp <= 0) continue;
      const dx = en.x - playerX;
      const dy = en.y - playerY;
      const d = Math.hypot(dx, dy);
      if (d <= spec.range + en.radius * 0.5) {
        const diff = Math.atan2(
          Math.sin(Math.atan2(dy, dx) - aim.aimAngle),
          Math.cos(Math.atan2(dy, dx) - aim.aimAngle)
        );
        if (Math.abs(diff) <= halfSpread) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, primary, now);
        }
      }
    }
    if (snap.pvpEnabled) {
      for (const rival of snap.players) {
        if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
        const dx = rival.x - playerX;
        const dy = rival.y - playerY;
        const d = Math.hypot(dx, dy);
        if (d <= spec.range + 10) {
          const diff = Math.atan2(
            Math.sin(Math.atan2(dy, dx) - aim.aimAngle),
            Math.cos(Math.atan2(dy, dx) - aim.aimAngle)
          );
          if (Math.abs(diff) <= halfSpread) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    }
  } else if (spec.kind === 'ground_aoe') {
    const target = computeGroundTargetPosition(
      playerX,
      playerY,
      aim.aimAngle,
      aim.aimDistance,
      spec
    );

    // Outer cast-range boundary pixel ring around player
    ctx.fillStyle = hexToRgba(primary, 0.38);
    drawPixelRing(ctx, playerX, playerY, spec.range, 2, 2, 4, 4);

    // Dashed pixel tether line from player to target center
    if (target.distance > 6) {
      ctx.fillStyle = hexToRgba(secondary, 0.58);
      drawPixelLine(ctx, playerX, playerY, target.x, target.y, 2, 2, 3, 3);
    }

    // Affected AoE ground zone pixel circle
    ctx.fillStyle = hexToRgba(primary, 0.18 * pulse);
    drawPixelDisc(ctx, target.x, target.y, spec.aoeRadius, 4);

    ctx.fillStyle = hexToRgba(primary, 0.94);
    drawPixelRing(ctx, target.x, target.y, spec.aoeRadius, 2, 2);

    // Rotating inner dashed pixel rune ring (via phaseBlocks, zero ctx.rotate)
    ctx.fillStyle = hexToRgba(secondary, 0.78);
    drawPixelRing(
      ctx,
      target.x,
      target.y,
      spec.aoeRadius * 0.72,
      2,
      2,
      4,
      3,
      Math.floor(now * 0.012)
    );

    // Center pixel reticle crosshair
    const tx = Math.round(target.x / 2) * 2;
    const ty = Math.round(target.y / 2) * 2;
    ctx.fillStyle = hexToRgba(secondary, 0.95);
    ctx.fillRect(tx - 8, ty - 1, 16, 2);
    ctx.fillRect(tx - 1, ty - 8, 2, 16);

    // Highlight affected enemies / allies inside ground AoE
    const activeTac =
      aim.action === 'tactical'
        ? resolveActiveTacticalDef(player.heroClass, player.equippedWeapon, player.equippedScrollId)
        : null;
    if (player.heroClass === 'cleric' && activeTac?.id !== 'seraphic_judgment') {
      for (const ally of snap.players) {
        if (snap.pvpEnabled && ally.id !== player.id) continue;
        if (Math.hypot(ally.x - target.x, ally.y - target.y) <= spec.aoeRadius) {
          drawTargetBracket(
            ctx,
            ally.x,
            ally.y,
            14,
            cancelled ? '#EF4444' : '#34D399',
            now
          );
        }
      }
    }
    for (const en of snap.enemies) {
      if (en.hp <= 0) continue;
      if (Math.hypot(en.x - target.x, en.y - target.y) <= spec.aoeRadius) {
        drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
      }
    }
    if (snap.pvpEnabled && (player.heroClass !== 'cleric' || activeTac?.id === 'seraphic_judgment' || aim.action === 'ult')) {
      for (const rival of snap.players) {
        if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
        if (Math.hypot(rival.x - target.x, rival.y - target.y) <= spec.aoeRadius + 12) {
          drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
        }
      }
    }
  } else if (spec.kind === 'self_aoe') {
    // Self-centered AoE pixel ring
    ctx.fillStyle = hexToRgba(primary, 0.14 * pulse);
    drawPixelDisc(ctx, playerX, playerY, spec.aoeRadius, 4);

    ctx.fillStyle = hexToRgba(primary, 0.9);
    drawPixelRing(ctx, playerX, playerY, spec.aoeRadius, 2, 2);

    // Inner counter-rotating dashed pixel ring
    ctx.fillStyle = hexToRgba(secondary, 0.62);
    drawPixelRing(
      ctx,
      playerX,
      playerY,
      spec.aoeRadius * 0.86,
      2,
      2,
      5,
      3,
      Math.floor(-now * 0.01)
    );

    // Arcanist Astral Nova 8-way starburst trajectory rays
    if (spec.radialRays && spec.radialRays > 0) {
      ctx.fillStyle = hexToRgba(secondary, 0.8);
      for (let i = 0; i < spec.radialRays; i++) {
        const ang = (i * Math.PI * 2) / spec.radialRays;
        const sx = playerX + Math.cos(ang) * 14;
        const sy = playerY + Math.sin(ang) * 14;
        const tx = playerX + Math.cos(ang) * spec.aoeRadius;
        const ty = playerY + Math.sin(ang) * spec.aoeRadius;
        drawPixelLine(ctx, sx, sy, tx, ty, 2, 2, 3, 2);
        drawPixelChevron(ctx, tx - Math.cos(ang) * 3, ty - Math.sin(ang) * 3, ang, 8, 2, 2);
      }
    }

    // Secondary inner ring (Cleric Sanctified Pulse 135px Holy Sear inside 210px Heal)
    if (spec.secondaryRadius && spec.secondaryRadius > 0) {
      ctx.fillStyle = hexToRgba(secondary, 0.12 * pulse);
      drawPixelDisc(ctx, playerX, playerY, spec.secondaryRadius, 4);

      ctx.fillStyle = hexToRgba(secondary, 0.92);
      drawPixelRing(ctx, playerX, playerY, spec.secondaryRadius, 2, 2);
    }

    // Highlight affected enemies or allies
    const selfActiveTac =
      aim.action === 'tactical'
        ? resolveActiveTacticalDef(player.heroClass, player.equippedWeapon, player.equippedScrollId)
        : null;
    if (player.heroClass === 'vanguard' && selfActiveTac?.id === 'crimson_frenzy') {
      for (const en of snap.enemies) {
        if (en.hp <= 0) continue;
        if (Math.hypot(en.x - playerX, en.y - playerY) <= spec.aoeRadius) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, primary, now);
        }
      }
      if (snap.pvpEnabled) {
        for (const rival of snap.players) {
          if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
          if (Math.hypot(rival.x - playerX, rival.y - playerY) <= spec.aoeRadius + 12) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    } else if (player.heroClass === 'vanguard') {
      for (const ally of snap.players) {
        if (snap.pvpEnabled && ally.id !== player.id) continue;
        if (!ally.downed && Math.hypot(ally.x - playerX, ally.y - playerY) <= spec.aoeRadius) {
          drawTargetBracket(ctx, ally.x, ally.y, 14, secondary, now);
        }
      }
    } else if (player.heroClass === 'cleric') {
      for (const ally of snap.players) {
        if (snap.pvpEnabled && ally.id !== player.id) continue;
        if (!ally.downed && Math.hypot(ally.x - playerX, ally.y - playerY) <= spec.aoeRadius) {
          drawTargetBracket(ctx, ally.x, ally.y, 14, primary, now);
        }
      }
      const searR = spec.secondaryRadius || 135;
      for (const en of snap.enemies) {
        if (en.hp <= 0) continue;
        if (Math.hypot(en.x - playerX, en.y - playerY) <= searR) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
        }
      }
      if (snap.pvpEnabled) {
        for (const rival of snap.players) {
          if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
          if (Math.hypot(rival.x - playerX, rival.y - playerY) <= searR + 12) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    } else {
      for (const en of snap.enemies) {
        if (en.hp <= 0) continue;
        if (Math.hypot(en.x - playerX, en.y - playerY) <= spec.aoeRadius) {
          drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
        }
      }
      if (snap.pvpEnabled) {
        for (const rival of snap.players) {
          if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
          if (Math.hypot(rival.x - playerX, rival.y - playerY) <= spec.aoeRadius + 12) {
            drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
          }
        }
      }
    }
  } else if (spec.kind === 'line') {
    const lineLen = spec.range;
    const halfW = (spec.lineWidth ?? 20) / 2;
    const cos = Math.cos(aim.aimAngle);
    const sin = Math.sin(aim.aimAngle);
    const perpX = -sin;
    const perpY = cos;
    const startX = playerX + cos * 14;
    const startY = playerY + sin * 14;
    const endX = playerX + cos * lineLen;
    const endY = playerY + sin * lineLen;

    ctx.fillStyle = hexToRgba(primary, 0.16 * pulse);
    drawPixelOrientedRect(ctx, startX, startY, endX, endY, halfW, 2);

    ctx.fillStyle = hexToRgba(primary, 0.88);
    drawPixelLine(
      ctx,
      startX + perpX * halfW,
      startY + perpY * halfW,
      endX + perpX * halfW,
      endY + perpY * halfW,
      2,
      2
    );
    drawPixelLine(
      ctx,
      startX - perpX * halfW,
      startY - perpY * halfW,
      endX - perpX * halfW,
      endY - perpY * halfW,
      2,
      2
    );

    ctx.fillStyle = hexToRgba(secondary, 0.9);
    drawPixelLine(ctx, startX, startY, endX, endY, 2, 2, 3, 2);

    const step = 36;
    const offset = (now * 0.08) % step;
    for (let d = 24 + offset; d < lineLen - 10; d += step) {
      drawPixelChevron(ctx, playerX + cos * d, playerY + sin * d, aim.aimAngle, 8, 2, 2);
    }

    if (spec.aoeRadius > 24 && (player.equippedScrollId === 'fireball' || spec.label === 'Cyclone Break')) {
      const isCyclone = spec.label === 'Cyclone Break';
      let blastX = endX;
      let blastY = endY;
      let closestHitDist = lineLen;
      for (const en of snap.enemies) {
        if (en.hp <= 0) continue;
        if (distancePointToSegment(en.x, en.y, playerX, playerY, endX, endY) <= halfW + en.radius) {
          const d = Math.hypot(en.x - playerX, en.y - playerY);
          if (d < closestHitDist) {
            closestHitDist = d;
            const carryDist = isCyclone ? Math.min(lineLen, d + 96) : d;
            blastX = playerX + cos * carryDist;
            blastY = playerY + sin * carryDist;
          }
        }
      }
      if (snap.pvpEnabled) {
        for (const rival of snap.players) {
          if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
          if (distancePointToSegment(rival.x, rival.y, playerX, playerY, endX, endY) <= halfW + 14) {
            const d = Math.hypot(rival.x - playerX, rival.y - playerY);
            if (d < closestHitDist) {
              closestHitDist = d;
              const carryDist = isCyclone ? Math.min(lineLen, d + 96) : d;
              blastX = playerX + cos * carryDist;
              blastY = playerY + sin * carryDist;
            }
          }
        }
      }
      ctx.fillStyle = hexToRgba(primary, 0.14 * pulse);
      drawPixelDisc(ctx, blastX, blastY, spec.aoeRadius, 4);
      ctx.fillStyle = hexToRgba(primary, 0.88);
      drawPixelRing(ctx, blastX, blastY, spec.aoeRadius, 2, 2, 3, 2);
      if (isCyclone) {
        ctx.fillStyle = hexToRgba(secondary, 0.88);
        const spinA = now * 0.008;
        for (let arm = 0; arm < 3; arm++) {
          const a0 = spinA + (arm * Math.PI * 2) / 3;
          drawPixelArc(ctx, blastX, blastY, spec.aoeRadius * 0.62, a0, a0 + 1.0, 2, 2);
        }
      }
    }

    for (const en of snap.enemies) {
      if (en.hp <= 0) continue;
      if (distancePointToSegment(en.x, en.y, playerX, playerY, endX, endY) <= halfW + en.radius) {
        drawTargetBracket(ctx, en.x, en.y, en.radius, secondary, now);
      }
    }
    if (snap.pvpEnabled) {
      for (const rival of snap.players) {
        if (rival.id === player.id || !rival.connected || rival.downed || (rival.spawnProtectionMs || 0) > 0) continue;
        if (distancePointToSegment(rival.x, rival.y, playerX, playerY, endX, endY) <= halfW + 14) {
          drawTargetBracket(ctx, rival.x, rival.y, 14, '#F43F5E', now);
        }
      }
    }
  }

  ctx.restore();
}

export function drawPrimaryAttackRangeIndicator(
  ctx: CanvasRenderingContext2D,
  playerX: number,
  playerY: number,
  heroClass: HeroClassId,
  hasTargetInRange: boolean,
  isAttacking: boolean,
  equippedWeapon?: string | null
): void {
  const range = getPrimaryAttackRange(heroClass, equippedWeapon);
  const engaged = hasTargetInRange || isAttacking;
  const strokeAlpha = engaged ? 0.2 : 0.1;

  ctx.save();
  if (typeof ctx.fillRect === 'function') {
    ctx.fillStyle = `rgba(226, 232, 240, ${strokeAlpha})`;
    drawPixelRing(ctx, playerX, playerY, range, 2, 2, 3, 4);
  } else {
    ctx.strokeStyle = `rgba(226, 232, 240, ${strokeAlpha})`;
    ctx.lineWidth = engaged ? 1.25 : 1;
    ctx.setLineDash([6, 9]);
    ctx.beginPath();
    ctx.arc(playerX, playerY, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
