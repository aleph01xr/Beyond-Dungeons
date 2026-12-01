import {
  TILE_SIZE,
  type BiomeId,
  type DifficultyTier,
  type DungeonDecal,
  type DungeonDecalKind,
  type DungeonMap,
  type EnemyKind,
  type EnemyResistances,
  type EnemyState,
  type NpcState,
  type PropState,
  type RoomNode,
  type TrainingDummyState,
} from '../shared/types.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GeneratedFloorResult {
  map: DungeonMap;
  enemies: EnemyState[];
  props: PropState[];
  npcs?: NpcState[];
  spawnPoint: { x: number; y: number };
}

const BIOMES: { id: BiomeId; title: string; bossNames: string[] }[] = [
  {
    id: 'courtyard',
    title: 'Highkeep Outer Bailey',
    bossNames: ['Warden Malakor'],
  },
  {
    id: 'catacombs',
    title: 'Sunken Crypt',
    bossNames: ['Archlich Vaelor'],
  },
  {
    id: 'ember',
    title: 'Cindervault Bastion',
    bossNames: ['Ignis, Cinder Sovereign'],
  },
  {
    id: 'void',
    title: 'Abyssal Shadow Chasm',
    bossNames: ['Void-Eater Malice'],
  },
  {
    id: 'astral',
    title: 'Aetherial Void Spire',
    bossNames: ['Archon of Nothingness'],
  },
  {
    id: 'hymns',
    title: 'Hall of Forgotten Hymns',
    bossNames: ['Elyndor, Keeper of the Last Hymn'],
  },
  {
    id: 'reliquary',
    title: 'Reliquary of the Departed',
    bossNames: ['Zadkiel, Keeper of the Ashen Reliquary'],
  },
  {
    id: 'scripture',
    title: 'Chapel of Severed Light',
    bossNames: ['Sariel, Warden of the Veiled Scripture'],
  },
  {
    id: 'nave',
    title: 'Celestial Nave',
    bossNames: ['Seraphel, Sentinel of the Final Seal'],
  },
  {
    id: 'wardengate',
    title: "Warden's Gate",
    bossNames: ['Oriphiel, The Last Warden'],
  },
];

export function generateDungeonFloor(
  floor: number,
  baseSeed: number,
  difficulty: DifficultyTier,
  partySize: number
): GeneratedFloorResult {
  const floorSeed = ((baseSeed >>> 0) + floor * 7919) >>> 0;
  const rng = mulberry32(floorSeed);

  const width = 64;
  const height = 48;
  const tiles = new Array<number>(width * height).fill(0);

  const biomeIndex = Math.max(0, Math.min(BIOMES.length - 1, floor - 1));
  const biomeSpec = BIOMES[biomeIndex];

  const setTile = (tx: number, ty: number, code: number) => {
    if (tx >= 1 && tx < width - 1 && ty >= 1 && ty < height - 1) {
      tiles[ty * width + tx] = code;
    }
  };
  const getTile = (tx: number, ty: number): number => {
    if (tx < 0 || tx >= width || ty < 0 || ty >= height) return 0;
    return tiles[ty * width + tx];
  };

  const rooms: RoomNode[] = [];
  const targetRoomCount = 8;

  const startW = 8;
  const startH = 8;
  const startX = 4;
  const startY = Math.floor(height / 2 - startH / 2);
  rooms.push({
    id: 0,
    x: startX,
    y: startY,
    w: startW,
    h: startH,
    cx: Math.floor(startX + startW / 2),
    cy: Math.floor(startY + startH / 2),
    type: 'start',
    cleared: true,
    discovered: true,
  });

  // Dedicated Grand Boss Arena (always substantially larger than regular rooms)
  const bossW = 24 + Math.floor(rng() * 6); // 24 to 29 tiles wide
  const bossH = 20 + Math.floor(rng() * 6); // 20 to 25 tiles high
  const bossX = width - bossW - 4;
  const bossY = Math.max(
    4,
    Math.min(
      height - bossH - 4,
      Math.floor(height / 2 - bossH / 2) + Math.floor(rng() * 7) - 3
    )
  );
  rooms.push({
    id: 1,
    x: bossX,
    y: bossY,
    w: bossW,
    h: bossH,
    cx: Math.floor(bossX + bossW / 2),
    cy: Math.floor(bossY + bossH / 2),
    type: 'combat',
    cleared: false,
    discovered: false,
  });

  let attempts = 0;
  while (rooms.length < targetRoomCount && attempts < 320) {
    attempts++;
    const rw = 7 + Math.floor(rng() * 5); // 7 to 11
    const rh = 7 + Math.floor(rng() * 4); // 7 to 10
    const rx = 4 + Math.floor(rng() * (width - rw - 8));
    const ry = 4 + Math.floor(rng() * (height - rh - 8));

    const overlaps = rooms.some(
      (r) =>
        rx < r.x + r.w + 3 &&
        rx + rw + 3 > r.x &&
        ry < r.y + r.h + 3 &&
        ry + rh + 3 > r.y
    );

    if (!overlaps) {
      rooms.push({
        id: rooms.length,
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        cx: Math.floor(rx + rw / 2),
        cy: Math.floor(ry + rh / 2),
        type: 'combat',
        cleared: false,
        discovered: false,
      });
    }
  }

  const startRoom = rooms[0];
  const sortedByDist = rooms
    .slice(1)
    .sort(
      (a, b) =>
        Math.hypot(a.cx - startRoom.cx, a.cy - startRoom.cy) -
        Math.hypot(b.cx - startRoom.cx, b.cy - startRoom.cy)
    );

  if (sortedByDist.length >= 3) {
    const bossRoom = sortedByDist[sortedByDist.length - 1];
    bossRoom.type = 'boss';
    // Guarantee boss room is always large even under custom seeds
    if (bossRoom.w < 24 || bossRoom.h < 20) {
      bossRoom.w = Math.max(24, bossRoom.w);
      bossRoom.h = Math.max(20, bossRoom.h);
      if (bossRoom.x + bossRoom.w >= width - 2) {
        bossRoom.x = Math.max(2, width - bossRoom.w - 2);
      }
      if (bossRoom.y + bossRoom.h >= height - 2) {
        bossRoom.y = Math.max(2, height - bossRoom.h - 2);
      }
      bossRoom.cx = Math.floor(bossRoom.x + bossRoom.w / 2);
      bossRoom.cy = Math.floor(bossRoom.y + bossRoom.h / 2);
    }
    const treasureRoom = sortedByDist[Math.floor(sortedByDist.length / 2)];
    if (treasureRoom.id !== bossRoom.id) {
      treasureRoom.type = 'treasure';
      treasureRoom.cleared = true;
    }
    const shrineRoom = sortedByDist[1];
    if (shrineRoom.id !== bossRoom.id && shrineRoom.id !== treasureRoom.id) {
      shrineRoom.type = 'shrine';
      shrineRoom.cleared = true;
    }

    // Designate Elite Guardian combat room(s) that hold the Portal Seal
    const combatCandidates = sortedByDist.filter((r) => r.type === 'combat');
    if (combatCandidates.length > 0) {
      const targetGuardians = floor >= 5 && combatCandidates.length >= 3 ? 2 : 1;
      for (let g = 0; g < targetGuardians; g++) {
        const gRoom = combatCandidates[combatCandidates.length - 1 - g];
        if (gRoom) gRoom.guardian = true;
      }
    }
  }

  for (const room of rooms) {
    for (let y = room.y; y < room.y + room.h; y++) {
      for (let x = room.x; x < room.x + room.w; x++) {
        setTile(x, y, 1);
      }
    }
  }

  const connected = new Set<number>([0]);
  const remaining = new Set<number>(rooms.slice(1).map((r) => r.id));
  const edges: [RoomNode, RoomNode][] = [];

  while (remaining.size > 0) {
    let bestDist = Infinity;
    let bestPair: [RoomNode, RoomNode] | null = null;
    for (const cId of connected) {
      const rc = rooms[cId];
      for (const uId of remaining) {
        const ru = rooms[uId];
        const d = Math.hypot(rc.cx - ru.cx, rc.cy - ru.cy);
        if (d < bestDist) {
          bestDist = d;
          bestPair = [rc, ru];
        }
      }
    }
    if (!bestPair) break;
    edges.push(bestPair);
    connected.add(bestPair[1].id);
    remaining.delete(bestPair[1].id);
  }

  if (rooms.length >= 5) {
    edges.push([rooms[1], rooms[3]]);
  }

  const carveCorridor = (ax: number, ay: number, bx: number, by: number) => {
    let cx = ax;
    let cy = ay;
    const horizFirst = rng() > 0.5;
    const stampFloor = (px: number, py: number) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          setTile(px + dx, py + dy, 1);
        }
      }
    };

    if (horizFirst) {
      while (cx !== bx) {
        stampFloor(cx, cy);
        cx += cx < bx ? 1 : -1;
      }
      while (cy !== by) {
        stampFloor(cx, cy);
        cy += cy < by ? 1 : -1;
      }
    } else {
      while (cy !== by) {
        stampFloor(cx, cy);
        cy += cy < by ? 1 : -1;
      }
      while (cx !== bx) {
        stampFloor(cx, cy);
        cx += cx < bx ? 1 : -1;
      }
    }
    stampFloor(bx, by);
  };

  for (const [ra, rb] of edges) {
    carveCorridor(ra.cx, ra.cy, rb.cx, rb.cy);
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (getTile(x, y) === 0) {
        let touchesFloor = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (getTile(x + dx, y + dy) === 1) {
              touchesFloor = true;
            }
          }
        }
        if (touchesFloor) {
          tiles[y * width + x] = 2;
        }
      }
    }
  }

  const torches: { x: number; y: number }[] = [];
  const enemies: EnemyState[] = [];
  const props: PropState[] = [];
  const npcs: NpcState[] = [];
  let propSeq = 1;
  let enemySeq = 1;

  const diffMult =
    difficulty === 'Abyssal' ? 1.45 : difficulty === 'Heroic' ? 1.20 : 1.0;
  const partyMult = 1 + Math.max(0, partySize - 1) * 0.50;
  const floorMult = 1 + (floor - 1) * 0.36;
  const hpScale = diffMult * partyMult * floorMult;

  let portalPos = {
    x: (startRoom.cx + 1) * TILE_SIZE + TILE_SIZE / 2,
    y: startRoom.cy * TILE_SIZE + TILE_SIZE / 2,
  };

  for (const room of rooms) {
    const torchCandidates = [
      { tx: room.x + 1, ty: room.y + 1 },
      { tx: room.x + room.w - 2, ty: room.y + 1 },
      { tx: room.x + 1, ty: room.y + room.h - 2 },
      { tx: room.x + room.w - 2, ty: room.y + room.h - 2 },
    ];
    for (const tc of torchCandidates) {
      if (getTile(tc.tx, tc.ty) === 1 && rng() > 0.22) {
        torches.push({
          x: tc.tx * TILE_SIZE + TILE_SIZE / 2,
          y: tc.ty * TILE_SIZE + TILE_SIZE / 2,
        });
      }
    }

    if ((room.type === 'combat' || room.type === 'boss') && room.w >= 9 && room.h >= 9) {
      const pOffsets = [
        [room.x + 2, room.y + 2],
        [room.x + room.w - 3, room.y + 2],
        [room.x + 2, room.y + room.h - 3],
        [room.x + room.w - 3, room.y + room.h - 3],
      ];
      for (const [px, py] of pOffsets) {
        if (getTile(px, py) === 1) {
          setTile(px, py, 3);
        }
      }
    }

    const centerWorldX = room.cx * TILE_SIZE + TILE_SIZE / 2;
    const centerWorldY = room.cy * TILE_SIZE + TILE_SIZE / 2;

    if (room.type === 'start') {
      props.push({
        id: `prop_${floor}_${propSeq++}`,
        kind: 'crate',
        x: (room.x + 2) * TILE_SIZE + 16,
        y: (room.y + 2) * TILE_SIZE + 16,
        opened: false,
        value: 12,
      });
      props.push({
        id: `prop_${floor}_${propSeq++}`,
        kind: 'potion',
        x: (room.x + room.w - 2) * TILE_SIZE + 16,
        y: (room.y + 2) * TILE_SIZE + 16,
        opened: false,
        value: 1,
      });
    } else if (room.type === 'treasure') {
      props.push({
        id: `prop_${floor}_${propSeq++}`,
        kind: 'relic_chest',
        x: centerWorldX,
        y: centerWorldY,
        opened: false,
        value: 1,
      });
      props.push({
        id: `prop_${floor}_${propSeq++}`,
        kind: 'chest',
        x: centerWorldX - 48,
        y: centerWorldY + 28,
        opened: false,
        value: 35,
      });
    } else if (room.type === 'shrine') {
      props.push({
        id: `prop_${floor}_${propSeq++}`,
        kind: 'shrine',
        x: centerWorldX,
        y: centerWorldY,
        opened: false,
        value: 55,
      });
    } else if (room.type === 'combat') {
      const baseEnemyCount = 4 + Math.floor(rng() * 3) + Math.min(2, Math.floor(floor / 2));
      const enemyCount = room.guardian ? Math.max(5, baseEnemyCount) : baseEnemyCount;
      const pool: EnemyKind[] =
        floor === 1
          ? ['slime', 'goblin', 'skeleton']
          : floor === 2
            ? ['goblin', 'skeleton', 'cultist']
            : floor === 3
              ? ['skeleton', 'knight', 'cultist']
              : floor === 4
                ? ['cultist', 'shadow_stalker', 'skeleton']
                : floor === 5
                  ? ['astral_sentinel', 'cultist', 'shadow_stalker']
                  : floor === 6
                    ? ['skeleton', 'cultist', 'hymn_phantom']
                    : floor === 7
                      ? ['knight', 'relic_golem', 'skeleton']
                      : floor === 8
                        ? ['cultist', 'shadow_stalker', 'veiled_heretic']
                        : floor === 9
                          ? ['astral_sentinel', 'knight', 'celestial_arbiter']
                          : ['astral_sentinel', 'shadow_stalker', 'warden_enforcer'];

      for (let i = 0; i < enemyCount; i++) {
        const kind = pool[Math.floor(rng() * pool.length)];
        // Find safe open floor tile clear of pillars (tile 3) and perimeter walls
        let spawnTx = Math.floor(room.cx);
        let spawnTy = Math.floor(room.cy);
        for (let attempt = 0; attempt < 12; attempt++) {
          const candTx = Math.floor(room.x + 2 + rng() * (room.w - 4));
          const candTy = Math.floor(room.y + 2 + rng() * (room.h - 4));
          if (getTile(candTx, candTy) === 1) {
            spawnTx = candTx;
            spawnTy = candTy;
            break;
          }
        }
        const ex = spawnTx * TILE_SIZE + TILE_SIZE / 2;
        const ey = spawnTy * TILE_SIZE + TILE_SIZE / 2;
        const isRoomGuardian = Boolean(room.guardian && i === 0);
        const elite = isRoomGuardian || rng() < 0.22 + floor * 0.04;
        const enemy = makeEnemy(`en_${floor}_${enemySeq++}`, kind, room.id, ex, ey, hpScale, elite, floor, biomeSpec.id);
        if (isRoomGuardian) {
          enemy.name = `Guardian ${enemy.name.replace(/^Elite /, '')}`;
          enemy.maxHp = Math.round(enemy.maxHp * 1.3);
          enemy.hp = enemy.maxHp;
          enemy.radius += 2;
        }
        enemies.push(enemy);
      }

      const findClearRoomFloorSpot = (minSpacing = 44): { x: number; y: number } | null => {
        for (let attempt = 0; attempt < 14; attempt++) {
          const candTx = Math.floor(room.x + 2 + rng() * Math.max(1, room.w - 4));
          const candTy = Math.floor(room.y + 2 + rng() * Math.max(1, room.h - 4));
          if (getTile(candTx, candTy) !== 1) continue;
          const wx = candTx * TILE_SIZE + TILE_SIZE / 2;
          const wy = candTy * TILE_SIZE + TILE_SIZE / 2;
          if (Math.hypot(wx - centerWorldX, wy - centerWorldY) < 42) continue;
          if (props.some((pr) => Math.hypot(pr.x - wx, pr.y - wy) < minSpacing)) continue;
          return { x: wx, y: wy };
        }
        return null;
      };

      if (room.guardian) {
        props.push({
          id: `prop_${floor}_${propSeq++}`,
          kind: 'totem',
          x: centerWorldX,
          y: centerWorldY,
          opened: false,
          locked: true,
          roomId: room.id,
          value: floor,
        });
      } else if (rng() > 0.35) {
        const propKind = rng() > 0.65 ? 'chest' : 'crate';
        props.push({
          id: `prop_${floor}_${propSeq++}`,
          kind: propKind,
          x: (room.x + 1.8) * TILE_SIZE,
          y: (room.y + room.h - 1.8) * TILE_SIZE,
          opened: false,
          locked: propKind === 'chest',
          roomId: room.id,
          value: 20 + floor * 8,
        });
      }

      // Tactical explosive cinder kegs (1-2 per combat room)
      const kegCount = rng() > 0.45 ? 2 : 1;
      for (let k = 0; k < kegCount; k++) {
        const spot = findClearRoomFloorSpot(46);
        if (spot) {
          props.push({
            id: `prop_${floor}_${propSeq++}`,
            kind: 'keg',
            x: spot.x,
            y: spot.y,
            opened: false,
            roomId: room.id,
            value: 48 + floor * 14,
          });
        }
      }

      // Biome-flavored periodic & pressure-triggered traps (1-3 per combat chamber)
      const pickTrapKind = (slotIdx: number): PropState['kind'] => {
        if (slotIdx === 0 && room.id === 1) return 'spike_trap';
        const b = biomeSpec.id;
        const pool: PropState['kind'][] =
          b === 'ember'
            ? ['flame_jet', 'spike_trap', 'flame_jet', 'arcane_snare']
            : b === 'catacombs' || b === 'courtyard' || b === 'reliquary'
              ? ['spike_trap', 'poison_vent', 'arcane_snare', 'poison_vent']
              : b === 'void' || b === 'astral' || b === 'scripture'
                ? ['arcane_snare', 'spike_trap', 'arcane_snare', 'poison_vent']
                : ['flame_jet', 'spike_trap', 'arcane_snare', 'poison_vent'];
        return pool[(room.id + floor + slotIdx + Math.floor(rng() * pool.length)) % pool.length];
      };

      if (room.w >= 7 && room.h >= 7) {
        const trapPhases = [0, 700, 1400, 2100];
        const trapCount = room.w >= 11 || room.h >= 11 ? 3 : room.w >= 9 || room.h >= 9 ? 2 : 1;
        for (let t = 0; t < trapCount; t++) {
          const trapSpot = findClearRoomFloorSpot(48);
          if (!trapSpot) continue;
          const kind = pickTrapKind(t);
          props.push({
            id: `prop_${floor}_${propSeq++}`,
            kind,
            x: trapSpot.x,
            y: trapSpot.y,
            opened: false,
            locked: false,
            roomId: room.id,
            value: kind === 'arcane_snare' ? 0 : trapPhases[(room.id + floor + t) % trapPhases.length],
          });
        }
      }
    } else if (room.type === 'boss') {
      const bossName =
        biomeSpec.bossNames[Math.floor(rng() * biomeSpec.bossNames.length)];
      const boss = makeEnemy(
        `boss_${floor}_${enemySeq++}`,
        'boss',
        room.id,
        centerWorldX,
        centerWorldY,
        hpScale,
        true,
        floor,
        biomeSpec.id
      );
      boss.name = bossName;
      enemies.push(boss);

      const bossMinion1: EnemyKind =
        floor === 1 ? 'skeleton' : floor === 2 ? 'cultist' : floor === 3 ? 'knight' : floor === 4 ? 'shadow_stalker' : floor === 5 ? 'astral_sentinel' : floor === 6 ? 'hymn_phantom' : floor === 7 ? 'relic_golem' : floor === 8 ? 'veiled_heretic' : floor === 9 ? 'celestial_arbiter' : 'warden_enforcer';
      const bossMinion2: EnemyKind =
        floor === 1 ? 'goblin' : floor === 2 ? 'skeleton' : floor === 3 ? 'cultist' : floor === 4 ? 'cultist' : floor === 5 ? 'shadow_stalker' : floor === 6 ? 'skeleton' : floor === 7 ? 'knight' : floor === 8 ? 'cultist' : floor === 9 ? 'astral_sentinel' : 'shadow_stalker';

      enemies.push(
        makeEnemy(
          `en_${floor}_${enemySeq++}`,
          bossMinion1,
          room.id,
          centerWorldX - 86,
          centerWorldY - 56,
          hpScale,
          false,
          floor,
          biomeSpec.id
        )
      );
      enemies.push(
        makeEnemy(
          `en_${floor}_${enemySeq++}`,
          bossMinion2,
          room.id,
          centerWorldX + 86,
          centerWorldY + 56,
          hpScale,
          false,
          floor,
          biomeSpec.id
        )
      );

      if (floor === 10 || biomeSpec.id === 'wardengate') {
        props.push({
          id: `prop_${floor}_gate`,
          kind: 'warden_gate',
          x: centerWorldX,
          y: centerWorldY - 90,
          opened: false,
          value: 100,
        });
      }

      // Flanking explosive cinder kegs in boss arena for tactical burst openings
      for (const side of [-1, 1]) {
        const kx = centerWorldX + side * 124;
        const ky = centerWorldY + side * 24;
        const ktx = Math.floor(kx / TILE_SIZE);
        const kty = Math.floor(ky / TILE_SIZE);
        if (getTile(ktx, kty) === 1) {
          props.push({
            id: `prop_${floor}_${propSeq++}`,
            kind: 'keg',
            x: kx,
            y: ky,
            opened: false,
            roomId: room.id,
            value: 58 + floor * 16,
          });
        }
      }

      // Flanking corner hazard traps in Floor 2+ boss arenas
      if (floor >= 2) {
        const bossTrapKind: PropState['kind'] =
          biomeSpec.id === 'ember' || biomeSpec.id === 'hymns' || biomeSpec.id === 'wardengate'
            ? 'flame_jet'
            : biomeSpec.id === 'void' || biomeSpec.id === 'astral' || biomeSpec.id === 'scripture'
              ? 'arcane_snare'
              : 'spike_trap';
        for (const side of [-1, 1]) {
          const txW = centerWorldX + side * 116;
          const tyW = centerWorldY - side * 84;
          const ttx = Math.floor(txW / TILE_SIZE);
          const tty = Math.floor(tyW / TILE_SIZE);
          if (
            getTile(ttx, tty) === 1 &&
            !props.some((pr) => Math.hypot(pr.x - txW, pr.y - tyW) < 44)
          ) {
            props.push({
              id: `prop_${floor}_${propSeq++}`,
              kind: bossTrapKind,
              x: ttx * TILE_SIZE + TILE_SIZE / 2,
              y: tty * TILE_SIZE + TILE_SIZE / 2,
              opened: false,
              locked: false,
              roomId: room.id,
              value: bossTrapKind === 'arcane_snare' ? 0 : side === -1 ? 0 : 1200,
            });
          }
        }
      }

      portalPos = {
        x: centerWorldX,
        y: centerWorldY,
      };
      setTile(room.cx, room.cy, 5);
    }
  }

  // Place 2-4 corridor chokepoint traps outside the starting sanctuary
  const startCenterPxX = startRoom.cx * TILE_SIZE + TILE_SIZE / 2;
  const startCenterPxY = startRoom.cy * TILE_SIZE + TILE_SIZE / 2;
  const corridorSpots: Array<{ x: number; y: number }> = [];
  for (let ty = 2; ty < height - 2; ty++) {
    for (let tx = 2; tx < width - 2; tx++) {
      if (getTile(tx, ty) !== 1) continue;
      const inAnyRoom = rooms.some(
        (r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h
      );
      if (inAnyRoom) continue;
      // Ensure straight corridor with 2 open sides so players can time or step safely
      const horizPass = getTile(tx - 1, ty) === 1 && getTile(tx + 1, ty) === 1;
      const vertPass = getTile(tx, ty - 1) === 1 && getTile(tx, ty + 1) === 1;
      if (!horizPass && !vertPass) continue;
      const wx = tx * TILE_SIZE + TILE_SIZE / 2;
      const wy = ty * TILE_SIZE + TILE_SIZE / 2;
      if (Math.hypot(wx - startCenterPxX, wy - startCenterPxY) < 180) continue;
      corridorSpots.push({ x: wx, y: wy });
    }
  }
  const corridorTrapKinds: PropState['kind'][] = ['spike_trap', 'arcane_snare', 'flame_jet', 'poison_vent'];
  const maxCorridorTraps = Math.min(4, 2 + Math.floor(floor / 3));
  let placedCorridor = 0;
  for (let attempt = 0; attempt < 24 && corridorSpots.length > 0 && placedCorridor < maxCorridorTraps; attempt++) {
    const pick = corridorSpots[Math.floor(rng() * corridorSpots.length)];
    if (props.some((pr) => Math.hypot(pr.x - pick.x, pr.y - pick.y) < 110)) continue;
    const kind = corridorTrapKinds[(floor + placedCorridor) % corridorTrapKinds.length];
    props.push({
      id: `prop_${floor}_${propSeq++}`,
      kind,
      x: pick.x,
      y: pick.y,
      opened: false,
      locked: false,
      value: kind === 'arcane_snare' ? 0 : (placedCorridor * 850) % 2400,
    });
    placedCorridor++;
  }

  const decals = injectRoomDecorativeDecals(
    rooms,
    tiles,
    width,
    height,
    floor,
    biomeSpec.id,
    floorSeed
  );

  const map: DungeonMap = {
    floor,
    seed: baseSeed,
    biome: biomeSpec.id,
    biomeTitle: biomeSpec.title,
    width,
    height,
    tiles,
    rooms,
    torches,
    portalPos,
    portalActive: false,
    decals,
  };

  return {
    map,
    enemies,
    props,
    npcs,
    spawnPoint: {
      x: startRoom.cx * TILE_SIZE + TILE_SIZE / 2,
      y: startRoom.cy * TILE_SIZE + TILE_SIZE / 2,
    },
  };
}

function getEnemyResistances(
  kind: EnemyKind,
  elite: boolean,
  floor: number,
  biome?: BiomeId
): EnemyResistances {
  switch (kind) {
    case 'slime':
      return {
        physical: 0.20,
        fire: -0.15,
        frost: 0.10,
        lightning: 0.20,
        poison: 0.60,
        bleed: 0.90, // slimes cannot bleed
        tenacity: 0.05,
        arcane: 0.15,
        divine: 0.10,
      };
    case 'goblin':
      return {
        physical: elite ? 0.12 : 0.05,
        fire: 0.05,
        frost: 0.05,
        lightning: 0.05,
        poison: 0.20,
        bleed: 0.10,
        tenacity: elite ? 0.15 : 0.05,
        arcane: 0.05,
        divine: 0.05,
      };
    case 'skeleton':
      return {
        physical: -0.10, // brittle bones take more blunt damage
        fire: 0.10,
        frost: 0.40,
        lightning: 0.10,
        poison: 0.95, // undead has no poison susceptibility
        bleed: 0.95,  // cannot bleed
        tenacity: elite ? 0.20 : 0.10,
        arcane: 0.15,
        divine: -0.25, // undead vulnerable to divine holy light
      };
    case 'cultist':
      return {
        physical: 0.05,
        fire: 0.25,
        frost: 0.25,
        lightning: 0.35,
        poison: 0.25,
        bleed: 0.10,
        tenacity: elite ? 0.25 : 0.15,
        arcane: 0.30,
        divine: -0.15, // dark cultist vulnerable to holy light
      };
    case 'knight':
      return {
        physical: elite ? 0.42 : 0.32, // plate armor
        fire: 0.15,
        frost: 0.10,
        lightning: -0.10, // metal conducts shock
        poison: 0.20,
        bleed: 0.30,
        tenacity: elite ? 0.35 : 0.25,
        arcane: 0.10,
        divine: 0.10,
      };
    case 'shadow_stalker':
      return {
        physical: elite ? 0.25 : 0.18,
        fire: 0.10,
        frost: 0.20,
        lightning: -0.15, // fragile to shock
        poison: 0.50,
        bleed: 0.65, // spectral shadow substance
        tenacity: elite ? 0.45 : 0.30,
        arcane: 0.25,
        divine: -0.20, // shadow entity vulnerable to divine light
      };
    case 'astral_sentinel':
      return {
        physical: elite ? 0.45 : 0.38, // hardened celestial crystal armor
        fire: 0.30,
        frost: 0.30,
        lightning: 0.40,
        poison: 0.70, // stone/crystal construct
        bleed: 0.90,  // cannot bleed
        tenacity: elite ? 0.55 : 0.40,
        arcane: 0.40,
        divine: 0.30,
      };
    case 'hymn_phantom':
      return {
        physical: elite ? 0.30 : 0.22,
        fire: 0.15,
        frost: 0.25,
        lightning: 0.15,
        poison: 0.80, // spectral choir spirit
        bleed: 0.85,
        tenacity: elite ? 0.45 : 0.30,
        arcane: 0.30,
        divine: -0.10,
      };
    case 'relic_golem':
      return {
        physical: elite ? 0.50 : 0.42, // ancient bronze reliquary armor
        fire: 0.35,
        frost: 0.35,
        lightning: -0.10, // metal structure conducts electricity
        poison: 0.95, // stone/bronze construct
        bleed: 0.95,
        tenacity: elite ? 0.65 : 0.50,
        arcane: 0.30,
        divine: 0.25,
      };
    case 'veiled_heretic':
      return {
        physical: elite ? 0.28 : 0.20,
        fire: 0.20,
        frost: 0.20,
        lightning: 0.20,
        poison: 0.40,
        bleed: 0.35,
        tenacity: elite ? 0.45 : 0.32,
        arcane: 0.35,
        divine: 0.35,
      };
    case 'celestial_arbiter':
      return {
        physical: elite ? 0.45 : 0.36,
        fire: 0.35,
        frost: 0.35,
        lightning: 0.45,
        poison: 0.70,
        bleed: 0.80,
        tenacity: elite ? 0.60 : 0.45,
        arcane: 0.45,
        divine: 0.40,
      };
    case 'warden_enforcer':
      return {
        physical: elite ? 0.52 : 0.44, // plate armor of the Warden's guard
        fire: 0.30,
        frost: 0.30,
        lightning: 0.25,
        poison: 0.50,
        bleed: 0.50,
        tenacity: elite ? 0.65 : 0.50,
        arcane: 0.35,
        divine: 0.35,
      };
    case 'boss': {
      if (biome === 'ember' || floor === 3) {
        return {
          physical: 0.30,
          fire: 0.75, // molten behemoth heavily resists fire
          frost: -0.15, // quenched by frost
          lightning: 0.25,
          poison: 0.40,
          bleed: 0.35,
          tenacity: 0.65, // 65% CC duration reduction
          arcane: 0.20,
          divine: 0.15,
        };
      } else if (biome === 'catacombs' || floor === 2) {
        return {
          physical: 0.22,
          fire: -0.05,
          frost: 0.65, // spectral arch-lich resists frost
          lightning: 0.30,
          poison: 0.85, // undead
          bleed: 0.85,  // undead
          tenacity: 0.60,
          arcane: 0.25,
          divine: -0.30, // Arch-Lich vulnerable to divine holy light
        };
      } else if (biome === 'void' || floor === 4) {
        return {
          physical: 0.35,
          fire: 0.30,
          frost: 0.30,
          lightning: 0.30,
          poison: 0.60,
          bleed: 0.70, // shadowy void entity resists bleed
          tenacity: 0.70, // 70% CC duration reduction
          arcane: 0.35,
          divine: -0.20, // Void boss vulnerable to divine light
        };
      } else if (biome === 'astral' || floor === 5) {
        return {
          physical: 0.40,
          fire: 0.45,
          frost: 0.45,
          lightning: 0.50, // celestial entity resists elemental magic
          poison: 0.50,
          bleed: 0.40,
          tenacity: 0.75, // 75% CC duration reduction
          arcane: 0.45,
          divine: 0.40,
        };
      } else if (biome === 'hymns' || floor === 6) {
        return {
          physical: 0.32,
          fire: 0.25,
          frost: 0.35,
          lightning: 0.25,
          poison: 0.65,
          bleed: 0.60,
          tenacity: 0.70,
          arcane: 0.40,
          divine: 0.30,
        };
      } else if (biome === 'reliquary' || floor === 7) {
        return {
          physical: 0.48, // armored reliquary guardian
          fire: 0.35,
          frost: 0.35,
          lightning: 0.20,
          poison: 0.75,
          bleed: 0.75,
          tenacity: 0.75,
          arcane: 0.35,
          divine: 0.35,
        };
      } else if (biome === 'scripture' || floor === 8) {
        return {
          physical: 0.38,
          fire: 0.30,
          frost: 0.30,
          lightning: 0.30,
          poison: 0.55,
          bleed: 0.50,
          tenacity: 0.75,
          arcane: 0.45,
          divine: 0.40,
        };
      } else if (biome === 'nave' || floor === 9) {
        return {
          physical: 0.45,
          fire: 0.40,
          frost: 0.40,
          lightning: 0.45,
          poison: 0.70,
          bleed: 0.70,
          tenacity: 0.80,
          arcane: 0.50,
          divine: 0.45,
        };
      } else if (biome === 'wardengate' || floor === 10) {
        return {
          physical: 0.52, // Oriphiel, The Last Warden
          fire: 0.45,
          frost: 0.45,
          lightning: 0.45,
          poison: 0.75,
          bleed: 0.75,
          tenacity: 0.85,
          arcane: 0.50,
          divine: 0.50,
        };
      } else {
        return {
          physical: 0.25,
          fire: 0.20,
          frost: 0.25,
          lightning: 0.20,
          poison: 0.45,
          bleed: 0.30,
          tenacity: 0.55,
          arcane: 0.20,
          divine: 0.10,
        };
      }
    }
  }
}

export function makeEnemy(
  id: string,
  kind: EnemyKind,
  roomId: number,
  x: number,
  y: number,
  hpScale: number,
  elite: boolean,
  floor = 1,
  biome: BiomeId = 'courtyard'
): EnemyState {
  const baseStats: Record<
    EnemyKind,
    { name: string; hp: number; radius: number }
  > = {
    slime: { name: 'Mire Slime', hp: 62, radius: 13 },
    goblin: { name: 'Grimalkin Raider', hp: 72, radius: 13 },
    skeleton: { name: 'Bone Marksman', hp: 66, radius: 13 },
    cultist: { name: 'Void Acolyte', hp: 88, radius: 14 },
    knight: { name: 'Dread Halberdier', hp: 140, radius: 16 },
    shadow_stalker: { name: 'Abyssal Stalker', hp: 115, radius: 15 },
    astral_sentinel: { name: 'Celestial Sentinel', hp: 160, radius: 17 },
    hymn_phantom: { name: 'Hymn Phantom', hp: 125, radius: 15 },
    relic_golem: { name: 'Relic Golem', hp: 185, radius: 17 },
    veiled_heretic: { name: 'Veiled Heretic', hp: 142, radius: 15 },
    celestial_arbiter: { name: 'Celestial Arbiter', hp: 190, radius: 16 },
    warden_enforcer: { name: 'Warden Enforcer', hp: 215, radius: 18 },
    boss: { name: 'Warden Malakor', hp: 950, radius: 28 },
  };
  const spec = baseStats[kind];
  let maxHp: number;
  if (kind === 'boss') {
    // Linear boss HP progression scaling smoothly with floor and party size (no quadratic double-dipping)
    const baseScale = floor > 1 ? hpScale / (1 + (floor - 1) * 0.36) : hpScale;
    maxHp = Math.round(spec.hp * baseScale * (1 + (floor - 1) * 0.35));
  } else {
    const eliteMult = elite ? 1.75 : 1;
    maxHp = Math.round(spec.hp * hpScale * eliteMult);
  }
  return {
    id,
    kind,
    name: elite && kind !== 'boss' ? `Elite ${spec.name.trim()}` : spec.name.trim(),
    roomId,
    x,
    y,
    vx: 0,
    vy: 0,
    hp: maxHp,
    maxHp,
    radius: kind === 'boss' ? 28 : elite ? spec.radius + 3 : spec.radius,
    state: 'idle',
    windupMs: kind === 'boss' ? 700 : 450 + Math.floor(Math.random() * 450),
    targetX: x,
    targetY: y,
    markedMs: 0,
    slowedMs: 0,
    stunnedMs: 0,
    burnedMs: 0,
    frozenMs: 0,
    shockedMs: 0,
    poisonedMs: 0,
    bleedingMs: 0,
    silencedMs: 0,
    abilityCdMs: kind === 'boss' ? 0 : 900 + Math.floor(Math.random() * 1100),
    elite,
    resistances: getEnemyResistances(kind, elite, floor, biome),
    enraged: false,
    charging: false,
    chargeTimerMs: 0,
  };
}

export function generateTavernFloor(): {
  map: DungeonMap;
  enemies: EnemyState[];
  props: PropState[];
  npcs: NpcState[];
  trainingDummies: TrainingDummyState[];
  spawnPoint: { x: number; y: number };
} {
  const width = 48;
  const height = 34;
  const tiles = new Array<number>(width * height).fill(0);

  // 1. Base Wooden Floor (code 1)
  for (let y = 3; y < height - 3; y++) {
    for (let x = 3; x < width - 3; x++) {
      tiles[y * width + x] = 1;
    }
  }

  // 2. Outer Timber Walls (code 2)
  for (let x = 3; x < width - 3; x++) {
    tiles[3 * width + x] = 2;
    tiles[(height - 4) * width + x] = 2;
  }
  for (let y = 3; y < height - 3; y++) {
    tiles[y * width + 3] = 2;
    tiles[y * width + (width - 4)] = 2;
  }

  // Entrance doorway opening on West wall
  tiles[15 * width + 3] = 1;
  tiles[16 * width + 3] = 1;

  // 3. Fireplace Hearth Stone Floor (code 5) & Chimney Wall
  for (let y = 4; y <= 6; y++) {
    for (let x = 20; x <= 26; x++) {
      tiles[y * width + x] = 5;
    }
  }
  // Fireplace stone mantle frame (code 2 for wall collision)
  tiles[3 * width + 21] = 2;
  tiles[3 * width + 22] = 2;
  tiles[3 * width + 24] = 2;
  tiles[3 * width + 25] = 2;

  // 4. L-Shaped Oak Bar Counter (code 2 for solid collision)
  for (let x = 11; x <= 22; x++) {
    tiles[8 * width + x] = 2;
  }
  for (let y = 8; y <= 11; y++) {
    tiles[y * width + 22] = 2;
  }

  // 5. Central Royal Velvet Rug (code 4)
  for (let y = 14; y <= 21; y++) {
    for (let x = 14; x <= 28; x++) {
      tiles[y * width + x] = 4;
    }
  }

  // 6. Training Grounds Arena Dirt Ring (code 6) & Wooden Fencing
  for (let y = 12; y <= 28; y++) {
    for (let x = 33; x <= 43; x++) {
      tiles[y * width + x] = 6;
    }
  }
  // Fence pillars (code 3)
  for (let y = 12; y <= 28; y += 4) {
    tiles[y * width + 32] = 3;
  }
  // Gate gap at y=18..19
  tiles[18 * width + 32] = 6;
  tiles[19 * width + 32] = 6;

  // Structural Heavy Timber Support Pillars (code 3)
  const pillars = [
    { x: 10, y: 14 },
    { x: 10, y: 24 },
    { x: 30, y: 14 },
    { x: 30, y: 24 },
  ];
  for (const p of pillars) {
    tiles[p.y * width + p.x] = 3;
  }

  const rooms: RoomNode[] = [
    {
      id: 0,
      x: 3,
      y: 3,
      w: width - 6,
      h: height - 6,
      cx: Math.floor(width / 2),
      cy: Math.floor(height / 2),
      type: 'start',
      cleared: true,
      discovered: true,
    },
  ];

  const torches = [
    { x: 5 * TILE_SIZE, y: 5 * TILE_SIZE },
    { x: 19 * TILE_SIZE, y: 4 * TILE_SIZE },
    { x: 27 * TILE_SIZE, y: 4 * TILE_SIZE },
    { x: 31 * TILE_SIZE, y: 5 * TILE_SIZE },
    { x: 5 * TILE_SIZE, y: 28 * TILE_SIZE },
    { x: 30 * TILE_SIZE, y: 28 * TILE_SIZE },
    { x: 43 * TILE_SIZE, y: 13 * TILE_SIZE },
    { x: 43 * TILE_SIZE, y: 27 * TILE_SIZE },
  ];

  const props: PropState[] = [
    { id: 'prop_tav_1', kind: 'crate', x: 6 * TILE_SIZE, y: 5 * TILE_SIZE, opened: false, value: 10 },
    { id: 'prop_tav_2', kind: 'crate', x: 7 * TILE_SIZE, y: 5 * TILE_SIZE, opened: false, value: 10 },
    { id: 'prop_tav_3', kind: 'chest', x: 42 * TILE_SIZE, y: 5 * TILE_SIZE, opened: false, value: 50 },
  ];

  const npcs: NpcState[] = [
    {
      id: 'npc_lena',
      name: 'Barkeep Lena',
      x: 16.5 * TILE_SIZE,
      y: 6.2 * TILE_SIZE,
      dialogue: 'Honeyed mead or spiced cider? Take a seat.',
      spriteKind: 'barkeep',
    },
    {
      id: 'npc_bram',
      name: 'Innkeeper Bram',
      x: 8.5 * TILE_SIZE,
      y: 13.5 * TILE_SIZE,
      dialogue: 'Warm your hands by the hearth, hero.',
      spriteKind: 'innkeeper',
    },
    {
      id: 'npc_jorah',
      name: 'Veteran Jorah',
      x: 31 * TILE_SIZE,
      y: 18.5 * TILE_SIZE,
      dialogue: 'Test your steel on my dummies.',
      spriteKind: 'veteran',
    },
    {
      id: 'npc_aleph',
      name: 'Aleph',
      x: 18 * TILE_SIZE,
      y: 28 * TILE_SIZE,
      dialogue: 'Your path shifts. Seek a new focus?',
      spriteKind: 'mysterious_cloak',
      options: [
        { id: 'reset_stats', label: 'Reset Stats' },
        { id: 'lore', label: 'Who are you?' }
      ]
    },
  ];

  const trainingDummies: TrainingDummyState[] = [
    {
      id: 'dummy_1',
      x: 38 * TILE_SIZE,
      y: 16 * TILE_SIZE,
      hp: 9999,
      maxHp: 9999,
      hitAnimMs: 0,
    },
    {
      id: 'dummy_2',
      x: 38 * TILE_SIZE,
      y: 24 * TILE_SIZE,
      hp: 9999,
      maxHp: 9999,
      hitAnimMs: 0,
    },
  ];

  const map: DungeonMap = {
    floor: 0,
    seed: 99999,
    biome: 'courtyard',
    biomeTitle: 'The Rusty Tankard Tavern',
    width,
    height,
    tiles,
    rooms,
    torches,
    portalPos: { x: 42 * TILE_SIZE, y: 9 * TILE_SIZE },
    portalActive: true,
  };

  return {
    map,
    enemies: [],
    props,
    npcs,
    trainingDummies,
    spawnPoint: {
      x: 21 * TILE_SIZE,
      y: 18 * TILE_SIZE,
    },
  };
}

/**
 * Deterministically injects procedural pixel-art decorative elements (cracked flagstones,
 * fallen masonry rubble, bones/biome shards, and corner/pillar cobwebs) into generated
 * dungeon rooms and connecting corridors without mutating gameplay geometry or main RNG state.
 */
export function injectRoomDecorativeDecals(
  rooms: RoomNode[],
  tiles: number[],
  width: number,
  height: number,
  floor: number,
  biome: BiomeId,
  seed: number
): DungeonDecal[] {
  const decoRng = mulberry32((seed ^ 0x517cc1b7) >>> 0);
  const decals: DungeonDecal[] = [];
  const usedFloorTiles = new Set<number>();
  const usedCobwebTiles = new Set<number>();
  let seq = 0;

  const tileAt = (tx: number, ty: number): number => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return 0;
    return tiles[ty * width + tx];
  };

  const shuffleInPlace = <T>(arr: T[]): T[] => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(decoRng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };

  const pushDecal = (
    roomId: number,
    kind: DungeonDecalKind,
    tx: number,
    ty: number,
    orientation: 0 | 1 | 2 | 3,
    scale: 1 | 2 = 1
  ): boolean => {
    const idx = ty * width + tx;
    const isWeb = kind === 'cobweb_corner' || kind === 'cobweb_span';
    if (isWeb) {
      if (usedCobwebTiles.has(idx)) return false;
      usedCobwebTiles.add(idx);
    } else {
      if (usedFloorTiles.has(idx)) return false;
      usedFloorTiles.add(idx);
    }
    decals.push({
      id: `decal_${floor}_${seq++}`,
      roomId,
      kind,
      x: tx,
      y: ty,
      orientation,
      variant: Math.floor(decoRng() * 4),
      scale,
    });
    return true;
  };

  const isWebRichBiome =
    biome === 'catacombs' ||
    biome === 'courtyard' ||
    biome === 'reliquary' ||
    biome === 'void' ||
    biome === 'scripture';
  const isCryptBonesBiome =
    biome === 'catacombs' ||
    biome === 'reliquary' ||
    biome === 'courtyard' ||
    biome === 'void' ||
    biome === 'wardengate';

  const roomTileOwner = new Int16Array(width * height).fill(-1);

  for (const room of rooms) {
    const cornerCandidates: Array<{ tx: number; ty: number; orientation: 0 | 1 | 2 | 3 }> = [];
    const spanCandidates: Array<{ tx: number; ty: number; orientation: 0 | 1 | 2 | 3 }> = [];
    const wallEdgeFloorTiles: Array<{ tx: number; ty: number; orientation: 0 | 1 | 2 | 3 }> = [];
    const pillarAdjTiles: Array<{ tx: number; ty: number; orientation: 0 | 1 | 2 | 3 }> = [];
    const openInteriorTiles: Array<{ tx: number; ty: number }> = [];

    const x0 = Math.max(1, room.x);
    const y0 = Math.max(1, room.y);
    const x1 = Math.min(width - 2, room.x + room.w - 1);
    const y1 = Math.min(height - 2, room.y + room.h - 1);

    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * width + tx;
        roomTileOwner[idx] = room.id;
        if (tiles[idx] !== 1) continue;

        const n = tileAt(tx, ty - 1);
        const s = tileAt(tx, ty + 1);
        const w = tileAt(tx - 1, ty);
        const e = tileAt(tx + 1, ty);
        const nw = tileAt(tx - 1, ty - 1);
        const ne = tileAt(tx + 1, ty - 1);

        // True wall-to-wall room corners (0=NW, 1=NE, 2=SW, 3=SE)
        if (n === 2 && w === 2) cornerCandidates.push({ tx, ty, orientation: 0 });
        if (n === 2 && e === 2) cornerCandidates.push({ tx, ty, orientation: 1 });
        if (s === 2 && w === 2) cornerCandidates.push({ tx, ty, orientation: 2 });
        if (s === 2 && e === 2) cornerCandidates.push({ tx, ty, orientation: 3 });

        // Pillar-to-wall or wall-ledge web spans
        if ((n === 3 || nw === 3) && (w === 2 || n === 2)) {
          spanCandidates.push({ tx, ty, orientation: 0 });
        } else if ((n === 3 || ne === 3) && (e === 2 || n === 2)) {
          spanCandidates.push({ tx, ty, orientation: 1 });
        } else if (n === 2 && w !== 2 && e !== 2 && decoRng() < 0.25) {
          spanCandidates.push({ tx, ty, orientation: decoRng() < 0.5 ? 0 : 1 });
        }

        const hasWallAdj = n === 2 || s === 2 || w === 2 || e === 2;
        const hasPillarAdj = n === 3 || s === 3 || w === 3 || e === 3;

        if (hasPillarAdj) {
          const pOri: 0 | 1 | 2 | 3 = n === 3 ? 0 : e === 3 ? 1 : s === 3 ? 2 : 3;
          pillarAdjTiles.push({ tx, ty, orientation: pOri });
        }
        if (hasWallAdj) {
          const wOri: 0 | 1 | 2 | 3 = n === 2 ? 0 : e === 2 ? 1 : s === 2 ? 2 : 3;
          wallEdgeFloorTiles.push({ tx, ty, orientation: wOri });
        } else if (Math.abs(tx - room.cx) > 0 || Math.abs(ty - room.cy) > 0) {
          openInteriorTiles.push({ tx, ty });
        }
      }
    }

    shuffleInPlace(cornerCandidates);
    shuffleInPlace(spanCandidates);
    shuffleInPlace(wallEdgeFloorTiles);
    shuffleInPlace(pillarAdjTiles);
    shuffleInPlace(openInteriorTiles);

    const area = Math.max(1, room.w * room.h);

    // 1. Cobwebs anchored into room corners & pillar-wall spans
    const cornerQuota =
      room.type === 'shrine'
        ? 1
        : room.type === 'start'
          ? (isWebRichBiome ? 2 : 1)
          : room.type === 'boss'
            ? (isWebRichBiome ? 4 : 2)
            : (isWebRichBiome ? 3 : 2);
    let placedWebs = 0;
    for (const c of cornerCandidates) {
      if (placedWebs >= cornerQuota) break;
      if (pushDecal(room.id, 'cobweb_corner', c.tx, c.ty, c.orientation, 1)) {
        placedWebs++;
      }
    }
    const spanQuota = room.type === 'combat' || room.type === 'boss' ? (isWebRichBiome ? 2 : 1) : 1;
    let placedSpans = 0;
    for (const sp of spanCandidates) {
      if (placedSpans >= spanQuota) break;
      if (pushDecal(room.id, 'cobweb_span', sp.tx, sp.ty, sp.orientation, 1)) {
        placedSpans++;
      }
    }

    // 2. Cracked flagstones & radial impact shatters
    const shatterCandidates = [...pillarAdjTiles, ...openInteriorTiles.map((t) => ({ ...t, orientation: Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3 }))];
    const shatterQuota = room.type === 'boss' ? 3 : room.type === 'combat' ? 1 : 0;
    let placedShatters = 0;
    for (const sc of shatterCandidates) {
      if (placedShatters >= shatterQuota) break;
      const scale: 1 | 2 = room.type === 'boss' || decoRng() > 0.45 ? 2 : 1;
      if (pushDecal(room.id, 'crack_shatter', sc.tx, sc.ty, sc.orientation, scale)) {
        placedShatters++;
      }
    }

    const crackQuota = Math.max(
      2,
      Math.min(6, Math.round(area / 20) + (room.type === 'boss' ? 2 : room.type === 'shrine' ? -1 : 0))
    );
    const crackPool = [...openInteriorTiles, ...wallEdgeFloorTiles];
    let placedCracks = 0;
    for (const cp of crackPool) {
      if (placedCracks >= crackQuota) break;
      const ori = Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3;
      if (pushDecal(room.id, 'crack_branch', cp.tx, cp.ty, ori, 1)) {
        placedCracks++;
      }
    }

    // 3. Fallen masonry rubble, bone scatter & biome shards
    const rubbleQuota =
      room.type === 'shrine' ? 1 : room.type === 'boss' ? 4 : Math.min(4, Math.max(2, Math.floor(area / 26)));
    const rubblePool = [...wallEdgeFloorTiles, ...pillarAdjTiles];
    let placedRubble = 0;
    for (const rp of rubblePool) {
      if (placedRubble >= rubbleQuota) break;
      if (pushDecal(room.id, 'debris_rubble', rp.tx, rp.ty, rp.orientation, 1)) {
        placedRubble++;
      }
    }

    const boneQuota =
      room.type === 'combat' || room.type === 'boss'
        ? isCryptBonesBiome
          ? 3
          : 2
        : room.type === 'treasure' || room.type === 'start'
          ? 1
          : 0;
    const bonePool = [...wallEdgeFloorTiles, ...openInteriorTiles];
    let placedBones = 0;
    for (const bp of bonePool) {
      if (placedBones >= boneQuota) break;
      const ori = Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3;
      if (pushDecal(room.id, 'debris_bones', bp.tx, bp.ty, ori, 1)) {
        placedBones++;
      }
    }

    const shardQuota =
      room.type === 'treasure' || room.type === 'shrine' || room.type === 'boss' ? 3 : 2;
    const shardPool = [...pillarAdjTiles, ...openInteriorTiles, ...wallEdgeFloorTiles];
    let placedShards = 0;
    for (const sp of shardPool) {
      if (placedShards >= shardQuota) break;
      const ori = Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3;
      if (pushDecal(room.id, 'debris_shards', sp.tx, sp.ty, ori, 1)) {
        placedShards++;
      }
    }
  }

  // 4. Sparse corridor cracks, rubble & bend cobwebs for seamless world richness
  const corridorCandidates: Array<{ tx: number; ty: number; n: number; s: number; w: number; e: number }> = [];
  for (let ty = 1; ty < height - 1; ty++) {
    for (let tx = 1; tx < width - 1; tx++) {
      const idx = ty * width + tx;
      if (tiles[idx] !== 1 || roomTileOwner[idx] !== -1) continue;
      corridorCandidates.push({
        tx,
        ty,
        n: tileAt(tx, ty - 1),
        s: tileAt(tx, ty + 1),
        w: tileAt(tx - 1, ty),
        e: tileAt(tx + 1, ty),
      });
    }
  }
  shuffleInPlace(corridorCandidates);
  let corridorCount = 0;
  for (const cc of corridorCandidates) {
    if (corridorCount >= 14 || decals.length >= 130) break;
    if (cc.n === 2 && cc.w === 2) {
      if (pushDecal(-1, 'cobweb_corner', cc.tx, cc.ty, 0, 1)) {
        corridorCount++;
        continue;
      }
    } else if (cc.n === 2 && cc.e === 2) {
      if (pushDecal(-1, 'cobweb_corner', cc.tx, cc.ty, 1, 1)) {
        corridorCount++;
        continue;
      }
    }
    const roll = decoRng();
    if (roll < 0.55) {
      if (pushDecal(-1, 'crack_branch', cc.tx, cc.ty, Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3, 1)) {
        corridorCount++;
      }
    } else if (roll < 0.85) {
      if (pushDecal(-1, 'debris_rubble', cc.tx, cc.ty, Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3, 1)) {
        corridorCount++;
      }
    } else {
      if (pushDecal(-1, 'debris_shards', cc.tx, cc.ty, Math.floor(decoRng() * 4) as 0 | 1 | 2 | 3, 1)) {
        corridorCount++;
      }
    }
  }

  return decals;
}
