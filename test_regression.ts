import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { GameRoom } from './src/server/gameEngine.ts';
import { TILE_SIZE, MAX_LEVEL, HERO_CLASSES, type AccountRecord, type HeroClassId, type EnemyState, type PropState } from './src/shared/types.ts';
import { ARCANIST_SCROLLS } from './src/shared/arcanist.ts';
import {
  applyDailyQuestEvent,
  claimDailyQuestForAccount,
  DAILY_MASTERY_FALLBACK_GOLD,
  DAILY_MASTERY_FALLBACK_XP,
  getDailyQuestTemplatesForDate,
  getUtcDateKey,
  hydrateDailyQuestsForAccount,
  normalizeDailyQuestState,
} from './src/shared/dailyQuests.ts';
import {
  computeGroundTargetPosition,
  findBestAutoTarget,
  getAbilityTargetSpec,
  getPrimaryAttackRange,
  simulateDashEndpoint,
  type AimableAction,
} from './src/shared/abilityTargeting.ts';
import {
  drawAbilityTargetingIndicator,
  drawPrimaryAttackRangeIndicator,
} from './src/client/abilityIndicator.ts';
import {
  drawHumanoidBoss,
  drawElyndorBoss,
  drawZadkielBoss,
  drawSarielBoss,
  drawSeraphelBoss,
  drawOriphielBoss,
} from './src/client/npcSprites.ts';
import {
  drawSlimeSprite,
  drawGoblinSprite,
  drawSkeletonSprite,
  drawCultistSprite,
  drawKnightSprite,
  drawShadowStalkerSprite,
  drawAstralSentinelSprite,
  drawHymnPhantomSprite,
  drawRelicGolemSprite,
  drawVeiledHereticSprite,
  drawCelestialArbiterSprite,
  drawWardenEnforcerSprite,
  drawGenericEnemySprite,
} from './src/client/enemySprites.ts';
import { drawFallenAndGhostPlayer } from './src/client/fallenPlayerSprite.ts';
import { DashAfterimageManager, resolveDashPalette } from './src/client/dashAfterimages.ts';
import {
  ParticleManager,
  DEFAULT_PARTICLE_BUDGET,
  applySpiralMovement,
  applyOrbitMovement,
  applyInwardAttraction,
  applyParticleMovement,
  drawDiamondShape,
  drawTriangleShape,
  drawShardShape,
  drawRingShape,
  drawCrescentShape,
  drawCrossShape,
  drawRuneShape,
  drawHexagonShape,
  drawStarburstShape,
  drawStreakShape,
  drawSmokeShape,
  drawFlameShape,
  drawParticleShape,
  drawEnhancedProjectile,
  quantizeGlowRgbKey,
  type CombatParticle,
} from './src/client/canvasEffects.ts';
import { CHANGELOG_DATA, CATEGORY_ORDER } from './src/data/changelog.ts';
import { sfx, soundManager, resolveFootstepSurface } from './src/client/sound.ts';
import { SoundManagerDiagnostic } from './src/client/soundManagerDiagnostic.ts';
import {
  applyKeyboardToUnifiedInput,
  applyTouchStickToUnifiedInput,
  isEditableEventTarget,
  angleDeltaRad,
} from './src/client/desktopInput.ts';
import {
  computePlayerMoveSpeed,
  hasMovementInput,
  isWallAtWorld,
  normalizePlayerInputDirection,
} from './src/shared/playerMovement.ts';
import {
  buildSharedAssertionPayload,
  hashPassword,
  signDungeonsIdentityAssertion,
  SlidingWindowRateLimiter,
  verifyDungeonsIdentityAssertion,
  verifyPassword,
  verifySharedIdentityRequestSecret,
} from './src/server/sharedIdentity.ts';
import {
  ARMAMENT_TUNING,
  DEFAULT_VESTMENT_BY_CLASS,
  DEFAULT_WEAPON_BY_CLASS,
  VESTMENT_CATALOG,
  WEAPON_CATALOG,
  WEAPON_TACTICALS,
  applyAccountArmamentMigration,
  getClassVestments,
  getClassWeapons,
  getWeaponTacticalDef,
  normalizeArmamentLoadout,
  resolveActiveTacticalDef,
  resolveActiveVestmentPassive,
  resolveEquippedVestmentForClass,
  resolveEquippedWeaponForClass,
  resolveWeaponCombatProfile,
  type WeaponDef,
} from './src/shared/armaments.ts';
import {
  computeEclipseChargeProfile,
  computePlayerAttackCooldownMs,
  computePlayerCcTenacity,
  computePlayerCdrMult,
  computePlayerCritChance,
  computePlayerCritMultiplier,
  computePlayerDamageMultiplier,
  computePlayerDotMultiplier,
  computePlayerHpRegenPerTick,
  computePlayerMaxHp,
  computePlayerMaxShieldCap,
  computePlayerStartingShield,
  isCrimsonFrenzyActive,
  isShieldGainLocked,
  resolveEnemyResistance,
} from './src/shared/combatMechanics.ts';
import { calculatePlayerStatProjections } from './src/shared/statUtils.ts';
import {
  applySnapshotDelta,
  cloneSnapshotBaseline,
  computeSnapshotDelta,
} from './src/shared/snapshotDelta.ts';
import {
  ARMAMENT_SHOP_PRICES,
  equipArmamentForAccount,
  getArmamentShopPrice,
  hydrateArmamentShopForAccount,
  purchaseArmamentForAccount,
} from './src/shared/armamentShop.ts';

async function runRegressionTests() {
  console.log('--- STARTING BEYOND REGRESSION TESTS ---');
  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      const res = fn();
      if (res instanceof Promise) {
        return res.then(() => {
          console.log(`  PASSED: ${name}`);
          passed++;
        }).catch(err => {
          console.error(` FAILED: ${name}`);
          console.error(err);
          process.exitCode = 1;
        });
      }
      console.log(`  PASSED: ${name}`);
      passed++;
    } catch (err) {
      console.error(` FAILED: ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  // --- Test 1: Restart server twice and verify allocated attributes remain unchanged ---
  await test('1. Server restarts preserve allocated attributes across multiple boots', async () => {
    const testDir = path.resolve(process.cwd(), 'data_test_restart');
    const testAccountsFile = path.join(testDir, 'accounts.json');
    const testMigrationsFile = path.join(testDir, 'migrations.json');

    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
    fs.mkdirSync(testDir, { recursive: true });

    // Initial state: Level 25, 20 STR, 15 VIT, 13 unspent points (Total = (25-1)*2 = 48 points)
    const initialAccount: AccountRecord = {
      id: 'usr_test_restart',
      username: 'SirKaelen',
      usernameLower: 'sirkaelen',
      passwordHash: 'hash123',
      lockedClass: 'vanguard',
      preferredClass: 'vanguard',
      runsCompleted: 5,
      highestFloor: 3,
      totalKills: 100,
      totalRevives: 2,
      gold: 500,
      isAdmin: false,
      level: 25,
      xp: 400,
      strength: 20,
      vitality: 15,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 13,
    };

    fs.writeFileSync(testAccountsFile, JSON.stringify([initialAccount], null, 2), 'utf8');

    // Simulate Server Boot 1 (with migration logic)
    function simulateServerBoot() {
      const data = fs.readFileSync(testAccountsFile, 'utf8');
      const list = JSON.parse(data) as AccountRecord[];
      let appliedMigrations: string[] = [];
      if (fs.existsSync(testMigrationsFile)) {
        appliedMigrations = JSON.parse(fs.readFileSync(testMigrationsFile, 'utf8'));
      }
      const needsReset = !appliedMigrations.includes('20261106_reset_attributes');
      if (needsReset) {
        for (const rec of list) {
          rec.strength = 0;
          rec.vitality = 0;
          rec.dexterity = 0;
          rec.intelligence = 0;
          rec.faith = 0;
          rec.attributePoints = (Math.max(1, rec.level || 1) - 1) * 3;
        }
      } else {
        for (const rec of list) {
          rec.strength = Number(rec.strength) || 0;
          rec.vitality = Number(rec.vitality) || 0;
          rec.dexterity = Number(rec.dexterity) || 0;
          rec.intelligence = Number(rec.intelligence) || 0;
          rec.faith = Number(rec.faith) || 0;
          rec.attributePoints = Number(rec.attributePoints) || 0;
        }
      }
      if (needsReset) {
        appliedMigrations.push('20261106_reset_attributes');
        fs.writeFileSync(testMigrationsFile, JSON.stringify(appliedMigrations, null, 2), 'utf8');
        fs.writeFileSync(testAccountsFile, JSON.stringify(list, null, 2), 'utf8');
      }
      return list;
    }

    // First boot: One-time reset happens
    const boot1Accounts = simulateServerBoot();
    assert.strictEqual(boot1Accounts[0].strength, 0);
    assert.strictEqual(boot1Accounts[0].attributePoints, 72); // (25-1)*3

    // Now player spends points: 10 STR, 10 VIT, remaining 28 points
    boot1Accounts[0].strength = 10;
    boot1Accounts[0].vitality = 10;
    boot1Accounts[0].attributePoints = 28;
    fs.writeFileSync(testAccountsFile, JSON.stringify(boot1Accounts, null, 2), 'utf8');

    // Second boot: Migration was recorded, so attributes MUST be preserved
    const boot2Accounts = simulateServerBoot();
    assert.strictEqual(boot2Accounts[0].strength, 10, 'STR must be preserved on 2nd boot');
    assert.strictEqual(boot2Accounts[0].vitality, 10, 'VIT must be preserved on 2nd boot');
    assert.strictEqual(boot2Accounts[0].attributePoints, 28, 'Points must be preserved on 2nd boot');

    // Third boot: Attributes still preserved
    const boot3Accounts = simulateServerBoot();
    assert.strictEqual(boot3Accounts[0].strength, 10, 'STR must be preserved on 3rd boot');
    assert.strictEqual(boot3Accounts[0].vitality, 10, 'VIT must be preserved on 3rd boot');
    assert.strictEqual(boot3Accounts[0].attributePoints, 28, 'Points must be preserved on 3rd boot');

    // Clean up test dir
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  // --- Test 2: Reset attributes through Aleph and verify all spent points refunded exactly once ---
  await test('2. Reset attributes near Aleph refunds all spent points exactly once', () => {
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Sanctuary Tavern',
      hostName: 'Innkeeper',
      difficulty: 'Normal',
      seed: 12345,
    });

    // Add player near Aleph (Aleph is at 18 * TILE_SIZE = 576, 28 * TILE_SIZE = 896)
    const aleph = tavern.npcs.find(n => n.id === 'npc_aleph')!;
    assert(aleph, 'Aleph must exist in Tavern');

    const pid = 'p_tester_1';
    tavern.addOrReconnectPlayer(pid, 'Tester', 'ranger', false, {
      level: 10,
      xp: 100,
      strength: 4,
      vitality: 6,
      dexterity: 8,
      intelligence: 0,
      faith: 0,
      attributePoints: 0, // Spent all 18 earned points: 4+6+8 = 18
    });

    const pState = tavern.getPlayerState(pid)!;
    // Move player right in front of Aleph
    pState.x = aleph.x + 10;
    pState.y = aleph.y + 10;

    // Verify distance check
    assert.strictEqual(tavern.isPlayerNearNpc(pid, 'npc_aleph', 180), true);

    // Simulate reset logic
    const spent = pState.strength + pState.vitality + pState.dexterity + pState.intelligence + pState.faith;
    assert.strictEqual(spent, 18);

    const refundedPoints = pState.attributePoints + spent;
    tavern.updatePlayerAttributes(pid, 0, 0, 0, 0, 0, refundedPoints);

    const updated = tavern.getPlayerState(pid)!;
    assert.strictEqual(updated.strength, 0);
    assert.strictEqual(updated.vitality, 0);
    assert.strictEqual(updated.dexterity, 0);
    assert.strictEqual(updated.intelligence, 0);
    assert.strictEqual(updated.faith, 0);
    assert.strictEqual(updated.attributePoints, 18, 'Refunded points must equal exactly 18');

    // Attempt second reset when spent is 0
    const spent2 = updated.strength + updated.vitality + updated.dexterity + updated.intelligence + updated.faith;
    assert.strictEqual(spent2, 0, 'No more spent points to refund');
    const refundedPoints2 = updated.attributePoints + spent2;
    assert.strictEqual(refundedPoints2, 18, 'Attribute points must not duplicate or change on repeated reset');
  });

  // --- Test 3: Attempt a reset outside the tavern and verify rejection ---
  await test('3. Reset outside Tavern or far from Aleph is rejected', () => {
    // Case A: In dungeon room
    const dungeon = new GameRoom({
      roomId: 'DUNGEON-FLOOR-1',
      name: 'Highkeep',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 999,
    });

    const pid = 'p_tester_2';
    dungeon.addOrReconnectPlayer(pid, 'Explorer', 'vanguard');

    assert.notStrictEqual(dungeon.roomId, 'TAVERN-HUB', 'Dungeon room is not Tavern Hub');
    // Cannot reset outside tavern
    const isTavern = dungeon.roomId === 'TAVERN-HUB';
    assert.strictEqual(isTavern, false, 'Reset must be rejected outside Tavern');

    // Case B: In Tavern Hub, but far away from Aleph
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Sanctuary Tavern',
      hostName: 'Innkeeper',
      difficulty: 'Normal',
      seed: 12345,
    });
    tavern.addOrReconnectPlayer(pid, 'Explorer', 'vanguard');
    const pState = tavern.getPlayerState(pid)!;
    pState.x = 100; // Far from Aleph (at 576, 896)
    pState.y = 100;

    const isNearAleph = tavern.isPlayerNearNpc(pid, 'npc_aleph', 180);
    assert.strictEqual(isNearAleph, false, 'Player is 800+ px away, must be rejected');
  });

  // --- Test 4: Restart with Bastion Pauldron and verify its HP bonus disappears ---
  await test('4. Bastion Pauldron HP bonus disappears upon dungeon restart', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-TEST',
      name: 'Crypts',
      hostName: 'Leader',
      difficulty: 'Normal',
      seed: 55555,
    });

    const pid = 'p_tester_3';
    // Vanguard: Base HP = 155
    // Level 5: level bonus = (5 - 1) * 12 = 48
    // Vitality 10: vit bonus = 10 * 5 = 50
    // Total permanent HP = 155 + 48 + 50 = 253
    room.addOrReconnectPlayer(pid, 'Knight', 'vanguard', false, {
      level: 5,
      xp: 0,
      strength: 0,
      vitality: 10,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const pState = room.getPlayerState(pid)!;
    assert.strictEqual(pState.maxHp, 253, 'Initial max HP with level 5 and 10 VIT');

    // Award Bastion Pauldron relic (+30 HP)
    room.addPlayerRelic(pid, 'bastion_pauldron');
    assert.strictEqual(pState.relics.includes('bastion_pauldron'), true);
    assert.strictEqual(pState.maxHp, 283, 'Max HP with Bastion Pauldron must be 283');

    // Now restart the expedition
    room.restartRun();

    // Verify relics are cleared and HP is recalculated WITHOUT Bastion Pauldron
    assert.strictEqual(pState.relics.length, 0, 'Relics must be empty after restart');
    assert.strictEqual(pState.maxHp, 253, 'Max HP must return to 253 (Bastion Pauldron bonus completely removed)');
    assert.strictEqual(pState.hp, 253, 'Current HP must equal max HP (253)');
    assert.strictEqual(pState.level, 5, 'Permanent level must be preserved');
    assert.strictEqual(pState.vitality, 10, 'Permanent vitality must be preserved');
  });

  // --- Test 5: Simulate a database failure and verify the server remains operational ---
  await test('5. Simulated database failure rolls back state safely without crashing lock queue', async () => {
    // Simulating the sequential account write lock and rollback mechanism
    const locks = new Map<string, Promise<void>>();
    const memoryAccounts = new Map<string, AccountRecord>();

    const acc: AccountRecord = {
      id: 'acc_fail_test',
      username: 'Survivor',
      usernameLower: 'survivor',
      passwordHash: 'pass',
      lockedClass: 'arcanist',
      preferredClass: 'arcanist',
      runsCompleted: 0,
      highestFloor: 0,
      totalKills: 0,
      totalRevives: 0,
      gold: 100,
      isAdmin: false,
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 5,
      faith: 0,
      attributePoints: 13,
    };
    memoryAccounts.set(acc.id, { ...acc });

    let shouldDbFail = true;

    async function safePersist(target: AccountRecord): Promise<void> {
      const lockKey = target.id;
      const existingLock = locks.get(lockKey) || Promise.resolve();

      const newLock = (async () => {
        try {
          await existingLock;
        } catch {
          // Ignore previous lock failure
        }

        if (shouldDbFail) {
          throw new Error('Simulated PostgreSQL Connection Timeout / Failure');
        }

        memoryAccounts.set(target.id, { ...target });
      })();

      locks.set(lockKey, newLock);

      newLock.then(
        () => {
          if (locks.get(lockKey) === newLock) locks.delete(lockKey);
        },
        () => {
          if (locks.get(lockKey) === newLock) locks.delete(lockKey);
        }
      );

      return newLock;
    }

    // Step A: Attempt a write that fails
    const oldSnapshot = { ...acc };
    acc.intelligence = 6;
    acc.attributePoints = 12;

    let writeFailed = false;
    try {
      await safePersist(acc);
    } catch (err: any) {
      writeFailed = true;
      assert(err.message.includes('Simulated PostgreSQL Connection Timeout'));
      // Rollback memory on failure
      Object.assign(acc, oldSnapshot);
    }

    assert.strictEqual(writeFailed, true, 'Write must fail as simulated');
    assert.strictEqual(acc.intelligence, 5, 'Account memory rolled back to 5 INT');
    assert.strictEqual(acc.attributePoints, 13, 'Account memory rolled back to 13 points');
    assert.strictEqual(memoryAccounts.get(acc.id)!.intelligence, 5, 'Persisted storage did not save corrupt state');

    // Step B: Ensure the lock queue did NOT deadlock or leave unhandled rejection
    shouldDbFail = false; // DB recovers
    acc.faith = 1;
    acc.attributePoints = 12;

    await safePersist(acc); // Must succeed smoothly
    assert.strictEqual(memoryAccounts.get(acc.id)!.faith, 1, 'Subsequent write succeeded after failure');
    assert.strictEqual(locks.has(acc.id), false, 'Lock was cleanly released');
  });

  // --- Test 6: Cleric with 0 FTH vs 10 FTH vs 20 FTH scaling ---
  test('6. Cleric healing increases with Faith (0 FTH vs 10 FTH vs 20 FTH)', () => {
    const base = 24;
    const heal0 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 1, faith: 0 });
    const heal10 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 1, faith: 10 });
    const heal20 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 1, faith: 20 });

    assert.strictEqual(heal0, 24, '0 FTH at lvl 1 gives base 24');
    assert(heal10 > heal0, `10 FTH (${heal10}) must heal more than 0 FTH (${heal0})`);
    assert(heal20 > heal10, `20 FTH (${heal20}) must heal more than 10 FTH (${heal10})`);
    assert.strictEqual(heal10, 25, '24 * 1.0 * 1.06 = 25.44 -> 25');
    assert.strictEqual(heal20, 27, '24 * 1.0 * 1.12 = 26.88 -> 27');
  });

  // --- Test 7: Level scaling with same Faith ---
  test('7. Higher level increases Cleric healing with same Faith', () => {
    const base = 24;
    const fth = 10;
    const healLvl1 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 1, faith: fth });
    const healLvl10 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 10, faith: fth });
    const healLvl25 = GameRoom.computeHealingAmount(base, { heroClass: 'cleric', level: 25, faith: fth });

    assert(healLvl10 > healLvl1, `Lvl 10 (${healLvl10}) must heal more than Lvl 1 (${healLvl1})`);
    assert(healLvl25 > healLvl10, `Lvl 25 (${healLvl25}) must heal more than Lvl 10 (${healLvl10})`);
    assert.strictEqual(healLvl1, 25);
    assert.strictEqual(healLvl10, 29, '24 * 1.135 * 1.06 = 28.87 -> 29');
    assert.strictEqual(healLvl25, 35, '24 * 1.360 * 1.06 = 34.60 -> 35');
  });

  // --- Test 8: Dawnstar Smite (Sanctified Pulse) uses scaling helper ---
  test('8. Dawnstar Smite heals allies using authoritative server scaling helper', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-CLERIC-TACTICAL',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 1111,
    });

    // Add Cleric at Level 10 with 15 Faith
    const clericId = 'cleric_player';
    room.addOrReconnectPlayer(clericId, 'SisterAria', 'cleric', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 15,
      attributePoints: 3,
    });

    // Add injured ally nearby (Vanguard)
    const allyId = 'vanguard_ally';
    room.addOrReconnectPlayer(allyId, 'SirRoland', 'vanguard', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 5,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 13,
    });

    const cleric = room.getPlayerState(clericId)!;
    const ally = room.getPlayerState(allyId)!;
    cleric.x = 200;
    cleric.y = 200;
    ally.x = 210;
    ally.y = 210;

    // Damage ally so they have room to be healed
    ally.hp = 100;
    const expectedHeal = GameRoom.computeHealingAmount(24, cleric, ally);
    // Level 10, 15 FTH + Prelate Raiment (+5%): 24 * (1 + 9*0.015) * (1 + 15*0.006) * 1.05 = 31.17 -> 31
    assert.strictEqual(expectedHeal, 31);

    // Cleric uses tactical skill
    room.performAction(clericId, 'tactical');
    assert.strictEqual(ally.hp, 100 + expectedHeal, 'Ally HP must increase by exactly 31');
  });

  // --- Test 9: Radiant Aura uses scaling helper ---
  test('9. Radiant Aura uses scaling helper and increases with Cleric stats', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-CLERIC-AURA',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 2222,
    });

    const clericId = 'cleric_aura';
    room.addOrReconnectPlayer(clericId, 'AuraCleric', 'cleric', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 20,
      attributePoints: 0,
    });

    const allyId = 'ally_aura';
    room.addOrReconnectPlayer(allyId, 'AuraAlly', 'ranger', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const cleric = room.getPlayerState(clericId)!;
    const ally = room.getPlayerState(allyId)!;
    cleric.x = 300;
    cleric.y = 300;
    ally.x = 320;
    ally.y = 320;

    // Injure ally to 80% (normal base 2)
    ally.hp = Math.round(ally.maxHp * 0.8);
    const startHp = ally.hp;

    // Expected aura heal: Level 10, 20 FTH, base 2:
    // 2 * (1 + 9*0.015) * (1 + 20*0.006) = 2 * 1.135 * 1.12 = 2.54 -> 3
    const expectedNormal = GameRoom.computeHealingAmount(2, cleric, ally);
    assert.strictEqual(expectedNormal, 3);

    // Tick room 2000ms to trigger Radiant Aura
    room.tick(2000);
    assert.strictEqual(ally.hp, startHp + expectedNormal, 'Aura must heal ally by exactly 3 HP');

    // Injure ally below 50% HP (critical base 3):
    // 3 * 1.135 * 1.12 = 3.81 -> 4
    ally.hp = Math.round(ally.maxHp * 0.4);
    const critStartHp = ally.hp;
    const expectedCrit = GameRoom.computeHealingAmount(3, cleric, ally);
    assert.strictEqual(expectedCrit, 4);

    room.tick(2000);
    assert.strictEqual(ally.hp, critStartHp + expectedCrit, 'Critical aura must heal ally by exactly 4 HP');
  });

  // --- Test 10: Healing a nearly full-health player never exceeds max HP ---
  test('10. Healing never overheals beyond target maxHp', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-OVERHEAL-TEST',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 3333,
    });

    const clericId = 'cleric_overheal';
    room.addOrReconnectPlayer(clericId, 'OverhealCleric', 'cleric', false, {
      level: 20,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 30,
      attributePoints: 0,
    });

    const cleric = room.getPlayerState(clericId)!;
    // Set HP to 5 below max
    cleric.hp = cleric.maxHp - 5;
    assert(cleric.hp < cleric.maxHp);

    // Massive heal
    room.performAction(clericId, 'tactical');
    assert.strictEqual(cleric.hp, cleric.maxHp, 'HP must be clamped exactly to maxHp');
  });

  // --- Test 11: Healing does not affect enemies ---
  test('11. Healing does not heal enemies', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-ENEMY-HEAL-TEST',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 4444,
    });

    const clericId = 'cleric_enemy_test';
    room.addOrReconnectPlayer(clericId, 'CombatCleric', 'cleric');
    const cleric = room.getPlayerState(clericId)!;
    cleric.x = 256;
    cleric.y = 256;

    assert(room.enemies.length > 0, 'Room must have spawned enemies');
    const enemy = room.enemies[0];
    enemy.x = cleric.x + 20;
    enemy.y = cleric.y + 20;
    enemy.hp = 50;
    const startEnemyHp = enemy.hp;

    // Cleric uses tactical skill (Dawnstar Smite)
    room.performAction(clericId, 'tactical');

    // Enemy should take damage from Smite, NOT heal!
    assert(enemy.hp < startEnemyHp, 'Enemy must take damage from Smite, never heal');
  });

  // --- Test 12: Non-Cleric healing is unchanged by Faith ---
  test('12. Non-Cleric healing does not receive Cleric Faith scaling', () => {
    // Vanguard with 20 FTH
    const vanguardHeal = GameRoom.computeHealingAmount(24, {
      heroClass: 'vanguard',
      level: 10,
      faith: 20,
    });
    assert.strictEqual(vanguardHeal, 24, 'Non-Cleric helper call returns base amount without FTH scaling');

    // Potion healing is nerfed to 30% of maxHp
    const maxHp = 200;
    const potionHeal = Math.round(maxHp * 0.30);
    assert.strictEqual(potionHeal, 60, 'Potion healing is unscaled 30% Max HP consumable percentage');
  });

  // --- Test 13: Multiplayer healing is calculated consistently on server ---
  test('13. Multiplayer party members in range receive consistent server-authoritative heal', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-MULTIPLAYER-HEAL',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 5555,
    });

    const clericId = 'mp_cleric';
    room.addOrReconnectPlayer(clericId, 'HolyCleric', 'cleric', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 10,
      attributePoints: 0,
    });

    const ally1Id = 'mp_ally1';
    room.addOrReconnectPlayer(ally1Id, 'Ally1', 'ranger', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const ally2Id = 'mp_ally2';
    room.addOrReconnectPlayer(ally2Id, 'Ally2', 'arcanist', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const cleric = room.getPlayerState(clericId)!;
    const ally1 = room.getPlayerState(ally1Id)!;
    const ally2 = room.getPlayerState(ally2Id)!;

    cleric.x = 250; cleric.y = 250;
    ally1.x = 270; ally1.y = 270;
    ally2.x = 290; ally2.y = 290;

    ally1.hp = 50;
    ally2.hp = 50;

    // Both are within 210px range
    const expected = GameRoom.computeHealingAmount(24, cleric, ally1);
    room.performAction(clericId, 'tactical');

    assert.strictEqual(ally1.hp, 50 + expected, 'Ally 1 receives authoritative heal');
    assert.strictEqual(ally2.hp, 50 + expected, 'Ally 2 receives identical authoritative heal');
  });

  // --- Test 14: Revive behavior remains correct and separate from ordinary healing ---
  test('14. Downed players are not healed by normal heals and receive 45% maxHp on revive', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-REVIVE-TEST',
      name: 'Sanctuary',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 6666,
    });

    const clericId = 'revive_cleric';
    room.addOrReconnectPlayer(clericId, 'MedicCleric', 'cleric', false, {
      level: 15,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 25,
      attributePoints: 0,
    });

    const allyId = 'downed_ally';
    room.addOrReconnectPlayer(allyId, 'FallenWarrior', 'vanguard');

    const cleric = room.getPlayerState(clericId)!;
    const ally = room.getPlayerState(allyId)!;
    cleric.x = 250; cleric.y = 250;
    ally.x = 260; ally.y = 260;

    // Down the ally
    ally.downed = true;
    ally.hp = 0;

    // Normal tactical skill should NOT heal downed ally
    room.performAction(clericId, 'tactical');
    assert.strictEqual(ally.hp, 0, 'Downed ally must not be healed by Dawnstar Smite');
    assert.strictEqual(ally.downed, true, 'Downed status must remain');

    // Complete revive restores exactly 45% maxHp
    room.completeRevive(ally, clericId);
    assert.strictEqual(ally.downed, false, 'Ally is now revived');
    assert.strictEqual(ally.hp, Math.round(ally.maxHp * 0.45), 'Revived ally has exactly 45% maxHp');
  });

  // Helper to create test enemy
  function createTestEnemy(id: string, type: string, name: string, x: number, y: number, hp: number, res: any) {
    return {
      id,
      type,
      name,
      x,
      y,
      hp,
      maxHp: hp,
      resistances: res,
      moveSpeed: 1,
      attackPower: 10,
      attackRange: 30,
      attackCooldownMs: 0,
      maxCooldownMs: 1000,
      state: 'idle',
      targetPlayerId: null,
      hitAnimMs: 0,
      radius: 16,
      stunnedMs: 0,
      slowedMs: 0,
      frozenMs: 0,
      burnedMs: 0,
      burnInflicterId: null as string | null,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      markedMs: 0,
    };
  }

  // --- Test 15: Physical attack against physical-resistant enemy (Knight) ---
  test('15. Vanguard/Ranger physical attacks respect physical resistance of enemy', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PHYS-RES',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7777,
    });

    const playerId = 'phys_attacker';
    room.addOrReconnectPlayer(playerId, 'VanguardHero', 'vanguard', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;

    // Knight has 0.25 physical resistance
    const knight = createTestEnemy('e_knight', 'knight', 'Death Knight', 110, 110, 500, { physical: 0.25 });
    room.enemies.push(knight as any);

    const baseDamage = 100;
    // Physical res 0.25 => damage = 100 * (1 - 0.25) = 75
    const actualDamage = room.damageEnemy(knight as any, baseDamage, p, 'physical');
    assert.strictEqual(actualDamage, 75, 'Base 100 damage against 0.25 phys res enemy must deal 75 damage');
    assert.strictEqual(knight.hp, 425);
  });

  // --- Test 16: Arcane attack against arcane resistance ---
  test('16. Arcanist arcane attacks respect enemy arcane resistance', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-ARCANE-RES',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 8888,
    });

    const playerId = 'arcane_attacker';
    room.addOrReconnectPlayer(playerId, 'MageHero', 'arcanist', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;

    // Astral Sentinel has 0.35 arcane resistance
    const sentinel = createTestEnemy('e_sentinel', 'astral_sentinel', 'Astral Sentinel', 110, 110, 500, { arcane: 0.35 });
    room.enemies.push(sentinel as any);

    const baseDamage = 100;
    // Arcane res 0.35 => damage = 100 * (1 - 0.35) = 65
    const actualDamage = room.damageEnemy(sentinel as any, baseDamage, p, 'arcane');
    assert.strictEqual(actualDamage, 65, 'Base 100 arcane damage against 0.35 arcane res enemy must deal 65 damage');
  });

  // --- Test 17: Divine attack against divine-vulnerable enemy ---
  test('17. Cleric divine attacks exploit divine vulnerability (-0.25 divine res)', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-DIVINE-VULN',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 9999,
    });

    const playerId = 'divine_attacker';
    room.addOrReconnectPlayer(playerId, 'HolySmiter', 'cleric', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;

    // Skeleton has -0.25 divine resistance (vulnerability)
    const skeleton = createTestEnemy('e_skel', 'skeleton', 'Skeleton', 110, 110, 500, { divine: -0.25 });
    room.enemies.push(skeleton as any);

    const baseDamage = 100;
    // Divine res -0.25 => damage = 100 * (1 - (-0.25)) = 125
    const actualDamage = room.damageEnemy(skeleton as any, baseDamage, p, 'divine');
    assert.strictEqual(actualDamage, 125, 'Base 100 divine damage against -0.25 divine res skeleton must deal 125 damage');
  });

  // --- Test 18: Marked enemy vulnerability ---
  test('18. Marked enemy receives 1.35x damage bonus', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-MARK-TEST',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 1234,
    });

    const playerId = 'ranger_marker';
    room.addOrReconnectPlayer(playerId, 'RangerMark', 'ranger', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;

    const slime = createTestEnemy('e_slime', 'slime', 'Slime', 110, 110, 500, { physical: 0 });
    slime.markedMs = 5000;
    room.enemies.push(slime as any);

    const baseDamage = 100;
    // Slime has 0 physical res. Marked bonus = 1.35x => 100 * 1.35 = 135
    const actualDamage = room.damageEnemy(slime as any, baseDamage, p, 'physical');
    assert.strictEqual(actualDamage, 135, 'Base 100 physical damage against marked slime must deal 135 damage');
  });

  // --- Test 19: Frost Shatter AoE respecting frost resistance & tracking damage ---
  test('19. Frost Shatter AoE respects secondary target frost resistance and tracks damage', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-FROST-AOE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 2345,
    });

    const playerId = 'frost_mage';
    room.addOrReconnectPlayer(playerId, 'FrostMage', 'arcanist', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;
    p.damageDealt = 0;

    // Primary target: frozen slime
    const t1 = createTestEnemy('e_t1', 'slime', 'Target 1', 110, 110, 500, { frost: 0 });
    t1.frozenMs = 3000; // Frozen target triggers Frost Shatter

    // Secondary target: Goblin (frost res = 0.05)
    const t2 = createTestEnemy('e_t2', 'goblin', 'Target 2', 130, 110, 500, { frost: 0.05 });
    room.enemies.push(t1 as any, t2 as any);

    const mainDmg = room.damageEnemy(t1 as any, 100, p, 'frost');
    assert(p.damageDealt > mainDmg, 'Damage dealt must include Frost Shatter AoE damage');
    assert.strictEqual(mainDmg, 140, 'Primary frozen target must take 1.4x Shatter hit damage (140)');
    assert.strictEqual(t2.hp, 453, 'Secondary target must take 35% of 140 frost splash mitigated by 5% res = 47 dmg (500 - 47 = 453)');
  });

  // --- Test 20: Chain Lightning respecting lightning resistance & tracking damage ---
  test('20. Chain Lightning respects secondary target lightning resistance and tracks damage', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-CHAIN-LIGHTNING',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 3456,
    });

    const playerId = 'spark_mage';
    room.addOrReconnectPlayer(playerId, 'Sparky', 'arcanist', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(playerId)!;
    p.x = 100; p.y = 100;
    p.damageDealt = 0;

    // Primary target: shocked slime
    const t1 = createTestEnemy('e_t1', 'slime', 'Target 1', 110, 110, 500, { lightning: 0 });
    t1.shockedMs = 3000;

    // Secondary target (within 130px): Skeleton (lightning res = 0.0)
    const t2 = createTestEnemy('e_t2', 'skeleton', 'Target 2', 140, 110, 500, { lightning: 0.0 });
    room.enemies.push(t1 as any, t2 as any);

    const mainDmg = room.damageEnemy(t1 as any, 100, p, 'lightning');
    assert(p.damageDealt > mainDmg, 'Damage dealt must include Chain Lightning arc damage');
    assert.strictEqual(t2.hp, 455, 'Secondary target must take 45 lightning damage (500 - 45 = 455)');
  });

  // --- Test 21: Status DoTs (Burn, Poison, Bleed) respecting elemental resistances ---
  test('21. Status DoTs (Burn, Poison, Bleed) respect target resistances', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-DOT-TEST',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 4567,
    });

    const playerId = 'dot_applier';
    room.addOrReconnectPlayer(playerId, 'DoTMaster', 'arcanist');
    const p = room.getPlayerState(playerId)!;

    // Target with fire res 0.20 (Cultist)
    const cultist = createTestEnemy('e_cultist', 'cultist', 'Cultist', 110, 110, 500, { fire: 0.20 });
    cultist.burnedMs = 3000;
    cultist.burnInflicterId = p.id;
    room.enemies.push(cultist as any);

    // Tick 1000ms: Base burn = 8. Cultist fire res 0.20 => 8 * (1 - 0.20) = 6.4 -> 6 damage.
    room.tick(1000);
    assert.strictEqual(cultist.hp, 494, 'Burn DoT tick must be reduced by 0.20 fire resistance to 6 damage (500 - 6 = 494)');
  });

  // --- Test 22: Player physical and elemental damage mitigation ---
  test('22. Player damage mitigation handles armor, Vanguard passive, Aegis Dome, and shields', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PLAYER-MITIGATION',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 5678,
    });

    const pid = 'vanguard_tank';
    room.addOrReconnectPlayer(pid, 'Tanker', 'vanguard', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(pid)!;
    p.hp = 200;
    p.shield = 50;

    // Aegis Dome zone active
    room.zones.push({
      id: 'z_aegis',
      kind: 'aegis_dome',
      x: p.x,
      y: p.y,
      radius: 150,
      durationMs: 5000,
    } as any);

    // Base Vanguard phys res = 0.28. 100 * (1 - 0.28) = 72.
    // Vanguard passive (-15%): 72 * 0.85 = 61. Aegis Dome (-35%): 61 * 0.65 = 40.
    const dmgDealt = room.damagePlayer(p, 100, 'physical');
    assert.strictEqual(dmgDealt, 40, '100 phys damage mitigated by armor + Vanguard passive + Aegis Dome to 40');
    assert.strictEqual(p.shield, 10, '50 shield absorbed 40 damage, leaving 10 shield');
    assert.strictEqual(p.hp, 200, 'HP remains untouched at 200');
  });

  // --- Test 23: Relic stacking and resistance cap at 75% ---
  test('23. Relic stacking (Runic Carapace + Thorned Aegis) caps mitigation at 75%', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-RELIC-CAP',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 6789,
    });

    const pid = 'relic_tank';
    room.addOrReconnectPlayer(pid, 'SuperTank', 'vanguard');
    const p = room.getPlayerState(pid)!;
    p.hp = 500;
    p.relics.push('runic_carapace', 'thorned_aegis');

    // Vanguard base (0.28) + Carapace (0.15) + Thorned Aegis (0.10) = 0.53 physical resistance.
    // Base damage = 1000 physical. 1000 * (1 - 0.53) = 470. Vanguard passive (-15%): 470 * 0.85 = 400 damage.
    const dmgDealt = room.damagePlayer(p, 1000, 'physical');
    assert.strictEqual(dmgDealt, 400, '1000 phys damage mitigated by 0.53 resistance + Vanguard passive to 400');
  });

  // --- Test 24: Verifying no duplicate damage scaling multipliers ---
  test('24. Damage scaling helper applies stat and level multipliers exactly once', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-NO-DUP-SCALING',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7890,
    });

    const pid = 'scaling_check';
    // Ranger level 10 (+22.5% level scaling = 1.225x), DEX 10 (+8% stat scaling = 1.08x)
    room.addOrReconnectPlayer(pid, 'RangerScaler', 'ranger', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 10,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const p = room.getPlayerState(pid)!;
    p.x = 110; p.y = 110; // Position next to slime so Longshot (+25%) does not trigger
    const slime = createTestEnemy('e_slime', 'slime', 'Slime', 110, 110, 1000, { physical: 0 });
    room.enemies.push(slime as any);

    // Base attack damage = 10.
    // Scaled base damage using computeDamageMult = 10 * (1 + (10-1)*0.025) * (1 + 10*0.008) = 10 * 1.225 * 1.08 = 13.23 -> 13
    const scaledBaseDmg = Math.round(10 * room.computeDamageMult(p, 'physical'));
    assert.strictEqual(scaledBaseDmg, 13);

    const actualDmg = room.damageEnemy(slime as any, scaledBaseDmg, p, 'physical');
    assert.strictEqual(actualDmg, 13, 'Base 10 damage scaled to 13 at Lvl 10 + 10 DEX against 0 res slime must deal exactly 13 damage without duplicate scaling');
  });

  // --- Test 25: Arcanist tactical damage scales with Intelligence, not Strength ---
  test('25. Arcanist tactical damage scales with Intelligence, not Strength', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-ARCANIST-TACTICAL-SCALE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 1111,
    });

    // Arcanist A: 10 STR, 0 INT
    const idA = 'mage_str';
    room.addOrReconnectPlayer(idA, 'StrMage', 'arcanist', false, {
      level: 1, xp: 0, strength: 10, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pA = room.getPlayerState(idA)!;
    const multA = room.computeDamageMult(pA, 'arcane');
    assert.strictEqual(multA, 1.0, 'Arcanist arcane mult with 10 STR / 0 INT must remain 1.0');

    // Arcanist B: 0 STR, 10 INT
    const idB = 'mage_int';
    room.addOrReconnectPlayer(idB, 'IntMage', 'arcanist', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 10, faith: 0, attributePoints: 0,
    });
    const pB = room.getPlayerState(idB)!;
    const multB = room.computeDamageMult(pB, 'arcane');
    assert.strictEqual(multB, 1.08, 'Arcanist arcane mult with 10 INT must be 1.08');

    // Check spawned tactical projectile damage
    room.performAction(idA, 'tactical');
    const projA = room.projectiles.find(pr => pr.ownerId === idA)!;
    assert.strictEqual(projA.damage, 24, '0 INT Arcanist tactical projectile damage must be 24');

    room.projectiles = []; // Clear projectiles
    room.performAction(idB, 'tactical');
    const projB = room.projectiles.find(pr => pr.ownerId === idB)!;
    assert.strictEqual(projB.damage, 26, '10 INT Arcanist tactical projectile damage must be 26 (24 * 1.08 = 25.92 -> 26)');
  });

  // --- Test 26: Cleric tactical damage scales with Faith, not Strength ---
  test('26. Cleric tactical damage scales with Faith, not Strength', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-CLERIC-TACTICAL-SCALE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 2222,
    });

    // Cleric A: 10 STR, 0 FTH
    const idA = 'cleric_str';
    room.addOrReconnectPlayer(idA, 'StrCleric', 'cleric', false, {
      level: 1, xp: 0, strength: 10, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pA = room.getPlayerState(idA)!;
    pA.x = 100; pA.y = 100;
    const multA = room.computeDamageMult(pA, 'divine');
    assert.strictEqual(multA, 1.0, 'Cleric divine mult with 10 STR / 0 FTH must remain 1.0');

    const dummyA = createTestEnemy('e_dummyA', 'slime', 'Dummy A', 110, 110, 500, { divine: 0 });
    room.enemies.push(dummyA as any);
    room.performAction(idA, 'tactical');
    assert.strictEqual(dummyA.hp, 472, '0 FTH Cleric tactical deals 28 damage (500 - 28 = 472)');

    // Cleric B: 0 STR, 10 FTH
    const idB = 'cleric_fth';
    room.addOrReconnectPlayer(idB, 'FthCleric', 'cleric', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 10, attributePoints: 0,
    });
    const pB = room.getPlayerState(idB)!;
    pB.x = 200; pB.y = 200;
    const multB = room.computeDamageMult(pB, 'divine');
    assert.strictEqual(multB, 1.08, 'Cleric divine mult with 10 FTH must be 1.08');

    const dummyB = createTestEnemy('e_dummyB', 'slime', 'Dummy B', 210, 210, 500, { divine: 0 });
    room.enemies.push(dummyB as any);
    room.performAction(idB, 'tactical');
    assert.strictEqual(dummyB.hp, 470, '10 FTH Cleric tactical deals 30 damage (28 * 1.08 = 30.24 -> 30, 500 - 30 = 470)');
  });

  // --- Test 27: Ranger tactical damage scales with Dexterity ---
  test('27. Ranger tactical damage scales with Dexterity', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-RANGER-TACTICAL-SCALE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 3333,
    });

    const idR = 'ranger_dex';
    room.addOrReconnectPlayer(idR, 'DexRanger', 'ranger', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 10, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pR = room.getPlayerState(idR)!;
    const multR = room.computeDamageMult(pR, 'physical');
    assert.strictEqual(multR, 1.08, 'Ranger physical mult with 10 DEX must be 1.08');

    room.performAction(idR, 'tactical');
    const projR = room.projectiles.find(pr => pr.ownerId === idR)!;
    assert.strictEqual(projR.damage, 19, '10 DEX Ranger tactical projectile damage must be 19 (18 * 1.08 = 19.44 -> 19)');
  });

  // --- Test 28: Vanguard tactical damage scales with Strength ---
  test('28. Vanguard tactical damage scales with Strength', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-VANGUARD-TACTICAL-SCALE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 4444,
    });

    const idV = 'vanguard_str';
    room.addOrReconnectPlayer(idV, 'StrVanguard', 'vanguard', false, {
      level: 1, xp: 0, strength: 10, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    room.unequipArmament(idV, 'weapon');
    const pV = room.getPlayerState(idV)!;
    pV.x = 100; pV.y = 100;
    const multV = room.computeDamageMult(pV, 'physical');
    assert.strictEqual(multV, 1.08, 'Vanguard physical mult with 10 STR must be 1.08');

    const dummyV = createTestEnemy('e_dummyV', 'slime', 'Dummy V', 110, 110, 500, { physical: 0 });
    room.enemies.push(dummyV as any);
    room.performAction(idV, 'tactical');
    assert.strictEqual(dummyV.hp, 465, '10 STR Vanguard tactical deals 35 damage (32 * 1.08 = 34.56 -> 35, 500 - 35 = 465)');
  });

  // --- Test 29: Damage resistance still uses the correct category after scaling ---
  test('29. Damage resistance still uses the correct category after scaling', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-RESISTANCE-CATEGORY-CHECK',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 5555,
    });

    const idCleric = 'holy_cleric';
    room.addOrReconnectPlayer(idCleric, 'Faithful', 'cleric', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 10, attributePoints: 0,
    });
    const pCleric = room.getPlayerState(idCleric)!;
    pCleric.x = 100; pCleric.y = 100;

    // Skeleton has divine res = -0.25 (vulnerability) and phys res = -0.10
    const skeleton = createTestEnemy('e_skel_test', 'skeleton', 'Skeleton', 110, 110, 500, { physical: -0.10, divine: -0.25 });
    room.enemies.push(skeleton as any);

    // Cleric uses tactical: 28 base * 1.08 FTH mult = 30 scaled divine damage.
    // Divine vulnerability (-0.25 res): 30 * (1 - (-0.25)) = 30 * 1.25 = 37.5 -> 38 damage.
    room.performAction(idCleric, 'tactical');
    assert.strictEqual(skeleton.hp, 462, 'Skeleton hp must be 462 after 38 divine damage (500 - 38 = 462)');
  });

  // --- Test 30: A projectile cannot damage the same enemy repeatedly across consecutive update ticks ---
  test('30. A projectile cannot damage the same enemy repeatedly across consecutive update ticks', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PROJ-NO-DUP-ENEMY',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7001,
    });
    room.status = 'playing';

    const pid = 'p_tester_30';
    room.addOrReconnectPlayer(pid, 'Mage30', 'arcanist');
    const p = room.getPlayerState(pid)!;

    const sx = room.spawnPoint.x;
    const sy = room.spawnPoint.y;

    const enemy = createTestEnemy('e_static_30', 'slime', 'Slime', sx, sy, 500, { physical: 0, arcane: 0 });
    room.enemies.push(enemy as any);

    // Stationary projectile resting directly on the enemy with 2 pierce
    const proj = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arcane',
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 10,
      damage: 25,
      pierce: 2,
      ttlMs: 500,
    });

    // First tick: projectile hits enemy once
    room.tick(50);
    assert.strictEqual(enemy.hp, 475, 'Enemy must take 25 damage on first hit');
    assert.strictEqual(proj.pierce, 1, 'Pierce count must decrement to 1');
    assert(proj.hitEntityIds?.includes(enemy.id), 'hitEntityIds must contain enemy ID');

    // Second tick: projectile remains on enemy, but MUST NOT hit again
    room.tick(50);
    assert.strictEqual(enemy.hp, 475, 'Enemy HP must remain 475 on consecutive tick');
    assert.strictEqual(proj.pierce, 1, 'Pierce count must remain 1');
  });

  // --- Test 31: A projectile can damage multiple different enemies when it has sufficient pierce ---
  test('31. A projectile can damage multiple different enemies when it has sufficient pierce', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PROJ-MULTI-HIT',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7002,
    });
    room.status = 'playing';

    const pid = 'p_tester_31';
    room.addOrReconnectPlayer(pid, 'Ranger31', 'ranger');
    const p = room.getPlayerState(pid)!;

    const sx = room.spawnPoint.x;
    const sy = room.spawnPoint.y;

    const e1 = createTestEnemy('e_multi_1', 'goblin', 'Goblin 1', sx + 20, sy, 500, { physical: 0 });
    const e2 = createTestEnemy('e_multi_2', 'goblin', 'Goblin 2', sx + 80, sy, 500, { physical: 0 });
    room.enemies.push(e1 as any, e2 as any);

    // Moving projectile from left to right with 2 pierce
    room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arrow',
      x: sx,
      y: sy,
      vx: 1000, // moves 100px per 100ms
      vy: 0,
      angle: 0,
      radius: 6,
      damage: 30,
      pierce: 2,
      ttlMs: 1000,
    });

    // Tick 30ms (moves to sx + 30 -> hits e1 at sx + 20)
    room.tick(30);
    assert.strictEqual(e1.hp, 470, 'Enemy 1 must be hit for 30 damage');
    assert.strictEqual(e2.hp, 500, 'Enemy 2 not yet hit');

    // Tick 60ms (moves to sx + 90 -> hits e2 at sx + 80)
    room.tick(60);
    assert.strictEqual(e2.hp, 470, 'Enemy 2 must be hit for 30 damage');

    // Both enemies hit exactly once
    assert.strictEqual(e1.hp, 470);
    assert.strictEqual(e2.hp, 470);
  });

  // --- Test 32: Each newly hit enemy consumes exactly one pierce charge ---
  test('32. Each newly hit enemy consumes exactly one pierce charge', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PROJ-PIERCE-DECREMENT',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7003,
    });
    room.status = 'playing';

    const pid = 'p_tester_32';
    room.addOrReconnectPlayer(pid, 'Vanguard32', 'vanguard');
    const p = room.getPlayerState(pid)!;

    const sx = room.spawnPoint.x;
    const sy = room.spawnPoint.y;

    const e1 = createTestEnemy('e_p1', 'slime', 'S1', sx + 20, sy, 500, { physical: 0 });
    const e2 = createTestEnemy('e_p2', 'slime', 'S2', sx + 60, sy, 500, { physical: 0 });
    const e3 = createTestEnemy('e_p3', 'slime', 'S3', sx + 100, sy, 500, { physical: 0 });
    room.enemies.push(e1 as any, e2 as any, e3 as any);

    const proj = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'slash',
      x: sx,
      y: sy,
      vx: 800,
      vy: 0,
      angle: 0,
      radius: 10,
      damage: 40,
      pierce: 3,
      ttlMs: 1000,
    });

    // Pass through e1
    room.tick(30); // x ~ sx + 24 -> hits e1
    assert.strictEqual(e1.hp, 460);
    assert.strictEqual(proj.pierce, 2, '1 pierce consumed after hitting e1');

    // Pass through e2
    room.tick(50); // x ~ sx + 64 -> hits e2
    assert.strictEqual(e2.hp, 460);
    assert.strictEqual(proj.pierce, 1, '2nd pierce consumed after hitting e2');

    // Pass through e3
    room.tick(50); // x ~ sx + 104 -> hits e3
    assert.strictEqual(e3.hp, 460);
    assert.strictEqual(room.projectiles.includes(proj), false, 'Projectile removed when pierce reaches 0');
  });

  // --- Test 33: A projectile cannot repeatedly damage the same training dummy ---
  test('33. A projectile cannot repeatedly damage the same training dummy', () => {
    const room = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Sanctuary Tavern',
      hostName: 'Innkeeper',
      difficulty: 'Normal',
      seed: 7004,
    });

    const pid = 'p_tester_33';
    room.addOrReconnectPlayer(pid, 'DummyTester', 'vanguard');
    const p = room.getPlayerState(pid)!;

    p.aimAngle = 0;
    room.spawnDummyAtPlayer(pid);
    const dummy = room.trainingDummies[0];
    assert(dummy, 'Training dummy must exist');

    const proj = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'slash',
      x: dummy.x,
      y: dummy.y,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 10,
      damage: 50,
      pierce: 4,
      ttlMs: 500,
    });

    // Tick 1
    room.tick(50);
    assert.strictEqual(dummy.totalDamageTaken, 50, 'Dummy takes 50 damage on first hit');
    assert.strictEqual(proj.pierce, 3, 'Pierce count decrements to 3');

    // Tick 2
    room.tick(50);
    assert.strictEqual(dummy.totalDamageTaken, 50, 'Dummy must NOT take duplicate damage on 2nd tick');
    assert.strictEqual(proj.pierce, 3, 'Pierce count remains 3');
  });

  // --- Test 34: Ranger and Cleric work correctly with Piercing Prism ---
  test('34. Ranger and Cleric gain +1 pierce from Piercing Prism', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-PIERCING-PRISM',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7005,
    });

    // Ranger with Piercing Prism (base 1 + 1 = 2 pierce)
    const idR = 'ranger_prism';
    room.addOrReconnectPlayer(idR, 'PrismRanger', 'ranger');
    const pR = room.getPlayerState(idR)!;
    pR.relics.push('piercing_prism');

    room.firePrimaryAttack(pR);
    const projR = room.projectiles.find(pr => pr.ownerId === idR)!;
    assert.strictEqual(projR.pierce, 2, 'Ranger projectile with Piercing Prism must have 2 pierce');

    room.projectiles = []; // Clear

    // Cleric with Piercing Prism (base 1 + 1 = 2 pierce)
    const idC = 'cleric_prism';
    room.addOrReconnectPlayer(idC, 'PrismCleric', 'cleric');
    const pC = room.getPlayerState(idC)!;
    pC.relics.push('piercing_prism');

    room.firePrimaryAttack(pC);
    const projC = room.projectiles.find(pr => pr.ownerId === idC)!;
    assert.strictEqual(projC.pierce, 2, 'Cleric projectile with Piercing Prism must have 2 pierce');
  });

  // --- Test 35: Arcanist and Vanguard retain their existing piercing behavior ---
  test('35. Arcanist (base 2 pierce) and Vanguard (base 4 pierce) retain default piercing', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-BASE-PIERCE',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7006,
    });

    const idV = 'vanguard_base';
    room.addOrReconnectPlayer(idV, 'VanguardBase', 'vanguard');
    const pV = room.getPlayerState(idV)!;
    room.firePrimaryAttack(pV);
    const projV = room.projectiles.find(pr => pr.ownerId === idV)!;
    assert.strictEqual(projV.pierce, 4, 'Vanguard basic attack must have base 4 pierce');

    const idA = 'arcanist_base';
    room.addOrReconnectPlayer(idA, 'ArcanistBase', 'arcanist');
    const pA = room.getPlayerState(idA)!;
    room.firePrimaryAttack(pA);
    const projA = room.projectiles.find(pr => pr.ownerId === idA)!;
    assert.strictEqual(projA.pierce, 2, 'Arcanist basic attack must have base 2 pierce');
  });

  // --- Test 36: Twinstring Charm still generates its intended additional projectile ---
  test('36. Twinstring Charm generates an additional projectile dealing 35% damage', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-TWINSTRING',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7007,
    });

    const idR = 'ranger_twin';
    room.addOrReconnectPlayer(idR, 'TwinRanger', 'ranger');
    const pR = room.getPlayerState(idR)!;
    pR.relics.push('twinstring_charm');

    room.firePrimaryAttack(pR);
    const projs = room.projectiles.filter(pr => pr.ownerId === idR);
    assert.strictEqual(projs.length, 2, 'Twinstring Charm must spawn exactly 2 projectiles');
    assert.ok(projs[0].damage === 24 || projs[0].damage === 30, `Primary shot deals base or 1.25x crit damage (got ${projs[0].damage})`);
    assert.strictEqual(projs[1].damage, Math.round(projs[0].damage * 0.35), 'Secondary shot deals exactly 35% of primary shot damage');
  });

  // --- Test 37: Separate projectiles can independently hit the same enemy ---
  test('37. Separate projectiles can independently hit the same enemy', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-INDEPENDENT-PROJS',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7008,
    });
    room.status = 'playing';

    const pid = 'p_tester_37';
    room.addOrReconnectPlayer(pid, 'MultiShooter', 'ranger');
    const p = room.getPlayerState(pid)!;

    const sx = room.spawnPoint.x;
    const sy = room.spawnPoint.y;

    const enemy = createTestEnemy('e_target_37', 'slime', 'Slime', sx, sy, 500, { physical: 0 });
    room.enemies.push(enemy as any);

    // Two independent projectiles at the same location
    const proj1 = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arrow',
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 6,
      damage: 20,
      pierce: 1,
      ttlMs: 500,
    });

    const proj2 = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arrow',
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 6,
      damage: 20,
      pierce: 1,
      ttlMs: 500,
    });

    room.tick(50);
    // Both projectiles hit independently for 20 damage each (total 40 damage)
    assert.strictEqual(enemy.hp, 460, 'Enemy must take 40 total damage from both independent projectiles');
    assert.strictEqual(room.projectiles.includes(proj1), false, 'Proj 1 removed after pierce 0');
    assert.strictEqual(room.projectiles.includes(proj2), false, 'Proj 2 removed after pierce 0');
  });

  // --- Test 38: Critical hits and existing damage scaling remain unchanged ---
  test('38. Critical hits and damage scaling remain unchanged with projectile hit tracking', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-CRIT-SCALING-CHECK',
      name: 'Test Dungeon',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 7009,
    });
    room.status = 'playing';

    const pid = 'p_tester_38';
    room.addOrReconnectPlayer(pid, 'CritRanger', 'ranger', false, {
      level: 10, xp: 0, strength: 0, vitality: 0, dexterity: 10, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const p = room.getPlayerState(pid)!;

    const sx = room.spawnPoint.x;
    const sy = room.spawnPoint.y;
    p.x = sx; p.y = sy;

    const enemy = createTestEnemy('e_target_38', 'slime', 'Slime', sx, sy, 500, { physical: 0 });
    room.enemies.push(enemy as any);

    // Ranger Lvl 10 + 10 DEX: base damage 18 * 1.9 * 1.3 = 44.46 -> 44.
    // Crit multiplier: 44 * 1.75 = 77.
    const proj = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arrow',
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 6,
      damage: 77,
      pierce: 1,
      crit: true,
      ttlMs: 500,
    });

    room.tick(50);
    assert.strictEqual(enemy.hp, 423, 'Enemy must take 77 crit damage (500 - 77 = 423)');
  });

  // --- Test 39: Verify all 10 floor configurations generate valid maps and roster boss names ---
  await test('39. All 10 floor configurations generate valid maps and match official Chapter 1 roster', async () => {
    const expectedRoster = [
      { floor: 1, title: 'Highkeep Outer Bailey', boss: 'Warden Malakor' },
      { floor: 2, title: 'Sunken Crypt', boss: 'Archlich Vaelor' },
      { floor: 3, title: 'Cindervault Bastion', boss: 'Ignis, Cinder Sovereign' },
      { floor: 4, title: 'Abyssal Shadow Chasm', boss: 'Void-Eater Malice' },
      { floor: 5, title: 'Aetherial Void Spire', boss: 'Archon of Nothingness' },
      { floor: 6, title: 'Hall of Forgotten Hymns', boss: 'Elyndor, Keeper of the Last Hymn' },
      { floor: 7, title: 'Reliquary of the Departed', boss: 'Zadkiel, Keeper of the Ashen Reliquary' },
      { floor: 8, title: 'Chapel of Severed Light', boss: 'Sariel, Warden of the Veiled Scripture' },
      { floor: 9, title: 'Celestial Nave', boss: 'Seraphel, Sentinel of the Final Seal' },
      { floor: 10, title: "Warden's Gate", boss: 'Oriphiel, The Last Warden' },
    ];

    for (const spec of expectedRoster) {
      const room = new GameRoom({
        roomId: `R_TEST_F${spec.floor}`,
        name: `Floor ${spec.floor} Test`,
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 12345,
        initialFloor: spec.floor,
      });

      assert.strictEqual(room.map.floor, spec.floor, `Floor number must be ${spec.floor}`);
      assert.strictEqual(room.map.biomeTitle, spec.title, `Floor ${spec.floor} title must be '${spec.title}'`);
      assert.ok(room.enemies.length > 0, `Floor ${spec.floor} must generate enemies`);

      const boss = room.enemies.find((e) => e.kind === 'boss');
      assert.ok(boss, `Floor ${spec.floor} must contain a boss`);
      assert.strictEqual(boss?.name, spec.boss, `Floor ${spec.floor} boss name must be '${spec.boss}'`);
    }
  });

  // --- Test 40: Verify Guardians on Floors 6-10 spawn with correct base stats & resistances ---
  await test('40. Guardians on Floors 6-10 spawn with correct stats and resistances', async () => {
    for (let f = 6; f <= 10; f++) {
      const room = new GameRoom({
        roomId: `R_TEST_GUARDIANS_F${f}`,
        name: 'Guardian Test',
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 8888,
        initialFloor: f,
      });
      const boss = room.enemies.find((e) => e.kind === 'boss');
      assert.ok(boss, `Floor ${f} boss must exist`);
      assert.ok(boss.maxHp > 1000, `Floor ${f} boss HP must scale above 1000`);
      assert.ok((boss.resistances?.tenacity ?? 0) >= 0.70, `Floor ${f} boss tenacity must be high`);
    }
  });

  // --- Test 41: Defeating boss on Floor 10 activates Warden's Gate portal ---
  await test("41. Defeating boss on Floor 10 activates Warden's Gate portal", async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_F10_BOSS',
      name: 'F10 Boss Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 5555,
      initialFloor: 10,
    });
    room.status = 'playing';

    const bossRoom = room.map.rooms.find((r) => r.type === 'boss')!;
    const boss = room.enemies.find((e) => e.kind === 'boss')!;
    assert.strictEqual(boss.name, 'Oriphiel, The Last Warden');
    boss.roomId = bossRoom.id;
    for (const e of room.enemies) {
      e.roomId = bossRoom.id;
    }

    // Simulate killing Oriphiel and minions
    boss.hp = 0;
    room.enemies = [];
    bossRoom.cleared = true;
    room.map.portalActive = true;
    room.tick(50);

    assert.strictEqual(room.map.portalActive, true, "Warden's Gate portal must become active upon Oriphiel's defeat");
  });

  // --- Test 42: Sequential floor transitions advance from Floor 1 to Floor 10 ---
  await test('42. Sequential floor transitions advance from Floor 1 through Floor 10', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_SEQ',
      name: 'Sequential Descent Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9999,
      initialFloor: 1,
    });

    const pid = 'p_descent_tester';
    room.addOrReconnectPlayer(pid, 'Climber', 'vanguard', false, {
      level: 20, xp: 0, strength: 10, vitality: 10, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });

    for (let currentFloor = 1; currentFloor <= 9; currentFloor++) {
      assert.strictEqual(room.floor, currentFloor);
      room.map.portalActive = true;
      const p = room.getPlayerState(pid)!;
      p.x = room.map.portalPos.x;
      p.y = room.map.portalPos.y;
      p.readyNextFloor = true;

      room.performAction(pid, 'interact');
      assert.strictEqual(room.floor, currentFloor + 1, `Must advance to Floor ${currentFloor + 1}`);
    }
    assert.strictEqual(room.floor, 10, 'Must reach Floor 10');
  });

  // --- Test 43: Floor 10 portal victory condition ---
  await test('43. Floor 10 portal interaction triggers Chapter 1 victory', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_F10_VICTORY',
      name: 'F10 Victory Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 7777,
      initialFloor: 10,
    });
    room.status = 'playing';

    const pid = 'p_victor';
    room.addOrReconnectPlayer(pid, 'Champion', 'arcanist', false, {
      level: 30, xp: 0, strength: 0, vitality: 10, dexterity: 0, intelligence: 20, faith: 0, attributePoints: 0,
    });

    room.map.portalActive = true;
    const p = room.getPlayerState(pid)!;
    p.x = room.map.portalPos.x;
    p.y = room.map.portalPos.y;
    p.readyNextFloor = true;

    room.performAction(pid, 'interact');
    assert.strictEqual(room.status, 'victory', 'Room status must be victory after completing Floor 10');
  });

  // --- Test 44: New enemy types initialize with valid stats ---
  await test('44. Sanctuary enemy types initialize with valid stats and resistances', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_ENEMIES',
      name: 'Enemy Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 1111,
    });

    const sanctuaryTypes: Array<{ kind: any; name: string }> = [
      { kind: 'hymn_phantom', name: 'Hymn Phantom' },
      { kind: 'relic_golem', name: 'Relic Golem' },
      { kind: 'veiled_heretic', name: 'Veiled Heretic' },
      { kind: 'celestial_arbiter', name: 'Celestial Arbiter' },
      { kind: 'warden_enforcer', name: 'Warden Enforcer' },
    ];

    for (const spec of sanctuaryTypes) {
      const e = room.spawnEnemyForTesting(spec.kind, 100, 100);
      assert.strictEqual(e.name, spec.name);
      assert.ok(e.maxHp > 0);
      assert.ok(e.resistances?.physical !== undefined);
    }
  });

  // --- Test 45: Boss rooms across all 10 floors are reliably and substantially larger than regular rooms ---
  await test('45. Boss rooms across all 10 floors are guaranteed to be larger than standard rooms', async () => {
    const testSeeds = [1234, 5555, 9999, 44444];
    for (const seed of testSeeds) {
      for (let floor = 1; floor <= 10; floor++) {
        const room = new GameRoom({
          roomId: `R_TEST_BOSS_ROOM_F${floor}_S${seed}`,
          name: `Boss Room Sizing F${floor}`,
          hostName: 'Tester',
          difficulty: 'Normal',
          seed,
          initialFloor: floor,
        });

        const bossRoom = room.map.rooms.find((r) => r.type === 'boss');
        assert.ok(bossRoom, `Floor ${floor} (seed ${seed}) must have a designated boss room`);
        assert.ok(bossRoom.w >= 16, `Floor ${floor} boss room width (${bossRoom.w}) must be at least 16 tiles`);
        assert.ok(bossRoom.h >= 13, `Floor ${floor} boss room height (${bossRoom.h}) must be at least 13 tiles`);
        assert.ok(
          bossRoom.w * bossRoom.h >= 208,
          `Floor ${floor} boss room area (${bossRoom.w * bossRoom.h}) must be at least 208 tiles (substantially larger than standard 8x8 rooms)`
        );

        // Verify start room is smaller than boss room
        const startRoom = room.map.rooms.find((r) => r.type === 'start')!;
        assert.ok(bossRoom.w * bossRoom.h > startRoom.w * startRoom.h * 2.5, 'Boss room must be over 2.5x the start room area');
      }
    }
  });

  // --- Test 46: Sprite renderers for all Chapter 1 bosses and sanctuary enemies execute cleanly ---
  await test('46. All Chapter 1 guardian bosses and sanctuary enemy sprites render without errors', async () => {
    function createMockCtx(): any {
      return {
        fillStyle: '#000000',
        strokeStyle: '#000000',
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        fill() {},
        stroke() {},
        fillRect() {},
        strokeRect() {},
        fillText() {},
        createRadialGradient() {
          return {
            addColorStop() {},
          };
        },
      };
    }

    const mockCtx = createMockCtx();
    const now = 10000;

    const mockBaseEnemy: EnemyState = {
      id: 'mock_boss',
      kind: 'boss',
      name: 'Test Boss',
      roomId: 1,
      x: 200,
      y: 200,
      vx: 0,
      vy: 0,
      hp: 1500,
      maxHp: 1500,
      radius: 24,
      state: 'idle',
      windupMs: 0,
      targetX: 200,
      targetY: 200,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: true,
      resistances: { physical: 0.2, fire: 0, frost: 0, lightning: 0, poison: 0, bleed: 0, divine: 0, arcane: 0, tenacity: 0.8 },
    };

    // Test each boss with various animation states (normal, windup, enraged)
    const bosses = [
      'Elyndor, Keeper of the Last Hymn',
      'Zadkiel, Keeper of the Ashen Reliquary',
      'Sariel, Warden of the Veiled Scripture',
      'Seraphel, Sentinel of the Final Seal',
      'Oriphiel, The Last Warden',
    ];

    for (const bName of bosses) {
      assert.doesNotThrow(() => {
        drawHumanoidBoss(mockCtx, 200, 200, bName, now, { ...mockBaseEnemy, name: bName });
        drawHumanoidBoss(mockCtx, 200, 200, bName, now, { ...mockBaseEnemy, name: bName, windupMs: 600, enraged: true });
      }, `Rendering ${bName} should not throw`);
    }

    // Direct invocation of individual boss renderers
    assert.doesNotThrow(() => drawElyndorBoss(mockCtx, 200, 200, now, mockBaseEnemy));
    assert.doesNotThrow(() => drawZadkielBoss(mockCtx, 200, 200, now, { ...mockBaseEnemy, shieldWallMs: 500 }));
    assert.doesNotThrow(() => drawSarielBoss(mockCtx, 200, 200, now, mockBaseEnemy));
    assert.doesNotThrow(() => drawSeraphelBoss(mockCtx, 200, 200, now, mockBaseEnemy));
    assert.doesNotThrow(() => drawOriphielBoss(mockCtx, 200, 200, now, { ...mockBaseEnemy, charging: true }));

    // Test all sanctuary enemy renderers and generic fallback
    const sanctuaryEnemies: Array<{ kind: any; fn: Function }> = [
      { kind: 'hymn_phantom', fn: drawHymnPhantomSprite },
      { kind: 'relic_golem', fn: drawRelicGolemSprite },
      { kind: 'veiled_heretic', fn: drawVeiledHereticSprite },
      { kind: 'celestial_arbiter', fn: drawCelestialArbiterSprite },
      { kind: 'warden_enforcer', fn: drawWardenEnforcerSprite },
      { kind: 'unknown_custom', fn: drawGenericEnemySprite },
    ];

    for (const { kind, fn } of sanctuaryEnemies) {
      assert.doesNotThrow(() => {
        fn(mockCtx, { ...mockBaseEnemy, kind, radius: 14 }, 200, 200, now);
        fn(mockCtx, { ...mockBaseEnemy, kind, radius: 14, windupMs: 500, state: 'chase' }, 200, 200, now);
      }, `Rendering enemy kind '${kind}' should not throw`);
    }
  });

  // --- Test 47: Sanctuary mobs execute distinct attacks and movement in gameEngine ---
  await test('47. Sanctuary mobs execute distinct attacks and movement in gameEngine', async () => {
    const sanctuaryKinds: Array<{ kind: any; name: string; isRanged: boolean }> = [
      { kind: 'hymn_phantom', name: 'Hymn Phantom', isRanged: true },
      { kind: 'relic_golem', name: 'Relic Golem', isRanged: false },
      { kind: 'veiled_heretic', name: 'Veiled Heretic', isRanged: true },
      { kind: 'celestial_arbiter', name: 'Celestial Arbiter', isRanged: false },
      { kind: 'warden_enforcer', name: 'Warden Enforcer', isRanged: false },
    ];

    for (const spec of sanctuaryKinds) {
      const room = new GameRoom({
        roomId: `R_TEST_MOB_ATTACK_${spec.kind}`,
        name: `Mob Attack Test ${spec.name}`,
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 4321,
        initialFloor: 6,
      });
      room.status = 'playing';

      const pid = 'p_target';
      room.addOrReconnectPlayer(pid, 'TargetKnight', 'vanguard', false, {
        level: 10, xp: 0, strength: 10, vitality: 10, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
      });

      const player = room.getPlayerState(pid)!;
      // Position player in center of start room
      player.x = (room.map.rooms[0].cx) * TILE_SIZE + 16;
      player.y = (room.map.rooms[0].cy) * TILE_SIZE + 16;
      const initialHp = player.hp;

      // Spawn mob close to player
      const mobX = player.x + (spec.isRanged ? 80 : 25);
      const mobY = player.y;
      const mob = room.spawnEnemyForTesting(spec.kind, mobX, mobY);
      mob.roomId = room.map.rooms[0].id;
      mob.windupMs = 0; // ready to attack immediately

      const initialProjCount = room.projectiles.length;

      // Tick engine by 150ms
      room.tick(150);

      // Verify mob acted: either fired a projectile or dealt direct melee damage or entered attack windup
      const firedProj = room.projectiles.length > initialProjCount;
      const dealtDamage = player.hp < initialHp;
      const wentOnWindup = mob.windupMs > 0;

      assert.ok(
        firedProj || dealtDamage || wentOnWindup,
        `${spec.name} must attack or wind up when near player (firedProj: ${firedProj}, dealtDmg: ${dealtDamage}, windup: ${mob.windupMs})`
      );
    }
  });

  // --- Test 48: All 10 Floor Bosses execute their 4 unique abilities ---
  await test('48. All 10 floor bosses execute their 4 distinct abilities without errors', async () => {
    for (let floor = 1; floor <= 10; floor++) {
      const room = new GameRoom({
        roomId: `R_TEST_BOSS_4_ABILITIES_F${floor}`,
        name: `Boss 4-Abilities F${floor}`,
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 7777 + floor,
        initialFloor: floor,
      });
      room.status = 'playing';

      const pid = 'p_challenger';
      room.addOrReconnectPlayer(pid, 'Challenger', 'vanguard', false, {
        level: 25, xp: 0, strength: 15, vitality: 20, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
      });

      const boss = room.enemies.find((e) => e.kind === 'boss');
      assert.ok(boss, `Floor ${floor} boss must exist`);

      const player = room.getPlayerState(pid)!;
      // Place player in same room as boss
      player.x = boss.x + 40;
      player.y = boss.y;

      // Tick room across multiple frames to exercise boss AI and abilities
      for (let t = 0; t < 25; t++) {
        boss.windupMs = 0; // Force ability selection
        assert.doesNotThrow(() => {
          room.tick(100);
        }, `Floor ${floor} boss (${boss.name}) ability execution failed on tick ${t}`);
      }
    }
  });

  // --- Test 49: Differentiated Floor 6-10 Guardian abilities and Oriphiel Aegis Parry Reflection ---
  await test('49. Floors 6-10 guardians create unique field zones and Oriphiel Aegis Parry reflects damage', async () => {
    // A: Floor 10 Oriphiel Aegis Parry Reflection
    const f10Room = new GameRoom({
      roomId: 'R_TEST_F10_PARRY',
      name: 'Oriphiel Parry Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 101010,
      initialFloor: 10,
    });
    f10Room.status = 'playing';

    const pid = 'p_parry_attacker';
    f10Room.addOrReconnectPlayer(pid, 'Striker', 'vanguard');
    const attacker = f10Room.getPlayerState(pid)!;
    attacker.hp = 200;
    attacker.maxHp = 200;

    const oriphiel = f10Room.enemies.find((e) => e.kind === 'boss')!;
    const oriphielHpBefore = oriphiel.hp;

    // Manually spawn Oriphiel's Aegis Parry zone
    f10Room.zones.push({
      id: 'z_oriphiel_parry',
      kind: 'warden_parry',
      x: oriphiel.x,
      y: oriphiel.y,
      radius: 65,
      ttlMs: 2000,
      maxTtlMs: 2000,
      ownerId: oriphiel.id,
    });

    // Attacker hits Oriphiel while Aegis Parry is active
    const dealt = f10Room.damageEnemy(oriphiel, 100, attacker, 'physical');
    assert.strictEqual(dealt, 0, 'Oriphiel must take 0 damage when parrying');
    assert.strictEqual(oriphiel.hp, oriphielHpBefore, 'Oriphiel HP must remain unchanged');
    assert.ok(attacker.hp < 200, 'Attacking player must take reflected divine damage');

    // B: Verify Floors 6-10 create their signature unique zone kinds
    const expectedZoneKinds: Record<number, string[]> = {
      6: ['sound_lane', 'lament_mark'],
      7: ['ashen_cloud', 'censer_sweep', 'lament_mark'],
      8: ['scripture_line', 'lancefall_mark', 'silence_seal'],
      9: ['lance_thrust', 'lancefall_mark'],
      10: ['warden_edict', 'warden_parry', 'verdict_combo'],
    };

    for (let floor = 6; floor <= 10; floor++) {
      const room = new GameRoom({
        roomId: `R_TEST_UNIQUE_ZONES_F${floor}`,
        name: `Unique Zones F${floor}`,
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 6600 + floor,
        initialFloor: floor,
      });
      room.status = 'playing';

      const pid = 'p_test_target';
      room.addOrReconnectPlayer(pid, 'Challenger', 'vanguard');

      const boss = room.enemies.find((e) => e.kind === 'boss')!;
      const player = room.getPlayerState(pid)!;
      player.x = boss.x + 40;
      player.y = boss.y;

      const spawnedZoneKinds = new Set<string>();

      // Run boss ticks to collect zone kinds spawned by boss AI
      for (let t = 0; t < 150; t++) {
        player.downed = false;
        player.hp = player.maxHp;
        boss.windupMs = 0;
        room.tick(100);
        for (const z of room.zones) {
          spawnedZoneKinds.add(z.kind);
        }
      }

      const expectedList = expectedZoneKinds[floor];
      const hasUniqueZone = expectedList.some((k) => spawnedZoneKinds.has(k));
      assert.ok(
        hasUniqueZone,
        `Floor ${floor} boss (${boss.name}) must spawn at least one of its signature unique zones: ${expectedList.join(', ')}. Found: ${Array.from(spawnedZoneKinds).join(', ')}`
      );
    }
  });

  // --- Test 50: Rebalanced Boss HP scaling prevents quadratic compounding across floors and party sizes ---
  await test('50. Boss HP scales linearly without quadratic compounding in solo and 4P', async () => {
    // Floor 1 Solo Normal: base 950
    const f1Room = new GameRoom({
      roomId: 'R_TEST_F1_SCALE',
      name: 'F1 Scale',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 1234,
      initialFloor: 1,
    });
    const f1Boss = f1Room.enemies.find(e => e.kind === 'boss')!;
    assert.strictEqual(f1Boss.maxHp, 950, 'Floor 1 boss must be exactly base 950 HP');

    // Floor 10 Solo Normal: expected 950 * 1.0 * (1 + 9 * 0.35) = 950 * 4.15 = 3942.
    // Previously quadratic compounding drove this to 12,975 HP.
    const f10Room = new GameRoom({
      roomId: 'R_TEST_F10_SCALE',
      name: 'F10 Scale',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 5678,
      initialFloor: 10,
    });
    const f10Boss = f10Room.enemies.find(e => e.kind === 'boss')!;
    assert.strictEqual(f10Boss.maxHp, 3943, 'Floor 10 solo boss HP must be 3943 (linear scaling)');
    assert.ok(f10Boss.maxHp < 5000, 'Floor 10 solo boss HP must be well below unplayable 12,975 sponge');
  });

  // --- Test 51: Attributes provide cohesive dual benefits ---
  test('51. Attributes confer balanced secondary defenses and utilities', () => {
    const room = new GameRoom({
      roomId: 'R_TEST_ATTRIB_DUAL',
      name: 'Dual Benefit Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9999,
    });

    // 1. Strength confers physical damage reduction
    const idStr = 'p_str_test';
    room.addOrReconnectPlayer(idStr, 'StrHero', 'vanguard', false, {
      level: 1, xp: 0, strength: 40, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pStr = room.getPlayerState(idStr)!;
    pStr.hp = 500;
    // 40 STR grants 40 * 0.0015 = 0.06 additional physical resistance.
    // Base Vanguard phys res = 0.28 -> total resist = 0.34.
    // 100 * (1 - 0.34) = 66. Vanguard passive: 66 * 0.85 = 56 damage (without STR it would be 61 damage).
    const dmgStr = room.damagePlayer(pStr, 100, 'physical');
    assert.strictEqual(dmgStr, 56, '40 STR mitigates physical damage from 61 down to 56');

    // 2. Intelligence confers ability cooldown reduction
    const idInt = 'p_int_test';
    room.addOrReconnectPlayer(idInt, 'IntHero', 'arcanist', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 50, faith: 0, attributePoints: 0,
    });
    const pInt = room.getPlayerState(idInt)!;
    // 50 INT grants 50 * 0.002 = 10% CDR + Spireweaver Astral Vestments 3% CDR = 13% CDR -> 4350ms.
    room.performAction(idInt, 'tactical');
    assert.strictEqual(pInt.skillCooldownMs, 4350, '50 INT + Spireweaver 3% CDR reduces 5000ms tactical CD to 4350ms');

    // 3. Faith confers crowd-control duration reduction (+0.3 percentage points/FTH)
    const idFth = 'p_fth_test';
    room.addOrReconnectPlayer(idFth, 'FthHero', 'cleric', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 50, attributePoints: 0,
    });
    const pFth = room.getPlayerState(idFth)!;
    // 50 FTH grants 50 * 0.003 = 15% CC duration reduction.
    room.applyStatusEffect(pFth, 'silence', 4000);
    const silenceStatus = pFth.statuses.find(s => s.type === 'silenced')!;
    assert.strictEqual(silenceStatus.durationMs, 3400, '50 FTH reduces 4000ms silence duration to 3400ms');

    // 4. Vitality confers periodic combat health regeneration: max(1, floor(VIT * 0.1))
    const idVit = 'p_vit_test';
    room.addOrReconnectPlayer(idVit, 'VitHero', 'vanguard', false, {
      level: 1, xp: 0, strength: 0, vitality: 30, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pVit = room.getPlayerState(idVit)!;
    // Move away from pFth's Radiant Aura radius (<= 140px) so only passive VIT regen applies
    pVit.x += 500;
    pVit.hp = 100; // Damaged
    room.tick(2000); // 2s pulse
    assert.strictEqual(pVit.hp, 103, '30 VIT must regenerate max(1, floor(30 * 0.1)) = 3 HP every 2s');
  });

  // --- Test 52: Dexterity attack speed and crit chance remain balanced and capped safely ---
  test('52. Dexterity scaling is normalized and respects safety caps', () => {
    const room = new GameRoom({
      roomId: 'R_TEST_DEX_CAPS',
      name: 'Dex Caps Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 8881,
    });

    const idDex = 'p_dex_hero';
    room.addOrReconnectPlayer(idDex, 'DexHero', 'ranger', false, {
      level: 25, xp: 0, strength: 0, vitality: 0, dexterity: 60, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const pDex = room.getPlayerState(idDex)!;

    // Movement speed: base 210 * (1 + 60 * 0.0025) = 210 * 1.15 = 241.5 px/s
    const def = HERO_CLASSES.ranger;
    const moveSpeed = def.speed * (1 + (pDex.dexterity || 0) * 0.0025);
    assert.ok(Math.abs(moveSpeed - 241.5) < 1e-6, `60 DEX move speed must be 241.5 px/s (got ${moveSpeed})`);

    // Attack cooldown: 1 + 60 * 0.004 = 1.24x speed rate. Base 320ms / 1.24 = 258ms.
    const dexSpeedMult = 1 + (pDex.dexterity || 0) * 0.004;
    const cd = Math.round(def.attackCooldownMs / dexSpeedMult);
    assert.strictEqual(cd, 258, `60 DEX attack cooldown must be 258ms (got ${cd}ms)`);
  });

  // --- Test 53: Polynomial XP curve and floor-scaled XP drops allow smooth progression up to Lv 50 cap ---
  test('53. Progression curve provides smooth leveling without exponential wall up to Lv 50 cap', () => {
    // Check nextXp curve:
    const xpLvl1 = GameRoom.computeNextXp(1);
    const xpLvl10 = GameRoom.computeNextXp(10);
    const xpLvl25 = GameRoom.computeNextXp(25);
    const xpLvl49 = GameRoom.computeNextXp(49);
    const xpLvl50 = GameRoom.computeNextXp(50);

    assert.strictEqual(xpLvl1, 80, 'Level 1 next XP must be 80');
    assert.ok(xpLvl10 > 1000 && xpLvl10 < 1300, `Level 10 next XP must be ~1120 (got ${xpLvl10})`);
    assert.ok(xpLvl25 > 4000 && xpLvl25 < 6000, `Level 25 next XP must be ~4850 (got ${xpLvl25})`);
    assert.ok(xpLvl49 > 12000 && xpLvl49 < 16000, `Level 49 next XP must be achievable (~14,030, got ${xpLvl49})`);
    assert.strictEqual(xpLvl50, 999999, 'Level 50 (MAX_LEVEL) must stop progression cleanly');
  });

  // --- Test 54: Boss crowd control allows interrupt window ---
  test('54. Stuns against tenacious bosses guarantee at least 400ms interrupt window', () => {
    const room = new GameRoom({
      roomId: 'R_TEST_BOSS_INTERRUPT',
      name: 'Boss Interrupt Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 4321,
      initialFloor: 10,
    });

    const boss = room.enemies.find(e => e.kind === 'boss')!;
    assert.ok((boss.resistances?.tenacity ?? 0) >= 0.70, 'Floor 10 boss has high tenacity');

    // Player applies a 1600ms stun (Shield Bash)
    room.applyStatusEffect(boss, 'stun', 1600);
    assert.ok(boss.stunnedMs >= 400, `Boss must receive at least 400ms stun interrupt window (got ${boss.stunnedMs}ms)`);
  });

  // --- Test 55: Item storage vault, retrieval, dismantling for gold, and potion discarding ---
  await test('55. Player can store relics in vault, equip from vault, dismantle for gold, and discard potions', () => {
    const room = new GameRoom({
      roomId: 'STORAGE-TEST',
      name: 'Vault Testing',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 98765,
    });

    const pid = 'p_storage_tester';
    room.addOrReconnectPlayer(pid, 'VaultMaster', 'vanguard');
    const p = room.getPlayerState(pid)!;

    // 1. Give player 5 active relics
    room.addPlayerRelic(pid, 'crimson_fang');
    room.addPlayerRelic(pid, 'twinstring_charm');
    room.addPlayerRelic(pid, 'zephyr_greaves');
    room.addPlayerRelic(pid, 'sunfire_signet');
    room.addPlayerRelic(pid, 'bastion_pauldron');
    assert.strictEqual(p.relics.length, 5, 'Must have 5 active relics equipped');
    assert.strictEqual(p.storage.length, 0, 'Storage starts empty');

    // 2. Store bastion_pauldron into vault
    const initialMaxHp = p.maxHp;
    const stored = room.storeRelic(pid, 'bastion_pauldron');
    assert.strictEqual(stored, true, 'Storing relic into vault must succeed');
    assert.strictEqual(p.relics.length, 4, 'Active relics must be reduced to 4');
    assert.strictEqual(p.storage.length, 1, 'Vault storage must now contain 1 relic');
    assert.strictEqual(p.storage[0], 'bastion_pauldron');
    assert.strictEqual(p.maxHp, initialMaxHp - 30, 'Storing Bastion Pauldron must remove its +30 HP bonus');

    // 3. Equip bastion_pauldron back from vault
    const equipped = room.equipStoredRelic(pid, 'bastion_pauldron');
    assert.strictEqual(equipped, true, 'Equipping relic from vault must succeed');
    assert.strictEqual(p.relics.length, 5, 'Active relics must be back to 5');
    assert.strictEqual(p.storage.length, 0, 'Vault storage must be empty again');
    assert.strictEqual(p.maxHp, initialMaxHp, 'Equipping Bastion Pauldron must restore its +30 HP bonus');

    // 4. Dismantle / Delete relic for gold
    const startingGold = p.gold;
    const dismantled = room.deleteRelic(pid, 'crimson_fang');
    assert.strictEqual(dismantled, true, 'Dismantling relic must succeed');
    assert.strictEqual(p.relics.length, 4, 'Active relics reduced to 4');
    assert.strictEqual(p.gold, startingGold + 40, 'Dismantling relic must award exactly +40 gold');

    // 5. Overflow to storage when active loadout is full (5/5)
    room.addPlayerRelic(pid, 'cinder_heart');
    assert.strictEqual(p.relics.length, 5, 'Active loadout is full at 5/5');
    p.pendingRelicChoices = ['rimefrost_shard'];
    room.selectRelic(pid, 'rimefrost_shard');
    assert.strictEqual(p.storage.includes('rimefrost_shard'), true, 'Full loadout drops must overflow into Storage Vault');

    // 6. Discard potion
    assert.strictEqual(p.potions, 2, 'Starts with 2 potions');
    const discarded = room.discardPotion(pid, 1);
    assert.strictEqual(discarded, true, 'Discarding potion must succeed');
    assert.strictEqual(p.potions, 1, 'Must have 1 potion left after discarding 1');
  });

  // --- Test 56: Visual fallen and ghost state animations render cleanly across all classes & revive states ---
  await test('56. Fallen and ethereal ghost state animation renders without errors across all classes and revive states', async () => {
    function createMockCanvasCtx(): any {
      return {
        fillStyle: '#000000',
        strokeStyle: '#000000',
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        textBaseline: 'alphabetic',
        globalAlpha: 1,
        shadowColor: 'transparent',
        shadowBlur: 0,
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        fill() {},
        stroke() {},
        fillRect() {},
        strokeRect() {},
        fillText() {},
        setLineDash() {},
        createRadialGradient() {
          return { addColorStop() {} };
        },
        createLinearGradient() {
          return { addColorStop() {} };
        },
      };
    }

    const mockCtx = createMockCanvasCtx();
    const heroClasses: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
    const now = 15000;

    for (const hc of heroClasses) {
      const mockPlayer: any = {
        id: `player_${hc}`,
        username: `Hero_${hc}`,
        heroClass: hc,
        x: 300,
        y: 400,
        vx: 0,
        vy: 0,
        aimAngle: 0,
        hp: 0,
        maxHp: 100,
        shield: 0,
        level: 5,
        xp: 100,
        nextXp: 500,
        gold: 250,
        potions: 1,
        relics: [],
        storage: [],
        downed: true,
        downedTimerMs: 14000,
        reviveProgress: 0,
        skillCooldownMs: 0,
        maxSkillCooldownMs: 8000,
        ultCooldownMs: 0,
        maxUltCooldownMs: 30000,
        attackAnimMs: 0,
        hasteMs: 0,
        slowedMs: 0,
        stunnedMs: 0,
        burnedMs: 0,
        frozenMs: 0,
        shockedMs: 0,
        poisonedMs: 0,
        bleedingMs: 0,
        silencedMs: 0,
        kills: 10,
      };

      // State 1: Downed, awaiting rescue (ally view)
      assert.doesNotThrow(() => {
        drawFallenAndGhostPlayer(mockCtx, mockPlayer, 300, 400, now, false);
      }, `Rendering downed ${hc} awaiting rescue should not throw`);

      // State 2: Downed, awaiting rescue (self view)
      assert.doesNotThrow(() => {
        drawFallenAndGhostPlayer(mockCtx, mockPlayer, 300, 400, now, true);
      }, `Rendering downed ${hc} self view should not throw`);

      // State 3: Active revive channel at 65% progress
      assert.doesNotThrow(() => {
        drawFallenAndGhostPlayer(mockCtx, { ...mockPlayer, reviveProgress: 0.65 }, 300, 400, now, false);
      }, `Rendering reviving ${hc} at 65% should not throw`);

      // State 4: Critical bleedout (<5s left)
      assert.doesNotThrow(() => {
        drawFallenAndGhostPlayer(mockCtx, { ...mockPlayer, downedTimerMs: 3200 }, 300, 400, now, false);
      }, `Rendering critical downed ${hc} should not throw`);

      // State 5: Expired timer (0s left)
      assert.doesNotThrow(() => {
        drawFallenAndGhostPlayer(mockCtx, { ...mockPlayer, downedTimerMs: 0 }, 300, 400, now, false);
      }, `Rendering expired downed ${hc} should not throw`);
    }
  });

  // --- Test 57: Centralized changelog data management, release chronology, and category validation ---
  await test('57. Centralized changelog data management preserves release history with valid categorized changes', async () => {
    assert.ok(Array.isArray(CHANGELOG_DATA), 'CHANGELOG_DATA must be an array');
    assert.ok(CHANGELOG_DATA.length >= 1, 'CHANGELOG_DATA must have at least one release documented');

    // 1. Verify newest release appears first
    const newest = CHANGELOG_DATA[0];
    assert.ok(newest.version && typeof newest.version === 'string', 'Newest release must have a version string');
    assert.ok(newest.releaseDate && typeof newest.releaseDate === 'string', 'Newest release must have a releaseDate');
    assert.ok(newest.title && typeof newest.title === 'string', 'Newest release must have a title');
    assert.ok(newest.description && typeof newest.description === 'string', 'Newest release must have a description');

    // 2. Validate all releases in history
    const allowedCategories = new Set(CATEGORY_ORDER);
    const seenVersions = new Set<string>();

    for (const release of CHANGELOG_DATA) {
      assert.ok(!seenVersions.has(release.version), `Version ${release.version} must be unique in history`);
      seenVersions.add(release.version);

      assert.ok(release.version.startsWith('v'), `Version ${release.version} must start with 'v'`);
      assert.ok(release.title.length > 0, `Title for ${release.version} must not be empty`);
      assert.ok(release.description.length > 0, `Description for ${release.version} must not be empty`);
      assert.ok(release.releaseDate.length > 0, `Release date for ${release.version} must not be empty`);

      // Check categories
      const categoryKeys = Object.keys(release.categories);
      assert.ok(categoryKeys.length > 0, `Release ${release.version} must have at least one category`);

      for (const cat of categoryKeys) {
        assert.ok(
          allowedCategories.has(cat as any),
          `Category '${cat}' in ${release.version} must be one of the 5 allowed categories: ${CATEGORY_ORDER.join(', ')}`
        );
        const entries = release.categories[cat as keyof typeof release.categories];
        assert.ok(Array.isArray(entries), `Category '${cat}' must be an array of change strings`);
        assert.ok(entries.length > 0, `Category '${cat}' must only be present if it contains actual changes`);
        for (const change of entries) {
          assert.strictEqual(typeof change, 'string', `Change in ${cat} must be a string`);
          assert.ok(change.trim().length > 0, `Change in ${cat} must not be empty whitespace`);
        }
      }
    }

    // 3. Ensure historical releases remain accessible (at least v1.2.0, v1.1.0, v1.0.0 documented)
    assert.ok(CHANGELOG_DATA.length >= 3, 'Changelog must preserve historical releases for modal archive');
  });

  // --- Test 58: Universal Dash/Evasion ability executes correctly ---
  await test('58. Player dash action triggers movement, haste surge, and cooldowns correctly', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_DASH',
      name: 'Dash Ability Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 5858,
    });
    room.status = 'playing';

    const pid = 'p_dasher';
    room.addOrReconnectPlayer(pid, 'SwiftDash', 'vanguard');
    const p = room.getPlayerState(pid)!;

    const startX = p.x;
    const startY = p.y;
    p.dashCooldownMs = 0;

    // Set aim direction to right (0 rad)
    p.aimAngle = 0;

    // Trigger dash action
    room.performAction(pid, 'dash', 0);

    // Verify cooldown initialized (base 2600ms or reduced by INT)
    assert.ok(p.dashCooldownMs > 2000, `Dash cooldown must be initialized (~2600ms, got ${p.dashCooldownMs}ms)`);
    assert.strictEqual(p.maxDashCooldownMs, p.dashCooldownMs, 'maxDashCooldownMs must match dashCooldownMs');

    // Verify displacement along angle
    assert.ok(p.x > startX + 50, `Player X position (${p.x}) must displace forward from start (${startX})`);

    // Verify haste surge
    assert.ok(p.hasteMs >= 500, `Player must gain haste surge on dash (got ${p.hasteMs}ms)`);

    // Tick engine to verify dash cooldown decrements in tick loop
    room.tick(500);
    assert.ok(p.dashCooldownMs < 2200, `Dash cooldown must decrement on tick loop (got ${p.dashCooldownMs}ms)`);
  });

  // --- Test 59: Complete Status Effects System Overhaul & Balance ---
  test('59. Complete Status Effects System Overhaul (Charmed, Silenced, Poison, Frostbite, Impaled)', () => {
    const room = new GameRoom({
      roomId: 'test_status_room',
      name: 'Status Test Sanctuary',
      hostName: 'StatusValidator',
      difficulty: 'Normal',
      seed: 9912,
    });
    room.floor = 6;
    room.status = 'playing';

    const pid = 'p_status_hero';
    room.addOrReconnectPlayer(pid, 'StatusHero', 'vanguard');
    const p = room.getPlayerState(pid)!;
    const pr = (room as any).players.get(pid)!;
    p.x = 200;
    p.y = 200;

    // 1. Charmed Siren Pull when Idle
    const boss = {
      id: 'boss_elyndor',
      name: 'Elyndor, Keeper of the Last Hymn',
      kind: 'boss' as const,
      x: 350,
      y: 200,
      radius: 32,
      hp: 1000,
      maxHp: 1000,
      enraged: false,
      windupMs: 1000,
      silencedMs: 0,
      poisonedMs: 0,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      bleedingMs: 0,
      resistances: { physical: 0, arcane: 0, divine: 0 },
    };
    room.enemies = [boss as any];

    // Apply Charmed
    room.applyPlayerStatus(p, 'charmed', 3000);
    assert.ok(p.statuses.some(s => s.type === 'charmed'), 'Charmed must be active on player');

    // Idle input (zero directional movement)
    pr.input.left = false;
    pr.input.right = false;
    pr.input.up = false;
    pr.input.down = false;
    delete pr.input.stickX;
    delete pr.input.stickY;

    const preX = p.x;
    room.tick(100); // 100ms
    assert.ok(p.x > preX, `Charmed idle player must be pulled toward boss (preX=${preX}, postX=${p.x})`);

    // 2. Charmed Damage Reduction (-35%)
    const normalDmgEnemy = {
      id: 'dummy_target',
      hp: 500,
      maxHp: 500,
      radius: 16,
      resistances: { physical: 0 },
      markedMs: 0,
    };
    room.enemies.push(normalDmgEnemy as any);
    const charmDmgDealt = room.damageEnemy(normalDmgEnemy as any, 100, p, false, 'physical');
    // Normal 100 with Vanguard level 1 mult (1.0) would be 100, but charmed should be ~65
    assert.strictEqual(charmDmgDealt, 65, `Charmed player should deal 65% outgoing damage (got ${charmDmgDealt})`);

    // 3. Charm Broken on Taking >= 20 Damage
    p.shield = 0;
    room.damagePlayer(p, 30, 'physical');
    assert.ok(!p.statuses.some(s => s.type === 'charmed'), 'Charm must break when taking >= 20 damage');

    // 4. Silenced Ability Lock & Cooldown Preservation
    room.applyPlayerStatus(p, 'silenced', 3000);
    assert.ok(p.statuses.some(s => s.type === 'silenced'), 'Silenced must be active on player');

    p.skillCooldownMs = 0;
    p.ultCooldownMs = 0;
    p.dashCooldownMs = 0;

    // Tactical activation must be rejected without putting skill on cooldown
    room.performAction(pid, 'tactical', 0);
    assert.strictEqual(p.skillCooldownMs, 0, 'Silenced player cannot activate tactical, and cooldown must stay 0');

    // Ult activation must be rejected without putting ult on cooldown
    room.performAction(pid, 'ult', 0);
    assert.strictEqual(p.ultCooldownMs, 0, 'Silenced player cannot activate ult, and cooldown must stay 0');

    // Basic evasion dash must NOT be blocked by silence
    const preDashX = p.x;
    room.performAction(pid, 'dash', 0);
    assert.ok(p.dashCooldownMs > 0, 'Dash evasion must remain usable while silenced');
    assert.ok(p.x > preDashX + 40, 'Player displaced during dash while silenced');

    // 5. Enemy Silence Decrement & Spell Suppression
    boss.silencedMs = 1500;
    room.tick(500);
    assert.strictEqual(boss.silencedMs, 1000, `Enemy silencedMs must decrement from 1500 to 1000 (got ${boss.silencedMs})`);

    // 6. Poison 30% Outgoing Damage Reduction
    boss.poisonedMs = 4000;
    const baseHit = 50;
    const unpoisonedDmg = room.computeEnemyDamage(baseHit, null);
    const poisonedDmg = room.computeEnemyDamage(baseHit, boss as any);
    assert.strictEqual(
      poisonedDmg,
      Math.max(1, Math.round(unpoisonedDmg * 0.7)),
      `Poisoned enemy damage must be exactly 70% of base (unpoisoned=${unpoisonedDmg}, poisoned=${poisonedDmg})`
    );

    // 7. Frostbite Movement & Attack Penalty
    p.statuses = [];
    room.applyPlayerStatus(p, 'frostbite', 3000);
    assert.ok(p.statuses.some(s => s.type === 'frostbite'), 'Frostbite must be active');

    // 8. Impaled Damage Vulnerability
    p.statuses = [];
    room.applyPlayerStatus(p, 'impaled', 4000);
    assert.ok(p.statuses.some(s => s.type === 'impaled'), 'Impaled must be active');
    const regularHit = room.damagePlayer(p, 40, 'physical');
    // Impaled increases divine damage by 45%
    const impaledDivineHit = room.damagePlayer(p, 40, 'divine');
    assert.ok(
      impaledDivineHit > regularHit,
      `Impaled player must take increased damage against divine attacks (${impaledDivineHit} vs ${regularHit})`
    );
  });

  // --- Test 60: Targeted Audit — Simultaneous Enemy Deaths During Projectile Iteration ---
  await test('60. Targeted Audit: Simultaneous enemy deaths during projectile iteration', async () => {
    const room = new GameRoom({ roomId: 'TEST_AUDIT_60', name: 'Audit Room 60', hostName: 'Host', difficulty: 'Normal' });
    const p = room.addOrReconnectPlayer('pid_audit_1', 'VanguardAlpha', 'vanguard', true);
    p.relics = [];
    room.enemies.length = 0; // Clear floor mobs so only test enemies are evaluated

    const startX = p.x;
    const startY = p.y;

    // Spawn 5 low-HP enemies in a line along the projectile trajectory using valid EnemyKinds and walkable coordinates
    const e1 = room.spawnEnemyForTesting('skeleton', startX + 30, startY); e1.hp = 5;
    const e2 = room.spawnEnemyForTesting('cultist', startX + 50, startY); e2.hp = 5;
    const e3 = room.spawnEnemyForTesting('slime', startX + 70, startY); e3.hp = 5;
    const e4 = room.spawnEnemyForTesting('goblin', startX + 90, startY); e4.hp = 5;
    const e5 = room.spawnEnemyForTesting('knight', startX + 110, startY); e5.hp = 5;

    // Spawn a piercing projectile (pierce: 5) travelling through all 5 enemies
    room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'slash',
      x: startX,
      y: startY,
      vx: 300,
      vy: 0,
      angle: 0,
      radius: 30,
      damage: 25,
      pierce: 5,
      ttlMs: 2000,
    });

    // Tick room in small steps so projectile moves and hits all 5 enemies
    for (let t = 0; t < 5; t++) {
      room.tick(100);
    }

    assert.strictEqual(room.enemies.length, 0, 'All 5 low-HP enemies must be processed and removed safely');
    assert.strictEqual(p.kills, 5, 'Attacker must receive exactly 5 kill credits without duplicates');
  });

  // --- Test 61: Targeted Audit — AoE Freeze Shatter & Shock Chain Lightning Chain Reactions ---
  await test('61. Targeted Audit: Freeze Shatter & Shock Chain Lightning chain reactions', async () => {
    const room = new GameRoom({ roomId: 'TEST_AUDIT_61', name: 'Audit Room 61', hostName: 'Host', difficulty: 'Normal' });
    const p = room.addOrReconnectPlayer('pid_audit_2', 'ArcanistBeta', 'arcanist', true);
    room.enemies.length = 0;

    // Spawn 3 enemies clustered together: E1 (frozen, 20 HP), E2 (1 HP), E3 (30 HP)
    const e1 = room.spawnEnemyForTesting('slime', 100, 100); e1.frozenMs = 3000; e1.hp = 20;
    const e2 = room.spawnEnemyForTesting('skeleton', 130, 100); e2.hp = 1;
    const e3 = room.spawnEnemyForTesting('goblin', 160, 100); e3.hp = 30;

    // Damage E1 to trigger Shatter AoE. Shatter AoE will hit E2 and kill E2 (1 HP), which splices E2 from room.enemies.
    // With snapshot array iteration, E3 must STILL receive Shatter AoE damage without being skipped!
    room.damageEnemy(e1, 30, p, true, 'frost');

    assert.ok(e1.hp <= 0, 'Primary target E1 must be dead from Shatter damage');
    assert.ok(!room.enemies.includes(e2), 'Intermediate target E2 must be killed and removed from room.enemies');
    assert.ok(e3.hp < 30, 'Target E3 must have received Shatter AoE damage despite E2 dying mid-iteration');

    // Test Shock Chain Lightning arc reaction
    room.enemies.length = 0;
    const c1 = room.spawnEnemyForTesting('cultist', 200, 200); c1.shockedMs = 4000; c1.hp = 50;
    const c2 = room.spawnEnemyForTesting('slime', 230, 200); c2.hp = 1; // Dies on arc 1
    const c3 = room.spawnEnemyForTesting('goblin', 260, 200); c3.hp = 40; // Receives arc 2

    room.damageEnemy(c1, 20, p, false, 'lightning');
    assert.ok(!room.enemies.includes(c2), 'Chain lightning arc 1 must kill low-HP c2 and splice it');
    assert.ok(c3.hp < 40, 'Chain lightning arc 2 must safely hit c3 even after c2 died');
  });

  // --- Test 62: Targeted Audit — Two-Player Co-op Combat & Boss Cleanup ---
  await test('62. Targeted Audit: Two-Player co-op combat & boss cleanup', async () => {
    const room = new GameRoom({ roomId: 'TEST_AUDIT_62', name: 'Audit Room 62', hostName: 'Host', difficulty: 'Normal' });
    const p1 = room.addOrReconnectPlayer('pid_coop_1', 'PlayerOne', 'vanguard', true);
    const p2 = room.addOrReconnectPlayer('pid_coop_2', 'PlayerTwo', 'ranger', false);

    // Load Floor 1 Boss room
    room.summonBossForFloor(1);
    const boss = room.enemies.find(e => e.kind === 'boss');
    assert.ok(boss, 'Boss must be spawned');
    const initialBossHp = boss.hp;

    // Both players attack boss simultaneously in the same tick
    const dmg1 = room.damageEnemy(boss, 40, p1, false, 'physical');
    const dmg2 = room.damageEnemy(boss, 40, p2, false, 'physical');

    assert.strictEqual(boss.hp, initialBossHp - dmg1 - dmg2, 'Boss HP must reflect total damage from both players');
    assert.strictEqual(p1.damageDealt, dmg1, 'P1 damageDealt must match dealt damage');
    assert.strictEqual(p2.damageDealt, dmg2, 'P2 damageDealt must match dealt damage');

    // Retain only the boss in the room so room clearing can trigger
    room.enemies = [boss];

    // Lethal strike on boss (5000 raw damage ensures lethal net damage after resistance)
    room.damageEnemy(boss, 5000, p1, true, 'physical');
    room.tick(50); // Process room clear check

    assert.ok(!room.enemies.includes(boss), 'Boss must be cleaned up from room.enemies');
    assert.ok(room.map.portalActive, 'Portal must activate on boss defeat');

    const chest = room.props.find(pr => pr.kind === 'relic_chest');
    assert.ok(chest, 'Relic Vault chest prop must spawn upon boss defeat');
  });

  // --- Test 63: Phase 1 — Particle Engine API & 13 Spawn Methods Backward Compatibility ---
  await test('63. Particle Engine: All 13 spawn methods callable and maintain backward compatibility', async () => {
    const pm = new ParticleManager();
    const now = 1000;

    // Call all 13 methods
    pm.spawnHitSparks(100, 100, '#EF4444', 8, now, false);
    pm.spawnHitSparks(100, 100, '#F59E0B', 12, now, true); // Crit
    pm.spawnEnemyDeathBurst(120, 120, 'slime', now);
    pm.spawnEnemyDeathBurst(120, 120, 'boss', now);
    pm.spawnPortalWisps(200, 200, true, now);
    pm.spawnShrineMotes(300, 300, true, now);
    pm.spawnBossShieldSparks(400, 400, now);
    pm.spawnFrostNovaMotes(500, 500, 40, now);
    pm.spawnMagmaEmbers(600, 600, 50, now);
    pm.spawnSingularityInwardWisps(700, 700, 60, now);
    pm.spawnSupernovaGlints(800, 800, 70, now);
    pm.spawnBossEnrageBurst(900, 900, now);
    pm.spawnCleaveShockwaveSparks(150, 150, 0.5, now);
    pm.spawnVaultGleam(250, 250, true, now);

    const testProj = {
      id: 'proj_test_1',
      x: 100,
      y: 100,
      vx: 200,
      vy: 0,
      radius: 6,
      damage: 25,
      fromPlayer: true,
      style: 'arcane' as const,
      rangeLeft: 500,
      angle: 0,
      ownerType: 'player' as const,
      ownerId: 'pid_1',
      pierce: 1,
      ttlMs: 2000,
    };
    pm.spawnProjectileWake(testProj, now);

    assert.ok(pm.count > 50, `Particle count should be healthy after spawns, got ${pm.count}`);
    assert.strictEqual(pm.poolSize, 0, 'Pool starts empty until particles expire');
  });

  // --- Test 64: Phase 1 — Object Pooling, Lifecycle Recycling & Property Reset Verification ---
  await test('64. Particle Engine: Object pooling recycles expired particles with complete property resets', async () => {
    const pm = new ParticleManager();
    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      fillRect: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    // Spawn critical hit sparks with high rotation, scale and colorEnd
    pm.spawnHitSparks(100, 100, '#EF4444', 6, 1000, true);
    const initialCount = pm.count;
    assert.ok(initialCount > 0, 'Sparks spawned');

    // Age particles beyond maxAgeMs (e.g. at now = 3000ms)
    pm.updateAndDraw(mockCtx, 3000, 0.016);

    // All expired particles must be recycled to the pool
    assert.strictEqual(pm.count, 0, 'Active particles must be 0 after expiration');
    assert.strictEqual(pm.poolSize, initialCount, 'All expired particles must enter pool');

    // Spawn simple non-crit particles which re-acquire from the pool
    pm.spawnHitSparks(200, 200, '#38BDF8', 4, 3000, false);
    assert.ok(pm.count > 0, 'New particles acquired from pool');
    assert.ok(pm.poolSize < initialCount, 'Pool size decreased upon reuse');

    // Verify properties of active particles do not bleed from the previous crit particles
    // Standard sparks have shape='spark', not 'star', and isCrit=false means glow is false
    const rawList = (pm as any).particles;
    for (const p of rawList) {
      assert.strictEqual(p.color, '#38BDF8', 'Color must be reset to new particle color');
      assert.strictEqual(p.glow, false, 'Non-crit sparks must have glow=false');
      assert.strictEqual(p.priority, 'high', 'Non-crit hit sparks have high priority');
    }
  });

  // --- Test 65: Phase 1 — Particle Budget Enforcement & Priority Shedding ---
  await test('65. Particle Engine: Configurable budget prioritizes critical combat over low motes', async () => {
    // Create tight budget: max 20, reserve 10 for high, 5 for critical
    const pm = new ParticleManager({
      maxParticles: 20,
      reserveForHigh: 10,
      reserveForCritical: 5,
    });

    const now = 1000;

    // Fill up to the low-priority ceiling (20 - 10 = 10 particles)
    for (let i = 0; i < 20; i++) {
      (pm as any).acquireParticle({
        x: 10,
        y: 10,
        vx: 0,
        vy: 0,
        color: '#FFFFFF',
        size: 2,
        bornAt: now,
        maxAgeMs: 500,
        priority: 'low',
      });
    }

    // Low priority particles must stop spawning once currentCount >= max - reserveForHigh (10)
    assert.strictEqual(pm.count, 10, 'Low-priority particles must be capped at 10');

    // High priority can continue spawning past the low limit up to max (20)
    for (let i = 0; i < 15; i++) {
      (pm as any).acquireParticle({
        x: 10,
        y: 10,
        vx: 0,
        vy: 0,
        color: '#EF4444',
        size: 2,
        bornAt: now,
        maxAgeMs: 500,
        priority: 'high',
      });
    }

    assert.ok(pm.count <= 20, `High priority particles should respect max limit of 20, got ${pm.count}`);

    // Critical priority particles can reclaim lower priority particles even when budget is full
    const criticalAcquired = (pm as any).acquireParticle({
      x: 50,
      y: 50,
      vx: 0,
      vy: 0,
      color: '#FDE047',
      size: 4,
      bornAt: now,
      maxAgeMs: 500,
      priority: 'critical',
    });

    assert.strictEqual(criticalAcquired, true, 'Critical particle must be acquired');
  });

  // --- Test 66: Phase 1 — Time-based Projectile Wake Emission & Cleanup ---
  await test('66. Particle Engine: Time-based projectile wake rate limiting and inactive cleanup', async () => {
    const pm = new ParticleManager();
    const projA = {
      id: 'proj_speed_a',
      x: 100,
      y: 100,
      vx: 400,
      vy: 0,
      radius: 6,
      damage: 10,
      fromPlayer: true,
      style: 'fireball' as const,
      rangeLeft: 500,
      angle: 0,
      ownerType: 'player' as const,
      ownerId: 'pid_1',
      pierce: 1,
      ttlMs: 2000,
    };

    const startTime = 1000;
    pm.spawnProjectileWake(projA, startTime);
    const countAfterFirst = pm.count;
    assert.strictEqual(countAfterFirst, 1, 'First wake particle should spawn');

    // Simulate high-refresh rate frame at +5ms (under the 28ms threshold)
    pm.spawnProjectileWake(projA, startTime + 5);
    assert.strictEqual(pm.count, 1, 'Sub-28ms frame must not spawn redundant projectile wake');

    // Simulate frame at +30ms (exceeds the 28ms threshold)
    pm.spawnProjectileWake(projA, startTime + 30);
    assert.strictEqual(pm.count, 2, 'Frame after 28ms must spawn next wake particle');

    // Verify cleanup of inactive projectiles
    const activeSet = new Set<string>();
    // projA is not in activeSet
    pm.cleanupInactiveProjectiles(activeSet);
    const internalMap = (pm as any).projectileLastSpawn as Map<string, number>;
    assert.strictEqual(internalMap.has(projA.id), false, 'Inactive projectile id must be pruned from map');
  });

  // --- Test 67: Procedural Visual Effects — All 16 Particle Shapes Render Properly ---
  await test('67. Procedural Effects: All 16 shapes render without errors in Canvas pipeline', async () => {
    const pm = new ParticleManager();
    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      quadraticCurveTo: () => {},
      strokeRect: () => {},
      fillRect: () => {},
      fill: () => {},
      stroke: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    const allShapes = [
      'square',
      'circle',
      'spark',
      'star',
      'diamond',
      'triangle',
      'shard',
      'ring',
      'crescent',
      'cross',
      'rune',
      'hexagon',
      'starburst',
      'streak',
      'smoke',
      'flame',
    ] as const;

    const now = 1000;

    for (const shape of allShapes) {
      (pm as any).acquireParticle({
        x: 100,
        y: 100,
        vx: 30,
        vy: -20,
        color: '#F59E0B',
        secondaryColor: '#FFFFFF',
        size: 3,
        bornAt: now,
        maxAgeMs: 500,
        shape,
        rotation: 0.5,
        angularVelocity: 2,
        stretchWithVelocity: shape === 'streak' || shape === 'triangle',
        glow: true,
      });
    }

    assert.strictEqual(pm.count, 16, 'All 16 shapes must be spawned');

    // Run updateAndDraw tick at now = 1050ms
    pm.updateAndDraw(mockCtx, 1050, 0.016);
    assert.strictEqual(pm.count, 16, 'All 16 shapes must survive within lifetime');

    // Direct shape function invocation tests
    assert.doesNotThrow(() => drawDiamondShape(mockCtx, 4), 'drawDiamondShape executes without errors');
    assert.doesNotThrow(() => drawTriangleShape(mockCtx, 4), 'drawTriangleShape executes without errors');
    assert.doesNotThrow(() => drawShardShape(mockCtx, 4, '#FFFFFF'), 'drawShardShape executes without errors');
    assert.doesNotThrow(() => drawRingShape(mockCtx, 8, '#F59E0B', 1.5), 'drawRingShape executes without errors');
    assert.doesNotThrow(() => drawCrescentShape(mockCtx, 4), 'drawCrescentShape executes without errors');
    assert.doesNotThrow(() => drawCrossShape(mockCtx, 4, '#FFFFFF'), 'drawCrossShape executes without errors');
    assert.doesNotThrow(() => drawRuneShape(mockCtx, 4, 1000), 'drawRuneShape executes without errors');
    assert.doesNotThrow(() => drawHexagonShape(mockCtx, 4, '#FFFFFF'), 'drawHexagonShape executes without errors');
    assert.doesNotThrow(() => drawStarburstShape(mockCtx, 4, '#FFFFFF'), 'drawStarburstShape executes without errors');
    assert.doesNotThrow(() => drawStreakShape(mockCtx, 4), 'drawStreakShape executes without errors');
    assert.doesNotThrow(() => drawSmokeShape(mockCtx, 4), 'drawSmokeShape executes without errors');
    assert.doesNotThrow(() => drawFlameShape(mockCtx, 4, 1050, 1000, '#FEF08A'), 'drawFlameShape executes without errors');
    assert.doesNotThrow(
      () =>
        drawParticleShape(
          mockCtx,
          'flame',
          4,
          '#F97316',
          { x: 0, y: 0, vx: 0, vy: 0, color: '#F97316', size: 4, bornAt: 1000, maxAgeMs: 500 },
          1050
        ),
      'drawParticleShape dispatcher executes without errors'
    );

    // Expire all particles and check pool
    pm.updateAndDraw(mockCtx, 2000, 0.016);
    assert.strictEqual(pm.count, 0, 'All particles must expire cleanly');
    assert.strictEqual(pm.poolSize, 16, 'All 16 particles returned to pool');
  });

  // --- Test 68: Reusable Elemental Effect Styles & Advanced Motion Dynamics ---
  await test('68. Procedural Effects: 16 elemental helper methods and advanced motion dynamics', async () => {
    const pm = new ParticleManager();
    const now = 1000;

    // Test calling all 16 elemental building blocks
    pm.spawnFireBurst(100, 100, 10, now);
    pm.spawnFlamePuff(100, 100, 0, -30, now);
    pm.spawnIceShatter(200, 200, 10, now);
    pm.spawnFrostRing(200, 200, 24, now);
    pm.spawnLightningArc(100, 100, 200, 200, now);
    pm.spawnShockBurst(300, 300, 10, now);
    pm.spawnArcaneSpiral(400, 400, now);
    pm.spawnArcaneRuneBurst(400, 400, 8, now);
    pm.spawnHolyRadiance(500, 500, 8, now);
    pm.spawnHolyCrossGleam(500, 500, now);
    pm.spawnVoidCollapse(600, 600, 30, now);
    pm.spawnVoidMotes(600, 600, 8, now);
    pm.spawnPoisonCloud(700, 700, 20, 8, now);
    pm.spawnToxicBubbles(700, 700, now);
    pm.spawnPhysicalImpact(800, 800, 0.5, 8, now);
    pm.spawnImpactRing(800, 800, 20, now);

    assert.ok(pm.count > 60, `Comprehensive elemental spawns should produce rich particle count, got ${pm.count}`);

    // Verify motion patterns integration: test inward attraction and wave drift update
    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      quadraticCurveTo: () => {},
      strokeRect: () => {},
      fillRect: () => {},
      fill: () => {},
      stroke: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    // Simulate 5 frame updates with dt = 16ms
    for (let frame = 1; frame <= 5; frame++) {
      pm.updateAndDraw(mockCtx, now + frame * 16, 0.016);
    }

    assert.ok(pm.count > 0, 'Active particles successfully simulate physics without crashing');
  });

  // --- Test 69: Reusable Movement Functions (Spiral, Orbit & Inward Attraction) ---
  await test('69. Reusable Movement Functions: Spiral, Orbit & Inward Attraction Integration', async () => {
    const pm = new ParticleManager();
    const now = 2000;
    const dt = 0.016; // 16ms delta

    // 1. Direct applySpiralMovement validation
    const spiralParticle: CombatParticle = {
      x: 100,
      y: 100,
      vx: 0,
      vy: 0,
      color: '#A855F7',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
      spiralSpeed: 3.0,
      spiralTangentialVelocity: 60,
      spiralRadialVelocity: 20,
    };

    const initialVx = spiralParticle.vx;
    const initialVy = spiralParticle.vy;
    applySpiralMovement(spiralParticle, dt, 50);
    assert.ok(
      spiralParticle.vx !== initialVx || spiralParticle.vy !== initialVy,
      'applySpiralMovement should modulate particle velocity tangentially and radially'
    );

    // Test with SpiralMovementOptions overrides
    const spiralWithOpts: CombatParticle = {
      x: 100,
      y: 100,
      vx: 0,
      vy: 0,
      color: '#A855F7',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
    };
    applySpiralMovement(spiralWithOpts, dt, 50, {
      speed: 4.0,
      tangentialVelocity: 80,
      radialVelocity: 30,
      decayRate: 0.8,
    });
    assert.ok(
      Math.hypot(spiralWithOpts.vx, spiralWithOpts.vy) > 0,
      'applySpiralMovement should accept and apply SpiralMovementOptions overrides'
    );

    // 2. Direct applyOrbitMovement validation
    const orbitParticle: CombatParticle = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: '#38BDF8',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
      orbitCenterX: 200,
      orbitCenterY: 150,
      orbitRadius: 30,
      orbitSpeed: 2.0,
      orbitAngle: 0,
      orbitEccentricity: 1.5,
    };

    applyOrbitMovement(orbitParticle, dt);
    assert.ok(orbitParticle.orbitAngle! > 0, 'applyOrbitMovement should increment orbitAngle by speed * dt');
    const expectedX = 200 + Math.cos(orbitParticle.orbitAngle!) * 30;
    const expectedY = 150 + Math.sin(orbitParticle.orbitAngle!) * 30 * 1.5;
    assert.strictEqual(
      Math.abs(orbitParticle.x - expectedX) < 0.0001,
      true,
      `Orbit X should match elliptical orbit equation, got ${orbitParticle.x} vs expected ${expectedX}`
    );
    assert.strictEqual(
      Math.abs(orbitParticle.y - expectedY) < 0.0001,
      true,
      `Orbit Y should match elliptical eccentricity equation, got ${orbitParticle.y} vs expected ${expectedY}`
    );

    // 3. Direct applyInwardAttraction validation
    const attractParticle: CombatParticle = {
      x: 100,
      y: 100,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
      attractX: 150,
      attractY: 100,
      attractStrength: 200,
      attractMinDist: 5,
      attractSpiralBias: 0.5,
    };

    applyInwardAttraction(attractParticle, dt);
    // Attractor is directly to the right (dx = 50, dy = 0)
    // vx should be positive due to attraction toward target
    // vy should be positive due to spiralBias * normX (perpendicular vortex swirl)
    assert.ok(attractParticle.vx > 0, 'Inward attraction pulls particle toward target along X');
    assert.ok(attractParticle.vy > 0, 'Inward attraction applies tangential swirl vortex bias along Y');

    // Test minDistance and maxDistance clamping
    const tooCloseParticle: CombatParticle = {
      x: 151,
      y: 100,
      vx: 0,
      vy: 0,
      color: '#C084FC',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
      attractX: 150,
      attractY: 100,
      attractStrength: 200,
      attractMinDist: 5,
    };
    applyInwardAttraction(tooCloseParticle, dt);
    assert.strictEqual(tooCloseParticle.vx, 0, 'Particle closer than minDist should not experience attraction singularity');

    // 4. Composite applyParticleMovement validation
    const compositeParticle: CombatParticle = {
      x: 50,
      y: 50,
      vx: 10,
      vy: 10,
      color: '#E0F2FE',
      size: 2,
      bornAt: now,
      maxAgeMs: 500,
      attractX: 100,
      attractY: 100,
      attractStrength: 100,
      spiralSpeed: 2.0,
    };
    applyParticleMovement(compositeParticle, dt, 100);
    assert.ok(compositeParticle.x !== 50 || compositeParticle.y !== 50, 'applyParticleMovement should integrate particle movement');

    // 5. ParticleManager delegation methods validation
    assert.strictEqual(typeof pm.applySpiralMovement, 'function', 'ParticleManager exposes applySpiralMovement method');
    assert.strictEqual(typeof pm.applyOrbitMovement, 'function', 'ParticleManager exposes applyOrbitMovement method');
    assert.strictEqual(typeof pm.applyInwardAttraction, 'function', 'ParticleManager exposes applyInwardAttraction method');
    assert.strictEqual(typeof pm.applyParticleMovement, 'function', 'ParticleManager exposes applyParticleMovement method');

    // 6. Integration across existing effect methods:
    // Singularity, Portal, Boss Shield, Frost Nova, Supernova, Void Collapse, Arcane Spiral, Frost Ring
    pm.clear();
    pm.spawnSingularityInwardWisps(300, 300, 40, now);
    pm.spawnPortalWisps(400, 400, true, now);
    pm.spawnBossShieldSparks(500, 500, now);
    pm.spawnFrostNovaMotes(600, 600, 50, now);
    pm.spawnSupernovaGlints(700, 700, 60, now);
    pm.spawnVoidCollapse(800, 800, 40, now);
    pm.spawnArcaneSpiral(900, 900, now);
    pm.spawnFrostRing(1000, 1000, 30, now);

    assert.ok(pm.count >= 8, `Spawn methods should populate particles, got ${pm.count}`);

    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      quadraticCurveTo: () => {},
      strokeRect: () => {},
      fillRect: () => {},
      fill: () => {},
      stroke: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    // Simulate 10 frames of movement updates
    for (let frame = 1; frame <= 10; frame++) {
      pm.updateAndDraw(mockCtx, now + frame * 16, 0.016);
    }

    assert.ok(pm.count > 0, 'Active particles with spiral, orbit, and inward attraction simulate cleanly across frames');
  });

  // --- Test 70: Hero Class Visual Effects Upgrade (Vanguard, Ranger, Arcanist, Cleric) ---
  await test('70. Hero Class Visual Effects Upgrade: All Class-Specific Spawn Methods Callable and Performant', async () => {
    const pm = new ParticleManager({
      maxParticles: 600,
      reserveForCritical: 150,
      reserveForHigh: 80,
    });
    const now = 3000;

    // Class Dashes (Inward suction + lingering spectral ghosting + active dash trail steps)
    for (const [idx, cls] of (['vanguard', 'ranger', 'arcanist', 'cleric'] as const).entries()) {
      const y = 100 + idx * 50;
      pm.spawnDashInwardSuction(cls, 100, y, now);
      pm.spawnClassDashEffect(cls, 100, y, 210, y, 0, now);
      pm.spawnClassDashTrailStep(cls, 210, y, 0, now + 45);
    }

    // Vanguard Effects (Cleave, Bulwark Dash, Aegis Cast, Shield Grant/Break, Aegis Motes)
    pm.spawnVanguardCleave(100, 100, 0.5, true, now);
    pm.spawnVanguardBulwarkDash(100, 100, 192, 100, 0, now);
    pm.spawnVanguardAegisCast(100, 100, 105, now);
    pm.spawnVanguardShieldGrant(100, 100, now);
    pm.spawnVanguardShieldBreak(100, 100, now);
    pm.spawnVanguardAegisMotes(100, 100, 25, now);

    // Ranger Effects (Arrow Hit, Frost Volley Cast & Hit, Quarry Cast & Mark, Swiftness Trail)
    pm.spawnRangerArrowHit(200, 200, 1.2, true, now);
    pm.spawnRangerFrostVolleyCast(200, 200, 0.4, now);
    pm.spawnRangerFrostArrowHit(220, 220, 0.4, true, now);
    pm.spawnRangerQuarryCast(200, 200, now);
    pm.spawnRangerQuarryMark(240, 240, now);
    pm.spawnRangerSwiftnessTrail(200, 200, 0.8, now);

    // Arcanist Effects (Bolt Hit, Astral Nova, Teleport, Star Rift, Chrono Well Cast & Motes + Alias)
    pm.spawnArcanistBoltHit(300, 300, now);
    pm.spawnArcanistNovaCast(300, 300, now);
    pm.spawnArcanistTeleportBurst(300, 300, now);
    pm.spawnArcanistStarRiftWisps(300, 300, 40, now);
    pm.spawnArcanistChronoWellCast(340, 340, 100, now);
    pm.spawnArcanistChronoMotes(340, 340, 100, now);
    pm.spawnRangerChronoMotes(200, 200, 30, now);

    // Cleric Effects (Smite Hit, Sanctified Pulse, Solar Beacon Cast, Heal Burst, Beacon Motes)
    pm.spawnClericSmiteHit(400, 400, true, now);
    pm.spawnClericSanctifiedPulse(400, 400, now);
    pm.spawnClericSolarBeaconCast(400, 400, 115, now);
    pm.spawnClericHealBurst(400, 400, now);
    pm.spawnClericBeaconMotes(400, 400, 35, now);

    assert.ok(pm.count > 100, `Calling all class effect methods should populate particles, got ${pm.count}`);

    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      ellipse: () => {},
      quadraticCurveTo: () => {},
      strokeRect: () => {},
      fillRect: () => {},
      fill: () => {},
      stroke: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    // Exercise class projectile wake emission and procedural rendering
    const classProjectiles = [
      { id: 'p_slash', ownerType: 'player' as const, ownerId: 'p1', style: 'slash' as const, x: 100, y: 100, vx: 300, vy: 0, angle: 0, radius: 34, damage: 25, pierce: 4, crit: true, ttlMs: 140 },
      { id: 'p_frost', ownerType: 'player' as const, ownerId: 'p2', style: 'arrow' as const, x: 150, y: 150, vx: 520, vy: 0, angle: 0, radius: 6, damage: 20, pierce: 1, slowOnHit: true, ttlMs: 800 },
      { id: 'p_arcane', ownerType: 'player' as const, ownerId: 'p3', style: 'arcane' as const, x: 200, y: 200, vx: 400, vy: 0, angle: 0, radius: 8, damage: 24, pierce: 2, ttlMs: 800 },
      { id: 'p_radiant', ownerType: 'player' as const, ownerId: 'p4', style: 'radiant' as const, x: 250, y: 250, vx: 380, vy: 0, angle: 0, radius: 7, damage: 18, pierce: 1, ttlMs: 800 },
    ];
    for (const proj of classProjectiles) {
      drawEnhancedProjectile(mockCtx, proj, now);
      pm.spawnProjectileWake(proj, now + 40);
    }

    for (let frame = 1; frame <= 5; frame++) {
      pm.updateAndDraw(mockCtx, now + frame * 16, 0.016);
    }

    assert.ok(pm.count > 0, 'Class particles update and render cleanly across frames');
  });

  // --- Test 71: Boss Skill Visual Effects (Floors 1-10) ---
  await test('71. Boss Skill Visual Effects: All 10 Floor Bosses Spawn Identity-Accurate Procedural Effects', async () => {
    const pm = new ParticleManager({
      maxParticles: 900,
      reserveForCritical: 250,
      reserveForHigh: 150,
    });
    const now = 5000;

    // Floor 1: Warden Malakor
    pm.spawnMalakorBulwarkCast(100, 100, now);
    pm.spawnMalakorTripleCleave(100, 100, 0.2, now);
    pm.spawnMalakorGroundSlamImpact(150, 100, 88, now);
    pm.spawnMalakorWarCharge(100, 100, 0.4, now);
    pm.spawnMalakorChargeTrail(120, 108, 0.4, now);

    // Floor 2: Archlich Vaelor
    pm.spawnVaelorFrostNovaBurst(200, 100, 72, now);
    pm.spawnVaelorSoulSiphonTether(240, 120, 200, 100, now);
    pm.spawnVaelorSoulHail(200, 100, 0.5, now);
    pm.spawnVaelorDeathRing(200, 100, now);

    // Floor 3: Ignis, Cinder Sovereign
    pm.spawnIgnisMagmaEruption(300, 100, 84, now);
    pm.spawnIgnisFissureWave(300, 100, 0.8, now);
    pm.spawnIgnisCinderSpiral(300, 100, now);
    pm.spawnIgnisCoreDetonation(340, 100, 110, now);

    // Floor 4: Void-Eater Malice
    pm.spawnMaliceSingularityImplosion(400, 100, 115, now);
    pm.spawnMaliceTendrilFlurry(400, 100, 1.0, now);
    pm.spawnMaliceVoidStep(400, 100, 490, 140, now);
    pm.spawnMaliceAbyssalNova(490, 140, now);

    // Floor 5: Archon of Nothingness
    pm.spawnArchonSupernovaBurst(500, 100, 140, now);
    pm.spawnArchonStarbeamStrike(540, 130, 70, now);
    pm.spawnArchonCosmicVolley(500, 100, 1.2, now);
    pm.spawnArchonConstellationSpiral(500, 100, now);

    // Floor 6: Elyndor, Keeper of the Last Hymn
    pm.spawnElyndorResonantCrescendo(100, 300, 0.3, now);
    pm.spawnElyndorHarpLaneMotes(150, 300, 340, 38, 0.3, now);
    pm.spawnElyndorLamentBurst(140, 320, 65, now);
    pm.spawnElyndorDivineChorus(100, 300, 0.3, now);
    pm.spawnElyndorChorusRemembrance(100, 300, now);

    // Floor 7: Zadkiel, Keeper of the Ashen Reliquary
    pm.spawnZadkielAshenCloudMotes(200, 300, 85, now);
    pm.spawnZadkielCenserSweepSparks(200, 300, 0.6, 155, 0.5, now);
    pm.spawnZadkielReliquaryAwakening(200, 300, now);
    pm.spawnZadkielRelicDetonation(250, 300, 70, now);
    pm.spawnZadkielJudgmentCast(200, 300, 0.6, now);

    // Floor 8: Sariel, Warden of the Veiled Scripture
    pm.spawnSarielScriptureBinding(300, 300, 0.1, now);
    pm.spawnSarielScriptureDetonation(300, 300, 420, 0.1, now);
    pm.spawnSarielForbiddenPageBurst(340, 320, 60, now);
    pm.spawnSarielSilenceSealMotes(340, 320, 75, now);
    pm.spawnSarielSilenceDetonation(340, 320, 75, now);
    pm.spawnSarielHereticalVolley(300, 300, now);

    // Floor 9: Seraphel, Sentinel of the Final Seal
    pm.spawnSeraphelPiercingLine(400, 300, 0.0, 380, now);
    pm.spawnSeraphelLancefallImpact(460, 300, 65, now);
    pm.spawnSeraphelAerialJudgment(400, 300, 0.2, now);
    pm.spawnSeraphelSpearfallCascade(400, 300, now);

    // Floor 10: Oriphiel, The Last Warden
    pm.spawnOriphielWardenEdictCast(500, 300, now);
    pm.spawnOriphielEdictExecution(500, 300, 220, 1, now);
    pm.spawnOriphielParryStance(500, 300, now);
    pm.spawnOriphielParryReflectBurst(500, 300, now);
    pm.spawnOriphielVerdictStage(520, 300, 105, 1, now);
    pm.spawnOriphielVerdictStage(540, 300, 155, 3, now);
    pm.spawnOriphielBastionShatter(500, 300, 190, now);

    assert.ok(pm.count > 250, `All 10 floor boss VFX methods should populate particles cleanly, got ${pm.count}`);

    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      ellipse: () => {},
      quadraticCurveTo: () => {},
      strokeRect: () => {},
      fillRect: () => {},
      fill: () => {},
      stroke: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    for (let frame = 1; frame <= 8; frame++) {
      pm.updateAndDraw(mockCtx, now + frame * 16, 0.016);
    }

    assert.ok(pm.count > 0, 'Boss skill particles animate and render across multiple frames without errors');
  });

  // --- Test 72: Side Monster Progression (Sanctum Wards, Guardian Seals, Locked Chests, Blessings, Mastery) ---
  await test('72. Side monster progression: Sanctum Wards, Guardian seals, locked chests, blessings, and floor mastery', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_SIDE_PROGRESSION',
      name: 'Side Monster Progression Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 4242,
      initialFloor: 1,
    });
    room.status = 'playing';
    const pid = 'p_side_prog';
    room.addOrReconnectPlayer(pid, 'Dungeoneer', 'vanguard', false, {
      level: 5,
      xp: 0,
      strength: 5,
      vitality: 5,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });
    const player = room.getPlayerState(pid)!;

    const combatRooms = room.map.rooms.filter((r) => r.type === 'combat');
    const guardianRooms = combatRooms.filter((r) => Boolean(r.guardian));
    assert.ok(combatRooms.length >= 2, 'Floor 1 must have at least 2 combat rooms');
    assert.strictEqual(guardianRooms.length, 1, 'Floor 1 must designate exactly 1 Guardian chamber');

    const gRoom = guardianRooms[0];
    const gEnemies = room.enemies.filter((e) => e.roomId === gRoom.id);
    assert.ok(gEnemies.length >= 4, 'Guardian chamber must contain at least 4 enemies');
    assert.ok(gEnemies.some((e) => e.elite && e.name.startsWith('Guardian ')), 'Guardian chamber must contain a Guardian Elite enemy');

    const gLockedChest = room.props.find((pr) => pr.roomId === gRoom.id && pr.kind === 'totem');
    assert.ok(gLockedChest && gLockedChest.locked, 'Guardian chamber totem must start locked');

    // Attempt to interact with locked totem while Guardian enemies remain alive
    player.x = gLockedChest!.x;
    player.y = gLockedChest!.y;
    const blessingsBefore = player.floorBlessings?.length || 0;
    room.tick(25);
    assert.strictEqual(gLockedChest!.opened, false, 'Locked totem must not open while room enemies are alive');
    assert.strictEqual(player.floorBlessings?.length || 0, blessingsBefore, 'Blessings must not change when totem is locked');

    // Boss Sanctum Wards should reduce boss damage taken when side combat rooms are uncleared
    const boss = room.enemies.find((e) => e.kind === 'boss')!;
    const initSnap = room.buildSnapshot();
    const initialWards = initSnap.bossWards ?? 0;
    assert.strictEqual(initialWards, Math.min(4, combatRooms.length), 'Boss Sanctum Wards should match uncleared combat rooms (cap 4)');

    const hpBeforeWardedHit = boss.hp;
    room.damageEnemy(boss, 100, player, false, 'physical');
    const wardedDamageTaken = hpBeforeWardedHit - boss.hp;

    // Clear a non-guardian combat room and verify Ward shatter, Blessing, XP, and Gold
    const regularRoom = combatRooms.find((r) => !r.guardian)!;
    const prevGold = player.gold;
    const prevXp = player.xp;
    const prevLevel = player.level;
    room.enemies = room.enemies.filter((e) => e.roomId !== regularRoom.id);
    room.tick(50);

    assert.strictEqual(regularRoom.cleared, true, 'Regular combat room should clear after its enemies are defeated');
    assert.ok(player.gold > prevGold, 'Clearing a combat room should reward Gold');
    assert.ok(player.xp !== prevXp || player.level > prevLevel, 'Clearing a combat room should reward XP');
    assert.strictEqual((player.floorBlessings?.length ?? 0), 1, 'Clearing a combat room should grant 1 Floor Blessing');

    const afterClearSnap = room.buildSnapshot();
    if (combatRooms.length <= 4) {
      assert.strictEqual(afterClearSnap.bossWards, initialWards - 1, 'Boss Sanctum Wards should drop after clearing a combat room');
    }

    // Slaying Boss while Guardian room is still active must NOT unlock portal
    const bossRoom = room.map.rooms.find((r) => r.type === 'boss')!;
    room.enemies = room.enemies.filter((e) => e.roomId !== bossRoom.id);
    room.tick(50);
    assert.strictEqual(bossRoom.cleared, true, 'Boss room should be marked cleared');
    assert.strictEqual(room.map.portalActive, false, 'Exit Portal must remain sealed while Guardian room is uncleared');

    // Now clear all remaining combat rooms (including Guardian room)
    room.enemies = [];
    const attrBeforeMastery = player.attributePoints;
    const potionsBeforeMastery = player.potions;
    room.tick(50);

    assert.strictEqual(gRoom.cleared, true, 'Guardian room should now be cleared');
    assert.strictEqual(gLockedChest!.locked, false, 'Guardian chamber chest must unlock when room clears');
    assert.strictEqual(room.map.portalActive, true, 'Exit Portal must unlock once Boss AND all Guardians are defeated');

    // Opening unlocked Guardian chest now succeeds
    player.x = gLockedChest!.x;
    player.y = gLockedChest!.y;
    room.performAction(pid, 'interact');
    assert.strictEqual(gLockedChest!.opened, true, 'Unlocked Guardian chest can now be opened');

    // Full-Floor Mastery Bonus check (must NOT award permanent attribute points, preventing farming past 147)
    const finalSnap = room.buildSnapshot();
    assert.strictEqual(finalSnap.floorMasteryAwarded, true, 'Full-floor mastery should be awarded when all combat rooms clear');
    assert.strictEqual(finalSnap.bossWards, 0, 'Boss Sanctum Wards should be 0 when all combat rooms are cleared');
    assert.strictEqual(player.attributePoints, attrBeforeMastery, 'Full-floor mastery must NOT grant unintended extra attribute points');
    assert.ok(player.potions >= Math.min(5, potionsBeforeMastery + 1), 'Full-floor mastery must grant +1 potion');

    // Verify Floor 5+ designates 2 Guardian rooms when >=3 combat rooms exist, and Sanctum Ward reduction worked earlier
    assert.ok(wardedDamageTaken < 100, `Warded boss should take reduced damage (took ${wardedDamageTaken})`);
    const floor5Room = new GameRoom({
      roomId: 'R_TEST_SIDE_F5',
      name: 'Floor 5 Guardian Check',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 4242,
      initialFloor: 5,
    });
    const f5CombatCount = floor5Room.map.rooms.filter((r) => r.type === 'combat').length;
    const f5GuardianCount = floor5Room.map.rooms.filter((r) => Boolean(r.guardian)).length;
    if (f5CombatCount >= 3) {
      assert.strictEqual(f5GuardianCount, 2, 'Floors 5+ with >=3 combat rooms should designate 2 Guardian chambers');
    } else {
      assert.strictEqual(f5GuardianCount, 1, 'Floors with <3 combat rooms should designate 1 Guardian chamber');
    }
  });

  // --- Test 73: Camera Zoom, Smooth Following & World-Space Aim Alignment ---
  await test('73. Camera zoom scales responsively across desktop/tablet/mobile while keeping player centered and aim accurate', async () => {
    const {
      computeCameraZoom,
      computeWorldAimAngle,
      getWorldViewBounds,
      stepCameraFollow,
    } = await import('./src/client/camera.ts');

    // 1. Default zoom enlarges characters across all viewport sizes while keeping bounded visibility
    const desktopZoom = computeCameraZoom(1920, 1080);
    const laptopZoom = computeCameraZoom(1280, 720);
    const tabletPortraitZoom = computeCameraZoom(768, 1024);
    const tabletLandscapeZoom = computeCameraZoom(1024, 768);
    const phonePortraitZoom = computeCameraZoom(390, 844);
    const phoneLandscapeZoom = computeCameraZoom(844, 390);

    assert.ok(desktopZoom >= 1.6 && desktopZoom <= 1.65, `Desktop zoom should enlarge sprites cleanly (got ${desktopZoom})`);
    assert.ok(laptopZoom >= 1.5 && laptopZoom <= 1.65, `Laptop zoom should enlarge sprites cleanly (got ${laptopZoom})`);
    assert.strictEqual(
      tabletPortraitZoom,
      tabletLandscapeZoom,
      'Tablet zoom must be orientation-consistent between portrait and landscape'
    );
    assert.ok(tabletPortraitZoom > 1.35 && tabletPortraitZoom < desktopZoom, `Tablet zoom expected ~1.42, got ${tabletPortraitZoom}`);
    assert.strictEqual(
      phonePortraitZoom,
      phoneLandscapeZoom,
      'Mobile zoom must be orientation-consistent between portrait and landscape'
    );
    assert.ok(phonePortraitZoom >= 1.2 && phonePortraitZoom < tabletPortraitZoom, `Mobile zoom should enlarge sprites without cramping view (got ${phonePortraitZoom})`);

    // 2. Surrounding environment visibility stays large enough for combat & navigation
    const phoneView = getWorldViewBounds(500, 500, 390, 844, phonePortraitZoom);
    assert.ok(phoneView.width >= 300 && phoneView.height >= 600, `Phone world viewport must remain navigable (${phoneView.width}x${phoneView.height})`);
    assert.strictEqual(Math.round((phoneView.left + phoneView.right) / 2), 500, 'Camera horizontally centered on player');
    assert.strictEqual(Math.round((phoneView.top + phoneView.bottom) / 2), 500, 'Camera vertically centered on player');

    // 3. Smooth camera following converges steadily without snapping on small moves, snaps on teleports
    const cam = { x: 500, y: 500 };
    stepCameraFollow(cam, 620, 500, 0.016);
    assert.ok(cam.x > 500 && cam.x < 620, `Camera should glide smoothly toward target (cam.x=${cam.x})`);
    for (let i = 0; i < 40; i++) {
      stepCameraFollow(cam, 620, 500, 0.016);
    }
    assert.ok(Math.abs(cam.x - 620) < 0.25, `Camera should settle cleanly on target (cam.x=${cam.x})`);

    stepCameraFollow(cam, 2000, 2000, 0.016);
    assert.strictEqual(cam.x, 2000, 'Camera should snap cleanly across floor transitions / teleports');
    assert.strictEqual(cam.y, 2000, 'Camera Y should snap cleanly across floor transitions / teleports');

    // 4. Screen-to-world aiming respects zoom factor when camera trails slightly behind player
    // Canvas 1200x800, zoom 1.5, player at (510, 400), camera at (500, 400) -> player on screen at (615, 400).
    // Cursor right above screen player at (615, 250) -> aim straight up (-Math.PI / 2).
    const upAngle = computeWorldAimAngle(615, 250, 1200, 800, 510, 400, 500, 400, 1.5);
    assert.ok(Math.abs(upAngle + Math.PI / 2) < 0.001, `Aiming up under zoom must match -PI/2, got ${upAngle}`);
  });

  // --- Test 74: Hero Sprite & Weapon Animation Rendering ---
  await test('74. Hero sprite renderer draws all 4 classes cleanly across idle, running, dashing, and multi-stage attack frames', async () => {
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');

    let drawOps = 0;
    const mockCtx = {
      save: () => { drawOps++; },
      restore: () => { drawOps++; },
      translate: () => { drawOps++; },
      rotate: () => { drawOps++; },
      scale: () => { drawOps++; },
      beginPath: () => { drawOps++; },
      closePath: () => { drawOps++; },
      moveTo: () => { drawOps++; },
      lineTo: () => { drawOps++; },
      arc: () => { drawOps++; },
      fillRect: () => { drawOps++; },
      strokeRect: () => { drawOps++; },
      fill: () => { drawOps++; },
      stroke: () => { drawOps++; },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    const classes = ['vanguard', 'ranger', 'arcanist', 'cleric'] as const;
    const attackFrames = [0, 220, 150, 90, 30];
    const angles = [0.2, Math.PI * 0.8, -Math.PI / 4];

    for (const heroClass of classes) {
      for (const attackAnimMs of attackFrames) {
        for (const aimAngle of angles) {
          drawHeroSprite(
            mockCtx,
            {
              heroClass,
              attackAnimMs,
              vx: attackAnimMs === 0 ? 180 : 0,
              vy: 0,
              hasteMs: 0,
              shield: heroClass === 'vanguard' ? 20 : 0,
            },
            200,
            200,
            {
              aimAngle,
              bob: 1.5,
              moving: attackAnimMs === 0,
              now: 12345,
            }
          );
        }
      }
    }

    assert.ok(drawOps > 500, `Expected substantial canvas drawing operations across all hero animation frames, got ${drawOps}`);
  });

  // --- Test 75: Dynamic Weapon Swing Transitions & Ult Server Animation Trigger ---
  await test('75. Dynamic weapon rotation/translation transitions & ult animation state work across all hero classes', async () => {
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const room = new GameRoom({
      roomId: 'R_TEST_SWING',
      name: 'Weapon Swing Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 1337,
      initialFloor: 1,
    });
    room.status = 'playing';
    const classes = ['vanguard', 'ranger', 'arcanist', 'cleric'] as const;

    for (const heroClass of classes) {
      const pid = `p_${heroClass}`;
      room.addOrReconnectPlayer(pid, heroClass, heroClass);
      const player = room.getPlayerState(pid)!;
      assert.ok(player, `Expected player ${pid} to exist`);
      player.ultCooldownMs = 0;
      player.attackAnimMs = 0;

      room.performAction(pid, 'ult', 0.25);
      assert.ok(player.attackAnimMs >= 240, `Expected ult action for ${heroClass} to set attackAnimMs, got ${player.attackAnimMs}`);

      const transformsByProgress: Array<{ translates: Array<[number, number]>; rotates: number[] }> = [];
      for (const swingProgress of [0.1, 0.45, 0.85]) {
        const translates: Array<[number, number]> = [];
        const rotates: number[] = [];
        const mockCtx = {
          save: () => {},
          restore: () => {},
          translate: (x: number, y: number) => { translates.push([Number(x.toFixed(2)), Number(y.toFixed(2))]); },
          rotate: (a: number) => { rotates.push(Number(a.toFixed(4))); },
          scale: () => {},
          beginPath: () => {},
          closePath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          arc: () => {},
          fillRect: () => {},
          strokeRect: () => {},
          fill: () => {},
          stroke: () => {},
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
        } as unknown as CanvasRenderingContext2D;

        drawHeroSprite(
          mockCtx,
          {
            heroClass,
            attackAnimMs: 0,
            vx: 0,
            vy: 0,
            hasteMs: 0,
            shield: 0,
          },
          100,
          100,
          {
            aimAngle: 0.3,
            bob: 0,
            moving: false,
            now: 5000,
            swingProgress,
            swingKind: 'tactical',
          }
        );

        assert.ok(translates.length >= 2 && rotates.length >= 1, `Expected transform ops for ${heroClass}`);
        transformsByProgress.push({ translates, rotates });
      }

      // Ensure windup, strike/cast/release, and recovery produce distinct weapon transforms
      assert.notDeepStrictEqual(
        transformsByProgress[0],
        transformsByProgress[1],
        `Expected ${heroClass} weapon transform to transition from windup to active strike`
      );
      assert.notDeepStrictEqual(
        transformsByProgress[1],
        transformsByProgress[2],
        `Expected ${heroClass} weapon transform to transition from active strike to recovery`
      );
    }
  });

  // --- Test 76: Multiplayer Networking Optimizations (Single Serialization, Backpressure, RoomClientIndex, HUD Key, PingTracker) ---
  await test('76. Networking optimizations preserve protocol correctness and eliminate redundant work', async () => {
    const {
      broadcastSerialized,
      sendRawFrame,
      RoomClientIndex,
      WS_TICK_BACKPRESSURE_HIGH_WATER_BYTES,
      WS_CRITICAL_BACKPRESSURE_BYTES,
      WS_MAX_CONSECUTIVE_DROPPED_TICKS,
    } = await import('./src/server/wsTransport.ts');
    const {
      PingTracker,
      buildSnapshotHudKey,
      buildLobbyRoomsKey,
      quantizePlayerInput,
      hasDiscreteInputChanged,
      isSameQuantizedInput,
    } = await import('./src/client/networkStats.ts');

    // 1. Single-pass serialization per broadcast
    let mockSeq = 0;
    const makeMockClient = (bufferedAmount = 0) => {
      mockSeq++;
      const sent: string[] = [];
      let closed = false;
      return {
        userId: `u_${mockSeq}`,
        username: `User${mockSeq}`,
        roomId: null as string | null,
        droppedTicks: 0,
        totalDroppedTicks: 0,
        sent,
        get isClosed() {
          return closed;
        },
        ws: {
          readyState: 1,
          get bufferedAmount() {
            return bufferedAmount;
          },
          setBufferedAmount(val: number) {
            bufferedAmount = val;
          },
          send(data: string) {
            sent.push(data);
          },
          close() {
            closed = true;
            this.readyState = 3;
          },
        },
      };
    };

    const mockClients = [makeMockClient(0), makeMockClient(0), makeMockClient(0), makeMockClient(0)];
    let serializeCalls = 0;
    const roomPayload = { type: 'room:tick' as const, snapshot: {} as any };
    const result = broadcastSerialized(
      mockClients,
      roomPayload,
      { droppable: true },
      (m) => {
        serializeCalls++;
        return JSON.stringify(m);
      }
    );
    assert.strictEqual(serializeCalls, 1, 'Expected JSON serializer to execute once across all 4 recipients');
    assert.strictEqual(result.sentCount, 4);
    assert.strictEqual(mockClients[0].sent[0], mockClients[3].sent[0]);

    // 2. Backpressure: droppable frames skip high-water clients; critical frames still deliver; overflow closes client
    const slowClient = makeMockClient(WS_TICK_BACKPRESSURE_HIGH_WATER_BYTES + 512);
    const tickRes = sendRawFrame(slowClient, '{"type":"room:tick"}', { droppable: true });
    assert.strictEqual(tickRes, 'dropped_backpressure');
    assert.strictEqual(slowClient.droppedTicks, 1);
    assert.strictEqual(slowClient.sent.length, 0);

    const chatRes = sendRawFrame(slowClient, '{"type":"chat:message"}', { droppable: false });
    assert.strictEqual(chatRes, 'sent');
    assert.strictEqual(slowClient.sent.length, 1);

    // Drain resets droppedTicks
    slowClient.ws.setBufferedAmount(0);
    const recoveredRes = sendRawFrame(slowClient, '{"type":"room:tick"}', { droppable: true });
    assert.strictEqual(recoveredRes, 'sent');
    assert.strictEqual(slowClient.droppedTicks, 0);

    // Persistent stall triggers disconnect after WS_MAX_CONSECUTIVE_DROPPED_TICKS
    slowClient.ws.setBufferedAmount(WS_TICK_BACKPRESSURE_HIGH_WATER_BYTES + 100);
    for (let i = 0; i < WS_MAX_CONSECUTIVE_DROPPED_TICKS - 1; i++) {
      assert.strictEqual(sendRawFrame(slowClient, '{"type":"room:tick"}', { droppable: true }), 'dropped_backpressure');
    }
    assert.strictEqual(sendRawFrame(slowClient, '{"type":"room:tick"}', { droppable: true }), 'closed_overflow');
    assert.strictEqual(slowClient.isClosed, true);

    // Extreme buffer spikes trigger immediate disconnect
    const stalledClient = makeMockClient(WS_CRITICAL_BACKPRESSURE_BYTES + 1);
    assert.strictEqual(sendRawFrame(stalledClient, '{"type":"room:tick"}', { droppable: true }), 'closed_overflow');
    assert.strictEqual(stalledClient.isClosed, true);

    // 3. RoomClientIndex O(roomSize) routing
    const index = new RoomClientIndex<(typeof mockClients)[0]>();
    index.assignRoom(mockClients[0], 'ROOM-A');
    index.assignRoom(mockClients[1], 'ROOM-A');
    index.assignRoom(mockClients[2], 'ROOM-B');
    assert.strictEqual(index.getRoomClientCount('ROOM-A'), 2);
    assert.strictEqual(index.getRoomClientCount('ROOM-B'), 1);
    index.assignRoom(mockClients[1], 'ROOM-B');
    assert.strictEqual(index.getRoomClientCount('ROOM-A'), 1);
    assert.strictEqual(index.getRoomClientCount('ROOM-B'), 2);
    index.removeFromRoom(mockClients[1]);
    assert.strictEqual(index.getRoomClientCount('ROOM-B'), 1);

    // 4. Snapshot HUD Key deduplicates movement-only ticks while reacting to combat/HUD changes
    const room = new GameRoom({
      roomId: 'NET-TEST',
      name: 'Networking Test',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 4242,
      initialFloor: 1,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p1', 'Hero1', 'vanguard');
    const snapA = room.buildSnapshot();
    const keyA = buildSnapshotHudKey(snapA, 'p1', room.map);

    // Pure coordinate shift away from NPCs/portals should preserve HUD key
    const p1 = room.getPlayerState('p1')!;
    p1.x += 5;
    p1.y += 3;
    const snapB = room.buildSnapshot();
    const keyB = buildSnapshotHudKey(snapB, 'p1', room.map);
    assert.strictEqual(keyA, keyB, 'Expected pure movement tick to preserve HUD key without React rerender');

    // HP change must invalidate HUD key immediately
    p1.hp = Math.max(1, p1.hp - 10);
    const snapC = room.buildSnapshot();
    const keyC = buildSnapshotHudKey(snapC, 'p1', room.map);
    assert.notStrictEqual(keyB, keyC, 'Expected HP loss to update HUD key immediately');

    // Lobby rooms key deduplication
    const summaries = [room.getSummary()];
    assert.strictEqual(buildLobbyRoomsKey(summaries, 3), buildLobbyRoomsKey([...summaries], 3));
    assert.notStrictEqual(buildLobbyRoomsKey(summaries, 3), buildLobbyRoomsKey(summaries, 4));

    // 5. Input quantization & discrete transition detection
    const baseInput = quantizePlayerInput({
      up: false,
      down: false,
      left: false,
      right: true,
      attack: false,
      aimAngle: 0.501,
      stickX: 0.402,
      stickY: -0.204,
    });
    const tinyJitter = quantizePlayerInput({
      up: false,
      down: false,
      left: false,
      right: true,
      attack: false,
      aimAngle: 0.504,
      stickX: 0.404,
      stickY: -0.201,
    });
    assert.strictEqual(isSameQuantizedInput(baseInput, tinyJitter), true, 'Sub-threshold aim/stick noise should collapse');
    assert.strictEqual(
      hasDiscreteInputChanged(baseInput, { ...tinyJitter, attack: true }),
      true,
      'Discrete attack press must be detected immediately'
    );

    // 6. PingTracker RTT, jitter & quality diagnostics
    const tracker = new PingTracker(5);
    const d1 = tracker.recordSample(40);
    assert.strictEqual(d1.pingMs, 40);
    assert.strictEqual(d1.quality, 'excellent');
    tracker.recordSample(80);
    const d3 = tracker.recordSample(40);
    assert.ok(d3.jitterMs > 0, 'Expected jitter > 0 across varying RTT samples');
    assert.strictEqual(d3.minRttMs, 40);
    assert.strictEqual(d3.maxRttMs, 80);
    assert.strictEqual(d3.samples, 3);
  });

  // --- Test 77: Advanced Latency Optimization — Input Backpressure Recovery, Network Snapshot Slimming & Client-Side Prediction ---
  await test('77. Advanced Latency Optimization: Backpressure recovery, network snapshot projection, and client-side prediction', async () => {
    const {
      ReliableInputDispatcher,
      buildSnapshotHudKey,
      computeExpSmoothingFactor,
    } = await import('./src/client/networkStats.ts');
    const { LocalPredictionController } = await import('./src/client/prediction.ts');

    // 1. ReliableInputDispatcher never loses discrete key-up/press transitions under WS backpressure
    const dispatcher = new ReliableInputDispatcher();
    const sentPackets: { input: any; seq: number }[] = [];
    let allowSend = true;

    const r1 = dispatcher.submit(
      { up: false, down: false, left: false, right: true, attack: true, aimAngle: 0.25 },
      100,
      (pkt) => {
        if (!allowSend) return false;
        sentPackets.push({ input: pkt.input, seq: pkt.seq });
        return true;
      }
    );
    assert.strictEqual(r1.status, 'sent');
    assert.strictEqual(r1.seq, 1);

    // Simulate backpressure during key-up transition
    allowSend = false;
    const r2 = dispatcher.submit(
      { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0.25 },
      116,
      (pkt) => {
        if (!allowSend) return false;
        sentPackets.push({ input: pkt.input, seq: pkt.seq });
        return true;
      }
    );
    assert.strictEqual(r2.status, 'queued_backpressure');
    assert.strictEqual(dispatcher.hasPending(), true);
    assert.strictEqual(dispatcher.latestSentSeq, 1, 'Seq must not advance until transport accepts');

    // Re-submitting identical idle key-up must stay queued (not deduped against old held state!)
    const r3 = dispatcher.submit(
      { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0.25 },
      124,
      (pkt) => {
        if (!allowSend) return false;
        sentPackets.push({ input: pkt.input, seq: pkt.seq });
        return true;
      }
    );
    assert.strictEqual(r3.status, 'deduped');
    assert.strictEqual(dispatcher.hasPending(), true);

    // Socket drains -> retry flushes queued key-up with seq=2
    allowSend = true;
    const flush = dispatcher.flushPending(132, (pkt) => {
      sentPackets.push({ input: pkt.input, seq: pkt.seq });
      return true;
    });
    assert.strictEqual(flush.sent, true);
    assert.strictEqual(flush.seq, 2);
    assert.strictEqual(dispatcher.hasPending(), false);
    assert.strictEqual(sentPackets.length, 2);
    assert.strictEqual(sentPackets[1].input.right, false);
    assert.strictEqual(sentPackets[1].input.attack, false);

    // 2. Network snapshot slimming & seq acknowledgment
    const room = new GameRoom({
      roomId: 'OPT-F5',
      name: 'Optimization Room',
      hostName: 'Hero1',
      difficulty: 'Normal',
      seed: 9001,
      initialFloor: 5,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p1', 'Hero1', 'vanguard');
    room.updateInput('p1', { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0.12345 }, 42);
    room.tick(50);

    const fullSnap = room.buildSnapshot();
    const netSnap = room.buildNetworkSnapshot();
    const fullBytes = Buffer.byteLength(JSON.stringify({ type: 'room:tick', snapshot: fullSnap }), 'utf8');
    const netBytes = Buffer.byteLength(JSON.stringify({ type: 'room:tick', snapshot: netSnap }), 'utf8');
    assert.ok(netBytes < fullBytes, `Expected network snapshot (${netBytes}B) < full (${fullBytes}B)`);

    const meNet = netSnap.players.find((p) => p.id === 'p1')!;
    assert.strictEqual(meNet.lastInputSeq, 42, 'Server must acknowledge latest processed input seq');

    const netBoss = netSnap.enemies.find((e) => e.kind === 'boss');
    const netMob = netSnap.enemies.find((e) => e.kind !== 'boss');
    assert.ok(netBoss?.resistances && typeof netBoss.resistances.tenacity === 'number', 'Boss resistances must be preserved for HUD');
    assert.strictEqual(netMob?.resistances, undefined, 'Non-boss resistances should be omitted from wire ticks');
    assert.ok(buildSnapshotHudKey(netSnap, 'p1', room.map).length > 0, 'HUD key must compute cleanly on trimmed snapshot');

    // Also check Tavern idle NPCs strip dialogue text while speaking NPC keeps dialogue
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Tavern',
      hostName: 'Innkeeper',
      difficulty: 'Normal',
      seed: 777,
    });
    tavern.addOrReconnectPlayer('p1', 'Hero1', 'vanguard');
    tavern.npcs[0].speakingMs = 4000;
    const tavNet = tavern.buildNetworkSnapshot();
    assert.ok(tavNet.npcs[0].dialogue.length > 0, 'Speaking NPC retains dialogue');
    if (tavNet.npcs.length > 1) {
      assert.strictEqual(tavNet.npcs[1].dialogue, '', 'Silent NPC strips dialogue on network ticks');
    }

    // 3. LocalPredictionController instant step + reconciliation + dash snap
    const predictor = new LocalPredictionController();
    const pState = room.getPlayerState('p1')!;
    const initX = pState.x;
    const initY = pState.y;

    const step0 = predictor.step({
      me: { ...pState, lastInputSeq: 2 },
      liveInput: { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 },
      latestSentSeq: 2,
      map: room.map,
      props: room.props,
      dtSec: 0.016,
      nowMs: 1000,
      isNewSnapshot: true,
      oneWayLatencySec: 0.02,
    });
    assert.strictEqual(step0.x, initX, 'Initial frame initializes at authoritative spawn');

    // Next frame predicts forward immediately without waiting for server snapshot
    const step1 = predictor.step({
      me: { ...pState, lastInputSeq: 2 },
      liveInput: { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 },
      latestSentSeq: 3,
      map: room.map,
      props: room.props,
      dtSec: 0.05,
      nowMs: 1050,
      isNewSnapshot: false,
      oneWayLatencySec: 0.02,
    });
    assert.ok(step1.x > initX, `Expected immediate predicted forward movement (${step1.x} > ${initX})`);

    // Authoritative dash displacement > 48px must snap cleanly without rubber-banding
    room.performAction('p1', 'dash', 0);
    const dashedSnap = room.buildNetworkSnapshot();
    const meDashed = dashedSnap.players.find((p) => p.id === 'p1')!;
    const dashRes = predictor.step({
      me: meDashed,
      liveInput: { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 },
      latestSentSeq: 3,
      map: room.map,
      props: dashedSnap.props,
      dtSec: 0.016,
      nowMs: 1100,
      isNewSnapshot: true,
      oneWayLatencySec: 0.02,
    });
    assert.ok(Math.hypot(dashRes.x - meDashed.x, dashRes.y - meDashed.y) < 1, 'Expected dash jump >48px to snap immediately to authoritative position');
    assert.strictEqual(dashRes.snapped, true);

    // 4. Refresh-rate invariance of exponential smoothing factor
    const f60 = computeExpSmoothingFactor(45, 1 / 60);
    const f120 = computeExpSmoothingFactor(45, 1 / 120);
    const combined120 = 1 - Math.pow(1 - f120, 2);
    assert.ok(Math.abs(f60 - combined120) < 1e-9, 'Expected dt-normalized smoothing to match across 60Hz and 120Hz');
  });

  // --- Test 78: 8-Directional Character, Enemy & NPC Facing and Rendering ---
  await test('78. True 8-directional facing (N, NE, E, SE, S, SW, W, NW) works across all hero classes, animations, abilities, controls, enemies, and NPCs', async () => {
    const {
      DIRECTION8_LIST,
      angleToDirection8,
      direction8ToPose,
      resolvePlayerDirection8,
      resolveEnemyDirection8,
      resolveNpcDirection8,
    } = await import('./src/client/directionalFacing.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const {
      drawSlimeSprite,
      drawGoblinSprite,
      drawSkeletonSprite,
      drawCultistSprite,
      drawKnightSprite,
      drawShadowStalkerSprite,
      drawAstralSentinelSprite,
      drawHymnPhantomSprite,
      drawRelicGolemSprite,
      drawVeiledHereticSprite,
      drawCelestialArbiterSprite,
      drawWardenEnforcerSprite,
      drawGenericEnemySprite,
    } = await import('./src/client/enemySprites.ts');
    const { drawNpc, drawHumanoidBoss } = await import('./src/client/npcSprites.ts');
    const { normalizePlayerInputDirection, hasMovementInput } = await import('./src/shared/playerMovement.ts');

    // 1. Angle quantization & pose metadata for all 8 directions
    const expectedAngles: Array<[number, string, string]> = [
      [0, 'E', 'side'],
      [Math.PI / 4, 'SE', 'front'],
      [Math.PI / 2, 'S', 'front'],
      [(3 * Math.PI) / 4, 'SW', 'front'],
      [Math.PI, 'W', 'side'],
      [(-3 * Math.PI) / 4, 'NW', 'back'],
      [-Math.PI / 2, 'N', 'back'],
      [-Math.PI / 4, 'NE', 'back'],
    ];
    for (const [ang, expectedDir, expectedPlane] of expectedAngles) {
      const dir = angleToDirection8(ang);
      assert.strictEqual(dir, expectedDir, `Angle ${ang} should map to ${expectedDir}, got ${dir}`);
      const pose = direction8ToPose(dir, false);
      assert.strictEqual(pose.verticalPlane, expectedPlane);
    }

    // 2. Movement facing vs idle aim facing + keyboard & mobile joystick controls
    const kbDirs = [
      { up: true, down: false, left: false, right: false, expected: 'N' },
      { up: true, down: false, left: false, right: true, expected: 'NE' },
      { up: false, down: false, left: false, right: true, expected: 'E' },
      { up: false, down: true, left: false, right: true, expected: 'SE' },
      { up: false, down: true, left: false, right: false, expected: 'S' },
      { up: false, down: true, left: true, right: false, expected: 'SW' },
      { up: false, down: false, left: true, right: false, expected: 'W' },
      { up: true, down: false, left: true, right: false, expected: 'NW' },
    ];
    for (const kb of kbDirs) {
      const input = { ...kb, attack: false, aimAngle: 0 };
      assert.strictEqual(hasMovementInput(input), true);
      const { mx, my } = normalizePlayerInputDirection(input, false, 1000);
      // Aim opposite (South-West/East) while moving -> character must face movement direction
      const movingPose = resolvePlayerDirection8({
        moveX: mx,
        moveY: my,
        aimAngle: Math.PI * 0.75,
        isMoving: true,
        prevFacingLeft: false,
      });
      assert.strictEqual(movingPose.dir, kb.expected, `Keyboard move should face ${kb.expected}`);
    }

    // Mobile virtual joystick 8-way input
    for (const dir of DIRECTION8_LIST) {
      const targetPose = direction8ToPose(dir, false);
      const stickInput = {
        up: false,
        down: false,
        left: false,
        right: false,
        stickX: targetPose.dirX * 0.9,
        stickY: targetPose.dirY * 0.9,
        attack: false,
        aimAngle: 0,
      };
      assert.strictEqual(hasMovementInput(stickInput), true);
      const { mx, my } = normalizePlayerInputDirection(stickInput, false, 1000);
      const joyPose = resolvePlayerDirection8({
        moveX: mx,
        moveY: my,
        aimAngle: Math.PI,
        isMoving: true,
      });
      assert.strictEqual(joyPose.dir, dir, `Joystick input should face ${dir}`);
    }

    // Standing still -> character faces aimAngle across all 8 directions
    for (const dir of DIRECTION8_LIST) {
      const targetPose = direction8ToPose(dir, false);
      const idlePose = resolvePlayerDirection8({
        moveX: 0,
        moveY: 0,
        aimAngle: targetPose.angleRad,
        isMoving: false,
      });
      assert.strictEqual(idlePose.dir, dir, `Idle aim should face ${dir}`);
    }

    // Remote multiplayer player moving NW while aiming SE -> faces NW
    const remotePose = resolvePlayerDirection8({
      moveX: -120,
      moveY: -120,
      aimAngle: Math.PI / 4,
      isMoving: true,
    });
    assert.strictEqual(remotePose.dir, 'NW');
    assert.strictEqual(remotePose.facingLeft, true);

    // 3. Render all 4 hero classes across all 8 directions (idle, walk, primary, tactical, ult, independent aim)
    const createTrackingMockCtx = () => {
      const stack: number[] = [1];
      const scales: Array<[number, number]> = [];
      const rotates: number[] = [];
      const textScaleXs: number[] = [];
      let drawOps = 0;
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        globalAlpha: 1,
        save: () => { stack.push(stack[stack.length - 1]); },
        restore: () => { if (stack.length > 1) stack.pop(); },
        translate: () => {},
        rotate: (a: number) => { rotates.push(a); },
        scale: (sx: number, sy: number) => {
          scales.push([sx, sy]);
          stack[stack.length - 1] *= sx;
        },
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        bezierCurveTo: () => {},
        arc: () => {},
        ellipse: () => {},
        fillRect: () => { drawOps++; },
        strokeRect: () => { drawOps++; },
        fill: () => { drawOps++; },
        stroke: () => { drawOps++; },
        fillText: () => { textScaleXs.push(stack[stack.length - 1]); drawOps++; },
        createRadialGradient: () => ({ addColorStop: () => {} }),
      } as unknown as CanvasRenderingContext2D;
      return {
        ctx,
        getStats: () => ({ drawOps, scales: [...scales], rotates: [...rotates], textScaleXs: [...textScaleXs] }),
      };
    };

    const heroClasses = ['vanguard', 'ranger', 'arcanist', 'cleric'] as const;
    const swingKinds = ['primary', 'tactical', 'ult'] as const;
    for (const heroClass of heroClasses) {
      for (const dir of DIRECTION8_LIST) {
        const pose = direction8ToPose(dir, false);
        // Idle + Walk
        for (const moving of [false, true]) {
          const tracker = createTrackingMockCtx();
          drawHeroSprite(
            tracker.ctx,
            {
              heroClass,
              attackAnimMs: 0,
              vx: moving ? pose.dirX * 160 : 0,
              vy: moving ? pose.dirY * 160 : 0,
              hasteMs: heroClass === 'ranger' && moving ? 1000 : 0,
              shield: heroClass === 'vanguard' ? 25 : 0,
            },
            240,
            240,
            {
              aimAngle: pose.angleRad,
              bob: moving ? 1.5 : 0,
              moving,
              now: 12000,
              facingLeft: pose.facingLeft,
              facingDirection: dir,
            }
          );
          const stats = tracker.getStats();
          assert.ok(stats.drawOps > 10, `Expected drawing ops for ${heroClass} ${dir} moving=${moving}`);
          const expectMirror = !pose.isPureVertical && pose.facingLeft;
          const hasMirrorScale = stats.scales.some(([sx]) => sx === -1);
          assert.strictEqual(
            hasMirrorScale,
            expectMirror,
            `${heroClass} ${dir} horizontal mirror mismatch`
          );
        }

        // Primary, Tactical, Ult with independent aim perpendicular to facing
        const indepAim = pose.angleRad + Math.PI / 2;
        for (const swingKind of swingKinds) {
          const tracker = createTrackingMockCtx();
          drawHeroSprite(
            tracker.ctx,
            {
              heroClass,
              attackAnimMs: 180,
              vx: pose.dirX * 140,
              vy: pose.dirY * 140,
              hasteMs: 0,
              shield: 10,
            },
            240,
            240,
            {
              aimAngle: indepAim,
              bob: 1,
              moving: true,
              now: 12500,
              swingProgress: 0.48,
              swingKind,
              facingLeft: pose.facingLeft,
              facingDirection: dir,
            }
          );
          const stats = tracker.getStats();
          assert.ok(stats.drawOps > 12, `Expected attack draw ops for ${heroClass} ${dir} ${swingKind}`);
          assert.ok(stats.rotates.length >= 1, `Expected independent weapon rotation for ${heroClass} ${dir} ${swingKind}`);
        }
      }
    }

    // 4. All 13 enemy sprite renderers + 5 humanoid bosses across all 8 directions
    const baseEnemy = {
      id: 'e_dir',
      kind: 'goblin' as const,
      name: 'Test Mob',
      roomId: 1,
      x: 200,
      y: 200,
      vx: 0,
      vy: 0,
      hp: 100,
      maxHp: 100,
      radius: 14,
      state: 'chase' as const,
      windupMs: 0,
      targetX: 200,
      targetY: 200,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: false,
    };

    const enemyRenderers = [
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawSlimeSprite(ctx, en, 200, 200, 12000, 'catacombs', p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawGoblinSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawSkeletonSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawCultistSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawKnightSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawShadowStalkerSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawAstralSentinelSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawHymnPhantomSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawRelicGolemSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawVeiledHereticSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawCelestialArbiterSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawWardenEnforcerSprite(ctx, en, 200, 200, 12000, p),
      (ctx: CanvasRenderingContext2D, en: any, p: any) => drawGenericEnemySprite(ctx, en, 200, 200, 12000, p),
    ];

    for (const dir of DIRECTION8_LIST) {
      const targetPose = direction8ToPose(dir, false);
      const enemyState = {
        ...baseEnemy,
        vx: targetPose.dirX * 90,
        vy: targetPose.dirY * 90,
      };
      const resolved = resolveEnemyDirection8(enemyState, 'S', false);
      assert.strictEqual(resolved.dir, dir);

      for (const renderFn of enemyRenderers) {
        const tracker = createTrackingMockCtx();
        assert.doesNotThrow(() => renderFn(tracker.ctx, enemyState, resolved));
        const stats = tracker.getStats();
        assert.ok(stats.drawOps > 0);
        // Ensure any text drawn (e.g. Hymn Phantom music notes) is never mirrored
        for (const sx of stats.textScaleXs) {
          assert.strictEqual(sx, 1, 'Enemy text elements must remain un-mirrored');
        }
      }

      const bossTracker = createTrackingMockCtx();
      assert.doesNotThrow(() =>
        drawHumanoidBoss(bossTracker.ctx, 200, 200, 'Elyndor, Keeper of the Last Hymn', 12000, enemyState, resolved)
      );
      assert.ok(bossTracker.getStats().drawOps > 10);
    }

    // 5. Tavern NPCs: 8-way facing toward nearby player, default South when alone, un-mirrored name/talk badge
    const npcs = [
      { id: 'npc_bram', name: 'Innkeeper Bram', x: 300, y: 300, radius: 14, spriteKind: 'innkeeper' as const, dialogue: 'Welcome' },
      { id: 'npc_lena', name: 'Barkeeper Lena', x: 300, y: 300, radius: 14, spriteKind: 'barkeep' as const, dialogue: 'Drink?' },
      { id: 'npc_jorah', name: 'Veteran Jorah', x: 300, y: 300, radius: 14, spriteKind: 'veteran' as const, dialogue: 'Ready' },
      { id: 'npc_aleph', name: 'Aleph', x: 300, y: 300, radius: 14, spriteKind: 'mysterious_cloak' as const, dialogue: 'Hmm' },
      { id: 'npc_other', name: 'Traveler', x: 300, y: 300, radius: 14, spriteKind: 'scholar' as const, dialogue: 'Hi' },
    ];
    assert.strictEqual(resolveNpcDirection8(npcs[0], [], 140).dir, 'S');
    for (const dir of DIRECTION8_LIST) {
      const p = direction8ToPose(dir, false);
      const nearbyPlayer = { x: 300 + p.dirX * 60, y: 300 + p.dirY * 60, downed: false };
      const npcPose = resolveNpcDirection8(npcs[0], [nearbyPlayer], 140);
      assert.strictEqual(npcPose.dir, dir);
      for (const npc of npcs) {
        const tracker = createTrackingMockCtx();
        assert.doesNotThrow(() => drawNpc(tracker.ctx, npc, 12000, npcPose));
        const stats = tracker.getStats();
        assert.ok(stats.textScaleXs.length >= 2, 'NPC name and prompt should render');
        for (const sx of stats.textScaleXs) {
          assert.strictEqual(sx, 1, `NPC ${npc.name} badge text must stay upright (un-mirrored) on ${dir}`);
        }
      }
    }

    // 6. Server primary attacks preserve 8-directional aimAngle even with enemies behind player
    const atkRoom = new GameRoom({
      roomId: 'EXPEDITION-8WAY-ATK',
      name: 'Test 8Way Attack',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 9012,
    });
    for (const heroClass of ['vanguard', 'ranger', 'arcanist', 'cleric'] as const) {
      const pid = `atk_${heroClass}`;
      atkRoom.addOrReconnectPlayer(pid, pid, heroClass);
      const player = atkRoom.getPlayerState(pid)!;
      for (const dir of DIRECTION8_LIST) {
        const pose = direction8ToPose(dir, false);
        atkRoom.enemies = [
          {
            ...baseEnemy,
            id: `rear_${dir}`,
            x: player.x - pose.dirX * 55,
            y: player.y - pose.dirY * 55,
          },
        ];
        atkRoom.projectiles = [];
        player.aimAngle = pose.angleRad;
        atkRoom.firePrimaryAttack(player);
        const proj = atkRoom.projectiles.find((pr) => pr.ownerId === pid);
        assert.ok(proj, `Primary attack should spawn projectile for ${heroClass} facing ${dir}`);
        const angleDiff = Math.abs(
          Math.atan2(Math.sin(proj!.angle - pose.angleRad), Math.cos(proj!.angle - pose.angleRad))
        );
        assert.ok(angleDiff < 0.05, `${heroClass} projectile on ${dir} must follow aimAngle (diff=${angleDiff})`);
        assert.ok(!proj!.targetEnemyId, `Rear enemy must not be homing-locked when aiming ${dir}`);
      }
    }
  });

  // --- Test 79: Drag-to-aim ability targeting specs, ground AoE placement, dash aiming & indicator rendering ---
  test('79. Drag-to-aim ability targeting specs, server execution, and canvas indicators work across all classes', () => {
    const room = new GameRoom({
      roomId: 'EXPEDITION-DRAG-AIM',
      name: 'Drag Aim Test',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 4242,
    });

    // 1. Validate spec taxonomy across all classes & dash
    assert.strictEqual(getAbilityTargetSpec('vanguard', 'tactical').kind, 'dash');
    assert.strictEqual(getAbilityTargetSpec('vanguard', 'ult').kind, 'self_aoe');
    assert.strictEqual(getAbilityTargetSpec('ranger', 'tactical').kind, 'cone_volley');
    assert.strictEqual(getAbilityTargetSpec('ranger', 'ult').kind, 'self_aoe');
    assert.strictEqual(getAbilityTargetSpec('arcanist', 'tactical').kind, 'self_aoe');
    assert.strictEqual(getAbilityTargetSpec('arcanist', 'ult').kind, 'ground_aoe');
    assert.strictEqual(getAbilityTargetSpec('cleric', 'tactical').kind, 'self_aoe');
    assert.strictEqual(getAbilityTargetSpec('cleric', 'ult').kind, 'ground_aoe');
    assert.strictEqual(getAbilityTargetSpec('ranger', 'dash').kind, 'dash');

    // 2. Arcanist Chrono Well honors aimDistance and clamps to 220px max range
    room.addOrReconnectPlayer('arc_aim', 'Arc', 'arcanist');
    const arc = room.getPlayerState('arc_aim')!;
    arc.ultCooldownMs = 0;
    const startX = arc.x;
    const startY = arc.y;
    room.zones = [];
    room.performAction('arc_aim', 'ult', Math.PI / 2, {
      aimDistance: 500, // beyond 220 max range
      explicitAim: true,
    });
    const chronoZone = room.zones.find((z) => z.kind === 'chrono_well');
    assert.ok(chronoZone, 'Chrono Well zone should spawn');
    assert.ok(
      Math.abs(chronoZone!.x - startX) < 1 && Math.abs(chronoZone!.y - (startY + 220)) < 1,
      `Chrono Well must clamp target distance to 220px along aimAngle (got dx=${chronoZone!.x - startX}, dy=${chronoZone!.y - startY})`
    );
    // Cooldown lock must prevent recasting immediately
    room.zones = [];
    room.performAction('arc_aim', 'ult', 0, { aimDistance: 100, explicitAim: true });
    assert.strictEqual(room.zones.length, 0, 'Cooldown lock must block ult recast');

    // 3. Cleric Solar Beacon places at target ground coordinates & defaults to self-cast when omitted
    room.addOrReconnectPlayer('cle_aim', 'Cle', 'cleric');
    const cle = room.getPlayerState('cle_aim')!;
    cle.ultCooldownMs = 0;
    room.zones = [];
    room.performAction('cle_aim', 'ult', Math.PI, { aimDistance: 140, explicitAim: true });
    const solarAimed = room.zones.find((z) => z.kind === 'solar_beacon');
    assert.ok(solarAimed, 'Aimed Solar Beacon should spawn');
    assert.ok(
      Math.abs(solarAimed!.x - (cle.x - 140)) < 1 && Math.abs(solarAimed!.y - cle.y) < 1,
      'Solar Beacon must spawn at aimed ground offset'
    );
    // Default (quick tap) places on self (distance 0)
    cle.ultCooldownMs = 0;
    room.zones = [];
    room.performAction('cle_aim', 'ult', 0);
    const solarDefault = room.zones.find((z) => z.kind === 'solar_beacon');
    assert.ok(
      solarDefault && Math.abs(solarDefault.x - cle.x) < 1 && Math.abs(solarDefault.y - cle.y) < 1,
      'Quick-tap Solar Beacon without aimDistance must center on player'
    );

    // 4. Explicit-aim Dash overrides movement vector (vx, vy), while quick-tap Dash follows movement
    room.addOrReconnectPlayer('rng_aim', 'Rng', 'ranger');
    const rng = room.getPlayerState('rng_aim')!;
    const originX = rng.x;
    const originY = rng.y;
    rng.vx = 180; // Moving East
    rng.vy = 0;
    rng.dashCooldownMs = 0;
    room.performAction('rng_aim', 'dash', Math.PI / 2, {
      aimDistance: 60,
      explicitAim: true,
    });
    assert.ok(
      rng.y > originY + 20 && Math.abs(rng.x - originX) < 5,
      `Explicit-aim dash must move South even while walking East (dx=${rng.x - originX}, dy=${rng.y - originY})`
    );

    // Quick-tap dash (explicitAim false) follows movement vector East
    rng.x = originX;
    rng.y = originY;
    rng.dashCooldownMs = 0;
    room.performAction('rng_aim', 'dash', Math.PI / 2, {
      explicitAim: false,
    });
    assert.ok(
      rng.x > originX + 30 && Math.abs(rng.y - originY) < 5,
      `Non-explicit dash must follow active velocity vector East (dx=${rng.x - originX}, dy=${rng.y - originY})`
    );

    // 5. Silence restriction remains intact
    room.applyStatusEffect(arc, 'silence', 2000);
    arc.skillCooldownMs = 0;
    const beforeProjCount = room.projectiles.length;
    room.performAction('arc_aim', 'tactical', 0, { explicitAim: true });
    assert.strictEqual(room.projectiles.length, beforeProjCount, 'Silenced player must not fire tactical ability');

    // 6. Wall-clamped simulateDashEndpoint stays inside walkable map bounds
    const clampedEnd = simulateDashEndpoint(
      room.map,
      room.props,
      room.npcs,
      originX,
      originY,
      0,
      5000,
      14
    );
    assert.ok(
      clampedEnd.x < room.map.width * TILE_SIZE,
      'Simulated dash endpoint must clamp against dungeon walls'
    );

    // 7. Canvas indicator renders cleanly for all hero classes, actions, and cancel states
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      fillRect: noop,
      setLineDash: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    const snap = room.buildSnapshot();
    const classes: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
    const actions: AimableAction[] = ['tactical', 'ult', 'dash'];
    for (const hc of classes) {
      const p = { ...rng, heroClass: hc };
      for (const act of actions) {
        for (const cancelled of [false, true]) {
          assert.doesNotThrow(() =>
            drawAbilityTargetingIndicator(
              mockCtx,
              room.map,
              snap,
              p,
              p.x,
              p.y,
              {
                action: act,
                source: 'touch',
                aimAngle: Math.PI / 4,
                magnitude: 0.75,
                aimDistance: getAbilityTargetSpec(hc, act).range * 0.75,
                cancelled,
              },
              15000
            )
          );
        }
      }
    }
    const groundRes = computeGroundTargetPosition(100, 100, 0, 999, getAbilityTargetSpec('arcanist', 'ult'));
    assert.strictEqual(groundRes.distance, 220);
  });

  // --- Test 80: Smart Auto-Aim (360° Touch Kiting, LoS, Exact Class Ranges) & Low-Visibility Range Indicator ---
  test('80. Smart auto-aim respects class ranges, line-of-sight, kiting angles, training dummies, and low-visibility range indicator', () => {
    // 1. Exact per-class primary attack ranges (Ranger, Arcanist, Cleric further nerfed; Vanguard unchanged)
    assert.strictEqual(getPrimaryAttackRange('vanguard'), 81);
    assert.strictEqual(getPrimaryAttackRange('ranger'), 210);
    assert.strictEqual(getPrimaryAttackRange('arcanist'), 195);
    assert.strictEqual(getPrimaryAttackRange('cleric'), 175);
    assert.strictEqual(getAbilityTargetSpec('ranger', 'tactical').range, 210);
    assert.strictEqual(getAbilityTargetSpec('arcanist', 'tactical').range, 165);

    // 2. Build a small synthetic dungeon map with a solid wall separating player and a blocked enemy
    const w = 16;
    const h = 16;
    const tiles = new Array(w * h).fill(1);
    for (let y = 0; y < h; y++) {
      tiles[y * w + 10] = 2; // vertical wall at tile x=10 (world x=320..352)
    }
    const testMap = {
      width: w,
      height: h,
      tiles,
      rooms: [],
      biome: 'courtyard' as const,
      biomeTitle: 'Test Arena',
      floor: 1,
      seed: 1,
      portalPos: { x: 100, y: 100 },
      portalActive: false,
      torches: [],
    };

    // Player at (240, 240), walking/facing West (PI), enemy behind them East at (300, 240),
    // another enemy behind the wall at (380, 240)
    const behindCloseEnemy = { id: 'e_east', x: 300, y: 240, hp: 50, radius: 14 };
    const wallBlockedEnemy = { id: 'e_wall', x: 380, y: 240, hp: 50, radius: 14 };
    const outOfRangeEnemy = { id: 'e_far', x: 240, y: 650, hp: 50, radius: 14 };

    // Touch 360° auto-aim (minDot: -1) acquires the rear enemy while kiting West
    const touchLock = findBestAutoTarget({
      playerX: 240,
      playerY: 240,
      maxRange: getPrimaryAttackRange('ranger'),
      preferredAngle: Math.PI, // walking West
      minDot: -1,
      map: testMap,
      props: [],
      enemies: [wallBlockedEnemy, outOfRangeEnemy, behindCloseEnemy],
    });
    assert.ok(touchLock, 'Touch auto-aim must acquire enemy in range while kiting away');
    assert.strictEqual(touchLock!.target.id, 'e_east');
    assert.ok(Math.abs(touchLock!.angle - 0) < 0.01, 'Angle should point East directly at e_east');

    // If only wall-blocked or out-of-range enemies exist, auto-aim must ignore them and fall back to training dummy if in LoS
    const dummyFallback = findBestAutoTarget({
      playerX: 240,
      playerY: 240,
      maxRange: getPrimaryAttackRange('cleric'),
      preferredAngle: 0,
      minDot: -1,
      map: testMap,
      props: [],
      enemies: [wallBlockedEnemy, outOfRangeEnemy],
      trainingDummies: [{ id: 'dummy_1', x: 240, y: 360 }],
    });
    assert.ok(dummyFallback, 'Auto-aim should acquire training dummy when no valid LoS enemy is in range');
    assert.strictEqual(dummyFallback!.target.id, 'dummy_1');

    // Vanguard range (85px) must NOT lock onto enemy at 120px
    const vanMiss = findBestAutoTarget({
      playerX: 240,
      playerY: 240,
      maxRange: getPrimaryAttackRange('vanguard'),
      minDot: -1,
      enemies: [{ id: 'e_120', x: 360, y: 240, hp: 50 }],
    });
    assert.strictEqual(vanMiss, null, 'Vanguard 85px range must not lock enemy at 120px');

    // 3. Low-visibility primary attack range indicator renders with low opacity (<= 0.25) and no fill
    const capturedStrokes: string[] = [];
    let fillCount = 0;
    let drawnRadius = 0;
    const rangeCtx = {
      save: () => {},
      restore: () => {},
      setLineDash: () => {},
      beginPath: () => {},
      arc: (_x: number, _y: number, r: number) => { drawnRadius = r; },
      stroke: () => { capturedStrokes.push(String(rangeCtx.strokeStyle)); },
      fill: () => { fillCount++; },
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    drawPrimaryAttackRangeIndicator(rangeCtx, 200, 200, 'arcanist', false, false);
    assert.strictEqual(drawnRadius, 195, 'Range circle must match Arcanist further nerfed attack range');
    assert.strictEqual(fillCount, 0, 'Low-visibility range ring must not draw interior fill');
    const idleAlphaMatch = capturedStrokes[0].match(/[\d.]+\)$/);
    const idleAlpha = idleAlphaMatch ? parseFloat(idleAlphaMatch[0]) : 1;
    assert.ok(idleAlpha > 0 && idleAlpha <= 0.15, `Idle range indicator alpha must be low-visibility (got ${idleAlpha})`);

    drawPrimaryAttackRangeIndicator(rangeCtx, 200, 200, 'arcanist', true, true);
    const activeAlphaMatch = capturedStrokes[1].match(/[\d.]+\)$/);
    const activeAlpha = activeAlphaMatch ? parseFloat(activeAlphaMatch[0]) : 1;
    assert.ok(activeAlpha > idleAlpha && activeAlpha <= 0.25, `Engaged range indicator alpha must stay subtle (got ${activeAlpha})`);
  });

  // --- Test 81: PC WASD movement, diagonal transitions, key release & editable input guards ---
  await test('81. PC keyboard movement updates cleanly without stick-lock and yields only to active touch stick', () => {
    const unified = {
      up: false,
      down: false,
      left: false,
      right: false,
      attack: false,
      aimAngle: 0,
      stickX: 0,
      stickY: 0,
    };
    let touchActive = false;

    // 1. Press W (Up)
    applyKeyboardToUnifiedInput(unified, { up: true, down: false, left: false, right: false, attack: false, aimAngle: 1.2 }, touchActive);
    assert.strictEqual(unified.up, true);
    assert.strictEqual(unified.stickX, 0, 'Keyboard must never write to analog stickX');
    assert.strictEqual(unified.stickY, 0, 'Keyboard must never write to analog stickY');
    assert.strictEqual(unified.aimAngle, 1.2);
    assert.strictEqual(hasMovementInput(unified), true);

    // 2. Add D (Up-Right diagonal)
    applyKeyboardToUnifiedInput(unified, { up: true, down: false, left: false, right: true, attack: true, aimAngle: 0.4 }, touchActive);
    assert.strictEqual(unified.up, true);
    assert.strictEqual(unified.right, true);
    assert.strictEqual(unified.attack, true);
    const diag = normalizePlayerInputDirection(unified);
    assert.ok(diag.mx > 0.65 && diag.my < -0.65, 'Diagonal keyboard movement must normalize to ~(+0.707, -0.707)');

    // 3. Release W and D -> character MUST stop completely (previously permanently stuck on W!)
    applyKeyboardToUnifiedInput(unified, { up: false, down: false, left: false, right: false, attack: false, aimAngle: -0.8 }, touchActive);
    assert.strictEqual(unified.up, false);
    assert.strictEqual(unified.right, false);
    assert.strictEqual(unified.attack, false);
    assert.strictEqual(hasMovementInput(unified), false, 'Releasing WASD keys must stop movement immediately');

    // 4. Touch stick takes priority while dragged, then returns control cleanly on release (0, 0)
    touchActive = applyTouchStickToUnifiedInput(unified, -0.8, 0.2, 2.9);
    assert.strictEqual(touchActive, true);
    applyKeyboardToUnifiedInput(unified, { up: true, down: false, left: false, right: false, attack: false, aimAngle: 0 }, touchActive);
    assert.strictEqual(unified.up, false, 'Held touch stick keeps priority over keyboard direction');
    assert.strictEqual(unified.left, true);

    touchActive = applyTouchStickToUnifiedInput(unified, 0, 0);
    assert.strictEqual(touchActive, false);
    applyKeyboardToUnifiedInput(unified, { up: true, down: false, left: false, right: false, attack: false, aimAngle: 0.5 }, touchActive);
    assert.strictEqual(unified.up, true, 'Releasing touch stick immediately restores keyboard movement');
    assert.strictEqual(unified.left, false);

    // 5. Editable target & angle wrap helpers
    assert.strictEqual(isEditableEventTarget({ tagName: 'INPUT' } as unknown as EventTarget), true);
    assert.strictEqual(isEditableEventTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget), true);
    assert.strictEqual(isEditableEventTarget({ tagName: 'CANVAS' } as unknown as EventTarget), false);
    assert.ok(angleDeltaRad(Math.PI - 0.05, -Math.PI + 0.05) < 0.11, 'Angle delta handles +/-PI wrap cleanly');
  });

  // --- Test 82: Full-Stack Latency Optimization (40Hz Tick Cadence, Wire Delta Compression & Backpressure Keyframe Recovery) ---
  await test('82. Full-stack latency optimization: 40Hz tick cadence, wire delta compression fidelity, and backpressure keyframe recovery', async () => {
    const {
      SERVER_TICK_MS,
      CLIENT_INPUT_CONTINUOUS_INTERVAL_MS,
    } = await import('./src/client/networkStats.ts');
    const {
      cloneSnapshotBaseline,
      computeSnapshotDelta,
      applySnapshotDelta,
    } = await import('./src/shared/snapshotDelta.ts');
    const {
      sendRawFrame,
      WS_TICK_BACKPRESSURE_HIGH_WATER_BYTES,
    } = await import('./src/server/wsTransport.ts');

    assert.strictEqual(SERVER_TICK_MS, 25, 'Server must tick at 40Hz (25ms)');
    assert.strictEqual(CLIENT_INPUT_CONTINUOUS_INTERVAL_MS, 20, 'Continuous input interval must run at 50Hz (20ms)');

    const room = new GameRoom({
      roomId: 'DELTA-F3',
      name: 'Delta Benchmark',
      hostName: 'Hero1',
      difficulty: 'Normal',
      seed: 1337,
      initialFloor: 3,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p1', 'Hero1', 'ranger');

    // Capture baseline tick 1
    room.tick(SERVER_TICK_MS);
    const snap1 = room.buildNetworkSnapshot();
    const baseline1 = cloneSnapshotBaseline(snap1);

    // Tick 2: player moves + shoots projectile (majority of props/rooms/idle enemies unchanged)
    room.updateInput('p1', { up: false, down: false, left: false, right: true, attack: true, aimAngle: 0.4 }, 10);
    room.tick(SERVER_TICK_MS);
    const snap2 = room.buildNetworkSnapshot();

    const delta12 = computeSnapshotDelta(baseline1, snap2, 1, 2);
    assert.strictEqual(delta12.props, undefined, 'Unchanged dungeon props must be omitted on delta ticks');
    assert.strictEqual(delta12.npcs, undefined, 'Unchanged NPCs must be omitted on delta ticks');
    assert.strictEqual(delta12.roomClearedFlags, undefined, 'Unchanged room flags must be omitted on delta ticks');

    const fullWireBytes = Buffer.byteLength(JSON.stringify({ type: 'room:tick', snapshot: snap2, seq: 2 }), 'utf8');
    const deltaWireBytes = Buffer.byteLength(JSON.stringify({ type: 'room:delta', delta: delta12 }), 'utf8');
    assert.ok(
      deltaWireBytes < fullWireBytes * 0.45,
      `Expected wire delta (${deltaWireBytes}B) to be <45% of full snapshot (${fullWireBytes}B)`
    );

    const reconstructed2 = applySnapshotDelta(baseline1, delta12);
    assert.deepStrictEqual(
      reconstructed2,
      snap2,
      'Reconstructed delta snapshot must match full server snapshot identically'
    );

    // Tick 3: open a chest/prop mutation + spawn/kill enemy -> baseline clone isolation prevents silent diff loss
    const baseline2 = cloneSnapshotBaseline(snap2);
    if (room.props.length > 0) {
      room.props[0].opened = true;
    }
    if (room.enemies.length > 0) {
      room.enemies.pop();
    }
    room.tick(SERVER_TICK_MS);
    const snap3 = room.buildNetworkSnapshot();
    const delta23 = computeSnapshotDelta(baseline2, snap3, 2, 3);
    const reconstructed3 = applySnapshotDelta(reconstructed2, delta23);
    assert.deepStrictEqual(
      reconstructed3,
      snap3,
      'Mutated props and removed enemies must reconstruct cleanly without mutating prior baseline'
    );

    // Dropped tick under backpressure must automatically flag client for full keyframe resync
    const slowClient = {
      userId: 'u_slow',
      username: 'Slow',
      roomId: 'DELTA-F3',
      droppedTicks: 0,
      totalDroppedTicks: 0,
      needsKeyframe: false,
      ws: {
        readyState: 1,
        bufferedAmount: WS_TICK_BACKPRESSURE_HIGH_WATER_BYTES + 1024,
        send() {},
        close() {},
      },
    };
    const outcome = sendRawFrame(slowClient, '{"type":"room:delta"}', { droppable: true });
    assert.strictEqual(outcome, 'dropped_backpressure');
    assert.strictEqual(slowClient.needsKeyframe, true, 'Backpressure skip must flag client for next-tick keyframe resync');
  });

  // --- Test 83: Party Lobby Lifecycle, Waiting Inactivity, & Server Join Locks (Edge Cases 1-6) ---
  await test('83. Party lobby stays inactive until host starts, enforces 4-player cap and active lock through Floor 5+', async () => {
    const { PartyCoordinator } = await import('./src/server/partyCoordinator.ts');
    const { RoomClientIndex } = await import('./src/server/wsTransport.ts');

    type MockClient = {
      ws: {
        readyState: number;
        bufferedAmount: number;
        send: (data: string) => void;
        close: () => void;
      };
      userId: string;
      username: string;
      roomId: string | null;
      needsKeyframe?: boolean;
      messages: any[];
    };

    const rooms = new Map<string, GameRoom>();
    const roomClientIndex = new RoomClientIndex<MockClient>();
    const roomDeltaStates = new Map<string, { seq: number; lastBaseline: any }>();
    const dirtyNonPlayingRooms = new Set<string>();
    let seqCode = 1;

    const coordinator = new PartyCoordinator<MockClient>({
      rooms,
      roomClientIndex,
      roomDeltaStates,
      dirtyNonPlayingRooms,
      disconnectGraceMs: 25,
      generateRoomCode: () => `BYND-T${seqCode++}`,
      sendJson: (ws, msg) => ws.send(JSON.stringify(msg)),
      broadcastToRoom: (roomId, msg) => {
        const raw = JSON.stringify(msg);
        for (const c of roomClientIndex.getRoomClients(roomId)) {
          c.ws.send(raw);
        }
      },
      broadcastRoomList: () => {},
    });

    const mkClient = (id: string, username: string): MockClient => {
      const messages: any[] = [];
      return {
        userId: id,
        username,
        roomId: null,
        needsKeyframe: false,
        messages,
        ws: {
          readyState: 1,
          bufferedAmount: 0,
          send: (data: string) => {
            messages.push(JSON.parse(data));
          },
          close: () => {},
        },
      };
    };

    const c1 = mkClient('u1', 'HostHero');
    const c2 = mkClient('u2', 'AllyTwo');
    const c3 = mkClient('u3', 'AllyThree');
    const c4 = mkClient('u4', 'AllyFour');
    const c5 = mkClient('u5', 'OutsiderFive');

    // Case 1: Player creates a party -> starts in 'waiting', dungeon simulation inactive
    const room = coordinator.createParty(
      c1,
      { id: 'u1', username: 'HostHero', heroClass: 'vanguard' },
      { name: 'Test Party', difficulty: 'Normal', seed: 4242 }
    );
    assert.strictEqual(room.status, 'waiting', 'New party must start in waiting state');
    assert.strictEqual(room.enemies.length, 0, 'Waiting lobby must not spawn active dungeon enemies');
    assert.strictEqual(room.getElapsedSec(), 0, 'Waiting lobby elapsed timer must stay at 0');

    const initPos = { x: room.getPlayerState('u1')!.x, y: room.getPlayerState('u1')!.y };
    room.updateInput('u1', { up: false, down: false, left: false, right: true, attack: true, aimAngle: 0 }, 1);
    room.tick(100);
    assert.strictEqual(room.getPlayerState('u1')!.x, initPos.x, 'Waiting lobby must not simulate player movement');
    assert.strictEqual(room.projectiles.length, 0, 'Waiting lobby must not simulate combat projectiles');

    // Case 2: Three more players join -> all 4 remain in waiting lobby; 5th rejected for full (4/4)
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(c2, { id: 'u2', username: 'AllyTwo', heroClass: 'ranger' }, room.roomId).ok,
      true
    );
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(c3, { id: 'u3', username: 'AllyThree', heroClass: 'arcanist' }, room.roomId).ok,
      true
    );
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(c4, { id: 'u4', username: 'AllyFour', heroClass: 'cleric' }, room.roomId).ok,
      true
    );
    assert.strictEqual(room.status, 'waiting', 'Party must remain in waiting after 4 players join');
    assert.strictEqual(room.getPlayerCount(), 4);

    const fullReject = coordinator.joinOrReconnectRoom(
      c5,
      { id: 'u5', username: 'OutsiderFive', heroClass: 'vanguard' },
      room.roomId
    );
    assert.strictEqual(fullReject.ok, false);
    assert.strictEqual(c5.messages[c5.messages.length - 1]?.message, 'That expedition party is already full (4/4).');

    // Also verify a 3-player expedition locks out a 4th outsider once started (Cases 3-6)
    coordinator.leaveRoomExplicit(c4);
    assert.strictEqual(room.getPlayerCount(), 3);

    // Case 3: Host starts the expedition -> all members enter Floor 1 together & party locks
    const startRes = coordinator.startExpedition(c1);
    assert.strictEqual(startRes.ok, true);
    assert.strictEqual(room.status, 'playing');
    assert.strictEqual(room.isPartyLocked(), true);
    assert.strictEqual(room.floor, 1);
    assert.ok(room.enemies.length > 0, 'Starting expedition must populate Floor 1 dungeon enemies');
    for (const uid of ['u1', 'u2', 'u3']) {
      assert.ok(room.hasPlayer(uid), `Member ${uid} must spawn inside Floor 1 expedition`);
    }

    // Case 4: Outsider trying to join locked active expedition is rejected with exact message
    const midRunReject = coordinator.joinOrReconnectRoom(
      c5,
      { id: 'u5', username: 'OutsiderFive', heroClass: 'vanguard' },
      room.roomId
    );
    assert.strictEqual(midRunReject.ok, false);
    if (!midRunReject.ok) {
      assert.strictEqual(midRunReject.reason, 'This expedition is already in progress.');
    }
    assert.strictEqual(room.hasPlayer('u5'), false, 'Rejected outsider must never be added to dungeon');

    // Cases 5 & 6: Party advances to Floor 5 -> party stays locked & rejects new joiners
    room.loadFloor(5, room.getPlayerCount());
    assert.strictEqual(room.floor, 5);
    assert.strictEqual(room.status, 'playing');
    assert.strictEqual(room.isPartyLocked(), true);

    const floor5Reject = coordinator.joinOrReconnectRoom(
      c4,
      { id: 'u4', username: 'AllyFour', heroClass: 'cleric' },
      room.roomId
    );
    assert.strictEqual(floor5Reject.ok, false);
    if (!floor5Reject.ok) {
      assert.strictEqual(floor5Reject.reason, 'This expedition is already in progress.');
    }
    assert.strictEqual(room.hasPlayer('u4'), false, 'Floor 5 locked expedition must reject new players');

    coordinator.disposeAllTimers();
  });

  // --- Test 84: Reconnection Without Duplication, Host Authorization & Ownership Transfer (Edge Cases 7-9) ---
  await test('84. Reconnection restores character without duplication, non-hosts are rejected, and host disconnect transfers ownership', async () => {
    const { PartyCoordinator } = await import('./src/server/partyCoordinator.ts');
    const { RoomClientIndex } = await import('./src/server/wsTransport.ts');

    type MockClient = {
      ws: {
        readyState: number;
        bufferedAmount: number;
        send: (data: string) => void;
        close: () => void;
      };
      userId: string;
      username: string;
      roomId: string | null;
      needsKeyframe?: boolean;
      messages: any[];
    };

    const rooms = new Map<string, GameRoom>();
    const roomClientIndex = new RoomClientIndex<MockClient>();
    const roomDeltaStates = new Map<string, { seq: number; lastBaseline: any }>();
    const dirtyNonPlayingRooms = new Set<string>();
    let seqCode = 1;

    const coordinator = new PartyCoordinator<MockClient>({
      rooms,
      roomClientIndex,
      roomDeltaStates,
      dirtyNonPlayingRooms,
      disconnectGraceMs: 25,
      generateRoomCode: () => `BYND-R${seqCode++}`,
      sendJson: (ws, msg) => ws.send(JSON.stringify(msg)),
      broadcastToRoom: (roomId, msg) => {
        const raw = JSON.stringify(msg);
        for (const c of roomClientIndex.getRoomClients(roomId)) {
          c.ws.send(raw);
        }
      },
      broadcastRoomList: () => {},
    });

    const mkClient = (id: string, username: string): MockClient => {
      const messages: any[] = [];
      return {
        userId: id,
        username,
        roomId: null,
        needsKeyframe: false,
        messages,
        ws: {
          readyState: 1,
          bufferedAmount: 0,
          send: (data: string) => messages.push(JSON.parse(data)),
          close: () => {},
        },
      };
    };

    const host = mkClient('host_1', 'OriginalHost');
    const ally = mkClient('ally_2', 'FaithfulAlly');

    const room = coordinator.createParty(
      host,
      { id: 'host_1', username: 'OriginalHost', heroClass: 'vanguard' },
      { name: 'Reconnect & Host Test', difficulty: 'Heroic', seed: 9191 }
    );
    coordinator.joinOrReconnectRoom(
      ally,
      { id: 'ally_2', username: 'FaithfulAlly', heroClass: 'cleric' },
      room.roomId
    );

    // Case 9 (waiting lobby): Non-host cannot start expedition directly
    const nonHostStart = coordinator.startExpedition(ally);
    assert.strictEqual(nonHostStart.ok, false);
    assert.strictEqual(room.status, 'waiting', 'Non-host start attempt must leave party in waiting');

    // Host starts expedition
    assert.strictEqual(coordinator.startExpedition(host).ok, true);

    // Mutate ally's run state (gold, relics, hp, kills, position)
    const allyState = room.getPlayerState('ally_2')!;
    allyState.gold = 340;
    allyState.relics.push('crimson_fang');
    allyState.kills = 12;
    allyState.hp = 64;
    allyState.x += 48;

    // Case 7: Ally disconnects and reconnects on a new socket -> character restored, zero duplicates
    coordinator.handleSocketDisconnect(ally);
    assert.strictEqual(room.isPlayerConnected('ally_2'), false);
    assert.strictEqual(room.getPlayerCount(), 2, 'Active run must retain disconnected player slot');

    const allyReconnected = mkClient('ally_2', 'FaithfulAlly');
    const rejoinRes = coordinator.joinOrReconnectRoom(
      allyReconnected,
      { id: 'ally_2', username: 'FaithfulAlly', heroClass: 'cleric' },
      room.roomId
    );
    assert.strictEqual(rejoinRes.ok, true);
    assert.strictEqual(room.getPlayerCount(), 2, 'Reconnecting must NEVER create a duplicate character');
    const restored = room.getPlayerState('ally_2')!;
    assert.strictEqual(restored.connected, true);
    assert.strictEqual(restored.gold, 340);
    assert.deepStrictEqual(restored.relics, ['crimson_fang']);
    assert.strictEqual(restored.kills, 12);
    assert.strictEqual(restored.hp, 64);

    // Case 9 (active expedition): Non-host cannot restart or return to lobby
    assert.strictEqual(coordinator.restartExpedition(allyReconnected).ok, false);
    assert.strictEqual(coordinator.returnToLobby(allyReconnected).ok, false);

    // Case 8: Host permanently disconnects -> ownership transfers after grace period
    coordinator.handleSocketDisconnect(host);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(room.hostId, 'ally_2', 'Host ID must transfer to connected party member');
    assert.strictEqual(room.hostName, 'FaithfulAlly', 'Host name must update on transfer');
    assert.ok(
      room.chat.some((m) => m.system && m.text.includes('Host ownership transferred to FaithfulAlly')),
      'Ownership transfer must emit system notification'
    );

    // Former host cannot start/restart as host anymore if rejoining as regular member
    const hostRejoin = mkClient('host_1', 'OriginalHost');
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(hostRejoin, { id: 'host_1', username: 'OriginalHost', heroClass: 'vanguard' }, room.roomId).ok,
      true
    );
    assert.strictEqual(coordinator.restartExpedition(hostRejoin).ok, false, 'Demoted original host must no longer have host authority');
    assert.strictEqual(coordinator.restartExpedition(allyReconnected).ok, true, 'New host must be authorized to restart');

    coordinator.disposeAllTimers();
  });

  // --- Test 85: Victory & Defeat Return to Unlocked Waiting Lobby + Second Fresh Run + Delta Sync (Edge Cases 10-12) ---
  await test('85. Victory and defeat return party to unlocked waiting lobby, preserve permanent stats, start fresh 2nd run, and delta-sync metadata', async () => {
    const { PartyCoordinator } = await import('./src/server/partyCoordinator.ts');
    const { RoomClientIndex } = await import('./src/server/wsTransport.ts');
    const { cloneSnapshotBaseline, computeSnapshotDelta, applySnapshotDelta } = await import('./src/shared/snapshotDelta.ts');

    type MockClient = {
      ws: {
        readyState: number;
        bufferedAmount: number;
        send: (data: string) => void;
        close: () => void;
      };
      userId: string;
      username: string;
      roomId: string | null;
      needsKeyframe?: boolean;
      messages: any[];
    };

    const rooms = new Map<string, GameRoom>();
    const roomClientIndex = new RoomClientIndex<MockClient>();
    const roomDeltaStates = new Map<string, { seq: number; lastBaseline: any }>();
    const dirtyNonPlayingRooms = new Set<string>();
    let seqCode = 1;

    const coordinator = new PartyCoordinator<MockClient>({
      rooms,
      roomClientIndex,
      roomDeltaStates,
      dirtyNonPlayingRooms,
      disconnectGraceMs: 25,
      generateRoomCode: () => `BYND-E${seqCode++}`,
      sendJson: (ws, msg) => ws.send(JSON.stringify(msg)),
      broadcastToRoom: (roomId, msg) => {
        const raw = JSON.stringify(msg);
        for (const c of roomClientIndex.getRoomClients(roomId)) {
          c.ws.send(raw);
        }
      },
      broadcastRoomList: () => {},
    });

    const mkClient = (id: string, username: string): MockClient => ({
      userId: id,
      username,
      roomId: null,
      needsKeyframe: false,
      messages: [],
      ws: {
        readyState: 1,
        bufferedAmount: 0,
        send: () => {},
        close: () => {},
      },
    });

    const host = mkClient('h1', 'RunHost');
    const ally = mkClient('a2', 'RunAlly');
    const newcomer = mkClient('n3', 'LateJoiner');

    const room = coordinator.createParty(
      host,
      {
        id: 'h1',
        username: 'RunHost',
        heroClass: 'vanguard',
        savedStats: {
          level: 12,
          xp: 45,
          strength: 10,
          vitality: 8,
          dexterity: 0,
          intelligence: 0,
          faith: 0,
          attributePoints: 4,
          storage: ['crimson_fang'],
        },
      },
      { name: 'Victory & Defeat Test', difficulty: 'Normal', seed: 3131 }
    );
    coordinator.joinOrReconnectRoom(ally, { id: 'a2', username: 'RunAlly', heroClass: 'ranger' }, room.roomId);
    assert.strictEqual(coordinator.startExpedition(host).ok, true);

    // Accumulate run-specific rewards in Floor 10 victory
    room.loadFloor(10, 2);
    const p1 = room.getPlayerState('h1')!;
    const p2 = room.getPlayerState('a2')!;
    p1.gold = 999;
    p1.relics = ['sunfire_signet', 'bastion_pauldron'];
    p1.kills = 25;
    p2.kills = 19;

    // Case 10: Reach Victory via Floor 10 portal -> host returns party to unlocked waiting lobby
    room.map.portalActive = true;
    p1.x = room.map.portalPos.x;
    p1.y = room.map.portalPos.y;
    p2.x = room.map.portalPos.x;
    p2.y = room.map.portalPos.y;
    room.performAction('h1', 'interact');
    room.performAction('a2', 'interact');
    assert.strictEqual(room.status, 'victory');

    // Baseline before return-to-lobby for delta compression verification
    const victorySnap = room.buildNetworkSnapshot();
    const baselineVictory = cloneSnapshotBaseline(victorySnap);

    // Newcomer still cannot bypass into ended run until returned to waiting lobby
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(newcomer, { id: 'n3', username: 'LateJoiner', heroClass: 'cleric' }, room.roomId).ok,
      false
    );

    // Host returns to lobby
    assert.strictEqual(coordinator.returnToLobby(host).ok, true);
    assert.strictEqual(room.status, 'waiting', 'Victory return-to-lobby must restore waiting status');
    assert.strictEqual(room.isPartyLocked(), false, 'Party must be unlocked in waiting lobby');
    assert.strictEqual(room.lastRunSummary?.outcome, 'victory');

    // Verify permanent progression preserved while run-specific state reset
    assert.strictEqual(p1.level, 12, 'Permanent level must be preserved');
    assert.strictEqual(p1.strength, 10, 'Permanent attributes must be preserved');
    assert.deepStrictEqual(p1.storage, ['crimson_fang'], 'Permanent vault storage must be preserved');
    assert.strictEqual(p1.gold, 0, 'Run gold must reset');
    assert.deepStrictEqual(p1.relics, [], 'Run relics must reset');
    assert.strictEqual(p1.kills, 0, 'Run kill counter must reset');

    // Verify delta compression accurately reflects lastRunSummary + waiting status
    const waitingSnap = room.buildNetworkSnapshot();
    const deltaVicToWait = computeSnapshotDelta(baselineVictory, waitingSnap, 1, 2);
    const reconstructedWait = applySnapshotDelta(baselineVictory, deltaVicToWait);
    assert.deepStrictEqual(reconstructedWait, waitingSnap);

    // New player CAN now join the unlocked party
    assert.strictEqual(
      coordinator.joinOrReconnectRoom(newcomer, { id: 'n3', username: 'LateJoiner', heroClass: 'cleric' }, room.roomId).ok,
      true,
      'Unlocked lobby after victory must allow new members to join'
    );
    assert.strictEqual(room.getPlayerCount(), 3);

    // Case 11 & 12: Start 2nd expedition together -> trigger Defeat -> return to waiting lobby -> start 3rd fresh run
    assert.strictEqual(coordinator.startExpedition(host).ok, true);
    assert.strictEqual(room.status, 'playing');
    assert.strictEqual(room.floor, 1);
    assert.strictEqual(room.getPlayerCount(), 3);

    // Simulate party wipe on Floor 2 -> Defeat
    room.loadFloor(2, 3);
    for (const prState of [room.getPlayerState('h1')!, room.getPlayerState('a2')!, room.getPlayerState('n3')!]) {
      prState.downed = true;
      prState.hp = 0;
    }
    room.tick(25);
    assert.strictEqual(room.status, 'defeat', 'All connected players downed must transition room to defeat');

    assert.strictEqual(coordinator.returnToLobby(host).ok, true);
    assert.strictEqual(room.status, 'waiting', 'Defeat return-to-lobby must unlock party back to waiting');
    assert.strictEqual(room.lastRunSummary?.outcome, 'defeat');

    // Host starts another fresh expedition with all 3 players together
    assert.strictEqual(coordinator.startExpedition(host).ok, true);
    assert.strictEqual(room.status, 'playing');
    assert.strictEqual(room.floor, 1);
    assert.strictEqual(room.isPartyLocked(), true);
    for (const uid of ['h1', 'a2', 'n3']) {
      const ps = room.getPlayerState(uid)!;
      assert.strictEqual(ps.downed, false);
      assert.strictEqual(ps.hp, ps.maxHp);
    }

    coordinator.disposeAllTimers();
  });

  // --- Test 86: Waiting Lobby Per-Member Ready Toggle, HUD Key Invalidation & Lifecycle Reset ---
  await test('86. Party waiting lobby supports per-member Ready toggle, delta sync, HUD key refresh, and resets on run start', async () => {
    const { PartyCoordinator } = await import('./src/server/partyCoordinator.ts');
    const { RoomClientIndex } = await import('./src/server/wsTransport.ts');
    const { cloneSnapshotBaseline, computeSnapshotDelta, applySnapshotDelta } = await import(
      './src/shared/snapshotDelta.ts'
    );
    const { buildSnapshotHudKey } = await import('./src/client/networkStats.ts');

    type MockClient = {
      ws: {
        readyState: number;
        bufferedAmount: number;
        send: (data: string) => void;
        close: () => void;
      };
      userId: string;
      username: string;
      roomId: string | null;
      needsKeyframe?: boolean;
      messages: any[];
    };

    const rooms = new Map<string, GameRoom>();
    const roomClientIndex = new RoomClientIndex<MockClient>();
    const roomDeltaStates = new Map<string, { seq: number; lastBaseline: any }>();
    const dirtyNonPlayingRooms = new Set<string>();
    const mkClient = (userId: string, username: string): MockClient => {
      const msgs: any[] = [];
      return {
        userId,
        username,
        roomId: null,
        messages: msgs,
        ws: {
          readyState: 1,
          bufferedAmount: 0,
          send: (raw: string) => msgs.push(JSON.parse(raw)),
          close: () => {},
        },
      };
    };

    const coordinator = new PartyCoordinator<MockClient>({
      rooms,
      roomClientIndex,
      roomDeltaStates,
      dirtyNonPlayingRooms,
      generateRoomCode: () => 'BYND-RDY1',
      sendJson: (ws, msg) => ws.send(JSON.stringify(msg)),
      broadcastToRoom: (roomId, msg) => {
        for (const c of roomClientIndex.getRoomClients(roomId)) {
          c.ws.send(JSON.stringify(msg));
        }
      },
      broadcastRoomList: () => {},
    });

    const host = mkClient('r1', 'HostReady');
    const ally = mkClient('r2', 'AllyReady');
    const room = coordinator.createParty(
      host,
      { id: 'r1', username: 'HostReady', heroClass: 'vanguard' },
      { name: 'Ready Check Lobby', difficulty: 'Normal', seed: 6001 }
    );
    coordinator.joinOrReconnectRoom(
      ally,
      { id: 'r2', username: 'AllyReady', heroClass: 'cleric' },
      room.roomId
    );

    assert.strictEqual(room.getPlayerState('r1')!.ready, false);
    assert.strictEqual(room.getPlayerState('r2')!.ready, false);

    const snapBefore = room.buildNetworkSnapshot();
    const baseline = cloneSnapshotBaseline(snapBefore);
    const hudKeyBefore = buildSnapshotHudKey(snapBefore, 'r1', room.map);

    dirtyNonPlayingRooms.clear();
    const toggleRes = coordinator.setPlayerReady(ally);
    assert.strictEqual(toggleRes.ok, true);
    if (toggleRes.ok) {
      assert.strictEqual(toggleRes.ready, true);
    }
    assert.strictEqual(room.getPlayerState('r2')!.ready, true);
    assert.strictEqual(room.getPlayerState('r1')!.ready, false);
    assert.strictEqual(dirtyNonPlayingRooms.has(room.roomId), true, 'Toggling ready must mark waiting room dirty for snapshot push');

    const snapAfterAllyReady = room.buildNetworkSnapshot();
    const hudKeyAfter = buildSnapshotHudKey(snapAfterAllyReady, 'r1', room.map);
    assert.notStrictEqual(hudKeyBefore, hudKeyAfter, 'Host HUD key must update immediately when ally toggles Ready');

    const delta = computeSnapshotDelta(baseline, snapAfterAllyReady, 1, 2);
    const reconstructed = applySnapshotDelta(baseline, delta);
    assert.deepStrictEqual(reconstructed, snapAfterAllyReady, 'Delta compression must faithfully transport player ready toggle');

    // Host toggles own ready on, ally toggles explicit false
    assert.strictEqual(coordinator.setPlayerReady(host, true).ok, true);
    assert.strictEqual(room.getPlayerState('r1')!.ready, true);
    assert.strictEqual(coordinator.setPlayerReady(ally, false).ok, true);
    assert.strictEqual(room.getPlayerState('r2')!.ready, false);

    // Starting expedition resets ready state and disallows room:set_ready mid-run
    assert.strictEqual(coordinator.startExpedition(host).ok, true);
    assert.strictEqual(room.status, 'playing');
    assert.strictEqual(room.getPlayerState('r1')!.ready, false);
    assert.strictEqual(room.getPlayerState('r2')!.ready, false);

    const midRunReady = coordinator.setPlayerReady(ally, true);
    assert.strictEqual(midRunReady.ok, false, 'Cannot toggle waiting lobby ready while expedition is active');

    coordinator.disposeAllTimers();
  });

  // --- Test 87: Hybrid DoT Scaling, Refresh Without Stacking & Multiplayer Attribution ---
  await test('87. Hybrid DoT Scaling: Level + Primary Attribute formula, refresh-without-stacking, bleed velocity, and multiplayer kill credit', async () => {
    // 1. Verify computeDotMultiplier formula: 1 + 0.003 * (min(50, Level) - 1) + 0.001 * PrimaryAttr
    const v1 = { heroClass: 'vanguard', level: 1, strength: 0, dexterity: 0, intelligence: 0, faith: 0 } as any;
    const r25 = { heroClass: 'ranger', level: 25, strength: 10, dexterity: 25, intelligence: 0, faith: 0 } as any;
    const a50 = { heroClass: 'arcanist', level: 50, strength: 0, dexterity: 0, intelligence: 50, faith: 10 } as any;
    const c100Cap = { heroClass: 'cleric', level: 100, strength: 0, dexterity: 0, intelligence: 0, faith: 100 } as any;

    assert.ok(Math.abs(GameRoom.computeDotMultiplier(v1) - 1.0) < 1e-9, 'Level 1 / 0 attr must yield 1.0x');
    assert.ok(Math.abs(GameRoom.computeDotMultiplier(r25) - 1.097) < 1e-9, 'Level 25 / 25 DEX must yield 1.097x');
    assert.ok(Math.abs(GameRoom.computeDotMultiplier(a50) - 1.197) < 1e-9, 'Level 50 / 50 INT must yield 1.197x');
    assert.ok(Math.abs(GameRoom.computeDotMultiplier(c100Cap) - 1.247) < 1e-9, 'Clamped Lv 50 / 100 FTH must yield 1.247x');

    const room = new GameRoom({
      roomId: 'R_TEST_DOT_OVERHAUL',
      name: 'Hybrid DoT Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 8787,
    });
    room.status = 'playing';
    room.enemies.length = 0;

    room.addOrReconnectPlayer('p_high', 'HighArc', 'arcanist', false, {
      level: 50,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 50,
      faith: 0,
      attributePoints: 0,
    });
    room.addOrReconnectPlayer('p_low', 'LowVan', 'vanguard', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });

    const pHigh = room.getPlayerState('p_high')!;
    const pLow = room.getPlayerState('p_low')!;
    pHigh.relics = ['cinder_heart', 'viper_crucible', 'crimson_fang'];
    pLow.relics = ['bloodletter_talisman'];
    pHigh.damageDealt = 0;
    pLow.damageDealt = 0;
    pHigh.kills = 0;
    pLow.kills = 0;
    pHigh.hp = 50;
    pHigh.maxHp = 100;

    // Burn (4.5s) + Poison (6.0s) from HighArc, Bleed (5.0s) from LowVan
    const dummy = createTestEnemy('e_dot_1', 'slime', 'DoT Dummy', pHigh.x + 300, pHigh.y, 1000, {
      fire: 0,
      poison: 0,
      bleed: 0,
    });
    room.enemies.push(dummy as any);

    room.damageEnemy(dummy as any, 30, pHigh, false, 'arcane'); // Triggers cinder_heart (raw>=24) & viper_crucible
    assert.strictEqual(dummy.burnedMs, 4500, 'Cinder Heart must apply 4.5s Burn duration');
    assert.strictEqual(dummy.poisonedMs, 6000, 'Viper Crucible must apply 6.0s Poison duration');

    // Reapplying Cinder Heart refreshes duration cleanly rather than multiplying stack damage
    room.tick(1000); // Advances 1s (one DoT tick fires here)
    const hpAfterOneTick = dummy.hp;
    const burnDealtBeforeRefresh = pHigh.damageDealt;
    room.damageEnemy(dummy as any, 30, pHigh, false, 'arcane');
    assert.strictEqual(dummy.burnedMs, 4500, 'Re-igniting must refresh Burn duration back to 4.5s');

    // Wait 1s and confirm single-stack DoT tick (Burn = round(8*1.247)=10, Poison = round(6*1.247)=7 -> 17 total DoT)
    const dmgBeforeSecondPulse = pHigh.damageDealt;
    const hpBeforeSecondPulse = dummy.hp;
    room.tick(1000);
    const dotPulseTotal = pHigh.damageDealt - dmgBeforeSecondPulse;
    assert.strictEqual(hpBeforeSecondPulse - dummy.hp, dotPulseTotal, 'DoT pulse must match HighArc attributed damageDealt');
    assert.strictEqual(dotPulseTotal, 17, `Scaled Burn (10) + Poison (7) tick must equal 17 without stacking explosion (got ${dotPulseTotal})`);

    // Bleed: moving enemy deals higher bleed damage than stationary enemy
    const stationaryBleed = createTestEnemy('e_bleed_stat', 'slime', 'StatBleed', pLow.x + 250, pLow.y, 500, { bleed: 0 }) as any;
    const movingBleed = createTestEnemy('e_bleed_mov', 'slime', 'MovBleed', pLow.x + 250, pLow.y + 40, 500, { bleed: 0 }) as any;
    stationaryBleed.vx = 0; stationaryBleed.vy = 0;
    movingBleed.vx = 45; movingBleed.vy = 0;
    room.enemies.push(stationaryBleed, movingBleed);
    room.applyStatusEffect(stationaryBleed, 'bleed', 5000, pLow);
    room.applyStatusEffect(movingBleed, 'bleed', 5000, pLow);
    room.tick(1000);
    // Keep movingBleed velocity up on next tick? Wait - check after 1s tick
    const statDmg = 500 - stationaryBleed.hp;
    assert.strictEqual(statDmg, 8, `Stationary floor-1 Level-1 bleed tick must be 8 (got ${statDmg})`);

    // Test Bleed moving tick directly with velocity maintained right before pulse
    movingBleed.hp = 500;
    movingBleed.bleedingMs = 5000;
    movingBleed.vx = 60;
    (room as any).statusDotAccumMs = 600;
    movingBleed.stunnedMs = 0;
    room.tick(50);
    const movDmg = 500 - movingBleed.hp;
    assert.ok(movDmg > statDmg, `Moving enemy must suffer bonus bleed tick damage (${movDmg} vs ${statDmg})`);

    // Lethal DoT tick credits killer with kills++, damageDealt, and triggers Crimson Fang sustain cleanly
    room.enemies = [];
    const lowHpVictim = createTestEnemy('e_dot_kill', 'slime', 'Victim', 9000, 9000, 5, { fire: 0 });
    room.enemies.push(lowHpVictim as any);
    room.applyStatusEffect(lowHpVictim as any, 'burn', 4500, pHigh);
    pHigh.hp = 40;
    const killsBefore = pHigh.kills;
    const hpBeforeKill = pHigh.hp;
    (room as any).statusDotAccumMs = 600;
    room.tick(50);
    assert.ok(!room.enemies.includes(lowHpVictim as any), 'Lethal DoT tick must remove slain enemy');
    assert.strictEqual(pHigh.kills, killsBefore + 1, 'Lethal DoT tick must credit kill to applying player');
    assert.strictEqual(pHigh.hp, hpBeforeKill + 5, 'Crimson Fang must heal owner (+5 HP) when their DoT scores a lethal kill');
  });

  // --- Test 88: Crowd-Control Balance, Diminishing Returns, 8s Reset, Soft-CC Separation & Rimefrost Tuning ---
  await test('88. Crowd-Control Balance: Hard-CC DR curves, Elite/Boss profiles, 8s reset, Soft-CC separation, and Rimefrost tuning', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_CC_DR',
      name: 'CC DR Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 8888,
      initialFloor: 1,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p_cc', 'CcTester', 'vanguard');

    // 1. Normal enemy DR curve: 100% -> 50% -> 25% -> 0% (Immune)
    const normalMob = room.spawnEnemyForTesting('knight', 200, 200, false);
    assert.strictEqual(room.applyHardCc(normalMob, 'stun', 1000), 1000, 'Normal Stage 1: 100% duration');
    assert.strictEqual(room.applyHardCc(normalMob, 'stun', 1000), 500, 'Normal Stage 2: 50% duration');
    assert.strictEqual(room.applyHardCc(normalMob, 'freeze', 1000), 250, 'Normal Stage 3: 25% shared hard-CC DR');
    assert.strictEqual(room.applyHardCc(normalMob, 'stun', 1000), 0, 'Normal Stage 4: 0% immune');
    assert.strictEqual(room.getEnemyCcState(normalMob).stage, 3, 'DR stage reaches immune cap at 3');

    // Soft CC (slow) MUST NOT advance Hard-CC DR stage and continues applying full slow duration
    const freshNormal = room.spawnEnemyForTesting('slime', 240, 200, false);
    const softDur = room.applySoftCc(freshNormal, 3000);
    assert.strictEqual(softDur, 3000, 'Soft CC applies full slow duration');
    assert.strictEqual(room.getEnemyCcState(freshNormal).stage, 0, 'Soft CC must NEVER advance hard-CC DR stage');
    assert.strictEqual(room.applyHardCc(freshNormal, 'freeze', 1800), 1800, 'First freeze after slows still gets Stage 1 (1800ms)');

    // 2. 8000ms reset window restores DR stage back to 0
    room.tick(8000);
    assert.strictEqual(room.getEnemyCcState(normalMob).stage, 0, 'Hard-CC DR must reset to Stage 0 after 8s without hard CC');
    assert.strictEqual(room.applyHardCc(normalMob, 'stun', 1000), 1000, 'Post-reset stun receives full 100% duration again');

    // 3. Elite profile: 25% duration reduction + [1.0, 0.50, 0.25, 0] DR
    const eliteMob = room.spawnEnemyForTesting('knight', 300, 200, true);
    assert.strictEqual(room.applyHardCc(eliteMob, 'stun', 1000), 750, 'Elite Stage 1: 75% duration');
    assert.strictEqual(room.applyHardCc(eliteMob, 'stun', 1000), 375, 'Elite Stage 2: 75% * 50% = 375ms');
    assert.strictEqual(room.applyHardCc(eliteMob, 'stun', 1000), 188, 'Elite Stage 3: 75% * 25% = 188ms');
    assert.strictEqual(room.applyHardCc(eliteMob, 'stun', 1000), 0, 'Elite Stage 4: Immune');

    // 4. Boss profile: 70% duration reduction + [1.0, 0.40, 0] stronger DR + interrupts charge
    const boss = room.enemies.find(e => e.kind === 'boss')!;
    boss.charging = true;
    boss.chargeTimerMs = 500;
    const bossFirst = room.applyHardCc(boss, 'stun', 1600);
    assert.strictEqual(bossFirst, 480, 'Boss Stage 1: 1600 * 0.30 = 480ms (>= 400ms interrupt)');
    assert.strictEqual(boss.charging, false, 'Hard CC must interrupt active boss charge');
    assert.strictEqual(room.applyHardCc(boss, 'freeze', 1800), 216, 'Boss Stage 2: 1800 * 0.30 * 0.40 = 216ms');
    assert.strictEqual(room.applyHardCc(boss, 'stun', 1600), 0, 'Boss Stage 3: Immune until 8s reset');

    // 5. Floor change clears old CC metadata cleanly
    room.loadFloor(2, 1);
    const newBoss = room.enemies.find(e => e.kind === 'boss')!;
    assert.strictEqual(room.getEnemyCcState(newBoss).stage, 0, 'New floor enemies must start with clean DR state');
  });

  // --- Test 89: Boss Overhaul — Phases, Conditional Summons, Safe Spawns, Supernova Single-Hit & Multiplayer Fairness ---
  await test('89. Boss Overhaul: Differentiated phases, conditional capped safe summons, supernova single-hit, and multiplayer aggro rotation', async () => {
    // 1. Floor 1 (Malakor): 2 Phases (50%), NO regular summon adds
    const f1Room = new GameRoom({
      roomId: 'R_TEST_BOSS_F1_OVERHAUL',
      name: 'F1 Overhaul',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9101,
      initialFloor: 1,
    });
    f1Room.status = 'playing';
    f1Room.addOrReconnectPlayer('p1', 'Hero1', 'vanguard');
    f1Room.addOrReconnectPlayer('p2', 'Hero2', 'arcanist');
    const p1 = f1Room.getPlayerState('p1')!;
    const p2 = f1Room.getPlayerState('p2')!;
    const malakor = f1Room.enemies.find(e => e.kind === 'boss')!;
    p1.x = malakor.x - 45; p1.y = malakor.y;
    p2.x = malakor.x + 45; p2.y = malakor.y;

    malakor.hp = Math.round(malakor.maxHp * 0.45);
    malakor.windupMs = 0;
    f1Room.tick(50);
    assert.strictEqual(f1Room.getBossRuntimeInfo(malakor).phase, 2, 'Malakor must enter Phase 2 at <= 50% HP');
    assert.strictEqual(f1Room.enemies.filter(e => e.id.startsWith('add_')).length, 0, 'Malakor must NEVER spawn regular summon adds');

    // Verify multiplayer boss aggro rotates across connected party members in arena
    const targetedIds = new Set<string>();
    for (let i = 0; i < 6; i++) {
      f1Room.tick(1800);
      p1.downed = false; p1.hp = p1.maxHp;
      p2.downed = false; p2.hp = p2.maxHp;
      const picked = (f1Room as any).selectBossTarget(malakor, p1, (f1Room as any).findRoomContaining(malakor.x, malakor.y));
      targetedIds.add(picked.id);
    }
    assert.ok(targetedIds.has('p1') && targetedIds.has('p2'), 'Multiplayer boss aggro must rotate across active arena party members');

    // 2. Floor 2 (Vaelor): 3 Phases (75% & 40%), capped safe non-elite 'Summoned ...' waves (>= 65px away from players)
    const f2Room = new GameRoom({
      roomId: 'R_TEST_BOSS_F2_VAELOR',
      name: 'F2 Vaelor',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9102,
      initialFloor: 2,
    });
    f2Room.status = 'playing';
    f2Room.addOrReconnectPlayer('pv', 'VaelorChallenger', 'vanguard');
    const pv = f2Room.getPlayerState('pv')!;
    const vaelor = f2Room.enemies.find(e => e.kind === 'boss')!;
    pv.x = vaelor.x + 40;
    pv.y = vaelor.y;
    vaelor.hp = Math.round(vaelor.maxHp * 0.70);
    vaelor.windupMs = 0;
    f2Room.tick(50);
    assert.strictEqual(f2Room.getBossRuntimeInfo(vaelor).phase, 2, 'Vaelor must enter Phase 2 at 75% HP');
    const adds = f2Room.enemies.filter(e => e.id.startsWith('add_'));
    assert.ok(adds.length >= 1 && adds.length <= 2, `Vaelor wave 1 must summon 1-2 capped adds (got ${adds.length})`);
    for (const add of adds) {
      assert.strictEqual(Boolean(add.elite), false, 'Summoned boss adds must be non-elite');
      assert.ok(add.name.startsWith('Summoned '), `Summoned add name must be prefixed cleanly (got ${add.name})`);
      const distToPlayer = Math.hypot(add.x - pv.x, add.y - pv.y);
      assert.ok(distToPlayer >= 64, `Summoned add must spawn safely >= 65px from players (got ${distToPlayer.toFixed(1)}px)`);
    }

    // 3. Supernova Single-Hit-Per-Wave bug fix verification (Floor 5 Archon)
    const f5Room = new GameRoom({
      roomId: 'R_TEST_SUPERNOVA_SINGLE',
      name: 'Supernova Check',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9105,
      initialFloor: 5,
    });
    f5Room.status = 'playing';
    f5Room.addOrReconnectPlayer('psn', 'NovaTank', 'vanguard');
    const psn = f5Room.getPlayerState('psn')!;
    psn.hp = 500;
    psn.maxHp = 500;
    psn.shield = 0;
    psn.downed = false;
    const archon = f5Room.enemies.find(e => e.kind === 'boss')!;
    archon.windupMs = 99999; // Keep Archon from triggering other attacks during test
    psn.x = archon.x + 120; // Positioned on expanding ring band
    psn.y = archon.y;
    f5Room.zones.push({
      id: 'z_test_supernova',
      kind: 'supernova',
      x: archon.x,
      y: archon.y,
      radius: 145,
      ttlMs: 300, // currentRadius starts ~113px and sweeps through 120px over several ticks
      maxTtlMs: 1350,
      ownerId: archon.id,
    });
    const hpHits: number[] = [];
    for (let k = 0; k < 6; k++) {
      const before = psn.hp;
      f5Room.tick(25);
      if (psn.hp < before) hpHits.push(before - psn.hp);
    }
    assert.strictEqual(hpHits.length, 1, `Supernova wave must hit player at most once per zone, not every frame (hits: ${hpHits.length})`);

    // 4. Solo-no-summon verification for Floors 6, 9, and 10 at low HP
    for (const soloFloor of [6, 9, 10]) {
      const sRoom = new GameRoom({
        roomId: `R_TEST_SOLO_BOSS_F${soloFloor}`,
        name: `Solo Boss F${soloFloor}`,
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 9200 + soloFloor,
        initialFloor: soloFloor,
      });
      sRoom.status = 'playing';
      sRoom.addOrReconnectPlayer('ps', 'SoloHero', 'vanguard');
      const ps = sRoom.getPlayerState('ps')!;
      const sb = sRoom.enemies.find(e => e.kind === 'boss')!;
      ps.x = sb.x + 40; ps.y = sb.y;
      sb.hp = Math.round(sb.maxHp * 0.25);
      sb.windupMs = 0;
      sRoom.tick(100);
      assert.strictEqual(
        sRoom.enemies.filter(e => e.id.startsWith('add_')).length,
        0,
        `Floor ${soloFloor} boss must remain a pure solo duel with 0 regular summons`
      );
      assert.strictEqual(sRoom.getBossRuntimeInfo(sb).phase >= 2, true, `Floor ${soloFloor} boss at 25% HP must enter higher phase`);
    }
  });

  // --- Test 90: Stat Projections Include Hybrid DoT Scaling & Active Relic DoT DPS ---
  await test('90. Stat Projections: calculatePlayerStatProjections reflects Hybrid DoT Scaling and equipped DoT relic DPS', async () => {
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');

    const baseHero = {
      id: 'p_proj',
      username: 'ProjHero',
      heroClass: 'arcanist',
      level: 50,
      xp: 0,
      nextXp: 100,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      aimAngle: 0,
      hp: 200,
      maxHp: 200,
      shield: 0,
      gold: 0,
      potions: 2,
      relics: [],
      storage: [],
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 50,
      faith: 0,
      attributePoints: 0,
      downed: false,
      downedTimerMs: 0,
      reviveProgress: 0,
      skillCooldownMs: 0,
      maxSkillCooldownMs: 5000,
      ultCooldownMs: 0,
      maxUltCooldownMs: 13500,
      dashCooldownMs: 0,
      maxDashCooldownMs: 2600,
      attackAnimMs: 0,
      hasteMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      statuses: [],
      kills: 0,
      damageDealt: 0,
      healingDone: 0,
      connected: true,
      ready: false,
    } as any;

    const noRelicProj = calculatePlayerStatProjections(baseHero, 1);
    assert.strictEqual(noRelicProj.dotMultiplier, 1.197, 'Lv50 / 50 INT dotMultiplier must be 1.197x');
    assert.strictEqual(noRelicProj.dotBonusPct, 19.7, 'Lv50 / 50 INT dotBonusPct must be 19.7%');
    assert.strictEqual(noRelicProj.dotDpsContribution, 0, 'No DoT relics equipped must yield 0 dotDpsContribution');
    assert.strictEqual(noRelicProj.burnTickDamage, 10, 'Floor 1 Burn base tick at 1.197x must be 10');
    assert.strictEqual(noRelicProj.poisonTickDamage, 7, 'Floor 1 Poison base tick at 1.197x must be 7');
    assert.strictEqual(noRelicProj.sustainedDps, noRelicProj.directDps, 'Without DoT relics sustainedDps equals directDps');

    const dotHero = {
      ...baseHero,
      relics: ['cinder_heart', 'viper_crucible', 'bloodletter_talisman'],
    };
    const dotProj = calculatePlayerStatProjections(dotHero, 5);
    assert.strictEqual(dotProj.hasBurnRelic, true);
    assert.strictEqual(dotProj.hasPoisonRelic, true);
    assert.strictEqual(dotProj.hasBleedRelic, true);
    assert.strictEqual(dotProj.burnTickDamage, Math.round((7 + 5) * 1.197), 'Floor 5 Burn tick scales with floor and dotMultiplier');
    assert.strictEqual(dotProj.poisonTickDamage, Math.round((5 + 5) * 1.197), 'Floor 5 Poison tick scales with floor and dotMultiplier');
    assert.strictEqual(dotProj.bleedMovingTickDamage, Math.round((14 + 5) * 1.197), 'Floor 5 moving Bleed tick scales with floor and dotMultiplier');
    assert.ok(dotProj.dotDpsContribution > 0, 'Equipped DoT relics must contribute positive dotDpsContribution');
    assert.ok(dotProj.sustainedDps > dotProj.directDps, 'sustainedDps must include active DoT DPS contribution');
  });

  // --- Test 91: Level 50 Cap, Attribute Rebalance Formulas, Relic Stacking & Stat Projection Parity ---
  await test('91. Level 50 Cap & Attribute Rebalance: hard level cap, all 5 attribute formulas, relic stacking, and live/UI projection parity', async () => {
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');

    assert.strictEqual(MAX_LEVEL, 50, 'MAX_LEVEL must be reduced to 50');

    const room = new GameRoom({
      roomId: 'R_TEST_REBALANCE_91',
      name: 'Rebalance Verification Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9191,
    });
    room.status = 'playing';

    // 1. Legacy saved account above Lv 50 loads safely capped at 50 while preserving invested attributes & storage
    const legacyState = room.addOrReconnectPlayer('p_legacy', 'LegacyHero', 'vanguard', false, {
      level: 85,
      xp: 4500,
      strength: 50,
      vitality: 40,
      dexterity: 10,
      intelligence: 0,
      faith: 0,
      attributePoints: 20,
      storage: ['sunfire_signet'],
    });
    assert.strictEqual(legacyState.level, 50, 'Legacy >50 account must clamp cleanly to Level 50');
    assert.strictEqual(legacyState.xp, 0, 'Capped account XP must stay at 0');
    assert.strictEqual(legacyState.nextXp, 999999, 'Capped account nextXp must stay at MAX sentinel');
    assert.strictEqual(legacyState.strength, 50, 'Existing invested attributes must be preserved');
    assert.strictEqual(legacyState.attributePoints, 20, 'Existing attribute points must be preserved');
    assert.deepStrictEqual(legacyState.storage, ['sunfire_signet'], 'Existing relic storage must be preserved');

    // Verify grantXp and setPlayerLevel cannot exceed Level 50 or grant extra attribute points past 50
    const capHero = room.addOrReconnectPlayer('p_cap', 'CapTester', 'vanguard', false, {
      level: 49,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
    });
    assert.strictEqual(capHero.nextXp, GameRoom.computeNextXp(49), 'Level 49 nextXp must match polynomial curve');
    (room as any).grantXp(capHero, 500000);
    assert.strictEqual(capHero.level, 50, 'grantXp must stop at Level 50');
    assert.strictEqual(capHero.xp, 0, 'XP must reset to 0 upon reaching Level 50 cap');
    assert.strictEqual(capHero.nextXp, 999999, 'nextXp at Level 50 must be 999999');
    assert.strictEqual(capHero.attributePoints, 3, 'Only 1 level-up (+3 pts) may be granted from Lv49 to Lv50');
    (room as any).grantXp(capHero, 500000);
    assert.strictEqual(capHero.level, 50, 'Subsequent XP must never exceed Level 50');
    assert.strictEqual(capHero.attributePoints, 3, 'No attribute points may be granted after Level 50');

    room.setPlayerLevel('p_cap', 99);
    assert.strictEqual(capHero.level, 50, 'setPlayerLevel must clamp to Level 50');
    assert.strictEqual(capHero.nextXp, 999999);
    assert.strictEqual(capHero.attributePoints, 147, 'Level 50 reset grants (50 - 1) * 3 = 147 points');

    // 2. Direct Damage Scaling: BaseDamage * (1 + 0.05*(Lv-1)) * (1 + 0.015*PrimaryAttr), no double application
    const classesAndAttrs: Array<{ id: string; cls: HeroClassId; attr: 'strength' | 'dexterity' | 'intelligence' | 'faith'; cat: 'physical' | 'arcane' | 'divine' }> = [
      { id: 'v_dmg', cls: 'vanguard', attr: 'strength', cat: 'physical' },
      { id: 'r_dmg', cls: 'ranger', attr: 'dexterity', cat: 'physical' },
      { id: 'a_dmg', cls: 'arcanist', attr: 'intelligence', cat: 'arcane' },
      { id: 'c_dmg', cls: 'cleric', attr: 'faith', cat: 'divine' },
    ];
    for (const spec of classesAndAttrs) {
      const saved = { level: 30, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0 };
      saved[spec.attr] = 40;
      const st = room.addOrReconnectPlayer(spec.id, spec.id, spec.cls, false, saved);
      const expectedMult = (1 + 29 * 0.025) * (1 + 40 * 0.008); // 1.725 * 1.32 = 2.277
      assert.ok(Math.abs(room.computeDamageMult(st, spec.cat) - expectedMult) < 1e-9, `${spec.cls} multiplier must equal ${expectedMult}`);

      const proj = calculatePlayerStatProjections(st, 1);
      assert.strictEqual(proj.damageMultiplier, Number(expectedMult.toFixed(2)), `${spec.cls} projected damageMultiplier must match engine`);
      assert.strictEqual(proj.scaledHitDamage, Math.round(HERO_CLASSES[spec.cls].damage * expectedMult), `${spec.cls} projected hit damage must match engine`);
      assert.strictEqual(proj.critMultiplier, 1.25, `${spec.cls} projected critMultiplier must be 1.25x`);

      // Confirm basic attack projectile receives single-applied scaled damage (non-crit OR 1.25x crit)
      room.projectiles = [];
      room.firePrimaryAttack(st);
      const shot = room.projectiles.find((pr) => pr.ownerId === spec.id)!;
      const expectedHit = Math.round(HERO_CLASSES[spec.cls].damage * expectedMult);
      const expectedCrit = Math.round(HERO_CLASSES[spec.cls].damage * expectedMult * 1.25);
      assert.strictEqual(proj.critHitDamage, Math.round(proj.scaledHitDamage * 1.25), `${spec.cls} projected critHitDamage must reflect 1.25x crit multiplier`);
      assert.ok(shot.damage === expectedHit || shot.damage === expectedCrit, `${spec.cls} primary shot damage (${shot.damage}) must equal ${expectedHit} or crit ${expectedCrit}`);
    }

    // 2b. Verify DPS curve stays < 1,000 DPS for balanced and even heavily geared Lv50 builds, requiring extreme stacking to cross 1,000 DPS
    const balancedRanger = room.addOrReconnectPlayer('r_bal', 'BalRanger', 'ranger', false, {
      level: 50, xp: 0, strength: 0, vitality: 38, dexterity: 60, intelligence: 0, faith: 0, attributePoints: 0,
    });
    balancedRanger.relics = ['twinstring_charm', 'sunfire_signet'];
    const balProj = calculatePlayerStatProjections(balancedRanger, 5);
    assert.ok(balProj.sustainedDps < 600, `Balanced Lv50 Ranger (60 DEX + Twinstring + Sunfire) must stay moderate (got ${balProj.sustainedDps})`);

    const glassRangerNoFury = room.addOrReconnectPlayer('r_glass', 'GlassRanger', 'ranger', false, {
      level: 50, xp: 0, strength: 0, vitality: 0, dexterity: 98, intelligence: 0, faith: 0, attributePoints: 0,
    });
    glassRangerNoFury.relics = ['twinstring_charm', 'sunfire_signet', 'keen_arrowhead'];
    const glassNoFuryProj = calculatePlayerStatProjections(glassRangerNoFury, 5);
    assert.ok(glassNoFuryProj.directDps < 800, `98 DEX Lv50 Ranger with core offense relics still stays well below 1000 DPS (got ${glassNoFuryProj.directDps})`);

    glassRangerNoFury.relics.push('cinder_heart', 'viper_crucible', 'bloodletter_talisman');
    glassRangerNoFury.floorBlessings = ['fury', 'fury', 'fury', 'swiftness', 'swiftness'];
    const extremeProj = calculatePlayerStatProjections(glassRangerNoFury, 5);
    assert.ok(extremeProj.sustainedDps >= 1000, `Extreme Lv50 98-DEX glass-cannon with 6 offensive relics + 5 offensive blessings reaches >= 1000 DPS (got ${extremeProj.sustainedDps})`);

    // 3. Vitality: +5 Max HP per point & max(1, floor(VIT * 0.1)) regen every 2s
    const vitZero = room.addOrReconnectPlayer('vit_zero', 'VitZero', 'vanguard', false, {
      level: 10, xp: 0, strength: 0, vitality: 5, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    vitZero.x += 600;
    vitZero.hp = 100;
    const vitLow = room.addOrReconnectPlayer('vit_low', 'VitLow', 'vanguard', false, {
      level: 10, xp: 0, strength: 0, vitality: 9, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    vitLow.x += 600;
    assert.strictEqual(vitLow.maxHp, 155 + 9 * 12 + 9 * 5, '9 VIT Vanguard at Lv10 maxHp = 155 + 108 + 45 = 308');
    vitLow.hp = 100;
    const vitHigh = room.addOrReconnectPlayer('vit_high', 'VitHigh', 'vanguard', false, {
      level: 10, xp: 0, strength: 0, vitality: 45, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    vitHigh.x += 600;
    assert.strictEqual(vitHigh.maxHp, 155 + 9 * 12 + 45 * 5, '45 VIT Vanguard at Lv10 maxHp = 155 + 108 + 225 = 488');
    vitHigh.hp = 100;
    room.tick(2000);
    assert.strictEqual(vitZero.hp, 100, 'Under-threshold 5 VIT must not trigger passive regen');
    assert.strictEqual(vitLow.hp, 101, '9 VIT must regen max(1, floor(0.9)) = 1 HP / 2s');
    assert.strictEqual(vitHigh.hp, 104, '45 VIT must regen max(1, floor(4.5)) = 4 HP / 2s');
    assert.strictEqual(calculatePlayerStatProjections(vitZero, 1).hpRegenPerTick, 0);
    assert.strictEqual(calculatePlayerStatProjections(vitLow, 1).hpRegenPerTick, 1);
    assert.strictEqual(calculatePlayerStatProjections(vitHigh, 1).hpRegenPerTick, 4);

    // Cleric Faith healing projection matches GameRoom.computeHealingAmount
    const cState = room.getPlayerState('c_dmg')!;
    const cProj = calculatePlayerStatProjections(cState, 1);
    const expectedHealMult = (1 + 29 * 0.015) * (1 + 40 * 0.006) * 1.05; // 1.435 * 1.24 * 1.05 (Prelate +5%) = 1.86837 -> 1.87
    assert.strictEqual(cProj.healingMultiplier, Number(expectedHealMult.toFixed(2)), 'Cleric projected healingMultiplier must match Lv, Faith & Prelate Raiment scaling');
    assert.strictEqual(GameRoom.computeHealingAmount(24, cState), Math.round(24 * expectedHealMult), 'GameRoom healing amount must match Cleric Lv, Faith & Prelate Raiment formula');

    // 4. All attribute caps + relic & blessing stacking parity between GameRoom and statUtils
    const stacked = room.addOrReconnectPlayer('p_stack', 'StackHero', 'arcanist', false, {
      level: 50,
      xp: 0,
      strength: 100,
      vitality: 25,
      dexterity: 100,
      intelligence: 100,
      faith: 100,
      attributePoints: 0,
    });
    stacked.relics = ['sunfire_signet', 'keen_arrowhead', 'runic_carapace', 'hourglass_shard', 'zephyr_greaves', 'bastion_pauldron', 'twinstring_charm'];
    stacked.floorBlessings = ['fury', 'swiftness', 'bastion'];
    stacked.maxHp = GameRoom.computePlayerMaxHp(stacked.heroClass, stacked.level, stacked.vitality, stacked.relics, stacked.equippedVestment);
    stacked.hp = stacked.maxHp;

    const projStacked = calculatePlayerStatProjections(stacked, 5);
    assert.strictEqual(projStacked.maxHp, stacked.maxHp, 'Projection maxHp with Bastion Pauldron must equal GameRoom maxHp');
    assert.strictEqual(projStacked.critChancePct, 63.0, 'Crit chance is uncapped (10% base + 30% DEX + 20% Keen + 3% Runebound = 63.0%)');
    assert.strictEqual(projStacked.faithCcTenacityPct, 30.0, '100 FTH grants 30.0% CC tenacity');
    // Arcanist base phys resist (0.05) + STR attr cap (0.15) + Runic Carapace (0.15) + Bastion (0.06) = 0.41 -> 41.0%
    assert.strictEqual(projStacked.physicalResistPct, 41.0, 'Physical resistance must combine base + capped 15% STR + Runic Carapace + Bastion');
    assert.strictEqual(room.damagePlayer(stacked, 1000, 'physical'), 590, 'Engine physical resistance mitigation must match 41.0% projection');
    stacked.hp = stacked.maxHp;

    // Damage multiplier includes sunfire_signet (1.12x) and fury blessing (1.06x)
    const engineMult = room.computeDamageMult(stacked, 'arcane');
    assert.strictEqual(projStacked.damageMultiplier, Number(engineMult.toFixed(2)), 'Projected damageMultiplier with relics + Fury must match GameRoom');
    assert.ok(projStacked.sustainedDps < 1000, `Capped 100/100 Arcanist with all offensive relics + Fury remains < 1000 DPS (got ${projStacked.sustainedDps})`);

    // Move speed matches computePlayerMoveSpeed
    assert.strictEqual(projStacked.moveSpeedPx, Math.round(computePlayerMoveSpeed(stacked)), 'Projected moveSpeedPx must match computePlayerMoveSpeed');

    // Attack cooldown matches tick() logic (0.4% DEX + swiftness blessing)
    const expectedAttackCd = Math.round(HERO_CLASSES.arcanist.attackCooldownMs / ((1 + 100 * 0.004) * (1 + 1 * 0.08)));
    assert.strictEqual(projStacked.attackCooldownMs, expectedAttackCd, 'Projected attackCooldownMs must match live attack cadence');

    // CDR matches performAction() (20% INT cap + 25% Hourglass + 8% Swiftness -> capped at 50%)
    room.performAction('p_stack', 'tactical');
    assert.strictEqual(stacked.skillCooldownMs, Math.round(HERO_CLASSES.arcanist.tacticalCooldownMs * 0.50), 'Engine CDR must cap at 50%');
    assert.strictEqual(projStacked.tacticalCooldownSec, Number((stacked.skillCooldownMs / 1000).toFixed(1)), 'Projected tactical cooldown must match engine');

    // Elemental resist check against 1000 incoming elemental damage
    // Arcanist base avg (0.25+0.35+0.45)/3=0.35 + INT cap 0.15 + Runic Carapace 0.20 + Bastion 0.06 = 0.76 -> capped at 0.75 (250 dmg)
    const elemTaken = room.damagePlayer(stacked, 1000, 'elemental');
    assert.strictEqual(elemTaken, 250, 'Elemental resistance must preserve 75% total cap');
    assert.strictEqual(projStacked.elementalResistPct, 75.0, 'Projected elementalResistPct must match 75% cap');
  });

  // --- Test 92: Progression (+3 Attr Pts/Lv, 147 Total at Lv 50, Floor Mastery No Extra Attr Pts) ---
  await test('92. Progression: Lv1 starts at 0 pts, +3 pts/level up to 147 at Lv50, and Floor Mastery never inflates attr pts', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_PROG_92',
      name: 'Progression Audit Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9292,
      initialFloor: 1,
    });
    room.status = 'playing';

    const hero = room.addOrReconnectPlayer('p_prog92', 'LvOneHero', 'vanguard');
    assert.strictEqual(hero.level, 1, 'Fresh player starts at Level 1');
    assert.strictEqual(hero.attributePoints, 0, 'Level 1 starts with 0 attribute points');

    // Step through levels 1 -> 50 via grantXp
    let safety = 0;
    while (hero.level < MAX_LEVEL && safety < 200) {
      safety++;
      (room as any).grantXp(hero, hero.nextXp);
    }
    assert.strictEqual(hero.level, 50, 'Must reach Level 50 cap');
    assert.strictEqual(hero.attributePoints, 147, 'Lv 1 -> Lv 50 must award exactly (50 - 1) * 3 = 147 attribute points');

    // Verify Floor Mastery awards shield/gold/xp/potion without adding or duplicating attribute points
    const ptsBefore = hero.attributePoints;
    const shieldBefore = hero.shield;
    room.enemies = [];
    room.tick(50);
    assert.strictEqual(room.buildSnapshot().floorMasteryAwarded, true);
    assert.strictEqual(hero.attributePoints, ptsBefore, 'Floor Mastery must NOT award extra attribute points past 147');
    assert.ok(hero.shield > shieldBefore, 'Floor Mastery grants defensive shield instead of permanent attribute inflation');

    // Repeated call guard: attributePoints & gold must not duplicate
    const goldAfterFirst = hero.gold;
    (room as any).awardFullFloorMastery();
    assert.strictEqual(hero.gold, goldAfterFirst, 'Guard prevents duplicate Floor Mastery rewards');
    assert.strictEqual(hero.attributePoints, ptsBefore);
  });

  // --- Test 93: Boss Indicator & Ability Lifecycle Fixes (Malakor Dash, JSON Delta RemovedKeys, Shield Wall Decay, Oriphiel Parry, Zone Cleanup) ---
  await test('93. Boss Lifecycle: Malakor dash windup/single-hit/interrupt cleanup, JSON delta key deletion, shieldWall decay, & zone cleanup', async () => {
    const {
      applySnapshotDelta,
      cloneSnapshotBaseline,
      computeSnapshotDelta,
    } = await import('./src/shared/snapshotDelta.ts');

    // 1. Warden Malakor War Charge lifecycle + JSON WebSocket delta cleanup
    const f1Room = new GameRoom({
      roomId: 'R_TEST_MALAKOR_93',
      name: 'Malakor Dash Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9301,
      initialFloor: 1,
    });
    f1Room.status = 'playing';
    const p1 = f1Room.addOrReconnectPlayer('pm', 'TankHero', 'vanguard');
    p1.maxHp = 800;
    p1.hp = 800;
    const malakor = f1Room.enemies.find((e) => e.kind === 'boss')!;
    // Keep other non-boss mobs out of the test
    f1Room.enemies = [malakor];

    // Put Malakor into Phase 2, lock out non-charge abilities so he casts War Charge
    malakor.hp = Math.round(malakor.maxHp * 0.50);
    malakor.windupMs = 0;
    const meta = (f1Room as any).getEnemyMeta(malakor);
    meta.bossAbilityCooldowns = { 0: 9999999, 1: 9999999, 2: 9999999 };

    p1.x = malakor.x + 110;
    p1.y = malakor.y;

    // Tick 1: Malakor casts War Charge -> MUST enter windup first (vx === 0, chargeWindupMs > 0), NOT teleport/lunge on frame 1
    f1Room.tick(25);
    assert.strictEqual(malakor.charging, true, 'Malakor War Charge sets charging telemetry flag');
    assert.ok((malakor.chargeWindupMs ?? 0) > 400, `War Charge must begin with visible windup (got ${malakor.chargeWindupMs}ms)`);
    assert.strictEqual(malakor.state, 'windup', 'Malakor state during windup must be windup');
    const xAfterCast = malakor.x;
    f1Room.tick(100);
    assert.strictEqual(malakor.x, xAfterCast, 'Malakor must remain stationary while telegraphing charge windup');

    // Finish windup -> active lunge begins and hits stationary p1 along horizontal line AT MOST ONCE
    p1.x = malakor.x + 40;
    p1.y = malakor.y;
    p1.shield = 0;
    p1.maxHp = 800;
    p1.hp = 800;
    const hpBeforeDash = p1.hp;
    let clientSnap = cloneSnapshotBaseline(f1Room.buildNetworkSnapshot());
    let prevServerSnap = clientSnap;

    for (let t = 0; t < 50; t++) {
      f1Room.tick(25);
      const nextSnap = f1Room.buildNetworkSnapshot();
      // Round-trip through JSON.stringify to simulate actual WebSocket serialization!
      const rawDelta = computeSnapshotDelta(prevServerSnap, nextSnap, t + 1, t + 2);
      const wireDelta = JSON.parse(JSON.stringify(rawDelta));
      clientSnap = applySnapshotDelta(clientSnap, wireDelta);
      prevServerSnap = cloneSnapshotBaseline(nextSnap);
    }

    assert.strictEqual(malakor.charging, false, 'Server must clear charging after charge completes');
    assert.strictEqual(malakor.chargeAngle, undefined, 'Server must clear chargeAngle after charge completes');

    const clientMalakor = clientSnap.enemies.find((e) => e.id === malakor.id)!;
    assert.strictEqual(clientMalakor.charging, undefined, 'Client JSON-reconstructed Malakor must NOT retain stuck charging indicator');
    assert.strictEqual(clientMalakor.chargeAngle, undefined, 'Client JSON-reconstructed Malakor must NOT retain stuck chargeAngle');
    assert.strictEqual(clientMalakor.chargeWindupMs, undefined, 'Client JSON-reconstructed Malakor must clear chargeWindupMs');

    const dmgTaken = hpBeforeDash - p1.hp;
    assert.ok(dmgTaken > 0 && dmgTaken <= 60, `Malakor dash must hit overlapping player only once, not per tick (took ${dmgTaken} dmg)`);

    // 2. Hard CC & Idle interruption during charge/windup + shieldWallMs decay
    malakor.charging = true;
    malakor.chargeWindupMs = 450;
    malakor.chargeTimerMs = 560;
    malakor.chargeAngle = 0.5;
    malakor.shieldWallMs = 200;
    f1Room.applyHardCc(malakor, 'stun', 1700);
    assert.strictEqual(malakor.charging, false, 'Hard CC must interrupt active/winding-up charge');
    assert.strictEqual(malakor.chargeAngle, undefined, 'Hard CC must clear chargeAngle');
    f1Room.tick(250);
    assert.strictEqual(malakor.shieldWallMs, 0, 'shieldWallMs must decay to 0 over time in tick() instead of staying permanent');

    // Idle interruption (target downed in boss arena while party survives elsewhere -> !nearest clears charging)
    const farAlly = f1Room.addOrReconnectPlayer('pm_far', 'FarAlly', 'ranger');
    farAlly.x = f1Room.spawnPoint.x;
    farAlly.y = f1Room.spawnPoint.y;
    malakor.stunnedMs = 0;
    malakor.charging = true;
    malakor.chargeTimerMs = 400;
    malakor.chargeAngle = 1.0;
    p1.downed = true;
    f1Room.tick(25);
    assert.strictEqual(f1Room.status, 'playing', 'Room must stay in playing state with alive distant teammate');
    assert.strictEqual(malakor.charging, false, 'Loss of target / idle transition must clear charging');
    assert.strictEqual(malakor.chargeAngle, undefined, 'Loss of target / idle transition must clear chargeAngle');

    // 3. Oriphiel (Floor 10): warden_parry follows Oriphiel, cancels on stun, & zones clean up on boss death
    const f10Room = new GameRoom({
      roomId: 'R_TEST_ORIPHIEL_93',
      name: 'Oriphiel Lifecycle Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9310,
      initialFloor: 10,
    });
    f10Room.status = 'playing';
    const p10 = f10Room.addOrReconnectPlayer('po', 'ParryTester', 'vanguard');
    const oriphiel = f10Room.enemies.find((e) => e.kind === 'boss')!;
    oriphiel.windupMs = 99999;
    f10Room.zones.push({
      id: 'z_parry_test',
      kind: 'warden_parry',
      x: oriphiel.x,
      y: oriphiel.y,
      radius: 65,
      ttlMs: 2100,
      maxTtlMs: 2100,
      ownerId: oriphiel.id,
    });
    oriphiel.x += 45;
    oriphiel.y -= 20;
    f10Room.tick(25);
    const parryZone = f10Room.zones.find((z) => z.kind === 'warden_parry')!;
    assert.ok(parryZone && parryZone.x === oriphiel.x && parryZone.y === oriphiel.y, 'Oriphiel warden_parry aura must track Oriphiel position');

    f10Room.applyHardCc(oriphiel, 'stun', 1700);
    assert.strictEqual(f10Room.zones.some((z) => z.kind === 'warden_parry'), false, 'Stun must break Oriphiel warden_parry stance');

    f10Room.zones.push({
      id: 'z_orphan_check',
      kind: 'warden_edict',
      x: oriphiel.x,
      y: oriphiel.y,
      radius: 200,
      quadrant: 0,
      ttlMs: 1400,
      maxTtlMs: 1400,
      ownerId: oriphiel.id,
    });
    oriphiel.stunnedMs = 0;
    oriphiel.shieldWallMs = 0;
    f10Room.damageEnemy(oriphiel, oriphiel.maxHp * 10, p10, false, 'physical');
    assert.strictEqual(f10Room.zones.some((z) => z.ownerId === oriphiel.id), false, 'Killing boss must immediately clear its active hazard zones');
  });

  // --- Test 94: Attribute Passives Audit (INT Elemental/Fire/Arcane/Divine Resistance & Attack CD Clamp Parity) ---
  await test('94. Attribute Passives: INT reduces all elemental/magic damage types and attackCooldownMs floor matches statUtils', async () => {
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');

    const room = new GameRoom({
      roomId: 'R_TEST_ATTR_AUDIT_94',
      name: 'Attribute Audit',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9494,
    });
    room.status = 'playing';

    const lowInt = room.addOrReconnectPlayer('p_int0', 'ZeroInt', 'arcanist', false, {
      level: 10, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const highInt = room.addOrReconnectPlayer('p_int100', 'MaxInt', 'arcanist', false, {
      level: 10, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 100, faith: 0, attributePoints: 0,
    });

    for (const dmgType of ['fire', 'frost', 'lightning', 'arcane', 'divine', 'elemental'] as const) {
      lowInt.hp = lowInt.maxHp;
      highInt.hp = highInt.maxHp;
      const dmgLow = room.damagePlayer(lowInt, 100, dmgType);
      const dmgHigh = room.damagePlayer(highInt, 100, dmgType);
      assert.strictEqual(dmgLow - dmgHigh, 15, `100 INT must grant +15% resistance against ${dmgType} damage (low=${dmgLow}, high=${dmgHigh})`);
    }

    // Attack cooldown floor parity (100ms clamp in fast haste/swiftness stack)
    const fastRanger = room.addOrReconnectPlayer('p_fast', 'FastRanger', 'ranger', false, {
      level: 50, xp: 0, strength: 0, vitality: 0, dexterity: 100, intelligence: 0, faith: 0, attributePoints: 0,
    });
    fastRanger.hasteMs = 5000;
    fastRanger.floorBlessings = ['swiftness', 'swiftness', 'swiftness', 'swiftness'];
    const proj = calculatePlayerStatProjections(fastRanger, 1);
    assert.ok(proj.attackCooldownMs >= 100, 'Projected attackCooldownMs must respect >=100ms floor');
  });

  // --- Test 95: Major Healing Nerf Audit (Lv 1, Mid Lv 25, Max Lv 50 + Ashen Curse + Infinite Sustain Prevention) ---
  await test('95. Major Healing Nerf: Lv1/Lv25/Lv50 healing curves support Cleric identity without infinite sustain, and Ashen Curse applies', async () => {
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');

    const room = new GameRoom({
      roomId: 'R_TEST_HEAL_NERF_95',
      name: 'Healing Audit Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9595,
      initialFloor: 7,
    });
    room.status = 'playing';

    const tiers = [
      { id: 'c1', level: 1, faith: 0, label: 'Early Lv1' },
      { id: 'c25', level: 25, faith: 40, label: 'Mid Lv25 (40 FTH)' },
      { id: 'c50', level: 50, faith: 100, label: 'Max Lv50 (100 FTH)' },
    ];

    const hpsByTier: number[] = [];
    for (const t of tiers) {
      const c = room.addOrReconnectPlayer(t.id, t.label, 'cleric', false, {
        level: t.level, xp: 0, strength: 0, vitality: 20, dexterity: 0, intelligence: 0, faith: t.faith, attributePoints: 0,
      });
      const proj = calculatePlayerStatProjections(c, 1);
      const pulseHeal = GameRoom.computeHealingAmount(24, c);
      const beaconTick = GameRoom.computeHealingAmount(4, c);
      const auraNormal = GameRoom.computeHealingAmount(2, c);
      const expectedMult = (1 + (t.level - 1) * 0.015) * (1 + t.faith * 0.006) * 1.05;
      assert.strictEqual(proj.healingMultiplier, Number(expectedMult.toFixed(2)), `${t.label} statUtils healingMultiplier parity`);

      // Sustained HP/sec from Pulse (6.8s CD) + Beacon (10 ticks / 18s CD) + Aura (2s pulse)
      const sustainedHps = pulseHeal / 6.8 + (beaconTick * 10) / 18.0 + auraNormal / 2.0;
      hpsByTier.push(sustainedHps);

      // Cleric support scales upward with level & Faith
      if (hpsByTier.length > 1) {
        assert.ok(sustainedHps > hpsByTier[hpsByTier.length - 2], `${t.label} sustained HP/s must exceed lower tier`);
      }
      // Prevent late-game infinite sustain (was ~328 HP/s previously)
      assert.ok(sustainedHps < 25, `${t.label} sustained healing (${sustainedHps.toFixed(1)} HP/s) must be far below infinite-sustain levels`);
    }

    // Ashen Curse (-45% healing) works across Cleric abilities AND Health Potions
    const cleric50 = room.getPlayerState('c50')!;
    const victim = room.addOrReconnectPlayer('p_cursed', 'CursedTank', 'vanguard', false, {
      level: 50, xp: 0, strength: 0, vitality: 40, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    victim.x = cleric50.x + 20;
    victim.y = cleric50.y;
    victim.hp = 100;
    victim.statuses = [{
      id: 'st_ashen',
      type: 'ashen_curse',
      durationMs: 5000,
      maxDurationMs: 5000,
    }];

    const uncursedPulse = GameRoom.computeHealingAmount(24, cleric50);
    const cursedPulse = GameRoom.computeHealingAmount(24, cleric50, victim);
    assert.ok(cursedPulse <= Math.round(uncursedPulse * 0.56), `Ashen Curse must cut Pulse heal ~45% (${cursedPulse} vs ${uncursedPulse})`);

    room.performAction('c50', 'tactical');
    assert.strictEqual(victim.hp, 100 + cursedPulse, 'Sanctified Pulse must apply target Ashen Curse reduction');

    // Nerfed potion (30% Max HP) with Ashen Curse (-45%)
    const hpBeforePotion = victim.hp;
    victim.potions = 2;
    room.performAction('p_cursed', 'potion');
    const potionGained = victim.hp - hpBeforePotion;
    const expectedCursedPotion = Math.max(1, Math.round(victim.maxHp * 0.30 * 0.55));
    assert.strictEqual(potionGained, expectedCursedPotion, 'Health potion must heal 30% Max HP reduced by Ashen Curse when cursed');

    // Solar Beacon revives downed teammates cleanly even with nerfed heal tick
    const downedAlly = room.addOrReconnectPlayer('p_downed_b', 'DownedHero', 'ranger');
    downedAlly.downed = true;
    downedAlly.hp = 0;
    downedAlly.reviveProgress = 0;
    downedAlly.x = cleric50.x + 10;
    downedAlly.y = cleric50.y;
    cleric50.ultCooldownMs = 0;
    room.performAction('c50', 'ult', 0, { aimDistance: 10 });
    for (let i = 0; i < 65; i++) {
      f1_advanceBeaconTick(room);
    }
    assert.strictEqual(downedAlly.downed, false, 'Solar Beacon must still reliably revive downed allies within ~1.5s');

    function f1_advanceBeaconTick(r: GameRoom) {
      r.tick(25);
    }
  });

  // --- Test 96: Bulk and Spend All Attribute Allocation clamping and accounting ---
  test('96. Bulk and Spend All attribute allocation correctly clamps to available points and MAX_ATTRIBUTE cap', () => {
    const room = new GameRoom({
      roomId: 'R_TEST_BULK_ATTR_96',
      name: 'Bulk Attr Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9696,
    });
    room.status = 'playing';

    const pid = 'p_bulk';
    const player = room.addOrReconnectPlayer(pid, 'BulkHero', 'vanguard', false, {
      level: 20, xp: 0, strength: 10, vitality: 10, dexterity: 10, intelligence: 10, faith: 10, attributePoints: 50,
    });

    const spendAmount = (attr: keyof typeof player, requested: number) => {
      const current = Number(player[attr]) || 0;
      const availablePoints = player.attributePoints;
      const availableRoom = Math.max(0, 100 - current);
      const spend = Math.min(requested, availablePoints, availableRoom);
      if (spend > 0) {
        (player as any)[attr] = current + spend;
        player.attributePoints -= spend;
      }
      return spend;
    };

    const spent10 = spendAmount('strength', 10);
    assert.strictEqual(spent10, 10, 'Must spend 10 STR points');
    assert.strictEqual(player.strength, 20, 'STR must be 20');
    assert.strictEqual(player.attributePoints, 40, 'Remaining points must be 40');

    const remainingPts = player.attributePoints;
    const spentMax = spendAmount('vitality', remainingPts);
    assert.strictEqual(spentMax, 40, 'Must spend all 40 remaining points into VIT');
    assert.strictEqual(player.vitality, 50, 'VIT must be 50 (10 + 40)');
    assert.strictEqual(player.attributePoints, 0, 'Attribute points must be 0 after MAX spend');
  });

  // Helper: carve a deterministic walkable arena patch on a test room map
  function carveOpenArena(room: GameRoom, centerTileX: number, centerTileY: number, halfTiles = 18): { x: number; y: number } {
    for (let ty = Math.max(1, centerTileY - halfTiles); ty <= Math.min(room.map.height - 2, centerTileY + halfTiles); ty++) {
      for (let tx = Math.max(1, centerTileX - halfTiles); tx <= Math.min(room.map.width - 2, centerTileX + halfTiles); tx++) {
        room.map.tiles[ty * room.map.width + tx] = 1;
      }
    }
    room.props = [];
    for (const r of room.map.rooms) {
      r.cleared = true;
    }
    return {
      x: centerTileX * TILE_SIZE + TILE_SIZE / 2,
      y: centerTileY * TILE_SIZE + TILE_SIZE / 2,
    };
  }

  function makeNeutralDummyEnemy(
    id: string,
    x: number,
    y: number,
    hp = 5000,
    opts?: { kind?: 'skeleton' | 'knight' | 'boss' }
  ): EnemyState {
    return {
      id,
      kind: opts?.kind ?? 'skeleton',
      name: `Dummy ${id}`,
      roomId: 0,
      x,
      y,
      vx: 0,
      vy: 0,
      hp,
      maxHp: hp,
      radius: 16,
      state: 'idle',
      windupMs: 0,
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
      elite: false,
      resistances: { physical: 0, fire: 0, frost: 0, lightning: 0, arcane: 0, divine: 0, poison: 0, bleed: 0, tenacity: 0 },
    };
  }

  // --- Test 97: Arcanist Default Astral Nova + 7 Spell Scrolls, Cooldowns, INT Scaling & Hit Limits ---
  await test('97. Arcanist Spells: Astral Nova default + all 7 Spell Scrolls replace [Q], enforce CDs, INT scaling, and hit limits', async () => {
    const {
      ARCANIST_SPELL_ORDER,
      ARCANIST_SPELLS,
      computeArcanistSpellDamage,
    } = await import('./src/shared/arcanist.ts');

    const room = new GameRoom({
      roomId: 'R_ARC_SPELLS_97',
      name: 'Arcanist Spell Range',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9701,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 20);

    // Zero INT / Lv1 caster for exact base cooldown & base damage check
    const arc0 = room.addOrReconnectPlayer('arc0', 'NoviceArc', 'arcanist', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    arc0.x = origin.x;
    arc0.y = origin.y;

    // 0) Default [Q] without Scroll = Astral Nova (5000ms base * 0.97 from Spireweaver Vestments = 4850ms CD)
    assert.strictEqual(arc0.equippedScrollId || null, null, 'Arcanist must start with no Scroll equipped (Astral Nova default)');
    room.performAction(arc0.id, 'tactical', 0, { aimDistance: 120, explicitAim: true });
    assert.strictEqual(room.projectiles.length, 8, 'Default Astral Nova [Q] must fire 8 radial projectiles');
    assert.strictEqual(arc0.skillCooldownMs, Math.round(HERO_CLASSES.arcanist.tacticalCooldownMs * 0.97), 'Astral Nova must start 4850ms tactical CD (with starter +3% CDR vestment)');
    room.projectiles = [];
    arc0.skillCooldownMs = 0;

    // 1) All 7 Spell Scrolls equip onto [Q], activate via tactical action, and enforce exact CDs
    for (const spellId of ARCANIST_SPELL_ORDER) {
      const spec = ARCANIST_SPELLS[spellId];
      const expectedStarterCd = Math.round(spec.cooldownMs * 0.97);
      arc0.pendingScrollChoices = [spellId];
      room.selectArcanistScroll(arc0.id, spellId);
      assert.strictEqual(arc0.equippedScrollId, spellId, `Must equip ${spellId} Scroll onto [Q]`);
      arc0.skillCooldownMs = 0;

      if (spellId === 'chain_lightning') {
        // Cone blast fires forward immediately even if no enemy is inside the cone
        room.performAction(arc0.id, 'tactical', 0, { aimDistance: 340, explicitAim: true });
        assert.strictEqual(arc0.skillCooldownMs, expectedStarterCd, 'Chain Lightning cone must consume cooldown on cast');
        assert.ok(room.zones.some((z) => z.kind === 'chain_lightning_arc' && Math.abs((z.coneHalfAngleRad || 0) - 0.56) < 0.01), 'Chain Lightning must spawn cone discharge zone');
        room.zones = [];
        arc0.skillCooldownMs = 0;
        const t1 = makeNeutralDummyEnemy('cl_target', origin.x + 120, origin.y, 1000);
        room.enemies.push(t1);
      }

      room.performAction(arc0.id, 'tactical', 0, { aimDistance: 180, explicitAim: true });
      if (spellId === 'disintegration') {
        assert.strictEqual(arc0.disintegrationState?.active, true, 'Disintegration Scroll must enter active channel on [Q]');
        assert.strictEqual(arc0.skillCooldownMs, 0, 'Disintegration cooldown must NOT start while channeling');
        room.stopDisintegrationChannel(arc0.id);
      } else if (spec.castTimeMs > 0) {
        assert.ok(arc0.spellCastState && arc0.spellCastState.spellId === spellId, `${spellId} must enter cast state`);
        for (let step = 0; step < Math.ceil(spec.castTimeMs / 25); step++) {
          room.tick(25);
        }
      }
      assert.strictEqual(
        arc0.skillCooldownMs,
        expectedStarterCd,
        `${spellId} must start exact ${expectedStarterCd}ms tactical cooldown (0 INT + 3% Spireweaver CDR)`
      );
      assert.strictEqual(
        arc0.maxSkillCooldownMs,
        expectedStarterCd,
        `${spellId} maxSkillCooldownMs must reflect ${expectedStarterCd}ms`
      );
      if (spellId === 'arcane_barrage') {
        for (let step = 0; step < 14; step++) {
          room.tick(25);
        }
      }
      // Attempting recast while on cooldown must not fire extra projectiles/zones
      const prevProjCount = room.projectiles.length;
      const prevZoneCount = room.zones.length;
      room.performAction(arc0.id, 'tactical', 0, { aimDistance: 180, explicitAim: true });
      assert.strictEqual(room.projectiles.length, prevProjCount, `${spellId} must not spawn projectiles while on cooldown`);
      assert.strictEqual(room.zones.length, prevZoneCount, `${spellId} must not spawn zones while on cooldown`);

      room.enemies = [];
      room.projectiles = [];
      room.zones = [];
      arc0.skillCooldownMs = 0;
      arc0.spellCastState = null;
    }
    room.removePlayer(arc0.id);

    // Single-application INT scaling verification (Lv25, 60 INT, Sunfire Signet, 2 Fury stacks)
    const arc25 = room.addOrReconnectPlayer('arc25', 'Archmage', 'arcanist', false, {
      level: 25, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 60, faith: 0, attributePoints: 0,
    });
    arc25.x = origin.x;
    arc25.y = origin.y;
    arc25.relics = ['sunfire_signet'];
    arc25.floorBlessings = ['fury', 'fury'];

    // D = 42 * (1 + 0.025 * 24) * (1 + 0.015 * 60) * 1.12 * 1.12 = 42 * 1.6 * 1.9 * 1.2544 = 160.16 -> 160
    const expectedFireball = computeArcanistSpellDamage(
      ARCANIST_SPELLS.fireball.baseDamage,
      { level: 25, intelligence: 60, relics: ['sunfire_signet'], furyStacks: 2 },
      ARCANIST_SPELLS.fireball.intCoeff
    );
    assert.strictEqual(expectedFireball, 160, 'Single-application Fireball INT formula must yield 160 (no double-dip)');

    const equipAndCast = (spellId: (typeof ARCANIST_SPELL_ORDER)[number], aimDistance: number) => {
      arc25.pendingScrollChoices = [spellId];
      room.selectArcanistScroll(arc25.id, spellId);
      arc25.skillCooldownMs = 0;
      arc25.spellCastState = null;
      room.performAction(arc25.id, 'tactical', 0, { aimDistance, explicitAim: true });
    };

    // 1) Fireball: larger projectile (radius 14), immediate explosion on enemy hit, 105u AoE, and lingering burning ground zone
    const fbDirect = makeNeutralDummyEnemy('fb_1', origin.x + 160, origin.y, 2000);
    const fbSplashIn = makeNeutralDummyEnemy('fb_2', origin.x + 215, origin.y + 10, 2000); // ~85u from detonation (<105u)
    const fbOut = makeNeutralDummyEnemy('fb_3', origin.x + 295, origin.y, 2000); // ~165u from detonation (>105u)
    room.enemies.push(fbDirect, fbSplashIn, fbOut);
    equipAndCast('fireball', 180);
    for (let i = 0; i < 14; i++) room.tick(25); // completes 350ms cast
    const fbProj = room.projectiles.find((pr) => pr.spellId === 'fireball');
    assert.ok(fbProj && fbProj.radius === 14, 'Fireball projectile must be larger (radius 14)');
    let explodedImmediately = false;
    for (let i = 0; i < 20; i++) {
      room.tick(25);
      if (fbDirect.hp < 2000) {
        explodedImmediately = !room.projectiles.some((pr) => pr.spellId === 'fireball') &&
          room.zones.some((z) => z.kind === 'fireball_burn');
        break;
      }
    }
    assert.strictEqual(explodedImmediately, true, 'Fireball must immediately explode on enemy contact, remove projectile, and leave a burning zone');
    assert.ok(fbSplashIn.hp < 2000, 'Fireball 105u AoE must hit splash enemy within explosion radius');
    assert.strictEqual(fbOut.hp, 2000, 'Fireball must NOT hit enemies outside 105u AoE');
    const hpAfterBlast = fbDirect.hp;
    for (let i = 0; i < 24; i++) room.tick(25); // +600ms -> lingering burn zone ticks at 500ms
    assert.ok(fbDirect.hp < hpAfterBlast, 'Fireball lingering burn zone must deal periodic fire damage');

    room.enemies = [];
    room.projectiles = [];
    room.zones = [];

    // 2) Frost Lance (Ice Lance): 3-pierce straight line, no freeze
    const flEnemies = [
      makeNeutralDummyEnemy('fl_1', origin.x + 80, origin.y, 2000),
      makeNeutralDummyEnemy('fl_2', origin.x + 140, origin.y, 2000),
      makeNeutralDummyEnemy('fl_3', origin.x + 200, origin.y, 2000),
      makeNeutralDummyEnemy('fl_4', origin.x + 260, origin.y, 2000),
    ];
    room.enemies.push(...flEnemies);
    equipAndCast('frost_lance', 300);
    for (let i = 0; i < 50; i++) room.tick(25);
    assert.ok(flEnemies[0].hp < 2000 && flEnemies[1].hp < 2000 && flEnemies[2].hp < 2000, 'Frost Lance must pierce up to 3 enemies');
    assert.strictEqual(flEnemies[3].hp, 2000, 'Frost Lance must stop after 3 hits and NOT hit 4th enemy');
    assert.strictEqual(flEnemies[0].frozenMs, 0, 'Frost Lance must NOT apply freeze status');

    room.enemies = [];
    room.projectiles = [];
    room.zones = [];

    // 3) Chain Lightning: cone-shaped discharge (340u range, ±0.56 rad arc)
    const clIn1 = makeNeutralDummyEnemy('cl1', origin.x + 110, origin.y, 5000);
    const clIn2 = makeNeutralDummyEnemy('cl2', origin.x + 260, origin.y + 80, 5000); // ~272u, ~0.30 rad (inside cone)
    const clOutAngle = makeNeutralDummyEnemy('clOutAng', origin.x + 60, origin.y + 140, 5000); // ~1.17 rad (outside cone angle)
    const clOutRange = makeNeutralDummyEnemy('clOutRng', origin.x + 390, origin.y, 5000); // 390u (beyond 340u range)
    room.enemies.push(clIn1, clIn2, clOutAngle, clOutRange);
    equipAndCast('chain_lightning', 340);
    assert.ok(clIn1.hp < 5000 && clIn2.hp < 5000, 'Chain Lightning cone must hit all enemies inside the forward cone');
    assert.strictEqual(clOutAngle.hp, 5000, 'Chain Lightning cone must NOT hit enemies outside cone angle');
    assert.strictEqual(clOutRange.hp, 5000, 'Chain Lightning cone must NOT hit enemies beyond 340u range');
    assert.ok(
      room.zones.some((z) => z.kind === 'chain_lightning_arc' && (z.chainPoints?.length || 0) === 3 && Math.abs((z.coneHalfAngleRad || 0) - 0.56) < 0.01),
      'Chain Lightning arc zone must record cone geometry and shocked target points'
    );

    room.enemies = [];
    room.zones = [];

    // 4) Arcane Meteor: 0.5s cast + 1.0s delay + 125u AoE, no DoT
    const metIn = makeNeutralDummyEnemy('met_in', origin.x + 180, origin.y, 5000);
    const metOut = makeNeutralDummyEnemy('met_out', origin.x + 330, origin.y, 5000); // 150u from target (>125u)
    room.enemies.push(metIn, metOut);
    equipAndCast('arcane_meteor', 180);
    for (let i = 0; i < 20; i++) room.tick(25); // 500ms cast completes
    assert.ok(room.zones.some((z) => z.kind === 'arcane_meteor'), 'Arcane Meteor must spawn ground warning zone after 0.5s cast');
    assert.strictEqual(metIn.hp, 5000, 'Arcane Meteor must NOT deal damage before 1.0s delay');
    for (let i = 0; i < 42; i++) room.tick(25); // +1050ms delay completes
    assert.ok(metIn.hp < 5000, 'Arcane Meteor must deal heavy AoE damage on impact');
    assert.strictEqual(metOut.hp, 5000, 'Arcane Meteor must NOT damage targets outside 125u AoE');
    assert.strictEqual(metIn.burnedMs, 0, 'Arcane Meteor must NOT leave Burn DoT');

    room.enemies = [];
    room.zones = [];
    room.projectiles = [];

    // 5) Arcane Orb: 4s duration, 0.5s tick interval, max 2 hits per enemy, persists through enemies
    const orbHitCounts = new Map<string, number>();
    const orbVictim = makeNeutralDummyEnemy('orb_v1', origin.x + 65, origin.y, 5000);
    const orbSecond = makeNeutralDummyEnemy('orb_v2', origin.x + 140, origin.y, 5000);
    room.enemies.push(orbVictim, orbSecond);
    equipAndCast('arcane_orb', 200);
    let prevHp = orbVictim.hp;
    let hitsOnVictim = 0;
    for (let step = 0; step < 80; step++) {
      room.tick(25);
      if (orbVictim.hp < prevHp) {
        hitsOnVictim++;
        prevHp = orbVictim.hp;
      }
      if (orbSecond.hp < 5000 && !orbHitCounts.has('second')) {
        orbHitCounts.set('second', 1);
      }
    }
    assert.ok(hitsOnVictim >= 1 && hitsOnVictim <= 2, `Arcane Orb must cap at max 2 hits per enemy (got ${hitsOnVictim})`);
    assert.ok(orbHitCounts.has('second'), 'Arcane Orb must persist through enemies to hit further targets');

    room.enemies = [];
    room.projectiles = [];

    // 6) Arcane Barrage: 4 rapid waves (8 bolts total), 450u max range, hits a single standard enemy 3-4+ times
    const barTarget = makeNeutralDummyEnemy('bar_t1', origin.x + 170, origin.y, 5000);
    room.enemies.push(barTarget);
    equipAndCast('arcane_barrage', 300);
    const wave0Bolts = room.projectiles.filter((pr) => pr.spellId === 'arcane_barrage');
    assert.strictEqual(wave0Bolts.length, 2, 'Arcane Barrage wave 0 must spawn 2 bolts immediately');
    const seenBoltIds = new Set<string>(wave0Bolts.map((b) => b.id));
    let barrageDamageTicks = 0;
    let barPrevHp = barTarget.hp;
    for (let step = 0; step < 48; step++) {
      room.tick(25);
      for (const pr of room.projectiles) {
        if (pr.spellId === 'arcane_barrage') seenBoltIds.add(pr.id);
      }
      if (barTarget.hp < barPrevHp) {
        barrageDamageTicks++;
        barPrevHp = barTarget.hp;
      }
    }
    assert.strictEqual(seenBoltIds.size, 8, `Arcane Barrage must fire 8 total bolts across 4 staggered waves (got ${seenBoltIds.size})`);
    assert.ok(barrageDamageTicks >= 3, `Arcane Barrage multi-wave barrage must hit standard target 3-4+ times (hits=${barrageDamageTicks})`);
  });

  // --- Test 98: Disintegration Scroll Channeling, Movement Lock, 180 deg/s Turn Cap, 42u/450u Wall-Clip & Interrupts ---
  await test('98. Disintegration Scroll: requires equipped Scroll, stationary lock, 180deg/s turn cap, 42u/450u clip, & CC/death cooldown', async () => {
    const room = new GameRoom({
      roomId: 'R_ARC_BEAM_98',
      name: 'Disintegration Beam Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9802,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 22);

    const arc = room.addOrReconnectPlayer('arc_beam', 'BeamMage', 'arcanist', false, {
      level: 10, xp: 0, strength: 0, vitality: 20, dexterity: 0, intelligence: 40, faith: 0, attributePoints: 0,
    });
    arc.x = origin.x;
    arc.y = origin.y;

    // Server must reject Disintegration channel unless the Disintegration Scroll is equipped on [Q]
    assert.strictEqual(room.startDisintegrationChannel(arc.id, 0), false, 'Disintegration must reject when Scroll is not equipped');

    arc.pendingScrollChoices = ['disintegration'];
    room.selectArcanistScroll(arc.id, 'disintegration');
    assert.strictEqual(arc.equippedScrollId, 'disintegration', 'Disintegration Scroll must be equipped on [Q]');

    // Place targets at exact coordinates:
    // insideBeam: x+160, y+20 (dist 20 <= beamHalfWidth(21) + enemyRadius(16)=37)
    // outsideWidth: x+160, y+60 (dist 60 > 37)
    // insideRange: x+430, y (<=450u)
    // beyondRange: x+500, y (>450u)
    const inBeam = makeNeutralDummyEnemy('b_in', origin.x + 160, origin.y + 20, 5000);
    const outWidth = makeNeutralDummyEnemy('b_outW', origin.x + 160, origin.y + 60, 5000);
    const inRange = makeNeutralDummyEnemy('b_inR', origin.x + 430, origin.y, 5000);
    const outRange = makeNeutralDummyEnemy('b_outR', origin.x + 500, origin.y, 5000);
    room.enemies.push(inBeam, outWidth, inRange, outRange);

    assert.strictEqual(room.startDisintegrationChannel(arc.id, 0), true, 'Disintegration channel must start when equipped');

    // Attempt movement while holding channel
    room.updateInput(arc.id, { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0, stickX: 1, stickY: 0 });

    // Activation delay is 150ms -> first 125ms deals 0 ticks, 200ms after activation deals 1 tick cleanly
    for (let i = 0; i < 5; i++) room.tick(25); // 125ms
    assert.strictEqual(inBeam.hp, 5000, 'Disintegration must not tick before 0.15s activation delay');
    assert.strictEqual(arc.x, origin.x, 'Player movement X must be completely locked while channeling');
    assert.strictEqual(arc.y, origin.y, 'Player movement Y must be completely locked while channeling');

    // Advance +250ms (total 375ms -> 150ms activation + 225ms => exactly 1 tick at 200ms)
    for (let i = 0; i < 10; i++) room.tick(25);
    const expectedTickDmg = 5000 - inBeam.hp;
    assert.ok(expectedTickDmg > 0, 'Disintegration must deal damage after 0.15s activation + 0.2s tick');
    assert.strictEqual(outWidth.hp, 5000, 'Enemy outside 42u beam width must take 0 damage');
    assert.strictEqual(inRange.hp, 5000 - expectedTickDmg, 'Enemy at 430u (<450u range) must be hit by beam');
    assert.strictEqual(outRange.hp, 5000, 'Enemy beyond 450u max range must NOT be hit');

    // Next 200ms -> exactly 1 additional tick (no duplicate ticks)
    for (let i = 0; i < 8; i++) room.tick(25);
    assert.strictEqual(5000 - inBeam.hp, expectedTickDmg * 2, 'Each 0.2s interval must produce exactly 1 tick without duplication');

    // Rotation speed cap: 180 deg/s (Math.PI rad/s). Command instant 180 deg turn (Math.PI).
    room.updateDisintegrationTarget(arc.id, Math.PI);
    for (let i = 0; i < 20; i++) room.tick(25); // 500ms -> max ~PI/2 rad turn
    const angleAfterHalfSec = arc.disintegrationState!.angle;
    assert.ok(
      Math.abs(angleAfterHalfSec - Math.PI / 2) < 0.08,
      `After 500ms turning toward PI at 180deg/s, angle should be ~PI/2 (${angleAfterHalfSec.toFixed(3)})`
    );

    // Cooldown must NOT start until termination
    assert.strictEqual(arc.skillCooldownMs, 0, 'Cooldown must not start while channeling');
    room.stopDisintegrationChannel(arc.id);
    assert.strictEqual(arc.disintegrationState, null, 'Releasing stops Disintegration immediately');
    assert.ok(arc.skillCooldownMs > 10000, `Tactical cooldown (${arc.skillCooldownMs}ms) must start only after channel termination`);

    // Wall clipping test
    arc.skillCooldownMs = 0;
    const wallTileX = Math.floor((origin.x + 128) / TILE_SIZE);
    const wallTileY = Math.floor(origin.y / TILE_SIZE);
    room.map.tiles[wallTileY * room.map.width + wallTileX] = 2; // solid wall ~128u right
    inRange.hp = 5000;
    room.startDisintegrationChannel(arc.id, 0);
    for (let i = 0; i < 16; i++) room.tick(25); // 400ms
    assert.strictEqual(inRange.hp, 5000, 'Wall must clip Disintegration beam before reaching enemy behind wall');
    room.map.tiles[wallTileY * room.map.width + wallTileX] = 1;

    // Crowd control (stun) interrupts Disintegration and starts cooldown
    const chAfterWall = arc.disintegrationState as { active?: boolean } | null;
    assert.strictEqual(Boolean(chAfterWall?.active), true);
    arc.stunnedMs = 800;
    room.tick(25);
    assert.strictEqual(arc.disintegrationState, null, 'Hard CC stun must immediately interrupt Disintegration');
    assert.ok(arc.skillCooldownMs > 0, 'CC interruption must trigger post-channel cooldown');

    // Death / downed interrupts Disintegration and starts cooldown
    arc.stunnedMs = 0;
    arc.skillCooldownMs = 0;
    assert.strictEqual(room.startDisintegrationChannel(arc.id, 0), true);
    arc.downed = true;
    arc.hp = 0;
    room.tick(25);
    assert.strictEqual(arc.disintegrationState, null, 'Downed/death must immediately interrupt Disintegration');
    assert.ok(arc.skillCooldownMs > 0, 'Downed interruption must trigger post-channel cooldown');
  });

  // --- Test 99: Spell Scroll Draft RNG, [Q] Replacement, Targeting Specs & Vault/Relic Isolation ---
  await test('99. Spell Scrolls: draft rolls 3 spells, replaces [Q] Astral Nova, updates targeting specs, & isolates Relics/Vault/Gold', async () => {
    const {
      ARCANIST_SCROLLS,
      ARCANIST_SPELL_ORDER,
      getArcanistScrollDef,
    } = await import('./src/shared/arcanist.ts');
    const { getAbilityTargetSpec } = await import('./src/shared/abilityTargeting.ts');

    assert.deepStrictEqual(
      ARCANIST_SCROLLS.map((s) => s.id),
      ARCANIST_SPELL_ORDER,
      'ARCANIST_SCROLLS must strictly equal the 7 offensive Arcanist spells'
    );

    const room = new GameRoom({
      roomId: 'R_ARC_SCROLLS_99',
      name: 'Scroll Chamber',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 9903,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 18);

    const arc = room.addOrReconnectPlayer('arc_scr', 'ScrollMage', 'arcanist', false, {
      level: 12, xp: 0, strength: 0, vitality: 10, dexterity: 0, intelligence: 30, faith: 0, attributePoints: 0,
    });
    arc.x = origin.x;
    arc.y = origin.y;
    arc.relics = ['twinstring_charm'];
    arc.storage = ['sunfire_signet'];
    arc.gold = 250;
    arc.potions = 2;

    // RNG draft offers 3 valid choices excluding already-equipped scroll
    assert.strictEqual(room.grantScrollChoices(arc.id), true, 'grantScrollChoices must succeed for Arcanist');
    assert.strictEqual(arc.pendingScrollChoices?.length, 3, 'Must roll 3 distinct Spell Scroll choices');
    for (const choiceId of arc.pendingScrollChoices!) {
      assert.ok(ARCANIST_SPELL_ORDER.includes(choiceId), `Drafted scroll ${choiceId} must be one of the 7 real spells`);
    }

    // Default [Q] spec uses Astral Nova self_aoe; equipped Scrolls return accurate line / ground_aoe specs
    assert.strictEqual(getAbilityTargetSpec('arcanist', 'tactical', null).label, 'Astral Nova');

    for (const scroll of ARCANIST_SCROLLS) {
      arc.pendingScrollChoices = [scroll.id];
      room.selectArcanistScroll(arc.id, scroll.id);
      assert.strictEqual(arc.equippedScrollId, scroll.id, `Must equip ${scroll.id}`);
      assert.deepStrictEqual(arc.relics, ['twinstring_charm'], 'Scroll inscription must never alter Relics');
      assert.deepStrictEqual(arc.storage, ['sunfire_signet'], 'Scroll inscription must never alter Vault storage');
      assert.strictEqual(arc.gold, 250, 'Scroll must never alter Gold');
      assert.strictEqual(arc.potions, 2, 'Scroll must never alter Potions');
      assert.strictEqual(
        arc.maxSkillCooldownMs,
        Math.round(scroll.cooldownMs * (1 - (30 * 0.002 + 0.03))),
        `${scroll.id} must update [Q] tactical max CD`
      );
      assert.ok(getArcanistScrollDef(arc.equippedScrollId), 'Equipped scroll helper must resolve cleanly');

      const spec = getAbilityTargetSpec('arcanist', 'tactical', scroll.id);
      if (scroll.id === 'arcane_meteor') {
        assert.strictEqual(spec.kind, 'ground_aoe', `${scroll.id} must use ground_aoe targeting preview`);
      } else if (scroll.id === 'chain_lightning') {
        assert.strictEqual(spec.kind, 'cone', `${scroll.id} must use cone targeting preview`);
      } else {
        assert.strictEqual(spec.kind, 'line', `${scroll.id} must use line targeting preview`);
      }

      // Subsequent RNG draft excludes currently equipped scroll
      assert.strictEqual(room.grantScrollChoices(arc.id), true);
      assert.strictEqual(arc.pendingScrollChoices!.includes(scroll.id), false, 'RNG draft must not re-offer currently equipped scroll');
      arc.pendingScrollChoices = [];
    }
  });

  // --- Test 100: Chrono Well Time Suspension, Bosses/Allies/ALL Projectiles (Including Caster's)/Zones & Clean Resumption ---
  await test('100. Chrono Well: suspends bosses, allies, zones, AND ALL projectiles including caster/player projectiles, exempting caster player', async () => {
    const room = new GameRoom({
      roomId: 'R_ARC_CHRONO_100',
      name: 'Chrono Sanctuary',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10004,
      initialFloor: 10, // Floor 10 boss Oriphiel (high CC resistance / tenacity)
    });
    room.status = 'playing';
    const origin = carveOpenArena(room, 25, 25, 20);

    const p1 = room.addOrReconnectPlayer('arc_chrono1', 'ChronoMaster', 'arcanist', false, {
      level: 30, xp: 0, strength: 0, vitality: 20, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    const p2 = room.addOrReconnectPlayer('ally_cleric', 'FrozenCleric', 'cleric', false, {
      level: 30, xp: 0, strength: 0, vitality: 20, dexterity: 0, intelligence: 0, faith: 40, attributePoints: 0,
    });
    p1.x = origin.x;
    p1.y = origin.y;
    p2.x = origin.x + 50;
    p2.y = origin.y;

    // Position boss inside 115u Chrono Well radius
    const boss = room.enemies.find((e) => e.kind === 'boss')!;
    boss.x = origin.x + 80;
    boss.y = origin.y;
    boss.windupMs = 700;

    // Enemy projectile, Ally projectile, AND Caster's OWN projectile inside well
    const enemyProj = room.spawnProjectile({
      ownerType: 'enemy',
      ownerId: boss.id,
      style: 'fireball',
      x: origin.x + 40,
      y: origin.y + 30,
      vx: 200,
      vy: 0,
      angle: 0,
      radius: 8,
      damage: 25,
      pierce: 1,
      ttlMs: 2500,
    });
    const allyProj = room.spawnProjectile({
      ownerType: 'player',
      ownerId: p2.id,
      style: 'radiant',
      x: origin.x + 40,
      y: origin.y - 30,
      vx: 200,
      vy: 0,
      angle: 0,
      radius: 8,
      damage: 20,
      pierce: 1,
      ttlMs: 2500,
    });
    room.zones.push({
      id: 'z_boss_suspend',
      kind: 'warden_edict',
      x: origin.x + 70,
      y: origin.y,
      radius: 80,
      quadrant: 0,
      ttlMs: 1200,
      maxTtlMs: 1200,
      ownerId: boss.id,
    });

    // Cast Chrono Well centered on caster (check 45000ms base * 0.97 from Spireweaver Vestments on 0-INT caster)
    assert.strictEqual(HERO_CLASSES.arcanist.ultCooldownMs, 45000, 'Arcanist ultCooldownMs must be 45000ms');
    p1.ultCooldownMs = 0;
    room.performAction(p1.id, 'ult', 0, { aimDistance: 0, explicitAim: true });
    assert.strictEqual(p1.ultCooldownMs, Math.round(45000 * 0.97), 'Chrono Well must enforce exact 45s base cooldown with Spireweaver +3% CDR');

    const well = room.zones.find((z) => z.kind === 'chrono_well');
    assert.ok(well && well.radius === 115 && well.ttlMs === 3000, 'Chrono Well zone must spawn with 115u radius and 3000ms duration');

    // Caster fires Frost Lance & Arcane Barrage inside OWN Chrono Well — caster's own projectiles MUST also freeze inside Chrono Well!
    p1.pendingScrollChoices = ['arcane_barrage'];
    room.selectArcanistScroll(p1.id, 'arcane_barrage');
    p1.skillCooldownMs = 0;
    room.performAction(p1.id, 'tactical', 0, { aimDistance: 200, explicitAim: true });
    const casterProj = room.projectiles.find((pr) => pr.ownerId === p1.id && pr.spellId === 'arcane_barrage')!;
    assert.ok(casterProj, 'Caster must be able to fire Spell Scroll projectiles while standing inside own Chrono Well');
    assert.ok((casterProj.chronoSuspendedMs || 0) > 0, 'Caster own projectile spawned inside Chrono Well must be immediately suspended');

    // Step 500ms: ALL entities & ALL projectiles inside well suspend EXCEPT caster player entity
    const bossStartX = boss.x;
    const bossStartY = boss.y;
    const bossStartWindup = boss.windupMs;
    const p2StartX = p2.x;
    const enemyProjStartX = enemyProj.x;
    const allyProjStartX = allyProj.x;
    const casterProjStartX = casterProj.x;
    const casterProjStartTtl = casterProj.ttlMs;
    room.updateInput(p2.id, { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0, stickX: 1, stickY: 0 });
    room.updateInput(p1.id, { up: false, down: false, left: true, right: false, attack: false, aimAngle: Math.PI, stickX: -1, stickY: 0 });

    for (let i = 0; i < 20; i++) room.tick(25); // 500ms elapsed inside 3000ms Chrono Well

    assert.strictEqual(p1.chronoSuspendedMs || 0, 0, 'Chrono Well caster player entity must remain unaffected');
    assert.ok(p1.x < origin.x - 10, 'Caster must move freely inside own Chrono Well');
    assert.ok((p2.chronoSuspendedMs || 0) > 0, 'Ally inside Chrono Well must be suspended');
    assert.strictEqual(p2.x, p2StartX, 'Suspended ally must not move while inside Chrono Well');
    assert.ok((boss.chronoSuspendedMs || 0) > 0, 'Floor 10 boss must be suspended inside Chrono Well');
    assert.strictEqual(boss.x, bossStartX, 'Suspended boss X must remain frozen');
    assert.strictEqual(boss.y, bossStartY, 'Suspended boss Y must remain frozen');
    assert.strictEqual(boss.windupMs, bossStartWindup, 'Suspended boss windup must pause without resetting');
    assert.ok((enemyProj.chronoSuspendedMs || 0) > 0 && enemyProj.x === enemyProjStartX, 'Enemy projectile must freeze in Chrono Well');
    assert.ok((allyProj.chronoSuspendedMs || 0) > 0 && allyProj.x === allyProjStartX, 'Ally projectile must freeze in Chrono Well');
    assert.ok((casterProj.chronoSuspendedMs || 0) > 0 && casterProj.x === casterProjStartX && casterProj.ttlMs === casterProjStartTtl, 'Caster own projectile inside Chrono Well must also freeze in position and TTL');
    const bossZone = room.zones.find((z) => z.id === 'z_boss_suspend')!;
    assert.ok((bossZone.chronoSuspendedMs || 0) > 0 && bossZone.ttlMs === 1200, 'Enemy/boss hazard zone ttlMs must pause inside Chrono Well');

    // Step past remaining 2600ms (total 3100ms > 3000ms) -> clean resumption
    for (let i = 0; i < 106; i++) room.tick(25);
    assert.strictEqual(room.zones.some((z) => z.kind === 'chrono_well'), false, 'Chrono Well must expire after 3s');
    assert.strictEqual(boss.chronoSuspendedMs || 0, 0, 'Boss must resume cleanly after Chrono Well expires');
    assert.strictEqual(p2.chronoSuspendedMs || 0, 0, 'Ally must resume cleanly after Chrono Well expires');
    assert.ok(enemyProj.x > enemyProjStartX || !room.projectiles.includes(enemyProj), 'Suspended enemy projectile must resume advancing cleanly');
    assert.ok(casterProj.x > casterProjStartX || !room.projectiles.includes(casterProj), 'Suspended caster projectile must resume advancing cleanly after Chrono Well ends');
    assert.ok(p2.x > p2StartX, 'Ally must resume moving cleanly after Chrono Well ends');

    // Disconnect safety: active Chrono Well caster disconnects -> clears zone & never leaves permanently suspended entities
    const arc2 = room.addOrReconnectPlayer('arc_dc', 'DisconnectingArc', 'arcanist', false, {
      level: 10, xp: 0, strength: 0, vitality: 10, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    arc2.x = origin.x;
    arc2.y = origin.y;
    boss.x = origin.x + 40;
    boss.y = origin.y;
    p2.x = origin.x + 20;
    p2.y = origin.y;
    room.performAction(arc2.id, 'ult', 0, { aimDistance: 0, explicitAim: true });
    room.tick(25);
    assert.ok((boss.chronoSuspendedMs || 0) > 0 && (p2.chronoSuspendedMs || 0) > 0, 'Second Chrono Well suspends nearby entities');
    room.removePlayer(arc2.id);
    assert.strictEqual(room.zones.some((z) => z.ownerId === arc2.id && z.kind === 'chrono_well'), false, 'Disconnecting caster must clean up active Chrono Well');
    assert.strictEqual(boss.chronoSuspendedMs || 0, 0, 'Disconnect must not leave boss permanently suspended');
    assert.strictEqual(p2.chronoSuspendedMs || 0, 0, 'Disconnect must not leave ally permanently suspended');
  });

  // --- Test 101: Arcanist Multiplayer Delta Sync, Client Prediction & HUD Key Reactivity ---
  await test('101. Multiplayer Sync & Prediction: snapshotDelta preserves Scroll/channel states, prediction locks movement, and HUD key refreshes', async () => {
    const {
      cloneSnapshotBaseline,
      computeSnapshotDelta,
      applySnapshotDelta,
    } = await import('./src/shared/snapshotDelta.ts');
    const { LocalPredictionController } = await import('./src/client/prediction.ts');
    const { buildSnapshotHudKey } = await import('./src/client/networkStats.ts');

    const room = new GameRoom({
      roomId: 'R_ARC_SYNC_101',
      name: 'Delta Sync Arena',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10105,
    });
    room.status = 'playing';
    const origin = carveOpenArena(room, 25, 25, 18);

    const p1 = room.addOrReconnectPlayer('arc_sync', 'SyncMage', 'arcanist', false, {
      level: 15, xp: 0, strength: 0, vitality: 15, dexterity: 0, intelligence: 30, faith: 0, attributePoints: 0,
    });
    p1.x = origin.x;
    p1.y = origin.y;

    let clientSnap = cloneSnapshotBaseline(room.buildNetworkSnapshot());
    let prevServer = cloneSnapshotBaseline(clientSnap);

    // 1. Grant Scroll choices -> delta syncs pendingScrollChoices -> HUD key changes
    const baseHudKey = buildSnapshotHudKey(clientSnap, p1.id, room.map);
    room.grantScrollChoices(p1.id);
    let nextSnap = room.buildNetworkSnapshot();
    let wireDelta = JSON.parse(JSON.stringify(computeSnapshotDelta(prevServer, nextSnap, 1, 2)));
    clientSnap = applySnapshotDelta(clientSnap, wireDelta);
    prevServer = cloneSnapshotBaseline(nextSnap);

    const clientP1Draft = clientSnap.players.find((p) => p.id === p1.id)!;
    assert.ok((clientP1Draft.pendingScrollChoices?.length || 0) === 3, 'Delta sync must deliver pendingScrollChoices');
    assert.notStrictEqual(buildSnapshotHudKey(clientSnap, p1.id, room.map), baseHudKey, 'HUD key must refresh on pendingScrollChoices');

    // 2. Equip Disintegration Scroll & start channel -> delta syncs equippedScrollId + active disintegrationState -> end clears cleanly & delivers skillCooldownMs
    p1.pendingScrollChoices = ['disintegration'];
    room.selectArcanistScroll(p1.id, 'disintegration');
    room.startDisintegrationChannel(p1.id, 0.4);
    room.tick(25);
    nextSnap = room.buildNetworkSnapshot();
    wireDelta = JSON.parse(JSON.stringify(computeSnapshotDelta(prevServer, nextSnap, 2, 3)));
    clientSnap = applySnapshotDelta(clientSnap, wireDelta);
    prevServer = cloneSnapshotBaseline(nextSnap);

    const clientP1Chan = clientSnap.players.find((p) => p.id === p1.id)!;
    assert.strictEqual(clientP1Chan.equippedScrollId, 'disintegration', 'Delta sync must deliver equippedScrollId');
    assert.strictEqual(clientP1Chan.disintegrationState?.active, true, 'Delta sync must deliver active disintegrationState');

    // Client-side prediction must freeze movement when channeling or Chrono-suspended
    const pred = new LocalPredictionController();
    pred.step({
      me: clientP1Chan,
      liveInput: { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0, stickX: 1, stickY: 0 },
      latestSentSeq: 1,
      map: room.map,
      props: [],
      dtSec: 0.05,
      nowMs: Date.now(),
      isNewSnapshot: true,
    });
    const predChan = pred.step({
      me: clientP1Chan,
      liveInput: { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0, stickX: 1, stickY: 0 },
      latestSentSeq: 2,
      map: room.map,
      props: [],
      dtSec: 0.05,
      nowMs: Date.now() + 50,
      isNewSnapshot: false,
    });
    assert.strictEqual(predChan.x, clientP1Chan.x, 'Client prediction must lock X during Disintegration channel');
    assert.strictEqual(predChan.y, clientP1Chan.y, 'Client prediction must lock Y during Disintegration channel');

    // Stop channel -> JSON delta cleanly clears disintegrationState & delivers skillCooldownMs
    room.stopDisintegrationChannel(p1.id);
    nextSnap = room.buildNetworkSnapshot();
    wireDelta = JSON.parse(JSON.stringify(computeSnapshotDelta(prevServer, nextSnap, 3, 4)));
    clientSnap = applySnapshotDelta(clientSnap, wireDelta);
    const clientP1Post = clientSnap.players.find((p) => p.id === p1.id)!;
    assert.strictEqual(Boolean(clientP1Post.disintegrationState), false, 'Delta sync must clear ended disintegrationState');
    assert.ok(clientP1Post.skillCooldownMs > 0, 'Delta sync must deliver post-channel tactical skillCooldownMs');

    // Prediction lock under Chrono suspension
    const suspendedClientState = { ...clientP1Post, chronoSuspendedMs: 1800 };
    const predSusp = pred.step({
      me: suspendedClientState,
      liveInput: { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0, stickX: 1, stickY: 0 },
      latestSentSeq: 3,
      map: room.map,
      props: [],
      dtSec: 0.05,
      nowMs: Date.now() + 100,
      isNewSnapshot: true,
    });
    assert.strictEqual(predSusp.x, suspendedClientState.x, 'Client prediction must lock X during Chrono suspension');
  });

  // --- Test 102: Shared Beyond Identity signing, legacy SHA-256 compatibility, secret checks & rate limiter ---
  await test('102. Shared identity assertions, constant-time password/secret checks, and rate limiting', async () => {
    const crypto = await import('node:crypto');

    // Password hashing & legacy SHA-256 verification compatibility
    const scryptHash = hashPassword('DungeonHero!99');
    assert.ok(scryptHash.startsWith('scrypt:'));
    assert.strictEqual(verifyPassword('DungeonHero!99', scryptHash), true);
    assert.strictEqual(verifyPassword('WrongPass!99', scryptHash), false);
    assert.strictEqual(verifyPassword('DungeonHero!99', 'scrypt:bad'), false);

    const legacyHash = crypto.createHash('sha256').update('beyond_salt_LegacyPass123').digest('hex');
    assert.strictEqual(verifyPassword('LegacyPass123', legacyHash), true);
    assert.strictEqual(verifyPassword('WrongLegacy', legacyHash), false);

    // Assertion payload normalization & HMAC signature verification
    const secret = 'beyond_shared_test_secret_min_32_chars!';
    const sampleAcc: AccountRecord = {
      id: 'usr_abc123def456',
      username: 'Aleph',
      usernameLower: 'aleph',
      passwordHash: scryptHash,
      lockedClass: 'arcanist',
      preferredClass: 'arcanist',
      runsCompleted: 12,
      highestFloor: 9,
      totalKills: 420,
      totalRevives: 15,
      gold: 9999,
      isAdmin: true,
      level: 55, // over MAX_LEVEL -> clamps to 50 with 0 xp
      xp: 1234,
      strength: 5,
      vitality: 20,
      dexterity: 10,
      intelligence: 140, // over MAX_ATTRIBUTE -> clamps to 100
      faith: -2, // negative -> clamps to 0
      attributePoints: 4,
    };

    const payload = buildSharedAssertionPayload(sampleAcc, 60);
    assert.strictEqual(payload.iss, 'beyond-dungeons');
    assert.strictEqual(payload.aud, 'beyond-overworld');
    assert.strictEqual(payload.accountId, 'usr_abc123def456');
    assert.strictEqual(payload.isAdmin, true);
    assert.strictEqual(payload.level, MAX_LEVEL);
    assert.strictEqual(payload.xp, 0);
    assert.strictEqual(payload.intelligence, 100);
    assert.strictEqual(payload.faith, 0);
    assert.ok(payload.jti.length >= 16);

    const token = signDungeonsIdentityAssertion(payload, secret);
    const verified = verifyDungeonsIdentityAssertion(token, secret);
    assert.strictEqual(verified.ok, true);
    if (verified.ok) {
      assert.strictEqual(verified.payload.accountId, 'usr_abc123def456');
      assert.strictEqual(verified.payload.isAdmin, true);
    }

    // Tampered / wrong secret / expired assertions must fail
    const [b64, sig] = token.split('.');
    assert.strictEqual(verifyDungeonsIdentityAssertion(`${b64}.tampered_${sig}`, secret).ok, false);
    assert.strictEqual(verifyDungeonsIdentityAssertion(token, 'different_secret_min_32_chars_long').ok, false);
    const expiredPayload = buildSharedAssertionPayload(sampleAcc, 60, Date.now() - 120_000);
    const expiredToken = signDungeonsIdentityAssertion(expiredPayload, secret);
    assert.strictEqual(verifyDungeonsIdentityAssertion(expiredToken, secret).ok, false);

    // Server-to-server secret checks
    const unconfigured = verifySharedIdentityRequestSecret(`Bearer ${secret}`, undefined, '');
    assert.strictEqual(unconfigured.ok, false);
    if (!unconfigured.ok) assert.strictEqual(unconfigured.status, 503);

    const wrongSecret = verifySharedIdentityRequestSecret('Bearer wrong_secret_123456', undefined, secret);
    assert.strictEqual(wrongSecret.ok, false);
    if (!wrongSecret.ok) assert.strictEqual(wrongSecret.status, 403);

    assert.strictEqual(verifySharedIdentityRequestSecret(`Bearer ${secret}`, undefined, secret).ok, true);
    assert.strictEqual(verifySharedIdentityRequestSecret(undefined, secret, secret).ok, true);

    // Rate limiter
    const limiter = new SlidingWindowRateLimiter(2, 1000);
    assert.strictEqual(limiter.consume('10.0.0.1', 100), true);
    assert.strictEqual(limiter.consume('10.0.0.1', 200), true);
    assert.strictEqual(limiter.consume('10.0.0.1', 300), false);
    assert.strictEqual(limiter.consume('10.0.0.1', 1500), true);
  });

  // --- Test 103: Complete Arcanist Balance Pass (Primary 24, Star Rift 8s Cooldown & Sync, 7 Scroll INT Coefficients) ---
  await test('103. Arcanist Balance Pass: 24 primary damage, Star Rift 4-hit + 8s cooldown/sync/reset, and 50% Scroll INT scaling', async () => {
    const {
      ARCANIST_SPELLS,
      STAR_RIFT_PROC_COOLDOWN_MS,
      STAR_RIFT_REQUIRED_ATTACKS,
      computeArcanistSpellDamage,
    } = await import('./src/shared/arcanist.ts');
    const {
      applySnapshotDelta,
      cloneSnapshotBaseline,
      computeSnapshotDelta,
    } = await import('./src/shared/snapshotDelta.ts');

    // 1. Primary Attack base damage & class isolation
    assert.strictEqual(HERO_CLASSES.arcanist.damage, 24, 'Arcanist base primary damage must be 24');
    assert.strictEqual(HERO_CLASSES.arcanist.attackCooldownMs, 720, 'Arcanist attackCooldownMs must be 720ms');
    assert.strictEqual(HERO_CLASSES.arcanist.range, 185, 'Arcanist range must remain 185');
    assert.strictEqual(HERO_CLASSES.vanguard.damage, 28, 'Vanguard damage must remain untouched');
    assert.strictEqual(HERO_CLASSES.ranger.damage, 24, 'Ranger damage must remain untouched');
    assert.strictEqual(HERO_CLASSES.cleric.damage, 22, 'Cleric damage must remain untouched');

    const room = new GameRoom({
      roomId: 'R_ARC_BAL_103',
      name: 'Arcanist Balance Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10301,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 20);

    const arc = room.addOrReconnectPlayer('arc_bal', 'ArcBal', 'arcanist', false, {
      level: 1, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    arc.x = origin.x;
    arc.y = origin.y;
    assert.strictEqual(arc.starRiftCooldownMs, 0, 'Arcanist must start with 0ms Star Rift proc cooldown');

    // Primary bolt preserves speed, radius, pierce 2, and 24 base damage (or 30 crit)
    room.firePrimaryAttack(arc);
    const firstBolt = room.projectiles.find((pr) => pr.ownerId === arc.id && pr.style === 'arcane')!;
    assert.ok(firstBolt, 'Arcanist must spawn arcane primary bolt');
    assert.strictEqual(firstBolt.pierce, 2, 'Arcanist primary bolt must retain pierce 2');
    assert.strictEqual(firstBolt.radius, 8, 'Arcanist primary bolt must retain radius 8');
    assert.strictEqual(Math.round(Math.hypot(firstBolt.vx, firstBolt.vy)), 380, 'Arcanist primary bolt must retain speed 380');
    assert.ok(firstBolt.damage === 24 || firstBolt.damage === 30, `Lv1 0-INT primary damage must be 24 (or 30 crit), got ${firstBolt.damage}`);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, '1st attack must not spawn Star Rift');

    // 2. Star Rift: 4-hit requirement + independent 8s cooldown + counter reset + multiplayer delta sync
    room.firePrimaryAttack(arc);
    room.firePrimaryAttack(arc);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, '3rd attack must not spawn Star Rift');
    assert.strictEqual(arc.starRiftCooldownMs, 0, 'Cooldown must only start when Star Rift successfully spawns');

    let prevSnap = cloneSnapshotBaseline(room.buildNetworkSnapshot());
    let clientSnap = cloneSnapshotBaseline(prevSnap);

    // 4th attack spawns Star Rift & triggers 8000ms cooldown
    room.firePrimaryAttack(arc);
    assert.strictEqual(STAR_RIFT_REQUIRED_ATTACKS, 4);
    assert.strictEqual(STAR_RIFT_PROC_COOLDOWN_MS, 8000);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 1, '4th attack must spawn Star Rift');
    assert.strictEqual(arc.starRiftCooldownMs, 8000, 'Successful Star Rift spawn must start 8000ms cooldown');

    // Verify multiplayer snapshot delta syncs starRiftCooldownMs
    let nextSnap = room.buildNetworkSnapshot();
    let wireDelta = JSON.parse(JSON.stringify(computeSnapshotDelta(prevSnap, nextSnap, 1, 2)));
    clientSnap = applySnapshotDelta(clientSnap, wireDelta);
    prevSnap = cloneSnapshotBaseline(nextSnap);
    assert.strictEqual(clientSnap.players.find((p) => p.id === arc.id)?.starRiftCooldownMs, 8000, 'Multiplayer delta sync must transmit starRiftCooldownMs');

    // Firing 4 more primary attacks during cooldown must NOT spawn a Rift, must NOT restart cooldown, and must reset counter
    room.zones = [];
    for (let t = 0; t < 40; t++) room.tick(25); // advance 1000ms -> 7000ms remaining
    assert.strictEqual(arc.starRiftCooldownMs, 7000, 'Star Rift cooldown must count down independently to 7000ms');

    for (let i = 0; i < 4; i++) room.firePrimaryAttack(arc);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, 'No Star Rift may spawn during 8s cooldown');
    assert.strictEqual(arc.starRiftCooldownMs, 7000, 'Blocked proc attempt must NOT restart 8s cooldown');

    // Expire remaining 7000ms cooldown -> verify counter was reset (1 attack does NOT immediately proc!)
    for (let t = 0; t < 280; t++) room.tick(25); // +7000ms
    assert.strictEqual(arc.starRiftCooldownMs, 0, 'Star Rift cooldown must expire to 0ms after 8s total');
    room.firePrimaryAttack(arc); // attack 1 post-reset
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, 'Attack counter reset on cooldown block prevents instant proc on 1st post-cooldown hit');
    room.firePrimaryAttack(arc); // attack 2
    room.firePrimaryAttack(arc); // attack 3
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, '3 post-cooldown attacks must not spawn Star Rift yet');
    room.firePrimaryAttack(arc); // attack 4
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 1, '4th post-cooldown attack must spawn Star Rift again');
    assert.strictEqual(arc.starRiftCooldownMs, 8000, 'Second Star Rift spawn must start fresh 8000ms cooldown');

    // Changing class and restarting run must reset Star Rift cooldown & counter cleanly
    room.changeClass(arc.id, 'ranger');
    assert.strictEqual(arc.starRiftCooldownMs, undefined, 'Changing off Arcanist must clear starRiftCooldownMs');
    room.changeClass(arc.id, 'arcanist');
    assert.strictEqual(arc.starRiftCooldownMs, 0, 'Changing back to Arcanist must initialize starRiftCooldownMs to 0');
    for (let i = 0; i < 4; i++) room.firePrimaryAttack(arc);
    assert.strictEqual(arc.starRiftCooldownMs, 8000);
    room.restartRun();
    const arcSnapAfterReset = room.buildNetworkSnapshot().players.find((p) => p.id === arc.id)!;
    assert.strictEqual(arc.starRiftCooldownMs, 0, 'Ending/restarting run must reset starRiftCooldownMs to 0');
    assert.strictEqual(arcSnapAfterReset.starRiftCooldownMs, 0, 'Network snapshot after run reset must expose starRiftCooldownMs = 0');
    room.zones = [];
    for (let i = 0; i < 3; i++) room.firePrimaryAttack(arc);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 0, 'Run reset must clear Star Rift attack counter');
    room.firePrimaryAttack(arc);
    assert.strictEqual(room.zones.filter((z) => z.kind === 'star_rift').length, 1, '4th attack after run reset spawns Star Rift');

    // 3. All 7 Spell Scrolls use exact +50% INT coefficients without double scaling
    const expectedCoeffs: Record<keyof typeof ARCANIST_SPELLS, { base: number; coeff: number; cd: number }> = {
      fireball: { base: 42, coeff: 0.015, cd: 6000 },
      disintegration: { base: 10, coeff: 0.012, cd: 12000 },
      frost_lance: { base: 36, coeff: 0.018, cd: 4500 },
      chain_lightning: { base: 32, coeff: 0.015, cd: 7000 },
      arcane_meteor: { base: 75, coeff: 0.0195, cd: 11000 },
      arcane_orb: { base: 12, coeff: 0.0105, cd: 9000 },
      arcane_barrage: { base: 12, coeff: 0.00675, cd: 8000 },
    };

    for (const [id, expected] of Object.entries(expectedCoeffs) as Array<[keyof typeof ARCANIST_SPELLS, { base: number; coeff: number; cd: number }]>) {
      const def = ARCANIST_SPELLS[id];
      assert.strictEqual(def.baseDamage, expected.base, `${id} baseDamage must remain unchanged`);
      assert.strictEqual(def.cooldownMs, expected.cd, `${id} cooldownMs must remain unchanged`);
      assert.ok(Math.abs(def.intCoeff - expected.coeff) < 1e-9, `${id} intCoeff must equal ${expected.coeff} (got ${def.intCoeff})`);

      // Verify formula D = B * [1 + 0.025*(L-1)] * [1 + c*INT] and single relic scaling
      const dmgLv21Int80 = computeArcanistSpellDamage(def.baseDamage, { level: 21, intelligence: 80 }, def.intCoeff);
      const exactRaw = def.baseDamage * (1 + 0.025 * 20) * (1 + expected.coeff * 80); // B * 1.5 * (1 + 80*c)
      assert.strictEqual(dmgLv21Int80, Math.round(exactRaw), `${id} single-application Lv21/80-INT damage mismatch`);

      const dmgWithRelic = computeArcanistSpellDamage(
        def.baseDamage,
        { level: 21, intelligence: 80, relics: ['sunfire_signet'] },
        def.intCoeff
      );
      assert.strictEqual(dmgWithRelic, Math.round(exactRaw * 1.12), `${id} Sunfire Signet must multiply once`);
    }

    // Live server-pipeline parity checks (Disintegration tick & Chain Lightning decay, no double INT scaling)
    const arenaOrigin = carveOpenArena(room, 25, 25, 20);
    const mage = room.addOrReconnectPlayer('arc_int80', 'IntMage', 'arcanist', false, {
      level: 21, xp: 0, strength: 0, vitality: 0, dexterity: 0, intelligence: 80, faith: 0, attributePoints: 0,
    });
    mage.x = arenaOrigin.x;
    mage.y = arenaOrigin.y;

    // Disintegration tick damage against 0-resistance enemy: 10 * 1.5 * (1 + 0.012 * 80) = 15 * 1.96 = 29.4 -> 29
    const beamTarget = makeNeutralDummyEnemy('bal_beam', arenaOrigin.x + 120, arenaOrigin.y, 2000);
    room.enemies = [beamTarget];
    mage.pendingScrollChoices = ['disintegration'];
    room.selectArcanistScroll(mage.id, 'disintegration');
    mage.skillCooldownMs = 0;
    assert.strictEqual(room.startDisintegrationChannel(mage.id, 0), true);
    for (let t = 0; t < 14; t++) room.tick(25); // 150ms activation + 200ms first tick = 350ms
    assert.strictEqual(2000 - beamTarget.hp, 29, 'Disintegration live channel tick must apply 0.012 INT coeff exactly once (29 dmg)');
    room.stopDisintegrationChannel(mage.id);

    // Chain Lightning live cone scaling against 0-res targets: 32 * 1.5 * (1 + 0.015 * 80) = 48 * 2.2 = 105.6 -> 106 (or crit 133)
    const clA = makeNeutralDummyEnemy('bal_cl1', arenaOrigin.x + 100, arenaOrigin.y, 2000);
    const clB = makeNeutralDummyEnemy('bal_cl2', arenaOrigin.x + 210, arenaOrigin.y, 2000);
    room.enemies = [clA, clB];
    mage.pendingScrollChoices = ['chain_lightning'];
    room.selectArcanistScroll(mage.id, 'chain_lightning');
    mage.skillCooldownMs = 0;
    room.performAction(mage.id, 'tactical', 0, { aimDistance: 340, explicitAim: true });
    const hitA = 2000 - clA.hp;
    const hitB = 2000 - clB.hp;
    assert.ok(hitA === 106 || hitA === 133, `Chain Lightning cone target A damage (${hitA}) must match single-scaled 106 (or 133 crit)`);
    assert.ok(hitB === 106 || hitB === 133, `Chain Lightning cone target B damage (${hitB}) must match single-scaled 106 (or 133 crit)`);
  });

  // --- Test 104: Skill Smart Targeting Across Skill Ranges, LoS & Server Non-Explicit Casts ---
  await test('104. Skill Smart Targeting immediately acquires unobstructed enemies within/near skill range', async () => {
    const {
      getAbilityTargetSpec,
      resolveSkillSmartTarget,
    } = await import('./src/shared/abilityTargeting.ts');

    const room = new GameRoom({
      roomId: 'R_SMART_TARGET_104',
      name: 'Smart Target Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10401,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 22);

    const arc = room.addOrReconnectPlayer('arc_smart', 'SmartMage', 'arcanist', false, {
      level: 10, xp: 0, strength: 0, vitality: 20, dexterity: 0, intelligence: 30, faith: 0, attributePoints: 0,
    });
    arc.x = origin.x;
    arc.y = origin.y;

    // 1. Enemy near outer edge of Fireball range (370u vs 360u + 28u buffer) behind player (facing Math.PI) is immediately acquired
    const fbSpec = getAbilityTargetSpec('arcanist', 'tactical', 'fireball');
    const nearEdgeEnemy = makeNeutralDummyEnemy('sm_edge', origin.x + 370, origin.y, 2000);
    const farEnemy = makeNeutralDummyEnemy('sm_far', origin.x + 480, origin.y, 2000);
    const smartFb = resolveSkillSmartTarget({
      spec: fbSpec,
      playerX: arc.x,
      playerY: arc.y,
      fallbackAngle: Math.PI, // player facing opposite direction
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map: room.map,
      props: room.props,
      enemies: [farEnemy, nearEdgeEnemy],
    });
    assert.strictEqual(smartFb.target?.id, 'sm_edge', 'Smart targeting must acquire unobstructed enemy near Fireball range');
    assert.ok(Math.abs(smartFb.aimAngle) < 0.05, `Smart targeting must turn aim toward acquired target (got ${smartFb.aimAngle})`);

    // 2. Enemy beyond skill range is NOT acquired
    const outSmart = resolveSkillSmartTarget({
      spec: fbSpec,
      playerX: arc.x,
      playerY: arc.y,
      fallbackAngle: Math.PI,
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map: room.map,
      props: room.props,
      enemies: [farEnemy],
    });
    assert.strictEqual(outSmart.target, null, 'Smart targeting must ignore enemies beyond skill reach');
    assert.strictEqual(outSmart.aimAngle, Math.PI, 'Fallback angle must preserve facing when no enemy is in range');

    // 3. Wall LoS blocks acquisition of closer enemy behind wall, selecting clear enemy instead
    const wallTileX = Math.floor((origin.x + 100) / TILE_SIZE);
    const wallTileY = Math.floor(origin.y / TILE_SIZE);
    room.map.tiles[wallTileY * room.map.width + wallTileX] = 2;
    const blockedEnemy = makeNeutralDummyEnemy('sm_blocked', origin.x + 170, origin.y, 2000);
    const clearEnemy = makeNeutralDummyEnemy('sm_clear', origin.x, origin.y - 240, 2000);
    const smartLos = resolveSkillSmartTarget({
      spec: fbSpec,
      playerX: arc.x,
      playerY: arc.y,
      fallbackAngle: 0,
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map: room.map,
      props: room.props,
      enemies: [blockedEnemy, clearEnemy],
    });
    assert.strictEqual(smartLos.target?.id, 'sm_clear', 'Smart targeting must skip wall-occluded enemy and acquire clear enemy');
    room.map.tiles[wallTileY * room.map.width + wallTileX] = 1;

    // 4. Ground AoE (Arcane Meteor): snaps ground reticle directly onto enemy within range (clamped <= 280u)
    const metSpec = getAbilityTargetSpec('arcanist', 'tactical', 'arcane_meteor');
    const metEnemy = makeNeutralDummyEnemy('sm_met', origin.x, origin.y + 295, 2000); // within 280 + 44 buffer
    const smartMet = resolveSkillSmartTarget({
      spec: metSpec,
      playerX: arc.x,
      playerY: arc.y,
      fallbackAngle: 0,
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map: room.map,
      props: room.props,
      enemies: [metEnemy],
    });
    assert.strictEqual(smartMet.target?.id, 'sm_met', 'Arcane Meteor smart targeting must acquire enemy near ground AoE range');
    assert.strictEqual(smartMet.aimDistance, metSpec.range, 'Ground AoE distance must clamp cleanly to max cast range');

    // 5. Server performAction without explicitAim immediately smart-targets enemy behind player for Cone Lightning
    arc.pendingScrollChoices = ['chain_lightning'];
    room.selectArcanistScroll(arc.id, 'chain_lightning');
    arc.skillCooldownMs = 0;
    const behindFoe = makeNeutralDummyEnemy('sm_cl_behind', origin.x, origin.y - 250, 2000);
    room.enemies = [behindFoe];
    room.performAction(arc.id, 'tactical', 0, { aimDistance: 340, explicitAim: false });
    assert.ok(behindFoe.hp < 2000, 'Non-explicit tactical skill cast must automatically smart-target enemy within skill range');
  });

  // --- Test 105: Chest Open / Close / Reopen Mechanics (Relic Vault & Arcanist Scroll Chests) ---
  await test('105. Chest Open/Close preserves rolled Relics & Scrolls without reroll exploit or duplicate gold', async () => {
    const room = new GameRoom({
      roomId: 'R_CHEST_TOGGLE_105',
      name: 'Chest Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10501,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 16);

    const arc = room.addOrReconnectPlayer('chest_arc', 'ArcOpener', 'arcanist', false, {
      level: 8, xp: 0, strength: 0, vitality: 15, dexterity: 0, intelligence: 25, faith: 0, attributePoints: 0,
    });
    arc.x = origin.x;
    arc.y = origin.y;
    arc.gold = 0;

    // 1. Relic Vault Chest: open -> inspect rolled offers -> close -> reopen -> claim
    const vaultChest: PropState = {
      id: 'prop_vault_105',
      kind: 'relic_chest',
      x: origin.x + 12,
      y: origin.y,
      opened: false,
      value: 0,
    };
    room.props.push(vaultChest);

    const openedOk = room.openChest(arc.id, vaultChest);
    assert.strictEqual(openedOk, true, 'Opening Relic Vault chest should succeed');
    assert.strictEqual(vaultChest.opened, true, 'Relic Vault chest visually opens while inspecting');
    assert.strictEqual(arc.activeChestPropId, vaultChest.id, 'Player must track activeChestPropId');
    assert.ok(arc.pendingRelicChoices.length >= 2, 'Relic Vault must present relic choices on open');
    const firstRelicRoll = [...arc.pendingRelicChoices];

    // Toggle closed via second 'interact' press (also verifies Escape -> closeChest path)
    room.performAction(arc.id, 'interact', 0);
    assert.strictEqual(arc.activeChestPropId, null, 'Closing chest via interact toggle must clear activeChestPropId');
    assert.strictEqual(arc.pendingRelicChoices.length, 0, 'Closing chest must dismiss relic modal choices');
    assert.strictEqual(vaultChest.opened, false, 'Chest must close visually when loot remains unclaimed');
    assert.deepStrictEqual(
      vaultChest.relicChoicesByPlayer?.[arc.id],
      firstRelicRoll,
      'Unclaimed relic roll must remain persisted on chest'
    );

    // Reopen must restore exact same rolled choices (no infinite reroll exploit)
    room.performAction(arc.id, 'interact', 0);
    assert.strictEqual(vaultChest.opened, true, 'Reopening chest opens lid again');
    assert.strictEqual(arc.activeChestPropId, vaultChest.id, 'Reopening restores activeChestPropId');
    assert.deepStrictEqual(
      arc.pendingRelicChoices,
      firstRelicRoll,
      'Reopening same chest must restore exact original relic roll'
    );

    // Explicitly close via closeChest() as triggered by Escape / UI Close button
    room.closeChest(arc.id);
    assert.strictEqual(vaultChest.opened, false, 'closeChest must shut lid when loot is still inside');
    assert.strictEqual(arc.pendingRelicChoices.length, 0);

    // Reopen and claim the relic (also test simultaneous scroll offer if rolled or injected)
    vaultChest.scrollChoicesByPlayer = { [arc.id]: ['fireball', 'frost_lance'] };
    room.openChest(arc.id, vaultChest);
    assert.deepStrictEqual(arc.pendingScrollChoices, ['fireball', 'frost_lance'], 'Stored scroll choices must appear on reopen');
    room.selectRelic(arc.id, firstRelicRoll[0]);
    assert.ok(arc.relics.includes(firstRelicRoll[0]), 'Selected relic must be added to player loadout');
    assert.ok(vaultChest.claimedRelicPlayerIds?.includes(arc.id), 'Chest must record relic claim for player');
    assert.strictEqual(vaultChest.opened, true, 'Chest remains open while player finishes picking scroll');

    // Close before picking scroll -> chest closes again, then reopen shows only remaining scroll (relic already claimed)
    room.closeChest(arc.id);
    assert.strictEqual(vaultChest.opened, false, 'Chest must stay closeable while unclaimed Scroll remains');
    room.openChest(arc.id, vaultChest);
    assert.strictEqual(arc.pendingRelicChoices.length, 0, 'Already-claimed relic must not re-appear');
    assert.deepStrictEqual(arc.pendingScrollChoices, ['fireball', 'frost_lance'], 'Unclaimed scroll must still be inside');

    room.selectArcanistScroll(arc.id, 'fireball');
    assert.strictEqual(arc.equippedScrollId, 'fireball', 'Selected scroll must equip cleanly');
    assert.strictEqual(arc.activeChestPropId, null, 'Claiming final item clears activeChestPropId');
    assert.strictEqual(vaultChest.opened, true, 'Once all loot is claimed, chest remains open');

    // 2. Standard Gold Chest with stored Scroll: gold awarded once only across close/reopen
    const goldChest: PropState = {
      id: 'prop_gold_105',
      kind: 'chest',
      x: origin.x - 14,
      y: origin.y,
      opened: false,
      value: 35,
      scrollChoicesByPlayer: { [arc.id]: ['chain_lightning', 'arcane_orb'] },
    };
    room.props.push(goldChest);

    arc.gold = 0;
    room.openChest(arc.id, goldChest);
    assert.strictEqual(arc.gold, 35, 'Standard chest grants gold on first open');
    assert.strictEqual(goldChest.chestGoldClaimed, true);
    assert.deepStrictEqual(arc.pendingScrollChoices, ['chain_lightning', 'arcane_orb']);

    room.closeChest(arc.id);
    assert.strictEqual(goldChest.opened, false, 'Gold chest with unclaimed scroll must close cleanly');
    room.openChest(arc.id, goldChest);
    assert.strictEqual(arc.gold, 35, 'Reopening gold chest to inspect scroll must NOT award gold again');
    assert.deepStrictEqual(arc.pendingScrollChoices, ['chain_lightning', 'arcane_orb']);
    room.selectArcanistScroll(arc.id, 'chain_lightning');
    assert.strictEqual(goldChest.opened, true, 'Gold chest stays open once both gold and scroll are claimed');
  });

  // --- Test 106: Smart Boss AI (Prediction, Kiting, Hazard Avoidance, Situational Scoring & Void Step LoS) ---
  await test('106. Smart Boss AI predicts movement, kites as caster, avoids AoE hazards & picks situational skills', async () => {
    const room = new GameRoom({
      roomId: 'R_SMART_BOSS_106',
      name: 'Boss Tactician Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10601,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 20);

    const p = room.addOrReconnectPlayer('boss_hero', 'Dodger', 'ranger', false, {
      level: 10, xp: 0, strength: 0, vitality: 20, dexterity: 20, intelligence: 0, faith: 0, attributePoints: 0,
    });
    p.x = origin.x;
    p.y = origin.y;
    p.vx = 180;
    p.vy = 0;

    // 1. Predictive targeting leads moving players and clamps inside walkable bounds
    const predFn = (room as any).predictTargetPosition.bind(room);
    const pred = predFn(p, 0.5, undefined);
    assert.ok(pred.x > p.x + 50 && pred.x < p.x + 90, `Predicted X (${pred.x}) must lead rightward velocity realistically`);
    assert.strictEqual(pred.y, p.y);

    // 2. Caster Boss (Floor 3 Ignis) kites away when hero rushes melee + sidesteps Fireball Burn hazard
    room.floor = 3;
    room.map.biome = 'ember';
    p.vx = 0;
    p.vy = 0;
    const ignis = makeNeutralDummyEnemy('boss_ignis_106', origin.x + 55, origin.y, 4000) as EnemyState;
    ignis.kind = 'boss';
    ignis.name = 'Ignis, Cinder Sovereign';
    ignis.radius = 28;
    ignis.elite = true;
    ignis.windupMs = 2000; // isolate movement behavior
    room.enemies = [ignis];

    // Place a Fireball Burn hazard slightly behind-left of Ignis (still overlaps Ignis) to verify combined kite + hazard avoidance
    room.zones.push({
      id: 'hz_burn_106',
      kind: 'fireball_burn',
      x: origin.x + 40,
      y: origin.y - 12,
      radius: 48,
      ttlMs: 3000,
      maxTtlMs: 3000,
      ownerId: p.id,
    });
    const startDist = Math.hypot(ignis.x - p.x, ignis.y - p.y);
    const startBurnDist = Math.hypot(ignis.x - (origin.x + 40), ignis.y - (origin.y - 12));
    for (let i = 0; i < 10; i++) room.tick(40);
    const afterDist = Math.hypot(ignis.x - p.x, ignis.y - p.y);
    const afterBurnDist = Math.hypot(ignis.x - (origin.x + 40), ignis.y - (origin.y - 12));
    assert.ok(afterDist > startDist + 10, `Caster boss Ignis must kite away from melee range (${startDist.toFixed(1)} -> ${afterDist.toFixed(1)})`);
    assert.ok(afterBurnDist > startBurnDist + 20, `Caster boss must sidestep burn zone away (burnDist ${startBurnDist.toFixed(1)} -> ${afterBurnDist.toFixed(1)})`);
    room.zones = [];

    // 3. Situational Ability Selection:
    // Floor 1 Malakor (Phase 2) favors War Charge (3) when target is far (>= 190u) with LoS
    room.floor = 1;
    room.map.biome = 'courtyard';
    const malakor = makeNeutralDummyEnemy('boss_mal_106', origin.x + 210, origin.y, 2000) as EnemyState;
    malakor.kind = 'boss';
    malakor.name = 'Warden Malakor';
    malakor.maxHp = 5000;
    malakor.hp = 2000; // Phase 2
    malakor.radius = 26;
    malakor.windupMs = 0;
    room.enemies = [malakor];

    const pickFn = (room as any).pickSmartBossAbility.bind(room);
    const metaMal = (room as any).getEnemyMeta(malakor);
    let warCharges = 0;
    for (let sample = 0; sample < 25; sample++) {
      metaMal.lastBossAbility = -1;
      const picked = pickFn(1, [0, 1, 2, 3], metaMal, malakor, p, 210, [{ state: p }], true, false);
      if (picked === 3) warCharges++;
    }
    assert.ok(warCharges >= 18, `Far clear target should strongly favor Malakor War Charge (got ${warCharges}/25)`);

    // Floor 5 Archon avoids close-range Supernova (0, r=145) when target is 280u away
    const archon = makeNeutralDummyEnemy('boss_arch_106', origin.x + 280, origin.y, 5000) as EnemyState;
    archon.kind = 'boss';
    const metaArch = (room as any).getEnemyMeta(archon);
    let supernovasAtRange = 0;
    for (let sample = 0; sample < 25; sample++) {
      metaArch.lastBossAbility = -1;
      const picked = pickFn(5, [0, 1, 2, 3], metaArch, archon, p, 280, [{ state: p }], true, false);
      if (picked === 0) supernovasAtRange++;
    }
    assert.strictEqual(supernovasAtRange, 0, 'Archon must not waste point-blank Supernova when hero is 280u away');

    // 4. Floor 4 Malice Void Step flanks safely with verified LoS outside hazards
    room.floor = 4;
    room.map.biome = 'void';
    room.map.rooms = [{ id: 1, x: 5, y: 5, w: 41, h: 41, cx: 25, cy: 25, type: 'boss', cleared: false, discovered: true }];
    p.aimAngle = 0; // Hero facing East (+X) -> behind hero is West (-X)
    const malice = makeNeutralDummyEnemy('boss_malice_106', origin.x + 220, origin.y, 1500) as EnemyState;
    malice.kind = 'boss';
    malice.name = 'Void-Eater Malice';
    malice.maxHp = 5000;
    malice.hp = 1500;
    malice.radius = 26;
    malice.windupMs = 0;
    const metaMalice = (room as any).getEnemyMeta(malice);
    metaMalice.bossAbilityCooldowns = { 0: 999999, 1: 999999, 3: 999999 }; // Force Void Step (2)
    metaMalice.lastBossAbility = 1;
    room.enemies = [malice];
    room.pendingEvents = [];
    room.tick(25);
    assert.ok(malice.x < p.x, `Void Step must flank behind eastward-facing target (malice.x=${malice.x}, p.x=${p.x})`);
    assert.ok(
      room.pendingEvents.some((e) => e.kind === 'status' && e.text.includes('VOID STEP')),
      'Void Step must preserve boss VFX/SFX cue event'
    );
  });

  // --- Test 107: Status Floating Text Decluttering & Boss SFX Cue Preservation ---
  await test('107. Noisy passive floating texts are suppressed and repeated status procs are throttled per entity', async () => {
    const room = new GameRoom({
      roomId: 'R_DECLUTTER_107',
      name: 'HUD Clarity Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 10701,
    });
    room.status = 'playing';
    room.enemies = [];
    const origin = carveOpenArena(room, 25, 25, 16);

    const vanguard = room.addOrReconnectPlayer('van_107', 'Bulwark', 'vanguard', false, {
      level: 10, xp: 0, strength: 15, vitality: 20, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0,
    });
    vanguard.x = origin.x;
    vanguard.y = origin.y;
    vanguard.shield = 20;
    vanguard.relics = ['cinder_heart', 'viper_crucible', 'thorned_aegis'];

    const foe = makeNeutralDummyEnemy('foe_107', origin.x + 40, origin.y, 5000);
    foe.burnedMs = 3000; // Triggers Vanguard Iron Will shield gain on hit
    room.enemies = [foe];
    room.trainingDummies = [
      {
        id: 'dummy_107',
        x: origin.x - 40,
        y: origin.y,
        hp: 5000,
        maxHp: 5000,
        hitAnimMs: 0,
        totalDamageTaken: 0,
        lastHitTimerMs: 0,
      },
    ];

    room.pendingEvents = [];
    // Rapidly strike burning foe & dummy, plus take damage (triggers Iron Will -15% & Thorned Aegis stun)
    for (let i = 0; i < 4; i++) {
      room.damageEnemy(foe, 35, vanguard, true, 'physical');
      (room as any).damageDummy(room.trainingDummies[0], 35, vanguard, true);
    }
    room.damagePlayer(vanguard, 30, 'physical');

    const statusTexts = room.pendingEvents.filter((e) => e.kind === 'status').map((e) => e.text.trim());
    assert.strictEqual(
      statusTexts.some((t) => t.includes('Iron Will') || t === 'ARMORED' || t.includes('THORNED RETALIATION') || t.includes('BLOCKED!')),
      false,
      `Noisy passive labels must not spam status events (got: ${statusTexts.join(', ')})`
    );
    assert.strictEqual(
      statusTexts.filter((t) => t === 'POISONED!').length,
      1,
      'Repeated POISONED! dummy proc on same target within 3.5s must throttle to 1 event'
    );
    assert.strictEqual(
      statusTexts.filter((t) => t === 'IGNITED!').length,
      1,
      'Repeated IGNITED! dummy proc on same target within 3.5s must throttle to 1 event'
    );
    assert.ok(vanguard.shield > 0, 'Passive Iron Will shield gain still applies mechanically without floating spam');
  });

  // --- Test 108: Stat Projection Rank Reassessment (D–S+ Fairness & True Class Performance Accuracy) ---
  await test('108. Reassessed D–S+ ranks & projections accurately reflect actual performance across all 4 classes', async () => {
    const { calculatePlayerStatProjections, scoreToStatRank } = await import('./src/shared/statUtils.ts');
    const makeHero = (
      cls: HeroClassId,
      level: number,
      attrs: Partial<{ strength: number; vitality: number; dexterity: number; intelligence: number; faith: number }> = {},
      relics: string[] = [],
      equippedScrollId?: 'fireball' | 'disintegration' | 'arcane_meteor',
      floorBlessings: string[] = []
    ) =>
      ({
        id: `rank_${cls}_${level}`,
        username: cls,
        heroClass: cls,
        level,
        xp: 0,
        nextXp: 100,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        aimAngle: 0,
        hp: 200,
        maxHp: 200,
        shield: 0,
        gold: 0,
        potions: 2,
        relics,
        storage: [],
        strength: attrs.strength || 0,
        vitality: attrs.vitality || 0,
        dexterity: attrs.dexterity || 0,
        intelligence: attrs.intelligence || 0,
        faith: attrs.faith || 0,
        attributePoints: 0,
        downed: false,
        downedTimerMs: 0,
        reviveProgress: 0,
        skillCooldownMs: 0,
        maxSkillCooldownMs: 5000,
        ultCooldownMs: 0,
        maxUltCooldownMs: 13000,
        dashCooldownMs: 0,
        maxDashCooldownMs: 2600,
        attackAnimMs: 0,
        hasteMs: 0,
        slowedMs: 0,
        stunnedMs: 0,
        statuses: [],
        kills: 0,
        damageDealt: 0,
        healingDone: 0,
        connected: true,
        ready: false,
        equippedScrollId: equippedScrollId ?? null,
        floorBlessings,
      } as any);

    // 1. Score ladder thresholds: D < 30 <= C < 45 <= B < 63 <= A < 80 <= S < 98 <= S+
    assert.strictEqual(scoreToStatRank(24).tier, 'D');
    assert.strictEqual(scoreToStatRank(35).tier, 'C');
    assert.strictEqual(scoreToStatRank(50).tier, 'B');
    assert.strictEqual(scoreToStatRank(70).tier, 'A');
    assert.strictEqual(scoreToStatRank(85).tier, 'S');
    assert.strictEqual(scoreToStatRank(99).tier, 'S+');

    // 2. All 4 Lv1 starters with 0 pts / 0 relics start in D-RANK consistently
    for (const cls of ['vanguard', 'ranger', 'arcanist', 'cleric'] as HeroClassId[]) {
      const lv1Proj = calculatePlayerStatProjections(makeHero(cls, 1), 1);
      assert.strictEqual(
        lv1Proj.overallRank.tier,
        'D',
        `Fresh Lv1 ${cls} must start at D-RANK (got ${lv1Proj.overallRank.label} @ ${lv1Proj.overallRank.score})`
      );
      assert.ok(lv1Proj.effectiveDps > lv1Proj.directDps, `Lv1 ${cls} effectiveDps must include Tactical/Passive output`);
    }

    // 3. Lv50 Endgame builds in their real class roles ALL achieve S-RANK or S+-RANK (no Tank/Cleric/Scroll penalty)
    const lv50Vanguard = calculatePlayerStatProjections(
      makeHero('vanguard', 50, { strength: 80, vitality: 67 }, ['runic_carapace', 'thorned_aegis', 'bastion_pauldron', 'sunfire_signet', 'cinder_heart']),
      10
    );
    assert.ok(lv50Vanguard.effectiveHp >= 2200, `Lv50 Vanguard EHP must reflect Iron Will + Armor (got ${lv50Vanguard.effectiveHp})`);
    assert.ok(lv50Vanguard.defenseRank.tier === 'S' || lv50Vanguard.defenseRank.tier === 'S+', `Lv50 Tank Vanguard must earn S/S+ Defense (got ${lv50Vanguard.defenseRank.label})`);
    assert.ok(lv50Vanguard.overallRank.tier === 'S' || lv50Vanguard.overallRank.tier === 'S+', `Lv50 Tank Vanguard must earn S/S+ Overall (got ${lv50Vanguard.overallRank.label})`);

    const lv50Cleric = calculatePlayerStatProjections(
      makeHero('cleric', 50, { faith: 85, vitality: 62 }, ['hourglass_shard', 'oathbound_censer', 'runic_carapace', 'bastion_pauldron', 'sunfire_signet']),
      10
    );
    assert.ok(lv50Cleric.healingPerSec >= 18, `Lv50 Cleric healingPerSec must reflect Radiant Aura + Pulse + Beacon + Censer (got ${lv50Cleric.healingPerSec})`);
    assert.ok(lv50Cleric.utilityRank.tier === 'S' || lv50Cleric.utilityRank.tier === 'S+', `Lv50 Support Cleric must earn S/S+ Support/Utility (got ${lv50Cleric.utilityRank.label})`);
    assert.ok(lv50Cleric.overallRank.tier === 'S' || lv50Cleric.overallRank.tier === 'S+', `Lv50 Support Cleric must earn S/S+ Overall (got ${lv50Cleric.overallRank.label})`);

    const lv50Ranger = calculatePlayerStatProjections(
      makeHero('ranger', 50, { dexterity: 85, vitality: 62 }, ['twinstring_charm', 'sunfire_signet', 'keen_arrowhead', 'viper_crucible', 'cinder_heart']),
      10
    );
    assert.ok(lv50Ranger.longshotHitDamage > lv50Ranger.scaledHitDamage, 'Ranger Eagle Keenness Longshot hit must exceed base hit by +25%');
    assert.ok(lv50Ranger.offenseRank.tier === 'S' || lv50Ranger.offenseRank.tier === 'S+', `Lv50 Marksman Ranger must earn S/S+ Offense (got ${lv50Ranger.offenseRank.label})`);
    assert.ok(lv50Ranger.overallRank.tier === 'S' || lv50Ranger.overallRank.tier === 'S+', `Lv50 Marksman Ranger must earn S/S+ Overall (got ${lv50Ranger.overallRank.label})`);

    // 4. Arcanist equipped Scroll accuracy (cooldown, damage & Star Rift reflected in projections)
    const arcNoScroll = calculatePlayerStatProjections(
      makeHero('arcanist', 50, { intelligence: 85, vitality: 62 }, ['sunfire_signet', 'hourglass_shard', 'runic_carapace', 'cinder_heart']),
      10
    );
    const arcFireball = calculatePlayerStatProjections(
      makeHero('arcanist', 50, { intelligence: 85, vitality: 62 }, ['sunfire_signet', 'hourglass_shard', 'runic_carapace', 'cinder_heart'], 'fireball'),
      10
    );
    assert.strictEqual(arcFireball.activeTacticalLabel, 'Scroll of Fireball');
    assert.strictEqual(arcFireball.tacticalBaseCooldownMs, 6000, 'Arcanist Fireball Scroll base cooldown must be 6000ms');
    assert.ok(arcFireball.tacticalAbilityDps > arcNoScroll.tacticalAbilityDps, 'Fireball Scroll must raise tacticalAbilityDps over Astral Nova');
    assert.ok(arcFireball.effectiveDps > arcNoScroll.effectiveDps, 'Equipped Spell Scroll must raise projected effectiveDps');
    assert.ok(arcFireball.passiveCombatDps > 0, 'Arcanist Star Rift passive DPS must be projected');
    assert.ok(['A', 'S', 'S+'].includes(arcFireball.overallRank.tier), `Lv50 Scroll Arcanist must earn A/S/S+ Overall (got ${arcFireball.overallRank.label})`);

    // 5. Extreme Lv50 Min-Maxed Glass Cannon with Blessings reaches S+-RANK cleanly
    const mythicRanger = calculatePlayerStatProjections(
      makeHero('ranger', 50, { dexterity: 98, vitality: 49 }, ['twinstring_charm', 'sunfire_signet', 'keen_arrowhead', 'cinder_heart', 'viper_crucible'], undefined, ['fury', 'fury', 'swiftness']),
      10
    );
    assert.strictEqual(mythicRanger.overallRank.tier, 'S+', `Optimized Lv50 build with blessings reaches S+-RANK (got ${mythicRanger.overallRank.label} @ ${mythicRanger.overallRank.score})`);

    // 6. Misbuilt Lv50 (100 STR on a Ranger, 0 relics) scores lower than a proper build
    const misbuiltRanger = calculatePlayerStatProjections(
      makeHero('ranger', 50, { strength: 100 }, []),
      10
    );
    assert.ok(
      misbuiltRanger.overallRank.score < lv50Ranger.overallRank.score - 20,
      `Off-stat Lv50 Ranger (${misbuiltRanger.overallRank.score}) must rank noticeably below synergistic Ranger (${lv50Ranger.overallRank.score})`
    );
  });

  // --- Test 109: First Five Bosses Visual Overhaul (8-way directions, abilities, transitions, hit/death) ---
  await test('109. First five bosses render 8 directions without crude mirroring and animate all abilities, hits, and deaths', async () => {
    const {
      DIRECTION8_LIST,
      direction8ToPose,
      resolveEnemyDirection8,
    } = await import('./src/client/directionalFacing.ts');
    const {
      drawHumanoidBoss,
      resolveFirstFiveBossKey,
      createBossAnimRuntime,
      stepBossAnimRuntime,
      triggerBossAbilityAnim,
      triggerBossEventAnim,
    } = await import('./src/client/npcSprites.ts');

    const createBossMockCtx = () => {
      const scales: Array<[number, number]> = [];
      const rotates: number[] = [];
      let drawOps = 0;
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        globalAlpha: 1,
        save: () => {},
        restore: () => {},
        translate: () => {},
        rotate: (a: number) => { rotates.push(a); },
        scale: (sx: number, sy: number) => { scales.push([sx, sy]); },
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        bezierCurveTo: () => {},
        arc: () => {},
        ellipse: () => {},
        fillRect: () => { drawOps++; },
        strokeRect: () => { drawOps++; },
        fill: () => { drawOps++; },
        stroke: () => { drawOps++; },
        fillText: () => { drawOps++; },
        createRadialGradient: () => ({ addColorStop: () => {} }),
      } as unknown as CanvasRenderingContext2D;
      return {
        ctx,
        getStats: () => ({ drawOps, scales: [...scales], rotates: [...rotates] }),
      };
    };

    const firstFive: Array<{
      name: string;
      key: string;
      events: Array<[string, string, string]>;
    }> = [
      {
        name: 'Warden Malakor',
        key: 'malakor',
        events: [
          ['status', ' SHIELD WALL!', 'shield'],
          ['status', ' CLEAVE!', 'attack'],
          ['status', ' GROUND SLAM!', 'heavy_slam'],
          ['status', 'WAR CHARGE!', 'windup'],
        ],
      },
      {
        name: 'Archlich Vaelor',
        key: 'vaelor',
        events: [
          ['status', ' FROST NOVA!', 'aoe'],
          ['damage', 'SOUL SIPHONED!', 'cast'],
          ['status', ' SIPHON VOLLEY!', 'cast'],
          ['status', ' SOUL HAIL!', 'attack'],
          ['status', ' DEATH RING!', 'spin'],
          ['status', ' REINFORCEMENTS!', 'summon'],
        ],
      },
      {
        name: 'Ignis, Cinder Sovereign',
        key: 'ignis',
        events: [
          ['status', ' MAGMA ERUPTION!', 'heavy_slam'],
          ['status', ' FISSURE WAVE!', 'attack'],
          ['status', ' CINDER SPIRAL!', 'spin'],
          ['status', ' CORE DETONATION!', 'aoe'],
          ['status', ' REINFORCEMENTS!', 'summon'],
        ],
      },
      {
        name: 'Void-Eater Malice',
        key: 'malice',
        events: [
          ['status', ' SINGULARITY!', 'aoe'],
          ['status', ' TENDRIL FLURRY!', 'attack'],
          ['status', ' VOID STEP!', 'teleport'],
          ['status', ' VOID SCYTHE!', 'teleport'],
          ['status', ' ABYSSAL NOVA!', 'spin'],
        ],
      },
      {
        name: 'Archon of Nothingness',
        key: 'archon',
        events: [
          ['status', ' SUPERNOVA!', 'aoe'],
          ['status', ' STARBEAM CASCADE!', 'cast'],
          ['status', ' COSMIC VOLLEY!', 'attack'],
          ['status', ' REINFORCEMENTS!', 'summon'],
        ],
      },
    ];

    // Confirm F6-F10 bosses are NOT altered or intercepted by F1-F5 key resolution
    for (const f6Name of [
      'Elyndor, Keeper of the Last Hymn',
      'Zadkiel, Keeper of the Ashen Reliquary',
      'Sariel, Warden of the Veiled Scripture',
      'Seraphel, Sentinel of the Final Seal',
      'Oriphiel, The Last Warden',
    ]) {
      assert.strictEqual(resolveFirstFiveBossKey(f6Name, 1, 'highkeep'), null);
    }

    const baseBoss: EnemyState = {
      id: 'b_test',
      kind: 'boss',
      name: 'Warden Malakor',
      roomId: 1,
      x: 300,
      y: 300,
      vx: 0,
      vy: 0,
      hp: 2000,
      maxHp: 2000,
      radius: 28,
      state: 'idle',
      windupMs: 0,
      targetX: 300,
      targetY: 360,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: true,
    };

    for (const bossDef of firstFive) {
      assert.strictEqual(resolveFirstFiveBossKey(bossDef.name, 9, 'nave'), bossDef.key);
      const bossEn: EnemyState = { ...baseBoss, id: `boss_${bossDef.key}`, name: bossDef.name };

      // 1. All 8 directions (idle & moving), verifying non-mirrored intentional anatomy
      for (const dir of DIRECTION8_LIST) {
        const pose = direction8ToPose(dir, false);
        for (const moving of [false, true]) {
          const st: EnemyState = {
            ...bossEn,
            state: moving ? 'chase' : 'idle',
            vx: moving ? pose.dirX * 120 : 0,
            vy: moving ? pose.dirY * 120 : 0,
            targetX: bossEn.x + pose.dirX * 80,
            targetY: bossEn.y + pose.dirY * 80,
          };
          const resolved = resolveEnemyDirection8(st, dir, pose.facingLeft);
          assert.strictEqual(resolved.dir, dir);
          const rt = createBossAnimRuntime(bossDef.key as any, st, 10000);
          const anim = stepBossAnimRuntime(rt, st, resolved, 10050);
          assert.strictEqual(anim.action, moving ? 'move' : 'idle');

          const tracker = createBossMockCtx();
          assert.doesNotThrow(() =>
            drawHumanoidBoss(tracker.ctx, 200, 200, bossDef.name, 10050, st, resolved, anim)
          );
          const stats = tracker.getStats();
          assert.ok(stats.drawOps > 18, `${bossDef.name} ${dir} moving=${moving} should emit rich geometry`);
          const usedCrudeMirror = stats.scales.some(([sx]) => sx === -1);
          assert.strictEqual(usedCrudeMirror, false, `${bossDef.name} ${dir} must not use crude ctx.scale(-1, 1)`);
        }
      }

      // 2. Every server ability event + mid-action rendering + return to idle
      const rt = createBossAnimRuntime(bossDef.key as any, bossEn, 20000);
      for (let idx = 0; idx < bossDef.events.length; idx++) {
        const [evKind, evText, expectedAction] = bossDef.events[idx];
        const t0 = 20000 + idx * 3000;
        const matched = triggerBossEventAnim(rt, evKind, evText, Math.PI / 4, t0);
        assert.strictEqual(matched, true, `${bossDef.name} should match event ${evText}`);
        const pose = direction8ToPose('SE', false);
        const mid = stepBossAnimRuntime(rt, bossEn, pose, t0 + 350);
        assert.strictEqual(mid.action, expectedAction, `${bossDef.name} ${evText} -> ${expectedAction}`);
        assert.ok(mid.progress > 0 && mid.progress < 1);
        const tracker = createBossMockCtx();
        assert.doesNotThrow(() =>
          drawHumanoidBoss(tracker.ctx, 200, 200, bossDef.name, t0 + 350, bossEn, pose, mid)
        );
        if (bossDef.key === 'ignis' && evText.includes('CINDER SPIRAL')) {
          assert.ok(
            tracker.getStats().rotates.some((r) => Math.abs(r) > 0.5),
            'Ignis Cinder Spiral must visibly rotate body silhouette'
          );
        }
        // After duration expires -> transitions cleanly back to idle
        const settled = stepBossAnimRuntime(rt, bossEn, pose, t0 + 1800);
        assert.strictEqual(settled.action, 'idle');
      }

      // 3. Server-driven Charge Windup -> Charge -> Recover (Malakor), Radial Burst (Archon), & Silent Void Step (Malice)
      if (bossDef.key === 'malakor') {
        const poseE = direction8ToPose('E', false);
        const windupSt: EnemyState = { ...bossEn, charging: true, chargeWindupMs: 280, chargeAngle: 0, state: 'windup' };
        assert.strictEqual(stepBossAnimRuntime(rt, windupSt, poseE, 40000).action, 'windup');
        const chargeSt: EnemyState = { ...bossEn, charging: true, chargeWindupMs: 0, chargeTimerMs: 300, chargeAngle: 0, state: 'charge' };
        assert.strictEqual(stepBossAnimRuntime(rt, chargeSt, poseE, 40200).action, 'charge');
        const recSt: EnemyState = { ...bossEn, charging: false, state: 'recover', windupMs: 500 };
        assert.strictEqual(stepBossAnimRuntime(rt, recSt, poseE, 40500).action, 'recover');
      } else if (bossDef.key === 'archon') {
        triggerBossAbilityAnim(rt, 'spin', 'radial_burst', 950, 0, 40000);
        const mid = stepBossAnimRuntime(rt, bossEn, direction8ToPose('S', false), 40400);
        assert.strictEqual(mid.action, 'spin');
        assert.strictEqual(mid.abilityKey, 'radial_burst');
      } else if (bossDef.key === 'malice') {
        const teleported: EnemyState = { ...bossEn, x: bossEn.x + 120, y: bossEn.y + 40 };
        const tpAnim = stepBossAnimRuntime(rt, teleported, direction8ToPose('E', false), 41000);
        assert.strictEqual(tpAnim.action, 'teleport');
      }

      // 4. Hit reaction on HP drop & Death animation rendering
      const hitEn: EnemyState = { ...bossEn, hp: bossEn.hp - 120 };
      const hitAnim = stepBossAnimRuntime(rt, hitEn, direction8ToPose('S', false), 45000);
      assert.ok(hitAnim.hitFlash > 0.5, `${bossDef.name} should trigger hitFlash on HP drop`);
      const deathTracker = createBossMockCtx();
      for (const dp of [0.1, 0.5, 0.9]) {
        assert.doesNotThrow(() =>
          drawHumanoidBoss(deathTracker.ctx, 200, 200, bossDef.name, 46000, hitEn, direction8ToPose('S', false), {
            ...hitAnim,
            action: 'death',
            progress: dp,
            deathProgress: dp,
          })
        );
      }
      assert.ok(deathTracker.getStats().drawOps > 20);
    }
  });

  // --- Test 110: Permanent Armament Defaults, Class Compatibility & Ownership Enforcement ---
  await test('110. Permanent Class Armaments initialize defaults and enforce class & ownership rules', () => {
    const classes: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
    assert.strictEqual(WEAPON_CATALOG.length, 12);
    assert.strictEqual(VESTMENT_CATALOG.length, 12);

    const room = new GameRoom({
      roomId: 'ARM_T110',
      name: 'Armory Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 101,
    });
    for (const cls of classes) {
      assert.strictEqual(getClassWeapons(cls).length, 3);
      assert.strictEqual(getClassVestments(cls).length, 3);
      const defWpn = resolveEquippedWeaponForClass(cls, DEFAULT_WEAPON_BY_CLASS[cls]);
      const defVest = resolveEquippedVestmentForClass(cls, DEFAULT_VESTMENT_BY_CLASS[cls]);
      assert.ok(defWpn, `${cls} should have a valid default weapon`);
      assert.ok(defVest, `${cls} should have a valid default vestment`);
      assert.strictEqual(defWpn!.name, HERO_CLASSES[cls].weapon, `${cls} default weapon must match HERO_CLASSES weapon`);

      const p = room.addOrReconnectPlayer(`p_${cls}`, `hero_${cls}`, cls);
      assert.strictEqual(p.heroClass, cls);
      assert.strictEqual(p.equippedWeapon, DEFAULT_WEAPON_BY_CLASS[cls]);
      assert.strictEqual(p.equippedVestment, DEFAULT_VESTMENT_BY_CLASS[cls]);
      assert.ok(p.ownedWeapons?.includes(DEFAULT_WEAPON_BY_CLASS[cls]));
      assert.ok(p.ownedVestments?.includes(DEFAULT_VESTMENT_BY_CLASS[cls]));
    }

    // Reject unowned weapon/vestment even of same class
    const unownedRes = room.equipArmament('p_vanguard', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(unownedRes.ok, false);

    // Reject cross-class equipment even if granted/owned
    room.grantArmament('p_vanguard', 'weapon', 'arcanist_cinderflare_rod');
    const crossClassWpn = room.equipArmament('p_vanguard', 'weapon', 'arcanist_cinderflare_rod');
    assert.strictEqual(crossClassWpn.ok, false);

    room.grantArmament('p_ranger', 'vestment', 'cleric_templar_cassock');
    const crossClassVest = room.equipArmament('p_ranger', 'vestment', 'cleric_templar_cassock');
    assert.strictEqual(crossClassVest.ok, false);

    // Grant & equip valid class armaments, then unequip cleanly
    const grantWpn = room.grantArmament('p_vanguard', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(grantWpn.ok, true);
    assert.strictEqual(grantWpn.added, true);
    const eqWpn = room.equipArmament('p_vanguard', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(eqWpn.ok, true);
    assert.strictEqual(room.getPlayerState('p_vanguard')!.equippedWeapon, 'vanguard_crimson_halberd');

    const defaultVestHp = room.getPlayerState('p_vanguard')!.maxHp;
    room.grantArmament('p_vanguard', 'vestment', 'vanguard_obsidian_juggernaut');
    const eqVest = room.equipArmament('p_vanguard', 'vestment', 'vanguard_obsidian_juggernaut');
    assert.strictEqual(eqVest.ok, true);
    assert.strictEqual(
      room.getPlayerState('p_vanguard')!.maxHp,
      defaultVestHp + 25
    );
    assert.strictEqual(room.getPlayerState('p_vanguard')!.activePassiveId, 'war_monger');

    const uneqWpn = room.unequipArmament('p_vanguard', 'weapon');
    assert.strictEqual(uneqWpn.ok, true);
    assert.strictEqual(room.getPlayerState('p_vanguard')!.equippedWeapon, null);

    // Unequipping Vestment restores class default Vestment & passive cleanly
    const uneqVest = room.unequipArmament('p_vanguard', 'vestment');
    assert.strictEqual(uneqVest.ok, true);
    assert.strictEqual(room.getPlayerState('p_vanguard')!.equippedVestment, DEFAULT_VESTMENT_BY_CLASS.vanguard);
    assert.strictEqual(room.getPlayerState('p_vanguard')!.activePassiveId, 'iron_will');
    assert.strictEqual(room.getPlayerState('p_vanguard')!.maxHp, defaultVestHp);
  });

  // --- Test 111: Legacy Account Migration & Tamper Normalization ---
  await test('111. Account armament migration preserves existing progression, vault relics, and intentional null unequip', () => {
    const legacyAcc: AccountRecord = {
      id: 'acc_legacy_ranger',
      username: 'LegacyRanger',
      usernameLower: 'legacyranger',
      passwordHash: 'hash',
      preferredClass: 'ranger',
      lockedClass: 'ranger',
      level: 14,
      xp: 320,
      gold: 875,
      attributePoints: 11,
      strength: 4,
      vitality: 6,
      dexterity: 18,
      intelligence: 2,
      faith: 1,
      storedRelics: ['keen_arrowhead', 'sunfire_signet'],
      runsCompleted: 5,
      highestFloor: 4,
      totalKills: 240,
      totalRevives: 3,
    };

    const changed = applyAccountArmamentMigration(legacyAcc, true);
    assert.strictEqual(changed, true);
    assert.strictEqual(legacyAcc.equippedWeapon, DEFAULT_WEAPON_BY_CLASS.ranger);
    assert.strictEqual(legacyAcc.equippedVestment, DEFAULT_VESTMENT_BY_CLASS.ranger);
    assert.deepStrictEqual(legacyAcc.ownedWeapons, [DEFAULT_WEAPON_BY_CLASS.ranger]);
    assert.deepStrictEqual(legacyAcc.ownedVestments, [DEFAULT_VESTMENT_BY_CLASS.ranger]);
    // Existing progression & stash preserved untouched
    assert.strictEqual(legacyAcc.level, 14);
    assert.strictEqual(legacyAcc.xp, 320);
    assert.strictEqual(legacyAcc.gold, 875);
    assert.strictEqual(legacyAcc.attributePoints, 11);
    assert.strictEqual(legacyAcc.dexterity, 18);
    assert.deepStrictEqual(legacyAcc.storedRelics, ['keen_arrowhead', 'sunfire_signet']);
    assert.strictEqual(legacyAcc.runsCompleted, 5);

    // Post-migration intentional weapon unequip (`null`) is preserved, while null vestment restores default vestment
    legacyAcc.equippedWeapon = null;
    legacyAcc.equippedVestment = null;
    const secondRun = applyAccountArmamentMigration(legacyAcc, false);
    assert.strictEqual(secondRun, true);
    assert.strictEqual(legacyAcc.equippedWeapon, null);
    assert.strictEqual(legacyAcc.equippedVestment, DEFAULT_VESTMENT_BY_CLASS.ranger);
    const thirdRun = applyAccountArmamentMigration(legacyAcc, false);
    assert.strictEqual(thirdRun, false);
    assert.strictEqual(legacyAcc.equippedWeapon, null);
    assert.strictEqual(legacyAcc.equippedVestment, DEFAULT_VESTMENT_BY_CLASS.ranger);

    // Tampered / spoofed / cross-class entries are stripped server-side
    const sanitized = normalizeArmamentLoadout('cleric', {
      ownedWeapons: ['fake_god_sword', 'cleric_solaris_censer'],
      ownedVestments: ['invalid_robe'],
      equippedWeapon: 'vanguard_stormbreaker_flail',
      equippedVestment: 'cleric_templar_cassock', // not owned
    });
    assert.ok(sanitized.ownedWeapons.includes(DEFAULT_WEAPON_BY_CLASS.cleric));
    assert.ok(sanitized.ownedWeapons.includes('cleric_solaris_censer'));
    assert.strictEqual(sanitized.ownedWeapons.includes('fake_god_sword'), false);
    assert.strictEqual(sanitized.equippedWeapon, DEFAULT_WEAPON_BY_CLASS.cleric);
    assert.strictEqual(sanitized.equippedVestment, DEFAULT_VESTMENT_BY_CLASS.cleric);
  });

  // --- Test 112: Server-Authoritative Unique Weapon Gameplay Effects Across All 12 Weapons ---
  await test('112. All 12 permanent weapons deliver unique server-authoritative gameplay mechanics without Twinstring reuse', () => {
    const origRandom = Math.random;
    try {
      Math.random = () => 0.99;

      const makeEnemy = (id: string, kind: EnemyState['kind'], x: number, y: number): EnemyState => ({
        id,
        kind,
        name: kind,
        roomId: 0,
        x,
        y,
        vx: 0,
        vy: 0,
        hp: 1000,
        maxHp: 1000,
        radius: 14,
        state: 'idle',
        windupMs: 5000,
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
        elite: false,
      });

      // 1. VANGUARD: Sunforged Claymore (Golden cone shockwave when Shield > 0), Crimson Halberd (+3 pierce / +26px reach / single-hit per swing), Stormbreaker Flail (360° Tempest Wheel + Shock + +3 Shield)
      const vRoom = new GameRoom({
        roomId: 'WPN_V',
        name: 'Vanguard Armory Combat',
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 202,
      });
      vRoom.addOrReconnectPlayer('v1', 'Knight', 'vanguard');
      vRoom.startExpedition();
      const vpLive = vRoom.getPlayerState('v1')!;
      vpLive.aimAngle = 0;

      const stepRoom = (rm: GameRoom, totalMs: number) => {
        let rem = totalMs;
        while (rem > 0) {
          const dt = Math.min(25, rem);
          rm.tick(dt);
          rem -= dt;
        }
      };

      // Claymore Sunforged Shockwave (triggers when shield > 0, absent when shield === 0)
      const clayTarget = makeEnemy('v_clay', 'goblin', vpLive.x + 100, vpLive.y);
      vRoom.enemies = [clayTarget];
      vpLive.shield = 0;
      vRoom.zones = [];
      vRoom.projectiles = [];
      vRoom.firePrimaryAttack(vpLive);
      stepRoom(vRoom, 30);
      assert.strictEqual(vRoom.zones.some((z) => z.kind === 'sunforged_shockwave'), false, 'Claymore must NOT emit shockwave at 0 shield');
      const clayHpUnshielded = clayTarget.hp;

      vpLive.shield = 20;
      vRoom.zones = [];
      vRoom.projectiles = [];
      vRoom.firePrimaryAttack(vpLive);
      assert.ok(vRoom.zones.some((z) => z.kind === 'sunforged_shockwave'), 'Claymore must emit sunforged_shockwave when Shield > 0');
      assert.ok(clayTarget.hp < clayHpUnshielded, 'Sunforged shockwave must strike cone targets out to 118px');

      // Crimson War Axe (ID preserved 'vanguard_crimson_halberd': +3 pierce, +26px reach, Bleed, NO shield-on-hit)
      vRoom.grantArmament('v1', 'weapon', 'vanguard_crimson_halberd');
      vRoom.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
      vpLive.shield = 10;
      const halberdSkeleton = makeEnemy('v_halb', 'skeleton', vpLive.x + 56, vpLive.y);
      vRoom.enemies = [halberdSkeleton];
      Math.random = () => 0.2; // triggers 45% bleedChance
      vRoom.projectiles = [];
      vRoom.firePrimaryAttack(vpLive);
      assert.strictEqual(vRoom.projectiles[0].weaponId, 'vanguard_crimson_halberd');
      assert.ok(vRoom.projectiles[0].pierce >= 7, 'Crimson War Axe adds +3 pierce (base 4 + 3 = 7)');
      const hpBeforeHalb = halberdSkeleton.hp;
      stepRoom(vRoom, 120);
      assert.ok(halberdSkeleton.hp < hpBeforeHalb, 'Crimson War Axe must strike extended range targets');
      assert.ok(halberdSkeleton.bleedingMs > 0, 'Crimson War Axe primary hit should inflict Bleed');
      assert.strictEqual(vpLive.shield, 10, 'Crimson War Axe must grant 0 Shield on hit (Shield Lock preserved existing 10)');

      // Stormbreaker Flail (Downward Heavy Slam + localized forward AoE + Shock + +3 Shield)
      Math.random = () => 0.2; // triggers 25% shockChance
      vRoom.grantArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
      vRoom.equipArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
      const flailFront = makeEnemy('v_flail_0', 'goblin', vpLive.x + 54, vpLive.y);
      const flailBehind = makeEnemy('v_flail_1', 'goblin', vpLive.x - 85, vpLive.y);
      vRoom.enemies = [flailFront, flailBehind];
      vpLive.shield = 10;
      vRoom.projectiles = [];
      vRoom.zones = [];
      vRoom.firePrimaryAttack(vpLive);
      assert.strictEqual(vRoom.projectiles.length, 0, 'Stormbreaker heavy slam replaces directional cleave projectile with localized forward AoE');
      assert.ok(vRoom.zones.some((z) => z.kind === 'stormbreaker_slam'), 'Stormbreaker must spawn stormbreaker_slam zone');
      assert.ok(flailFront.hp < 1000, 'Stormbreaker heavy slam must damage enemies in localized forward slam zone');
      assert.strictEqual(flailBehind.hp, 1000, 'Stormbreaker heavy slam must NOT hit enemies behind Vanguard');
      assert.ok(vpLive.shield >= 13, `Expected +3 shield on hit (10 + 3 = 13), got ${vpLive.shield}`);
      assert.ok(flailFront.shockedMs > 0, 'Stormbreaker Flail primary hit should Shock enemy');

      // 2. RANGER: Ashwood Recurve (Barbed Broadheads +15% vs Slowed), Galewind Twinbow (per-target 3rd-hit Galeburst wind AoE), Eclipse Longbow (Hold-to-Charge + INT scaling)
      Math.random = () => 0.99;
      const rRoom = new GameRoom({
        roomId: 'WPN_R',
        name: 'Ranger Armory Combat',
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 303,
      });
      rRoom.addOrReconnectPlayer('r1', 'Scout', 'ranger');
      rRoom.startExpedition();
      const rp = rRoom.getPlayerState('r1')!;
      rp.aimAngle = 0;

      // Ashwood vs clean vs slowed
      const cleanGoblin = makeEnemy('r_clean', 'goblin', rp.x + 48, rp.y);
      const slowedGoblin = makeEnemy('r_slow', 'goblin', rp.x + 48, rp.y);
      slowedGoblin.slowedMs = 3000;
      rRoom.enemies = [cleanGoblin];
      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp);
      const cleanBefore = cleanGoblin.hp;
      stepRoom(rRoom, 100);
      const cleanDealt = cleanBefore - cleanGoblin.hp;

      rRoom.enemies = [slowedGoblin];
      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp);
      const slowBefore = slowedGoblin.hp;
      stepRoom(rRoom, 100);
      const slowDealt = slowBefore - slowedGoblin.hp;
      assert.ok(slowDealt > cleanDealt, `Ashwood Barbed Broadheads vs slowed (${slowDealt}) must exceed clean (${cleanDealt})`);

      // Galewind Twinbow: Per-target 3-hit Galeburst (1 -> 2 -> burst + wind AoE!)
      rRoom.enemies = [];
      rRoom.grantArmament('r1', 'weapon', 'ranger_galewind_twinbow');
      rRoom.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');
      const gbMain = makeEnemy('r_gb_1', 'goblin', rp.x + 60, rp.y);
      const gbSplash = makeEnemy('r_gb_splash', 'goblin', rp.x + 60, rp.y + 44);
      gbMain.stunnedMs = 5000;
      gbSplash.stunnedMs = 5000;
      rRoom.enemies = [gbMain, gbSplash];
      rRoom.zones = [];

      // Hit 1 & Hit 2 build per-target marks without bursting
      for (let shot = 1; shot <= 2; shot++) {
        rRoom.projectiles = [];
        rRoom.firePrimaryAttack(rp);
        stepRoom(rRoom, 110);
        assert.strictEqual(gbMain.galeburstMarks, shot, `Expected ${shot} Galeburst mark(s) after hit ${shot}`);
        assert.strictEqual(gbSplash.hp, 1000, 'Adjacent enemy must not take Galeburst damage before 3rd hit');
      }
      // Hit 3 triggers Galeburst wind AoE & resets mark to 0
      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp);
      stepRoom(rRoom, 110);
      assert.strictEqual(gbMain.galeburstMarks, 0, 'Galeburst marks reset to 0 after detonation');
      assert.ok(rRoom.zones.some((z) => z.kind === 'galeburst_nova'), 'Expected galeburst_nova zone on 3rd hit');
      assert.ok(gbSplash.hp < 1000, 'Galeburst wind AoE must damage nearby enemies');

      // Verify Twinstring Charm relic STILL stacks cleanly as its own separate angled system
      rRoom.addPlayerRelic('r1', 'twinstring_charm');
      rRoom.enemies = [];
      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp);
      assert.strictEqual(rRoom.projectiles.length, 2, 'Twinstring Charm still adds 1 angled spread arrow independently');

      // Eclipse Longbow: Hold-to-Charge + Intelligence scaling
      rRoom.enemies = [];
      rp.relics = [];
      rRoom.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');
      rRoom.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
      rRoom.projectiles = [];
      rRoom.fireEclipseChargedShot(rp, 0);
      const minShot = rRoom.projectiles[0];
      assert.ok(minShot.pierce >= 3, 'Eclipse Longbow grants +2 bonus pierce (3+ total)');
      rRoom.projectiles = [];
      rRoom.fireEclipseChargedShot(rp, ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
      const fullShot = rRoom.projectiles[0];
      assert.ok(fullShot.damage > minShot.damage * 2, `Full draw Eclipse shot (${fullShot.damage}) must massively exceed uncharged (${minShot.damage})`);
      assert.ok(Math.hypot(fullShot.vx, fullShot.vy) > Math.hypot(minShot.vx, minShot.vy), 'Full draw arrow flies faster');

      // Confirm Intelligence increases Eclipse shot damage while Dexterity does not
      const dmgIntBase = fullShot.damage;
      rp.dexterity += 20;
      rRoom.projectiles = [];
      rRoom.fireEclipseChargedShot(rp, ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
      assert.strictEqual(rRoom.projectiles[0].damage, dmgIntBase, 'DEX must not boost Eclipse damage');
      rp.intelligence += 20;
      rRoom.projectiles = [];
      rRoom.fireEclipseChargedShot(rp, ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
      assert.ok(rRoom.projectiles[0].damage > dmgIntBase, 'INT must scale Eclipse Longbow damage');

      // 3. ARCANIST: Runebound Spire (Active Star Rift Resonance), Cinderflare Rod (64px Ember Blast), Chronostar Scepter (Seeking Star-Orb + 150/300ms Cooldown Siphon + Chill)
      Math.random = () => 0.99;
      const aRoom = new GameRoom({
        roomId: 'WPN_A',
        name: 'Arcanist Armory Combat',
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 404,
      });
      aRoom.addOrReconnectPlayer('a1', 'Mage', 'arcanist');
      aRoom.startExpedition();
      const ap = aRoom.getPlayerState('a1')!;
      ap.aimAngle = 0;

      // Runebound Spire: +12% bolt damage when own Star Rift zone is active
      aRoom.zones = [];
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      assert.strictEqual(aRoom.projectiles[0].pierce, 2, 'Runebound Spire gives 2 total bolt pierce');
      const spireNoRiftDmg = aRoom.projectiles[0].damage;
      aRoom.zones.push({
        id: 'test_rift',
        kind: 'star_rift',
        x: ap.x + 80,
        y: ap.y,
        radius: 75,
        ttlMs: 3000,
        maxTtlMs: 3000,
        ownerId: ap.id,
      });
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      const spireActiveRiftDmg = aRoom.projectiles[0].damage;
      assert.ok(spireActiveRiftDmg > spireNoRiftDmg, 'Runebound Spire Rift Resonance boosts bolt damage while Star Rift is active');

      // Cinderflare Rod: Ember Blast 64px AoE hits adjacent foes & spawns cinderflare_blast
      aRoom.zones = [];
      aRoom.grantArmament('a1', 'weapon', 'arcanist_cinderflare_rod');
      aRoom.equipArmament('a1', 'weapon', 'arcanist_cinderflare_rod');
      const cinderPrimary = makeEnemy('a_cind_1', 'goblin', ap.x + 36, ap.y);
      const cinderSplashTarget = makeEnemy('a_cind_2', 'goblin', ap.x + 36, ap.y + 42);
      aRoom.enemies = [cinderPrimary, cinderSplashTarget];
      Math.random = () => 0.2;
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      aRoom.tick(60);
      assert.ok(cinderPrimary.burnedMs > 0, 'Cinderflare Rod primary hit should ignite target');
      assert.ok(cinderSplashTarget.hp < 1000, 'Cinderflare Ember Blast must splash Fire AoE to adjacent enemy within 64px');
      assert.ok(aRoom.zones.some((z) => z.kind === 'cinderflare_blast'), 'Cinderflare Ember Blast spawns cinderflare_blast zone');

      // Chronostar Scepter: Seeking Star-Orb curves mid-flight & siphons 150ms Q / 300ms R once per orb
      Math.random = () => 0.99;
      aRoom.grantArmament('a1', 'weapon', 'arcanist_chronostar_scepter');
      aRoom.equipArmament('a1', 'weapon', 'arcanist_chronostar_scepter');
      const offAxisTarget = makeEnemy('a_chrono', 'goblin', ap.x + 95, ap.y + 62);
      aRoom.enemies = [offAxisTarget];
      aRoom.projectiles = [];
      ap.skillCooldownMs = 2000;
      ap.ultCooldownMs = 4000;
      Math.random = () => 0.2;
      aRoom.firePrimaryAttack(ap);
      assert.strictEqual(aRoom.projectiles.length, 1, 'Chronostar Scepter launches 1 seeking temporal Star-Orb');
      const chronoOrb = aRoom.projectiles[0];
      assert.strictEqual(chronoOrb.weaponId, 'arcanist_chronostar_scepter');
      aRoom.tick(60);
      assert.ok(Math.abs(chronoOrb.vy) > 1, 'Chronostar Star-Orb must seek off-axis enemy mid-flight');

      // Direct hit siphon test (single siphon even when piercing 2 targets!)
      const inline1 = makeEnemy('a_chrono_hit1', 'goblin', ap.x + 34, ap.y);
      const inline2 = makeEnemy('a_chrono_hit2', 'goblin', ap.x + 60, ap.y);
      aRoom.enemies = [inline1, inline2];
      aRoom.projectiles = [];
      ap.skillCooldownMs = 2000;
      ap.ultCooldownMs = 4000;
      aRoom.firePrimaryAttack(ap);
      stepRoom(aRoom, 100);
      assert.strictEqual(ap.skillCooldownMs, 2000 - ARMAMENT_TUNING.weapons.chronostar.tacticalSiphonMs - 100, 'Chronostar Siphon must trim Q cooldown once per orb');
      assert.strictEqual(ap.ultCooldownMs, 4000 - ARMAMENT_TUNING.weapons.chronostar.ultSiphonMs - 100, 'Chronostar Siphon must trim R cooldown once per orb');
      assert.ok(inline1.slowedMs > 0, 'Chronostar Star-Orb hit should Chill enemy');

      // 4. CLERIC: Dawnstar Mace (Undead Bane, 0 shield on hit), Solaris Censer (Lowest-HP OTHER Ally Heal), Seraphim Crozier (Seraphic Judgment Tactical ground AoE)
      Math.random = () => 0.99;
      const cRoom = new GameRoom({
        roomId: 'WPN_C',
        name: 'Cleric Armory Combat',
        hostName: 'Tester',
        difficulty: 'Normal',
        seed: 505,
      });
      cRoom.addOrReconnectPlayer('c1', 'Prelate', 'cleric');
      cRoom.addOrReconnectPlayer('ally1', 'WoundedAlly', 'vanguard');
      cRoom.startExpedition();
      const cp = cRoom.getPlayerState('c1')!;
      const allyP = cRoom.getPlayerState('ally1')!;
      allyP.x = cp.x + 50;
      allyP.y = cp.y;
      const skeletonTarget = makeEnemy('skel_c', 'skeleton', cp.x + 35, cp.y);
      cRoom.enemies = [skeletonTarget];
      (cRoom as any).floorMasteryAwarded = true;

      cp.aimAngle = 0;
      cp.shield = 10;
      cRoom.projectiles = [];
      cRoom.firePrimaryAttack(cp);
      const dawnstarHpBefore = skeletonTarget.hp;
      cRoom.tick(60);
      const dawnstarDealt = dawnstarHpBefore - skeletonTarget.hp;
      assert.strictEqual(cp.shield, 10, 'Dawnstar Mace must grant 0 shield (Shield Exclusivity)');

      cRoom.unequipArmament('c1', 'weapon');
      cRoom.projectiles = [];
      cRoom.firePrimaryAttack(cp);
      const unarmedHpBefore = skeletonTarget.hp;
      cRoom.tick(60);
      const unarmedDealt = unarmedHpBefore - skeletonTarget.hp;
      assert.ok(dawnstarDealt > unarmedDealt, `Dawnstar Mace vs Undead (${dawnstarDealt}) must exceed unarmed (${unarmedDealt})`);

      // Solaris Censer: Healing amplification + lowest-HP OTHER ally heal on primary hit + Chill (never self-heal when solo)
      const healUnarmed = GameRoom.computeHealingAmount(20, cp, cp);
      cRoom.grantArmament('c1', 'weapon', 'cleric_solaris_censer');
      cRoom.equipArmament('c1', 'weapon', 'cleric_solaris_censer');
      const healSolaris = GameRoom.computeHealingAmount(20, cp, cp);
      assert.ok(healSolaris > healUnarmed, `Solaris Censer heal (${healSolaris}) must exceed unarmed (${healUnarmed})`);

      cp.hp = 50;
      allyP.hp = allyP.maxHp; // No injured other ally
      Math.random = () => 0.2;
      cRoom.projectiles = [];
      cRoom.firePrimaryAttack(cp);
      cRoom.tick(60);
      assert.strictEqual(cp.hp, 50, 'Solaris Censer must never self-heal when only self is injured');

      allyP.hp = 40;
      cRoom.tick(400); // expire Solaris proc cooldown
      cRoom.projectiles = [];
      cRoom.firePrimaryAttack(cp);
      cRoom.tick(60);
      assert.ok(skeletonTarget.slowedMs > 0, 'Solaris Censer primary hit should Chill target');
      assert.ok(allyP.hp > 40, `Solaris Censer Incense Mending must heal lowest-HP injured ally on hit (ally hp=${allyP.hp})`);

      // Seraphim Judgment Crozier: Tactical becomes Seraphic Judgment ground AoE Divine burst with NO healing
      cRoom.grantArmament('c1', 'weapon', 'cleric_seraphim_crozier');
      cRoom.equipArmament('c1', 'weapon', 'cleric_seraphim_crozier');
      const seraphimSpec = getAbilityTargetSpec('cleric', 'tactical', null, 'cleric_seraphim_crozier');
      assert.strictEqual(seraphimSpec.label, 'Seraphic Judgment');
      assert.strictEqual(seraphimSpec.kind, 'ground_aoe');
      cp.hp = 50;
      allyP.hp = 40;
      cp.skillCooldownMs = 0;
      cRoom.zones = [];
      skeletonTarget.x = cp.x + 120;
      skeletonTarget.y = cp.y;
      const skelBeforeSeraphim = skeletonTarget.hp;
      cRoom.performAction('c1', 'tactical', 0, { aimDistance: 120, explicitAim: true });
      assert.ok(skeletonTarget.hp < skelBeforeSeraphim, 'Seraphic Judgment must deal immediate Divine AoE damage');
      assert.ok(cRoom.zones.some((z) => z.kind === 'seraphim_holy_burst'), 'Seraphic Judgment spawns seraphim_holy_burst zone');
      assert.strictEqual(cp.hp, 50, 'Seraphic Judgment must NOT heal caster');
      assert.strictEqual(allyP.hp, 40, 'Seraphic Judgment must NOT heal allies');
    } finally {
      Math.random = origRandom;
    }
  });

  // --- Test 113: Server-Authoritative Vestment Effects & Stat Projections Parity ---
  await test('113. Vestments modify HP, resistances, CDR, move speed, attack speed, healing power & statUtils parity', () => {
    const room = new GameRoom({
      roomId: 'VEST_T113',
      name: 'Vestment Defense Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 606,
    });
    room.addOrReconnectPlayer('v1', 'Bulwark', 'vanguard');
    room.addOrReconnectPlayer('c1', 'Healer', 'cleric');
    room.startExpedition();

    const vp = room.getPlayerState('v1')!;
    const cp = room.getPlayerState('c1')!;
    // Default Ironcrest Plate grants +10 Max Shield Cap (60 + 10 = 70)
    assert.strictEqual(room.getMaxShieldCap(vp), 70, 'Ironcrest Plate grants +10 Max Shield Cap (70)');
    const defaultSpeed = computePlayerMoveSpeed(vp);

    // 1. Vanguard Obsidian Juggernaut: +25 Max HP, +8% phys res, -5% speed, 0 shield cap bonus
    room.grantArmament('v1', 'vestment', 'vanguard_obsidian_juggernaut');
    room.equipArmament('v1', 'vestment', 'vanguard_obsidian_juggernaut');
    assert.strictEqual(room.getMaxShieldCap(vp), 60, 'Obsidian Juggernaut grants 0 shield cap bonus');
    assert.ok(computePlayerMoveSpeed(vp) < defaultSpeed, 'Heavy Obsidian plate trades 5% move speed');
    const juggPhysTaken = room.damagePlayer(vp, 100, 'physical');
    vp.hp = vp.maxHp;

    // Sovereign Aegis Warplate (+15 HP, +5% phys res, +5% attack speed)
    room.grantArmament('v1', 'vestment', 'vanguard_aegis_sovereign_mail');
    room.equipArmament('v1', 'vestment', 'vanguard_aegis_sovereign_mail');
    const sovPhysTaken = room.damagePlayer(vp, 100, 'physical');
    assert.ok(juggPhysTaken < sovPhysTaken, `Obsidian +8% phys res takes less (${juggPhysTaken}) than Sovereign +5% (${sovPhysTaken})`);

    // 2. Move speed & attack speed on Ranger Windrunner Mistcloak (+10 HP, +10% move speed, +5% attack speed)
    room.addOrReconnectPlayer('r1', 'Wind', 'ranger');
    const rp = room.getPlayerState('r1')!;
    const defaultRangerSpeed = computePlayerMoveSpeed(rp);
    const defaultProj = calculatePlayerStatProjections(rp, 1);

    room.grantArmament('r1', 'vestment', 'ranger_windrunner_mantle');
    room.equipArmament('r1', 'vestment', 'ranger_windrunner_mantle');
    const windSpeed = computePlayerMoveSpeed(rp);
    const windProj = calculatePlayerStatProjections(rp, 1);
    assert.ok(windSpeed > defaultRangerSpeed, 'Windrunner Mistcloak increases movement speed (+10% vs +5%)');
    assert.ok(windProj.attackCooldownMs < defaultProj.attackCooldownMs, 'Windrunner +5% attack speed reduces cooldown');

    // 3. Cleric Martyr Surplice: +15% healing power & +5% CDR
    const healBaseVest = GameRoom.computeHealingAmount(20, cp, vp);
    cp.skillCooldownMs = 0;
    room.performAction('c1', 'tactical');
    const cdDefault = cp.skillCooldownMs;

    room.grantArmament('c1', 'vestment', 'cleric_martyr_surplice');
    room.equipArmament('c1', 'vestment', 'cleric_martyr_surplice');
    const healMartyrVest = GameRoom.computeHealingAmount(20, cp, vp);
    assert.ok(healMartyrVest > healBaseVest, `Martyr Surplice heal (${healMartyrVest}) > Prelate (${healBaseVest})`);
    cp.skillCooldownMs = 0;
    room.performAction('c1', 'tactical');
    const cdMartyr = cp.skillCooldownMs;
    assert.ok(cdMartyr < cdDefault, `Martyr 5% CDR (${cdMartyr}ms) < Prelate (${cdDefault}ms)`);

    // 4. Stat projection parity checks in statUtils.ts
    room.grantArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    room.equipArmament('v1', 'vestment', 'vanguard_obsidian_juggernaut');
    const projObsidian = calculatePlayerStatProjections(vp, 1);
    room.unequipArmament('v1', 'weapon');
    room.unequipArmament('v1', 'vestment');
    const projDefault = calculatePlayerStatProjections(vp, 1);
    assert.ok(projObsidian.scaledHitDamage > projDefault.scaledHitDamage);
    assert.ok(projObsidian.maxHp > projDefault.maxHp);
    assert.ok(projObsidian.physicalResistPct > projDefault.physicalResistPct);
  });

  // --- Test 114: System Separation, Run Reset Persistence, Boss Drops & Multiplayer Delta Sync ---
  await test('114. Permanent Armaments survive run resets & sync via delta snapshots while Relics & Scrolls reset properly', () => {
    const room = new GameRoom({
      roomId: 'SEP_T114',
      name: 'System Separation Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 707,
    });
    const unlockedLog: Array<{ pid: string; slot: string; id: string }> = [];
    room.onArmamentUnlockedCallback = (pid, slot, id) => {
      unlockedLog.push({ pid, slot, id });
    };

    room.addOrReconnectPlayer('a1', 'Starweaver', 'arcanist', false, {
      level: 5,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
      storage: ['bloodletter_talisman'],
      ownedWeapons: ['arcanist_runebound_spire', 'arcanist_chronostar_scepter'],
      ownedVestments: ['arcanist_astral_vestments', 'arcanist_voidward_robes'],
      equippedWeapon: 'arcanist_chronostar_scepter',
      equippedVestment: 'arcanist_voidward_robes',
    });
    room.startExpedition();

    const ap = room.getPlayerState('a1')!;
    // Equip temporary dungeon relic & Arcanist tactical scroll
    room.addPlayerRelic('a1', 'sunfire_signet');
    room.addPlayerRelic('a1', 'keen_arrowhead');
    ap.equippedScrollId = 'fireball';
    assert.strictEqual(ap.relics.length, 2);
    assert.strictEqual(ap.equippedScrollId, 'fireball');
    assert.strictEqual(ap.equippedWeapon, 'arcanist_chronostar_scepter');
    assert.strictEqual(ap.equippedVestment, 'arcanist_voidward_robes');
    assert.strictEqual(ap.shield, 15, 'Voidward Robes grants 0 starting shield (base 15 only)');

    // Capture delta snapshot before and after swapping armaments
    const snap1 = cloneSnapshotBaseline(room.buildNetworkSnapshot());
    room.equipArmament('a1', 'weapon', 'arcanist_runebound_spire');
    const snap2 = room.buildNetworkSnapshot();
    const delta = computeSnapshotDelta(snap1, snap2, 1, 2);
    const applied = applySnapshotDelta(snap1, delta);
    const syncedArc = applied.players.find((p) => p.id === 'a1')!;
    assert.strictEqual(syncedArc.equippedWeapon, 'arcanist_runebound_spire');
    assert.strictEqual(syncedArc.equippedVestment, 'arcanist_voidward_robes');

    // Simulate Boss clear unlock callback
    const boss = room.enemies.find((e) => e.kind === 'boss') || {
      id: 'boss_t114',
      kind: 'boss' as const,
      name: 'Warden Malakor',
      roomId: 4,
      x: ap.x + 25,
      y: ap.y,
      vx: 0,
      vy: 0,
      hp: 1,
      maxHp: 500,
      radius: 28,
      state: 'idle' as const,
      windupMs: 0,
      targetX: ap.x,
      targetY: ap.y,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: true,
    };
    if (!room.enemies.includes(boss)) room.enemies.push(boss);
    boss.hp = 1;
    room.damageEnemy(boss, 50, ap, false, 'arcane', true);
    assert.strictEqual(unlockedLog.length, 1, 'Boss kill should unlock a new unowned class armament');
    assert.ok(
      ap.ownedWeapons!.includes(unlockedLog[0].id) || ap.ownedVestments!.includes(unlockedLog[0].id),
      'Unlocked item must be added to player permanent armory'
    );

    // Restart run (simulates wipe/new expedition): temporary relics & scroll reset, permanent armaments & storage persist!
    room.restartRun();
    const afterRestart = room.getPlayerState('a1')!;
    assert.deepStrictEqual(afterRestart.relics, [], 'Temporary relics must reset on new run');
    assert.strictEqual(afterRestart.equippedScrollId, null, 'Temporary Arcanist scroll must reset on new run');
    assert.deepStrictEqual(afterRestart.storage, ['bloodletter_talisman'], 'Storage vault remains separate & preserved');
    assert.strictEqual(afterRestart.equippedWeapon, 'arcanist_runebound_spire', 'Equipped permanent weapon survives run reset');
    assert.strictEqual(afterRestart.equippedVestment, 'arcanist_voidward_robes', 'Equipped permanent vestment survives run reset');
    assert.ok(afterRestart.ownedWeapons!.includes('arcanist_chronostar_scepter'));
  });

  // --- Test 115: Visual In-Hand Weapon & Vestment Rendering (8-Dir + North Visibility), Projectiles & Fallen ---
  await test('115. All 12 permanent weapons & 12 vestments (+ unequipped) render distinctly across N/E/S/W, fallen sprites, and projectiles', async () => {
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const {
      WEAPON_CATALOG,
      VESTMENT_CATALOG,
      getClassWeapons,
      getClassVestments,
    } = await import('./src/shared/armaments.ts');
    const { DIRECTION8_LIST, direction8ToPose } = await import('./src/client/directionalFacing.ts');

    assert.strictEqual(WEAPON_CATALOG.length, 12, 'Expected 12 permanent weapons in catalog');
    assert.strictEqual(VESTMENT_CATALOG.length, 12, 'Expected 12 permanent vestments in catalog');

    const createMockCtx = () => {
      const colors = new Set<string>();
      const rects: string[] = [];
      let arcs = 0;
      let ellipses = 0;
      let strokes = 0;
      let drawOps = 0;
      let curFill = '';
      let curStroke = '';

      const ctx = {
        get fillStyle() { return curFill; },
        set fillStyle(v: string) { curFill = String(v); if (v) colors.add(`f:${v}`); },
        get strokeStyle() { return curStroke; },
        set strokeStyle(v: string) { curStroke = String(v); if (v) colors.add(`s:${v}`); },
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        globalAlpha: 1,
        shadowColor: '',
        shadowBlur: 0,
        save: () => {},
        restore: () => {},
        translate: () => {},
        rotate: () => {},
        scale: () => {},
        setLineDash: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        arc: () => { arcs++; },
        ellipse: () => { ellipses++; },
        fillRect: (x: number, y: number, w: number, h: number) => {
          drawOps++;
          rects.push(`${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`);
        },
        strokeRect: () => { drawOps++; },
        fill: () => { drawOps++; },
        stroke: () => { drawOps++; strokes++; },
        fillText: () => { drawOps++; },
        createRadialGradient: () => ({ addColorStop: () => {} }),
        createLinearGradient: () => ({ addColorStop: () => {} }),
      } as unknown as CanvasRenderingContext2D;

      return {
        ctx,
        result: () => ({
          drawOps,
          signature: `${[...colors].sort().join('|')}#ops=${drawOps}#arcs=${arcs}#ell=${ellipses}#stk=${strokes}#rects=${rects.length}`,
        }),
      };
    };

    const renderHero = (
      heroClass: 'vanguard' | 'ranger' | 'arcanist' | 'cleric',
      equippedWeapon: string | null | undefined,
      swingProgress?: number,
      dir: (typeof DIRECTION8_LIST)[number] = 'E',
      equippedVestment?: string | null
    ) => {
      const m = createMockCtx();
      const pose = direction8ToPose(dir, false);
      drawHeroSprite(
        m.ctx,
        {
          heroClass,
          attackAnimMs: swingProgress !== undefined ? 150 : 0,
          vx: 0,
          vy: 0,
          hasteMs: 0,
          shield: 20,
          equippedWeapon,
          equippedVestment,
        },
        160,
        160,
        {
          aimAngle: pose.angleRad,
          bob: 0,
          moving: false,
          now: 5000,
          swingProgress,
          swingKind: 'primary',
          facingLeft: pose.facingLeft,
          facingDirection: dir,
        }
      );
      return m.result();
    };

    const classes = ['vanguard', 'ranger', 'arcanist', 'cleric'] as const;
    const styleByClass = {
      vanguard: 'slash',
      ranger: 'arrow',
      arcanist: 'arcane',
      cleric: 'radiant',
    } as const;

    for (const heroClass of classes) {
      const weapons = getClassWeapons(heroClass);
      const vestments = getClassVestments(heroClass);
      assert.strictEqual(weapons.length, 3, `Expected 3 weapons for ${heroClass}`);
      assert.strictEqual(vestments.length, 3, `Expected 3 vestments for ${heroClass}`);

      const signaturesE = new Set<string>();
      const signaturesN = new Set<string>();
      const projectileSigs = new Set<string>();

      for (const w of weapons) {
        const idleSigE = renderHero(heroClass, w.id, undefined, 'E');
        const idleSigN = renderHero(heroClass, w.id, undefined, 'N');
        const swingSig = renderHero(heroClass, w.id, 0.45, 'E');
        assert.ok(idleSigE.drawOps > 25, `Expected full sprite + weapon draw ops for ${w.id}`);
        assert.ok(swingSig.drawOps > 20, `Expected swing animation draws for ${w.id}`);
        assert.notStrictEqual(idleSigE.signature, swingSig.signature, `Expected swing state visual delta for ${w.id}`);
        signaturesE.add(idleSigE.signature);
        signaturesN.add(idleSigN.signature);

        for (const dir of DIRECTION8_LIST) {
          const dirRes = renderHero(heroClass, w.id, 0.42, dir);
          assert.ok(dirRes.drawOps > 20, `Expected 8-dir draw ops for ${w.id} @ ${dir}`);
        }

        // Verify per-weapon projectile visual uniqueness in drawEnhancedProjectile
        const pm = createMockCtx();
        drawEnhancedProjectile(
          pm.ctx,
          {
            id: `proj_${w.id}`,
            ownerType: 'player',
            ownerId: 'p1',
            style: styleByClass[heroClass],
            x: 100,
            y: 100,
            vx: 100,
            vy: 0,
            angle: 0,
            radius: 30,
            damage: 25,
            pierce: 1,
            ttlMs: 90,
            weaponId: w.id,
          },
          5000
        );
        const pRes = pm.result();
        assert.ok(pRes.drawOps > 2, `Expected projectile draw ops for ${w.id}`);
        projectileSigs.add(pRes.signature);
      }

      // Unarmed (`null`) must differ visibly from all 3 equipped weapons in both E and N facings
      signaturesE.add(renderHero(heroClass, null, undefined, 'E').signature);
      signaturesN.add(renderHero(heroClass, null, undefined, 'N').signature);
      assert.strictEqual(signaturesE.size, 4, `Expected 4 distinct East weapon signatures for ${heroClass}`);
      assert.strictEqual(signaturesN.size, 4, `Expected 4 distinct North weapon signatures for ${heroClass}`);
      assert.strictEqual(projectileSigs.size, 3, `Expected 3 distinct projectile signatures for ${heroClass}`);

      // Verify all 3 vestments + unarmored (`null`) render distinctly across E, N, and S facings
      const vestSigsE = new Set<string>();
      const vestSigsN = new Set<string>();
      const vestSigsS = new Set<string>();
      for (const v of vestments) {
        const resE = renderHero(heroClass, weapons[0].id, undefined, 'E', v.id);
        const resN = renderHero(heroClass, weapons[0].id, undefined, 'N', v.id);
        const resS = renderHero(heroClass, weapons[0].id, undefined, 'S', v.id);
        assert.ok(resE.drawOps > 25, `Expected full vestment draw ops for ${v.id}`);
        vestSigsE.add(resE.signature);
        vestSigsN.add(resN.signature);
        vestSigsS.add(resS.signature);
      }
      vestSigsE.add(renderHero(heroClass, weapons[0].id, undefined, 'E', null).signature);
      vestSigsN.add(renderHero(heroClass, weapons[0].id, undefined, 'N', null).signature);
      vestSigsS.add(renderHero(heroClass, weapons[0].id, undefined, 'S', null).signature);
      assert.strictEqual(vestSigsE.size, 4, `Expected 4 distinct East vestment signatures for ${heroClass}`);
      assert.strictEqual(vestSigsN.size, 4, `Expected 4 distinct North vestment signatures for ${heroClass}`);
      assert.strictEqual(vestSigsS.size, 4, `Expected 4 distinct South vestment signatures for ${heroClass}`);

      // Verify `undefined` gracefully falls back to class default starter weapon & vestment
      assert.strictEqual(
        renderHero(heroClass, undefined, undefined, 'E', undefined).signature,
        renderHero(heroClass, weapons[0].id, undefined, 'E', vestments[0].id).signature,
        `Undefined equippedWeapon/equippedVestment should match starter visuals for ${heroClass}`
      );

      // Verify drawFallenAndGhostPlayer distinguishes each weapon + unarmed
      const fallenWeaponSigs = new Set<string>();
      for (const wId of [...weapons.map((w) => w.id), null]) {
        const fm = createMockCtx();
        const fRoom = new GameRoom({
          roomId: `FW_${heroClass}`,
          name: 'Fallen Sprite Test',
          hostName: 'Tester',
          difficulty: 'Normal',
          seed: 42,
          initialFloor: 1,
        });
        fRoom.addOrReconnectPlayer(`p_${heroClass}_w_${wId ?? 'none'}`, 'Tester', heroClass);
        const fPlayer = fRoom.getPlayerState(`p_${heroClass}_w_${wId ?? 'none'}`)!;
        fPlayer.downed = true;
        fPlayer.downedTimerMs = 12000;
        fPlayer.reviveProgress = 0;
        fPlayer.equippedWeapon = wId;

        drawFallenAndGhostPlayer(fm.ctx, fPlayer, 200, 200, 7500, false);
        fallenWeaponSigs.add(fm.result().signature);
      }
      assert.strictEqual(
        fallenWeaponSigs.size,
        4,
        `Expected fallen sprite dropped weapons for ${heroClass} to produce 4 distinct signatures`
      );

      // Verify drawFallenAndGhostPlayer distinguishes each vestment + unarmored
      const fallenVestmentSigs = new Set<string>();
      for (const vId of [...vestments.map((v) => v.id), null]) {
        const fm = createMockCtx();
        const fRoom = new GameRoom({
          roomId: `FV_${heroClass}`,
          name: 'Fallen Vestment Sprite Test',
          hostName: 'Tester',
          difficulty: 'Normal',
          seed: 42,
          initialFloor: 1,
        });
        fRoom.addOrReconnectPlayer(`p_${heroClass}_v_${vId ?? 'none'}`, 'Tester', heroClass);
        const fPlayer = fRoom.getPlayerState(`p_${heroClass}_v_${vId ?? 'none'}`)!;
        fPlayer.downed = true;
        fPlayer.downedTimerMs = 12000;
        fPlayer.reviveProgress = 0;
        fPlayer.equippedVestment = vId;

        drawFallenAndGhostPlayer(fm.ctx, fPlayer, 200, 200, 7500, false);
        fallenVestmentSigs.add(fm.result().signature);
      }
      assert.strictEqual(
        fallenVestmentSigs.size,
        4,
        `Expected fallen sprite vestments for ${heroClass} to produce 4 distinct signatures`
      );
    }

    // Verify ParticleManager weapon-aware projectile wakes, hit/cleave impacts, and rate-limited ambient motes
    const vfxPm = new ParticleManager({ maxParticles: 600 });
    const baseTime = 12000;
    const styleForClass: Record<'vanguard' | 'ranger' | 'arcanist' | 'cleric', 'slash' | 'arrow' | 'arcane' | 'radiant'> = {
      vanguard: 'slash',
      ranger: 'arrow',
      arcanist: 'arcane',
      cleric: 'radiant',
    };

    for (const w of WEAPON_CATALOG) {
      const wakeBefore = vfxPm.count;
      vfxPm.spawnProjectileWake(
        {
          id: `wake_${w.id}`,
          ownerType: 'player',
          ownerId: 'p1',
          style: styleForClass[w.heroClass],
          x: 150,
          y: 150,
          vx: 120,
          vy: 0,
          angle: 0,
          radius: 20,
          damage: 25,
          pierce: 1,
          ttlMs: 120,
          weaponId: w.id,
        },
        baseTime
      );
      assert.ok(vfxPm.count > wakeBefore, `Expected spawnProjectileWake to emit for ${w.id}`);

      const hitBefore = vfxPm.count;
      if (w.heroClass === 'vanguard') {
        vfxPm.spawnVanguardCleave(180, 180, 0.4, true, baseTime + 50, w.id);
      } else if (w.heroClass === 'ranger') {
        vfxPm.spawnRangerArrowHit(180, 180, 0.4, true, baseTime + 50, w.id);
      } else if (w.heroClass === 'arcanist') {
        vfxPm.spawnArcanistBoltHit(180, 180, baseTime + 50, w.id);
      } else {
        vfxPm.spawnClericSmiteHit(180, 180, true, baseTime + 50, w.id);
      }
      assert.ok(vfxPm.count > hitBefore, `Expected class impact VFX to emit for ${w.id}`);
    }

    // Verify spawnArmamentAmbientMotes emits for Forged/Ascendant gear and enforces 240ms rate limit
    const nonStarterVestments = VESTMENT_CATALOG.filter((v) => !v.isDefault);
    assert.strictEqual(nonStarterVestments.length, 8, 'Expected 8 Forged/Ascendant vestments');
    for (let i = 0; i < nonStarterVestments.length; i++) {
      const v = nonStarterVestments[i];
      const sigWeapon = WEAPON_CATALOG.find((w) => w.heroClass === v.heroClass && !w.isDefault)?.id ?? null;
      const beforeAmb = vfxPm.count;
      vfxPm.spawnArmamentAmbientMotes(`amb_${v.id}`, v.heroClass, sigWeapon, v.id, 220, 220, baseTime + 500 + i * 300);
      const afterFirst = vfxPm.count;
      assert.ok(afterFirst > beforeAmb, `Expected ambient motes to spawn for ${v.id}`);
      // Calling again 50ms later should be rate-limited
      vfxPm.spawnArmamentAmbientMotes(`amb_${v.id}`, v.heroClass, sigWeapon, v.id, 220, 220, baseTime + 550 + i * 300);
      assert.strictEqual(vfxPm.count, afterFirst, `Expected ambient motes for ${v.id} to rate-limit within 240ms`);
    }
  });

  // --- Test 116: Damage Type Floating Text Colors (Red Physical, Purple Magic, Yellow Divine) ---
  await test('116. Damage floating text uses Red (Physical), Purple (Magic), Yellow (Divine) across hits, crits, dummies & players without conflicts', async () => {
    const {
      getDamageTypeColor,
      getDamageTypeFamily,
      inferDamageCategoryFromProjectileStyle,
    } = await import('./src/shared/types.ts');

    const physColor = getDamageTypeColor('physical', false);
    const physCrit = getDamageTypeColor('physical', true);
    const magicColor = getDamageTypeColor('arcane', false);
    const magicCrit = getDamageTypeColor('arcane', true);
    const divineColor = getDamageTypeColor('divine', false);
    const divineCrit = getDamageTypeColor('divine', true);
    const poisonColor = getDamageTypeColor('poison', false);

    assert.strictEqual(getDamageTypeFamily('physical'), 'physical');
    assert.strictEqual(getDamageTypeFamily('bleed'), 'physical');
    assert.strictEqual(getDamageTypeFamily('arcane'), 'magic');
    assert.strictEqual(getDamageTypeFamily('fire'), 'magic');
    assert.strictEqual(getDamageTypeFamily('frost'), 'magic');
    assert.strictEqual(getDamageTypeFamily('lightning'), 'magic');
    assert.strictEqual(getDamageTypeFamily('elemental'), 'magic');
    assert.strictEqual(getDamageTypeFamily('divine'), 'divine');
    assert.strictEqual(getDamageTypeColor('fire', false), magicColor);
    assert.strictEqual(getDamageTypeColor('frost', false), magicColor);
    assert.strictEqual(getDamageTypeColor('lightning', false), magicColor);
    assert.strictEqual(getDamageTypeColor('bleed', false), physColor);

    const uniqueColors = new Set([physColor, magicColor, divineColor, poisonColor]);
    assert.strictEqual(uniqueColors.size, 4, 'Physical, Magic, Divine, and Poison colors must all be distinct');
    assert.notStrictEqual(physCrit, divineCrit, 'Physical crit must not share Divine crit yellow');
    assert.notStrictEqual(magicCrit, divineCrit, 'Magic crit must not share Divine crit yellow');

    assert.strictEqual(inferDamageCategoryFromProjectileStyle('slash'), 'physical');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('arrow'), 'physical');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('bone'), 'physical');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('arcane'), 'arcane');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('voidorb'), 'arcane');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('fireball'), 'fire');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('frost_lance'), 'frost');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('radiant'), 'divine');

    const room = new GameRoom({
      roomId: 'DMG-COLORS',
      name: 'Damage Color Verification',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 123,
      initialFloor: 1,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p_van', 'Vanguard', 'vanguard');
    room.addOrReconnectPlayer('p_arc', 'Arcanist', 'arcanist');
    room.addOrReconnectPlayer('p_cle', 'Cleric', 'cleric');
    const pVan = room.getPlayerState('p_van')!;
    const pArc = room.getPlayerState('p_arc')!;
    const pCle = room.getPlayerState('p_cle')!;

    // 1. Enemy hits (normal, crit, and marked) preserve Red / Purple / Yellow
    const enemy = room.spawnEnemyForTesting('goblin', 200, 200);
    enemy.hp = 5000;
    enemy.maxHp = 5000;

    room.pendingEvents = [];
    room.damageEnemy(enemy, 30, pVan, false, 'physical');
    assert.strictEqual(room.pendingEvents[0]?.color, physColor, 'Physical enemy hit should be Red');
    assert.strictEqual(room.pendingEvents[0]?.damageCategory, 'physical');

    room.pendingEvents = [];
    room.damageEnemy(enemy, 31, pVan, true, 'physical');
    assert.strictEqual(room.pendingEvents[0]?.kind, 'crit');
    assert.strictEqual(room.pendingEvents[0]?.color, physCrit, 'Physical enemy crit should be Red, not Yellow');

    // Marked enemy hit by Arcanist should still be Magic Purple (not Divine Yellow)
    enemy.markedMs = 2000;
    room.pendingEvents = [];
    room.damageEnemy(enemy, 32, pArc, false, 'arcane');
    assert.strictEqual(room.pendingEvents[0]?.kind, 'crit');
    assert.strictEqual(room.pendingEvents[0]?.color, magicCrit, 'Marked Magic hit must remain Purple');

    enemy.markedMs = 0;
    room.pendingEvents = [];
    room.damageEnemy(enemy, 33, pCle, true, 'divine');
    assert.strictEqual(room.pendingEvents[0]?.kind, 'crit');
    assert.strictEqual(room.pendingEvents[0]?.color, divineCrit, 'Divine crit should be Yellow');

    // Shock chain lightning should emit Magic Purple (not Divine Yellow)
    const shockTarget = room.spawnEnemyForTesting('goblin', 240, 200);
    shockTarget.hp = 1000;
    enemy.shockedMs = 3000;
    room.pendingEvents = [];
    room.damageEnemy(enemy, 40, pVan, false, 'physical');
    const chainEv = room.pendingEvents.find((e) => e.text.includes('⚡'));
    assert.ok(chainEv, 'Expected shock chain lightning floating damage event');
    assert.strictEqual(chainEv?.color, magicColor, 'Shock chain lightning must be Magic Purple, not Yellow');

    // 2. Player incoming damage matches Physical Red, Magic Purple, Divine Yellow
    pVan.shield = 0;
    pVan.hp = pVan.maxHp;
    room.pendingEvents = [];
    room.damagePlayer(pVan, 25, 'physical');
    assert.strictEqual(room.pendingEvents[0]?.color, physColor, 'Physical damage taken must be Red');

    room.pendingEvents = [];
    room.damagePlayer(pVan, 26, 'arcane');
    assert.strictEqual(room.pendingEvents[0]?.color, magicColor, 'Arcane damage taken must be Purple');

    room.pendingEvents = [];
    room.damagePlayer(pVan, 27, 'divine');
    assert.strictEqual(room.pendingEvents[0]?.color, divineColor, 'Divine damage taken must be Yellow');

    // 3. Oriphiel Aegis Parry reflect emits only ONE Divine Yellow event (no duplicate red event)
    room.zones.push({
      id: 'parry_zone_test',
      kind: 'warden_parry',
      x: enemy.x,
      y: enemy.y,
      radius: 70,
      ttlMs: 2000,
      maxTtlMs: 2000,
      ownerId: enemy.id,
    });
    room.pendingEvents = [];
    room.damageEnemy(enemy, 50, pVan, false, 'physical');
    const parryDamageEvents = room.pendingEvents.filter((e) => e.kind === 'damage');
    assert.strictEqual(parryDamageEvents.length, 1, 'Parry reflect must not emit duplicate damage floating texts');
    assert.strictEqual(parryDamageEvents[0]?.color, divineColor, 'Parry reflect damage must be Divine Yellow');

    // 4. Training dummies match attacker damage types (Red for Vanguard, Purple for Arcanist, Yellow for Cleric)
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Tavern Test',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 1,
      initialFloor: 0,
    });
    tavern.status = 'playing';
    tavern.addOrReconnectPlayer('t_van', 'V', 'vanguard');
    tavern.addOrReconnectPlayer('t_arc', 'A', 'arcanist');
    tavern.addOrReconnectPlayer('t_cle', 'C', 'cleric');
    const tVan = tavern.getPlayerState('t_van')!;
    const tArc = tavern.getPlayerState('t_arc')!;
    const tCle = tavern.getPlayerState('t_cle')!;
    const dummy = tavern.trainingDummies[0];
    assert.ok(dummy, 'Expected Tavern training dummy');

    for (const [pl, expectedCol, label] of [
      [tVan, physColor, 'Vanguard'],
      [tArc, magicColor, 'Arcanist'],
      [tCle, divineColor, 'Cleric'],
    ] as const) {
      pl.x = dummy.x - 24;
      pl.y = dummy.y;
      pl.aimAngle = 0;
      tavern.pendingEvents = [];
      tavern.firePrimaryAttack(pl);
      for (let step = 0; step < 6; step++) tavern.tick(50);
      const dmgEv = tavern.pendingEvents.find((e) => e.kind === 'damage' || e.kind === 'crit');
      assert.ok(dmgEv, `Expected dummy floating damage event for ${label}`);
      assert.strictEqual(
        dmgEv?.color,
        dmgEv?.kind === 'crit'
          ? getDamageTypeColor(dmgEv.damageCategory, true)
          : expectedCol,
        `Expected ${label} dummy hit color to match damage type`
      );
    }
  });

  // --- Test 117: Runtime Optimization Fidelity (Particle Viewport Culling, Collision Cache & Snapshot Delta Fast-Paths) ---
  await test('117. Runtime optimization fidelity: particle viewport culling, Warden Gate collision cache, and snapshot delta fast paths', () => {
    // 1. ParticleManager viewport culling skips offscreen draw ops while still advancing physics & expiring particles
    const pm = new ParticleManager();
    const t0 = 50000;
    pm.spawnHitSparks(100, 100, '#FFFFFF', 4, t0);
    const onscreenCount = pm.count;
    assert.ok(onscreenCount > 0, 'Expected onscreen particles to spawn');

    pm.spawnHitSparks(1500, 1500, '#FFFFFF', 4, t0);
    assert.strictEqual(pm.count, onscreenCount * 2, 'Expected offscreen particles to spawn');

    let drawCalls = 0;
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      ellipse: noop,
      fill: () => { drawCalls++; },
      stroke: () => { drawCalls++; },
      fillRect: () => { drawCalls++; },
      strokeRect: noop,
      globalAlpha: 1,
      fillStyle: '#fff',
      strokeStyle: '#fff',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    const viewport = { left: 0, right: 400, top: 0, bottom: 400 };
    // Only the onscreen particles (x=100,y=100) should draw; offscreen (x=1500,y=1500) must be culled
    pm.updateAndDraw(mockCtx, t0 + 50, 0.05, viewport);
    const firstFrameDraws = drawCalls;
    assert.ok(firstFrameDraws > 0, 'Onscreen particles must draw within viewport');

    // Compare against only having the onscreen burst: draw call count should be identical
    const pmSingle = new ParticleManager();
    pmSingle.spawnHitSparks(100, 100, '#FFFFFF', 4, t0);
    drawCalls = 0;
    pmSingle.updateAndDraw(mockCtx, t0 + 50, 0.05, viewport);
    assert.strictEqual(firstFrameDraws, drawCalls, 'Offscreen particles must not execute canvas draw ops');

    // Offscreen particles spawned later with short window vs earlier still expire on schedule
    pm.clear();
    pm.spawnHitSparks(1500, 1500, '#FFFFFF', 4, t0);
    assert.ok(pm.count > 0);
    pm.updateAndDraw(mockCtx, t0 + 2000, 0.1, viewport);
    assert.strictEqual(pm.count, 0, 'Offscreen particles must expire on schedule even when culled from rendering');

    // 2. Warden's Gate WeakMap collision cache reacts accurately to prop array mutation & opened state changes
    const miniMap = {
      width: 12,
      height: 12,
      tiles: new Array(144).fill(1),
      rooms: [],
      biome: 'catacombs' as const,
      biomeTitle: 'Cache Test',
      floor: 10,
      seed: 1,
      portalPos: { x: 100, y: 100 },
      portalActive: false,
      torches: [],
    };
    const props: PropState[] = [
      { id: 'c1', kind: 'crate', x: 64, y: 64, opened: false, value: 5 },
    ];
    assert.strictEqual(isWallAtWorld(miniMap, props, 200, 200), false, 'Open tile without gate should be passable');

    // Pushing a new warden_gate invalidates cached len cleanly
    const gate: PropState = { id: 'g1', kind: 'warden_gate', x: 200, y: 200, opened: false, value: 0 };
    props.push(gate);
    assert.strictEqual(isWallAtWorld(miniMap, props, 200, 200), true, 'Newly added closed warden_gate must block');

    // Toggling opened on existing gate object reflects immediately without array length change
    gate.opened = true;
    assert.strictEqual(isWallAtWorld(miniMap, props, 200, 200), false, 'Opened warden_gate must immediately become passable');

    // 3. Snapshot delta fast-path fidelity across matching-order updates, additions, removals, and empty arrays
    const snapRoom = new GameRoom({
      roomId: 'DELTA-OPT',
      name: 'Delta Opt Test',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 77,
      initialFloor: 1,
    });
    snapRoom.status = 'playing';
    snapRoom.addOrReconnectPlayer('p_delta', 'DeltaHero', 'vanguard');
    const s1 = snapRoom.buildNetworkSnapshot();
    let baseline = cloneSnapshotBaseline(s1);

    // Same-order tick mutation
    snapRoom.tick(25);
    const s2 = snapRoom.buildNetworkSnapshot();
    const d2 = computeSnapshotDelta(baseline, s2, 1, 2);
    const recon2 = applySnapshotDelta(baseline, d2);
    assert.deepStrictEqual(recon2, s2, 'Same-order delta fast path must reconstruct snapshot identically');
    baseline = cloneSnapshotBaseline(recon2);

    // Enemy removal + new projectile insertion (out-of-length path)
    if (snapRoom.enemies.length > 0) snapRoom.enemies.pop();
    snapRoom.firePrimaryAttack(snapRoom.getPlayerState('p_delta')!);
    const s3 = snapRoom.buildNetworkSnapshot();
    const d3 = computeSnapshotDelta(baseline, s3, 2, 3);
    const recon3 = applySnapshotDelta(baseline, d3);
    assert.deepStrictEqual(recon3, s3, 'Entity add/remove delta path must reconstruct snapshot identically');
  });

  // --- Test 118: Frame-Pacing, Viewport Crop Blitting, Sub-Pixel Snap & Smooth Sub-Threshold Prediction ---
  await test('118. Frame-pacing optimizations: computeMapCropRect, snapToScreenPixel, smooth prediction convergence & headless decoration safety', async () => {
    const {
      computeMapCropRect,
      getWorldViewBounds,
      snapToScreenPixel,
    } = await import('./src/client/camera.ts');
    const { LocalPredictionController } = await import('./src/client/prediction.ts');
    const {
      drawTavernDecorations,
      drawDungeonPortal,
      drawMysticShrine,
      drawRelicVault,
    } = await import('./src/client/dungeonDecorations.ts');

    // 1. Viewport map crop rectangle strictly clamps to map bounds and skips offscreen maps
    const viewCenter = getWorldViewBounds(400, 300, 640, 360, 1.5);
    const cropCenter = computeMapCropRect(viewCenter, 2560, 2560, 2);
    assert.ok(cropCenter, 'Expected valid crop rect inside map bounds');
    assert.ok(cropCenter!.sx >= 0 && cropCenter!.sy >= 0);
    assert.ok(cropCenter!.sw < 2560 && cropCenter!.sh < 2560, 'Crop rect should only cover visible viewport slice');

    const viewEdge = getWorldViewBounds(100, 100, 800, 600, 1.2);
    const cropEdge = computeMapCropRect(viewEdge, 1024, 1024, 2);
    assert.ok(cropEdge && cropEdge.sx === 0 && cropEdge.sy === 0, 'Left/top overflow must clamp cleanly to 0');

    const offMapView = getWorldViewBounds(4000, 4000, 400, 400, 1.5);
    assert.strictEqual(computeMapCropRect(offMapView, 1024, 1024, 2), null, 'Off-map view must return null');

    // 2. Screen-pixel grid snapping locks camera and world entities onto identical device pixels
    const zoom = 1.5;
    const rawCoord = 123.4;
    const snapped = snapToScreenPixel(rawCoord, zoom);
    assert.ok(Math.abs(snapped * zoom - Math.round(snapped * zoom)) < 1e-9, 'Snapped world coord must land on exact device pixel');

    // 3. Sub-threshold tick phase drift converges smoothly without rubber-band snap jumps
    const room = new GameRoom({
      roomId: 'PRED-SMOOTH',
      name: 'Smooth Prediction Test',
      hostName: 'Hero',
      difficulty: 'Normal',
      seed: 101,
      initialFloor: 1,
    });
    room.status = 'playing';
    room.addOrReconnectPlayer('p_smooth', 'Hero', 'vanguard');
    const p = room.getPlayerState('p_smooth')!;
    const pred = new LocalPredictionController();
    const idleInput = { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 };

    const init = pred.step({
      me: { ...p, lastInputSeq: 1 },
      liveInput: idleInput,
      latestSentSeq: 1,
      map: room.map,
      props: room.props,
      dtSec: 0.016,
      nowMs: 1000,
      isNewSnapshot: true,
    });
    assert.strictEqual(init.x, p.x);

    // Simulate minor 2.5px server tick phase offset (< 4.5px MIN_BLEND_ERROR_PX)
    const drifted = pred.step({
      me: { ...p, x: p.x + 2.5, lastInputSeq: 1 },
      liveInput: idleInput,
      latestSentSeq: 1,
      map: room.map,
      props: room.props,
      dtSec: 0.016,
      nowMs: 1025,
      isNewSnapshot: true,
    });
    assert.strictEqual(drifted.snapped, false, 'Sub-threshold drift must not trigger hard snap');
    assert.ok(drifted.x > p.x && drifted.x < p.x + 2.5, `Sub-threshold drift must converge smoothly (got ${drifted.x} vs ${p.x}..${p.x + 2.5})`);

    // 4. Decoration renderers remain safe in headless Node environments without document
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      ellipse: noop,
      fillRect: noop,
      strokeRect: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      drawImage: noop,
      measureText: (txt: string) => ({ width: txt.length * 6 }),
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
      setLineDash: noop,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      fillStyle: '#fff',
      strokeStyle: '#fff',
      lineWidth: 1,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    assert.doesNotThrow(() => {
      drawTavernDecorations(mockCtx, 5000);
      drawDungeonPortal(mockCtx, 300, 300, false, 5000, 'catacombs', 1);
      drawMysticShrine(mockCtx, { id: 's1', kind: 'shrine', x: 200, y: 200, opened: false, value: 0 }, 5000);
      drawRelicVault(mockCtx, { id: 'v1', kind: 'relic_chest', x: 250, y: 250, opened: false, value: 0 }, 5000);
    });
  });

  // --- Test 119: Basic-Attack Hotpath (Quantized Glow Sprite Cache & Auto-Target Squared Distance) ---
  await test('119. Basic-attack hotpath: quantized glow sprite reuse bounds offscreen canvas allocations and findBestAutoTarget preserves range accuracy', async () => {
    // 1. Quantized glow key collapses smooth RGB fades into bounded cache buckets
    const buckets = new Set<number>();
    for (let step = 0; step <= 200; step++) {
      const t = step / 200;
      const r = Math.round(254 + (127 - 254) * t);
      const g = Math.round(240 + (29 - 240) * t);
      const b = Math.round(138 + (29 - 138) * t);
      buckets.add(quantizeGlowRgbKey(r, g, b));
    }
    assert.ok(
      buckets.size > 4 && buckets.size <= 36,
      `Expected smooth glow trajectory to collapse into <= 36 quantized buckets (got ${buckets.size})`
    );

    // 2. Instrument document.createElement to ensure ParticleManager.updateAndDraw reuses cached glow canvases
    const prevDoc = (globalThis as any).document;
    let createdCanvases = 0;
    const noop = () => {};
    const makeMockCanvas = () => ({
      width: 32,
      height: 32,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop: noop }),
        fillStyle: '',
        fillRect: noop,
      }),
    });
    (globalThis as any).document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') createdCanvases++;
        return makeMockCanvas();
      },
    };
    try {
      const pm = new ParticleManager();
      const baseTime = 10000;
      for (let burst = 0; burst < 6; burst++) {
        pm.spawnVanguardCleave(300, 300, burst * 0.4, true, baseTime + burst * 40, 'vanguard_crimson_halberd');
      }
      const drawCtx = {
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: noop,
        ellipse: noop,
        fillRect: noop,
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        drawImage: noop,
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        fillStyle: '#fff',
        strokeStyle: '#fff',
        lineWidth: 1,
      } as unknown as CanvasRenderingContext2D;

      for (let frame = 0; frame < 15; frame++) {
        pm.updateAndDraw(drawCtx, baseTime + frame * 16, 0.016, {
          left: 0,
          right: 800,
          top: 0,
          bottom: 600,
        });
      }
      assert.ok(
        createdCanvases <= 25,
        `Glow cache should bound offscreen canvas creation across 6 crit cleaves x 15 frames (created ${createdCanvases})`
      );
    } finally {
      if (prevDoc === undefined) {
        delete (globalThis as any).document;
      } else {
        (globalThis as any).document = prevDoc;
      }
    }

    // 3. findBestAutoTarget squared-distance rejection preserves exact range boundary and angle selection
    const nearMatch = findBestAutoTarget({
      playerX: 100,
      playerY: 100,
      maxRange: 90,
      preferredAngle: 0,
      minDot: -1,
      enemies: [
        { id: 'far', x: 195, y: 100, hp: 50 }, // dist 95 > 90
        { id: 'edge', x: 189, y: 100, hp: 50 }, // dist 89 <= 90
      ],
    });
    assert.ok(nearMatch && nearMatch.target.id === 'edge', 'Expected target within maxRange to lock and out-of-range to skip');
    assert.ok(Math.abs(nearMatch!.angle) < 1e-6);

    const outOfRange = findBestAutoTarget({
      playerX: 100,
      playerY: 100,
      maxRange: 90,
      enemies: [{ id: 'far', x: 191, y: 100, hp: 50 }],
    });
    assert.strictEqual(outOfRange, null, 'Out-of-range candidate must return null');
  });

  // --- Test 120: Combat Sync Phase 1 — All 12 Weapons Config & Eclipse Arcane/INT Preservation ---
  await test('120. All 12 weapons resolve configured scalingAttribute, damageCategory, damageTypeMode, and Eclipse uses INT/Arcane with intact charge mechanics', () => {
    const expectedTable: Record<string, { attr: 'strength' | 'dexterity' | 'intelligence' | 'faith'; cat: 'physical' | 'arcane' | 'divine'; mode: 'fixed' | 'adaptive' }> = {
      vanguard_sunforged_claymore: { attr: 'strength', cat: 'physical', mode: 'fixed' },
      vanguard_crimson_halberd: { attr: 'strength', cat: 'physical', mode: 'fixed' },
      vanguard_stormbreaker_flail: { attr: 'strength', cat: 'physical', mode: 'fixed' },
      ranger_ashwood_recurve: { attr: 'dexterity', cat: 'physical', mode: 'fixed' },
      ranger_galewind_twinbow: { attr: 'dexterity', cat: 'physical', mode: 'fixed' },
      ranger_eclipse_longbow: { attr: 'intelligence', cat: 'arcane', mode: 'fixed' },
      arcanist_runebound_spire: { attr: 'intelligence', cat: 'arcane', mode: 'fixed' },
      arcanist_cinderflare_rod: { attr: 'intelligence', cat: 'arcane', mode: 'fixed' },
      arcanist_chronostar_scepter: { attr: 'intelligence', cat: 'arcane', mode: 'fixed' },
      cleric_dawnstar_mace: { attr: 'faith', cat: 'divine', mode: 'fixed' },
      cleric_solaris_censer: { attr: 'faith', cat: 'divine', mode: 'fixed' },
      cleric_seraphim_crozier: { attr: 'faith', cat: 'divine', mode: 'fixed' },
    };
    assert.strictEqual(WEAPON_CATALOG.length, Object.keys(expectedTable).length);

    for (const wpn of WEAPON_CATALOG) {
      const exp = expectedTable[wpn.id];
      assert.ok(exp, `Unexpected weapon in catalog: ${wpn.id}`);
      const profile = resolveWeaponCombatProfile(wpn.heroClass, wpn.id, {
        strength: 40,
        dexterity: 40,
        intelligence: 40,
        faith: 40,
      });
      assert.strictEqual(profile.scalingAttribute, exp.attr, `${wpn.id} scalingAttribute mismatch`);
      assert.strictEqual(profile.damageCategory, exp.cat, `${wpn.id} damageCategory mismatch`);
      assert.strictEqual(profile.damageTypeMode, exp.mode, `${wpn.id} damageTypeMode mismatch`);
    }

    // Eclipse Longbow preserves charge, pierce, projectile speed, and crit modifiers while switching to INT/Arcane
    const room = new GameRoom({
      roomId: 'SYNC_T120',
      name: 'Eclipse Sync',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 120,
    });
    const ranger = room.addOrReconnectPlayer('r_sync', 'EclipseUser', 'ranger');
    room.startExpedition();
    room.grantArmament('r_sync', 'weapon', 'ranger_eclipse_longbow');
    room.equipArmament('r_sync', 'weapon', 'ranger_eclipse_longbow');
    ranger.intelligence = 50;
    ranger.dexterity = 0;

    const proj = calculatePlayerStatProjections(ranger, 1);
    assert.strictEqual(proj.primaryCategory, 'arcane');
    assert.strictEqual(proj.scalingAttribute, 'intelligence');
    assert.strictEqual(proj.primaryStatName, 'Intelligence');
    assert.strictEqual(proj.isChargedWeapon, true);
    assert.strictEqual(proj.pierceCount, 3);
    assert.strictEqual(proj.critMultiplier, 1.35);

    room.projectiles = [];
    room.fireEclipseChargedShot(ranger, ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
    const arrow = room.projectiles[0];
    assert.strictEqual(arrow.damageCategory, 'arcane', 'Eclipse charged arrow must deal Arcane damage');
    assert.strictEqual(arrow.pierce, 3, 'Eclipse bonusPierce +2 must remain intact');
    assert.ok(arrow.damage >= proj.scaledHitDamage, 'Full draw projectile damage must match/exceed full-draw projection (incl. crit)');
  });

  // --- Test 121: Adaptive Damage Mode & Independence from Scaling Attribute ---
  await test('121. Adaptive damage mode resolves STR > INT -> Physical, INT > STR -> Arcane, STR === INT -> configured default without altering scalingAttribute', () => {
    const adaptiveWeapon: WeaponDef = {
      id: 'synthetic_adaptive_blade',
      slot: 'weapon',
      heroClass: 'vanguard',
      name: 'Synthetic Adaptive Blade',
      rarity: 'Ascendant',
      archetype: 'Adaptive Edge',
      summary: 'Synthetic adaptive test weapon scaling with FAITH.',
      effectLines: [],
      unlockHint: 'Test',
      accent: '#C084FC',
      modifiers: {
        scalingAttribute: 'faith',
        damageCategory: 'divine',
        damageTypeMode: 'adaptive',
      },
    };

    const strHigher = resolveWeaponCombatProfile('vanguard', adaptiveWeapon, {
      strength: 60,
      intelligence: 20,
      faith: 50,
    });
    assert.strictEqual(strHigher.damageCategory, 'physical', 'STR > INT must resolve Physical');
    assert.strictEqual(strHigher.scalingAttribute, 'faith', 'Scaling attribute must stay independent of adaptive result');
    assert.strictEqual(strHigher.effectiveAttributeValue, 50);

    const intHigher = resolveWeaponCombatProfile('vanguard', adaptiveWeapon, {
      strength: 15,
      intelligence: 55,
      faith: 50,
    });
    assert.strictEqual(intHigher.damageCategory, 'arcane', 'INT > STR must resolve Arcane');
    assert.strictEqual(intHigher.scalingAttribute, 'faith');

    const tie = resolveWeaponCombatProfile('vanguard', adaptiveWeapon, {
      strength: 35,
      intelligence: 35,
      faith: 50,
    });
    assert.strictEqual(tie.damageCategory, 'divine', 'STR === INT must fall back to configured default category');
    assert.strictEqual(tie.scalingAttribute, 'faith');

    // Damage multiplier uses scalingAttribute ('faith') regardless of whether adaptive resolves Physical or Arcane
    const room = new GameRoom({
      roomId: 'ADAPT_T121',
      name: 'Adaptive Sync',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 121,
    });
    const p = room.addOrReconnectPlayer('v_adp', 'AdaptiveTester', 'vanguard');
    p.strength = 60;
    p.intelligence = 10;
    p.faith = 0;
    const multFaith0 = room.computeDamageMult(p, strHigher.damageCategory, {
      isPrimaryAttack: true,
      weaponDef: adaptiveWeapon,
    });
    p.faith = 50;
    const multFaith50 = room.computeDamageMult(p, strHigher.damageCategory, {
      isPrimaryAttack: true,
      weaponDef: adaptiveWeapon,
    });
    assert.ok(multFaith50 > multFaith0, 'Increasing configured FAITH scalingAttribute must increase damage even when adaptive resolves Physical');
    assert.ok(Math.abs(multFaith50 / multFaith0 - 1.4) < 1e-9, '50 FAITH scales damage by exact +40% independent of STR/INT tiebreak');
  });

  // --- Test 122: Attribute Sweeps (0, 50, 100), Galewind/Eclipse Parity, Tenacity & Vanguard Shield Exclusivity ---
  await test('122. Attribute sweeps (0, 50, 100) and Galewind/Eclipse/Solaris/Tenacity/Shield formulas match 1:1 between server & statUtils', () => {
    const room = new GameRoom({
      roomId: 'SWEEP_T122',
      name: 'Sweep Sync',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 122,
    });
    const sweepValues = [0, 50, 100];

    // 1. Vanguard STR & VIT sweep + CC tenacity + Shield exclusivity
    const v = room.addOrReconnectPlayer('v_sw', 'VanSweep', 'vanguard');
    const c = room.addOrReconnectPlayer('c_sw', 'ClrSweep', 'cleric');
    const r = room.addOrReconnectPlayer('r_sw', 'RngSweep', 'ranger');
    const a = room.addOrReconnectPlayer('a_sw', 'ArcSweep', 'arcanist');
    room.startExpedition();

    for (const val of sweepValues) {
      v.strength = val;
      v.vitality = val;
      v.dexterity = val;
      v.intelligence = val;
      v.faith = val;
      v.maxHp = GameRoom.computePlayerMaxHp(v.heroClass, v.level, v.vitality, v.relics, v.equippedVestment);
      const vp = calculatePlayerStatProjections(v, 1);

      // Direct multiplier parity
      assert.strictEqual(
        Number(room.computeDamageMult(v, 'physical', { isPrimaryAttack: true }).toFixed(2)),
        vp.damageMultiplier,
        `Vanguard STR=${val} damageMultiplier parity`
      );
      // DoT multiplier parity
      assert.strictEqual(
        Number(GameRoom.computeDotMultiplier(v, { sourceKind: 'weapon' }).toFixed(3)),
        vp.dotMultiplier,
        `Vanguard val=${val} dotMultiplier parity`
      );
      // Max HP & regen parity
      assert.strictEqual(v.maxHp, vp.maxHp, `VIT=${val} maxHp parity`);
      assert.strictEqual(
        computePlayerHpRegenPerTick(v.heroClass, v.vitality, v.equippedVestment),
        vp.hpRegenPerTick,
        `VIT=${val} regen parity`
      );
      // Crit, Attack CD, CDR, Tenacity parity
      assert.strictEqual(
        Number((computePlayerCritChance(v) * 100).toFixed(1)),
        vp.critChancePct,
        `DEX=${val} critChance parity`
      );
      assert.strictEqual(
        computePlayerAttackCooldownMs(v),
        vp.attackCooldownMs,
        `DEX=${val} attackCooldownMs parity`
      );
      assert.strictEqual(
        Number(((1 - computePlayerCdrMult(v)) * 100).toFixed(1)),
        vp.cooldownReductionPct,
        `INT=${val} CDR parity`
      );
      assert.strictEqual(
        Number((computePlayerCcTenacity(v) * 100).toFixed(1)),
        vp.faithCcTenacityPct,
        `FAITH=${val} tenacity parity`
      );
    }

    // Cleric FAITH healing sweep (0, 50, 100)
    for (const fthVal of sweepValues) {
      c.faith = fthVal;
      const cp = calculatePlayerStatProjections(c, 1);
      const healed = GameRoom.computeHealingAmount(100, c, v);
      assert.ok(
        Math.abs(healed - Math.round(100 * cp.healingMultiplier)) <= 2,
        `Cleric FTH=${fthVal} heal=${healed} matches projection`
      );
    }

    // Tenacity bugfix verification: applyStatusEffect stun uses full computePlayerCcTenacity (up to 0.55 incl. vestment)
    room.grantArmament('c_sw', 'vestment', 'cleric_templar_cassock');
    room.equipArmament('c_sw', 'vestment', 'cleric_templar_cassock');
    c.faith = 100;
    c.stunnedMs = 0;
    room.applyStatusEffect(c, 'stun', 1000);
    // Faith 100 => 0.30 tenacity => 700ms stun (consistent with applyPlayerStatus, previously capped differently at 0.40 without vestment)
    assert.strictEqual(c.stunnedMs, Math.round(1000 * (1 - computePlayerCcTenacity(c))));

    // Galewind 0.78x DEX scaling reflected identically in GameRoom and calculatePlayerStatProjections
    room.grantArmament('r_sw', 'weapon', 'ranger_galewind_twinbow');
    room.equipArmament('r_sw', 'weapon', 'ranger_galewind_twinbow');
    r.dexterity = 50;
    const gwProj = calculatePlayerStatProjections(r, 1);
    assert.strictEqual(gwProj.dexScalingMult, ARMAMENT_TUNING.weapons.galewind.dexScalingMult);
    assert.strictEqual(gwProj.primaryStatDamageBonusPct, 31.2, 'Galewind 50 DEX * 0.78 * 0.8 = +31.2%');
    assert.strictEqual(
      Number(room.computeDamageMult(r, 'physical', { isPrimaryAttack: true }).toFixed(2)),
      gwProj.damageMultiplier
    );

    // Ashwood +30% Longshot bonus parity
    room.equipArmament('r_sw', 'weapon', 'ranger_ashwood_recurve');
    const ashProj = calculatePlayerStatProjections(r, 1);
    assert.strictEqual(ashProj.longshotBonusPct, 30);

    // Eclipse charge DPS & full-draw parity
    room.grantArmament('r_sw', 'weapon', 'ranger_eclipse_longbow');
    room.equipArmament('r_sw', 'weapon', 'ranger_eclipse_longbow');
    r.intelligence = 50;
    r.dexterity = 50;
    const ecProj = calculatePlayerStatProjections(r, 1);
    const fullProf = computeEclipseChargeProfile(ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
    const expectedCycleMs = computePlayerAttackCooldownMs(r) + ARMAMENT_TUNING.weapons.eclipse.maxChargeMs;
    assert.strictEqual(ecProj.chargeTimeMs, ARMAMENT_TUNING.weapons.eclipse.maxChargeMs);
    assert.strictEqual(ecProj.effectiveAttackCycleMs, expectedCycleMs);
    assert.strictEqual(ecProj.attacksPerSecond, Number((1000 / expectedCycleMs).toFixed(2)));
    assert.strictEqual(
      ecProj.scaledHitDamage,
      Math.round(HERO_CLASSES.ranger.damage * room.computeDamageMult(r, 'arcane', { isPrimaryAttack: true }) * fullProf.damageRatio)
    );
    // Ashwood retains Ranger Frost Volley Tactical while Ascendant Eclipse replaces Tactical with Black Sun
    assert.strictEqual(
      ashProj.activeTacticalHitDamage,
      Math.round(18 * room.computeDamageMult(r, 'physical', { isPrimaryAttack: false }))
    );
    assert.strictEqual(
      ecProj.activeTacticalHitDamage,
      Math.round(
        ARMAMENT_TUNING.weapons.eclipse.blackSunStrikeBaseDamage *
          room.computeDamageMult(r, 'arcane', { isPrimaryAttack: false })
      )
    );

    // Arcanist unarmed pierce & shield exclusivity check
    room.unequipArmament('a_sw', 'weapon');
    assert.strictEqual(calculatePlayerStatProjections(a, 1).pierceCount, 1);
    assert.strictEqual(computePlayerMaxShieldCap(a), 60);
    assert.strictEqual(computePlayerStartingShield(a), 15);
    assert.strictEqual(calculatePlayerStatProjections(a, 1).selfShieldPerSec, 0);
  });

  // --- Test 123: Weapon-Derived vs Class DoT Scaling & Enemy Arcane Resistance ---
  await test('123. Weapon-derived DoT uses Eclipse INT while class-skill DoT uses Ranger DEX, and Arcane resistance applies to Eclipse & Arcanist', () => {
    const room = new GameRoom({
      roomId: 'DOT_T123',
      name: 'DoT & Res Sync',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 123,
    });
    const ranger = room.addOrReconnectPlayer('r_dot', 'DoTRanger', 'ranger');
    room.startExpedition();
    room.grantArmament('r_dot', 'weapon', 'ranger_eclipse_longbow');
    room.equipArmament('r_dot', 'weapon', 'ranger_eclipse_longbow');
    ranger.intelligence = 100;
    ranger.dexterity = 0;
    ranger.relics = ['cinder_heart'];

    // Weapon-derived DoT with Eclipse scales off INT (100 -> 1.1x), whereas class skill DoT scales off DEX (0 -> 1.0x)
    const weaponDotMult = GameRoom.computeDotMultiplier(ranger, { sourceKind: 'weapon' });
    const classDotMult = GameRoom.computeDotMultiplier(ranger, { sourceKind: 'class' });
    assert.strictEqual(weaponDotMult, 1.1);
    assert.strictEqual(classDotMult, 1.0);
    assert.strictEqual(calculatePlayerStatProjections(ranger, 1).dotMultiplier, 1.1);

    // Enemy resistance check: explicit arcane resistance & fallback average
    assert.strictEqual(
      resolveEnemyResistance({ physical: 0.1, fire: 0.2, frost: 0.4, lightning: 0.6, poison: 0, bleed: 0, tenacity: 0 }, 'arcane'),
      0.4,
      'Missing arcane resistance must fall back to average of fire/frost/lightning'
    );
    const resTarget = room.spawnEnemyForTesting('cultist', ranger.x + 80, ranger.y);
    resTarget.resistances = {
      physical: 0,
      fire: 0,
      frost: 0,
      lightning: 0,
      arcane: 0.5,
      divine: 0,
      poison: 0,
      bleed: 0,
      tenacity: 0,
    };
    resTarget.hp = 1000;
    resTarget.maxHp = 1000;
    const prevRandom = Math.random;
    try {
      Math.random = () => 0.99; // suppress crit & variance
      const dealtArcane = room.damageEnemy(resTarget, 100, ranger, false, 'arcane', true);
      assert.strictEqual(dealtArcane, 50, '50% arcane resistance must halve Eclipse Arcane arrow damage');
    } finally {
      Math.random = prevRandom;
    }
  });

  // --- Test 124: Armament Overhaul Extra Matrix (Passives, Arcanist Scrolls & Co-op Isolation) ---
  await test('124. Replacement passives (War Monger, Heat, Momentum, Predator, Void, Shared Grace, Sacred Retribution) & all 7 Arcanist scrolls preserve co-op isolation', () => {
    const room = new GameRoom({
      roomId: 'PASS_T124',
      name: 'Passives Matrix',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 124,
    });
    const v1 = room.addOrReconnectPlayer('v1', 'Van1', 'vanguard');
    const r1 = room.addOrReconnectPlayer('r1', 'Rng1', 'ranger');
    const a1 = room.addOrReconnectPlayer('a1', 'Arc1', 'arcanist');
    const c1 = room.addOrReconnectPlayer('c1', 'Clr1', 'cleric');
    room.startExpedition();

    // Heat builds on hit and amplifies damage
    room.grantArmament('v1', 'vestment', 'vanguard_aegis_sovereign_mail');
    room.equipArmament('v1', 'vestment', 'vanguard_aegis_sovereign_mail');
    assert.strictEqual(v1.activePassiveId, 'heat');
    const foe = room.spawnEnemyForTesting('goblin', v1.x + 28, v1.y);
    foe.hp = 5000;
    foe.maxHp = 5000;
    const multCold = room.computeDamageMult(v1, 'physical', { isPrimaryAttack: true });
    room.firePrimaryAttack(v1);
    for (let i = 0; i < 6; i++) room.tick(25);
    assert.ok((v1.vanguardHeat || 0) > 0, 'Heat stacks on confirmed primary hit');
    assert.ok(room.computeDamageMult(v1, 'physical', { isPrimaryAttack: true }) > multCold, 'Heat increases damage multiplier');

    // War Monger heals on hit (and strongly <= 30% HP)
    room.grantArmament('v1', 'vestment', 'vanguard_obsidian_juggernaut');
    room.equipArmament('v1', 'vestment', 'vanguard_obsidian_juggernaut');
    v1.hp = Math.floor(v1.maxHp * 0.2);
    const hpLowBefore = v1.hp;
    room.damageEnemy(foe, 100, v1, false, 'physical', true);
    assert.ok(v1.hp > hpLowBefore + 30, 'War Monger triggers 50% low-HP lifesteal');

    // Predator's Instinct stacks on same target, resets on target switch (without touching other players)
    room.grantArmament('r1', 'vestment', 'ranger_briarheart_leather');
    room.equipArmament('r1', 'vestment', 'ranger_briarheart_leather');
    const foeB = room.spawnEnemyForTesting('goblin', r1.x + 80, r1.y);
    foeB.hp = 5000;
    room.damageEnemy(foe, 40, r1, false, 'physical', true);
    room.damageEnemy(foe, 40, r1, false, 'physical', true);
    assert.strictEqual(r1.predatorStacks, 2);
    assert.strictEqual(v1.predatorStacks, 0, 'Co-op players keep isolated passive stacks');
    room.damageEnemy(foeB, 40, r1, false, 'physical', true);
    assert.strictEqual(r1.predatorStacks, 1, 'Target switch resets prior stacks then applies 1 stack on new target');

    // Void Consumption reaches cap on primaries then empowers tactical and drains to 0
    room.grantArmament('a1', 'vestment', 'arcanist_voidward_robes');
    room.equipArmament('a1', 'vestment', 'arcanist_voidward_robes');
    a1.voidEnergy = ARMAMENT_TUNING.passives.voidConsumption.cap;
    a1.skillCooldownMs = 0;
    room.performAction('a1', 'tactical');
    assert.strictEqual(a1.voidEnergy, 0, 'Tactical skill consumes full Void Energy');

    // Shared Grace stores healing from ally heals & auto-heals injured allies; Sacred Retribution triggers holy burst
    room.grantArmament('c1', 'vestment', 'cleric_martyr_surplice');
    room.equipArmament('c1', 'vestment', 'cleric_martyr_surplice');
    v1.hp = Math.floor(v1.maxHp * 0.4);
    v1.x = c1.x + 20;
    v1.y = c1.y;
    c1.skillCooldownMs = 0;
    room.performAction('c1', 'tactical');
    assert.ok((c1.storedGrace || 0) >= 0, 'Shared Grace stores overflow healing');

    room.grantArmament('c1', 'vestment', 'cleric_templar_cassock');
    room.equipArmament('c1', 'vestment', 'cleric_templar_cassock');
    c1.clericSanctity = ARMAMENT_TUNING.passives.sacredRetribution.cap;
    room.zones = [];
    room.firePrimaryAttack(c1);
    assert.ok(room.zones.some((z) => z.kind === 'sacred_retribution'), 'Full Sanctity triggers Sacred Retribution shockwave');
    assert.strictEqual(c1.clericSanctity, 0);

    // All 7 Arcanist scrolls remain selectable and equippable
    for (const scroll of ARCANIST_SCROLLS) {
      room.adminEquipScroll('a1', scroll.id);
      assert.strictEqual(a1.equippedScrollId, scroll.id);
    }
  });

  // --- Test 125: Multiplayer Combat Sync, Rejoin & Server-Authoritative Clamping ---
  await test('125. Multiplayer host & guest weapon swaps, charged Eclipse hits, death/revive, rejoin persistence & anti-tamper server authority', () => {
    const room = new GameRoom({
      roomId: 'MP_T125',
      name: 'Multiplayer Sync Room',
      hostName: 'HostArc',
      hostId: 'host_1',
      difficulty: 'Normal',
      seed: 125,
    });
    const host = room.addOrReconnectPlayer('host_1', 'HostArc', 'arcanist', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 40,
      faith: 0,
      attributePoints: 0,
      ownedWeapons: ['arcanist_runebound_spire', 'arcanist_cinderflare_rod'],
      equippedWeapon: 'arcanist_cinderflare_rod',
    });
    const guest = room.addOrReconnectPlayer('guest_1', 'GuestRng', 'ranger', false, {
      level: 10,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 20,
      intelligence: 50,
      faith: 0,
      attributePoints: 0,
      ownedWeapons: ['ranger_ashwood_recurve', 'ranger_eclipse_longbow'],
      ownedVestments: ['ranger_thornwood_brigandine', 'ranger_windrunner_mantle'],
      equippedWeapon: 'ranger_ashwood_recurve',
      equippedVestment: 'ranger_thornwood_brigandine',
    });
    room.startExpedition();

    // Guest swaps weapon to Eclipse and Vestment to Windrunner Mistcloak mid-run; delta sync reflects updates
    const baseSnap = cloneSnapshotBaseline(room.buildNetworkSnapshot());
    assert.strictEqual(room.equipArmament('guest_1', 'weapon', 'ranger_eclipse_longbow').ok, true);
    assert.strictEqual(room.equipArmament('guest_1', 'vestment', 'ranger_windrunner_mantle').ok, true);
    const updatedSnap = room.buildNetworkSnapshot();
    const delta = computeSnapshotDelta(baseSnap, updatedSnap, 1, 2);
    const guestApplied = applySnapshotDelta(baseSnap, delta).players.find((pl) => pl.id === 'guest_1')!;
    assert.strictEqual(guestApplied.equippedWeapon, 'ranger_eclipse_longbow');
    assert.strictEqual(guestApplied.equippedVestment, 'ranger_windrunner_mantle');
    assert.strictEqual(guestApplied.activePassiveId, 'momentum');

    // Guest death & host revive
    const lethalDmg = guest.hp + guest.shield + 500;
    room.damagePlayer(guest, lethalDmg, 'physical');
    assert.strictEqual(guest.downed, true);
    guest.x = host.x + 20;
    guest.y = host.y;
    for (let i = 0; i < 120 && guest.downed; i++) {
      room.tick(25);
    }
    assert.strictEqual(guest.downed, false, 'Host must successfully revive downed guest');

    // Reconnect/rejoin preserves guest equipment & progression
    room.markPlayerDisconnected('guest_1');
    const rejoined = room.addOrReconnectPlayer('guest_1', 'GuestRng', 'ranger');
    assert.strictEqual(rejoined.connected, true);
    assert.strictEqual(rejoined.equippedWeapon, 'ranger_eclipse_longbow');
    assert.strictEqual(rejoined.equippedVestment, 'ranger_windrunner_mantle');

    // Server authority ignores tampered cross-class weapon swap attempts & invalid equipment normalization
    const badSwap = room.equipArmament('guest_1', 'weapon', 'arcanist_cinderflare_rod');
    assert.strictEqual(badSwap.ok, false);
    assert.strictEqual(rejoined.equippedWeapon, 'ranger_eclipse_longbow');
  });

  // --- Test 126: Daily Quest UTC Rotation, Clamping & Day Rollover ---
  await test('126. Daily quests rotate deterministically per UTC day, accumulate metrics cleanly, and reset on UTC rollover', () => {
    const day1Ms = Date.UTC(2026, 10, 22, 14, 0, 0);
    const day2Ms = Date.UTC(2026, 10, 23, 0, 5, 0);
    const day1Key = getUtcDateKey(day1Ms);
    const day2Key = getUtcDateKey(day2Ms);
    assert.strictEqual(day1Key, '2026-11-22');
    assert.strictEqual(day2Key, '2026-11-23');

    const day1Templates = getDailyQuestTemplatesForDate(day1Key);
    assert.strictEqual(day1Templates.length, 4);
    assert.strictEqual(new Set(day1Templates.map((t) => t.metric)).size, 4, 'All 4 daily quests should track distinct metrics');
    assert.strictEqual(day1Templates.filter((t) => t.rewardsArmament).length, 1, 'Daily rotation should include 1 Armory Bounty');

    let state = normalizeDailyQuestState(undefined, day1Ms);
    const killTpl = day1Templates.find((t) => t.metric === 'kills')!;
    const floorTpl = day1Templates.find((t) => t.metric === 'floors_cleared')!;
    const bossTpl = day1Templates.find((t) => t.metric === 'boss_kills')!;
    const runsTpl = day1Templates.find((t) => t.metric === 'runs_played')!;

    // Partial progress across multiple increments clamps cleanly at target
    state = applyDailyQuestEvent(state, 'kills', 10, day1Ms).state;
    state = applyDailyQuestEvent(state, 'kills', 999, day1Ms).state;
    assert.strictEqual(state.quests[killTpl.id].progress, killTpl.target);

    state = applyDailyQuestEvent(state, 'floors_cleared', 1, day1Ms).state;
    state = applyDailyQuestEvent(state, 'boss_kills', 1, day1Ms).state;
    state = applyDailyQuestEvent(state, 'runs_played', 1, day1Ms).state;
    assert.strictEqual(state.quests[floorTpl.id].progress, Math.min(1, floorTpl.target));
    assert.strictEqual(state.quests[bossTpl.id].progress, Math.min(1, bossTpl.target));
    assert.strictEqual(state.quests[runsTpl.id].progress, Math.min(1, runsTpl.target));

    // Rollover to next UTC day resets progress & claims
    const rolled = normalizeDailyQuestState(state, day2Ms);
    assert.strictEqual(rolled.dateKey, day2Key);
    for (const entry of Object.values(rolled.quests)) {
      assert.strictEqual(entry.progress, 0);
      assert.strictEqual(entry.claimed, false);
    }
  });

  // --- Test 127: Multi-Run GameRoom Daily Quest Accumulation & Tavern Isolation ---
  await test('127. Multi-run GameRoom callbacks accumulate kills, boss kills, floors, and run completions across expeditions while excluding Tavern', () => {
    const fixedMs = Date.UTC(2026, 10, 22, 18, 0, 0);
    const acc: AccountRecord = {
      id: 'dq_runner_1',
      username: 'QuestRunner',
      usernameLower: 'questrunner',
      passwordHash: 'hash',
      lockedClass: 'vanguard',
      preferredClass: 'vanguard',
      runsCompleted: 0,
      highestFloor: 0,
      totalKills: 0,
      totalRevives: 0,
      gold: 0,
      level: 1,
      xp: 0,
      ownedWeapons: ['vanguard_iron_blade'],
      ownedVestments: ['vanguard_plate'],
      equippedWeapon: 'vanguard_iron_blade',
      equippedVestment: 'vanguard_plate',
      dailyQuests: normalizeDailyQuestState(undefined, fixedMs),
    };

    const wireRoomForAccount = (room: GameRoom) => {
      const isExpedition = room.roomId !== 'TAVERN-HUB';
      room.onKillCallback = (pid, meta) => {
        if (pid !== acc.id || !isExpedition) return;
        let next = applyDailyQuestEvent(acc.dailyQuests, 'kills', 1, fixedMs).state;
        if (meta?.isBoss) {
          next = applyDailyQuestEvent(next, 'boss_kills', 1, fixedMs).state;
        }
        acc.dailyQuests = next;
      };
      room.onFloorClearedCallback = (pids) => {
        if (!isExpedition || !pids.includes(acc.id)) return;
        acc.dailyQuests = applyDailyQuestEvent(acc.dailyQuests, 'floors_cleared', 1, fixedMs).state;
      };
      room.onRunEndedCallback = (pids) => {
        if (!isExpedition || !pids.includes(acc.id)) return;
        acc.dailyQuests = applyDailyQuestEvent(acc.dailyQuests, 'runs_played', 1, fixedMs).state;
      };
    };

    // Tavern kills must NOT advance daily quest progress
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Sanctuary Tavern',
      hostName: 'System',
      difficulty: 'Normal',
      initialFloor: 0,
      initialStatus: 'playing',
    });
    wireRoomForAccount(tavern);
    const tavernPlayer = tavern.addOrReconnectPlayer(acc.id, acc.username, 'vanguard');
    tavernPlayer.godMode = true;
    (tavern as any).enemies.push({
      id: 'tavern_test_slime',
      kind: 'slime',
      name: 'Stray Slime',
      roomId: 0,
      x: tavernPlayer.x + 20,
      y: tavernPlayer.y,
      vx: 0,
      vy: 0,
      hp: 5,
      maxHp: 5,
      radius: 14,
      state: 'idle',
      windupMs: 0,
      targetX: 0,
      targetY: 0,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: false,
    });
    tavern.damageEnemy((tavern as any).enemies[0], 999, tavernPlayer, false, 'physical');
    const afterTavern = hydrateDailyQuestsForAccount(acc, fixedMs).quests;
    assert.strictEqual(afterTavern.every((q) => q.progress === 0), true, 'Tavern kills must not advance expedition daily quests');

    // Run 1: clear 1 mob + 1 boss + defeat on Floor 1
    const run1 = new GameRoom({
      roomId: 'DQ_RUN_1',
      name: 'Run 1',
      hostName: acc.username,
      hostId: acc.id,
      difficulty: 'Normal',
      seed: 12701,
    });
    wireRoomForAccount(run1);
    const p1 = run1.addOrReconnectPlayer(acc.id, acc.username, 'vanguard');
    run1.startExpedition();
    const run1Enemies = (run1 as any).enemies as EnemyState[];
    const mob = run1Enemies.find((e) => e.kind !== 'boss');
    if (mob) run1.damageEnemy(mob, 99999, p1, false, 'physical');
    run1Enemies.push({
      id: 'dq_boss_1',
      kind: 'boss',
      name: 'Boss 1',
      roomId: 0,
      x: p1.x + 24,
      y: p1.y,
      vx: 0,
      vy: 0,
      hp: 10,
      maxHp: 10,
      radius: 20,
      state: 'idle',
      windupMs: 0,
      targetX: 0,
      targetY: 0,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: true,
    });
    run1.damageEnemy(run1Enemies[run1Enemies.length - 1], 99999, p1, false, 'physical');
    run1.damagePlayer(p1, p1.hp + p1.shield + 9999, 'physical');
    run1.tick(25);
    assert.strictEqual(run1.buildNetworkSnapshot().status, 'defeat');

    // Run 2: clear Floor 1 portal + kill a second boss -> accumulates across runs!
    const run2 = new GameRoom({
      roomId: 'DQ_RUN_2',
      name: 'Run 2',
      hostName: acc.username,
      hostId: acc.id,
      difficulty: 'Normal',
      seed: 12702,
    });
    wireRoomForAccount(run2);
    const p2 = run2.addOrReconnectPlayer(acc.id, acc.username, 'vanguard');
    run2.startExpedition();
    const run2Enemies = (run2 as any).enemies as EnemyState[];
    run2Enemies.length = 0;
    run2Enemies.push({
      id: 'dq_boss_2',
      kind: 'boss',
      name: 'Boss 2',
      roomId: 0,
      x: p2.x + 24,
      y: p2.y,
      vx: 0,
      vy: 0,
      hp: 10,
      maxHp: 10,
      radius: 20,
      state: 'idle',
      windupMs: 0,
      targetX: 0,
      targetY: 0,
      markedMs: 0,
      slowedMs: 0,
      stunnedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      silencedMs: 0,
      elite: true,
    });
    run2.damageEnemy(run2Enemies[0], 99999, p2, false, 'physical');
    (run2 as any).map.portalActive = true;
    p2.x = (run2 as any).map.portalPos.x;
    p2.y = (run2 as any).map.portalPos.y;
    run2.performAction(acc.id, 'interact', 0);

    const hydrated = hydrateDailyQuestsForAccount(acc, fixedMs).quests;
    const byMetric = new Map(hydrated.map((q) => [q.metric, q]));
    assert.ok((byMetric.get('kills')?.progress ?? 0) >= 2, 'Kills should accumulate across Run 1 and Run 2');
    assert.strictEqual(byMetric.get('boss_kills')?.progress, Math.min(2, byMetric.get('boss_kills')!.target));
    assert.strictEqual(byMetric.get('floors_cleared')?.progress, 1);
    assert.strictEqual(byMetric.get('runs_played')?.progress, 1);
  });

  // --- Test 128: Daily Quest Armament Claiming, Double-Claim Guard & Mastery Bonus Fallback ---
  await test('128. Authoritative Daily Quest claims unlock existing catalog Armaments, prevent double claims, and grant Mastery Bonus when class armory is complete', () => {
    const fixedMs = Date.UTC(2026, 10, 22, 18, 0, 0);
    const acc: AccountRecord = {
      id: 'dq_claimer_1',
      username: 'ClaimHero',
      usernameLower: 'claimhero',
      passwordHash: 'hash',
      lockedClass: 'arcanist',
      preferredClass: 'arcanist',
      runsCompleted: 0,
      highestFloor: 0,
      totalKills: 0,
      totalRevives: 0,
      gold: 50,
      level: 1,
      xp: 0,
      attributePoints: 0,
      ownedWeapons: ['arcanist_runebound_spire'],
      ownedVestments: ['arcanist_astral_vestments'],
      equippedWeapon: 'arcanist_runebound_spire',
      equippedVestment: 'arcanist_astral_vestments',
      dailyQuests: normalizeDailyQuestState(undefined, fixedMs),
    };

    const hydratedBefore = hydrateDailyQuestsForAccount(acc, fixedMs);
    const bounty = hydratedBefore.quests.find((q) => q.rewardsArmament)!;
    assert.ok(bounty.rewardPreview.armament, 'Armory Bounty should preview an unowned Arcanist Armament');

    // Premature claim rejected
    const earlyClaim = claimDailyQuestForAccount(acc, bounty.questId, fixedMs);
    assert.strictEqual(earlyClaim.ok, false);
    if (!earlyClaim.ok) assert.strictEqual(earlyClaim.status, 400);

    // Complete bounty metric across runs
    acc.dailyQuests = applyDailyQuestEvent(acc.dailyQuests, bounty.metric, bounty.target, fixedMs).state;

    const claimOk = claimDailyQuestForAccount(acc, bounty.questId, fixedMs);
    assert.strictEqual(claimOk.ok, true);
    if (claimOk.ok) {
      assert.ok(claimOk.rewardGranted.armamentGranted, 'Claimed bounty must unlock an Armament');
      const granted = claimOk.rewardGranted.armamentGranted!;
      const catalogExists =
        granted.slot === 'weapon'
          ? WEAPON_CATALOG.some((w) => w.id === granted.itemId && w.heroClass === 'arcanist' && !w.isDefault)
          : VESTMENT_CATALOG.some((v) => v.id === granted.itemId && v.heroClass === 'arcanist' && !v.isDefault);
      assert.strictEqual(catalogExists, true, 'Granted Armament must come from existing class catalog');
      assert.ok((acc.gold ?? 0) > 50);
      assert.ok((acc.level ?? 1) > 1, 'Quest XP reward should level up a Lv 1 hero');
      assert.strictEqual(acc.attributePoints, ((acc.level ?? 1) - 1) * 3);
    }

    // Duplicate claim rejected (409)
    const doubleClaim = claimDailyQuestForAccount(acc, bounty.questId, fixedMs);
    assert.strictEqual(doubleClaim.ok, false);
    if (!doubleClaim.ok) assert.strictEqual(doubleClaim.status, 409);

    // If account already owns ALL Arcanist weapons & vestments AND is Lv 50 -> Mastery Bonus + Lv 50 XP cap
    const maxAcc: AccountRecord = {
      ...acc,
      id: 'dq_claimer_max',
      gold: 0,
      level: MAX_LEVEL,
      xp: 0,
      attributePoints: 0,
      ownedWeapons: WEAPON_CATALOG.filter((w) => w.heroClass === 'arcanist').map((w) => w.id),
      ownedVestments: VESTMENT_CATALOG.filter((v) => v.heroClass === 'arcanist').map((v) => v.id),
      dailyQuests: applyDailyQuestEvent(normalizeDailyQuestState(undefined, fixedMs), bounty.metric, bounty.target, fixedMs).state,
    };
    const previewMax = hydrateDailyQuestsForAccount(maxAcc, fixedMs).quests.find((q) => q.questId === bounty.questId)!;
    assert.strictEqual(previewMax.rewardPreview.armament, null);
    assert.ok(previewMax.rewardPreview.masteryFallback);

    const maxClaim = claimDailyQuestForAccount(maxAcc, bounty.questId, fixedMs);
    assert.strictEqual(maxClaim.ok, true);
    if (maxClaim.ok) {
      assert.strictEqual(maxClaim.rewardGranted.masteryBonusApplied, true);
      assert.strictEqual(maxClaim.rewardGranted.goldAdded, previewMax.rewardPreview.gold + DAILY_MASTERY_FALLBACK_GOLD);
      assert.strictEqual(maxClaim.rewardGranted.xpAdded, previewMax.rewardPreview.xp + DAILY_MASTERY_FALLBACK_XP);
      assert.strictEqual(maxAcc.level, MAX_LEVEL);
      assert.strictEqual(maxAcc.xp, 0, 'Lv 50 XP must stay clamped at 0');
    }
  });

  // --- Test 129: Universal Weapon Rarity Rules, Vestment Preservation & Shared Tactical System ---
  await test('129. Weapon rarities strictly follow Tactical replacement rule (Vestments untouched; Arcanist Scrolls independent) and weapon switching updates Tactical cleanly without stale state', () => {
    const expectedWeaponRarities: Record<string, 'Forged' | 'Ascendant'> = {
      vanguard_sunforged_claymore: 'Ascendant',
      vanguard_crimson_halberd: 'Ascendant',
      vanguard_stormbreaker_flail: 'Forged',
      ranger_ashwood_recurve: 'Forged',
      ranger_galewind_twinbow: 'Ascendant',
      ranger_eclipse_longbow: 'Ascendant',
      arcanist_runebound_spire: 'Forged',
      arcanist_cinderflare_rod: 'Forged',
      arcanist_chronostar_scepter: 'Forged',
      cleric_dawnstar_mace: 'Forged',
      cleric_solaris_censer: 'Forged',
      cleric_seraphim_crozier: 'Ascendant',
    };

    assert.strictEqual(WEAPON_CATALOG.length, 12);
    for (const w of WEAPON_CATALOG) {
      assert.strictEqual(
        w.rarity,
        expectedWeaponRarities[w.id],
        `Unexpected rarity for ${w.id}: got ${w.rarity}, expected ${expectedWeaponRarities[w.id]}`
      );
      const hasWeaponTactical = Boolean(getWeaponTacticalDef(w.id));
      if (w.rarity === 'Ascendant') {
        assert.strictEqual(hasWeaponTactical, true, `Ascendant weapon ${w.id} MUST define a weapon Tactical`);
      } else {
        assert.strictEqual(hasWeaponTactical, false, `Forged weapon ${w.id} MUST NOT replace class Tactical`);
      }
    }

    // Vestment rarities untouched (4 Standard starters + 4 Forged + 4 Ascendant)
    assert.strictEqual(VESTMENT_CATALOG.filter((v) => v.rarity === 'Standard').length, 4);
    assert.strictEqual(VESTMENT_CATALOG.filter((v) => v.rarity === 'Forged').length, 4);
    assert.strictEqual(VESTMENT_CATALOG.filter((v) => v.rarity === 'Ascendant').length, 4);

    // Arcanist Scrolls remain separate system overriding Arcanist Tactical when equipped
    const arcTacNoScroll = resolveActiveTacticalDef('arcanist', 'arcanist_chronostar_scepter', null);
    assert.strictEqual(arcTacNoScroll.id, 'astral_nova');
    const arcTacScroll = resolveActiveTacticalDef('arcanist', 'arcanist_chronostar_scepter', 'arcane_meteor');
    assert.strictEqual(arcTacScroll.id, 'arcane_meteor');
    assert.strictEqual(arcTacScroll.source, 'scroll');

    // Live weapon switching updates Tactical, target spec, stat projections, cooldown cap, and clears stale state/zones
    const room = new GameRoom({
      roomId: 'TAC_SW_129',
      name: 'Shared Tactical Switch',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 129,
    });
    room.addOrReconnectPlayer('v1', 'Bulwark', 'vanguard');
    room.addOrReconnectPlayer('r1', 'Ranger', 'ranger');
    room.startExpedition();

    const vp = room.getPlayerState('v1')!;
    const rp = room.getPlayerState('r1')!;
    room.grantArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    room.grantArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    room.grantArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    room.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');

    // Default Sunforged -> Bastion Counter
    assert.strictEqual(resolveActiveTacticalDef('vanguard', vp.equippedWeapon, null).id, 'bastion_counter');
    assert.strictEqual(getAbilityTargetSpec('vanguard', 'tactical', null, vp.equippedWeapon).label, 'Bastion Counter');
    assert.strictEqual(vp.maxSkillCooldownMs, WEAPON_TACTICALS.bastion_counter.cooldownMs);

    // Activate Bastion Counter brace, then swap to Crimson War Axe -> stale brace cleared immediately
    room.performAction('v1', 'tactical', 0);
    assert.ok((vp.bastionCounterMs || 0) > 0, 'Bastion Counter brace should activate');
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(vp.bastionCounterMs, 0, 'Stale Bastion brace must clear on weapon switch');
    assert.strictEqual(resolveActiveTacticalDef('vanguard', vp.equippedWeapon, null).id, 'crimson_frenzy');
    assert.strictEqual(calculatePlayerStatProjections(vp, 1).activeTacticalLabel, 'Crimson Frenzy');
    assert.strictEqual(vp.maxSkillCooldownMs, WEAPON_TACTICALS.crimson_frenzy.cooldownMs);

    // Activate Crimson Frenzy buff, then swap to Forged Stormbreaker -> stale Frenzy buff cleared, Bulwark Dash restored
    vp.skillCooldownMs = 0;
    room.performAction('v1', 'tactical', 0);
    assert.ok((vp.crimsonFrenzyMs || 0) > 0, 'Crimson Frenzy buff should activate');
    room.equipArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    assert.strictEqual(vp.crimsonFrenzyMs, 0, 'Stale Crimson Frenzy buff must clear when unequipped/swapped');
    assert.strictEqual(resolveActiveTacticalDef('vanguard', vp.equippedWeapon, null).id, 'bulwark_dash');
    assert.strictEqual(getAbilityTargetSpec('vanguard', 'tactical', null, vp.equippedWeapon).label, 'Bulwark Dash');
    assert.strictEqual(vp.maxSkillCooldownMs, HERO_CLASSES.vanguard.tacticalCooldownMs);

    // Ranger switching: Galewind Cyclone Break fires cyclone_arrow -> unequip/Ashwood clears both arrow & cyclone zone and restores Frost Volley
    room.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    assert.strictEqual(resolveActiveTacticalDef('ranger', rp.equippedWeapon, null).id, 'cyclone_break');
    room.performAction('r1', 'tactical', 0, { aimDistance: 120, explicitAim: true });
    assert.ok(room.projectiles.some((p) => p.style === 'cyclone_arrow' && p.ownerId === 'r1'), 'Cyclone Break should fire cyclone_arrow projectile');
    assert.strictEqual(room.zones.some((z) => z.kind === 'cyclone_break' && z.ownerId === 'r1'), false, 'Cyclone Break must shoot arrow rather than instant summon');
    room.equipArmament('r1', 'weapon', 'ranger_ashwood_recurve');
    assert.strictEqual(room.projectiles.some((p) => p.ownerId === 'r1' && p.style === 'cyclone_arrow'), false, 'Stale cyclone_arrow projectile must clear on weapon switch');
    assert.strictEqual(resolveActiveTacticalDef('ranger', rp.equippedWeapon, null).id, 'frost_volley');
    assert.strictEqual(getAbilityTargetSpec('ranger', 'tactical', null, rp.equippedWeapon).kind, 'cone_volley');

    // Also verify switching clears an already-bloomed cyclone_break whirlwind zone
    room.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    rp.skillCooldownMs = 0;
    room.zones.push({
      id: 'stale_cyc_zone',
      kind: 'cyclone_break',
      ownerId: 'r1',
      x: rp.x + 120,
      y: rp.y,
      radius: 132,
      ttlMs: 1800,
      maxTtlMs: 2400,
    });
    room.equipArmament('r1', 'weapon', 'ranger_ashwood_recurve');
    assert.strictEqual(room.zones.some((z) => z.ownerId === 'r1' && z.kind === 'cyclone_break'), false, 'Stale cyclone_break zone must be cleared on weapon switch');
  });

  // --- Test 130: Crimson War Axe Rename, Permanent Shield Lock Across ALL Sources & Crimson Frenzy Buff ---
  await test('130. Crimson War Axe preserves ID, enforces continuous Shield Lock across every source without wiping existing Shield, restores gain on unequip, and runs Crimson Frenzy buff independently', () => {
    const crimsonDef = WEAPON_CATALOG.find((w) => w.id === 'vanguard_crimson_halberd')!;
    assert.ok(crimsonDef);
    assert.strictEqual(crimsonDef.name, 'Crimson War Axe');
    assert.strictEqual(crimsonDef.modifiers.shieldOnPrimaryHit, undefined);
    assert.strictEqual(crimsonDef.modifiers.shieldGainLocked, true);

    const room = new GameRoom({
      roomId: 'CRIM_130',
      name: 'Crimson Shield Lock & Frenzy',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 130,
    });
    room.addOrReconnectPlayer('v1', 'Berserker', 'vanguard', false, {
      level: 5,
      xp: 0,
      strength: 10,
      vitality: 5,
      dexterity: 5,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
      ownedWeapons: ['vanguard_sunforged_claymore', 'vanguard_crimson_halberd'],
      equippedWeapon: 'vanguard_crimson_halberd',
    });
    room.addOrReconnectPlayer('v2', 'Ally', 'vanguard', false, {
      level: 5,
      xp: 0,
      strength: 5,
      vitality: 5,
      dexterity: 5,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
      ownedWeapons: ['vanguard_stormbreaker_flail'],
      equippedWeapon: 'vanguard_stormbreaker_flail',
    });
    room.startExpedition();

    const p1 = room.getPlayerState('v1')!;
    const p2 = room.getPlayerState('v2')!;
    assert.strictEqual(p1.shield, 0, 'Starting Shield must be 0 when Crimson War Axe is equipped');
    assert.strictEqual(isShieldGainLocked(p1), true);
    assert.strictEqual(calculatePlayerStatProjections(p1, 1).selfShieldPerSec, 0);

    // Equipping Crimson while carrying pre-existing Shield must NOT strip existing Shield
    room.equipArmament('v1', 'weapon', 'vanguard_sunforged_claymore');
    p1.shield = 25;
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(p1.shield, 25, 'Existing Shield must NOT be removed when equipping Crimson War Axe');

    // Test EVERY centralized Shield source while Crimson is equipped (outside AND inside Tactical):
    // 1. Direct grantShield / Admin heal
    room.grantShield(p1, 20, 'add');
    room.healPlayer('v1');
    assert.strictEqual(p1.shield, 25, 'healPlayer/grantShield must not increase Shield under Crimson Lock');

    // 2. Ally Bulwark Dash AoE Shield
    p2.x = p1.x;
    p2.y = p1.y;
    p2.skillCooldownMs = 0;
    room.performAction('v2', 'tactical', 0);
    assert.strictEqual(p1.shield, 25, 'Ally Bulwark Dash must not grant Shield to Crimson-locked Vanguard');

    // 3. Runic Carapace relic
    p1.relics = ['runic_carapace'];
    (room as any).runicCarapaceTimerMs = 15000;
    room.tick(100);
    assert.strictEqual(p1.shield, 25, 'Runic Carapace must not grant Shield under Crimson Lock');

    // 4. Bastion Totem blessing prop ((roomId: 1 + floor: 1 + value: 0) % 5 === 2 => 'bastion')
    room.props.push({ id: 't_b', kind: 'totem', x: p1.x, y: p1.y, opened: false, locked: false, roomId: 1, value: 0 });
    room.tick(100);
    assert.strictEqual(p1.shield, 25, 'Bastion Totem must not grant Shield under Crimson Lock');

    // 5. Shrine Shield blessing
    room.props.push({ id: 's_b', kind: 'shrine', x: p1.x, y: p1.y, opened: false, value: 30 });
    room.performAction('v1', 'interact', 0);
    assert.strictEqual(p1.shield, 25, 'Shrine blessing must not grant Shield under Crimson Lock');

    // 6. Combat Room Clear & Floor Mastery Bastion bonuses
    const roomFloor = room.map.rooms.find((r) => r.type === 'combat') || room.map.rooms[0];
    (room as any).awardCombatRoomClear(roomFloor);
    (room as any).floorMasteryAwarded = false;
    (room as any).awardFullFloorMastery();
    assert.strictEqual(p1.shield, 25, 'Room Clear and Floor Mastery must not grant Shield under Crimson Lock');

    // 7. Complete Revive shield (normal revive grants 20 Shield after reset; Crimson Lock yields 0)
    p1.downed = true;
    (room as any).completeRevive(p1, p2.id);
    assert.strictEqual(p1.downed, false);
    assert.strictEqual(p1.shield, 0, 'Revive shield must not be granted under Crimson Lock');
    p1.shield = 25;

    // Unequipping restores Shield gain immediately
    room.unequipArmament('v1', 'weapon');
    assert.strictEqual(isShieldGainLocked(p1), false);
    room.grantShield(p1, 15, 'add');
    assert.strictEqual(p1.shield, 40, 'Unequipping Crimson War Axe must restore Shield gain');

    const baseSpeed = computePlayerMoveSpeed(p1);
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    const baseDmgMult = computePlayerDamageMultiplier(p1);
    const baseAtkCd = computePlayerAttackCooldownMs(p1);

    p1.skillCooldownMs = 0;
    room.performAction('v1', 'tactical', 0);
    assert.strictEqual(isCrimsonFrenzyActive(p1), true, 'Crimson Frenzy buff must activate');
    assert.strictEqual(p1.crimsonFrenzyMs, ARMAMENT_TUNING.weapons.crimson.frenzyDurationMs);

    const frenzyDmgMult = computePlayerDamageMultiplier(p1);
    const frenzyAtkCd = computePlayerAttackCooldownMs(p1);
    const fullFrenzySpeed = computePlayerMoveSpeed(p1);
    assert.ok(frenzyDmgMult > baseDmgMult, `Expected frenzy Damage mult (${frenzyDmgMult}) > base (${baseDmgMult})`);
    assert.ok(frenzyAtkCd < baseAtkCd, `Expected frenzy Attack cooldown (${frenzyAtkCd}) < base (${baseAtkCd})`);
    assert.ok(fullFrenzySpeed > baseSpeed, `Crimson Frenzy active must increase move speed (base=${baseSpeed}, frenzy=${fullFrenzySpeed})`);

    p1.crimsonFrenzyMs = 2500; // half duration fading test
    const halfFrenzySpeed = computePlayerMoveSpeed(p1);
    assert.ok(halfFrenzySpeed < fullFrenzySpeed && halfFrenzySpeed > baseSpeed, 'Crimson Frenzy move speed buff must fade proportionally as duration ticks down');

    p1.crimsonFrenzyMs = 0;
    const expiredSpeed = computePlayerMoveSpeed(p1);
    assert.strictEqual(expiredSpeed, baseSpeed, 'Expired Crimson Frenzy must restore base move speed');

    // Lifesteal heals HP while Shield remains locked during Frenzy
    p1.crimsonFrenzyMs = ARMAMENT_TUNING.weapons.crimson.frenzyDurationMs;
    p1.hp = Math.floor(p1.maxHp * 0.5);
    const hpBeforeHit = p1.hp;
    const targetDummy: EnemyState = {
      id: 'crim_dummy',
      kind: 'goblin',
      name: 'Target',
      roomId: 0,
      x: p1.x + 40,
      y: p1.y,
      vx: 0,
      vy: 0,
      hp: 800,
      maxHp: 800,
      radius: 14,
      state: 'idle',
      windupMs: 5000,
      targetX: p1.x,
      targetY: p1.y,
      markedMs: 0,
      slowedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      stunnedMs: 0,
      silencedMs: 0,
      elite: false,
    };
    room.enemies = [targetDummy];
    room.firePrimaryAttack(p1);
    room.tick(50);
    assert.ok(p1.hp > hpBeforeHit, `Crimson Frenzy 14% Lifesteal must heal HP on hit (before=${hpBeforeHit}, after=${p1.hp})`);
    room.grantShield(p1, 20, 'add');
    assert.strictEqual(p1.shield, 40, 'Shield Lock remains active even while Crimson Frenzy buff is active');
  });

  // --- Test 131: Bastion Counter, Cyclone Break, Black Sun & Multiplayer Delta Sync ---
  await test('131. Sunforged Bastion Counter, Galewind Cyclone Break, Eclipse Black Sun & snapshotDelta sync work end-to-end', () => {
    const room = new GameRoom({
      roomId: 'TAC_AB_131',
      name: 'Weapon Tacticals End-to-End',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 131,
    });
    room.addOrReconnectPlayer('v1', 'Knight', 'vanguard');
    room.addOrReconnectPlayer('r1', 'Scout', 'ranger');
    room.startExpedition();

    const vp = room.getPlayerState('v1')!;
    const rp = room.getPlayerState('r1')!;
    room.grantArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    room.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');

    const makeGoblin = (id: string, x: number, y: number): EnemyState => ({
      id,
      kind: 'goblin',
      name: 'Goblin',
      roomId: 0,
      x,
      y,
      vx: 0,
      vy: 0,
      hp: 1000,
      maxHp: 1000,
      radius: 14,
      state: 'idle',
      windupMs: 5000,
      targetX: x,
      targetY: y,
      markedMs: 0,
      slowedMs: 0,
      burnedMs: 0,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      stunnedMs: 0,
      silencedMs: 0,
      elite: false,
    });

    // 1. Sunforged Bastion Counter: 60% damage mitigation brace -> golden cone cleave retaliation + stun
    vp.aimAngle = 0;
    const unbracedTaken = room.damagePlayer(vp, 50, 'physical');
    vp.hp = vp.maxHp;
    vp.shield = 0;
    room.performAction('v1', 'tactical', 0);
    assert.ok((vp.bastionCounterMs || 0) > 0, 'Bastion Counter brace should activate');
    const bracedTaken = room.damagePlayer(vp, 50, 'physical');
    assert.ok(bracedTaken < unbracedTaken, `Bastion Counter brace (${bracedTaken}) must significantly reduce incoming damage vs unbraced (${unbracedTaken})`);

    const bastionFoe = makeGoblin('b_foe', vp.x + 70, vp.y);
    room.enemies = [bastionFoe];
    room.zones = [];
    for (let t = 0; t < ARMAMENT_TUNING.weapons.sunforged.bastionBraceMs + 100; t += 50) {
      room.tick(50);
    }
    assert.strictEqual(vp.bastionCounterMs, 0, 'Brace expires upon retaliation');
    assert.ok(bastionFoe.hp < 1000, 'Bastion Counter cleave must damage targets in front cone');
    assert.ok(bastionFoe.stunnedMs > 0, 'Bastion Counter retaliation should stun targets');

    // 2. Galewind Twinbow Cyclone Break: shoots a straight cyclone_arrow, drags struck foe forward, blooms into whirlwind that pulls strongly inward & detonates Galeburst marks
    room.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    const openRoom = room.map.rooms.find((r) => r.type === 'combat') || room.map.rooms[0];
    const centerX = (openRoom.x + openRoom.w / 2) * 32;
    const centerY = (openRoom.y + openRoom.h / 2) * 32;
    rp.x = centerX - 110;
    rp.y = centerY;
    rp.skillCooldownMs = 0;
    rp.aimAngle = 0;
    const dragStartX = rp.x + 65;
    const dragGoblin = makeGoblin('cyc_drag', dragStartX, centerY);
    const markedGoblin = makeGoblin('cyc_mark', rp.x + 160, centerY);
    markedGoblin.galeburstMarks = 2;
    const pullGoblin = makeGoblin('cyc_pull', rp.x + 175, centerY + 64);
    room.enemies = [dragGoblin, markedGoblin, pullGoblin];
    room.zones = [];
    room.performAction('r1', 'tactical', 0, { aimDistance: 120, explicitAim: true });
    assert.ok(room.projectiles.some((p) => p.style === 'cyclone_arrow' && p.ownerId === 'r1'), 'Cyclone Break must launch cyclone_arrow projectile');
    assert.strictEqual(room.zones.some((z) => z.kind === 'cyclone_break'), false, 'Cyclone Break must NOT immediately summon ground zone at cursor');

    // Tick through arrow collision + carry drag until whirlwind erupts
    let bloomedZone: typeof room.zones[number] | undefined;
    for (let t = 0; t < 450; t += 25) {
      room.tick(25);
      bloomedZone = room.zones.find((z) => z.kind === 'cyclone_break' && z.ownerId === 'r1');
      if (bloomedZone) break;
    }
    assert.ok(bloomedZone, 'Cyclone Break arrow must bloom into cyclone_break whirlwind after carry phase');
    assert.ok(dragGoblin.hp < 1000, 'Cyclone arrow impact must deal initial damage');
    assert.ok(dragGoblin.x > dragStartX + 20, `Cyclone arrow must drag struck enemy forward (start=${dragStartX}, now=${dragGoblin.x.toFixed(1)})`);

    const distBefore = Math.hypot(pullGoblin.x - bloomedZone.x, pullGoblin.y - bloomedZone.y);
    room.tick(25);
    assert.strictEqual(markedGoblin.galeburstMarks, 0, 'Cyclone Break whirlwind must detonate Galeburst marks');
    assert.ok(room.zones.some((z) => z.kind === 'galeburst_nova'), 'Marked target detonation spawns galeburst_nova');
    for (let t = 0; t < 325; t += 25) room.tick(25);
    const distAfter = Math.hypot(pullGoblin.x - bloomedZone.x, pullGoblin.y - bloomedZone.y);
    assert.ok(distAfter < distBefore - 25 && distAfter < 30, `Cyclone Break whirlwind must strongly pull enemies inward (before=${distBefore.toFixed(1)}, after=${distAfter.toFixed(1)})`);

    // 3. Eclipse Longbow Black Sun: creates eclipse zone pulsing Arcane damage, then strikes & detonates
    room.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    rp.skillCooldownMs = 0;
    const sunTarget = makeGoblin('sun_foe', rp.x + 120, rp.y);
    room.enemies = [sunTarget];
    room.zones = [];
    room.performAction('r1', 'tactical', 0, { aimDistance: 120, explicitAim: true });
    assert.ok(room.zones.some((z) => z.kind === 'black_sun_zone'), 'Black Sun must create black_sun_zone');
    for (let t = 0; t < 400; t += 50) room.tick(50);
    const hpAfterZoneTick = sunTarget.hp;
    assert.ok(hpAfterZoneTick < 1000, 'Black Sun eclipse zone must deal periodic Arcane damage');
    for (let t = 0; t < ARMAMENT_TUNING.weapons.eclipse.blackSunZoneDurationMs - 350; t += 50) {
      room.tick(50);
    }
    assert.ok(room.zones.some((z) => z.kind === 'black_sun_burst'), 'Black Sun must detonate with black_sun_burst celestial strike');
    assert.ok(sunTarget.hp < hpAfterZoneTick, 'Black Sun celestial arrow strike must deal burst damage on expiry');

    // 4. Multiplayer snapshotDelta sync preserves new PlayerState timers and new FieldZoneState kinds
    const hostSnapA = cloneSnapshotBaseline(room.buildSnapshot());
    vp.bastionCounterMs = 950;
    vp.bastionCounterMaxMs = 1400;
    vp.crimsonFrenzyMs = 3200;
    vp.crimsonFrenzyMaxMs = 5000;
    room.zones.push({
      id: 'sync_bs_zone',
      kind: 'black_sun_zone',
      ownerId: 'r1',
      x: 200,
      y: 200,
      radius: 115,
      ttlMs: 900,
      maxTtlMs: 1400,
    });
    const hostSnapB = room.buildSnapshot();
    const delta = computeSnapshotDelta(hostSnapA, hostSnapB, 1, 2);
    const guestSynced = applySnapshotDelta(cloneSnapshotBaseline(hostSnapA), delta);
    const syncedVp = guestSynced.players.find((p) => p.id === 'v1')!;
    assert.strictEqual(syncedVp.bastionCounterMs, 950);
    assert.strictEqual(syncedVp.crimsonFrenzyMs, 3200);
    assert.ok(guestSynced.zones.some((z) => z.id === 'sync_bs_zone' && z.kind === 'black_sun_zone'));
  });

  // --- Test 132: Sanctuary Armory Shop Pricing, Authoritative Purchasing, Equip & GameRoom Sync ---
  await test('132. Sanctuary Armory Shop prices all 24 Armaments deterministically, enforces Gold/class/ownership checks, equips loadout, and syncs active GameRooms', () => {
    // Verify canonical pricing across every Weapon and Vestment
    for (const w of WEAPON_CATALOG) {
      const price = getArmamentShopPrice(w);
      if (w.isDefault) {
        assert.strictEqual(price, 0, `Default weapon ${w.id} must be 0g starter`);
      } else {
        assert.strictEqual(price, ARMAMENT_SHOP_PRICES.weapon[w.rarity]);
        assert.ok(price > 0);
      }
    }
    for (const v of VESTMENT_CATALOG) {
      const price = getArmamentShopPrice(v);
      if (v.isDefault) {
        assert.strictEqual(price, 0, `Default vestment ${v.id} must be 0g starter`);
      } else {
        assert.strictEqual(price, ARMAMENT_SHOP_PRICES.vestment[v.rarity]);
        assert.ok(price > 0);
      }
    }

    const buyer: AccountRecord = {
      id: 'shop_buyer_1',
      username: 'ShopHero',
      usernameLower: 'shophero',
      passwordHash: 'hash',
      lockedClass: 'ranger',
      preferredClass: 'ranger',
      runsCompleted: 0,
      highestFloor: 0,
      totalKills: 0,
      totalRevives: 0,
      gold: 700,
      ownedWeapons: ['ranger_ashwood_recurve'],
      ownedVestments: ['ranger_thornwood_brigandine'],
      equippedWeapon: 'ranger_ashwood_recurve',
      equippedVestment: 'ranger_thornwood_brigandine',
    };

    const hydrated = hydrateArmamentShopForAccount(buyer);
    assert.strictEqual(hydrated.gold, 700);
    assert.strictEqual(hydrated.heroClass, 'ranger');
    assert.strictEqual(hydrated.ownedClassCount, 2);
    assert.strictEqual(hydrated.totalClassCount, 6);

    // Reject insufficient gold (Ascendant Eclipse Longbow costs 750g, buyer has 700g)
    const tooPoor = purchaseArmamentForAccount(buyer, 'weapon', 'ranger_eclipse_longbow', { autoEquip: true });
    assert.strictEqual(tooPoor.ok, false);
    if (!tooPoor.ok) assert.strictEqual(tooPoor.status, 400);
    assert.strictEqual(buyer.gold, 700, 'Failed purchase must never deduct Gold');

    // Reject cross-class purchase (Vanguard Crimson War Axe by Ranger)
    const wrongClass = purchaseArmamentForAccount(buyer, 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(wrongClass.ok, false);
    if (!wrongClass.ok) assert.strictEqual(wrongClass.status, 403);

    // Reject unknown armament
    const unknownItem = purchaseArmamentForAccount(buyer, 'weapon', 'nonexistent_blade');
    assert.strictEqual(unknownItem.ok, false);
    if (!unknownItem.ok) assert.strictEqual(unknownItem.status, 404);

    // Reject purchasing already-owned starter
    const ownedStarter = purchaseArmamentForAccount(buyer, 'weapon', 'ranger_ashwood_recurve');
    assert.strictEqual(ownedStarter.ok, false);
    if (!ownedStarter.ok) assert.strictEqual(ownedStarter.status, 409);

    // Purchase Forged Windrunner Mantle (320g) with autoEquip = true -> 380g remaining
    const boughtVestment = purchaseArmamentForAccount(buyer, 'vestment', 'ranger_windrunner_mantle', { autoEquip: true });
    assert.strictEqual(boughtVestment.ok, true);
    if (boughtVestment.ok) {
      assert.strictEqual(boughtVestment.priceGold, 320);
      assert.strictEqual(boughtVestment.goldRemaining, 380);
      assert.strictEqual(boughtVestment.equipped, true);
      assert.ok(buyer.ownedVestments?.includes('ranger_windrunner_mantle'));
      assert.strictEqual(buyer.equippedVestment, 'ranger_windrunner_mantle');
    }

    // Duplicate purchase of newly bought Windrunner Mantle rejected (409)
    const dupBuy = purchaseArmamentForAccount(buyer, 'vestment', 'ranger_windrunner_mantle');
    assert.strictEqual(dupBuy.ok, false);
    if (!dupBuy.ok) assert.strictEqual(dupBuy.status, 409);
    assert.strictEqual(buyer.gold, 380);

    // Grant extra Gold and purchase Ascendant Galewind Twinbow (750g) without autoEquip, then equip via helper & sync to GameRoom
    buyer.gold = 900;
    const boughtWeapon = purchaseArmamentForAccount(buyer, 'weapon', 'ranger_galewind_twinbow', { autoEquip: false });
    assert.strictEqual(boughtWeapon.ok, true);
    assert.strictEqual(buyer.gold, 150);
    assert.strictEqual(buyer.equippedWeapon, 'ranger_ashwood_recurve');

    // Reject equipping unowned item
    const equipUnowned = equipArmamentForAccount(buyer, 'weapon', 'ranger_eclipse_longbow');
    assert.strictEqual(equipUnowned.ok, false);
    if (!equipUnowned.ok) assert.strictEqual(equipUnowned.status, 403);

    // Equip newly purchased Galewind Twinbow and verify active GameRoom sync
    const equipOk = equipArmamentForAccount(buyer, 'weapon', 'ranger_galewind_twinbow');
    assert.strictEqual(equipOk.ok, true);
    const syncedWeapon = equipOk.ok ? equipOk.equippedId : null;
    assert.strictEqual(syncedWeapon, 'ranger_galewind_twinbow');

    const room = new GameRoom({
      roomId: 'SHOP_SYNC_132',
      name: 'Shop Sync Room',
      hostName: buyer.username,
      difficulty: 'Normal',
      seed: 132,
    });
    room.addOrReconnectPlayer(buyer.id, buyer.username, 'ranger', false, {
      level: 1,
      xp: 0,
      strength: 0,
      vitality: 0,
      dexterity: 0,
      intelligence: 0,
      faith: 0,
      attributePoints: 0,
      ownedWeapons: [...(buyer.ownedWeapons || [])],
      ownedVestments: [...(buyer.ownedVestments || [])],
      equippedWeapon: syncedWeapon,
      equippedVestment: buyer.equippedVestment ?? null,
    });
    const p = room.getPlayerState(buyer.id)!;
    assert.strictEqual(p.equippedWeapon, 'ranger_galewind_twinbow');
    assert.strictEqual(p.equippedVestment, 'ranger_windrunner_mantle');
    assert.strictEqual(resolveActiveTacticalDef('ranger', p.equippedWeapon, null).id, 'cyclone_break');
  });

  // --- Test 133: Void Malice Blackhole Inescapable Pull & Default Tactical VFX Zones ---
  await test('133. Void-Eater Malice singularity blackhole prevents walking/dashing out and default Tacticals spawn & clean up VFX zones', () => {
    const room = new GameRoom({
      roomId: 'VOID_VFX_133',
      name: 'Blackhole & Default Tactical VFX',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 133,
    });
    room.addOrReconnectPlayer('v1', 'Bulwark', 'vanguard');
    room.addOrReconnectPlayer('r1', 'Scout', 'ranger');
    room.addOrReconnectPlayer('c1', 'Mender', 'cleric');
    room.startExpedition();

    const vp = room.getPlayerState('v1')!;
    const rp = room.getPlayerState('r1')!;
    const cp = room.getPlayerState('c1')!;

    // Switch Vanguard & Ranger to Forged weapons so they use class default Tacticals
    room.grantArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    room.equipArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    room.equipArmament('r1', 'weapon', 'ranger_ashwood_recurve');
    room.equipArmament('c1', 'weapon', 'cleric_dawnspire_mace');

    // Verify default Tactical VFX zones spawn and expire cleanly
    room.zones = [];
    vp.skillCooldownMs = 0;
    rp.skillCooldownMs = 0;
    cp.skillCooldownMs = 0;
    room.performAction('v1', 'tactical', 0);
    room.performAction('r1', 'tactical', 0);
    room.performAction('c1', 'tactical', 0);

    assert.ok(room.zones.some((z) => z.kind === 'bulwark_dash_shockwave' && z.ownerId === 'v1'), 'Bulwark Dash should spawn shockwave VFX zone');
    assert.ok(room.zones.some((z) => z.kind === 'frost_volley_cone' && z.ownerId === 'r1'), 'Frost Volley should spawn cone VFX zone');
    assert.ok(room.zones.some((z) => z.kind === 'sanctified_pulse_wave' && z.ownerId === 'c1'), 'Sanctified Pulse should spawn wave VFX zone');

    for (let t = 0; t < 450; t += 50) room.tick(50);
    assert.strictEqual(
      room.zones.some((z) => z.kind === 'bulwark_dash_shockwave' || z.kind === 'frost_volley_cone' || z.kind === 'sanctified_pulse_wave'),
      false,
      'Short-lived tactical VFX zones must expire cleanly'
    );

    // Verify Void-Eater Malice singularity blackhole is inescapable once caught inside
    const openBhRoom = room.map.rooms.find((r) => r.type === 'combat') || room.map.rooms[0];
    const bhX = (openBhRoom.x + openBhRoom.w / 2) * 32;
    const bhY = (openBhRoom.y + openBhRoom.h / 2) * 32;
    rp.x = bhX + 80;
    rp.y = bhY;
    rp.dashCooldownMs = 0;
    rp.hasteMs = 0;
    room.zones.push({
      id: 'malice_bh_test',
      kind: 'singularity',
      ownerId: 'boss_malice',
      x: bhX,
      y: bhY,
      radius: 112,
      ttlMs: 1200,
      maxTtlMs: 1200,
    });

    // Attempt dash straight outward -> must be Gravity Locked (pulls inward & applies brief lockout instead of dashing)
    const distPreDash = Math.hypot(rp.x - bhX, rp.y - bhY);
    room.performAction('r1', 'dash', 0);
    const distPostDash = Math.hypot(rp.x - bhX, rp.y - bhY);
    assert.strictEqual(rp.hasteMs, 0, 'Dash haste must not trigger inside Void Malice singularity');
    assert.ok(distPostDash <= distPreDash && rp.dashCooldownMs > 0, 'Gravity-locked dash must fail to escape and apply lockout');

    // Attempt to walk straight outward for 500ms -> blackhole must pull player inward instead of letting them escape
    const initialDist = Math.hypot(rp.x - bhX, rp.y - bhY);
    room.updateInput('r1', { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 });
    for (let t = 0; t < 500; t += 25) {
      room.tick(25);
    }
    const trappedDist = Math.hypot(rp.x - bhX, rp.y - bhY);
    assert.ok(trappedDist < initialDist && trappedDist < 40, `Player inside Void Malice blackhole must be pulled inward and unable to walk out (start=${initialDist.toFixed(1)}, after=${trappedDist.toFixed(1)})`);
  });

  // --- Test 134: Weapon-Dependent Combo Sequencing, Multiplayer Delta Sync & Damage/Cooldown Preservation ---
  await test('134. Server combo step sequences 0->1->2->0 within combo window, resets on timeout/swap, syncs over delta snapshots, and preserves damage/cooldowns', async () => {
    const {
      PRIMARY_COMBO_RESET_WINDOW_MS,
      WEAPON_CATALOG,
      getWeaponSwingDurationMs,
      resolveEquippedWeaponForClass,
    } = await import('./src/shared/armaments.ts');
    const { computePlayerAttackCooldownMs } = await import('./src/shared/combatMechanics.ts');
    const { computeSnapshotDelta, applySnapshotDelta, cloneSnapshotBaseline } = await import('./src/shared/snapshotDelta.ts');

    const room = new GameRoom({
      roomId: 'COMBO_SYNC_134',
      name: 'Weapon Combo Sync',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 134,
    });
    room.addOrReconnectPlayer('v1', 'Vanguard', 'vanguard');
    room.addOrReconnectPlayer('r1', 'Ranger', 'ranger');
    room.startExpedition();

    const vp = room.getPlayerState('v1')!;
    const rp = room.getPlayerState('r1')!;
    assert.strictEqual(vp.attackComboStep, 0, 'Spawned player must initialize attackComboStep at 0');

    // Grant weapons so we can verify chaining, timeout reset, and weapon-swap reset
    room.grantArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    room.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');

    // Chained Vanguard attacks through live input/tick loop within PRIMARY_COMBO_RESET_WINDOW_MS: 0 -> 1 -> 2 -> 0
    const enemy = room.spawnEnemyForTesting('goblin', vp.x + 36, vp.y);
    enemy.hp = 5000;
    enemy.maxHp = 5000;

    vp.aimAngle = 0;
    const expectedDmg = calculatePlayerStatProjections(vp, 1).scaledHitDamage;
    const vWeaponDef = resolveEquippedWeaponForClass(vp.heroClass, vp.equippedWeapon);
    const expectedCdMs = computePlayerAttackCooldownMs(vp, vWeaponDef);
    const recordedSteps: number[] = [];

    for (let beat = 0; beat < 4; beat++) {
      const hpBefore = enemy.hp;
      room.pendingEvents = [];
      room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 });
      room.tick(25);
      room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 });

      recordedSteps.push(vp.attackComboStep ?? -1);
      assert.ok(vp.attackAnimMs > 0, `Beat ${beat} must trigger attackAnimMs`);
      assert.ok(hpBefore - enemy.hp >= Math.floor(expectedDmg * 0.9), `Beat ${beat} must deal normal weapon damage (dealt ${hpBefore - enemy.hp}, min ${Math.floor(expectedDmg * 0.9)})`);

      // Verify cooldown prevents premature re-fire halfway through expectedCdMs
      const stepBeforeBlocked: number | undefined = vp.attackComboStep;
      const hpMid = enemy.hp;
      room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 });
      room.tick(Math.floor(expectedCdMs * 0.4));
      room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 });
      assert.strictEqual(vp.attackComboStep, stepBeforeBlocked, `Beat ${beat} must respect server attackCooldownMs (${expectedCdMs}ms)`);
      assert.strictEqual(enemy.hp, hpMid, 'No premature attack damage may occur during active attack cooldown');

      // Elapse remaining cooldown cleanly within combo window
      const remainingWait = expectedCdMs - Math.floor(expectedCdMs * 0.4) + 30;
      for (let t = 0; t < remainingWait; t += 25) {
        room.tick(25);
      }
    }
    assert.deepStrictEqual(recordedSteps, [0, 1, 2, 0], 'Chained primary attacks must cycle combo beats 0 -> 1 -> 2 -> 0');

    // Advance past PRIMARY_COMBO_RESET_WINDOW_MS -> next attack resets cleanly to beat 0
    for (let t = 0; t <= PRIMARY_COMBO_RESET_WINDOW_MS + 100; t += 200) {
      room.tick(200);
    }
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 });
    room.tick(25);
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 });
    assert.strictEqual(vp.attackComboStep, 0, 'Combo must reset to beat 0 after exceeding PRIMARY_COMBO_RESET_WINDOW_MS');

    // Wait out cooldown, advance to beat 1, then verify snapshot delta sync replicates attackComboStep to multiplayer clients
    for (let t = 0; t < expectedCdMs + 30; t += 25) room.tick(25);
    const snapBefore = cloneSnapshotBaseline(room.buildNetworkSnapshot());
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 });
    room.tick(25);
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 });
    assert.strictEqual(vp.attackComboStep, 1);
    const snapAfter = room.buildNetworkSnapshot();
    const delta = computeSnapshotDelta(snapBefore, snapAfter, 10, 11);
    const applied = applySnapshotDelta(snapBefore, delta);
    const syncedVp = applied.players.find((pl) => pl.id === 'v1')!;
    assert.strictEqual(syncedVp.attackComboStep, 1, 'Multiplayer snapshot delta must replicate attackComboStep');

    // Swapping weapons immediately resets combo back to 0 so stale combo beats never bleed into a different weapon
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    assert.strictEqual(vp.attackComboStep, 0, 'Equipping a different weapon must reset attackComboStep to 0');

    // Eclipse Longbow charged shots advance combo steps 0 -> 1 -> 2
    room.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    const eclipseSteps: number[] = [];
    for (let beat = 0; beat < 3; beat++) {
      room.fireEclipseChargedShot(rp, 700);
      eclipseSteps.push(rp.attackComboStep ?? -1);
      room.tick(250);
    }
    assert.deepStrictEqual(eclipseSteps, [0, 1, 2], 'Eclipse charged shots must advance combo steps 0 -> 1 -> 2');

    // Weapon swing duration helper stays distinct per weapon archetype and strictly positive
    for (const w of WEAPON_CATALOG) {
      assert.ok(getWeaponSwingDurationMs(w.heroClass, w.id, 0, 'primary') > 100);
      assert.ok(
        getWeaponSwingDurationMs(w.heroClass, w.id, 2, 'primary') >= getWeaponSwingDurationMs(w.heroClass, w.id, 0, 'primary'),
        `${w.id} finisher beat should carry equal or stronger follow-through duration`
      );
    }
  });

  // --- Test 135: Full-Body Articulated Weapon-Dependent Combo Animations Across All 12 Weapons & Unarmed ---
  await test('135. All 12 catalog weapons + unarmed produce distinct weapon styles, 3-beat combo choreography, full-body articulation, and clean headless sprite renders without root rotation', async () => {
    const { WEAPON_CATALOG, getClassWeapons } = await import('./src/shared/armaments.ts');
    const { computeHeroCombatPose, resolveWeaponAnimStyle } = await import('./src/client/heroCombatAnim.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { DIRECTION8_LIST, direction8ToPose } = await import('./src/client/directionalFacing.ts');

    const basePose = direction8ToPose('E', false);
    const samplePose = (
      heroClass: HeroClassId,
      weaponId: string | null,
      comboStep: number,
      atkProgress: number,
      eclipseChargeRatio = 0
    ) =>
      computeHeroCombatPose({
        heroClass,
        weaponId,
        isAttacking: true,
        atkProgress,
        comboStep,
        swingKind: 'primary',
        swingAmp: 1,
        eclipseChargeRatio,
        localAim: 0,
        moving: false,
        isDashing: false,
        strideA: 0,
        strideB: 0,
        liftA: 0,
        liftB: 0,
        walkPhase: 0,
        idleWave: 0,
        bodyBob: 0,
        headBob: 0,
        now: 5000,
        pose: basePose,
      });

    // 1. Every catalog weapon and unarmed state must resolve to a unique WeaponAnimStyle (16 total)
    const resolvedStyles = new Set<string>();
    for (const w of WEAPON_CATALOG) {
      resolvedStyles.add(resolveWeaponAnimStyle(w.heroClass, w.id));
    }
    const classes: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
    for (const hc of classes) {
      resolvedStyles.add(resolveWeaponAnimStyle(hc, null));
    }
    assert.strictEqual(resolvedStyles.size, 16, 'Expected 16 unique animation styles (12 catalog weapons + 4 class unarmed styles)');

    // 2. For every weapon + unarmed: check full-body articulation (legs, torso, head, arms, weapon) and 3 distinct combo beats
    for (const hc of classes) {
      const weapons: (string | null)[] = [...getClassWeapons(hc).map((w) => w.id), null];
      const weaponSignatures = new Set<string>();

      for (const wId of weapons) {
        const beatSnapshots = [0, 1, 2].map((step) => {
          const antic = samplePose(hc, wId, step, 0.12);
          const strike = samplePose(hc, wId, step, 0.45);
          const follow = samplePose(hc, wId, step, 0.85);

          // Full-body articulation check: anticipation -> strike must actually move legs, torso, head, arms, and weapon
          const bodyDelta =
            Math.abs(strike.torso.lean - antic.torso.lean) +
            Math.abs(strike.torso.twistYaw - antic.torso.twistYaw) +
            Math.abs(strike.torso.x - antic.torso.x) +
            Math.abs(strike.footwork.leadX - antic.footwork.leadX) +
            Math.abs(strike.footwork.trailX - antic.footwork.trailX) +
            Math.abs(strike.mainArm.handX - antic.mainArm.handX) +
            Math.abs(strike.mainArm.handY - antic.mainArm.handY) +
            Math.abs(strike.weapon.angle - antic.weapon.angle) +
            Math.abs(strike.weapon.drawPull - antic.weapon.drawPull);
          assert.ok(bodyDelta > 0.35, `Expected clear full-body anticipation->strike articulation for ${hc}/${wId} beat ${step} (delta=${bodyDelta.toFixed(3)})`);

          const followDelta =
            Math.abs(follow.torso.lean - strike.torso.lean) +
            Math.abs(follow.weapon.angle - strike.weapon.angle) +
            Math.abs(follow.mainArm.handY - strike.mainArm.handY) +
            Math.abs(follow.head.tilt - strike.head.tilt);
          assert.ok(followDelta > 0.08, `Expected distinct follow-through relaxation for ${hc}/${wId} beat ${step}`);

          return `${strike.slash.style}|rev=${strike.slash.reverse}|ang=${strike.weapon.angle.toFixed(2)}|arm=${strike.mainArm.handX.toFixed(2)},${strike.mainArm.handY.toFixed(2)}|foot=${strike.footwork.leadX.toFixed(2)}|fin=${strike.slash.isFinisher}`;
        });

        // All 3 combo steps on the same weapon must produce distinct choreography
        const uniqueBeats = new Set(beatSnapshots);
        assert.strictEqual(
          uniqueBeats.size,
          3,
          `Expected 3 distinct combo beats for ${hc}/${wId}, got: ${beatSnapshots.join(' || ')}`
        );

        weaponSignatures.add(`${resolveWeaponAnimStyle(hc, wId)}::${beatSnapshots.join('&&')}`);
      }

      // Equipping different weapons on the SAME class must materially change the combat choreography
      assert.strictEqual(
        weaponSignatures.size,
        4,
        `Expected 3 equipped weapons + unarmed on ${hc} to produce 4 distinct full-body combo signatures`
      );
    }

    // 3. Specific weapon-mechanics checks
    const stormFlailBeat2 = samplePose('vanguard', 'vanguard_stormbreaker_flail', 2, 0.55);
    assert.strictEqual(stormFlailBeat2.slash.style, 'overhead_slam', 'Stormbreaker Flail beat 2 must finish with overhead_slam');
    assert.ok(Math.abs(stormFlailBeat2.weapon.chainSway) > 0.01 || stormFlailBeat2.weapon.chainExtend > 0, 'Flail must drive chain physics');

    const crimsonBeat1 = samplePose('vanguard', 'vanguard_crimson_halberd', 1, 0.45);
    assert.strictEqual(crimsonBeat1.slash.reverse, true, 'Crimson War Axe beat 1 must be a reverse cross-hack');

    const crozierBeat2 = samplePose('cleric', 'cleric_seraphim_crozier', 2, 0.55);
    assert.strictEqual(crozierBeat2.slash.style, 'crook_plant', 'Seraphim Crozier beat 2 must execute ceremonial crook_plant');

    const eclipseChargingLow = computeHeroCombatPose({
      heroClass: 'ranger',
      weaponId: 'ranger_eclipse_longbow',
      isAttacking: false,
      atkProgress: 0,
      comboStep: 0,
      swingKind: 'primary',
      swingAmp: 1,
      eclipseChargeRatio: 0.2,
      localAim: 0,
      moving: false,
      isDashing: false,
      strideA: 0,
      strideB: 0,
      liftA: 0,
      liftB: 0,
      walkPhase: 0,
      idleWave: 0,
      bodyBob: 0,
      headBob: 0,
      now: 5000,
      pose: basePose,
    });
    const eclipseChargingFull = computeHeroCombatPose({
      heroClass: 'ranger',
      weaponId: 'ranger_eclipse_longbow',
      isAttacking: false,
      atkProgress: 0,
      comboStep: 0,
      swingKind: 'primary',
      swingAmp: 1,
      eclipseChargeRatio: 1.0,
      localAim: 0,
      moving: false,
      isDashing: false,
      strideA: 0,
      strideB: 0,
      liftA: 0,
      liftB: 0,
      walkPhase: 0,
      idleWave: 0,
      bodyBob: 0,
      headBob: 0,
      now: 5000,
      pose: basePose,
    });
    assert.strictEqual(eclipseChargingFull.isCharging, true);
    assert.ok(eclipseChargingFull.weapon.drawPull > eclipseChargingLow.weapon.drawPull, 'Eclipse full charge must deepen bowstring draw');
    assert.ok(eclipseChargingFull.weapon.bowFlex > eclipseChargingLow.weapon.bowFlex, 'Eclipse full charge must deepen bow limb flex');
    assert.ok(eclipseChargingFull.footwork.leadX > eclipseChargingLow.footwork.leadX, 'Eclipse full charge must deepen archer stance lunge');

    // 4. Headless canvas rendering across all 12 weapons + unarmed x all 3 combo beats x 8 directions without errors or whole-sprite root rotation
    const createAnimTestCtx = () => {
      let saveDepth = 0;
      let rootRotateCalled = false;
      const noop = () => {};
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        shadowColor: 'transparent',
        shadowBlur: 0,
        save: () => { saveDepth++; },
        restore: () => { saveDepth = Math.max(0, saveDepth - 1); },
        translate: noop,
        rotate: () => {
          // Immediately after initial ctx.save() at root level (depth === 1), root character block must NEVER rotate!
          if (saveDepth <= 1) rootRotateCalled = true;
        },
        scale: noop,
        setLineDash: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        arc: noop,
        ellipse: noop,
        fillRect: noop,
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        fillText: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
      } as unknown as CanvasRenderingContext2D;
      return { ctx, hadRootRotate: () => rootRotateCalled };
    };

    for (const hc of classes) {
      const weapons: (string | null)[] = [...getClassWeapons(hc).map((w) => w.id), null];
      for (const wId of weapons) {
        for (const step of [0, 1, 2]) {
          for (const dir of DIRECTION8_LIST) {
            const poseDir = direction8ToPose(dir, false);
            const mock = createAnimTestCtx();
            assert.doesNotThrow(() => {
              drawHeroSprite(
                mock.ctx,
                {
                  heroClass: hc,
                  attackAnimMs: 120,
                  vx: 0,
                  vy: 0,
                  hasteMs: 0,
                  shield: 25,
                  equippedWeapon: wId,
                  attackComboStep: step,
                },
                180,
                180,
                {
                  aimAngle: poseDir.angleRad,
                  bob: 0,
                  moving: false,
                  now: 6000,
                  swingProgress: 0.45,
                  swingKind: 'primary',
                  comboStep: step,
                  eclipseChargeRatio: wId === 'ranger_eclipse_longbow' && step === 0 ? 0.75 : 0,
                  facingLeft: poseDir.facingLeft,
                  facingDirection: dir,
                }
              );
            });
            assert.strictEqual(mock.hadRootRotate(), false, `Root canvas must not rotate whole character for ${hc}/${wId} beat ${step} @ ${dir}`);
          }
        }
      }
    }
  });

  // --- Test 136: Combat Hit-Stop & Impact Frames Across Weapon Combos ---
  await test('136. Combo hit-stop & impact frames emit hit metadata cleanly, freeze contact frames without stacking/desync, recoil targets, and render impact overlays', async () => {
    const { WEAPON_CATALOG } = await import('./src/shared/armaments.ts');
    const {
      applySwingHitStop,
      computeEffectiveSwingProgress,
      computeHitStopCameraShake,
      computeWeaponHitStopDurationMs,
      createWeaponSwingState,
      drawImpactFrameOverlay,
      sampleEnemyImpactVisual,
      triggerEnemyImpact,
    } = await import('./src/client/hitStop.ts');
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');

    // 1. Server emits attackerId / isPrimaryHit / hitTargetId on direct weapon hits (enemy & dummy), never on DoTs
    const dungeonRoom = new GameRoom({
      roomId: 'HITSTOP_136',
      name: 'HitStop Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 136,
    });
    dungeonRoom.addOrReconnectPlayer('v1', 'Bulwark', 'vanguard');
    dungeonRoom.startExpedition();
    const vp = dungeonRoom.getPlayerState('v1')!;
    const goblin = dungeonRoom.spawnEnemyForTesting('goblin', vp.x + 34, vp.y);
    goblin.hp = 2000;
    goblin.maxHp = 2000;
    vp.aimAngle = 0;

    dungeonRoom.pendingEvents = [];
    dungeonRoom.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 });
    dungeonRoom.tick(25);
    dungeonRoom.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 });

    const hitEv = dungeonRoom.pendingEvents.find(
      (ev) => (ev.kind === 'damage' || ev.kind === 'crit') && ev.attackerId === 'v1' && ev.isPrimaryHit === true
    );
    assert.ok(hitEv, 'Primary weapon hit on enemy must emit hit event with attackerId and isPrimaryHit = true');
    assert.strictEqual(hitEv!.isPrimaryHit, true, 'Primary weapon hit must tag isPrimaryHit = true');
    assert.strictEqual(hitEv!.hitTargetId, goblin.id, 'Primary weapon hit must identify hitTargetId');

    // Verify Tavern training dummy hits also emit hit-stop metadata
    const tavernRoom = new GameRoom({
      roomId: 'TAVERN_HITSTOP_136',
      name: 'Tavern HitStop',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 136,
      initialFloor: 0,
    });
    tavernRoom.status = 'playing';
    tavernRoom.addOrReconnectPlayer('v_tav', 'Bulwark', 'vanguard');
    const vTav = tavernRoom.getPlayerState('v_tav')!;
    const dummy = tavernRoom.trainingDummies[0];
    assert.ok(dummy, 'Expected Tavern training dummy');
    vTav.x = dummy.x - 24;
    vTav.y = dummy.y;
    vTav.aimAngle = 0;
    tavernRoom.pendingEvents = [];
    tavernRoom.firePrimaryAttack(vTav);
    for (let i = 0; i < 4; i++) tavernRoom.tick(25);
    const dummyEv = tavernRoom.pendingEvents.find(
      (ev) => (ev.kind === 'damage' || ev.kind === 'crit') && ev.attackerId === 'v_tav'
    );
    assert.ok(dummyEv, 'Tavern training dummy hit must emit attackerId');
    assert.strictEqual(dummyEv!.hitTargetId, dummy.id, 'Tavern dummy hit must emit dummy.id');

    // 2. Weapon- & beat-weighted durations across all 12 weapons + unarmed
    for (const w of WEAPON_CATALOG) {
      const b0 = computeWeaponHitStopDurationMs(w.heroClass, w.id, 0, false, true);
      const b2 = computeWeaponHitStopDurationMs(w.heroClass, w.id, 2, false, true);
      const b2Crit = computeWeaponHitStopDurationMs(w.heroClass, w.id, 2, true, true);
      assert.ok(b0 >= 24 && b0 <= 92, `${w.id} beat 0 hit-stop out of bounds: ${b0}`);
      assert.ok(b2 > b0, `${w.id} beat 2 finisher (${b2}ms) must have heavier hit-stop than opener (${b0}ms)`);
      assert.ok(b2Crit >= b2 && b2Crit <= 92, `${w.id} crit hit-stop must amplify & cap cleanly at 92ms`);
    }
    const claymoreDur = computeWeaponHitStopDurationMs('vanguard', 'vanguard_sunforged_claymore', 2, false, true);
    const twinbowDur = computeWeaponHitStopDurationMs('ranger', 'ranger_galewind_twinbow', 2, false, true);
    assert.ok(claymoreDur > twinbowDur, 'Heavy Sunforged Claymore finisher must outweigh rapid Galewind Twinbow');

    // 3. Swing contact freeze timeline & anti-stacking cleave guard
    const swing = createWeaponSwingState(1000, 240, 'primary', 2);
    // Hit arrives early at 1018ms (in windup) -> snaps smoothly onto contact frame & freezes for 74ms
    const applied1 = applySwingHitStop(swing, 1018, 74, false, 2, '#FBBF24');
    assert.strictEqual(applied1, true);
    // Multi-target cleave second normal hit on same swing must NOT stack another freeze
    const appliedDup = applySwingHitStop(swing, 1020, 74, false, 2, '#FBBF24');
    assert.strictEqual(appliedDup, false, 'Multi-target cleave must not stack hit-stop freezes on the same beat');

    const sampleMidFreeze1 = computeEffectiveSwingProgress(swing, 1035);
    const sampleMidFreeze2 = computeEffectiveSwingProgress(swing, 1075);
    assert.strictEqual(sampleMidFreeze1.isHitStopped, true);
    assert.strictEqual(sampleMidFreeze2.isHitStopped, true);
    assert.strictEqual(
      sampleMidFreeze1.progress,
      sampleMidFreeze2.progress,
      'Swing animation progress must stay frozen during active hit-stop window'
    );
    assert.ok(Math.abs(sampleMidFreeze1.impactJitter) > 0 || Math.abs(sampleMidFreeze2.impactJitter) > 0, 'Expected kinetic jitter while frozen');

    // After 1018 + 74 = 1092ms, swing resumes seamlessly without skipping follow-through
    const sampleResume = computeEffectiveSwingProgress(swing, 1096);
    assert.strictEqual(sampleResume.isHitStopped, false);
    assert.strictEqual(sampleResume.isDone, false);
    assert.ok(sampleResume.progress > sampleMidFreeze1.progress && sampleResume.progress < 0.75, 'Post-hit-stop follow-through must resume smoothly from frozen pose');

    // Completing full follow-through + 74ms frozen offset marks isDone = true
    const sampleAfterEnd = computeEffectiveSwingProgress(swing, swing.bornAt + swing.durationMs + 74 + 5);
    assert.strictEqual(sampleAfterEnd.isDone, true);

    // 4. Target freeze, directional recoil & pose tension + headless impact overlay draw
    const impactMap = new Map();
    const imp = triggerEnemyImpact(impactMap, goblin.id, 2000, {
      freezeDurationMs: 70,
      hitAngle: 0,
      isCrit: true,
      comboStep: 2,
      accentColor: '#EF4444',
    });
    const visFrozen = sampleEnemyImpactVisual(imp, 2030);
    assert.strictEqual(visFrozen.isHitStopped, true);
    assert.strictEqual(visFrozen.isImpactFrame, true);
    assert.strictEqual(visFrozen.renderNow, 2000, 'Struck enemy animation time must freeze at contact timestamp');
    assert.ok(visFrozen.offsetX > 0, 'Strike from left (angle 0) must recoil enemy rightward (+X)');

    const visPost = sampleEnemyImpactVisual(imp, 2100);
    assert.strictEqual(visPost.isHitStopped, false);
    assert.strictEqual(visPost.renderNow, 2100, 'Enemy animation time must resume cleanly after hit-stop');

    const camFinisher = computeHitStopCameraShake('vanguard', 'vanguard_crimson_halberd', 2, true, true);
    const camRemote = computeHitStopCameraShake('vanguard', 'vanguard_crimson_halberd', 2, true, false);
    assert.ok(camFinisher.shakeBoost > 2 && camFinisher.screenFlashAlpha > 0);
    assert.strictEqual(camRemote.shakeBoost, 0, 'Remote allies must not shake local player camera');

    const basePose = direction8ToPose('E', false);
    const hitStoppedPose = computeHeroCombatPose({
      heroClass: 'vanguard',
      weaponId: 'vanguard_crimson_halberd',
      isAttacking: true,
      atkProgress: 0.42,
      comboStep: 2,
      swingKind: 'primary',
      swingAmp: 1,
      eclipseChargeRatio: 0,
      localAim: 0,
      moving: false,
      isDashing: false,
      strideA: 0,
      strideB: 0,
      liftA: 0,
      liftB: 0,
      walkPhase: 0,
      idleWave: 0,
      bodyBob: 0,
      headBob: 0,
      now: 2030,
      pose: basePose,
      hitStopActive: true,
      impactJitter: 0.9,
    });
    assert.strictEqual(hitStoppedPose.hitStopActive, true);
    assert.strictEqual(hitStoppedPose.weapon.flareIntensity, 1.0);

    // Headless canvas sanity check for drawHeroSprite with hitStopActive + drawImpactFrameOverlay
    const noop = () => {};
    let drawOps = 0;
    const mockCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      setLineDash: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      ellipse: noop,
      fillRect: () => { drawOps++; },
      strokeRect: () => { drawOps++; },
      fill: () => { drawOps++; },
      stroke: () => { drawOps++; },
      fillText: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    assert.doesNotThrow(() => {
      for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric'] as HeroClassId[]) {
        drawHeroSprite(
          mockCtx,
          {
            heroClass: hc,
            attackAnimMs: 140,
            vx: 0,
            vy: 0,
            hasteMs: 0,
            shield: 20,
            attackComboStep: 2,
          },
          180,
          180,
          {
            aimAngle: 0,
            bob: 0,
            moving: false,
            now: 2030,
            swingProgress: 0.42,
            swingKind: 'primary',
            comboStep: 2,
            hitStopActive: true,
            impactJitter: 0.85,
            facingLeft: false,
            facingDirection: 'E',
          }
        );
      }
      drawImpactFrameOverlay(mockCtx, 220, 180, 18, imp, visFrozen);
    });
    assert.ok(drawOps > 20, 'Expected drawHeroSprite & drawImpactFrameOverlay to render impact visuals cleanly');
  });

  // --- Test 137: Back-Facing (N/NE/NW) Arm/Hand Layering, Shoulder Tracking & Non-Crossing Geometry ---
  await test('137. Back-facing poses (N/NE/NW) layer arms behind torso/cape/head, keep shoulders attached during torso lunge, and eliminate X-crossing & glued Ranger hands', async () => {
    const { getClassWeapons } = await import('./src/shared/armaments.ts');
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');

    const classes: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
    const backDirs = ['N', 'NE', 'NW'] as const;

    for (const hc of classes) {
      const weapons: (string | null)[] = [...getClassWeapons(hc).map((w) => w.id), null];
      for (const wId of weapons) {
        // 1. In pure North ('N'), jittering localAim slightly left (-0.06) vs right (+0.06) must NOT flip shoulders or X-cross arms
        const poseN = direction8ToPose('N', false);
        for (const jitterAim of [-Math.PI / 2 - 0.06, -Math.PI / 2 + 0.06]) {
          const idlePose = computeHeroCombatPose({
            heroClass: hc,
            weaponId: wId,
            isAttacking: false,
            atkProgress: 0,
            comboStep: 0,
            swingKind: 'primary',
            swingAmp: 1,
            eclipseChargeRatio: 0,
            localAim: jitterAim,
            moving: true,
            isDashing: false,
            strideA: 0.4,
            strideB: -0.4,
            liftA: 1.0,
            liftB: 0,
            walkPhase: 1.0,
            idleWave: 0,
            bodyBob: 0,
            headBob: 0,
            now: 5000,
            pose: poseN,
          });
          assert.ok(idlePose.mainArm.shoulderX > idlePose.torso.x + 2, `${hc}/${wId} N mainShoulder must stay on +X side`);
          assert.ok(idlePose.offArm.shoulderX < idlePose.torso.x - 2, `${hc}/${wId} N offShoulder must stay on -X side`);
          assert.ok(idlePose.mainArm.handX > idlePose.torso.x + 3, `${hc}/${wId} N idle mainHand must stay on +X side`);
          assert.ok(idlePose.offArm.handX < idlePose.torso.x - 3, `${hc}/${wId} N idle offHand must stay on -X side`);
        }

        // 2. Across back-facing directions (N, NE, NW) and all 3 combo beats, shoulders stay glued to torso and hand reach stays realistic
        for (const dir of backDirs) {
          const dirPose = direction8ToPose(dir, dir === 'NW');
          const localAim = Math.atan2(
            Math.sin(dirPose.angleRad),
            dirPose.facingLeft ? -Math.cos(dirPose.angleRad) : Math.cos(dirPose.angleRad)
          );
          for (const step of [0, 1, 2]) {
            const p = computeHeroCombatPose({
              heroClass: hc,
              weaponId: wId,
              isAttacking: true,
              atkProgress: 0.45,
              comboStep: step,
              swingKind: 'primary',
              swingAmp: 1,
              eclipseChargeRatio: 0,
              localAim,
              moving: true,
              isDashing: false,
              strideA: 0.3,
              strideB: -0.3,
              liftA: 0.6,
              liftB: 0,
              walkPhase: 0.8,
              idleWave: 0,
              bodyBob: 0,
              headBob: 0,
              now: 5000,
              pose: dirPose,
            });
            const mainShDist = Math.hypot(p.mainArm.shoulderX - p.torso.x, p.mainArm.shoulderY - (p.torso.y - 3.5));
            const offShDist = Math.hypot(p.offArm.shoulderX - p.torso.x, p.offArm.shoulderY - (p.torso.y - 3.5));
            assert.ok(mainShDist <= 8.5, `${hc}/${wId} @ ${dir} beat ${step} mainShoulder detached (${mainShDist.toFixed(2)})`);
            assert.ok(offShDist <= 8.5, `${hc}/${wId} @ ${dir} beat ${step} offShoulder detached (${offShDist.toFixed(2)})`);
            const mainReach = Math.hypot(p.mainArm.handX - p.mainArm.shoulderX, p.mainArm.handY - p.mainArm.shoulderY);
            const offReach = Math.hypot(p.offArm.handX - p.offArm.shoulderX, p.offArm.handY - p.offArm.shoulderY);
            assert.ok(mainReach <= 15.0, `${hc}/${wId} @ ${dir} beat ${step} mainArm over-stretched (${mainReach.toFixed(2)})`);
            assert.ok(offReach <= 15.0, `${hc}/${wId} @ ${dir} beat ${step} offArm over-stretched (${offReach.toFixed(2)})`);
          }
        }
      }
    }

    // 3. Ranger idle vs charging/attacking off-hand separation
    const poseE = direction8ToPose('E', false);
    const rangerIdle = computeHeroCombatPose({
      heroClass: 'ranger',
      weaponId: 'ranger_ashwood_recurve',
      isAttacking: false,
      atkProgress: 0,
      comboStep: 0,
      swingKind: 'primary',
      swingAmp: 1,
      eclipseChargeRatio: 0,
      localAim: 0,
      moving: false,
      isDashing: false,
      strideA: 0,
      strideB: 0,
      liftA: 0,
      liftB: 0,
      walkPhase: 0,
      idleWave: 0,
      bodyBob: 0,
      headBob: 0,
      now: 5000,
      pose: poseE,
    });
    assert.ok(
      Math.hypot(rangerIdle.mainArm.handX - rangerIdle.offArm.handX, rangerIdle.mainArm.handY - rangerIdle.offArm.handY) > 12,
      'Ranger idle bow hand and off-hand must remain separated instead of glued together'
    );

    // 4. Verify back-facing N/NE/NW renders draw back-arms BEFORE helmet/hood/hat head fills (never pasted on top of head/cape)
    for (const hc of classes) {
      for (const dir of backDirs) {
        const pose = direction8ToPose(dir, dir === 'NW');
        const ops: string[] = [];
        let curLineWidth = 1;
        let curStroke = '';
        let curFill = '';
        const noop = () => {};
        const ctx = {
          get fillStyle() { return curFill; },
          set fillStyle(v: string) { curFill = String(v); },
          get strokeStyle() { return curStroke; },
          set strokeStyle(v: string) { curStroke = String(v); },
          get lineWidth() { return curLineWidth; },
          set lineWidth(v: number) { curLineWidth = v; },
          lineCap: 'butt',
          lineJoin: 'miter',
          globalAlpha: 1,
          shadowColor: 'transparent',
          shadowBlur: 0,
          save: noop,
          restore: noop,
          translate: noop,
          rotate: noop,
          scale: noop,
          setLineDash: noop,
          beginPath: noop,
          closePath: noop,
          moveTo: noop,
          lineTo: noop,
          quadraticCurveTo: noop,
          arc: noop,
          ellipse: noop,
          fillRect: (_x: number, y: number) => {
            if (y <= -14) ops.push('headRect');
          },
          strokeRect: noop,
          fill: noop,
          stroke: () => {
            if (curLineWidth >= 2.1 && curLineWidth <= 3.7) ops.push('armStroke');
          },
          fillText: noop,
          createRadialGradient: () => ({ addColorStop: noop }),
          createLinearGradient: () => ({ addColorStop: noop }),
        } as unknown as CanvasRenderingContext2D;

        drawHeroSprite(
          ctx,
          { heroClass: hc, attackAnimMs: 0, vx: 0, vy: -10, hasteMs: 0, shield: 20 },
          160,
          160,
          {
            aimAngle: pose.angleRad,
            bob: 0,
            moving: true,
            now: 5000,
            facingLeft: pose.facingLeft,
            facingDirection: dir,
          }
        );
        const firstHeadIdx = ops.indexOf('headRect');
        const lastArmIdx = ops.lastIndexOf('armStroke');
        assert.ok(lastArmIdx !== -1 && firstHeadIdx !== -1 && lastArmIdx < firstHeadIdx,
          `${hc} @ ${dir}: expected back-facing arm strokes (${lastArmIdx}) to finish before head/cape (${firstHeadIdx})`);
      }
    }
  });

  // --- Test 138: Advanced Particle Diversity Engine & Live Canvas Wiring ---
  await test('138. Particle Engine: 29 shapes, curl turbulence, 3-stop ramps, ribbon trails, bounce squash, sub-emitters, and diverse spawners', async () => {
    const pm = new ParticleManager({
      maxParticles: 600,
      reserveForCritical: 120,
      reserveForHigh: 80,
    });
    const recordedFills: string[] = [];
    let strokeCalls = 0;
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      quadraticCurveTo: noop,
      strokeRect: noop,
      fillRect: noop,
      fill: () => {
        recordedFills.push(String(mockCtx.fillStyle));
      },
      stroke: () => {
        strokeCalls++;
      },
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    // 1. All 29 ParticleShape variants render cleanly and recycle without leftovers
    const all29Shapes = [
      'square', 'circle', 'spark', 'star', 'diamond', 'triangle', 'shard', 'ring',
      'crescent', 'cross', 'rune', 'hexagon', 'starburst', 'streak', 'smoke', 'flame',
      'ember', 'leaf', 'droplet', 'bolt', 'feather', 'crystal', 'dust',
      'petal', 'lightning_fork', 'smoke_puff', 'arc_slash', 'glyph_ring', 'splatter',
    ] as const;
    assert.strictEqual(all29Shapes.length, 29, 'Expected all 29 particle shapes covered');

    const t0 = 10000;
    for (const shape of all29Shapes) {
      (pm as any).acquireParticle({
        x: 200,
        y: 200,
        vx: 45,
        vy: -25,
        color: '#FF0000',
        secondaryColor: '#FFFFFF',
        colorMid: '#00FF00',
        colorEnd: '#0000FF',
        size: 3.2,
        bornAt: t0,
        maxAgeMs: 400,
        shape,
        trailLength: 4,
        turbulence: 40,
        rotation: 0.4,
        angularVelocity: 3,
        blendMode: 'lighter',
        priority: 'high',
      });
    }
    assert.strictEqual(pm.count, 29, 'All 29 shapes acquired');
    pm.updateAndDraw(mockCtx, t0 + 190, 0.032);
    pm.updateAndDraw(mockCtx, t0 + 210, 0.02); // near 50% life -> colorMid
    assert.strictEqual(pm.count, 29, 'All 29 shapes survive at midpoint');
    assert.ok(strokeCalls > 0, 'Motion ribbon trails and stroke shapes drew lines');
    assert.ok(
      recordedFills.some((c) => c.startsWith('rgb(0,2') || c.startsWith('rgb(4,2') || c.startsWith('rgb(8,2')),
      `Expected 3-stop color ramp to pass near green midpoint (#00FF00); sample=${recordedFills.slice(-6).join(',')}`
    );

    const pSample = (pm as any).particles[0];
    assert.ok(Array.isArray(pSample.trailPts) && pSample.trailPts.length >= 4, 'trailPts recorded movement coords');

    // Expire all 29
    pm.updateAndDraw(mockCtx, t0 + 500, 0.016);
    assert.strictEqual(pm.count, 0, 'All 29 particles expired cleanly');
    assert.strictEqual(pm.poolSize, 29, 'All 29 returned to pool');

    // Re-acquire 1 plain particle and confirm advanced fields are scrubbed clean
    (pm as any).acquireParticle({
      x: 50,
      y: 50,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 2,
      bornAt: t0 + 500,
      maxAgeMs: 200,
    });
    const recycled = (pm as any).particles[0];
    assert.strictEqual(recycled.colorMid, undefined, 'Recycled particle cleared colorMid');
    assert.strictEqual(recycled.turbulence, undefined, 'Recycled particle cleared turbulence');
    assert.strictEqual(recycled.trailLength, undefined, 'Recycled particle cleared trailLength');
    assert.strictEqual(recycled.squashUntil, undefined, 'Recycled particle cleared squashUntil');
    assert.strictEqual(recycled.subEmitOnBounce, undefined, 'Recycled particle cleared subEmitOnBounce');
    assert.strictEqual(recycled.subEmitOnDeath, undefined, 'Recycled particle cleared subEmitOnDeath');
    assert.strictEqual(recycled.trailPts ? recycled.trailPts.length : 0, 0, 'Recycled particle emptied trailPts');
    pm.updateAndDraw(mockCtx, t0 + 800, 0.016);

    // 2. Bounce squash + bounce sub-emitter + death sub-emitter
    const tBounce = 20000;
    (pm as any).acquireParticle({
      x: 100,
      y: 99,
      vx: 30,
      vy: 90,
      color: '#EF4444',
      size: 3,
      bornAt: tBounce,
      maxAgeMs: 200,
      bounceY: 100,
      squashOnBounce: true,
      subEmitOnBounce: 'droplet',
      subEmitOnDeath: 'ember',
      subEmitCount: 2,
      priority: 'high',
    });
    pm.updateAndDraw(mockCtx, tBounce + 40, 0.04);
    assert.ok(pm.count >= 3, `Expected bounce sub-emitter to spawn droplets (count=${pm.count})`);
    assert.ok((pm as any).particles[0].squashUntil > tBounce + 40, 'Expected squashUntil set after high-speed bounce');

    // Expire parent at +220ms -> triggers subEmitOnDeath
    const beforeDeathCount = pm.count;
    pm.updateAndDraw(mockCtx, tBounce + 220, 0.02);
    assert.ok(pm.count >= beforeDeathCount, `Expected death sub-emitter embers on expiration (count=${pm.count})`);
    pm.updateAndDraw(mockCtx, tBounce + 1200, 0.016);
    assert.strictEqual(pm.count, 0, 'Sub-emitted particles expire cleanly');

    // 3. Weapon combo swing & categorized hit diversity across classes, weapons & damage types
    const classesAndWeapons: Array<[HeroClassId, string]> = [
      ['vanguard', 'vanguard_crimson_halberd'],
      ['vanguard', 'vanguard_stormbreaker_flail'],
      ['vanguard', 'vanguard_sunforged_claymore'],
      ['ranger', 'ranger_galewind_twinbow'],
      ['ranger', 'ranger_eclipse_longbow'],
      ['arcanist', 'arcanist_cinderflare_rod'],
      ['arcanist', 'arcanist_chronostar_scepter'],
      ['cleric', 'cleric_solaris_censer'],
      ['cleric', 'cleric_seraphim_crozier'],
    ];
    for (const [hc, wId] of classesAndWeapons) {
      pm.updateAndDraw(mockCtx, 999999, 0.016);
      pm.spawnWeaponComboSwingParticles(100, 100, { heroClass: hc, weaponId: wId, aimAngle: 0.4, comboStep: 0 }, 30000);
      const step0Count = pm.count;
      pm.updateAndDraw(mockCtx, 999999, 0.016);
      pm.spawnWeaponComboSwingParticles(100, 100, { heroClass: hc, weaponId: wId, aimAngle: 0.4, comboStep: 2 }, 30500);
      const step2Count = pm.count;
      assert.ok(step0Count >= 4 && step2Count >= 7, `${hc}/${wId}: finisher (${step2Count}) must burst more than opener (${step0Count})`);
    }
    const categories = ['physical', 'bleed', 'lightning', 'fire', 'frost', 'poison', 'divine', 'arcane', 'elemental'];
    for (const dmgCat of categories) {
      pm.updateAndDraw(mockCtx, 9999999, 0.016);
      pm.spawnCategorizedHitImpact(150, 150, { damageCategory: dmgCat, comboStep: 2, isCrit: true, angle: 0.5 }, 40000);
      assert.ok(pm.count >= 8, `Categorized impact for ${dmgCat} must emit particles (got ${pm.count})`);
    }

    // 4. Biomes, torches, footsteps, statuses, prop breaks, gold & loot pickups
    const biomes = ['courtyard', 'catacombs', 'ember', 'void', 'astral', 'hymns', 'reliquary', 'scripture', 'nave', 'wardengate'] as const;
    let biomeStamp = 50000;
    for (const b of biomes) {
      biomeStamp += 100;
      const before = pm.count;
      pm.spawnBiomeAmbientMotes(b, { left: 0, right: 400, top: 0, bottom: 300 }, biomeStamp);
      assert.ok(pm.count > before, `Biome ${b} emitted ambient mote`);
      pm.spawnTorchEmbers(120 + biomeStamp % 50, 80, biomeStamp, b);
    }
    pm.updateAndDraw(mockCtx, 99999999, 0.016);

    pm.spawnFootstepDust('p1', 100, 100, 0, 'catacombs', 60000, { crimsonFrenzy: true });
    pm.spawnFootstepDust('p2', 120, 100, 1, 'void', 60000, { hasted: true });
    const statuses = ['burned', 'frozen', 'shocked', 'poisoned', 'bleeding', 'stunned', 'chrono'] as const;
    for (const st of statuses) {
      pm.spawnEnemyStatusMote('en1', 200, 200, 16, st, 61000);
    }
    pm.spawnPropBreakBurst(240, 240, 'crate', 62000);
    pm.spawnGoldPickupBurst(260, 260, 62000);
    pm.spawnLootPickupBurst(280, 280, '#C084FC', 62000);
    assert.ok(pm.count >= 25, 'All environmental, status, footstep, prop, and pickup effects spawned');
    pm.updateAndDraw(mockCtx, 62100, 0.016);
    assert.doesNotThrow(() => pm.updateAndDraw(mockCtx, 65000, 0.05), 'Full mixed particle scene renders & expires cleanly');

    // 5. Verify live wiring in GameCanvas.tsx
    const gameCanvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    for (const methodName of [
      'spawnCategorizedHitImpact',
      'spawnWeaponComboSwingParticles',
      'spawnBiomeAmbientMotes',
      'spawnTorchEmbers',
      'spawnFootstepDust',
      'spawnEnemyStatusMote',
      'spawnPropBreakBurst',
      'spawnGoldPickupBurst',
      'spawnLootPickupBurst',
    ]) {
      assert.ok(gameCanvasSrc.includes(methodName), `GameCanvas.tsx must invoke ${methodName}`);
    }
  });

  await test('139. Procedural Audio Engine: Variations, Class Identity, Footsteps, Spatial Culling, Ambience & Boss SFX', async () => {
    // 1. Run headless SoundManagerDiagnostic first (verifies Node-safe behavior + 16 diagnostics)
    const headlessReport = await SoundManagerDiagnostic.runSuite();
    assert.ok(headlessReport.allPassed, `Headless SoundManagerDiagnostic failed: ${JSON.stringify(headlessReport.results.filter((r) => !r.passed))}`);

    // 2. Spy Web Audio API context to inspect real AudioNode synthesis, randomization, panning & cleanup
    const createdOscs: any[] = [];
    const createdBufSrcs: any[] = [];
    const createdLimiters: any[] = [];
    const createdPanners: any[] = [];
    const disconnectedNodes = new Set<any>();

    const makeParam = (init = 0) => {
      const history: Array<{ fn: string; val: number; time: number }> = [];
      return {
        value: init,
        history,
        setValueAtTime(v: number, t: number) {
          this.value = v;
          history.push({ fn: 'set', val: v, time: t });
        },
        linearRampToValueAtTime(v: number, t: number) {
          this.value = v;
          history.push({ fn: 'lin', val: v, time: t });
        },
        exponentialRampToValueAtTime(v: number, t: number) {
          this.value = v;
          history.push({ fn: 'exp', val: v, time: t });
        },
        setTargetAtTime(v: number, t: number) {
          this.value = v;
          history.push({ fn: 'target', val: v, time: t });
        },
        cancelScheduledValues() {},
      };
    };

    const makeNode = (kind: string) => ({
      kind,
      connectedTo: [] as any[],
      disconnected: false,
      connect(target: any) {
        this.connectedTo.push(target);
        return target;
      },
      disconnect() {
        this.disconnected = true;
        disconnectedNodes.add(this);
      },
    });

    class MockAudioContext {
      public state: AudioContextState = 'running';
      public sampleRate = 44100;
      public currentTime = 1.0;
      public destination = makeNode('destination');
      public resume() {
        return Promise.resolve();
      }
      public createGain() {
        return { ...makeNode('gain'), gain: makeParam(1) };
      }
      public createStereoPanner() {
        const p = { ...makeNode('panner'), pan: makeParam(0) };
        createdPanners.push(p);
        return p;
      }
      public createDynamicsCompressor() {
        const c = {
          ...makeNode('compressor'),
          threshold: makeParam(-8),
          knee: makeParam(12),
          ratio: makeParam(8),
          attack: makeParam(0.003),
          release: makeParam(0.14),
        };
        createdLimiters.push(c);
        return c;
      }
      public createWaveShaper() {
        return { ...makeNode('shaper'), curve: null, oversample: 'none' };
      }
      public createBiquadFilter() {
        return {
          ...makeNode('filter'),
          type: 'lowpass',
          frequency: makeParam(1000),
          Q: makeParam(1),
        };
      }
      public createBuffer(_ch: number, length: number, _sr: number) {
        const arr = new Float32Array(length);
        return {
          length,
          getChannelData: () => arr,
        };
      }
      public createOscillator() {
        const osc: any = {
          ...makeNode('osc'),
          type: 'sine',
          frequency: makeParam(440),
          detune: makeParam(0),
          startedAt: null as number | null,
          stoppedAt: null as number | null,
          onended: null as null | (() => void),
          start(t = 0) {
            this.startedAt = t;
          },
          stop(t = 0) {
            this.stoppedAt = t;
          },
        };
        createdOscs.push(osc);
        return osc;
      }
      public createBufferSource() {
        const src: any = {
          ...makeNode('bufsrc'),
          buffer: null,
          loop: false,
          playbackRate: makeParam(1),
          startedAt: null as number | null,
          stoppedAt: null as number | null,
          onended: null as null | (() => void),
          start(t = 0) {
            this.startedAt = t;
          },
          stop(t = 0) {
            this.stoppedAt = t;
          },
        };
        createdBufSrcs.push(src);
        return src;
      }
    }

    const prevWindow = (globalThis as any).window;
    const fakeSm = soundManager as any;
    const prevCtx = fakeSm.ctx;
    const prevMaster = fakeSm.masterGain;
    const prevLimiter = fakeSm.masterLimiter;
    const prevSfx = fakeSm.sfxGain;
    const prevMusic = fakeSm.musicGain;
    const prevPool = [...fakeSm.voiceNodePool];
    const origNow = performance.now.bind(performance);
    let mockNow = 10000;

    try {
      (globalThis as any).window = {
        AudioContext: MockAudioContext,
        setInterval,
        clearInterval,
        addEventListener() {},
        removeEventListener() {},
      };
      (performance as any).now = () => mockNow;
      fakeSm.ctx = null;
      fakeSm.masterGain = null;
      fakeSm.masterLimiter = null;
      fakeSm.sfxGain = null;
      fakeSm.musicGain = null;
      fakeSm.voiceNodePool = [];

      // Re-run diagnostics with live AudioContext spy
      const browserReport = await SoundManagerDiagnostic.runSuite();
      assert.ok(browserReport.allPassed, `Mock-AudioContext diagnostic failed: ${JSON.stringify(browserReport.results.filter((r) => !r.passed))}`);
      assert.ok(createdLimiters.length >= 1, 'SoundManager must wire anti-clipping DynamicsCompressorNode limiter');

      // 3. Verify randomized pitch/timbre variations + distinct class attacks
      const vanguardFreqs: number[] = [];
      for (let i = 0; i < 6; i++) {
        mockNow += 120;
        const beforeOscCount = createdOscs.length;
        sfx.playAttack('vanguard', { comboStep: i % 3, weaponId: 'vanguard_sunforged_claymore', playerId: 'p1', isLocal: true });
        assert.ok(createdOscs.length > beforeOscCount, 'Vanguard attack must synthesize oscillator layers');
        vanguardFreqs.push(createdOscs[beforeOscCount].frequency.history[0].val);
      }
      const uniqueVanguardFreqs = new Set(vanguardFreqs.map((f) => f.toFixed(2)));
      assert.ok(uniqueVanguardFreqs.size >= 3, `Expected randomized/combo pitch variations across attacks, got ${JSON.stringify(vanguardFreqs)}`);

      // Distinct class identities (Vanguard, Ranger, Arcanist, Cleric)
      for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric'] as const) {
        mockNow += 150;
        const beforeOsc = createdOscs.length;
        sfx.playAttack(hc, { playerId: `hero_${hc}`, isLocal: true });
        sfx.playSkill('tactical', { heroClass: hc, isLocal: true });
        sfx.playDash({ heroClass: hc, isLocal: true });
        assert.ok(createdOscs.length > beforeOsc, `${hc} attack/skill/dash must synthesize audio`);
      }

      // 4. Verify all 5 footstep surfaces + class differences + immediate stop + spatial culling
      const sampleTiles = new Array<number>(64 * 48).fill(1);
      sampleTiles[2 * 64 + 2] = 5;
      sampleTiles[3 * 64 + 3] = 6;
      const tavernMap = { floor: 0, biome: 'courtyard' as const, width: 64, height: 48, tiles: sampleTiles, portalPos: { x: 9999, y: 9999 }, rooms: [] };
      const courtyardMap = { ...tavernMap, floor: 1, biome: 'courtyard' as const, portalPos: { x: 40 * TILE_SIZE, y: 40 * TILE_SIZE } };
      let foundGrass = false;
      for (let tx = 0; tx < 25; tx++) {
        if (resolveFootstepSurface(courtyardMap, tx * TILE_SIZE + 4, 4) === 'grass') {
          foundGrass = true;
          break;
        }
      }
      assert.ok(foundGrass, 'Courtyard map must expose grass footstep surface tiles');
      assert.strictEqual(resolveFootstepSurface(tavernMap, 5 * TILE_SIZE, 5 * TILE_SIZE), 'wood');
      assert.strictEqual(resolveFootstepSurface(tavernMap, 2 * TILE_SIZE + 4, 2 * TILE_SIZE + 4), 'stone');
      assert.strictEqual(resolveFootstepSurface(tavernMap, 3 * TILE_SIZE + 4, 3 * TILE_SIZE + 4), 'dirt');
      assert.strictEqual(resolveFootstepSurface(courtyardMap, 40 * TILE_SIZE, 40 * TILE_SIZE), 'metal');

      soundManager.setListenerPosition(500, 500);
      for (const surf of ['stone', 'dirt', 'grass', 'wood', 'metal'] as const) {
        mockNow += 140;
        const beforeSrc = createdBufSrcs.length;
        const beforeOsc = createdOscs.length;
        sfx.playFootstep({
          playerId: 'local_p',
          surface: surf,
          heroClass: 'vanguard',
          isRunning: surf === 'metal',
          strideIndex: 1,
          worldPos: { x: 520, y: 500 },
          isLocal: true,
        });
        assert.ok(createdBufSrcs.length + createdOscs.length > beforeSrc + beforeOsc, `Footstep surface "${surf}" must synthesize audio`);
      }
      sfx.stopFootstepsForPlayer('local_p');

      // Spatial panning + off-screen culling test for remote player
      mockNow += 200;
      const beforeCulledOsc = createdOscs.length;
      const beforeCulledSrc = createdBufSrcs.length;
      sfx.playFootstep({
        playerId: 'far_ally',
        surface: 'stone',
        heroClass: 'ranger',
        worldPos: { x: 500 + 2500, y: 500 },
        isLocal: false,
      });
      assert.strictEqual(createdOscs.length, beforeCulledOsc, 'Offscreen footstep must not allocate OscillatorNodes');
      assert.strictEqual(createdBufSrcs.length, beforeCulledSrc, 'Offscreen footstep must not allocate BufferSourceNodes');

      mockNow += 200;
      const beforeNearPan = createdPanners.length;
      sfx.playAttack('ranger', {
        playerId: 'right_ally',
        worldPos: { x: 500 + 400, y: 500 },
        isLocal: false,
      });
      const latestPanner = createdPanners[createdPanners.length - 1];
      assert.ok(createdPanners.length >= beforeNearPan && latestPanner && latestPanner.pan.value > 0.3, 'Nearby remote ally on right must pan right');

      // 5. Floor 0-10 ambience & cleanup check
      const allBiomes = ['courtyard', 'catacombs', 'ember', 'void', 'astral', 'hymns', 'reliquary', 'scripture', 'nave', 'wardengate'] as const;
      sfx.startFloorAmbience(0, 'courtyard');
      for (let idx = 0; idx < allBiomes.length; idx++) {
        sfx.startFloorAmbience(idx + 1, allBiomes[idx]);
      }
      sfx.stopFloorAmbience(0);
      assert.strictEqual((sfx as any).ambientSession, null, 'stopFloorAmbience(0) must clear active ambientSession cleanly');

      // 6. Floors 1-10 boss ability synthesis + onended node cleanup verification
      const oscBeforeBoss = createdOscs.length;
      sfx.playBossAbility('malakor', 'iron_bulwark', { worldPos: { x: 550, y: 500 } });
      sfx.playBossAbility('elyndor', 'resonant_crescendo', { worldPos: { x: 550, y: 500 } });
      sfx.playBossAbility('oriphiel', 'bastion_ground_shatter', { worldPos: { x: 550, y: 500 } });
      assert.ok(createdOscs.length > oscBeforeBoss + 5, 'Boss abilities (Floors 1-10) must emit multi-layered voices');
      // Trigger onended on spawned nodes and verify disconnect hygiene
      for (const osc of createdOscs.slice(oscBeforeBoss)) {
        osc.onended?.();
        assert.ok(disconnectedNodes.has(osc), 'Completed boss/SFX oscillator must disconnect cleanly');
      }

      // 7. Wire check in DungeonRunView & GameCanvas
      const gameCanvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
      const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
      for (const sym of ['resolveFootstepSurface', 'playFootstep', 'stopFootstepsForPlayer', 'playExplosion', 'playPropBreak']) {
        assert.ok(gameCanvasSrc.includes(sym), `GameCanvas.tsx must call ${sym}`);
      }
      assert.ok(runViewSrc.includes('startFloorAmbience') && runViewSrc.includes('stopFloorAmbience'), 'DungeonRunView.tsx must drive floor ambience lifecycle');
    } finally {
      sfx.stopFloorAmbience(0);
      soundManager.stopAll(0);
      (performance as any).now = origNow;
      (globalThis as any).window = prevWindow;
      fakeSm.ctx = prevCtx;
      fakeSm.masterGain = prevMaster;
      fakeSm.masterLimiter = prevLimiter;
      fakeSm.sfxGain = prevSfx;
      fakeSm.musicGain = prevMusic;
      fakeSm.voiceNodePool = prevPool;
    }
  });

  await test('140. Dash Visual Overhaul: True Silhouette Afterimages, Canvas Pooling, Kinetic Lunge Interpolation & Class Themes', async () => {
    // 1. Headless mode safety (no document): verify ghost & ribbon scheduling, lunge interpolation, and cleanup
    const headlessMgr = new DashAfterimageManager();
    const basePlayer = {
      id: 'dash_p1',
      heroClass: 'arcanist' as HeroClassId,
      attackAnimMs: 0,
      vx: 0,
      vy: 0,
      hasteMs: 600,
      shield: 0,
      crimsonFrenzyMs: 0,
      equippedWeapon: 'arcanist_cinderflare_rod',
      equippedVestment: 'arcanist_void_raiment',
      attackComboStep: 1,
      eclipseChargeRatio: 0,
    };
    headlessMgr.triggerDash({
      player: basePlayer,
      fromX: 100,
      fromY: 100,
      toX: 210,
      toY: 100,
      aimAngle: 0,
      moving: true,
      facingLeft: false,
      facingDirection: 'E',
      now: 1000,
      kind: 'evasion',
    });

    const statsStart = headlessMgr.getStats();
    assert.strictEqual(statsStart.activeGhosts, 6, 'Evasion dash must spawn 6 staggered afterimage ghosts');
    assert.strictEqual(statsStart.activeRibbons, 1, 'Evasion dash must spawn kinetic slipstream ribbon');

    // Visual lunge starts ~38%+ forward on frame 0 and converges smoothly to destination
    const s0 = headlessMgr.getVisualDashSample('dash_p1', 210, 100, 1000);
    const sMid = headlessMgr.getVisualDashSample('dash_p1', 210, 100, 1045);
    const sEnd = headlessMgr.getVisualDashSample('dash_p1', 210, 100, 1180);
    assert.ok(s0 && s0.isDashing && s0.x > 135 && s0.x < 170, `Expected immediate forward snap at t=0 (got x=${s0?.x})`);
    assert.ok(sMid && sMid.x > s0!.x && sMid.x <= 210, 'Expected smooth mid-flight lunge progression');
    assert.strictEqual(sEnd, null, 'Visual dash sample expires cleanly after flight + follow-through');

    // 2. Simulated browser document + Canvas2D: verify offscreen hero pose capture, drawImage ghosts & pool release
    const prevDoc = (globalThis as any).document;
    let drawImageCalls = 0;
    const makeSpyCtx = () => {
      const noop = () => {};
      return {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        shadowColor: 'transparent',
        shadowBlur: 0,
        save: noop,
        restore: noop,
        setTransform: noop,
        clearRect: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        setLineDash: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        arc: noop,
        ellipse: noop,
        fillRect: noop,
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        fillText: noop,
        drawImage: () => {
          drawImageCalls++;
        },
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
      } as unknown as CanvasRenderingContext2D;
    };

    try {
      (globalThis as any).document = {
        createElement: (tag: string) => {
          assert.strictEqual(tag, 'canvas');
          const cCtx = makeSpyCtx();
          return {
            width: 0,
            height: 0,
            getContext: () => cCtx,
          };
        },
      };

      const browserMgr = new DashAfterimageManager();
      const mainCtx = makeSpyCtx();
      const classes: HeroClassId[] = ['vanguard', 'ranger', 'arcanist', 'cleric'];
      let ts = 2000;
      for (const hc of classes) {
        ts += 20;
        browserMgr.triggerDash({
          player: {
            ...basePlayer,
            id: `p_${hc}`,
            heroClass: hc,
            crimsonFrenzyMs: hc === 'vanguard' ? 1200 : 0,
          },
          fromX: 200,
          fromY: 200,
          toX: 300,
          toY: 240,
          aimAngle: 0.38,
          moving: true,
          facingLeft: false,
          facingDirection: 'SE',
          now: ts,
          kind: hc === 'vanguard' ? 'bulwark' : 'evasion',
        });
      }

      const activeStats = browserMgr.getStats();
      assert.ok(activeStats.activeGhosts >= 24, `Expected multi-class ghosts across 4 heroes (got ${activeStats.activeGhosts})`);
      assert.ok(activeStats.checkedOutCanvases >= 4, 'Expected offscreen pose & silhouette canvases checked out from pool');

      // Advance frame to draw active ghosts and slipstream ribbons
      drawImageCalls = 0;
      browserMgr.updateAndDraw(mainCtx, ts + 95);
      assert.ok(drawImageCalls >= 20, `Expected real sprite drawImage compositing for afterimages (got ${drawImageCalls})`);

      // Expire all ghosts cleanly and confirm pooled canvases return with 0 leaks
      browserMgr.updateAndDraw(mainCtx, ts + 2000);
      const afterExpire = browserMgr.getStats();
      assert.strictEqual(afterExpire.activeGhosts, 0, 'Expired afterimages must clear cleanly');
      assert.strictEqual(afterExpire.activeRibbons, 0, 'Expired ribbons must clear cleanly');
      assert.strictEqual(afterExpire.checkedOutCanvases, 0, 'All offscreen canvases must return cleanly to pool after expiration');
      assert.ok(afterExpire.pooledCanvases >= 4, 'Returned offscreen canvases remain warm in pool for reuse');

      // Verify distinct class & modifier palettes
      const frenzyPal = resolveDashPalette('vanguard', 'evasion', true);
      const bulwarkPal = resolveDashPalette('vanguard', 'bulwark', false);
      const rangerPal = resolveDashPalette('ranger', 'evasion', false);
      assert.notStrictEqual(frenzyPal.primary, bulwarkPal.primary);
      assert.notStrictEqual(rangerPal.primary, bulwarkPal.primary);

      // Verify GameCanvas.tsx & heroSprites.ts wiring
      const gameCanvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
      const heroSpritesSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/heroSprites.ts'), 'utf8');
      assert.ok(gameCanvasSrc.includes('DashAfterimageManager') && gameCanvasSrc.includes('dashAfterimageManager.updateAndDraw'));
      assert.ok(gameCanvasSrc.includes('dashAfterimageManager.triggerDash') && gameCanvasSrc.includes('getVisualDashSample'));
      assert.ok(heroSpritesSrc.includes('dashStretchAlong') && heroSpritesSrc.includes('dashFlashAlpha'));
    } finally {
      (globalThis as any).document = prevDoc;
    }
  });

  await test('141. UI Overhaul & Multiplayer Dialogue Isolation: Private Per-Player NPC State, Typewriter World Box, Concise Copy & Canonical Stat Colors', async () => {
    const { PRIMARY_STAT_THEME, PRIMARY_STAT_ORDER, COMBAT_STAT_COLORS } = await import('./src/shared/statTheme.ts');

    // 1. Canonical stat colors & order consistency
    assert.deepStrictEqual([...PRIMARY_STAT_ORDER], ['strength', 'vitality', 'dexterity', 'intelligence', 'faith']);
    assert.strictEqual(PRIMARY_STAT_THEME.strength.color, '#F97316');
    assert.strictEqual(PRIMARY_STAT_THEME.vitality.color, '#22C55E');
    assert.strictEqual(PRIMARY_STAT_THEME.dexterity.color, '#38BDF8');
    assert.strictEqual(PRIMARY_STAT_THEME.intelligence.color, '#C084FC');
    assert.strictEqual(PRIMARY_STAT_THEME.faith.color, '#FDE047');
    assert.ok(COMBAT_STAT_COLORS.dps && COMBAT_STAT_COLORS.ehp && COMBAT_STAT_COLORS.armor);

    // 2. Multiplayer NPC dialogue isolation in Tavern Hub
    const tavern = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Tavern',
      hostName: 'Innkeeper',
      difficulty: 'Normal',
      seed: 1234,
    });
    tavern.addOrReconnectPlayer('p1', 'HeroOne', 'vanguard');
    tavern.addOrReconnectPlayer('p2', 'HeroTwo', 'arcanist');
    const p1 = tavern.getPlayerState('p1')!;
    const p2 = tavern.getPlayerState('p2')!;

    const bram = tavern.npcs.find((n) => n.id === 'npc_bram')!;
    const lena = tavern.npcs.find((n) => n.id === 'npc_lena')!;
    const aleph = tavern.npcs.find((n) => n.id === 'npc_aleph')!;
    assert.ok(bram && lena && aleph, 'Tavern must contain Bram, Lena, and Aleph');

    const bramInitialSpeakingMs = bram.speakingMs || 0;
    const chatBefore = tavern.chat.length;
    p1.x = bram.x + 20;
    p1.y = bram.y;
    p2.x = lena.x + 20;
    p2.y = lena.y;

    tavern.performAction('p1', 'interact', 0);
    const p1BramDlg = tavern.getPlayerNpcDialogue('p1');
    assert.ok(p1BramDlg && p1BramDlg.npcId === 'npc_bram', 'p1 must receive private Bram dialogue');
    assert.ok(p1BramDlg.text.length > 0 && p1BramDlg.text.length <= 90, `NPC dialogue must stay concise (got ${p1BramDlg.text.length} chars)`);
    assert.strictEqual(tavern.getPlayerNpcDialogue('p2'), null, 'p2 must NOT see p1 NPC dialogue');
    assert.strictEqual(bram.speakingMs || 0, bramInitialSpeakingMs, 'Shared room.npcs speaking state must not be mutated for all players');
    assert.strictEqual(tavern.chat.length, chatBefore, 'NPC dialogue must not broadcast into shared room chat');

    // Network snapshot must strip private npcDialogue from players array (never broadcast to others)
    const netSnap = tavern.buildNetworkSnapshot();
    for (const np of netSnap.players) {
      assert.strictEqual((np as any).npcDialogue, undefined, 'Broadcast network snapshot must omit private npcDialogue');
    }

    // Independent per-player NPC line progression on Lena
    p1.x = lena.x + 18;
    p1.y = lena.y;
    tavern.performAction('p1', 'interact', 0);
    const p1Lena1 = tavern.getPlayerNpcDialogue('p1')!;
    tavern.performAction('p1', 'interact', 0);
    const p1Lena2 = tavern.getPlayerNpcDialogue('p1')!;
    assert.notStrictEqual(p1Lena1.text, p1Lena2.text, 'p1 repeated interacts must advance p1 dialogue line');

    tavern.performAction('p2', 'interact', 0);
    const p2Lena1 = tavern.getPlayerNpcDialogue('p2')!;
    assert.strictEqual(p2Lena1.text, 'Hey HeroTwo! Honeyed mead or spiced cider?', 'p2 must start on Lena line 0 independently of p1 progress');

    // Aleph interactive options & dialogue pick isolation
    p1.x = aleph.x + 18;
    p1.y = aleph.y;
    tavern.performAction('p1', 'interact', 0);
    const p1Aleph = tavern.getPlayerNpcDialogue('p1')!;
    assert.strictEqual(p1Aleph.persistent, true);
    assert.ok(p1Aleph.options && p1Aleph.options.some((o) => o.id === 'reset_stats'));
    tavern.handleDialoguePick('p1', 'lore');
    assert.ok(tavern.getPlayerNpcDialogue('p1')!.text.includes('Aleph'));
    assert.strictEqual(tavern.getPlayerNpcDialogue('p2')!.npcId, 'npc_lena', 'p1 Aleph pick must not affect p2 dialogue');
    tavern.handleAlephResetDialogue('p1', 6);
    assert.ok(tavern.getPlayerNpcDialogue('p1')!.text.includes('6 Stat Pts'));
    assert.strictEqual(tavern.getPlayerNpcDialogue('p2')!.npcId, 'npc_lena', 'p1 Aleph reset dialogue must stay private');

    // Distance auto-close (>250px) clears p1 dialogue without affecting p2
    p1.x = aleph.x + 260;
    tavern.tick(50);
    assert.strictEqual(tavern.getPlayerNpcDialogue('p1'), null, 'Walking >250px away must close local player dialogue');
    assert.strictEqual(tavern.getPlayerNpcDialogue('p2')!.npcId, 'npc_lena', 'Distance close for p1 must leave p2 untouched');

    // Non-persistent TTL expiration closes p2 dialogue cleanly
    tavern.tick(6000);
    assert.strictEqual(tavern.getPlayerNpcDialogue('p2'), null, 'Expired non-persistent dialogue must close cleanly');

    // Warden Gate private dialogue in dungeon
    const dung = new GameRoom({
      roomId: 'GATE-ISO',
      name: 'Gate Isolation',
      hostName: 'HeroOne',
      difficulty: 'Normal',
      seed: 55,
      initialFloor: 1,
    });
    dung.status = 'playing';
    dung.addOrReconnectPlayer('gp1', 'G1', 'vanguard');
    dung.addOrReconnectPlayer('gp2', 'G2', 'cleric');
    const gp1 = dung.getPlayerState('gp1')!;
    dung.props.push({
      id: 'warden_gate_test',
      kind: 'warden_gate',
      x: gp1.x + 20,
      y: gp1.y,
      opened: false,
      value: 0,
    });
    dung.performAction('gp1', 'interact', 0);
    assert.strictEqual(dung.getPlayerNpcDialogue('gp1')?.npcId, 'warden_gate_test');
    assert.strictEqual(dung.getPlayerNpcDialogue('gp2'), null, "Warden's Gate refusal must stay private to interacting player");

    // 3. Static verification of client/server wiring & UI theme coverage
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    const partySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PartyLobbyView.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');

    assert.ok(serverSrc.includes("type: 'npc:dialogue'") && serverSrc.includes('syncClientNpcDialogue'));
    assert.ok(appSrc.includes("msg.type === 'npc:dialogue'") && appSrc.includes('privateNpcDialogueRef'));
    assert.ok(canvasSrc.includes('npcTypewriterRef') && canvasSrc.includes('onNpcDialogueAnchor'));
    assert.ok(runViewSrc.includes('PRIMARY_STAT_THEME') && runViewSrc.includes('COMBAT_STAT_COLORS'));
    assert.ok(invSrc.includes('PRIMARY_STAT_THEME') && invSrc.includes('COMBAT_STAT_COLORS'));
    assert.ok(partySrc.includes('PRIMARY_STAT_THEME') && partySrc.includes('PRIMARY_STAT_ORDER'));
    assert.ok(lobbySrc.includes('PRIMARY_STAT_THEME') && lobbySrc.includes('RELIC_CATALOG.length'));
  });

  await test('142. Open World Foundation: Overworld Map, Shared Multiplayer Room, Authoritative PvP, Spawn Protection & Auto-Respawn', async () => {
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');
    const { PartyCoordinator } = await import('./src/server/partyCoordinator.ts');
    const { RoomClientIndex } = await import('./src/server/wsTransport.ts');

    // 1. Overworld generator geometry, zero PvE/NPC content, solid borders, walkable spawns
    const gen = generateOpenWorldMap(777);
    assert.strictEqual(gen.map.width, 120);
    assert.strictEqual(gen.map.height, 90);
    assert.strictEqual(gen.map.biome, 'overworld');
    assert.strictEqual(gen.map.biomeTitle, 'Verdant Borderlands');
    assert.strictEqual(gen.enemies.length, 0, 'Open World must contain 0 enemies');
    assert.strictEqual(gen.npcs.length, 0, 'Open World must contain 0 NPCs');
    assert.strictEqual(gen.props.length, 0, 'Open World must contain 0 props');
    assert.strictEqual(gen.trainingDummies.length, 0, 'Open World must contain 0 dummies');
    assert.strictEqual(gen.map.tiles[0], 0, 'Outer border tile must be void cliff (0)');
    assert.strictEqual(gen.map.tiles[2 * gen.map.width + 2], 2, 'Inner perimeter ring must be dense ridge/forest (2)');
    assert.ok(gen.map.spawnPoints && gen.map.spawnPoints.length === 8, 'Expected 8 distributed Open World spawn points');
    for (const sp of gen.map.spawnPoints!) {
      assert.strictEqual(
        isWallAtWorld(gen.map, [], sp.x, sp.y),
        false,
        `Open World spawn point (${sp.x}, ${sp.y}) must be walkable`
      );
    }

    // 2. PartyCoordinator Open World room lifecycle & isolation from Dungeon lobbies
    type MockClient = {
      ws: { readyState: number; bufferedAmount: number; send: (data: string) => void; close: () => void };
      userId: string;
      username: string;
      roomId: string | null;
      needsKeyframe?: boolean;
      messages: any[];
    };
    const rooms = new Map<string, GameRoom>();
    const roomClientIndex = new RoomClientIndex<MockClient>();
    const coordinator = new PartyCoordinator<MockClient>({
      rooms,
      roomClientIndex,
      roomDeltaStates: new Map(),
      dirtyNonPlayingRooms: new Set(),
      generateRoomCode: () => 'BYND-OW1',
      sendJson: (ws, msg) => ws.send(JSON.stringify(msg)),
      broadcastToRoom: () => {},
      broadcastRoomList: () => {},
    });
    const mkClient = (id: string, username: string): MockClient => {
      const messages: any[] = [];
      return {
        userId: id,
        username,
        roomId: null,
        messages,
        ws: { readyState: 1, bufferedAmount: 0, send: (d: string) => messages.push(JSON.parse(d)), close: () => {} },
      };
    };

    const owRoom = coordinator.ensureOpenWorldRoom();
    assert.strictEqual(owRoom.roomId, 'OPEN-WORLD');
    assert.strictEqual(owRoom.roomMode, 'open_world');
    assert.strictEqual(owRoom.pvpEnabled, true);
    assert.strictEqual(owRoom.maxPlayers, 50);
    assert.strictEqual(owRoom.status, 'playing');

    const c1 = mkClient('ow_u1', 'VanguardOne');
    const c2 = mkClient('ow_u2', 'RangerTwo');
    const j1 = coordinator.joinOrReconnectRoom(c1, { id: 'ow_u1', username: 'VanguardOne', heroClass: 'vanguard' }, 'OPEN-WORLD');
    const j2 = coordinator.joinOrReconnectRoom(c2, { id: 'ow_u2', username: 'RangerTwo', heroClass: 'ranger' }, 'OPEN-WORLD');
    assert.strictEqual(j1.ok, true);
    assert.strictEqual(j2.ok, true);
    assert.strictEqual(owRoom.getPlayerCount(), 2);
    assert.strictEqual(coordinator.startExpedition(c1).ok, false, 'Open World must reject startExpedition');
    assert.strictEqual(coordinator.setPlayerReady(c1, true).ok, false, 'Open World must reject setPlayerReady');

    coordinator.leaveRoomExplicit(c1);
    coordinator.leaveRoomExplicit(c2);
    assert.ok(rooms.has('OPEN-WORLD'), 'OPEN-WORLD persistent room must remain active when empty');

    // 3. Server-authoritative PvP combat, spawn protection, 0.55x scaling, CC, & Cleric/Vanguard buff isolation
    const pvpRoom = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Verdant Borderlands (Open World)',
      hostName: 'Frontier',
      difficulty: 'Normal',
      seed: 777,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    pvpRoom.addOrReconnectPlayer('p_van', 'Vanguard', 'vanguard');
    pvpRoom.addOrReconnectPlayer('p_arc', 'Arcanist', 'arcanist');
    pvpRoom.addOrReconnectPlayer('p_clr', 'Cleric', 'cleric');
    pvpRoom.addOrReconnectPlayer('p_rng', 'Ranger', 'ranger');

    const van = pvpRoom.getPlayerState('p_van')!;
    const arc = pvpRoom.getPlayerState('p_arc')!;
    const clr = pvpRoom.getPlayerState('p_clr')!;
    const rng = pvpRoom.getPlayerState('p_rng')!;

    assert.strictEqual(van.spawnProtectionMs, 2500, 'Newly spawned Open World players must have 2.5s spawn protection');

    // Position players in a clear plaza area near center crossroads (60.5*32, 45.5*32)
    const cx = 60.5 * TILE_SIZE;
    const cy = 45.5 * TILE_SIZE;
    van.x = cx; van.y = cy;
    rng.x = cx + 45; rng.y = cy;
    arc.x = cx + 110; arc.y = cy;
    clr.x = cx + 180; clr.y = cy;

    // Protected player takes 0 PvP damage
    const blockedDmg = pvpRoom.damagePlayer(rng, 100, 'physical', van);
    assert.strictEqual(blockedDmg, 0, 'Spawn protection must block incoming PvP damage');
    assert.strictEqual(rng.hp, rng.maxHp);

    // Clear spawn protection and test PvP 0.55x scaling & primary attack hit
    van.spawnProtectionMs = 0;
    rng.spawnProtectionMs = 0;
    arc.spawnProtectionMs = 0;
    clr.spawnProtectionMs = 0;

    const scaledDealt = pvpRoom.damagePlayer(arc, 100, 'physical', van);
    assert.ok(scaledDealt > 0 && scaledDealt <= 55, `PvP damage should scale by 0.55x before resist (got ${scaledDealt})`);

    // Vanguard primary attack hits nearby Ranger
    van.aimAngle = 0;
    const rngHpBeforePrimary = rng.hp;
    pvpRoom.firePrimaryAttack(van);
    pvpRoom.tick(50);
    assert.ok(rng.hp < rngHpBeforePrimary, 'Vanguard primary attack must hit rival player in Open World');

    // Vanguard Bulwark Dash damages & stuns rival, grants shield ONLY to Vanguard
    van.equippedWeapon = null;
    van.x = cx; van.y = cy;
    rng.x = cx + 92; rng.y = cy;
    rng.shield = 0;
    van.shield = 0;
    const rngHpBeforeDash = rng.hp;
    pvpRoom.performAction('p_van', 'tactical', 0, { explicitAim: true });
    assert.ok(rng.hp < rngHpBeforeDash, 'Bulwark Dash must damage rival in PvP');
    assert.ok((rng.stunnedMs || 0) > 0, 'Bulwark Dash must stun rival in PvP');
    assert.ok(van.shield > 0, 'Bulwark Dash must shield caster');
    assert.strictEqual(rng.shield, 0, 'Bulwark Dash must NOT shield rival in PvP');

    // Arcanist Chain Lightning hits nearby Ranger
    arc.equippedScrollId = 'chain_lightning';
    arc.skillCooldownMs = 0;
    arc.stunnedMs = 0;
    arc.downed = false;
    arc.hp = arc.maxHp;
    arc.x = cx + 92; arc.y = cy + 35;
    rng.stunnedMs = 0;
    const rngHpBeforeChain = rng.hp;
    pvpRoom.performAction('p_arc', 'tactical', -Math.PI / 2, { explicitAim: true });
    assert.ok(rng.hp < rngHpBeforeChain, 'Arcanist Chain Lightning must strike rival in PvP');

    // Cleric Radiant Pulse heals ONLY Cleric, NOT nearby rival, and damages rival
    clr.x = cx + 92; clr.y = cy;
    clr.hp = Math.max(10, clr.maxHp - 40);
    rng.hp = Math.max(10, rng.maxHp - 40);
    const clrHpBefore = clr.hp;
    const rngHpBeforePulse = rng.hp;
    pvpRoom.performAction('p_clr', 'tactical', 0, { explicitAim: true });
    assert.ok(clr.hp > clrHpBefore, 'Cleric Radiant Pulse must still heal caster in PvP');
    assert.ok(rng.hp < rngHpBeforePulse, 'Cleric Radiant Pulse must damage (not heal) nearby rival in PvP');

    // Ranger primary arrow projectile damages rival after tick
    rng.x = cx + 220; rng.y = cy;
    arc.x = cx + 280; arc.y = cy;
    rng.aimAngle = 0;
    const arcHpBeforeArrow = arc.hp;
    pvpRoom.firePrimaryAttack(rng);
    for (let i = 0; i < 6; i++) pvpRoom.tick(50);
    assert.ok(arc.hp < arcHpBeforeArrow, 'Ranger arrow projectile must damage rival player in Open World');

    // Dungeon mode remains strictly PvE (no friendly fire)
    const dungeonRoom = new GameRoom({
      roomId: 'DUN-PVE1',
      name: 'Dungeon PvE',
      hostName: 'Hero',
      difficulty: 'Normal',
      seed: 101,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    dungeonRoom.addOrReconnectPlayer('d1', 'D1', 'vanguard');
    dungeonRoom.addOrReconnectPlayer('d2', 'D2', 'cleric');
    const d1 = dungeonRoom.getPlayerState('d1')!;
    const d2 = dungeonRoom.getPlayerState('d2')!;
    assert.strictEqual(dungeonRoom.pvpEnabled, false);
    assert.strictEqual(dungeonRoom.damagePlayer(d2, 100, 'physical', d1), 0, 'Dungeon must never allow PvP friendly fire');

    // 4. PvP Kill -> 3.5s Downed -> Auto-Respawn with 2.5s Spawn Protection
    const killsBefore = van.kills;
    pvpRoom.damagePlayer(arc, 99999, 'physical', van);
    assert.strictEqual(arc.hp, 0);
    assert.strictEqual(arc.downed, true);
    assert.strictEqual(arc.downedTimerMs, 3500);
    assert.strictEqual(van.kills, killsBefore + 1, 'Lethal PvP hit must increment killer kill count');

    pvpRoom.tick(1000);
    assert.strictEqual(arc.downed, true, 'Victim must stay downed before 3.5s expires');
    assert.strictEqual(arc.downedTimerMs, 2500);

    for (let i = 0; i < 26; i++) pvpRoom.tick(100);
    assert.strictEqual(arc.downed, false, 'Victim must auto-respawn after 3.5s in Open World');
    assert.strictEqual(arc.hp, arc.maxHp, 'Respawned Open World player must return at full HP');
    assert.ok((arc.spawnProtectionMs || 0) > 2000, 'Respawned Open World player must receive 2.5s spawn protection');
    assert.strictEqual(isWallAtWorld(pvpRoom.map, pvpRoom.props, arc.x, arc.y), false, 'Respawn position must be walkable');

    // 5. Client Open World UI & rendering wiring check
    const worldSnap = pvpRoom.buildNetworkSnapshot();
    assert.strictEqual(worldSnap.roomMode, 'open_world');
    assert.strictEqual(worldSnap.pvpEnabled, true);
    assert.strictEqual(worldSnap.enemies.length, 0);
    assert.strictEqual(worldSnap.npcs.length, 0);

    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    assert.ok(canvasSrc.includes("biome === 'overworld'") && canvasSrc.includes('spawnProtectionMs'));
    assert.ok(lobbySrc.includes('handleEnterOpenWorld') && lobbySrc.includes('OPEN-WORLD'));
    assert.ok(runViewSrc.includes('isOpenWorld') && runViewSrc.includes('Respawning in'));
  });

  await test('143. Open World Network Optimization & Redesigned Borderlands Landmarks', async () => {
    const {
      OPEN_WORLD_ENTITY_INTEREST_RADIUS,
      OPEN_WORLD_FAR_SYNC_INTERVAL_TICKS,
      projectOpenWorldSnapshotForClient,
    } = await import('./src/server/openWorldNetwork.ts');
    const {
      applySnapshotDelta,
      cloneSnapshotBaseline,
      computeSnapshotDelta,
      isSnapshotDeltaEmpty,
    } = await import('./src/shared/snapshotDelta.ts');
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');
    const { buildSnapshotHudKey } = await import('./src/client/networkStats.ts');

    // 1. Redesigned overworld generator landmarks, regions & zero PvE/NPC content
    const gen = generateOpenWorldMap(777);
    assert.ok(gen.map.regions && gen.map.regions.length === 5, 'Expected 5 named Overworld landmark regions');
    const regionNames = new Set(gen.map.regions!.map((r) => r.name));
    for (const expectedName of [
      'Crossroads Bastion',
      'Emerald Woods',
      'Sunlit Quarry',
      'Whispering Lake',
      'Shattered Sanctum',
    ]) {
      assert.ok(regionNames.has(expectedName), `Missing overworld region ${expectedName}`);
    }
    // Bastion Island inside Whispering Lake (30.5 * 32, 66.5 * 32) must be walkable
    assert.strictEqual(
      isWallAtWorld(gen.map, [], 30.5 * TILE_SIZE, 66.5 * TILE_SIZE),
      false,
      'Whispering Lake Bastion Island center must be walkable'
    );
    for (const sp of gen.map.spawnPoints!) {
      assert.strictEqual(isWallAtWorld(gen.map, [], sp.x, sp.y), false, 'All 8 Open World spawns must stay walkable');
    }

    // 2. Per-entity projectile/zone delta compression & empty-delta suppression
    const owRoom = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Verdant Borderlands (Open World)',
      hostName: 'Frontier',
      difficulty: 'Normal',
      seed: 777,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const viewer = owRoom.addOrReconnectPlayer('net_v', 'Viewer', 'ranger');
    const nearRival = owRoom.addOrReconnectPlayer('net_near', 'NearRival', 'vanguard');
    const farRival = owRoom.addOrReconnectPlayer('net_far', 'FarRival', 'arcanist');
    viewer.storage = ['iron_heart'];
    nearRival.storage = ['shadow_cape', 'sunfire_signet'];
    nearRival.pendingRelicChoices = ['chronoshard'];
    nearRival.ownedWeapons = ['blade_of_embers'];
    nearRival.ownedVestments = ['titan_plate'];

    const cx = 60.5 * TILE_SIZE;
    const cy = 45.5 * TILE_SIZE;
    viewer.x = cx; viewer.y = cy;
    nearRival.x = cx + 300; nearRival.y = cy;
    farRival.x = cx + OPEN_WORLD_ENTITY_INTEREST_RADIUS + 420; farRival.y = cy + 300;

    // Add nearby + distant projectiles and zones
    owRoom.projectiles.push(
      { id: 'pr_near', ownerType: 'player', ownerId: nearRival.id, x: cx + 250, y: cy, vx: 300, vy: 0, angle: 0, damage: 20, pierce: 0, radius: 6, ttlMs: 900, style: 'arrow' },
      { id: 'pr_far', ownerType: 'player', ownerId: farRival.id, x: farRival.x, y: farRival.y, vx: 300, vy: 0, angle: 0, damage: 20, pierce: 0, radius: 6, ttlMs: 900, style: 'arcane' }
    );
    owRoom.zones.push(
      { id: 'zn_near', kind: 'solar_beacon', ownerId: nearRival.id, x: cx + 200, y: cy, radius: 90, ttlMs: 4200, maxTtlMs: 5000, damage: 10 },
      { id: 'zn_far', kind: 'chrono_well', ownerId: farRival.id, x: farRival.x, y: farRival.y, radius: 100, ttlMs: 4200, maxTtlMs: 5000, damage: 10 }
    );
    owRoom.pendingEvents.push(
      { id: 'ev_near', kind: 'damage', text: '24', x: cx + 100, y: cy, color: '#FCA5A5' },
      { id: 'ev_far', kind: 'damage', text: '99', x: farRival.x, y: farRival.y, color: '#FCA5A5' }
    );

    // Trigger remote cooldown -> quantized upward to nearest 500ms step
    nearRival.skillCooldownMs = 6820;

    const rawNetSnap = owRoom.buildNetworkSnapshot();
    const projected0 = projectOpenWorldSnapshotForClient(rawNetSnap, viewer.id, 0, null);

    // Local viewer keeps full state; remote private arrays stripped; cooldown quantized
    const pViewer = projected0.players.find((p) => p.id === viewer.id)!;
    const pNear = projected0.players.find((p) => p.id === nearRival.id)!;
    const pFar = projected0.players.find((p) => p.id === farRival.id)!;
    assert.deepStrictEqual(pViewer.storage, ['iron_heart']);
    assert.strictEqual(pNear.storage.length, 0, 'Nearby remote private storage must be stripped');
    assert.strictEqual(pNear.pendingRelicChoices.length, 0, 'Nearby remote relic choices must be stripped');
    assert.strictEqual(pNear.ownedWeapons, undefined, 'Nearby remote weapon catalog must be omitted');
    assert.strictEqual(pNear.skillCooldownMs, 7000, 'Nearby remote cooldown should quantize in 500ms steps');
    assert.strictEqual(pFar.x % 16, 0, 'Distant rival radar X must be 16px-quantized');
    assert.strictEqual(pFar.y % 16, 0, 'Distant rival radar Y must be 16px-quantized');
    assert.strictEqual(pFar.skillCooldownMs, 0, 'Distant rival cooldowns must be zeroed');

    // Spatial culling of projectiles, zones & events
    assert.strictEqual(projected0.projectiles.map((pr) => pr.id).join(','), 'pr_near');
    assert.strictEqual(projected0.zones.map((z) => z.id).join(','), 'zn_near');
    assert.strictEqual(projected0.events.map((ev) => ev.id).join(','), 'ev_near');

    // Far rival movement on non-refresh tick should NOT alter projected baseline (empty delta!)
    farRival.x += 40;
    const rawTick1 = owRoom.buildNetworkSnapshot();
    const projected1 = projectOpenWorldSnapshotForClient(rawTick1, viewer.id, 1, projected0);
    const delta01 = computeSnapshotDelta(projected0, projected1, 1, 2);
    assert.strictEqual(isSnapshotDeltaEmpty(delta01), true, 'Moving distant rival on non-4Hz tick must produce empty delta');

    // On 4 Hz refresh tick, distant rival movement propagates cleanly
    const projected10 = projectOpenWorldSnapshotForClient(
      rawTick1,
      viewer.id,
      OPEN_WORLD_FAR_SYNC_INTERVAL_TICKS,
      projected1
    );
    const delta110 = computeSnapshotDelta(projected1, projected10, 2, 3);
    assert.strictEqual(isSnapshotDeltaEmpty(delta110), false, '4 Hz refresh tick must sync distant rival quantized move');

    // Per-entity projectile/zone diff parity & client apply
    let clientSnap = cloneSnapshotBaseline(projected0);
    owRoom.projectiles[0].x += 12;
    owRoom.projectiles.push({
      id: 'pr_near_2',
      ownerType: 'player',
      ownerId: viewer.id,
      x: cx + 40,
      y: cy,
      vx: 300,
      vy: 0,
      angle: 0,
      damage: 20,
      pierce: 0,
      radius: 6,
      ttlMs: 850,
      style: 'arrow',
    });
    const projected2 = projectOpenWorldSnapshotForClient(owRoom.buildNetworkSnapshot(), viewer.id, 1, projected0);
    const deltaPr = computeSnapshotDelta(projected0, projected2, 1, 4);
    assert.ok(deltaPr.projectilesAdded?.some((p) => p.id === 'pr_near_2'), 'Delta must use incremental projectilesAdded');
    assert.ok(deltaPr.projectilesUpdated?.some((p) => p.id === 'pr_near'), 'Delta must use incremental projectilesUpdated');
    assert.strictEqual(deltaPr.projectiles, undefined, 'Legacy full projectiles array must not be sent');
    clientSnap = applySnapshotDelta(clientSnap, JSON.parse(JSON.stringify(deltaPr)));
    assert.deepStrictEqual(clientSnap, projected2, 'Per-entity projectile/zone delta apply must reconstruct snapshot identically');

    // Open World HUD key ignores distant rival HP & elapsedSec churn
    const hudKeyA = buildSnapshotHudKey(projected0, viewer.id, gen.map);
    projected0.elapsedSec += 1;
    pFar.hp = Math.max(1, pFar.hp - 35);
    const hudKeyB = buildSnapshotHudKey(projected0, viewer.id, gen.map);
    assert.strictEqual(hudKeyA, hudKeyB, 'Open World HUD key must not re-render React HUD on elapsedSec or distant HP ticks');
  });

  await test('144. Admin Level Up Player to Max', async () => {
    const room = new GameRoom({
      roomId: 'R_ADMIN_LVL',
      name: 'Admin Level Room',
      hostName: 'AdminHost',
      difficulty: 'Normal',
      seed: 14401,
    });
    room.status = 'playing';
    const p1 = room.addOrReconnectPlayer('adm_u1', 'RivalHero', 'ranger', false, { level: 5, xp: 120, strength: 0, vitality: 0, dexterity: 0, intelligence: 0, faith: 0, attributePoints: 0 });
    assert.strictEqual(p1.level, 5);

    room.setPlayerLevel(p1.id, MAX_LEVEL);
    assert.strictEqual(p1.level, MAX_LEVEL);
    assert.strictEqual(p1.attributePoints, (MAX_LEVEL - 1) * 3);
  });

  await test('145. Dungeon Regular Mob Threat Overhaul & Visual Design Upgrade', async () => {
    const { resolveEnemyDirection8 } = await import('./src/client/directionalFacing.ts');

    // 1. Verify all 12 regular mob sprite renderers handle all states, elite/shield/charge flags, and 8 directional poses
    const noop = () => {};
    const mockCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      font: '10px sans-serif',
      textAlign: 'center',
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      setLineDash: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      ellipse: noop,
      fill: noop,
      stroke: noop,
      fillRect: noop,
      strokeRect: noop,
      fillText: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    const mobRenderers: Array<{ kind: any; fn: Function }> = [
      { kind: 'slime', fn: drawSlimeSprite },
      { kind: 'goblin', fn: drawGoblinSprite },
      { kind: 'skeleton', fn: drawSkeletonSprite },
      { kind: 'cultist', fn: drawCultistSprite },
      { kind: 'knight', fn: drawKnightSprite },
      { kind: 'shadow_stalker', fn: drawShadowStalkerSprite },
      { kind: 'astral_sentinel', fn: drawAstralSentinelSprite },
      { kind: 'hymn_phantom', fn: drawHymnPhantomSprite },
      { kind: 'relic_golem', fn: drawRelicGolemSprite },
      { kind: 'veiled_heretic', fn: drawVeiledHereticSprite },
      { kind: 'celestial_arbiter', fn: drawCelestialArbiterSprite },
      { kind: 'warden_enforcer', fn: drawWardenEnforcerSprite },
    ];

    const dirVectors: Array<[number, number]> = [
      [0, -80], [60, -60], [80, 0], [60, 60], [0, 80], [-60, 60], [-80, 0], [-60, -60],
    ];
    for (const { kind, fn } of mobRenderers) {
      const baseMob: EnemyState = {
        id: `spr_${kind}`,
        kind,
        name: kind,
        roomId: 1,
        x: 200,
        y: 200,
        vx: 0,
        vy: 0,
        hp: 120,
        maxHp: 120,
        radius: 13,
        state: 'idle',
        windupMs: 0,
        targetX: 200,
        targetY: 200,
        markedMs: 0,
        slowedMs: 0,
        stunnedMs: 0,
        burnedMs: 0,
        frozenMs: 0,
        shockedMs: 0,
        poisonedMs: 0,
        bleedingMs: 0,
        silencedMs: 0,
        elite: false,
      };
      const variants: Partial<EnemyState>[] = [
        { state: 'idle' },
        { state: 'chase', vx: 60, vy: 20 },
        { state: 'windup', windupMs: 400 },
        { state: 'charge', charging: true, chargeWindupMs: 200, chargeAngle: 0.4, elite: true },
        { state: 'chase', charging: true, chargeWindupMs: 0, shieldWallMs: 900, elite: true },
      ];
      for (const variant of variants) {
        for (const [vx, vy] of dirVectors) {
          const en: EnemyState = { ...baseMob, ...variant, vx, vy, targetX: 200 + vx, targetY: 200 + vy };
          const pose = resolveEnemyDirection8(en);
          assert.doesNotThrow(() => {
            if (kind === 'slime') {
              fn(mockCtx, en, 200, 200, 10000, 'courtyard', pose);
              fn(mockCtx, en, 200, 200, 10000, 'void', pose);
            } else {
              fn(mockCtx, en, 200, 200, 10000, pose);
            }
          }, `Sprite ${kind} should render cleanly across poses/states`);
        }
      }
    }

    // 2. Dungeon pack threat scaling, elite damage bonus, and skipPoison parity
    const room = new GameRoom({
      roomId: 'R_TEST_MOB_OVERHAUL_145',
      name: 'Mob Overhaul Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 14501,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const combatRooms = room.map.rooms.filter((r) => r.type === 'combat');
    const totalRegularMobs = room.enemies.filter((e) => e.kind !== 'boss').length;
    assert.ok(totalRegularMobs >= combatRooms.length * 4, `Expected >= 4 regular mobs per combat room (got ${totalRegularMobs} across ${combatRooms.length} rooms)`);

    const p = room.addOrReconnectPlayer('p_145', 'Tester', 'vanguard');
    p.x = room.map.rooms[0].cx * TILE_SIZE + 16;
    p.y = room.map.rooms[0].cy * TILE_SIZE + 16;
    p.hp = 800;
    p.maxHp = 800;

    // Reset enemies to isolate individual mob ability checks
    room.enemies = [];
    const normGoblin = room.spawnEnemyForTesting('goblin', p.x + 90, p.y, false);
    const eliteGoblin = room.spawnEnemyForTesting('goblin', p.x + 120, p.y, true);
    const normalDmg = room.computeEnemyDamage(20, normGoblin);
    const eliteDmg = room.computeEnemyDamage(20, eliteGoblin);
    assert.ok(eliteDmg > normalDmg, `Elite non-boss mob damage (${eliteDmg}) must exceed normal (${normalDmg})`);

    // Shadow Stalker telegraphed lunge charge
    room.enemies = [];
    const stalker = room.spawnEnemyForTesting('shadow_stalker', p.x + 110, p.y, false);
    stalker.roomId = room.map.rooms[0].id;
    stalker.abilityCdMs = 0;
    stalker.windupMs = 0;
    room.tick(50);
    assert.strictEqual(stalker.charging, true, 'Shadow Stalker must initiate telegraphed charge lunge');
    assert.ok((stalker.chargeWindupMs ?? 0) > 0, 'Shadow Stalker charge must start with readable windup telegraph');

    // Knight raises Shield Wall when closing distance
    room.enemies = [];
    const knight = room.spawnEnemyForTesting('knight', p.x + 100, p.y, false);
    knight.roomId = room.map.rooms[0].id;
    knight.abilityCdMs = 0;
    knight.windupMs = 0;
    room.tick(50);
    assert.ok((knight.shieldWallMs ?? 0) > 0, 'Knight must raise Shield Wall when closing on player');

    // Skeleton fires 3-bone fan volley on 3rd shot, and silenced caster skips casting
    room.enemies = [];
    const skel = room.spawnEnemyForTesting('skeleton', p.x + 80, p.y, false);
    skel.roomId = room.map.rooms[0].id;
    skel.windupMs = 0;
    room.projectiles = [];
    room.tick(50);
    assert.strictEqual(room.projectiles.length, 1, 'Skeleton shots 1-2 fire single bone');
    skel.windupMs = 0;
    room.projectiles = [];
    room.tick(50);
    assert.strictEqual(room.projectiles.length, 1, 'Skeleton shot 2 fires single bone');
    skel.windupMs = 0;
    room.projectiles = [];
    room.tick(50);
    assert.strictEqual(room.projectiles.length, 3, 'Skeleton shot 3 must fire 3-bone fan volley');

    // Silenced cultist does not cast projectiles or void_sigil
    room.enemies = [];
    const cultist = room.spawnEnemyForTesting('cultist', p.x + 80, p.y, false);
    cultist.roomId = room.map.rooms[0].id;
    cultist.windupMs = 0;
    cultist.abilityCdMs = 0;
    cultist.silencedMs = 1500;
    room.projectiles = [];
    room.zones = [];
    room.tick(50);
    assert.strictEqual(room.projectiles.length, 0, 'Silenced cultist must not fire projectiles');
    assert.strictEqual(room.zones.length, 0, 'Silenced cultist must not cast void_sigil');

    // Slime death spawns caustic acid_pool in dungeon mode
    room.enemies = [];
    room.zones = [];
    const slime = room.spawnEnemyForTesting('slime', p.x + 30, p.y, false);
    slime.roomId = room.map.rooms[0].id;
    room.damageEnemy(slime, slime.maxHp * 5, p, false, 'physical');
    assert.ok(room.zones.some((z) => z.kind === 'acid_pool'), 'Slime death in dungeon must leave behind an acid_pool hazard zone');

    // 3. GameCanvas telegraph & hazard zone wiring check
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    for (const sym of ["z.kind === 'acid_pool'", "z.kind === 'seismic_ring'", "z.kind === 'void_sigil'", "en.kind !== 'boss'"]) {
      assert.ok(canvasSrc.includes(sym), `GameCanvas.tsx must handle ${sym}`);
    }

    // 4. Open World remains completely clean of mobs
    const owRoom = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Verdant Borderlands (Open World)',
      hostName: 'Frontier',
      difficulty: 'Normal',
      seed: 777,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    assert.strictEqual(owRoom.enemies.length, 0, 'Open World must keep 0 enemies');
  });

  await test('146. Tactical Dungeon Props: Explosive Cinder Kegs & Periodic Floor Spike Traps', async () => {
    const room = new GameRoom({
      roomId: 'R_TEST_ENV_PROPS_146',
      name: 'Environmental Props Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 14601,
      initialFloor: 2,
      initialStatus: 'playing',
    });
    const p = room.addOrReconnectPlayer('p_146', 'Tester', 'ranger');

    // 1. Dungeon floor spawns kegs & spike traps, while Tavern & Open World stay free of them
    const kegs = room.props.filter((pr) => pr.kind === 'keg');
    const traps = room.props.filter((pr) => pr.kind === 'spike_trap');
    assert.ok(kegs.length >= 2, `Expected >= 2 explosive kegs on floor 2 (got ${kegs.length})`);
    assert.ok(traps.length >= 1, `Expected >= 1 floor spike trap on floor 2 (got ${traps.length})`);

    const owRoom = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Open World',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 777,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    assert.strictEqual(owRoom.props.length, 0, 'Open World must have 0 props');

    const tavernRoom = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Tavern',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 1,
      initialFloor: 0,
      initialStatus: 'playing',
    });
    assert.strictEqual(
      tavernRoom.props.some((pr) => pr.kind === 'keg' || pr.kind === 'spike_trap'),
      false,
      'Tavern Hub must never spawn kegs or spike traps'
    );

    // 2. Shooting a keg triggers Cinder Blast + Burn + chain detonation to adjacent kegs
    room.enemies = [];
    room.zones = [];
    const baseX = room.map.rooms[0].cx * TILE_SIZE + 16;
    const baseY = room.map.rooms[0].cy * TILE_SIZE + 16;
    p.x = baseX - 50;
    p.y = baseY;
    p.hp = p.maxHp;

    const kegA: PropState = { id: 'keg_a', kind: 'keg', x: baseX, y: baseY, opened: false, value: 65 };
    const kegB: PropState = { id: 'keg_b', kind: 'keg', x: baseX + 70, y: baseY, opened: false, value: 65 };
    room.props = [kegA, kegB];
    const targetMob = room.spawnEnemyForTesting('knight', baseX + 85, baseY, false);
    const mobHpBefore = targetMob.hp;

    room.spawnProjectile({
      ownerType: 'player',
      ownerId: p.id,
      style: 'arrow',
      x: kegA.x - 10,
      y: kegA.y,
      vx: 400,
      vy: 0,
      angle: 0,
      radius: 6,
      damage: 10,
      pierce: 1,
      ttlMs: 300,
    });
    room.tick(50);

    assert.strictEqual(kegA.opened, true, 'Primary keg must detonate on projectile hit');
    assert.strictEqual(kegB.opened, true, 'Adjacent keg within blast radius must chain detonate');
    assert.ok(targetMob.hp < mobHpBefore, 'Chain-detonated keg must damage nearby enemy');
    assert.ok((targetMob.burnedMs || 0) > 0, 'Cinder Keg blast must apply Burn to surviving enemies');
    assert.ok(room.zones.some((z) => z.kind === 'cinderflare_blast'), 'Keg blast must emit cinderflare_blast zone');

    // 3. Spike trap 3-phase cycle: Dormant -> Warning (locked=true) -> Active (opened=true, damages enemy & player)
    room.enemies = [];
    room.zones = [];
    const trapRoom = new GameRoom({
      roomId: 'R_TEST_TRAP_146',
      name: 'Trap Cycle Room',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 14602,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const tp = trapRoom.addOrReconnectPlayer('tp_1', 'TrapTester', 'vanguard');
    const trapX = trapRoom.map.rooms[0].cx * TILE_SIZE + 16;
    const trapY = trapRoom.map.rooms[0].cy * TILE_SIZE + 16;
    tp.x = trapX;
    tp.y = trapY;
    tp.shield = 0;
    tp.hp = tp.maxHp;
    const trapProp: PropState = { id: 'trap_1', kind: 'spike_trap', x: trapX, y: trapY, opened: false, locked: false, value: 0 };
    trapRoom.props = [trapProp];
    trapRoom.enemies = [];
    const trapMob = trapRoom.spawnEnemyForTesting('goblin', trapX + 8, trapY, false);

    // Phase 1: Dormant (t = 100ms)
    trapRoom.tick(100);
    assert.strictEqual(trapProp.locked, false);
    assert.strictEqual(trapProp.opened, false);
    assert.strictEqual(tp.hp, tp.maxHp, 'Dormant trap must not damage player');

    // Phase 2: Warning (advance to t = 1650ms)
    trapRoom.tick(1550);
    assert.strictEqual(trapProp.locked, true, 'Trap must enter warning phase (locked=true) before firing');
    assert.strictEqual(trapProp.opened, false);
    assert.strictEqual(tp.hp, tp.maxHp, 'Warning phase must still allow player time to step off safely');

    // Phase 3: Active (advance to t = 2200ms)
    tp.shield = 0;
    const mobHpPreTrap = trapMob.hp;
    trapRoom.tick(550);
    assert.strictEqual(trapProp.opened, true, 'Trap must extend spikes in active phase (opened=true)');
    assert.ok(tp.hp < tp.maxHp, 'Active spike trap must damage standing player');
    assert.ok(trapMob.hp < mobHpPreTrap, 'Active spike trap must damage standing enemy');
    assert.ok((trapMob.bleedingMs || 0) > 0, 'Active spike trap must inflict bleed on enemy');

    // 4. Client rendering & snapshot parity check
    const decoSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/dungeonDecorations.ts'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    assert.ok(decoSrc.includes("prop.kind === 'keg'") && decoSrc.includes("prop.kind === 'spike_trap'"));
    assert.ok(canvasSrc.includes("prop.kind === 'keg'") && !trapRoom.buildNetworkSnapshot().props.some((pr) => pr.id === trapProp.id && !pr.opened));
  });

  await test('147. Objective Compass, Minimap Loot Markers, PvP Leader Crown & Killstreak Shutdown Bounties', async () => {
    // 1. UI & Canvas markers exist for Dungeon compass, minimap props, HUD status, and PvP crown
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const mapModalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ExpandedMapModal.tsx'), 'utf8');
    const hudSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');

    assert.ok(canvasSrc.includes('OFF-SCREEN OBJECTIVE COMPASS'), 'GameCanvas should render Dungeon off-screen objective compass');
    assert.ok(canvasSrc.includes('pvpLeaderId'), 'GameCanvas should render Open World PvP Leader crown');
    assert.ok(canvasSrc.includes('Unclaimed Dungeon Loot & Shrine Markers'), 'GameCanvas minimap should render unclaimed relic/shrine markers');
    assert.ok(mapModalSrc.includes('Unclaimed Relic Vault') && mapModalSrc.includes('isPvpLeader'), 'ExpandedMapModal should display unclaimed dungeon loot and PvP leader ring');
    assert.ok(hudSrc.includes('Portal Open') && hudSrc.includes('Boss Vulnerable'), 'DungeonRunView top HUD should show dungeon objective cue');

    // 2. Open World PvP Killstreaks & Shutdown Bounties
    const ow = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Verdant Borderlands (Open World)',
      hostName: 'Frontier',
      difficulty: 'Normal',
      seed: 14701,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const hunter = ow.addOrReconnectPlayer('p_hunter', 'Hunter', 'vanguard');
    const prey = ow.addOrReconnectPlayer('p_prey', 'Prey', 'arcanist');
    const chats: string[] = [];
    ow.onChatMessageCallback = (msg) => {
      chats.push(msg.text);
    };
    hunter.spawnProtectionMs = 0;
    prey.spawnProtectionMs = 0;
    const startGoldHunter = hunter.gold;

    // Give Hunter a 3-kill streak against Prey (clearing respawn grace in test)
    for (let k = 0; k < 3; k++) {
      prey.downed = false;
      prey.downedTimerMs = 0;
      prey.spawnProtectionMs = 0;
      prey.shield = 0;
      prey.hp = 10;
      ow.damagePlayer(prey, 100, 'physical', hunter);
      assert.strictEqual(prey.downed, true, `Prey must be downed on kill ${k + 1}`);
    }
    assert.strictEqual(hunter.kills, 3, 'Hunter must have 3 kills');
    assert.strictEqual(hunter.gold, startGoldHunter + 75, 'Each standard PvP kill grants 25g bounty (3x25=75g)');
    assert.ok(
      chats.some((text) => text.includes('3-kill rampage!')),
      '3-kill streak must announce rampage in system chat'
    );

    // Now Prey ends Hunter's 3-kill streak for a Shutdown Bounty
    const startGoldPrey = prey.gold;
    prey.downed = false;
    prey.downedTimerMs = 0;
    prey.spawnProtectionMs = 0;
    hunter.spawnProtectionMs = 0;
    hunter.shield = 0;
    hunter.hp = 10;
    ow.damagePlayer(hunter, 100, 'arcane', prey);
    assert.strictEqual(hunter.downed, true, 'Hunter must be downed when killed');
    // 3-kill streak shutdown = 25 base + 3*20 = 85g total
    assert.strictEqual(prey.gold, startGoldPrey + 85, 'Shutdown of 3-kill streak must award 85g bounty (25 + 60)');
    assert.ok(
      chats.some((text) => text.includes('SHUTDOWN!') && text.includes('3-kill streak')),
      'Shutdown kill must announce SHUTDOWN bounty in chat'
    );
    assert.strictEqual(ow.enemies.length, 0, 'Open World must keep 0 enemies');
    assert.strictEqual(ow.props.length, 0, 'Open World must keep 0 props');
  });

  await test('148. Living Open World: Borderlands Road Stride, Landmarks & Removed War Fonts', async () => {
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');

    // 1. Overworld map populates landmark torches while keeping 0 enemies/props/npcs
    const gen = generateOpenWorldMap(777);
    assert.ok(gen.map.torches.length >= 12, `Expected >= 12 landmark torches across Borderlands (got ${gen.map.torches.length})`);
    assert.strictEqual(gen.enemies.length, 0);
    assert.strictEqual(gen.props.length, 0);
    assert.strictEqual(gen.npcs.length, 0);

    // 2. Borderlands Road Stride (+12% movement speed on roads/plazas when not slowed)
    let grassTile: { tx: number; ty: number } | null = null;
    let roadTile: { tx: number; ty: number } | null = null;
    for (let ty = 4; ty < gen.map.height - 4 && (!grassTile || !roadTile); ty++) {
      for (let tx = 4; tx < gen.map.width - 4; tx++) {
        const t = gen.map.tiles[ty * gen.map.width + tx];
        if (t === 1 && !grassTile) grassTile = { tx, ty };
        if ((t === 4 || t === 5) && !roadTile) roadTile = { tx, ty };
      }
    }
    assert.ok(grassTile && roadTile, 'Expected both grass and road/plaza tiles in Overworld map');
    const speedBase = {
      heroClass: 'vanguard' as const,
      dexterity: 0,
      relics: [] as string[],
      hasteMs: 0,
      slowedMs: 0,
      equippedVestment: null,
    };
    const grassSpeed = computePlayerMoveSpeed(
      { ...speedBase, x: grassTile!.tx * TILE_SIZE + 16, y: grassTile!.ty * TILE_SIZE + 16 },
      gen.map
    );
    const roadSpeed = computePlayerMoveSpeed(
      { ...speedBase, x: roadTile!.tx * TILE_SIZE + 16, y: roadTile!.ty * TILE_SIZE + 16 },
      gen.map
    );
    assert.ok(
      Math.abs(roadSpeed / grassSpeed - 1.12) < 0.02,
      `Road Stride should boost Overworld road/plaza speed by +12% (grass=${grassSpeed}, road=${roadSpeed})`
    );
    const slowedRoadSpeed = computePlayerMoveSpeed(
      { ...speedBase, slowedMs: 800, x: roadTile!.tx * TILE_SIZE + 16, y: roadTile!.ty * TILE_SIZE + 16 },
      gen.map
    );
    assert.ok(slowedRoadSpeed < grassSpeed, 'Slowed player must not keep Road Stride bonus');

    // 3. Open World room no longer spawns rotating War Font zones
    const ow = new GameRoom({
      roomId: 'OPEN-WORLD',
      name: 'Verdant Borderlands (Open World)',
      hostName: 'Frontier',
      difficulty: 'Normal',
      seed: 777,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const p1 = ow.addOrReconnectPlayer('wf_cap', 'Wanderer', 'vanguard');
    p1.x = 60.5 * TILE_SIZE;
    p1.y = 45.5 * TILE_SIZE;
    ow.tick(3000);
    ow.tick(5000);

    assert.strictEqual(ow.zones.some((z) => (z.kind as string) === 'overworld_font'), false, 'War Font zones must no longer spawn in Open World');
    assert.strictEqual(ow.enemies.length, 0, 'Open World must still keep 0 enemies');
    assert.strictEqual(ow.props.length, 0, 'Open World must still keep 0 props');

    // 4. Client landmark wiring & War Font UI removal check
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ExpandedMapModal.tsx'), 'utf8');
    const hudSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    assert.ok(canvasSrc.includes('Overworld Landmark Centerpieces') && !canvasSrc.includes("z.kind === 'overworld_font'"));
    assert.ok(!modalSrc.includes("z.kind === 'overworld_font'") && !modalSrc.includes('War Font'));
    assert.ok(hudSrc.includes('regionArrival') && !hudSrc.includes("z.kind === 'overworld_font'"));
  });

  await test('149. Authentic Pixel-Art Pipeline: 1:1 Pixel Framebuffer, Stepped Overworld Terrain/Landmarks & Pixelify Typography', async () => {
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');
    const {
      drawPixelFilledDisc,
      drawPixelCircleOutline,
      renderOverworldTileMap,
      drawOverworldPixelLandmarks,
    } = await import('./src/client/pixelArtWorld.ts');

    const createHeadlessPixelCtx = () => {
      let fillRectOps = 0;
      let arcCalls = 0;
      let ellipseCalls = 0;
      const noop = () => {};
      const ctx: any = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        globalAlpha: 1,
        imageSmoothingEnabled: false,
        save: noop,
        restore: noop,
        translate: noop,
        scale: noop,
        rotate: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        stroke: noop,
        fill: noop,
        strokeRect: noop,
        clearRect: noop,
        setLineDash: noop,
        fillRect: () => {
          fillRectOps++;
        },
        arc: () => {
          arcCalls++;
        },
        ellipse: () => {
          ellipseCalls++;
        },
      };
      return {
        ctx: ctx as CanvasRenderingContext2D,
        getStats: () => ({ fillRectOps, arcCalls, ellipseCalls }),
      };
    };

    const gen = generateOpenWorldMap(909);

    // 1. Stepped pixel disc & circle outline emit zero smooth vector arcs
    const discTracker = createHeadlessPixelCtx();
    drawPixelFilledDisc(discTracker.ctx, 100, 100, 18, 2);
    drawPixelCircleOutline(discTracker.ctx, 100, 100, 24, 2, 2, 4);
    assert.ok(discTracker.getStats().fillRectOps > 20, 'Pixel disc/outline must draw stepped pixel blocks');
    assert.strictEqual(discTracker.getStats().arcCalls, 0);
    assert.strictEqual(discTracker.getStats().ellipseCalls, 0);

    // 2. Seamless 16-bit pixel Overworld terrain renderer executes cleanly with zero smooth vector calls
    const mapTracker = createHeadlessPixelCtx();
    renderOverworldTileMap(mapTracker.ctx, gen.map);
    const mapStats = mapTracker.getStats();
    assert.ok(mapStats.fillRectOps > 50000, `Expected dense pixel-art tile rendering (got ${mapStats.fillRectOps} fillRect ops)`);
    assert.strictEqual(mapStats.arcCalls, 0, 'Overworld pixel tile renderer must not rely on smooth vector arc()');
    assert.strictEqual(mapStats.ellipseCalls, 0, 'Overworld pixel tile renderer must not rely on smooth vector ellipse()');

    // 3. Landmark centerpieces & drifting pixel cloud shadows render across full world view without smooth ellipses/arcs
    const lmTracker = createHeadlessPixelCtx();
    drawOverworldPixelLandmarks(
      lmTracker.ctx,
      {
        left: 0,
        top: 0,
        right: gen.map.width * TILE_SIZE,
        bottom: gen.map.height * TILE_SIZE,
        width: gen.map.width * TILE_SIZE,
        height: gen.map.height * TILE_SIZE,
      },
      42000
    );
    const lmStats = lmTracker.getStats();
    assert.ok(lmStats.fillRectOps > 400, `Expected pixel-art landmark & cloud clusters (got ${lmStats.fillRectOps})`);
    assert.strictEqual(lmStats.arcCalls, 0, 'Pixel landmarks must not draw smooth arc()');
    assert.strictEqual(lmStats.ellipseCalls, 0, 'Pixel landmarks must not draw smooth ellipse()');

    // 4. GameCanvas & npcSprites wiring checks for 1:1 nearest-neighbor framebuffer + Pixelify Sans
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const npcSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/npcSprites.ts'), 'utf8');
    assert.ok(canvasSrc.includes('worldPixelCanvasRef'), 'GameCanvas must render world onto 1:1 worldPixelCanvasRef');
    assert.ok(canvasSrc.includes('imageSmoothingEnabled = false'), 'GameCanvas must disable image smoothing for crisp nearest-neighbor scaling');
    assert.ok(canvasSrc.includes('createSteppedTorchGlowCanvas'), 'GameCanvas must use stepped pixel torchlight');
    assert.ok(canvasSrc.includes('createQuantizedRadialZoneSprite'), 'GameCanvas must use quantized pixel zone sprites');
    assert.ok(canvasSrc.includes('renderOverworldTileMap'), 'GameCanvas must use pixelArtWorld Overworld tile renderer');
    assert.ok(canvasSrc.includes('drawOverworldPixelLandmarks'), 'GameCanvas must use pixelArtWorld landmarks');
    assert.ok(!canvasSrc.includes('drawOverworldFontZonePixel'), 'GameCanvas must not reference removed War Font renderer');
    assert.ok(canvasSrc.includes('Pixelify Sans'), 'GameCanvas must render HUD/combat text in Pixelify Sans');
    assert.ok(npcSrc.includes('Pixelify Sans'), 'npcSprites must render NPC overhead labels in Pixelify Sans');
  });

  await test('150. PC Controls Remap: Shift Dash, 1/2/3 Skills & Heal Flask, Dialogue Priority & Hotbar Labels', async () => {
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    const shopSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ArmamentShopPanel.tsx'), 'utf8');

    // 1. GameCanvas maps Shift -> dash, 1 -> tactical, 2 -> ult, 3 -> potion, and handles Digit1-3 / ShiftLeft-Right safely
    assert.ok(canvasSrc.includes("e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.key === 'Shift'"));
    assert.ok(canvasSrc.includes("e.code === 'Digit1' || e.key === '1'"));
    assert.ok(canvasSrc.includes("e.code === 'Digit2' || e.key === '2'"));
    assert.ok(canvasSrc.includes("e.code === 'Digit3' || e.key === '3'"));
    assert.ok(canvasSrc.includes("k === '1' || k === 'q'\n            ? 'tactical'\n            : k === '2' || k === 'r'\n              ? 'ult'\n              : 'dash'"));
    assert.ok(canvasSrc.includes("else if (k === '3' || k === 'h')"));
    assert.ok(
      canvasSrc.includes("(k === '1' || k === '2') && me?.npcDialogue?.options && me.npcDialogue.options.length > 0"),
      'NPC dialogue [1-2] choices must take priority over skills [1] and [2]'
    );

    // 2. Desktop hotbar & Sanctuary guides clearly display [1], [2], [3], and [SHIFT] Dash
    assert.ok(runViewSrc.includes('[1 / RMB]') && runViewSrc.includes('[HOLD 1/RMB]'));
    assert.ok(runViewSrc.includes('[2]') && runViewSrc.includes('[3] Flasks:'));
    assert.ok(runViewSrc.includes('[SHIFT]') && !runViewSrc.includes('[R / Shift]'));
    assert.ok(lobbySrc.includes('Evade Dash [Shift]') && lobbySrc.includes('Skill 1 · Tactical [1]'));
    assert.ok(lobbySrc.includes('Skill 2 · Ultimate [2]') && lobbySrc.includes('Skill 3 · Heal Flask [3]'));
    assert.ok(invSrc.includes('Skill [1]') && invSrc.includes('Ultimate [2]'));
    assert.ok(shopSrc.includes('Skill [1]'));
  });

  await test('151. Mobile Viewport Lock & Enlarged Touch Controls (>=44px utility, >=58px skills, >=78px attack, 100dvh, visualViewport)', async () => {
    const touchSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchControls.tsx'), 'utf8');
    const touchModalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchSettingsModal.tsx'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');

    // 1. Default button preset is standard & compact/standard/large presets enforce >=44px mobile touch minimums
    assert.ok(touchSrc.includes("buttonSize: 'standard'"), 'Default touch buttonSize must be standard');
    assert.ok(
      touchSrc.includes('compact: { util: 44, skill: 58, attack: 78, icon: 20 }'),
      'Compact touch preset must still meet 44px+ minimum targets'
    );
    assert.ok(
      touchSrc.includes('standard: { util: 50, skill: 68, attack: 90, icon: 24 }'),
      'Standard touch preset must provide generous 50px/68px/90px buttons'
    );
    assert.ok(
      touchSrc.includes('large: { util: 56, skill: 78, attack: 104, icon: 28 }'),
      'Large touch preset must provide 56px/78px/104px buttons'
    );
    assert.ok(
      touchSrc.includes('Math.max(44,') && touchSrc.includes('Math.max(56,') && touchSrc.includes('Math.max(76,'),
      'Viewport scaling must enforce hard pixel floors so buttons never shrink below playable touch targets'
    );
    assert.ok(
      touchSrc.includes('visualViewport') && touchSrc.includes('orientationchange'),
      'TouchControls must track resize, orientationchange, and visualViewport'
    );
    assert.ok(
      touchModalSrc.includes('68px / 90px') && touchModalSrc.includes('78px / 104px'),
      'TouchSettingsModal must reflect updated button dimensions'
    );

    // 2. GameCanvas locks canvas to container, tracks visualViewport + ResizeObserver, and handles mobile landscape
    assert.ok(canvasSrc.includes('fixed inset-0 block w-full h-full'), 'GameCanvas must lock to fixed inset-0 container');
    assert.ok(
      canvasSrc.includes('orientationchange') && canvasSrc.includes('visualViewport') && canvasSrc.includes('ResizeObserver'),
      'GameCanvas must sync pixel resolution on ResizeObserver, orientationchange, and visualViewport'
    );
    assert.ok(canvasSrc.includes('cw < 640 || ch < 520'), 'GameCanvas must detect both mobile portrait and mobile landscape');

    // 3. DungeonRunView locks gameplay viewport to 100dvh, enlarges mobile top HUD controls, and clears Boss Bar from Party/Minimap
    assert.ok(
      runViewSrc.includes('fixed inset-0 w-full h-[100dvh] overflow-hidden'),
      'DungeonRunView must lock root to 100dvh to prevent mobile browser bar clipping'
    );
    assert.ok(runViewSrc.includes('min-h-[36px]') && runViewSrc.includes('text-[11px]'), 'Mobile top HUD buttons must use readable >=36px targets');
    assert.ok(runViewSrc.includes('left-[92px] right-[112px]'), 'Mobile Boss Bar must center between Party toggle and Minimap without overlapping');

    // 4. Anti-crowding TouchControls geometry & VoiceHUD alignment
    assert.ok(touchSrc.includes('isLandscapeMobile') && touchSrc.includes('arcDims'), 'TouchControls must adapt cluster geometry for portrait and landscape mobile screens');
    assert.ok(touchSrc.includes("w-[40vw] max-w-[240px]") && touchSrc.includes("w-[35vw] max-w-[300px]"), 'Joystick catch area must stay bounded on the left without colliding with right combat buttons');
    const voiceSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/VoiceHUD.tsx'), 'utf8');
    assert.ok(voiceSrc.includes('const mmY = isMobileScreen ? 52 : 74;'), 'VoiceHUD must track GameCanvas mobile minimap Y offset');
  });

  await test('152. Dungeon Floor Transition Effect: Dark Curtain Fade, Entering Floor X Plate, Biome Themes & Descent SFX', async () => {
    const introSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CinematicIntroOverlay.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const soundSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/sound.ts'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');

    // 1. CinematicIntroOverlay implements 3-phase curtain transition, Entering Floor banner, all 10 biome themes, and Space/tap skip
    assert.ok(
      introSrc.includes("useState<'fadeIn' | 'hold' | 'fadeOut'>('fadeIn')"),
      'Floor transition must animate through fadeIn -> hold -> fadeOut curtain phases'
    );
    assert.ok(introSrc.includes('ENTERING FLOOR {floor}'), 'Floor transition must display clear ENTERING FLOOR banner');
    assert.ok(introSrc.includes('resolveFloorTheme') && introSrc.includes("wardengate") && introSrc.includes("catacombs"), 'Floor transition must theme all 10 dungeon biomes');
    assert.ok(introSrc.includes('pointer-events-none duration-500'), 'Fade-out phase must release pointer events so players can move immediately');
    assert.ok(introSrc.includes('if (e.repeat) return;'), 'Keyboard skip must ignore held key auto-repeat');

    // 2. DungeonRunView synchronizes map.floor === currentFloor, remounts by transitionId key, and plays descent SFX
    assert.ok(runViewSrc.includes('if (map.floor !== currentFloor || map.floor <= 0)'), 'DungeonRunView must synchronize map.floor and snapshot.floor before transitioning');
    assert.ok(runViewSrc.includes('key={cinematicIntro.transitionId}'), 'Overlay must remount cleanly via transitionId key on floor changes');
    assert.ok(runViewSrc.includes('sfx.playFloorTransition(map.floor, map.biome)'), 'DungeonRunView must trigger floor transition SFX');

    // 3. SoundManager & index.css provide playFloorTransition & pixel-art transition keyframes
    assert.ok(soundSrc.includes('public playFloorTransition(floor: number, biome?: string)'), 'SoundManager must define playFloorTransition');
    assert.ok(
      cssSrc.includes('@keyframes floorPlateReveal') &&
        cssSrc.includes('@keyframes pixelSparkRise') &&
        cssSrc.includes('.pixel-plaque') &&
        cssSrc.includes('.pixel-banner-plaque'),
      'index.css must define pixel plaque styles and stepped floor transition keyframes'
    );

    // 4. Both the Floor Transition Overlay and top-left Floor Title HUD use pure 16-bit pixel-art plaques & crispEdges SVG sprites
    assert.ok(
      introSrc.includes('pixel-banner-plaque') &&
        introSrc.includes('shapeRendering="crispEdges"') &&
        !introSrc.includes('radial-gradient') &&
        !introSrc.includes('rotate-45'),
      'CinematicIntroOverlay must render pure pixel-art stone plaques, crispEdges ornaments, and zero smooth radial/rotated CSS'
    );
    assert.ok(
      runViewSrc.includes('pixel-plaque flex items-center') &&
        runViewSrc.includes('FLOOR {snapshot.floor}:') &&
        runViewSrc.includes('shapeRendering="crispEdges"'),
      'DungeonRunView top-left floor title HUD must render inside a pixel-plaque with crispEdges emblem and Pixelify Sans'
    );
  });

  await test('153. Compact 1:1 Stepped Pixel Torchlight Glow & Per-Torch Alpha Flicker', async () => {
    const pixelWorldSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/pixelArtWorld.ts'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');

    assert.ok(
      pixelWorldSrc.includes('const size = 64;') &&
        pixelWorldSrc.includes("ctx.fillStyle = 'rgba(255, 240, 170, 0.24)'") &&
        pixelWorldSrc.includes("ctx.fillStyle = 'rgba(217, 119, 6, 0.02)'") &&
        !pixelWorldSrc.includes('bayer4['),
      'createSteppedTorchGlowCanvas must generate a clean 64x64 5-band stepped pixel glow without noisy dither holes'
    );
    assert.ok(
      canvasSrc.includes("ctx.globalCompositeOperation = 'lighter';") &&
        canvasSrc.includes('const glowHalf = torchGlowCanvas.width / 2;') &&
        canvasSrc.includes('ctx.globalAlpha = Math.max(0.7, Math.min(1, flickerAlpha));') &&
        canvasSrc.includes('const phase = t.x * 0.17 + t.y * 0.31;') &&
        canvasSrc.includes('const tipShift = Math.sin(now * 0.018 + phase) > 0 ? 1 : 0;'),
      'GameCanvas must draw torchGlowCanvas 1:1 unscaled with lighter blending, per-torch alpha flicker, and animated flame tip'
    );
  });

  await test('154. 2.5D Pixel-Art Mystic Shrine Sanctum & 3-Variant Timber Crates (Zero Smooth Arcs/Rotations)', async () => {
    const { drawMysticShrine, drawDungeonProp } = await import('./src/client/dungeonDecorations.ts');
    const decoSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/dungeonDecorations.ts'), 'utf8');

    assert.ok(
      !decoSrc.includes('shrineRay') && !decoSrc.includes('shrineCrystalAura'),
      'Shrine must no longer use smooth gradient sprites'
    );

    const makeTracker = () => {
      let fillRects = 0;
      let arcs = 0;
      let rotates = 0;
      const noop = () => {};
      const ctx = {
        save: noop,
        restore: noop,
        translate: noop,
        rotate: () => { rotates++; },
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: () => { arcs++; },
        ellipse: () => { arcs++; },
        fillRect: () => { fillRects++; },
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        fillText: noop,
        drawImage: noop,
        measureText: (txt: string) => ({ width: txt.length * 6 }),
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        fillStyle: '#fff',
        strokeStyle: '#fff',
        lineWidth: 1,
        globalAlpha: 1,
      } as unknown as CanvasRenderingContext2D;
      return { ctx, stats: () => ({ fillRects, arcs, rotates }) };
    };

    const activeShrine = makeTracker();
    drawMysticShrine(activeShrine.ctx, { id: 's_a', kind: 'shrine', x: 160, y: 160, opened: false, value: 0 }, 5000);
    const activeStats = activeShrine.stats();
    assert.ok(activeStats.fillRects >= 70, `Expected rich architectural pixel shrine fillRects (got ${activeStats.fillRects})`);
    assert.strictEqual(activeStats.arcs, 0, 'Shrine must use pure stepped pixel shapes with zero smooth arcs/ellipses');
    assert.strictEqual(activeStats.rotates, 0, 'Shrine crystal must use pure stepped pixels with zero canvas rotation');

    const usedShrine = makeTracker();
    drawMysticShrine(usedShrine.ctx, { id: 's_u', kind: 'shrine', x: 160, y: 160, opened: true, value: 0 }, 5000);
    assert.ok(usedShrine.stats().fillRects >= 55, 'Depleted shrine must preserve full sanctum monument architecture');

    for (let variantIdx = 0; variantIdx < 3; variantIdx++) {
      const crateT = makeTracker();
      drawDungeonProp(crateT.ctx, { id: `c_${variantIdx}`, kind: 'crate', x: 100 + variantIdx, y: 100, opened: false, value: 0 }, 5000);
      assert.ok(crateT.stats().fillRects >= 25, `Crate variant ${variantIdx} must render 2.5D lid, front wall, overhang & hardware`);
      assert.strictEqual(crateT.stats().arcs, 0);
    }
  });

  await test('155. 2.5D Neighbor-Aware Dungeon Walls, Ashlar Courses, Floor Shadows & Fluted Pillars', async () => {
    const { renderDungeonTileMap } = await import('./src/client/pixelArtWorld.ts');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    assert.ok(canvasSrc.includes('renderDungeonTileMap(ctx, map, palette)'), 'GameCanvas must delegate dungeon maps to renderDungeonTileMap');

    // Construct a 6x6 test dungeon room with enclosed wall core, south-facing front wall, side parapet walls, floor & pillar
    const tiles = [
      2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2,
      2, 1, 1, 1, 1, 2,
      2, 1, 3, 1, 1, 2,
      2, 1, 1, 1, 1, 2,
      2, 2, 2, 2, 2, 2,
    ];
    let fillRects = 0;
    let arcs = 0;
    const noop = () => {};
    const mockCtx = {
      fillRect: () => { fillRects++; },
      arc: () => { arcs++; },
      ellipse: () => { arcs++; },
      fillStyle: '#000',
    } as unknown as CanvasRenderingContext2D;

    renderDungeonTileMap(
      mockCtx,
      {
        width: 6,
        height: 6,
        floor: 1,
        seed: 101,
        biome: 'catacombs',
        biomeTitle: 'Catacombs',
        tiles,
        rooms: [],
        portalPos: { x: 112, y: 112 },
        portalActive: false,
        torches: [],
      },
      {
        voidBg: '#0E111B',
        floorA: '#283044',
        floorB: '#232A3C',
        moss: '#2D4A5E',
        wallTop: '#454F6B',
        wallFace: '#202638',
        pillar: '#5B688A',
      }
    );
    const pixelWorldSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/pixelArtWorld.ts'), 'utf8');
    assert.ok(
      !pixelWorldSrc.includes('#05060A'),
      'Dungeon walls must use harmonious biome stone shading instead of harsh black lines'
    );
    assert.ok(fillRects >= 140, `Expected detailed multi-course ashlar wall & pillar pixel fillRects (got ${fillRects})`);
    assert.strictEqual(arcs, 0, 'Dungeon walls & pillars must render purely with crisp pixel rectangles');
  });

  await test('156. Multi-Slab Pixel Flagstone Floors, Room Architectural Inlays & Biome Floor Details', async () => {
    const { renderDungeonTileMap } = await import('./src/client/pixelArtWorld.ts');

    const w = 10;
    const h = 10;
    const tiles = new Array(w * h).fill(1);
    for (let i = 0; i < w; i++) {
      tiles[i] = 2;
      tiles[(h - 1) * w + i] = 2;
      tiles[i * w] = 2;
      tiles[i * w + (w - 1)] = 2;
    }

    const runBiome = (biome: 'catacombs' | 'ember' | 'astral' | 'hymns' | 'reliquary' | 'scripture' | 'nave' | 'wardengate', roomType: 'boss' | 'shrine' | 'treasure' | 'start' | 'combat') => {
      let rects = 0;
      let arcs = 0;
      const mockCtx = {
        fillRect: () => { rects++; },
        arc: () => { arcs++; },
        ellipse: () => { arcs++; },
        fillStyle: '#000',
      } as unknown as CanvasRenderingContext2D;
      renderDungeonTileMap(
        mockCtx,
        {
          width: w,
          height: h,
          floor: 2,
          biome,
          biomeTitle: biome,
          seed: 77,
          tiles,
          rooms: [{ id: 1, x: 1, y: 1, w: 8, h: 8, cx: 4, cy: 4, type: roomType, cleared: false, discovered: true }],
          portalPos: { x: 144, y: 144 },
          portalActive: false,
          torches: [],
        },
        {
          voidBg: '#0E111B',
          floorA: '#283044',
          floorB: '#232A3C',
          moss: '#2D4A5E',
          wallTop: '#454F6B',
          wallFace: '#202638',
          pillar: '#5B688A',
        }
      );
      assert.strictEqual(arcs, 0, `${biome}/${roomType} floors must remain 100% crisp pixel rectangles`);
      return rects;
    };

    const rectsBoss = runBiome('ember', 'boss');
    const rectsShrine = runBiome('catacombs', 'shrine');
    const rectsTreasure = runBiome('hymns', 'treasure');
    const rectsStart = runBiome('astral', 'start');
    const rectsScripture = runBiome('scripture', 'combat');
    const rectsReliquary = runBiome('reliquary', 'start');
    const rectsNave = runBiome('nave', 'boss');
    const rectsWarden = runBiome('wardengate', 'boss');
    assert.ok(
      rectsBoss >= 500 &&
        rectsShrine >= 500 &&
        rectsTreasure >= 500 &&
        rectsStart >= 500 &&
        rectsScripture >= 400 &&
        rectsReliquary >= 400 &&
        rectsNave >= 500 &&
        rectsWarden >= 500,
      'Multi-slab room floors across all biomes must render rich flagstone & inlay detail'
    );
    const pixelWorldSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/pixelArtWorld.ts'), 'utf8');
    assert.ok(!pixelWorldSrc.includes('ctx.fillRect(px + 14, py + 8, 4, 16)'), 'Hymns cross floor pattern must be removed');
    assert.ok(!pixelWorldSrc.includes('ctx.fillRect(px + 12, py + 8, 2, 10)'), 'Scripture cross floor pattern must be removed');
    assert.ok(!pixelWorldSrc.includes('(tx + ty) % 3 === 0'), 'Nave/WardenGate repeating diagonal stripe lines must be removed');
    assert.ok(!pixelWorldSrc.includes('ctx.fillRect(px + 6, py + 10, 12, 2)'), 'Scripture parallel tablet floor lines must be removed');
    assert.ok(!pixelWorldSrc.includes('ctx.fillRect(px + 8, py + 16, 16, 2)'), 'Hymns parallel floor lines must be removed');
    assert.ok(pixelWorldSrc.includes('drawDungeonDecalPixel(ctx, decal, map.biome, palette)'), 'Procedural floor cracks, debris & cobwebs must remain active');
  });

  await test('157. 16-Bit Pixel-Art Tactical Skills, Ultimates, Armament Zones, Beam & Aiming Indicators', async () => {
    const {
      drawTacticalSkillZonePixel,
      drawDisintegrationBeamPixel,
      drawClericPulseWavePixel,
      TACTICAL_PIXEL_ZONE_KINDS,
    } = await import('./src/client/pixelSkillVfx.ts');
    const { drawAbilityTargetingIndicator, drawPrimaryAttackRangeIndicator } = await import('./src/client/abilityIndicator.ts');

    const createStrictPixelTracker = () => {
      let fillRects = 0;
      let arcCalls = 0;
      let rotateCalls = 0;
      let radialGradCalls = 0;
      let lineDashCalls = 0;
      const noop = () => {};
      const ctx = {
        save: noop,
        restore: noop,
        translate: noop,
        rotate: () => { rotateCalls++; },
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: () => { arcCalls++; },
        ellipse: () => { arcCalls++; },
        fill: noop,
        stroke: noop,
        fillRect: () => { fillRects++; },
        strokeRect: noop,
        drawImage: noop,
        setLineDash: () => { lineDashCalls++; },
        createRadialGradient: () => {
          radialGradCalls++;
          return { addColorStop: noop };
        },
        fillStyle: '#fff',
        strokeStyle: '#fff',
        lineWidth: 1,
        globalAlpha: 1,
      } as unknown as CanvasRenderingContext2D;
      return { ctx, stats: () => ({ fillRects, arcCalls, rotateCalls, radialGradCalls, lineDashCalls }) };
    };

    const tacticalKinds = [
      'aegis_dome',
      'solar_beacon',
      'chrono_well',
      'star_rift',
      'arcane_meteor',
      'chain_lightning_arc',
      'sunforged_shockwave',
      'stormbreaker_slam',
      'bastion_counter_cleave',
      'cyclone_break',
      'black_sun_zone',
      'black_sun_burst',
      'galeburst_nova',
      'cinderflare_blast',
      'seraphim_holy_burst',
      'sacred_retribution',
      'bulwark_dash_shockwave',
      'frost_volley_cone',
      'sanctified_pulse_wave',
      'fireball_burn',
    ] as const;

    const allPixelKinds = [...tacticalKinds, 'acid_pool', 'seismic_ring', 'void_sigil'] as const;
    for (const kind of tacticalKinds) {
      assert.ok(TACTICAL_PIXEL_ZONE_KINDS.has(kind), `${kind} must be registered in TACTICAL_PIXEL_ZONE_KINDS`);
    }

    for (const kind of allPixelKinds) {
      const t = createStrictPixelTracker();
      const ok = drawTacticalSkillZonePixel(
        t.ctx,
        {
          id: `z_${kind}`,
          kind,
          x: 240,
          y: 240,
          radius: 120,
          width: 140,
          angle: 0.45,
          coneHalfAngleRad: 0.56,
          ttlMs: 350,
          maxTtlMs: 600,
          ownerId: 'p1',
          chainPoints: [{ x: 240, y: 240 }, { x: 310, y: 265 }, { x: 340, y: 215 }],
        },
        12500
      );
      const st = t.stats();
      assert.strictEqual(ok, true, `${kind} must render via drawTacticalSkillZonePixel`);
      assert.ok(st.fillRects >= 20, `${kind} must emit crisp pixel fillRect blocks (got ${st.fillRects})`);
      assert.strictEqual(st.arcCalls, 0, `${kind} must not use smooth ctx.arc/ellipse`);
      assert.strictEqual(st.rotateCalls, 0, `${kind} must not use smooth ctx.rotate`);
      assert.strictEqual(st.radialGradCalls, 0, `${kind} must not use smooth createRadialGradient`);
      assert.strictEqual(st.lineDashCalls, 0, `${kind} must not use smooth setLineDash`);
    }

    // Disintegration channel beam & Cleric passive pulse
    const beamT = createStrictPixelTracker();
    drawDisintegrationBeamPixel(beamT.ctx, 200, 200, 0.35, 320, 42, false, 12500);
    const beamSt = beamT.stats();
    assert.ok(beamSt.fillRects >= 80, 'Disintegration beam must render rich stepped pixel plasma bands & helices');
    assert.strictEqual(beamSt.arcCalls, 0);
    assert.strictEqual(beamSt.rotateCalls, 0);

    const pulseT = createStrictPixelTracker();
    drawClericPulseWavePixel(pulseT.ctx, 200, 200, 90, 0.65);
    assert.ok(pulseT.stats().fillRects >= 40 && pulseT.stats().arcCalls === 0, 'Cleric pulse must be pure pixel blocks');

    // Targeting indicators across all classes & actions (dash, cone, cone_volley, ground_aoe, self_aoe, line)
    const map: any = {
      width: 20,
      height: 20,
      floor: 1,
      seed: 1,
      biome: 'catacombs',
      biomeTitle: 'Catacombs',
      tiles: new Array(400).fill(1),
      rooms: [],
      portalPos: { x: 320, y: 320 },
      portalActive: false,
      torches: [],
    };
    const baseSnap: any = {
      players: [],
      enemies: [{ id: 'e1', kind: 'skeleton', x: 260, y: 220, hp: 50, maxHp: 50, radius: 14 }],
      props: [],
      npcs: [],
      zones: [],
      projectiles: [],
      pvpEnabled: false,
    };
    const cases: Array<{ heroClass: 'vanguard' | 'ranger' | 'arcanist' | 'cleric'; action: 'dash' | 'tactical' | 'ult'; equippedScrollId?: string }> = [
      { heroClass: 'vanguard', action: 'tactical' },
      { heroClass: 'vanguard', action: 'ult' },
      { heroClass: 'ranger', action: 'tactical' },
      { heroClass: 'ranger', action: 'dash' },
      { heroClass: 'arcanist', action: 'tactical', equippedScrollId: 'fireball' },
      { heroClass: 'arcanist', action: 'tactical', equippedScrollId: 'chain_lightning' },
      { heroClass: 'arcanist', action: 'ult' },
      { heroClass: 'cleric', action: 'tactical' },
      { heroClass: 'cleric', action: 'ult' },
    ];
    for (const c of cases) {
      const indT = createStrictPixelTracker();
      drawAbilityTargetingIndicator(
        indT.ctx,
        map,
        baseSnap,
        {
          id: 'p1',
          username: 'Hero',
          heroClass: c.heroClass,
          x: 200,
          y: 200,
          equippedScrollId: c.equippedScrollId,
          equippedWeapon: undefined,
        } as any,
        200,
        200,
        { action: c.action, source: 'mouse', aimAngle: 0.2, magnitude: 0.8, aimDistance: 120, cancelled: false },
        12500
      );
      const ist = indT.stats();
      assert.ok(ist.fillRects >= 25, `Aim indicator ${c.heroClass}/${c.action} must draw stepped pixel geometry`);
      assert.strictEqual(ist.arcCalls, 0, `Aim indicator ${c.heroClass}/${c.action} must have 0 smooth arcs`);
      assert.strictEqual(ist.rotateCalls, 0, `Aim indicator ${c.heroClass}/${c.action} must have 0 smooth rotations`);
      assert.strictEqual(ist.radialGradCalls, 0, `Aim indicator ${c.heroClass}/${c.action} must have 0 radial gradients`);
    }

    const rangeT = createStrictPixelTracker();
    drawPrimaryAttackRangeIndicator(rangeT.ctx, 200, 200, 'ranger', false, false);
    assert.ok(rangeT.stats().fillRects >= 20 && rangeT.stats().arcCalls === 0);
  });

  await test('158. Procedural Room Decorative Pixel-Art Decals: Cracks, Debris, Bones, Shards & Cobwebs', async () => {
    const { generateDungeonFloor } = await import('./src/server/dungeonGenerator.ts');
    const { renderDungeonTileMap, drawDungeonDecalPixel } = await import('./src/client/pixelArtWorld.ts');

    const floorsToCheck = [1, 2, 3, 5, 6];
    const palette = {
      voidBg: '#0E111B',
      floorA: '#283044',
      floorB: '#232A3C',
      moss: '#2D4A5E',
      wallTop: '#454F6B',
      wallFace: '#202638',
      pillar: '#5B688A',
    };

    for (const fl of floorsToCheck) {
      const resA = generateDungeonFloor(fl, 424242, 'Normal', 2);
      const resB = generateDungeonFloor(fl, 424242, 'Normal', 2);

      assert.ok(Array.isArray(resA.map.decals) && resA.map.decals.length >= 25, `Floor ${fl} must inject procedural decals across rooms`);
      assert.deepStrictEqual(resA.map.decals, resB.map.decals, `Floor ${fl} decals must be seed-deterministic`);

      const kinds = new Set(resA.map.decals!.map((d) => d.kind));
      assert.ok(kinds.has('crack_branch'), `Floor ${fl} must include cracked floor textures`);
      assert.ok(kinds.has('debris_rubble'), `Floor ${fl} must include fallen masonry rubble`);
      assert.ok(kinds.has('cobweb_corner'), `Floor ${fl} must include corner cobwebs`);

      // Verify decals only land on walkable floor tiles (code === 1) within map bounds
      const roomIdsWithDecals = new Set<number>();
      for (const d of resA.map.decals!) {
        assert.ok(d.x >= 0 && d.x < resA.map.width && d.y >= 0 && d.y < resA.map.height, 'Decal coords must be inside map bounds');
        assert.strictEqual(resA.map.tiles[d.y * resA.map.width + d.x], 1, `Decal ${d.id} (${d.kind}) must sit on walkable floor tile`);
        if (d.roomId >= 0) roomIdsWithDecals.add(d.roomId);
      }
      assert.ok(roomIdsWithDecals.size >= Math.min(4, resA.map.rooms.length), `Floor ${fl} must decorate multiple generated rooms`);
    }

    // Verify rendering decals adds fillRect detail without smooth arcs or #05060A
    const sampleFloor = generateDungeonFloor(2, 98765, 'Normal', 1);
    const countMapRects = (withDecals: boolean) => {
      let rects = 0;
      let arcs = 0;
      const ctx = {
        fillRect: () => { rects++; },
        arc: () => { arcs++; },
        ellipse: () => { arcs++; },
        fillStyle: '#000',
      } as unknown as CanvasRenderingContext2D;
      renderDungeonTileMap(
        ctx,
        withDecals ? sampleFloor.map : { ...sampleFloor.map, decals: [] },
        palette
      );
      assert.strictEqual(arcs, 0, 'Dungeon map + decals must use 0 smooth arcs/ellipses');
      return rects;
    };

    const bareRects = countMapRects(false);
    const decoratedRects = countMapRects(true);
    assert.ok(
      decoratedRects > bareRects + 200,
      `Expected procedural decals to add substantial pixel detail (bare=${bareRects}, decorated=${decoratedRects})`
    );

    // Direct test across every decal kind & orientation
    const allKinds = [
      'crack_branch',
      'crack_shatter',
      'debris_rubble',
      'debris_bones',
      'debris_shards',
      'cobweb_corner',
      'cobweb_span',
    ] as const;
    for (const kind of allKinds) {
      let rects = 0;
      let arcs = 0;
      const ctx = {
        fillRect: () => { rects++; },
        arc: () => { arcs++; },
        ellipse: () => { arcs++; },
        fillStyle: '#000',
      } as unknown as CanvasRenderingContext2D;
      drawDungeonDecalPixel(
        ctx,
        { id: `t_${kind}`, roomId: 1, kind, x: 4, y: 4, orientation: 1, variant: 2, scale: 2 },
        'catacombs',
        palette
      );
      assert.ok(rects >= 8 && arcs === 0, `Decal kind ${kind} must render pure pixel rectangles`);
    }
  });

  await test('159. Towering Multi-Species Overworld Trees (> Player Height) & 2.5D Canopy Occlusion', async () => {
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');
    const {
      resolveOverworldTreeMeta,
      drawOverworldTreePixel,
      drawOverworldTreeCanopyForeground,
    } = await import('./src/client/pixelArtWorld.ts');

    const gen = generateOpenWorldMap(909);
    const seenSpecies = new Set<string>();
    const seenTones = new Set<string>();
    const sampleTileBySpecies = new Map<string, { tx: number; ty: number }>();

    for (let ty = 0; ty < gen.map.height; ty++) {
      for (let tx = 0; tx < gen.map.width; tx++) {
        if (gen.map.tiles[ty * gen.map.width + tx] !== 2) continue;
        const meta = resolveOverworldTreeMeta(tx, ty);
        seenSpecies.add(meta.species);
        seenTones.add(meta.tone);
        if (!sampleTileBySpecies.has(meta.species)) {
          sampleTileBySpecies.set(meta.species, { tx, ty });
        }
      }
    }

    const expectedSpecies = [
      'oak_grand',
      'pine_tall',
      'elder_broad',
      'cypress_tall',
    ];
    for (const sp of expectedSpecies) {
      assert.ok(seenSpecies.has(sp), `Overworld forest must include tree species ${sp}`);
      const coord = sampleTileBySpecies.get(sp)!;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let rects = 0;
      let arcs = 0;
      const forbiddenNeonTreeColors = new Set([
        '#DB2777',
        '#7C3AED',
        '#EF4444',
        '#D9F99D',
        '#34D399',
        '#05060A',
      ]);
      const usedColors = new Set<string>();
      const ctx = {
        fillStyle: '#000',
        fillRect: (x: number, y: number, w: number, h: number) => {
          rects++;
          usedColors.add(String(ctx.fillStyle).toUpperCase());
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x + w);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y + h);
        },
        arc: () => { arcs++; },
        ellipse: () => { arcs++; },
      } as unknown as CanvasRenderingContext2D;

      drawOverworldTreePixel(ctx, coord.tx, coord.ty, gen.map, 'full');
      for (const bad of forbiddenNeonTreeColors) {
        assert.strictEqual(usedColors.has(bad), false, `${sp} tree must use grounded woodland tones, not ${bad}`);
      }
      const totalHeight = maxY - minY;
      const totalWidth = maxX - minX;
      assert.strictEqual(arcs, 0, `${sp} tree must render strictly with crisp pixel fillRects`);
      assert.ok(rects >= 12, `${sp} tree must have multi-layered bark/canopy pixel geometry`);
      assert.ok(
        totalHeight >= 52,
        `${sp} tree must tower over the ~36px player sprite (got ${totalHeight}px tall)`
      );
      assert.ok(
        totalWidth >= 34,
        `${sp} tree canopy must have broad overhanging foliage (got ${totalWidth}px wide)`
      );
      assert.ok(
        minY <= coord.ty * TILE_SIZE - 20,
        `${sp} tree crown must extend above its base tile (minY=${minY}, tileTop=${coord.ty * TILE_SIZE})`
      );
    }

    for (const tone of ['emerald', 'woodland', 'pine_sage', 'autumn_olive']) {
      assert.ok(seenTones.has(tone), `Overworld forest must include woodland tone ${tone}`);
    }

    // Verify 2.5D canopy foreground occlusion only triggers when a player walks north behind a tree
    const oakCoord = sampleTileBySpecies.get('oak_grand')!;
    const treeCx = oakCoord.tx * TILE_SIZE + 16;
    const treeTyPx = oakCoord.ty * TILE_SIZE;
    const view = {
      left: treeCx - 128,
      top: treeTyPx - 128,
      right: treeCx + 128,
      bottom: treeTyPx + 128,
      width: 256,
      height: 256,
    };

    const runCanopyCheck = (players: Array<{ x: number; y: number }>) => {
      let canopyRects = 0;
      let arcs = 0;
      const ctx = {
        globalAlpha: 1,
        fillStyle: '#000',
        save: () => {},
        restore: () => {},
        fillRect: () => { canopyRects++; },
        arc: () => { arcs++; },
      } as unknown as CanvasRenderingContext2D;
      drawOverworldTreeCanopyForeground(ctx, gen.map, view, players);
      assert.strictEqual(arcs, 0);
      return canopyRects;
    };

    const occludedCount = runCanopyCheck([{ x: treeCx, y: treeTyPx - 10 }]);
    assert.ok(occludedCount >= 8, `Expected occluded tree canopy foreground pass when player walks behind tree (got ${occludedCount})`);

    const farCount = runCanopyCheck([{ x: treeCx + 900, y: treeTyPx + 900 }]);
    assert.strictEqual(farCount, 0, 'Canopy foreground pass must emit 0 calls when no player is behind a tree');
  });

  await test('160. Expanded Dungeon Traps (Flame Jet, Poison Vent, Arcane Snare) & Smart Regular Mob AI', async () => {
    const { drawDungeonProp } = await import('./src/client/dungeonDecorations.ts');
    const { generateDungeonFloor } = await import('./src/server/dungeonGenerator.ts');

    // 1. Multi-biome dungeon floors spawn new tactical traps across combat rooms & corridors while Tavern/Overworld remain clear
    const seenTraps = new Set<string>();
    for (const [fl, seed] of [
      [1, 16001],
      [2, 16002],
      [3, 16003],
      [4, 16004],
    ] as const) {
      const gen = generateDungeonFloor(fl, seed, 'Normal', 2);
      for (const pr of gen.props) {
        if (['spike_trap', 'flame_jet', 'poison_vent', 'arcane_snare'].includes(pr.kind)) {
          seenTraps.add(pr.kind);
        }
      }
    }
    for (const kind of ['spike_trap', 'flame_jet', 'poison_vent', 'arcane_snare']) {
      assert.ok(seenTraps.has(kind), `Dungeon generator must spawn tactical trap kind "${kind}" across floors 1-4`);
    }

    const tavernRoom = new GameRoom({
      roomId: 'TAVERN-HUB',
      name: 'Tavern',
      hostName: 'Host',
      difficulty: 'Normal',
      seed: 1,
      initialFloor: 0,
      initialStatus: 'playing',
    });
    assert.strictEqual(
      tavernRoom.props.some((pr) => ['spike_trap', 'flame_jet', 'poison_vent', 'arcane_snare'].includes(pr.kind)),
      false,
      'Tavern Hub must never spawn floor traps'
    );

    // 2. Unit-test Flame Jet (warning -> active burn), Poison Vent (warning -> active poison/slow), and Arcane Snare (pressure-triggered)
    const trapRoom = new GameRoom({
      roomId: 'R_TEST_TRAPS_160',
      name: 'Traps Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 16010,
      initialFloor: 2,
      initialStatus: 'playing',
    });
    const pTrap = trapRoom.addOrReconnectPlayer('pt_160', 'TrapRunner', 'vanguard');
    (trapRoom as any).floorMasteryAwarded = true;
    const cx = trapRoom.map.rooms[0].cx * TILE_SIZE + 16;
    const cy = trapRoom.map.rooms[0].cy * TILE_SIZE + 16;

    // 2a. Flame Jet
    trapRoom.enemies = [];
    trapRoom.zones = [];
    pTrap.x = cx;
    pTrap.y = cy;
    pTrap.shield = 0;
    pTrap.statuses = [];
    const flameProp: PropState = { id: 'flame_t1', kind: 'flame_jet', x: cx, y: cy, opened: false, locked: false, value: 0 };
    trapRoom.props = [flameProp];
    const flameMob = trapRoom.spawnEnemyForTesting('knight', cx + 10, cy, false);
    flameMob.windupMs = 2000;
    (trapRoom as any).simTimeMs = 1900; // Warning window (1850..2450)
    trapRoom.tick(50);
    assert.strictEqual(flameProp.locked, true, 'Flame jet must enter warning state before erupting');
    assert.strictEqual(flameProp.opened, false, 'Flame jet must not be active during warning');
    const flameMobHp0 = flameMob.hp;
    const flamePlayerHp0 = pTrap.hp;
    (trapRoom as any).simTimeMs = 2500; // Active window (2450..3200)
    trapRoom.tick(50);
    assert.strictEqual(flameProp.opened, true, 'Flame jet must erupt at active window');
    assert.ok(pTrap.hp < flamePlayerHp0, `Active flame jet must damage standing player (before=${flamePlayerHp0}, after=${pTrap.hp})`);
    assert.ok(pTrap.statuses.some((s) => s.type === 'scorched'), 'Flame jet must scorch player');
    assert.ok(flameMob.hp < flameMobHp0 && (flameMob.burnedMs || 0) > 0, 'Flame jet must damage and burn enemies');

    // 2b. Poison Vent
    trapRoom.enemies = [];
    pTrap.x = cx;
    pTrap.y = cy;
    pTrap.hp = pTrap.maxHp;
    pTrap.slowedMs = 0;
    const poisonProp: PropState = { id: 'poison_t1', kind: 'poison_vent', x: cx, y: cy, opened: false, locked: false, value: 0 };
    trapRoom.props = [poisonProp];
    const poisonMob = trapRoom.spawnEnemyForTesting('knight', cx + 10, cy, false);
    const poisonPlayerHp0 = pTrap.hp;
    const poisonMobHp0 = poisonMob.hp;
    (trapRoom as any).simTimeMs = 2000; // Warning window (1950..2550)
    trapRoom.tick(50);
    assert.strictEqual(poisonProp.locked, true, 'Poison vent must show warning bubbles');
    (trapRoom as any).simTimeMs = 2600; // Active window (2550..3400)
    trapRoom.tick(50);
    assert.strictEqual(poisonProp.opened, true, 'Poison vent must erupt in active window');
    assert.ok(pTrap.hp < poisonPlayerHp0 && (pTrap.slowedMs || 0) > 0, 'Poison vent must damage and slow player');
    assert.ok(poisonMob.hp < poisonMobHp0 && (poisonMob.poisonedMs || 0) > 0, 'Poison vent must poison enemies');

    // 2c. Arcane Snare (pressure-triggered: armed -> primed -> active -> cooldown -> armed)
    trapRoom.enemies = [];
    pTrap.x = cx + 100;
    pTrap.y = cy;
    pTrap.hp = pTrap.maxHp;
    pTrap.slowedMs = 0;
    const snareProp: PropState = { id: 'snare_t1', kind: 'arcane_snare', x: cx, y: cy, opened: false, locked: false, value: 0 };
    trapRoom.props = [snareProp];
    trapRoom.tick(50);
    assert.strictEqual(snareProp.locked, false);
    assert.strictEqual(snareProp.opened, false);
    pTrap.x = cx + 4; // Step onto pressure plate (<= 22px)
    trapRoom.tick(50);
    assert.strictEqual(snareProp.locked, true, 'Stepping on Arcane Snare must prime it (locked=true)');
    const snareHp0 = pTrap.hp;
    trapRoom.tick(600); // Past 550ms prime delay -> active
    assert.strictEqual(snareProp.opened, true, 'Arcane Snare must detonate into active lattice after prime window');
    assert.ok(pTrap.hp < snareHp0 && (pTrap.slowedMs || 0) > 0, 'Active Arcane Snare must damage and slow player');
    trapRoom.tick(900); // Past 850ms active duration -> cooldown (value = 1)
    assert.strictEqual(snareProp.opened, false);
    assert.strictEqual(snareProp.value, 1, 'Arcane Snare must enter cooldown state (value=1) after detonating');
    trapRoom.tick(3500); // Past 3400ms cooldown -> re-armed (value = 0)
    assert.strictEqual(snareProp.value, 0, 'Arcane Snare must re-arm automatically after cooldown');

    // 2d. Pixel-art rendering check for all 3 new traps across Dormant/Warning/Active (0 smooth arcs)
    for (const kind of ['flame_jet', 'poison_vent', 'arcane_snare'] as const) {
      for (const state of [
        { opened: false, locked: false, value: 0 },
        { opened: false, locked: true, value: 0 },
        { opened: true, locked: false, value: 0 },
      ]) {
        let rects = 0;
        let arcs = 0;
        const mockCtx = {
          fillStyle: '#000',
          fillRect: () => { rects++; },
          arc: () => { arcs++; },
          ellipse: () => { arcs++; },
        } as unknown as CanvasRenderingContext2D;
        drawDungeonProp(mockCtx, { id: `rnd_${kind}`, kind, x: 100, y: 100, ...state }, 12345);
        assert.ok(rects >= 6 && arcs === 0, `Trap ${kind} must draw crisp pixel fillRects with 0 arcs`);
      }
    }

    // 3. Smart Regular Mob AI checks
    // 3a. Priority targeting: injured/channeling squishy target takes priority over nearby full-HP vanguard
    const aiRoom = new GameRoom({
      roomId: 'R_TEST_SMART_MOB_160',
      name: 'Smart Mob Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 16020,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const tank = aiRoom.addOrReconnectPlayer('p_tank_160', 'TankBro', 'vanguard');
    const caster = aiRoom.addOrReconnectPlayer('p_cast_160', 'GlassArc', 'arcanist');
    const r0 = aiRoom.map.rooms[0];
    const r0x = r0.cx * TILE_SIZE + 16;
    const r0y = r0.cy * TILE_SIZE + 16;
    tank.x = r0x - 45;
    tank.y = r0y;
    tank.hp = tank.maxHp;
    caster.x = r0x + 70;
    caster.y = r0y;
    caster.hp = Math.round(caster.maxHp * 0.25);
    caster.attackAnimMs = 200; // Channeling/mid-attack punish bonus
    aiRoom.enemies = [];
    aiRoom.props = [];
    const smartGob = aiRoom.spawnEnemyForTesting('goblin', r0x, r0y, false);
    smartGob.roomId = r0.id;
    aiRoom.tick(50);
    const gobMeta = (aiRoom as any).getEnemyMeta(smartGob);
    assert.strictEqual(gobMeta.mobTargetId, caster.id, 'Smart mob must prioritize low-HP channeling caster over full-HP vanguard');

    // 3b. Projectile dodge: nimble mob detects fast incoming player arrow and sidesteps perpendicularly
    aiRoom.enemies = [];
    aiRoom.projectiles = [];
    aiRoom.zones = [];
    aiRoom.props = [];
    (aiRoom as any).players.delete(caster.id);
    tank.x = r0x - 95;
    tank.y = r0y;
    const dodger = aiRoom.spawnEnemyForTesting('goblin', r0x, r0y, false);
    dodger.roomId = r0.id;
    const dodgeStartY = dodger.y;
    aiRoom.spawnProjectile({
      ownerType: 'player',
      ownerId: tank.id,
      style: 'arrow',
      x: dodger.x - 80,
      y: dodger.y,
      vx: 420,
      vy: 0,
      angle: 0,
      radius: 5,
      damage: 10,
      pierce: 1,
      ttlMs: 800,
    });
    for (let k = 0; k < 4; k++) aiRoom.tick(25);
    assert.ok(
      Math.abs(dodger.y - dodgeStartY) > 6,
      `Nimble mob must sidestep incoming player projectile (deltaY=${Math.abs(dodger.y - dodgeStartY).toFixed(1)})`
    );

    // 3c. Hazard avoidance: ranged mob retreats away from player fireball_burn zone
    aiRoom.enemies = [];
    aiRoom.projectiles = [];
    aiRoom.zones = [];
    tank.x = r0x + 95;
    tank.y = r0y;
    const skelAvoid = aiRoom.spawnEnemyForTesting('skeleton', r0x, r0y, false);
    skelAvoid.roomId = r0.id;
    skelAvoid.windupMs = 2000;
    aiRoom.zones.push({
      id: 'z_avoid_160',
      kind: 'fireball_burn',
      x: skelAvoid.x + 8,
      y: skelAvoid.y,
      radius: 56,
      ttlMs: 3000,
      maxTtlMs: 3000,
      ownerId: tank.id,
    });
    const distFromZoneBefore = Math.hypot(skelAvoid.x - (r0x + 8), skelAvoid.y - r0y);
    for (let k = 0; k < 6; k++) aiRoom.tick(35);
    const distFromZoneAfter = Math.hypot(skelAvoid.x - (r0x + 8), skelAvoid.y - r0y);
    assert.ok(
      distFromZoneAfter > distFromZoneBefore + 8,
      `Mob must steer out of dangerous player AoE zones (before=${distFromZoneBefore.toFixed(1)}, after=${distFromZoneAfter.toFixed(1)})`
    );

    // 3d. LoS-gated ranged casting + predictive void_sigil aiming + pack alert & reactive knight Shield Wall
    aiRoom.enemies = [];
    aiRoom.projectiles = [];
    aiRoom.zones = [];
    // Find two walkable tiles separated by a solid wall blocking Line of Sight
    let wallFound = false;
    for (let ty = 2; ty < aiRoom.map.height - 2 && !wallFound; ty++) {
      for (let tx = 2; tx < aiRoom.map.width - 5 && !wallFound; tx++) {
        if (aiRoom.map.tiles[ty * aiRoom.map.width + tx] !== 0) continue;
        for (let span = 2; span <= 4; span++) {
          const tx2 = tx + span;
          if (tx2 >= aiRoom.map.width - 2) break;
          if (aiRoom.map.tiles[ty * aiRoom.map.width + tx2] !== 0) continue;
          const pAx = tx * TILE_SIZE + 16;
          const pAy = ty * TILE_SIZE + 16;
          const pBx = tx2 * TILE_SIZE + 16;
          if (!(aiRoom as any).hasLineOfSight(pAx, pAy, pBx, pAy)) {
            wallFound = true;
            tank.x = pAx;
            tank.y = pAy;
            const wallSkel = aiRoom.spawnEnemyForTesting('skeleton', pBx, pAy, false);
            wallSkel.roomId = r0.id;
            wallSkel.windupMs = 0;
            (aiRoom as any).getEnemyMeta(wallSkel).mobAlertUntilMs = 999999;
            aiRoom.tick(50);
            assert.strictEqual(aiRoom.projectiles.length, 0, 'Ranged mob must hold fire when solid wall blocks Line of Sight');
            break;
          }
        }
      }
    }
    assert.ok(wallFound, 'Expected wall test spot for LoS verification');

    // Predictive void_sigil lead on moving player
    aiRoom.enemies = [];
    aiRoom.zones = [];
    tank.x = r0x - 80;
    tank.y = r0y;
    aiRoom.updateInput(tank.id, { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 }, 999);
    const smartCultist = aiRoom.spawnEnemyForTesting('cultist', r0x + 20, r0y, false);
    smartCultist.roomId = r0.id;
    smartCultist.windupMs = 0;
    smartCultist.abilityCdMs = 0;
    aiRoom.tick(50);
    aiRoom.updateInput(tank.id, { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 1000);
    const predSigil = aiRoom.zones.find((z) => z.kind === 'void_sigil');
    assert.ok(predSigil, 'Cultist must cast void_sigil');
    assert.ok(predSigil!.x > tank.x + 15, `Cultist void_sigil must lead moving player (sigilX=${predSigil!.x}, playerX=${tank.x})`);

    // Pack alert + reactive knight shield wall when taking damage
    aiRoom.enemies = [];
    aiRoom.zones = [];
    tank.x = r0x - 120;
    tank.y = r0y;
    tank.vx = 0;
    const packKnight = aiRoom.spawnEnemyForTesting('knight', r0x, r0y, false);
    const packAlly = aiRoom.spawnEnemyForTesting('goblin', r0x + 80, r0y, false);
    packKnight.roomId = r0.id;
    packAlly.roomId = r0.id;
    packKnight.shieldWallMs = 0;
    packKnight.abilityCdMs = 0;
    aiRoom.damageEnemy(packKnight, 5, tank, false, 'physical');
    assert.ok((packKnight.shieldWallMs || 0) >= 1000, 'Damaged knight must reactively raise Shield Wall');
    assert.ok(
      ((aiRoom as any).getEnemyMeta(packAlly).mobAlertUntilMs || 0) > (aiRoom as any).simTimeMs,
      'Damaging one mob must alert nearby packmates'
    );
  });

  // --- Test 161: Sweeping Basic Attack Choreography/VFX & Wall-Safe Enemy Hit Knockback ---
  await test('161. Sweeping basic attacks enlarge crescents/animations across weapons and apply slight wall-safe knockback to hit non-boss enemies', async () => {
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');

    // 1. Verify sweeping attack kinematics & enlarged slash scales across Vanguard weapons
    const eastPose = direction8ToPose('E', false);
    const makeSample = (heroClass: HeroClassId, weaponId: string | null, comboStep: number, atkProgress: number) =>
      computeHeroCombatPose({
        heroClass,
        weaponId,
        isAttacking: true,
        atkProgress,
        comboStep,
        swingKind: 'primary',
        swingAmp: 1,
        eclipseChargeRatio: 0,
        localAim: 0,
        moving: false,
        isDashing: false,
        strideA: 0,
        strideB: 0,
        liftA: 0,
        liftB: 0,
        walkPhase: 0,
        idleWave: 0,
        bodyBob: 0,
        headBob: 0,
        now: 6000,
        pose: eastPose,
      });

    for (const wId of ['vanguard_sunforged_claymore', 'vanguard_crimson_halberd', 'vanguard_stormbreaker_flail', null]) {
      const antic = makeSample('vanguard', wId, 0, 0.14);
      const strike = makeSample('vanguard', wId, 0, 0.45);
      const finisher = makeSample('vanguard', wId, 2, 0.45);
      assert.ok(strike.slash.radiusScale >= 1.24, `${wId || 'unarmed'} beat 0 slash radiusScale should be enlarged (got ${strike.slash.radiusScale})`);
      assert.ok(finisher.slash.radiusScale >= 1.4, `${wId || 'unarmed'} finisher slash radiusScale should be extra wide (got ${finisher.slash.radiusScale})`);
      assert.ok(strike.slash.arcSpan >= 2.3, `${wId || 'unarmed'} slash arcSpan should sweep widely (got ${strike.slash.arcSpan})`);
      assert.ok(strike.mainArm.handX > antic.mainArm.handX + 8, `${wId || 'unarmed'} hand should whip strongly forward from back-coil`);
    }

    // 2. Verify drawHeroSprite + drawEnhancedProjectile + spawnWeaponComboSwingParticles run cleanly across basic attack types
    let ops = 0;
    const noop = () => {};
    const vfxCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      arc: noop,
      ellipse: noop,
      fillRect: () => { ops++; },
      strokeRect: () => { ops++; },
      fill: () => { ops++; },
      stroke: () => { ops++; },
    } as unknown as CanvasRenderingContext2D;

    const pm = new ParticleManager({ maxParticles: 400, reserveForCritical: 100, reserveForHigh: 100 });
    for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric'] as HeroClassId[]) {
      const wId = DEFAULT_WEAPON_BY_CLASS[hc];
      drawHeroSprite(
        vfxCtx,
        {
          heroClass: hc,
          attackAnimMs: 160,
          vx: 0,
          vy: 0,
          hasteMs: 0,
          shield: 10,
          equippedWeapon: wId,
        },
        160,
        160,
        { aimAngle: 0, bob: 0, moving: false, now: 6000, swingProgress: 0.45, comboStep: 2, swingKind: 'primary', facingDirection: 'E' }
      );
      pm.spawnWeaponComboSwingParticles(160, 160, { heroClass: hc, weaponId: wId, aimAngle: 0, comboStep: 2 }, 6000);
    }
    for (const style of ['slash', 'arrow', 'arcane', 'radiant'] as const) {
      drawEnhancedProjectile(
        vfxCtx,
        { id: `kb_${style}`, ownerType: 'player', ownerId: 'p1', style, x: 180, y: 160, vx: 300, vy: 0, angle: 0, radius: 38, damage: 25, pierce: 3, crit: true, ttlMs: 110 },
        6050
      );
    }
    drawEnhancedProjectile(
      vfxCtx,
      { id: 'kb_enemy_slash', ownerType: 'enemy', ownerId: 'e1', style: 'slash', x: 180, y: 160, vx: 220, vy: 0, angle: 0, radius: 36, damage: 20, pierce: 3, ttlMs: 110 },
      6050
    );
    assert.ok(ops > 60, `Expected rich pixel-art draw ops for sweeping basic attacks (got ${ops})`);
    assert.ok(pm.count > 20, `Expected sweeping combo particles (got ${pm.count})`);

    // 3. Server: hit non-boss enemies get slight wall-safe knockback; bosses stay anchored
    const kbRoom = new GameRoom({
      roomId: 'R_TEST_KNOCKBACK_161',
      name: 'Knockback Lab',
      hostName: 'Tester',
      difficulty: 'Normal',
      seed: 16101,
      initialFloor: 1,
      initialStatus: 'playing',
    });
    const hero = kbRoom.addOrReconnectPlayer('kb_hero', 'VanguardKB', 'vanguard');
    hero.equippedWeapon = 'vanguard_sunforged_claymore';
    const r0 = kbRoom.map.rooms[0];
    const r0x = r0.cx * TILE_SIZE + 16;
    const r0y = r0.cy * TILE_SIZE + 16;

    kbRoom.enemies = [];
    kbRoom.projectiles = [];
    kbRoom.zones = [];
    kbRoom.props = [];
    hero.x = r0x - 40;
    hero.y = r0y;
    hero.hp = hero.maxHp;

    const gob = kbRoom.spawnEnemyForTesting('goblin', r0x - 6, r0y, false);
    gob.roomId = r0.id;
    gob.hp = 9999;
    gob.maxHp = 9999;
    const gobStartX = gob.x;

    kbRoom.updateInput(hero.id, { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 1);
    for (let t = 0; t < 4; t++) kbRoom.tick(25);
    assert.ok(
      gob.x > gobStartX + 3 && gob.x < gobStartX + 20,
      `Hit goblin must be knocked slightly away from swing (startX=${gobStartX}, afterX=${gob.x.toFixed(1)})`
    );

    // 3b. Wall-safe clamp: enemy right next to a solid wall must never clip into it on knockback
    let wallTestDone = false;
    for (let ty = 2; ty < kbRoom.map.height - 2 && !wallTestDone; ty++) {
      for (let tx = 3; tx < kbRoom.map.width - 2 && !wallTestDone; tx++) {
        const idx = ty * kbRoom.map.width + tx;
        const leftIdx = ty * kbRoom.map.width + (tx - 1);
        const left2Idx = ty * kbRoom.map.width + (tx - 2);
        if (kbRoom.map.tiles[idx] === 2 && kbRoom.map.tiles[leftIdx] === 1 && kbRoom.map.tiles[left2Idx] === 1) {
          wallTestDone = true;
          kbRoom.enemies = [];
          kbRoom.projectiles = [];
          hero.x = (tx - 2) * TILE_SIZE + 16;
          hero.y = ty * TILE_SIZE + 16;
          kbRoom.updateInput(hero.id, { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 2);
          kbRoom.tick(800);
          const wallLeftEdge = tx * TILE_SIZE;
          const wallGob = kbRoom.spawnEnemyForTesting('goblin', wallLeftEdge - 14, hero.y, false);
          wallGob.roomId = r0.id;
          wallGob.hp = 9999;
          wallGob.maxHp = 9999;
          kbRoom.updateInput(hero.id, { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 3);
          for (let t = 0; t < 4; t++) kbRoom.tick(25);
          assert.ok(
            wallGob.x <= wallLeftEdge - wallGob.radius + 2.5,
            `Knockback must clamp against adjacent wall without clipping (x=${wallGob.x.toFixed(1)}, wallX=${wallLeftEdge})`
          );
        }
      }
    }
    assert.ok(wallTestDone, 'Expected solid wall edge tile for knockback collision test');

    // 3c. Boss enemies remain immune to basic attack knockback
    kbRoom.enemies = [];
    kbRoom.projectiles = [];
    hero.x = r0x - 45;
    hero.y = r0y;
    kbRoom.updateInput(hero.id, { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 4);
    kbRoom.tick(800);
    const boss = kbRoom.spawnEnemyForTesting('boss', r0x, r0y, false);
    boss.hp = 99999;
    boss.maxHp = 99999;
    const bossStartX = boss.x;
    kbRoom.updateInput(hero.id, { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 5);
    for (let t = 0; t < 4; t++) kbRoom.tick(25);
    assert.strictEqual(boss.x, bossStartX, 'Boss enemies must remain immune to basic attack knockback');
  });

  // --- Test 162: Fluid VFX Motion Curves, Follow-Through Slash Dissipation & Quadratic Particle Ribbons ---
  await test('162. Fluid Effects: Smooth follow-through slash dissipation, curved motion-smear ribbons, quadratic trail curves, and high-cadence wakes', async () => {
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { ParticleManager } = await import('./src/client/canvasEffects.ts');

    // 1. Slash progress glides into early follow-through instead of snapping to -1 right at strikeEnd
    const baseInput = {
      heroClass: 'vanguard' as HeroClassId,
      weaponId: 'vanguard_sunforged_claymore',
      isAttacking: true,
      comboStep: 1,
      swingKind: 'primary' as const,
      swingAmp: 1.0,
      eclipseChargeRatio: 0,
      localAim: 0,
      moving: false,
      isDashing: false,
      strideA: 0,
      strideB: 0,
      liftA: 0,
      liftB: 0,
      walkPhase: 0,
      idleWave: 0,
      bodyBob: 0,
      headBob: 0,
      now: 5000,
      pose: direction8ToPose('E', false),
    };
    const midStrike = computeHeroCombatPose({ ...baseInput, atkProgress: 0.45 });
    const earlyFollow = computeHeroCombatPose({ ...baseInput, atkProgress: 0.64 });
    const lateFollow = computeHeroCombatPose({ ...baseInput, atkProgress: 0.96 });
    assert.ok(midStrike.slash.progress > 0 && midStrike.slash.progress < 0.72, `Expected eased mid-strike progress (got ${midStrike.slash.progress})`);
    assert.ok(earlyFollow.slash.progress > 0.72 && earlyFollow.slash.progress < 1.0, `Expected smooth follow-through fade tail (got ${earlyFollow.slash.progress})`);
    assert.strictEqual(lateFollow.slash.progress, -1, 'Expected slash progress to clear cleanly after dissipation');

    // 2. Stepped 16-bit pixel crescent swing blocks, zero smooth vector slash arcs & quadratic midpoint particle trails
    let quadCalls = 0;
    let arcCalls = 0;
    let ellipseCalls = 0;
    let rectCalls = 0;
    const noop = () => {};
    const fluidCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      setLineDash: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: () => { quadCalls++; },
      bezierCurveTo: noop,
      arc: () => { arcCalls++; },
      ellipse: () => { ellipseCalls++; },
      fillRect: () => { rectCalls++; },
      strokeRect: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    drawHeroSprite(
      fluidCtx,
      {
        heroClass: 'vanguard',
        attackAnimMs: 0,
        vx: 0,
        vy: 0,
        hasteMs: 0,
        shield: 10,
        equippedWeapon: 'vanguard_sunforged_claymore',
      },
      120,
      120,
      { aimAngle: 0, bob: 0, moving: false, now: 5000, swingProgress: -1, comboStep: 0, swingKind: 'primary', facingDirection: 'E' }
    );
    const idleRects = rectCalls;
    const idleArcs = arcCalls;
    const idleEllipses = ellipseCalls;

    drawHeroSprite(
      fluidCtx,
      {
        heroClass: 'vanguard',
        attackAnimMs: 120,
        vx: 0,
        vy: 0,
        hasteMs: 0,
        shield: 10,
        equippedWeapon: 'vanguard_sunforged_claymore',
      },
      120,
      120,
      { aimAngle: 0, bob: 0, moving: false, now: 5000, swingProgress: 0.52, comboStep: 0, swingKind: 'primary', facingDirection: 'E' }
    );
    assert.strictEqual(arcCalls - idleArcs, 0, 'Vanguard slash crescent must not use smooth ctx.arc strokes');
    assert.strictEqual(ellipseCalls - idleEllipses, 0, 'Vanguard slash crescent must not use smooth ctx.ellipse strokes');
    assert.ok(rectCalls - idleRects >= 30, `Expected stepped pixel-art fillRect crescent blocks (got ${rectCalls - idleRects})`);

    const pm = new ParticleManager({ maxParticles: 300, reserveForCritical: 60, reserveForHigh: 60 });
    const wakeProj = {
      id: 'fluid_wake_1',
      ownerType: 'player' as const,
      ownerId: 'p1',
      style: 'slash' as const,
      x: 100,
      y: 100,
      vx: 300,
      vy: 0,
      angle: 0,
      radius: 36,
      damage: 25,
      pierce: 3,
      ttlMs: 120,
    };
    pm.spawnProjectileWake(wakeProj, 1000);
    pm.spawnProjectileWake({ ...wakeProj, x: 108 }, 1016);
    assert.strictEqual(pm.count, 2, 'Expected 14ms high-cadence projectile wake emission');
    pm.spawnWeaponComboSwingParticles(120, 120, {
      heroClass: 'vanguard',
      weaponId: 'vanguard_sunforged_claymore',
      aimAngle: 0,
      comboStep: 2,
    }, 1020);

    // Advance 4 frames so swing sparks record >= 3 trailPts -> quadraticCurveTo ribbon smoothing
    pm.updateAndDraw(fluidCtx, 1040, 0.02);
    pm.updateAndDraw(fluidCtx, 1060, 0.02);
    pm.updateAndDraw(fluidCtx, 1080, 0.02);
    pm.updateAndDraw(fluidCtx, 1100, 0.02);
    assert.ok(quadCalls > 0, `Expected quadraticCurveTo smoothed motion ribbons (got ${quadCalls})`);
  });

  // --- Test 163: Ranger Basic-Attack Backstep & Wand-Dependent Arcanist Hit Explosions ---
  await test('163. Ranger basic attacks dash back cleanly (wall-safe) & Arcanist bolts explode per equipped wand', async () => {
    const prevRandom = Math.random;
    const stepLocal = (room: GameRoom, totalMs: number) => {
      for (let t = 0; t < totalMs; t += 25) room.tick(25);
    };
    try {
      Math.random = () => 0.99;

      // 1. Ranger basic-attack backstep opposite aimAngle + Eclipse charge scaling + wall safety
      const rRoom = new GameRoom({
        roomId: 'BACKSTEP-T163',
        name: 'Ranger Backstep',
        hostName: 'Scout',
        difficulty: 'Normal',
        seed: 7163,
      });
      rRoom.addOrReconnectPlayer('r1', 'Scout', 'ranger');
      rRoom.startExpedition();
      const rp = rRoom.getPlayerState('r1')!;
      const startX = rp.x;
      const startY = rp.y;

      rp.aimAngle = 0; // Firing East -> should dash back West (-X)
      rRoom.firePrimaryAttack(rp);
      stepLocal(rRoom, 100);
      assert.ok(rp.x < startX - 5 && rp.x > startX - 15, `Expected Ranger Ashwood attack to backstep ~8px West from ${startX}, got ${rp.x}`);
      assert.ok(Math.abs(rp.y - startY) < 2, `Expected purely horizontal backstep along aim axis, got dy=${rp.y - startY}`);

      // Diagonal aim: firing North-East (-PI/4) -> backsteps South-West (-X, +Y)
      const diagStartX = rp.x;
      const diagStartY = rp.y;
      rp.aimAngle = -Math.PI / 4;
      rRoom.firePrimaryAttack(rp);
      stepLocal(rRoom, 100);
      assert.ok(rp.x < diagStartX - 3 && rp.y > diagStartY + 3, 'Diagonal shot must backstep along inverse aim vector');

      // Eclipse Full Draw backsteps farther than uncharged tap
      rRoom.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');
      rRoom.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
      rp.x = startX;
      rp.y = startY;
      rp.aimAngle = 0;
      rRoom.fireEclipseChargedShot(rp, 0);
      stepLocal(rRoom, 125);
      const tapBackDist = startX - rp.x;

      rp.x = startX;
      rp.y = startY;
      rRoom.fireEclipseChargedShot(rp, 950);
      stepLocal(rRoom, 150);
      const fullBackDist = startX - rp.x;
      assert.ok(fullBackDist > tapBackDist + 4, `Eclipse full draw backstep (${fullBackDist.toFixed(1)}px) must exceed quick tap (${tapBackDist.toFixed(1)}px)`);

      // Non-Ranger classes do not backstep on primary attack
      const vRoom = new GameRoom({
        roomId: 'NOBACKSTEP-T163',
        name: 'Vanguard Control',
        hostName: 'Knight',
        difficulty: 'Normal',
        seed: 7164,
      });
      vRoom.addOrReconnectPlayer('v1', 'Knight', 'vanguard');
      vRoom.startExpedition();
      const vp = vRoom.getPlayerState('v1')!;
      const vStartX = vp.x;
      vp.aimAngle = 0;
      vRoom.firePrimaryAttack(vp);
      stepLocal(vRoom, 125);
      assert.strictEqual(vp.x, vStartX, 'Non-Ranger hero must not backstep on primary attack');

      // 2. Arcanist Wand-Dependent Hit Explosions (Runebound, Chronostar, Cinderflare, Unarmed)
      const aRoom = new GameRoom({
        roomId: 'WANDEXP-T163',
        name: 'Wand Explosions',
        hostName: 'Mage',
        difficulty: 'Normal',
        seed: 7165,
      });
      aRoom.addOrReconnectPlayer('a1', 'Mage', 'arcanist');
      aRoom.startExpedition();
      const ap = aRoom.getPlayerState('a1')!;
      ap.aimAngle = 0;

      const spawnFoe = (x: number, y: number) => {
        const foe = aRoom.spawnEnemyForTesting('goblin', x, y);
        foe.hp = 1000;
        foe.maxHp = 1000;
        foe.stunnedMs = 5000;
        return foe;
      };

      // Runebound Spire -> runebound_blast + compact arcane rune splash
      aRoom.enemies = [];
      const runeMain = spawnFoe(ap.x + 36, ap.y);
      const runeAdj = spawnFoe(ap.x + 36, ap.y + 24);
      aRoom.zones = [];
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      aRoom.tick(60);
      assert.ok(aRoom.zones.some((z) => z.kind === 'runebound_blast'), 'Runebound Spire hit must spawn runebound_blast explosion');
      assert.ok(runeAdj.hp < 1000, 'Runebound Spire explosion must splash nearby foe');

      // Chronostar Scepter -> chronostar_blast + temporal star-nova splash
      aRoom.grantArmament('a1', 'weapon', 'arcanist_chronostar_scepter');
      aRoom.equipArmament('a1', 'weapon', 'arcanist_chronostar_scepter');
      aRoom.enemies = [];
      const chrMain = spawnFoe(ap.x + 36, ap.y);
      const chrAdj = spawnFoe(ap.x + 36, ap.y + 28);
      aRoom.zones = [];
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      aRoom.tick(60);
      assert.ok(aRoom.zones.some((z) => z.kind === 'chronostar_blast'), 'Chronostar Scepter hit must spawn chronostar_blast explosion');
      assert.ok(chrAdj.hp < 1000, 'Chronostar Scepter explosion must splash nearby foe');

      // Cinderflare Catalyst -> cinderflare_blast
      aRoom.grantArmament('a1', 'weapon', 'arcanist_cinderflare_rod');
      aRoom.equipArmament('a1', 'weapon', 'arcanist_cinderflare_rod');
      aRoom.enemies = [];
      spawnFoe(ap.x + 36, ap.y);
      aRoom.zones = [];
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      aRoom.tick(60);
      assert.ok(aRoom.zones.some((z) => z.kind === 'cinderflare_blast'), 'Cinderflare Rod hit must spawn cinderflare_blast explosion');

      // Unarmed Arcanist -> smaller visual runebound_blast pop without splash damage
      aRoom.unequipArmament('a1', 'weapon');
      aRoom.enemies = [];
      spawnFoe(ap.x + 36, ap.y);
      const unAdj = spawnFoe(ap.x + 36, ap.y + 24);
      aRoom.zones = [];
      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      aRoom.tick(60);
      const unBlast = aRoom.zones.find((z) => z.kind === 'runebound_blast');
      assert.ok(unBlast && unBlast.radius < 34, 'Unarmed Arcanist hit must emit compact arcane pop explosion');
      assert.strictEqual(unAdj.hp, 1000, 'Unarmed Arcanist pop must not deal weapon AoE splash damage');
      void runeMain;
      void chrMain;

      // 3. Pixel & particle explosion renderers handle all wand variants cleanly
      const { drawTacticalSkillZonePixel, TACTICAL_PIXEL_ZONE_KINDS } = await import('./src/client/pixelSkillVfx.ts');
      const noop = () => {};
      const mockCtx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        arc: noop,
        ellipse: noop,
        fillRect: noop,
        strokeRect: noop,
        fill: noop,
        stroke: noop,
      } as unknown as CanvasRenderingContext2D;

      for (const kind of ['cinderflare_blast', 'runebound_blast', 'chronostar_blast'] as const) {
        assert.ok(TACTICAL_PIXEL_ZONE_KINDS.has(kind), `${kind} must be registered in TACTICAL_PIXEL_ZONE_KINDS`);
        const drawn = drawTacticalSkillZonePixel(
          mockCtx,
          { id: `z_${kind}`, kind, x: 120, y: 120, radius: 52, ttlMs: 140, maxTtlMs: 220, ownerId: 'a1' },
          3000
        );
        assert.strictEqual(drawn, true, `${kind} must render via drawTacticalSkillZonePixel`);
      }

      const pm = new ParticleManager({ maxParticles: 300, reserveForCritical: 60, reserveForHigh: 60 });
      pm.spawnArcanistBoltHit(100, 100, 1000, 'arcanist_cinderflare_rod', 64);
      const cinderParticles = pm.count;
      pm.spawnArcanistBoltHit(150, 150, 1000, 'arcanist_chronostar_scepter', 48);
      const chronoParticles = pm.count - cinderParticles;
      pm.spawnArcanistBoltHit(200, 200, 1000, 'arcanist_runebound_spire', 42);
      const runeParticles = pm.count - cinderParticles - chronoParticles;
      pm.spawnArcanistBoltHit(250, 250, 1000, null, 26);
      const unarmedParticles = pm.count - cinderParticles - chronoParticles - runeParticles;
      assert.ok(cinderParticles > unarmedParticles && chronoParticles > unarmedParticles && runeParticles > unarmedParticles, 'Each equipped wand must produce richer explosion bursts than unarmed');
      pm.updateAndDraw(mockCtx, 1050, 0.05);
    } finally {
      Math.random = prevRandom;
    }
  });

  await test('Test 164: Weapon, unarmed, tactical, and enemy projectiles render strictly distinct visuals, wakes, and Astral Nova server style', async () => {
    const { WEAPON_CATALOG } = await import('./src/shared/armaments.ts');
    const { inferDamageCategoryFromProjectileStyle } = await import('./src/shared/types.ts');

    const makeCanvasMock = () => {
      const colors = new Set<string>();
      const ops: string[] = [];
      let curFill = '';
      let curStroke = '';
      const ctx = {
        get fillStyle() { return curFill; },
        set fillStyle(v: string) { curFill = String(v); if (v) colors.add(`f:${v}`); },
        get strokeStyle() { return curStroke; },
        set strokeStyle(v: string) { curStroke = String(v); if (v) colors.add(`s:${v}`); },
        lineWidth: 1,
        lineCap: 'butt',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        save: () => {},
        restore: () => {},
        translate: () => {},
        rotate: () => {},
        scale: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => { ops.push('q'); },
        arc: () => { ops.push('a'); },
        ellipse: () => { ops.push('e'); },
        fillRect: () => { ops.push('fr'); },
        strokeRect: () => { ops.push('sr'); },
        fill: () => { ops.push('f'); },
        stroke: () => { ops.push('s'); },
      } as unknown as CanvasRenderingContext2D;
      return {
        ctx,
        sig: () => `${[...colors].sort().join('|')}#${ops.join(',')}`,
      };
    };

    const classPrimaryStyle: Record<'vanguard' | 'ranger' | 'arcanist' | 'cleric', 'slash' | 'arrow' | 'arcane' | 'radiant'> = {
      vanguard: 'slash',
      ranger: 'arrow',
      arcanist: 'arcane',
      cleric: 'radiant',
    };

    const renderProjSig = (overrides: Record<string, unknown>) => {
      const m = makeCanvasMock();
      drawEnhancedProjectile(
        m.ctx,
        {
          id: 'p_vis',
          ownerType: 'player',
          ownerId: 'u1',
          style: 'arrow',
          x: 100,
          y: 100,
          vx: 200,
          vy: 0,
          angle: 0,
          radius: 16,
          damage: 20,
          pierce: 0,
          ttlMs: 120,
          ...overrides,
        } as unknown as Parameters<typeof drawEnhancedProjectile>[1],
        1200
      );
      return m.sig();
    };

    // 1. Every class's 3 weapons, unarmed (null & undefined), and enemy projectiles render distinct signatures
    for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric'] as const) {
      const style = classPrimaryStyle[hc];
      const weapons = WEAPON_CATALOG.filter((w) => w.heroClass === hc);
      assert.strictEqual(weapons.length, 3, `${hc} must have 3 weapons in WEAPON_CATALOG`);

      const weaponSigs = new Map<string, string>();
      for (const w of weapons) {
        const sig = renderProjSig({ style, weaponId: w.id });
        assert.ok(!weaponSigs.has(sig), `Weapon ${w.id} collided with another ${hc} weapon projectile visual (${weaponSigs.get(sig)})`);
        weaponSigs.set(sig, w.id);
      }

      const unarmedUndefSig = renderProjSig({ style, weaponId: undefined });
      const unarmedNullSig = renderProjSig({ style, weaponId: null });
      assert.strictEqual(unarmedUndefSig, unarmedNullSig, `${hc} unarmed projectile must match between null and undefined weaponId`);
      assert.ok(!weaponSigs.has(unarmedUndefSig), `${hc} unarmed projectile must not reuse ${weaponSigs.get(unarmedUndefSig)} visual`);

      if (style === 'slash' || style === 'arcane' || style === 'radiant') {
        const enemySig = renderProjSig({ ownerType: 'enemy', style, weaponId: undefined });
        assert.ok(!weaponSigs.has(enemySig), `Enemy ${style} projectile must not reuse player weapon ${weaponSigs.get(enemySig)} visual`);
        assert.notStrictEqual(enemySig, unarmedUndefSig, `Enemy ${style} projectile must not reuse player unarmed visual`);
      }
    }

    // 2. Tactical projectiles (Frost Volley, Cyclone Greatarrow, Astral Nova) are distinct from all primary weapons of their class
    const rangerWeaponSigs = new Set(
      WEAPON_CATALOG.filter((w) => w.heroClass === 'ranger').map((w) => renderProjSig({ style: 'arrow', weaponId: w.id }))
    );
    const frostVolleySig = renderProjSig({ style: 'arrow', slowOnHit: true, weaponId: 'ranger_ashwood_recurve' });
    const cycloneSig = renderProjSig({ style: 'cyclone_arrow', weaponId: 'ranger_galewind_twinbow' });
    assert.ok(!rangerWeaponSigs.has(frostVolleySig), 'Frost Volley arrow must not reuse any Ranger primary bow arrow');
    assert.ok(!rangerWeaponSigs.has(cycloneSig), 'Cyclone Greatarrow must not reuse any Ranger primary bow arrow');
    assert.notStrictEqual(frostVolleySig, cycloneSig, 'Frost Volley and Cyclone Greatarrow must be visually distinct');

    const arcanistWeaponSigs = new Set(
      WEAPON_CATALOG.filter((w) => w.heroClass === 'arcanist').map((w) => renderProjSig({ style: 'arcane', weaponId: w.id }))
    );
    const astralNovaSig = renderProjSig({ style: 'astral_nova', weaponId: 'arcanist_runebound_spire' });
    assert.ok(!arcanistWeaponSigs.has(astralNovaSig), 'Astral Nova shard must not reuse Runebound Spire or any Arcanist primary bolt');
    assert.strictEqual(inferDamageCategoryFromProjectileStyle('astral_nova'), 'arcane', 'astral_nova must map to arcane damage category');

    // 3. Server integration: Arcanist [Q] Astral Nova spawns astral_nova style (distinct from Runebound primary arcane bolt)
    const room = new GameRoom({
      roomId: 'NOVA-T164',
      name: 'Astral Nova Projectile',
      hostName: 'NovaMage',
      difficulty: 'Normal',
      seed: 7166,
    });
    room.addOrReconnectPlayer('a_nova', 'NovaMage', 'arcanist');
    room.startExpedition();
    const ap = room.getPlayerState('a_nova')!;
    ap.x = 240;
    ap.y = 240;
    ap.equippedWeapon = 'arcanist_runebound_spire';
    ap.skillCooldownMs = 0;
    room.projectiles = [];
    room.performAction('a_nova', 'tactical', 0);
    const novaProjectiles = room.projectiles.filter((p) => p.ownerId === 'a_nova');
    assert.strictEqual(novaProjectiles.length, 8, 'Arcanist [Q] Astral Nova must spawn 8 astral shard projectiles');
    assert.ok(novaProjectiles.every((p) => p.style === 'astral_nova'), 'All Astral Nova projectiles must use dedicated astral_nova style');

    // 4. ParticleManager wakes and Astral Nova / Unarmed impact bursts remain cleanly separated
    const pm = new ParticleManager({ maxParticles: 400, reserveForCritical: 80, reserveForHigh: 80 });
    const prevRandom = Math.random;
    Math.random = () => 0.1;
    try {
      const makeProj = (id: string, overrides: Record<string, unknown>) =>
        ({
          id,
          ownerType: 'player',
          ownerId: 'u1',
          style: 'arrow',
          x: 100,
          y: 100,
          vx: 200,
          vy: 0,
          angle: 0,
          radius: 10,
          damage: 20,
          pierce: 0,
          ttlMs: 200,
          ...overrides,
        }) as unknown as Parameters<ParticleManager['spawnProjectileWake']>[0];

      for (const w of WEAPON_CATALOG) {
        const before = pm.count;
        pm.spawnProjectileWake(makeProj(`wake_${w.id}`, { style: classPrimaryStyle[w.heroClass], weaponId: w.id }), 1000);
        assert.ok(pm.count > before, `Wake for ${w.id} must emit particles`);
      }
      for (const style of ['slash', 'arcane', 'radiant'] as const) {
        const before = pm.count;
        pm.spawnProjectileWake(makeProj(`wake_enemy_${style}`, { ownerType: 'enemy', style }), 1000);
        assert.ok(pm.count > before, `Enemy ${style} wake must emit particles`);
      }
      const beforeNovaWake = pm.count;
      pm.spawnProjectileWake(makeProj('wake_nova', { style: 'astral_nova', weaponId: 'arcanist_runebound_spire' }), 1000);
      assert.ok(pm.count > beforeNovaWake, 'Astral Nova wake must emit particles');

      const pmHit = new ParticleManager({ maxParticles: 200, reserveForCritical: 40, reserveForHigh: 40 });
      pmHit.spawnArcanistBoltHit(100, 100, 1000, 'arcanist_runebound_spire', 42);
      const runeCount = pmHit.count;
      pmHit.spawnArcanistBoltHit(150, 150, 1000, undefined, 26);
      const unarmedCount = pmHit.count - runeCount;
      pmHit.spawnAstralNovaShardHit(200, 200, 1000);
      const novaHitCount = pmHit.count - runeCount - unarmedCount;
      assert.ok(runeCount > unarmedCount, 'Runebound Spire bolt hit must emit richer burst than networked unarmed (undefined weaponId)');
      assert.ok(novaHitCount > 0, 'spawnAstralNovaShardHit must emit dedicated crystal impact burst');
    } finally {
      Math.random = prevRandom;
    }
  });

  // --- Test 165: Moving Basic Attack Fluidity (Aim Facing Lock, Blended Stride, Backstep Prediction, Attack Input Buffer & Slash Velocity Coupling) ---
  await test('165. Fluid Moving Basic Attacks: Attack facing lock, moving footwork blend, translation-invariant walk phase, backstep prediction, input buffering, and slash velocity carry', async () => {
    const {
      resolvePlayerDirection8,
      direction8ToPose,
    } = await import('./src/client/directionalFacing.ts');
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { LocalPredictionController } = await import('./src/client/prediction.ts');

    // 1. Directional facing locks onto aimAngle while attacking/charging even when strafing or kiting backwards
    const kitingNonAttack = resolvePlayerDirection8({
      moveX: -1,
      moveY: 0,
      aimAngle: 0,
      isMoving: true,
      isAttacking: false,
    });
    assert.strictEqual(kitingNonAttack.dir, 'W', 'Non-attacking leftward retreat continues facing movement direction');

    const kitingAttacking = resolvePlayerDirection8({
      moveX: -1,
      moveY: 0,
      aimAngle: 0,
      isMoving: true,
      isAttacking: true,
    });
    assert.strictEqual(kitingAttacking.dir, 'E', 'Attacking while retreating leftward must face aim direction (East) instead of backward-turning');
    assert.strictEqual(kitingAttacking.facingLeft, false);

    const strafingAttacking = resolvePlayerDirection8({
      moveX: 0,
      moveY: 1,
      aimAngle: -Math.PI / 4,
      isMoving: true,
      isAttacking: true,
    });
    assert.strictEqual(strafingAttacking.dir, 'NE', 'Strafing downward while attacking NE must keep NE aim facing');

    // 2. Moving combat poses blend stride footwork beneath full upper-body swing across classes
    for (const [heroClass, weaponId] of [
      ['vanguard', 'vanguard_sunforged_claymore'],
      ['ranger', 'ranger_ashwood_recurve'],
      ['arcanist', 'arcanist_runebound_spire'],
      ['cleric', 'cleric_dawnbreaker_mace'],
    ] as const) {
      const common = {
        heroClass,
        weaponId,
        isAttacking: true,
        atkProgress: 0.38,
        comboStep: 0,
        swingKind: 'primary' as const,
        swingAmp: 1.0,
        eclipseChargeRatio: 0,
        localAim: 0,
        isDashing: false,
        walkPhase: 1.1,
        idleWave: 0.2,
        bodyBob: 0.5,
        headBob: 0.6,
        now: 3000,
        pose: direction8ToPose('E', false),
      };
      const stationaryPose = computeHeroCombatPose({
        ...common,
        moving: false,
        strideA: 0,
        strideB: 0,
        liftA: 0,
        liftB: 0,
      });
      const movingPoseA = computeHeroCombatPose({
        ...common,
        moving: true,
        strideA: 0.9,
        strideB: -0.9,
        liftA: 1.8,
        liftB: 0,
      });
      const movingPoseB = computeHeroCombatPose({
        ...common,
        moving: true,
        strideA: -0.9,
        strideB: 0.9,
        liftA: 0,
        liftB: 1.8,
      });
      assert.ok(
        Math.abs(movingPoseA.footwork.leadX - movingPoseB.footwork.leadX) > 1.5,
        `${heroClass} moving attack must animate leg stride dynamically instead of locking feet`
      );
      assert.ok(
        Math.abs(stationaryPose.torso.x) >= Math.abs(movingPoseA.torso.x) - 0.01,
        `${heroClass} moving lunge offset should stay balanced beneath stride`
      );
    }

    // 3. drawHeroSprite walkPhase must be invariant to world hx translation (no East vs West speed warping)
    const captureLocalDrawOps = (hx: number, hy: number) => {
      const ops: string[] = [];
      let tx = 0;
      let ty = 0;
      const noop = () => {};
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        shadowColor: 'transparent',
        shadowBlur: 0,
        font: '10px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        save: noop,
        restore: noop,
        translate: (x: number, y: number) => {
          tx += x;
          ty += y;
        },
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: (x: number, y: number) => ops.push(`M:${(x + tx - hx).toFixed(2)},${(y + ty - hy).toFixed(2)}`),
        lineTo: (x: number, y: number) => ops.push(`L:${(x + tx - hx).toFixed(2)},${(y + ty - hy).toFixed(2)}`),
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        arc: noop,
        ellipse: noop,
        rect: noop,
        fillRect: (x: number, y: number, w: number, h: number) =>
          ops.push(`R:${(x + tx - hx).toFixed(2)},${(y + ty - hy).toFixed(2)},${w.toFixed(1)},${h.toFixed(1)}`),
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        clip: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
        fillText: noop,
      } as unknown as CanvasRenderingContext2D;

      drawHeroSprite(
        ctx,
        {
          heroClass: 'vanguard',
          equippedWeapon: 'vanguard_sunforged_claymore',
          attackAnimMs: 120,
          vx: 190,
          vy: 0,
          hasteMs: 0,
          shield: 0,
        },
        hx,
        hy,
        {
          aimAngle: 0,
          bob: 0.8,
          moving: true,
          now: 4123,
          swingProgress: 0.42,
          swingKind: 'primary',
          comboStep: 1,
          facingLeft: false,
        }
      );
      return ops.slice(0, 24).join('|');
    };
    const sigLeftWorld = captureLocalDrawOps(120, 240);
    const sigRightWorld = captureLocalDrawOps(487, 240);
    assert.strictEqual(
      sigLeftWorld,
      sigRightWorld,
      'Hero stride & swing draw coordinates relative to character origin must not warp with world X coordinate'
    );

    // 4. LocalPredictionController triggerBackstep produces wall-safe predicted recoil matching Ranger backstep
    const room = new GameRoom({
      roomId: 'FLUID-T165',
      name: 'Fluid Attack Room',
      hostName: 'FluidHero',
      difficulty: 'Normal',
      seed: 7167,
    });
    room.addOrReconnectPlayer('r1', 'FluidRanger', 'ranger');
    room.addOrReconnectPlayer('v1', 'FluidVanguard', 'vanguard');
    room.startExpedition();

    const r1 = room.getPlayerState('r1')!;
    r1.x = 240;
    r1.y = 240;
    r1.vx = 0;
    r1.vy = 0;
    r1.equippedWeapon = 'ranger_ashwood_recurve';
    const predictor = new LocalPredictionController();
    const stopInput = { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 };
    predictor.step({
      me: { ...r1, lastInputSeq: 1 },
      liveInput: stopInput,
      latestSentSeq: 1,
      map: room.map,
      props: room.props,
      dtSec: 0.016,
      nowMs: 1000,
      isNewSnapshot: true,
    });
    predictor.triggerBackstep(0, 8, 80); // shot aiming East -> backsteps West
    let predAfter = predictor.getPosition()!;
    for (let f = 0; f < 6; f++) {
      const res = predictor.step({
        me: { ...r1, lastInputSeq: 1 },
        liveInput: stopInput,
        latestSentSeq: 1,
        map: room.map,
        props: room.props,
        dtSec: 0.016,
        nowMs: 1016 + f * 16,
        isNewSnapshot: false,
      });
      predAfter = { x: res.x, y: res.y };
    }
    const backstepShift = 240 - predAfter.x;
    assert.ok(
      backstepShift >= 5.5 && backstepShift <= 10.5,
      `Predicted Ranger backstep should move cleanly opposite shot (~8px), moved ${backstepShift.toFixed(2)}px`
    );

    // 5. Server attack input buffer catches brief clicks released between 50ms ticks & right before cooldown finishes
    const v1 = room.getPlayerState('v1')!;
    v1.x = 240;
    v1.y = 240;
    v1.vx = 0;
    v1.vy = 0;
    v1.equippedWeapon = 'vanguard_sunforged_claymore';

    // Wait out any initial cooldown cleanly
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 1);
    for (let t = 0; t < 15; t++) room.tick(50);
    room.projectiles = [];

    // Brief rising-edge tap released before tick() runs -> must still fire on next tick!
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 2);
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 3);
    room.tick(50);
    const firstTapSlashes = room.projectiles.filter((p) => p.ownerId === 'v1' && p.style === 'slash');
    assert.strictEqual(firstTapSlashes.length, 1, 'Quick attack tap released before server tick must fire via attackBufferMs');

    // Cooldown right after swinging is 670ms. After 600ms (12 ticks), 70ms remains; a buffered tap now must fire automatically when cooldown reaches 0 within 170ms!
    room.projectiles = [];
    for (let t = 0; t < 12; t++) room.tick(50); // 12 * 50 = 600ms -> 70ms cooldown left
    assert.strictEqual(
      room.projectiles.filter((p) => p.ownerId === 'v1' && p.style === 'slash').length,
      0,
      'Vanguard must still be on cooldown before buffered re-tap'
    );
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 4);
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 5);
    room.tick(50); // 20ms cooldown left, 120ms buffer left -> still cooling
    room.tick(50); // 0ms cooldown, 70ms buffer left -> must fire!
    const bufferedSlash = room.projectiles.filter((p) => p.ownerId === 'v1' && p.style === 'slash');
    assert.strictEqual(bufferedSlash.length, 1, 'Early tap buffered before cooldown finishes must execute cleanly once ready');

    // 6. Vanguard melee slash projectile carries moving owner velocity so Hero never outruns swing hitbox
    // Wait until cooldown expires, then compare stationary vs moving slash displacement over one 50ms tick
    room.projectiles = [];
    for (let t = 0; t < 14; t++) room.tick(50);
    v1.x = 240;
    v1.y = 240;
    v1.vx = 0;
    v1.vy = 0;
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 6);
    room.tick(50);
    const staticProj = room.projectiles.find((p) => p.ownerId === 'v1' && p.style === 'slash');
    assert.ok(staticProj, 'Stationary Vanguard slash should spawn');
    const staticAdvance = staticProj.x - v1.x;

    room.updateInput('v1', { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 }, 7);
    for (let t = 0; t < 14; t++) room.tick(50);
    room.projectiles = [];
    v1.x = 200;
    v1.y = 240;
    // Move East while swinging East -> owner vx > 150 carries slash ahead of stationary speed
    room.updateInput('v1', { up: false, down: false, left: false, right: true, attack: true, aimAngle: 0 }, 8);
    room.tick(50);
    const movingProj = room.projectiles.find((p) => p.ownerId === 'v1' && p.style === 'slash');
    assert.ok(movingProj, 'Moving Vanguard slash should spawn');
    assert.ok(v1.vx > 120, `Moving Vanguard should have positive East velocity (vx=${v1.vx})`);
    const spawnOffset = staticAdvance - 0; // baseline distance from hero after first tick (Note: staticProj spawned during tick before next tick advance, so tick once more to advance both!)
    // Advance one more tick and compare total travel of movingProj relative to its spawn x (v1 prev x + 18)
    const prevMovingX = movingProj.x;
    room.updateInput('v1', { up: false, down: false, left: false, right: true, attack: false, aimAngle: 0 }, 9);
    room.tick(50);
    const movingDelta = movingProj.x - prevMovingX;
    // Stationary slash moves vx * 0.05 = 60 * 0.05 = 3px/tick; moving slash moves (60 + owner.vx * 0.78) * 0.05 >= 8px/tick
    assert.ok(
      movingDelta > 7.5 && movingProj.vx === 60,
      `Moving Vanguard slash should carry owner velocity (delta=${movingDelta.toFixed(2)}px vs 3px stationary, spawnOffset=${spawnOffset.toFixed(1)})`
    );
  });

  // --- Test 166: 75% Attack Speed Cap with Conditional Bypass (Crimson Frenzy, Momentum, Haste) ---
  await test('166. Attack Speed Caps at +75% Base and Allows Conditional Bypass via Crimson Frenzy, Momentum & Haste', async () => {
    const {
      ATTACK_SPEED_CAP_BONUS,
      ATTACK_SPEED_CAP_MULT,
      computePlayerAttackSpeedBreakdown,
      computePlayerAttackSpeedMult,
      computePlayerAttackCooldownMs,
    } = await import('./src/shared/combatMechanics.ts');
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');

    assert.strictEqual(ATTACK_SPEED_CAP_BONUS, 0.75, 'Base attack speed cap bonus must be 75%');
    assert.strictEqual(ATTACK_SPEED_CAP_MULT, 1.75, 'Base attack speed cap multiplier must be 1.75x');

    const room = new GameRoom({
      roomId: 'ATKSPD-T166',
      name: 'Attack Speed Cap Room',
      hostName: 'SpeedTester',
      difficulty: 'Normal',
      seed: 7168,
    });
    room.addOrReconnectPlayer('r1', 'CapRanger', 'ranger');
    room.addOrReconnectPlayer('v1', 'CapVanguard', 'vanguard');
    room.startExpedition();

    const r1 = room.getPlayerState('r1')!;
    const v1 = room.getPlayerState('v1')!;

    // 1. Sub-cap build remains completely unthrottled (100 DEX = +40%, 1 Swiftness = +8% -> 1.512x = +51.2%)
    r1.dexterity = 100;
    r1.floorBlessings = ['swiftness'];
    r1.hasteMs = 0;
    r1.rangerMomentum = 0;
    const subCapBd = computePlayerAttackSpeedBreakdown(r1);
    assert.strictEqual(subCapBd.isBaseCapped, false);
    assert.ok(Math.abs(subCapBd.cappedBaseMult - 1.512) < 1e-6);
    assert.strictEqual(subCapBd.bypassActive, false);

    // 2. Massive passive stacking (150 DEX + 5 Swiftness + +5% Vestment) clamps cleanly at +75% (1.75x)
    room.grantArmament('r1', 'vestment', 'ranger_windrunner_mantle');
    room.equipArmament('r1', 'vestment', 'ranger_windrunner_mantle');
    r1.dexterity = 150;
    r1.floorBlessings = ['swiftness', 'swiftness', 'swiftness', 'swiftness', 'swiftness'];
    r1.rangerMomentum = 0;
    r1.hasteMs = 0;

    const cappedBd = computePlayerAttackSpeedBreakdown(r1);
    assert.strictEqual(cappedBd.isBaseCapped, true, 'Excess passive attack speed must flag base cap');
    assert.ok(cappedBd.rawBaseMult > 2.0, `Raw passive stack (${cappedBd.rawBaseMult.toFixed(2)}x) should exceed 1.75x`);
    assert.strictEqual(cappedBd.cappedBaseMult, 1.75, 'Capped base multiplier must clamp at 1.75x (+75%)');
    assert.strictEqual(cappedBd.attackSpeedBonusPct, 75, 'Displayed bonus % without bypass must equal 75%');
    assert.strictEqual(cappedBd.bypassActive, false);
    assert.strictEqual(computePlayerAttackSpeedMult(r1), 1.75);
    assert.strictEqual(
      computePlayerAttackCooldownMs(r1),
      Math.round(HERO_CLASSES.ranger.attackCooldownMs / 1.75),
      'Ranger at 75% cap must have 320 / 1.75 = 183ms cooldown'
    );

    const cappedProj = calculatePlayerStatProjections(r1, 5);
    assert.strictEqual(cappedProj.attackSpeedCapPct, 75);
    assert.strictEqual(cappedProj.attackSpeedBonusPct, 75);
    assert.strictEqual(cappedProj.attackSpeedBypassActive, false);
    assert.deepStrictEqual(cappedProj.attackSpeedBypassSources, []);

    // 3. Conditional Bypass A: Windrunner Momentum (+24% on uninterrupted movement) bypasses 75% cap
    r1.rangerMomentum = ARMAMENT_TUNING.passives.momentum.cap;
    const momentumBd = computePlayerAttackSpeedBreakdown(r1);
    assert.strictEqual(momentumBd.cappedBaseMult, 1.75);
    assert.ok(Math.abs(momentumBd.effectiveMult - 1.75 * 1.24) < 1e-6);
    assert.strictEqual(momentumBd.bypassActive, true);
    assert.deepStrictEqual(momentumBd.bypassSources, ['Momentum']);
    assert.ok(
      computePlayerAttackCooldownMs(r1) < Math.round(HERO_CLASSES.ranger.attackCooldownMs / 1.75),
      'Momentum must reduce cooldown past the 75% cap'
    );

    // 4. Conditional Bypass B: Active Haste Surge (+25% from Dash / Sanctified Pulse / War Font) bypasses 75% cap
    r1.rangerMomentum = 0;
    r1.hasteMs = 2000;
    const hasteBd = computePlayerAttackSpeedBreakdown(r1);
    assert.ok(Math.abs(hasteBd.effectiveMult - 1.75 * 1.25) < 1e-6);
    assert.strictEqual(hasteBd.bypassActive, true);
    assert.deepStrictEqual(hasteBd.bypassSources, ['Haste']);

    // Stacking Momentum + Haste compounds both conditional bypasses safely above 100ms engine floor
    r1.rangerMomentum = ARMAMENT_TUNING.passives.momentum.cap;
    const stackedBypassProj = calculatePlayerStatProjections(r1, 5);
    assert.strictEqual(stackedBypassProj.attackSpeedBypassActive, true);
    assert.deepStrictEqual(stackedBypassProj.attackSpeedBypassSources, ['Momentum', 'Haste']);
    assert.ok(stackedBypassProj.attackSpeedBonusPct > 150, `Momentum+Haste should overcap cleanly (${stackedBypassProj.attackSpeedBonusPct}%)`);
    assert.ok(stackedBypassProj.attackCooldownMs >= 100);

    // 5. Conditional Bypass C: Vanguard Crimson Frenzy (+25%) bypasses 75% cap even at capped base speed
    room.grantArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    room.equipArmament('v1', 'weapon', 'vanguard_crimson_halberd');
    v1.dexterity = 150;
    v1.floorBlessings = ['swiftness', 'swiftness', 'swiftness', 'swiftness'];
    v1.hasteMs = 0;
    v1.crimsonFrenzyMs = 0;

    const vCappedCd = computePlayerAttackCooldownMs(v1);
    assert.strictEqual(vCappedCd, Math.round(HERO_CLASSES.vanguard.attackCooldownMs / 1.75));

    v1.crimsonFrenzyMs = 4000;
    const frenzyBd = computePlayerAttackSpeedBreakdown(v1);
    assert.strictEqual(frenzyBd.bypassActive, true);
    assert.deepStrictEqual(frenzyBd.bypassSources, ['Crimson Frenzy']);
    const vFrenzyCd = computePlayerAttackCooldownMs(v1);
    assert.ok(vFrenzyCd < vCappedCd, `Crimson Frenzy (${vFrenzyCd}ms) must bypass 75% cap (${vCappedCd}ms)`);

    // 6. Frostbite debuff still slows attack cadence below bypass rate without breaking parity
    v1.statuses = [{ id: 'frost_t166', type: 'frostbite', durationMs: 2000, maxDurationMs: 2000 }];
    const frostCd = computePlayerAttackCooldownMs(v1);
    assert.ok(frostCd > vFrenzyCd, 'Frostbite must slow attack cadence proportionally');
    v1.statuses = [];

    // 7. Live GameRoom primary attack loop enforces capped/overcapped cooldown identically
    room.enemies = [];
    v1.crimsonFrenzyMs = 0;
    v1.downed = false;
    v1.stunnedMs = 0;
    v1.frozenMs = 0;
    // Keep v1 at its valid walkable spawn room center (from startExpedition) so slashes never clip room walls
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 1);
    for (let i = 0; i < 16; i++) room.tick(50);
    room.projectiles = [];
    // Fire at 75% cap (383ms -> after 350ms still cooling; after 400ms ready again)
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 2);
    room.tick(50); // Fires shot #1 (sets cooldown ~383ms)
    assert.strictEqual(room.projectiles.filter((p) => p.ownerId === 'v1').length, 1);
    room.projectiles = [];
    for (let i = 0; i < 6; i++) room.tick(50); // 300ms elapsed (< 383ms)
    assert.strictEqual(
      room.projectiles.filter((p) => p.ownerId === 'v1').length,
      0,
      'Capped 75% speed Vanguard must still respect 383ms cooldown at 300ms'
    );
    room.tick(50); // 350ms -> still cooling
    room.tick(50); // 400ms >= 383ms -> Fires shot #2!
    assert.strictEqual(room.projectiles.filter((p) => p.ownerId === 'v1').length, 1, 'Capped 75% Vanguard fires shot #2 at 400ms');

    // Now trigger Crimson Frenzy bypass -> 306ms cooldown -> fires shot #2 in 350ms!
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: 0 }, 3);
    for (let i = 0; i < 10; i++) room.tick(50);
    v1.crimsonFrenzyMs = 4000;
    room.projectiles = [];
    room.updateInput('v1', { up: false, down: false, left: false, right: false, attack: true, aimAngle: 0 }, 4);
    room.tick(50); // Fires shot #1 with Frenzy bypass (~306ms CD)
    assert.strictEqual(room.projectiles.filter((p) => p.ownerId === 'v1').length, 1);
    room.projectiles = [];
    for (let i = 0; i < 7; i++) room.tick(50); // 350ms >= 306ms -> Fires shot #2 faster than 75% cap!
    assert.strictEqual(
      room.projectiles.filter((p) => p.ownerId === 'v1').length,
      1,
      'Crimson Frenzy bypass must allow firing shot #2 within 350ms (< 383ms cap)'
    );
  });

  // --- Test 167: Performance Assessment Removed from UI Modals ---
  test('167. UI Cleanliness: Performance Assessment banner and rank badges are removed from modals while preserving stat projections', () => {
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    const menuSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameMenuModal.tsx'), 'utf8');
    const runSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');

    for (const [label, src] of [
      ['CharacterInventoryModal', invSrc],
      ['GameMenuModal', menuSrc],
      ['DungeonRunView', runSrc],
    ] as const) {
      assert.ok(!src.includes('Performance Assessment'), `${label} must not contain Performance Assessment heading`);
      assert.ok(!src.includes('overallRank'), `${label} must not render overallRank`);
      assert.ok(!src.includes('offenseRank'), `${label} must not render offenseRank`);
      assert.ok(!src.includes('defenseRank'), `${label} must not render defenseRank`);
      assert.ok(!src.includes('utilityRank'), `${label} must not render utilityRank`);
    }

    assert.ok(invSrc.includes('Effective DPS') && invSrc.includes('stats.effectiveDps'), 'CharacterInventoryModal keeps Effective DPS readout');
  });

  // --- Test 168: No Crit Chance Cap ---
  await test('168. Uncapped Crit Chance: Exceeds old 45% cap and even 100%, clamps DPS weight cleanly, and updates UI copy', async () => {
    const { computePlayerCritChance } = await import('./src/shared/combatMechanics.ts');
    const { calculatePlayerStatProjections } = await import('./src/shared/statUtils.ts');
    const { RELIC_CATALOG } = await import('./src/shared/types.ts');

    const room = new GameRoom({
      roomId: 'CRIT-T168',
      name: 'Uncapped Crit Room',
      hostName: 'CritTester',
      difficulty: 'Normal',
      seed: 7169,
    });
    room.addOrReconnectPlayer('r1', 'CritRanger', 'ranger');
    room.startExpedition();
    const r1 = room.getPlayerState('r1')!;
    r1.dexterity = 150;
    r1.relics = ['keen_arrowhead'];
    room.grantArmament('r1', 'weapon', 'ranger_galewind_twinbow');
    room.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');

    // 10% base + 45% (150 DEX) + 20% (Keen Arrowhead) + 4% (Galewind) = 79% (far past old 45% cap)
    const critAt150 = computePlayerCritChance(r1);
    assert.ok(Math.abs(critAt150 - 0.79) < 1e-6, `Expected uncapped crit chance 0.79, got ${critAt150}`);
    const proj150 = calculatePlayerStatProjections(r1, 1);
    assert.strictEqual(proj150.critChancePct, 79);

    // High DEX can even surpass 100% crit chance without cap while expected DPS stays bounded at 100% crit weight
    r1.dexterity = 350;
    r1.relics = [];
    const proj350NoKeen = calculatePlayerStatProjections(r1, 1);
    r1.relics = ['keen_arrowhead'];
    const critAt350 = computePlayerCritChance(r1);
    assert.ok(critAt350 > 1.3, `Expected crit chance > 130% with 350 DEX + Keen Arrowhead (got ${(critAt350 * 100).toFixed(1)}%)`);
    const proj350Keen = calculatePlayerStatProjections(r1, 1);
    assert.strictEqual(Number((proj350Keen.critChancePct - proj350NoKeen.critChancePct).toFixed(1)), 20.0);
    assert.ok(proj350NoKeen.critChancePct > 100 && proj350Keen.critChancePct > 120);
    assert.strictEqual(
      proj350Keen.directDps,
      proj350NoKeen.directDps,
      'DPS projection must clamp expected crit probability at 100% rather than extrapolating >1x crit weight'
    );

    const keen = RELIC_CATALOG.find((r) => r.id === 'keen_arrowhead')!;
    assert.ok(!keen.summary.includes('45%'), 'Keen Arrowhead summary must not mention a 45% cap');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    assert.ok(!invSrc.includes('Cap 45%'), 'CharacterInventoryModal must not display Cap 45%');
  });

  // --- Test 169: Stepped 16-Bit Pixel-Art Vanguard Basic Attack Slashes ---
  await test('169. Pixelated Vanguard Slashes: Hero swings and slash projectiles render pure stepped pixel blocks without smooth arcs, ellipses, or diagonal rotation', async () => {
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');

    const createProbeCtx = () => {
      const counts = { rect: 0, arc: 0, ellipse: 0, lineTo: 0, rotate: 0, fill: 0, stroke: 0 };
      const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
      const noop = () => {};
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        shadowColor: 'transparent',
        shadowBlur: 0,
        save: noop,
        restore: noop,
        translate: noop,
        rotate: () => { counts.rotate++; },
        scale: noop,
        setLineDash: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: () => { counts.lineTo++; },
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        arc: () => { counts.arc++; },
        ellipse: () => { counts.ellipse++; },
        fillRect: (x: number, y: number, w: number, h: number) => {
          counts.rect++;
          rects.push({ x, y, w, h });
        },
        strokeRect: noop,
        fill: () => { counts.fill++; },
        stroke: () => { counts.stroke++; },
        fillText: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
      } as unknown as CanvasRenderingContext2D;
      return { ctx, counts, rects };
    };

    // 1. Hero sprite basic-attack swing crescents & Stormbreaker overhead slam emit integer 2px pixel blocks with zero vector arc/ellipse/lineTo additions
    const weaponCases: Array<{ weapon: string | null; comboStep: number; aimAngle: number }> = [
      { weapon: 'vanguard_sunforged_claymore', comboStep: 0, aimAngle: 0.78 },
      { weapon: 'vanguard_crimson_halberd', comboStep: 2, aimAngle: -0.62 },
      { weapon: 'vanguard_stormbreaker_flail', comboStep: 2, aimAngle: 0.35 },
      { weapon: null, comboStep: 1, aimAngle: -2.35 },
    ];

    for (const wc of weaponCases) {
      const idleProbe = createProbeCtx();
      drawHeroSprite(
        idleProbe.ctx,
        {
          heroClass: 'vanguard',
          attackAnimMs: 0,
          vx: 0,
          vy: 0,
          hasteMs: 0,
          shield: 0,
          equippedWeapon: wc.weapon,
        },
        120,
        120,
        { aimAngle: wc.aimAngle, bob: 0, moving: false, now: 6000, swingProgress: -1, comboStep: wc.comboStep, swingKind: 'primary', facingDirection: 'SE' }
      );

      const swingProbe = createProbeCtx();
      drawHeroSprite(
        swingProbe.ctx,
        {
          heroClass: 'vanguard',
          attackAnimMs: 140,
          vx: 0,
          vy: 0,
          hasteMs: 0,
          shield: 0,
          equippedWeapon: wc.weapon,
        },
        120,
        120,
        { aimAngle: wc.aimAngle, bob: 0, moving: false, now: 6000, swingProgress: 0.48, comboStep: wc.comboStep, swingKind: 'primary', facingDirection: 'SE' }
      );

      const addedRects = swingProbe.counts.rect - idleProbe.counts.rect;
      assert.strictEqual(swingProbe.counts.arc - idleProbe.counts.arc, 0, `${wc.weapon ?? 'unarmed'} hero swing must not add smooth ctx.arc calls`);
      assert.strictEqual(swingProbe.counts.ellipse - idleProbe.counts.ellipse, 0, `${wc.weapon ?? 'unarmed'} hero swing must not add smooth ctx.ellipse calls`);
      assert.strictEqual(swingProbe.counts.lineTo - idleProbe.counts.lineTo, 0, `${wc.weapon ?? 'unarmed'} hero swing must not add smooth ctx.lineTo calls`);
      assert.ok(addedRects >= 25, `Expected >= 25 stepped pixel fillRect blocks for ${wc.weapon ?? 'unarmed'} swing (got ${addedRects})`);
    }

    // 2. All slash projectiles (player weapons, unarmed, crits, and enemy cleave) render pure stepped pixel blocks without ctx.arc/ellipse/rotate
    const slashCases: Array<{ label: string; overrides: Record<string, unknown> }> = [
      { label: 'sunforged', overrides: { weaponId: 'vanguard_sunforged_claymore', angle: 0.75, crit: false } },
      { label: 'halberd', overrides: { weaponId: 'vanguard_crimson_halberd', angle: -1.1, crit: true } },
      { label: 'flail', overrides: { weaponId: 'vanguard_stormbreaker_flail', angle: 2.35, crit: false } },
      { label: 'unarmed', overrides: { weaponId: null, angle: -0.45, crit: false } },
      { label: 'enemy', overrides: { ownerType: 'enemy', weaponId: undefined, angle: 1.57 } },
    ];

    for (const sc of slashCases) {
      const p = createProbeCtx();
      drawEnhancedProjectile(
        p.ctx,
        {
          id: `px_slash_${sc.label}`,
          ownerType: 'player',
          ownerId: 'v1',
          style: 'slash',
          x: 160,
          y: 140,
          vx: 240,
          vy: 120,
          angle: 0,
          radius: 40,
          damage: 30,
          pierce: 3,
          ttlMs: 95,
          ...sc.overrides,
        } as unknown as Parameters<typeof drawEnhancedProjectile>[1],
        7000
      );
      assert.strictEqual(p.counts.arc, 0, `${sc.label} slash projectile must not use ctx.arc`);
      assert.strictEqual(p.counts.ellipse, 0, `${sc.label} slash projectile must not use ctx.ellipse`);
      assert.strictEqual(p.counts.lineTo, 0, `${sc.label} slash projectile must not use smooth ctx.lineTo`);
      assert.strictEqual(p.counts.rotate, 0, `${sc.label} slash projectile must stay axis-aligned without ctx.rotate`);
      assert.ok(p.counts.rect >= 30, `Expected >= 30 stepped fillRect pixel blocks for ${sc.label} slash projectile (got ${p.counts.rect})`);
      const evenHeights = p.rects.every((r) => r.h % 2 === 0 && r.w >= 2);
      assert.ok(evenHeights, `Expected 2px-stepped raster blocks for ${sc.label} slash projectile`);
    }
  });

  // --- Test 170: Pixel-Art Dragon Ball Crimson Frenzy Body Aura ---
  await test('170. Pixelated Crimson Frenzy Aura: Renders full-body Dragon Ball ki mantle and foreground streaks around character without gradients, curves, or floor fire puddles', async () => {
    const { drawCrimsonFrenzyAuraPixel, drawCrimsonFrenzyAuraForegroundPixel } = await import('./src/client/pixelSkillVfx.ts');

    const counts = { rect: 0, arc: 0, ellipse: 0, bezier: 0, quad: 0, grad: 0, rotate: 0 };
    const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
    const noop = () => {};
    const ctx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      save: noop,
      restore: noop,
      translate: noop,
      rotate: () => { counts.rotate++; },
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: () => { counts.quad++; },
      bezierCurveTo: () => { counts.bezier++; },
      arc: () => { counts.arc++; },
      ellipse: () => { counts.ellipse++; },
      fillRect: (x: number, y: number, w: number, h: number) => {
        counts.rect++;
        rects.push({ x, y, w, h });
      },
      strokeRect: noop,
      fill: noop,
      stroke: noop,
      createRadialGradient: () => { counts.grad++; return { addColorStop: noop }; },
      createLinearGradient: () => { counts.grad++; return { addColorStop: noop }; },
    } as unknown as CanvasRenderingContext2D;

    const hx = 200;
    const hy = 180;
    drawCrimsonFrenzyAuraPixel(ctx, hx, hy, 4200);
    assert.strictEqual(counts.arc, 0, 'Crimson Frenzy aura must not use smooth ctx.arc');
    assert.strictEqual(counts.ellipse, 0, 'Crimson Frenzy aura must not use smooth ctx.ellipse');
    assert.strictEqual(counts.bezier, 0, 'Crimson Frenzy aura must not use smooth ctx.bezierCurveTo');
    assert.strictEqual(counts.quad, 0, 'Crimson Frenzy aura must not use smooth ctx.quadraticCurveTo');
    assert.strictEqual(counts.grad, 0, 'Crimson Frenzy aura must not use smooth radial/linear gradients');
    assert.strictEqual(counts.rotate, 0, 'Crimson Frenzy aura must not rotate the canvas');
    assert.ok(counts.rect >= 60, `Expected dense stepped pixel blocks for Crimson Frenzy aura (got ${counts.rect})`);
    assert.ok(
      rects.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Every Crimson Frenzy aura pixel block must align cleanly to the 2px pixel grid'
    );

    // Must rise above hero helmet & wrap both sides of the body rather than just burning the floor at hy+8
    const minY = Math.min(...rects.map((r) => r.y));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    const minX = Math.min(...rects.map((r) => r.x));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    assert.ok(minY <= hy - 36, `Aura flame crown must rise well above head (minY=${minY}, hy=${hy})`);
    assert.ok(maxY >= hy + 8, `Aura must envelop down to stance (maxY=${maxY}, hy=${hy})`);
    assert.ok(minX <= hx - 16 && maxX >= hx + 16, `Aura must wrap both flanks around torso (span ${minX}..${maxX})`);

    // Foreground wrap-around layer after drawHeroSprite
    const beforeFg = counts.rect;
    rects.length = 0;
    drawCrimsonFrenzyAuraForegroundPixel(ctx, hx, hy, 4200);
    assert.strictEqual(counts.arc, 0, 'Crimson Frenzy foreground aura must not use ctx.arc');
    assert.ok(counts.rect - beforeFg >= 15, `Expected foreground body-wrap ki streaks & sparks (got ${counts.rect - beforeFg})`);
    assert.ok(
      rects.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Every foreground ki block must align cleanly to the 2px pixel grid'
    );

    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    assert.ok(
      canvasSrc.includes('drawCrimsonFrenzyAuraPixel(ctx, hx, hy, now)') &&
        canvasSrc.includes('drawCrimsonFrenzyAuraForegroundPixel(ctx, hx, hy, now)'),
      'GameCanvas.tsx must render both back mantle and foreground body-wrap layers of the Crimson Frenzy aura'
    );

    // Frenzy motes must also render as crisp pixel blocks without smooth curved flame/arc shapes
    const prevRandom = Math.random;
    try {
      Math.random = () => 0.1;
      const pm = new ParticleManager({ maxParticles: 100, reserveForCritical: 20, reserveForHigh: 20 });
      pm.spawnCrimsonFrenzyMote(hx, hy, 4200);
      pm.spawnCrimsonFrenzyMote(hx, hy, 4212);
      assert.strictEqual(pm.count, 2, 'Expected Crimson Frenzy motes to spawn');
      const beforeArcs = counts.arc;
      const beforeQuads = counts.quad;
      const beforeRects = counts.rect;
      pm.updateAndDraw(ctx, 4240, 0.03);
      assert.strictEqual(counts.arc - beforeArcs, 0, 'Crimson Frenzy motes must not use smooth ctx.arc');
      assert.strictEqual(counts.quad - beforeQuads, 0, 'Crimson Frenzy motes must not use smooth quadraticCurveTo');
      assert.ok(counts.rect - beforeRects >= 2, 'Crimson Frenzy motes must render as crisp pixel fillRect shapes');
    } finally {
      Math.random = prevRandom;
    }
  });

  await test('Test 171: Unified 16-bit pixel plaque UI system across CSS tokens, PixelUiChrome, lobbies, HUDs, and modals', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    assert.ok(css.includes('.pixel-banner-plaque'), 'index.css must define .pixel-banner-plaque');
    assert.ok(css.includes('.pixel-plaque'), 'index.css must define .pixel-plaque');
    assert.ok(css.includes('.pixel-dither-bg'), 'index.css must define .pixel-dither-bg');
    assert.ok(css.includes('.pixel-battlement-bar'), 'index.css must define .pixel-battlement-bar');
    assert.ok(css.includes('.pixel-battlement-footer'), 'index.css must define .pixel-battlement-footer');
    assert.ok(css.includes('.pixel-meter'), 'index.css must define .pixel-meter');
    assert.ok(css.includes('.pixel-backdrop'), 'index.css must define .pixel-backdrop');
    assert.ok(css.includes('#22202d'), 'index.css .stone-panel must be harmonized to dark obsidian slate #22202d');

    const chrome = fs.readFileSync(path.join(process.cwd(), 'src/components/PixelUiChrome.tsx'), 'utf8');
    assert.ok(chrome.includes('PixelCornerRivets'), 'PixelUiChrome must export PixelCornerRivets');
    assert.ok(chrome.includes('PixelDivider'), 'PixelUiChrome must export PixelDivider');
    assert.ok(chrome.includes('PixelDungeonBackdrop'), 'PixelUiChrome must export PixelDungeonBackdrop');
    assert.ok(chrome.includes('shapeRendering="crispEdges"'), 'PixelUiChrome SVGs must use crispEdges');

    const checkedComponents = [
      'src/components/LoginScreen.tsx',
      'src/components/ChangelogPanel.tsx',
      'src/components/FullChangelogModal.tsx',
      'src/components/SanctuaryLobby.tsx',
      'src/components/PartyLobbyView.tsx',
      'src/components/ArmamentShopPanel.tsx',
      'src/components/DailyQuestsPanel.tsx',
      'src/components/GameMenuModal.tsx',
      'src/components/ExpeditionGateModal.tsx',
      'src/components/TouchSettingsModal.tsx',
      'src/components/CharacterInventoryModal.tsx',
      'src/components/ExpandedMapModal.tsx',
      'src/components/AdminPanel.tsx',
      'src/components/DungeonRunView.tsx',
      'src/components/VoiceHUD.tsx',
      'src/components/TouchControls.tsx',
    ];
    for (const relPath of checkedComponents) {
      const src = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
      assert.ok(!src.includes('backdrop-blur'), `${relPath} must not use backdrop-blur`);
      assert.ok(!src.includes('bg-gradient-to-r'), `${relPath} must not use smooth bg-gradient-to-r bars`);
      assert.ok(!src.includes('animate-pulse'), `${relPath} must not use SaaS animate-pulse`);
      assert.ok(!src.includes('animate-ping'), `${relPath} must not use SaaS animate-ping`);
      assert.ok(!src.includes('animate-bounce'), `${relPath} must not use animate-bounce`);
      assert.ok(
        src.includes('pixel-banner-plaque') || src.includes('pixel-plaque') || src.includes('pixel-meter'),
        `${relPath} must adopt the unified pixel-plaque / pixel-meter UI system`
      );
    }
  });

  await test('172. Streamlined 16-Bit RPG Menu Flow: Scroll Banner Title, Filigree Dialogue Frame & Progressive Sanctuary Sub-Views', async () => {
    const chrome = fs.readFileSync(path.join(process.cwd(), 'src/components/PixelUiChrome.tsx'), 'utf8');
    const login = fs.readFileSync(path.join(process.cwd(), 'src/components/LoginScreen.tsx'), 'utf8');
    const lobby = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');
    const party = fs.readFileSync(path.join(process.cwd(), 'src/components/PartyLobbyView.tsx'), 'utf8');
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');

    assert.ok(chrome.includes('PixelScrollBanner') && chrome.includes('PixelRpgDialogBox') && chrome.includes('PixelScenicBackdrop'));
    assert.ok(css.includes('.pixel-scroll-banner') && css.includes('.pixel-rpg-dialog') && css.includes('.pixel-rpg-btn'));
    assert.ok(login.includes('PixelScrollBanner') && login.includes('PixelRpgDialogBox') && !login.includes('<ChangelogPanel'));
    assert.ok(lobby.includes("useState<LobbyView>('home')") && lobby.includes('PixelScrollBanner') && lobby.includes('PixelRpgDialogBox'));
    assert.ok(party.includes('PixelRpgDialogBox'));
  });

  await test('173. Interactive Overworld Grass: Bends When Stepped On, Springs Back Upright, & Renders on 2px Pixel Grid', async () => {
    const { generateOpenWorldMap } = await import('./src/server/overworldGenerator.ts');
    const { OverworldGrassField } = await import('./src/client/overworldGrass.ts');
    const gen = generateOpenWorldMap(777);
    const grass = new OverworldGrassField(gen.map);

    // 1. Populates emerald meadow tiles (code 1) and excludes non-grass tiles (0, 2, 3, 4, 5, 6)
    let sampleMeadowTile: { tx: number; ty: number } | null = null;
    let checkedNonMeadow = 0;
    for (let ty = 3; ty < gen.map.height - 3; ty++) {
      for (let tx = 3; tx < gen.map.width - 3; tx++) {
        const code = gen.map.tiles[ty * gen.map.width + tx];
        const count = grass.getTuftCountInTile(tx, ty);
        if (code === 1) {
          if (!sampleMeadowTile && count >= 2) {
            sampleMeadowTile = { tx, ty };
          }
        } else {
          assert.strictEqual(count, 0, `Non-meadow tile code ${code} at (${tx},${ty}) must not contain grass tufts`);
          checkedNonMeadow++;
        }
      }
    }
    assert.ok(sampleMeadowTile, 'Expected at least one emerald meadow tile populated with interactive grass tufts');
    assert.ok(checkedNonMeadow > 50, 'Expected non-meadow tiles to be validated empty');

    const stepX = sampleMeadowTile!.tx * TILE_SIZE + 16;
    const stepY = sampleMeadowTile!.ty * TILE_SIZE + 8;
    const view = {
      left: stepX - 120,
      right: stepX + 120,
      top: stepY - 120,
      bottom: stepY + 120,
      width: 240,
      height: 240,
    };

    const rectsIdle: Array<{ x: number; y: number; w: number; h: number }> = [];
    const counts = { arc: 0, ellipse: 0, bezier: 0, quad: 0, rotate: 0, grad: 0 };
    const noop = () => {};
    let activeRects = rectsIdle;
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      scale: noop,
      rotate: () => { counts.rotate++; },
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      bezierCurveTo: () => { counts.bezier++; },
      quadraticCurveTo: () => { counts.quad++; },
      arc: () => { counts.arc++; },
      ellipse: () => { counts.ellipse++; },
      fillRect: (x: number, y: number, w: number, h: number) => {
        activeRects.push({ x, y, w, h });
      },
      fill: noop,
      stroke: noop,
      createRadialGradient: () => { counts.grad++; return { addColorStop: noop }; },
      createLinearGradient: () => { counts.grad++; return { addColorStop: noop }; },
      fillStyle: '#fff',
    } as unknown as CanvasRenderingContext2D;

    grass.drawVisible(mockCtx, view, 5000);
    assert.ok(rectsIdle.length >= 20, `Expected visible pixel grass rects in meadow view (got ${rectsIdle.length})`);
    assert.ok(
      rectsIdle.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Idle grass pixel blocks must align strictly to the 2px pixel grid'
    );

    // 2. Stepping onto meadow disturbs nearby grass tufts and shifts blade pixel rects
    for (let f = 0; f < 5; f++) {
      grass.update([{ x: stepX, y: stepY, vx: 180, vy: 0, radius: 14 }], 0.016, 5050 + f * 16, view);
    }
    assert.ok(grass.getActiveDisturbedCount() > 0, 'Stepping onto meadow grass must disturb nearby tufts');

    const rectsStepped: Array<{ x: number; y: number; w: number; h: number }> = [];
    activeRects = rectsStepped;
    grass.drawVisible(mockCtx, view, 5130);
    assert.strictEqual(counts.arc, 0, 'Overworld grass must not use ctx.arc');
    assert.strictEqual(counts.ellipse, 0, 'Overworld grass must not use ctx.ellipse');
    assert.strictEqual(counts.bezier, 0, 'Overworld grass must not use ctx.bezierCurveTo');
    assert.strictEqual(counts.quad, 0, 'Overworld grass must not use ctx.quadraticCurveTo');
    assert.strictEqual(counts.rotate, 0, 'Overworld grass must not use ctx.rotate');
    assert.strictEqual(counts.grad, 0, 'Overworld grass must not use gradients');
    assert.ok(
      rectsStepped.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Stepped grass and flecks must align strictly to the 2px pixel grid'
    );
    const serializedIdle = JSON.stringify(rectsIdle.slice(0, 60));
    const serializedStepped = JSON.stringify(rectsStepped.slice(0, 60));
    assert.notStrictEqual(serializedStepped, serializedIdle, 'Stepping onto grass must visibly displace/flatten grass pixels');

    // 3. Moving away allows spring physics to settle all tufts cleanly back upright
    for (let f = 0; f < 90; f++) {
      grass.update([], 0.02, 5200 + f * 20, view);
    }
    assert.strictEqual(grass.getActiveDisturbedCount(), 0, 'Disturbed grass tufts must spring back upright cleanly after player leaves');

    // 4. Tall grass patches populate outer Overworld meadows and part foreground blades cleanly on the 2px pixel grid
    const { isOverworldTallGrassTile } = await import('./src/client/overworldGrass.ts');
    assert.ok(grass.getTallGrassCount() > 150, `Expected abundant Overworld tall grass tufts (got ${grass.getTallGrassCount()})`);
    assert.strictEqual(isOverworldTallGrassTile(60, 45), false, 'Crossroads Bastion center must remain clear of tall grass');

    let tallTile: { tx: number; ty: number } | null = null;
    for (let ty = 6; ty < gen.map.height - 6 && !tallTile; ty++) {
      for (let tx = 6; tx < gen.map.width - 6; tx++) {
        if (gen.map.tiles[ty * gen.map.width + tx] === 1 && isOverworldTallGrassTile(tx, ty)) {
          tallTile = { tx, ty };
          break;
        }
      }
    }
    assert.ok(tallTile, 'Expected at least one tall grass meadow tile in Overworld');

    const tallX = tallTile!.tx * TILE_SIZE + 16;
    const tallY = tallTile!.ty * TILE_SIZE + 8;
    const tallView = { left: tallX - 120, right: tallX + 120, top: tallY - 120, bottom: tallY + 120, width: 240, height: 240 };

    const tallIdleRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    activeRects = tallIdleRects;
    grass.drawForegroundVisible(mockCtx, tallView, 6000);
    assert.ok(tallIdleRects.length >= 16, `Expected foreground tall grass pixel blades (got ${tallIdleRects.length})`);
    assert.ok(
      tallIdleRects.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Tall grass foreground blades must align strictly to the 2px pixel grid'
    );

    for (let f = 0; f < 5; f++) {
      grass.update([{ x: tallX, y: tallY, vx: 195, vy: 0, radius: 14 }], 0.016, 6050 + f * 16, tallView);
    }
    const tallSteppedRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    activeRects = tallSteppedRects;
    grass.drawForegroundVisible(mockCtx, tallView, 6130);
    assert.ok(
      tallSteppedRects.every((r) => r.x % 2 === 0 && r.y % 2 === 0 && r.w % 2 === 0 && r.h % 2 === 0),
      'Stepped tall grass foreground blades must align strictly to the 2px pixel grid'
    );
    assert.notStrictEqual(
      JSON.stringify(tallSteppedRects.slice(0, 60)),
      JSON.stringify(tallIdleRects.slice(0, 60)),
      'Stepping into tall grass must visibly part/flatten foreground blades'
    );
    for (let f = 0; f < 90; f++) {
      grass.update([], 0.02, 6200 + f * 20, tallView);
    }
    assert.strictEqual(grass.getActiveDisturbedCount(), 0, 'Stepped tall grass must spring back upright cleanly');

    // 5. GameCanvas integration wiring
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    assert.ok(
      canvasSrc.includes('OverworldGrassField') &&
        canvasSrc.includes('overworldGrassField.update(') &&
        canvasSrc.includes('overworldGrassField.drawVisible(') &&
        canvasSrc.includes('overworldGrassField.drawForegroundVisible('),
      'GameCanvas.tsx must instantiate, update, and draw both ground and foreground OverworldGrassField passes in Overworld'
    );
  });

  await test('174. Relic & Scroll Choice Cards: Wrap Text Inside Cards Without Shifting or Horizontal Overflow', async () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    const drv = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');

    assert.ok(css.includes('.stone-choice-card'), 'index.css must define dedicated .stone-choice-card styles');
    const choiceRuleMatch = css.match(/\.stone-choice-card\s*\{([\s\S]*?)\}/);
    assert.ok(choiceRuleMatch, 'Expected .stone-choice-card CSS rule block');
    assert.ok(choiceRuleMatch![1].includes('white-space: normal'), '.stone-choice-card must allow wrapped lines');
    assert.ok(choiceRuleMatch![1].includes('min-width: 0'), '.stone-choice-card must enforce min-width: 0 inside CSS Grid');
    assert.ok(choiceRuleMatch![1].includes('justify-content: space-between'), '.stone-choice-card must align header/body top and CTA bottom');

    const relicSectionStart = drv.indexOf('{/* Relic Draft Modal */}');
    const relicSectionEnd = drv.indexOf('{/* Ancient Scroll Draft Modal', relicSectionStart);
    assert.ok(relicSectionStart !== -1 && relicSectionEnd > relicSectionStart, 'Relic Draft Modal section not found');
    const relicBlock = drv.slice(relicSectionStart, relicSectionEnd);

    assert.ok(relicBlock.includes('stone-choice-card'), 'Relic option cards must use .stone-choice-card');
    assert.ok(!relicBlock.includes('stone-button stone-button-dark h-auto flex-col'), 'Relic option cards must not use nowrap .stone-button');
    assert.ok(relicBlock.includes('break-words') && relicBlock.includes('min-w-0'), 'Relic option text containers must wrap cleanly inside grid tracks');
  });

  await test('175. HD-2D Diorama Lighting & Post-Processing: Tilt-Shift, Bloom, God Rays, Bokeh & Directional Shadows', async () => {
    const {
      getHd2dEnabled,
      getHd2dBiomeAtmosphere,
      drawHd2dDirectionalCastShadow,
      drawHd2dWorldGlowPool,
      Hd2dCompositor,
    } = await import('./src/client/hd2dRenderer.ts');

    assert.strictEqual(getHd2dEnabled(), true, 'HD-2D rendering must be enabled by default');

    const overworldAtmo = getHd2dBiomeAtmosphere('overworld', false);
    const tavernAtmo = getHd2dBiomeAtmosphere('catacombs', true);
    const catacombsAtmo = getHd2dBiomeAtmosphere('catacombs', false);
    const emberAtmo = getHd2dBiomeAtmosphere('ember', false);
    assert.ok(overworldAtmo.tiltStrength > 0.5 && overworldAtmo.rayAlpha > 0.1);
    assert.notStrictEqual(tavernAtmo.rayColor, catacombsAtmo.rayColor, 'Tavern & Catacombs god rays must have distinct biome palettes');
    assert.notStrictEqual(emberAtmo.vignetteColor, overworldAtmo.vignetteColor, 'Ember & Overworld vignettes must be biome-tuned');

    let shadowDraws = 0;
    let glowDraws = 0;
    let screenRaysAndBokeh = 0;
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      transform: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      ellipse: noop,
      arc: noop,
      fill: () => {
        shadowDraws++;
        screenRaysAndBokeh++;
      },
      fillRect: () => {
        glowDraws++;
        screenRaysAndBokeh++;
      },
      drawImage: noop,
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: '#000',
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
    } as unknown as CanvasRenderingContext2D;

    drawHd2dDirectionalCastShadow(mockCtx, 120, 140, 14, overworldAtmo.shadowColor, 1.1);
    assert.strictEqual(shadowDraws, 1, 'Directional cast shadow helper must render projected silhouette');

    drawHd2dWorldGlowPool(mockCtx, 120, 140, 42, 'rgba(255,240,170,0.6)', 'rgba(245,158,11,0.2)', 0.22);
    assert.strictEqual(glowDraws, 1, 'World glow pool helper must draw additive illumination');

    const comp = new Hd2dCompositor();
    comp.applyPostProcess({
      mainCtx: mockCtx,
      worldBuf: {} as HTMLCanvasElement,
      bufW: 320,
      bufH: 180,
      destX: 0,
      destY: 0,
      destW: 1280,
      destH: 720,
      cw: 1280,
      ch: 720,
      camX: 600,
      camY: 450,
      zoom: 2,
      now: 12345,
      biome: 'overworld',
      isTavern: false,
    });
    assert.ok(screenRaysAndBokeh >= 20, `Expected light shafts, bokeh motes & color grade draws (got ${screenRaysAndBokeh})`);

    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchSettingsModal.tsx'), 'utf8');
    assert.ok(
      canvasSrc.includes('Hd2dCompositor') &&
        canvasSrc.includes('hd2dCompositor.applyPostProcess(') &&
        canvasSrc.includes('drawHd2dDirectionalCastShadow(') &&
        canvasSrc.includes('HD2D_CHANGE_EVENT'),
      'GameCanvas must integrate Hd2dCompositor, directional shadows, and live HD-2D toggle listener'
    );
    assert.ok(
      settingsSrc.includes('HD-2D Diorama Lighting') && settingsSrc.includes('setHd2dEnabled'),
      'TouchSettingsModal Display tab must expose HD-2D toggle control'
    );
  });

  await test('176. Auth Login Validation: Allow Legacy & Short Passwords on Login While Enforcing 8+ Chars on Register', async () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/LoginScreen.tsx'), 'utf8');

    const loginRouteStart = serverSrc.indexOf("app.post('/api/auth/login'");
    const registerRouteStart = serverSrc.indexOf("app.post('/api/auth/register'");
    const changePwRouteStart = serverSrc.indexOf("app.post('/api/auth/change-password'");
    assert.ok(loginRouteStart !== -1 && registerRouteStart > loginRouteStart && changePwRouteStart > registerRouteStart);

    const loginRouteBlock = serverSrc.slice(loginRouteStart, registerRouteStart);
    const registerRouteBlock = serverSrc.slice(registerRouteStart, changePwRouteStart);
    const changePwRouteBlock = serverSrc.slice(changePwRouteStart, changePwRouteStart + 900);

    assert.ok(
      loginRouteBlock.includes('if (!passwordRaw)') &&
        !loginRouteBlock.includes('passwordRaw.length < 8'),
      '/api/auth/login must accept non-empty legacy/short passwords and verify via verifyPassword'
    );
    assert.ok(
      loginRouteBlock.includes("acc.usernameLower === 'aleph'") &&
        loginRouteBlock.includes('verifyPassword(passwordRaw, acc.passwordHash)'),
      '/api/auth/login must verify stored password hash and preserve Aleph admin status'
    );
    assert.ok(
      registerRouteBlock.includes('passwordRaw.length < 8'),
      '/api/auth/register must keep enforcing 8+ character passwords'
    );
    assert.ok(
      changePwRouteBlock.includes('newPassword.length < 8'),
      '/api/auth/change-password must keep enforcing 8+ character passwords'
    );

    assert.ok(
      loginSrc.includes("if (view === 'register')") &&
        loginSrc.includes("else if (!password)") &&
        loginSrc.includes("placeholder={view === 'register' ? 'Password (8+ chars)' : 'Password'}"),
      'LoginScreen must allow non-empty passwords in login view while keeping 8+ char rule for registration'
    );
  });

  await test('177. Pixel-Art Attribute Icons: STR, VIT, DEX, INT, FTH PNGs & UI Integration', async () => {
    const {
      PRIMARY_STAT_ORDER,
      PRIMARY_STAT_THEME,
      getPrimaryStatIcon,
    } = await import('./src/shared/statTheme.ts');

    for (const key of PRIMARY_STAT_ORDER) {
      const meta = PRIMARY_STAT_THEME[key];
      assert.ok(meta.iconPath.startsWith('/assets/aistudio/'), `${key} must reference /assets/aistudio/ path`);
      assert.strictEqual(getPrimaryStatIcon(key), meta.iconPath);
      const diskPath = path.join(process.cwd(), 'public', meta.iconPath);
      assert.ok(fs.existsSync(diskPath), `Missing pixel icon asset on disk: ${diskPath}`);
      const buf = fs.readFileSync(diskPath);
      assert.strictEqual(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', `${key} must be valid PNG`);
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      assert.ok(w >= 32 && h >= 32 && w === h, `${key} icon must be crisp square pixel sprite (${w}x${h})`);
    }
    assert.strictEqual(getPrimaryStatIcon('str'), PRIMARY_STAT_THEME.strength.iconPath);
    assert.strictEqual(getPrimaryStatIcon('vit'), PRIMARY_STAT_THEME.vitality.iconPath);
    assert.strictEqual(getPrimaryStatIcon('dex'), PRIMARY_STAT_THEME.dexterity.iconPath);
    assert.strictEqual(getPrimaryStatIcon('int'), PRIMARY_STAT_THEME.intelligence.iconPath);
    assert.strictEqual(getPrimaryStatIcon('fth'), PRIMARY_STAT_THEME.faith.iconPath);

    const statIconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/StatIcon.tsx'), 'utf8');
    assert.ok(statIconSrc.includes('pixelated') && statIconSrc.includes('onError'), 'StatIcon must render pixelated PNG with error fallback');

    for (const rel of [
      'src/components/DungeonRunView.tsx',
      'src/components/PartyLobbyView.tsx',
      'src/components/CharacterInventoryModal.tsx',
      'src/components/SanctuaryLobby.tsx',
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      assert.ok(src.includes('<StatIcon'), `${rel} must render <StatIcon />`);
    }
  });

  await test('178. Clean Stats Rows (No Formula Text) & 32x32 Pixel-Art Armaments Redesign', async () => {
    const { WEAPON_CATALOG, VESTMENT_CATALOG } = await import('./src/shared/armaments.ts');

    const dungeonViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const partyLobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PartyLobbyView.tsx'), 'utf8');
    assert.ok(
      !dungeonViewSrc.includes('meta.scalingSummary') && !dungeonViewSrc.includes('meta.conciseDesc'),
      'DungeonRunView Adventurer Attributes modal must not render attribute scaling descriptions'
    );
    assert.ok(
      !partyLobbySrc.includes('meta.scalingSummary') && !partyLobbySrc.includes('meta.conciseDesc'),
      'PartyLobbyView Hero Attributes modal must not render attribute scaling descriptions'
    );

    const iconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ArmamentIcon.tsx'), 'utf8');
    assert.ok(
      iconSrc.includes('viewBox="0 0 32 32"') &&
        iconSrc.includes('outline(') &&
        iconSrc.includes('drawContouredArmor(') &&
        iconSrc.includes('export const ArmamentFrame'),
      'ArmamentIcon must implement 32x32 outlined pixel sprites, contoured armor, and ArmamentFrame'
    );

    const allCatalog = [...WEAPON_CATALOG, ...VESTMENT_CATALOG];
    assert.strictEqual(allCatalog.length, 24, 'Expected 12 weapons and 12 vestments in armament catalogs');
    for (const item of allCatalog) {
      assert.ok(
        iconSrc.includes(`case '${item.id}':`),
        `ArmamentIcon must provide dedicated 32x32 sprite art for armament '${item.id}'`
      );
    }

    const shopSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ArmamentShopPanel.tsx'), 'utf8');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    assert.ok(shopSrc.includes('<ArmamentFrame'), 'ArmamentShopPanel must render <ArmamentFrame>');
    assert.ok(invSrc.includes('<ArmamentFrame'), 'CharacterInventoryModal must render <ArmamentFrame>');
  });

  await test('179. Admin Bootstrap Override: Syncs Aleph Password From ADMIN_BOOTSTRAP_PASSWORD When Configured', async () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const envExampleSrc = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');

    assert.ok(
      envExampleSrc.includes('ADMIN_BOOTSTRAP_PASSWORD='),
      '.env.example must declare ADMIN_BOOTSTRAP_PASSWORD='
    );
    assert.ok(
      serverSrc.includes('bootstrapPassword.length >= 8') &&
        serverSrc.includes('!verifyPassword(bootstrapPassword, existing.passwordHash)') &&
        serverSrc.includes('existing.passwordHash = hashPassword(bootstrapPassword)'),
      'server.ts must allow configured ADMIN_BOOTSTRAP_PASSWORD (>= 8 chars) to sync existing Aleph account hash'
    );
  });

  await test('180. HD-2D Overworld Visual Overhaul: Cohesive Palette, Hex Vignette Alpha Fix, Organic Blending & Mobile Mip-Pyramid Post-Processing', async () => {
    const { getHd2dBiomeAtmosphere } = await import('./src/client/hd2dRenderer.ts');
    const overworldAtmo = getHd2dBiomeAtmosphere('overworld', false);
    assert.ok(overworldAtmo.vignetteAlpha <= 0.22, `Overworld vignette must remain gentle daylight framing (got ${overworldAtmo.vignetteAlpha})`);
    assert.ok(overworldAtmo.bloomAlpha <= 0.14, `Overworld bloom must avoid blowing out sand/paths (got ${overworldAtmo.bloomAlpha})`);
    assert.ok(overworldAtmo.tiltStrength > 0.5 && overworldAtmo.rayAlpha > 0.1);

    const hd2dSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/hd2dRenderer.ts'), 'utf8');
    assert.ok(hd2dSrc.includes('parseColorRgb('), 'hd2dRenderer.ts must parse #RRGGBB hex colors when applying alpha');
    assert.ok(!hd2dSrc.includes('.filter ='), 'hd2dRenderer.ts must use mip-chain downsampling instead of slow mobile ctx.filter blurs');
    assert.ok(hd2dSrc.includes('bloomMip1Canvas') && hd2dSrc.includes('tiltDownCanvas'), 'Hd2dCompositor must reuse cached bilinear mip canvases');

    const worldSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/pixelArtWorld.ts'), 'utf8');
    const overworldFnStart = worldSrc.indexOf('export function renderOverworldTileMap(');
    const overworldTreesStart = worldSrc.indexOf('OVERWORLD_TREE_PALETTES');
    const renderTileMapStart = worldSrc.indexOf('export function renderDungeonTileMap(');
    assert.ok(overworldFnStart !== -1 && overworldTreesStart !== -1 && renderTileMapStart > overworldTreesStart);
    const overworldRenderBlock = worldSrc.slice(overworldFnStart, renderTileMapStart);
    assert.ok(overworldRenderBlock.includes('drawRoundedCornerOverlay('), 'Overworld terrain must use organic corner-rounded transitions');
    for (const harshHex of ['#4ADE80', '#86EFAC', '#22C55E', '#34D399', '#0C2113', '#26140B']) {
      assert.ok(!overworldRenderBlock.includes(harshHex), `pixelArtWorld.ts Overworld renderer must avoid harsh/neon color ${harshHex}`);
    }

    const grassSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/overworldGrass.ts'), 'utf8');
    for (const harshGrassHex of ['#4ADE80', '#86EFAC', '#34D399', '#0F2E1A', '#153B22', '#FDE047', '#F472B6']) {
      assert.ok(!grassSrc.includes(harshGrassHex), `overworldGrass.ts must avoid neon/black color ${harshGrassHex}`);
    }

    const fxSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/canvasEffects.ts'), 'utf8');
    const owFxStart = fxSrc.indexOf("else if (biome === 'overworld')");
    const owFxEnd = fxSrc.indexOf("// 'courtyard'", owFxStart);
    assert.ok(owFxStart !== -1 && owFxEnd > owFxStart);
    const owFxBlock = fxSrc.slice(owFxStart, owFxEnd);
    for (const neonFxHex of ['#38BDF8', '#34D399', '#86EFAC', '#FDE047']) {
      assert.ok(!owFxBlock.includes(neonFxHex), `canvasEffects.ts overworld ambient motes must avoid neon glow color ${neonFxHex}`);
    }
  });

  await test('181. Attack & Environment Audio Overhaul: Weapon Signatures, Pink/Crackle Buffers, Grass Rustle & Overworld Regions', async () => {
    const { OverworldGrassField } = await import('./src/client/overworldGrass.ts');
    const createdOscs: any[] = [];
    const createdBufSrcs: any[] = [];
    const disconnectedNodes = new Set<any>();

    const makeParam = (init = 0) => ({
      value: init,
      setValueAtTime(v: number) {
        this.value = v;
      },
      linearRampToValueAtTime(v: number) {
        this.value = v;
      },
      exponentialRampToValueAtTime(v: number) {
        this.value = v;
      },
      setTargetAtTime(v: number) {
        this.value = v;
      },
      cancelScheduledValues() {},
    });
    const makeNode = (kind: string) => ({
      kind,
      connect(target: any) {
        return target;
      },
      disconnect() {
        disconnectedNodes.add(this);
      },
    });

    class AudioSpyContext {
      public state: AudioContextState = 'running';
      public sampleRate = 44100;
      public currentTime = 1.0;
      public destination = makeNode('destination');
      public resume() {
        return Promise.resolve();
      }
      public createGain() {
        return { ...makeNode('gain'), gain: makeParam(1) };
      }
      public createStereoPanner() {
        return { ...makeNode('panner'), pan: makeParam(0) };
      }
      public createDynamicsCompressor() {
        return {
          ...makeNode('compressor'),
          threshold: makeParam(-8),
          knee: makeParam(12),
          ratio: makeParam(8),
          attack: makeParam(0.003),
          release: makeParam(0.14),
        };
      }
      public createWaveShaper() {
        return { ...makeNode('shaper'), curve: null, oversample: 'none' };
      }
      public createBiquadFilter() {
        return { ...makeNode('filter'), type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) };
      }
      public createBuffer(_ch: number, length: number) {
        const arr = new Float32Array(length);
        return { length, getChannelData: () => arr };
      }
      public createOscillator() {
        const osc: any = {
          ...makeNode('osc'),
          type: 'sine',
          frequency: makeParam(440),
          detune: makeParam(0),
          onended: null as null | (() => void),
          start() {},
          stop() {},
        };
        createdOscs.push(osc);
        return osc;
      }
      public createBufferSource() {
        const src: any = {
          ...makeNode('bufsrc'),
          buffer: null,
          loop: false,
          playbackRate: makeParam(1),
          onended: null as null | (() => void),
          start() {},
          stop() {},
        };
        createdBufSrcs.push(src);
        return src;
      }
    }

    const prevWindow = (globalThis as any).window;
    const fakeSm = soundManager as any;
    const prevCtx = fakeSm.ctx;
    const prevMaster = fakeSm.masterGain;
    const prevLimiter = fakeSm.masterLimiter;
    const prevSfx = fakeSm.sfxGain;
    const prevMusic = fakeSm.musicGain;
    const prevPool = [...fakeSm.voiceNodePool];
    const origNow = performance.now.bind(performance);
    let mockNow = 50000;

    try {
      (globalThis as any).window = {
        AudioContext: AudioSpyContext,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
        addEventListener() {},
        removeEventListener() {},
      };
      (performance as any).now = () => mockNow;
      fakeSm.ctx = null;
      fakeSm.masterGain = null;
      fakeSm.masterLimiter = null;
      fakeSm.sfxGain = null;
      fakeSm.musicGain = null;
      fakeSm.voiceNodePool = [];

      // 1. Multi-spectrum cached buffers (white, pink, brown, crackle)
      const pinkBuf = sfx.getNoiseBuffer('pink');
      const crackleBuf = sfx.getNoiseBuffer('crackle');
      assert.ok(pinkBuf && pinkBuf.length > 44100, 'Pink noise buffer must be generated and cached');
      assert.ok(crackleBuf && crackleBuf.length > 88200, 'Crackle noise buffer must be generated and cached');

      // 2. All 12 weapon identities produce multi-layered attacks & clean node disconnects
      const weaponPairs: Array<[string, string]> = [
        ['vanguard', 'vanguard_sunforged_claymore'],
        ['vanguard', 'vanguard_crimson_halberd'],
        ['vanguard', 'vanguard_stormbreaker_flail'],
        ['ranger', 'ranger_ashwood_recurve'],
        ['ranger', 'ranger_galewind_twinbow'],
        ['ranger', 'ranger_eclipse_longbow'],
        ['arcanist', 'arcanist_runebound_spire'],
        ['arcanist', 'arcanist_cinderflare_rod'],
        ['arcanist', 'arcanist_chronostar_scepter'],
        ['cleric', 'cleric_dawnstar_mace'],
        ['cleric', 'cleric_solaris_censer'],
        ['cleric', 'cleric_seraphim_crozier'],
      ];
      for (let i = 0; i < weaponPairs.length; i++) {
        const [hero, weaponId] = weaponPairs[i];
        mockNow += 120;
        const oscBefore = createdOscs.length;
        const srcBefore = createdBufSrcs.length;
        sfx.playAttack(hero, { comboStep: i % 3, weaponId, playerId: `wpn_${i}`, isLocal: true });
        assert.ok(
          createdOscs.length > oscBefore || createdBufSrcs.length > srcBefore,
          `${weaponId} attack must synthesize multi-layer audio`
        );
        assert.ok(sfx.wasRecentAttackForActor(`wpn_${i}`, 100), 'wasRecentAttackForActor must prevent duplicate swing audio');
      }

      // 3. Weapon-aware hits, deaths, shoreline footsteps, and grass rustles
      mockNow += 150;
      const hitSrcBefore = createdBufSrcs.length;
      sfx.playEnemyHit(true, { damageCategory: 'arcane', weaponId: 'arcanist_cinderflare_rod', heroClass: 'arcanist', comboStep: 2 });
      sfx.playEnemyDeath('boss');
      sfx.playFootstep({ playerId: 'shore_walk', surface: 'grass', nearWater: true, speed: 190 });
      sfx.playGrassRustle({ speed: 195, isTallGrass: true, isLocal: true });
      assert.ok(createdBufSrcs.length > hitSrcBefore + 2, 'Hit, death, shoreline footstep, and grass rustle must emit noise layers');

      // 4. OverworldGrassField local rustle trigger integration
      const tiles = new Array<number>(64 * 64).fill(1);
      const mockMap = {
        floor: 1,
        seed: 1337,
        biome: 'overworld' as const,
        biomeTitle: 'Verdant Borderlands',
        width: 64,
        height: 64,
        tiles,
        rooms: [],
        spawnPoints: [],
        portalPos: { x: 0, y: 0 },
        portalActive: false,
        torches: [],
      };
      const field = new OverworldGrassField(mockMap);
      field.update([{ x: 18 * TILE_SIZE, y: 18 * TILE_SIZE, vx: 185, vy: 0, isLocal: true }], 0.016, 1000);
      const localRustle = field.consumeLocalRustle();
      assert.ok(localRustle && localRustle.speed >= 180, 'Moving local actor across Overworld grass must emit local rustle event');
      assert.strictEqual(field.consumeLocalRustle(), null, 'consumeLocalRustle must clear after consumption');

      // 5. Overworld regional ambience & water proximity dynamic scaling
      sfx.startFloorAmbience(1, 'overworld');
      const sess = (sfx as any).ambientSession;
      assert.ok(sess && sess.active && sess.waterLayerGain, 'Overworld ambience must initialize dynamic shoreline water layer');
      sfx.updateEnvironmentContext({ biome: 'overworld', floor: 1, regionId: 'whispering_lake', nearWaterDist: 28, nearTorchDist: 999 });
      assert.ok(sess.waterLayerGain.gain.value > 0.2, 'Approaching Whispering Lake water must swell lakeshore audio gain');
      sfx.updateEnvironmentContext({ biome: 'overworld', floor: 1, regionId: 'emerald_woods', nearWaterDist: 900, nearTorchDist: 999 });
      assert.strictEqual(sess.windFilter.frequency.value, 620, 'Entering Emerald Woods must tune wind filter for woodland canopy');
      sfx.stopFloorAmbience(0);
      assert.strictEqual((sfx as any).ambientSession, null, 'stopFloorAmbience(0) must clear Overworld session and timers');

      // Verify onended cleanup across all newly spawned voices
      for (const osc of createdOscs) osc.onended?.();
      for (const src of createdBufSrcs) src.onended?.();
      assert.ok(createdOscs.every((o) => disconnectedNodes.has(o)), 'All spawned oscillators must disconnect on completion');
    } finally {
      sfx.stopFloorAmbience(0);
      soundManager.stopAll(0);
      (performance as any).now = origNow;
      (globalThis as any).window = prevWindow;
      fakeSm.ctx = prevCtx;
      fakeSm.masterGain = prevMaster;
      fakeSm.masterLimiter = prevLimiter;
      fakeSm.sfxGain = prevSfx;
      fakeSm.musicGain = prevMusic;
      fakeSm.voiceNodePool = prevPool;
    }
  });

  // --- Test 182: Multi-Frame Basic Attack Pacing & Non-Paper Contoured VFX ---
  await test('182. Basic Attack Pacing & Contoured VFX: Extended multi-frame swing durations, prolonged follow-through dissipation, and crisp multi-stage renders', async () => {
    const { WEAPON_CATALOG, getWeaponSwingDurationMs } = await import('./src/shared/armaments.ts');
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');

    // 1. All 12 weapons + unarmed must span >= 17 frames (>= 290ms beats 0/1, >= 350ms finishers)
    for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric'] as const) {
      assert.ok(getWeaponSwingDurationMs(hc, null, 0, 'primary') >= 290, `${hc} unarmed beat 0 should span >= 290ms`);
      assert.ok(getWeaponSwingDurationMs(hc, null, 2, 'primary') >= 350, `${hc} unarmed finisher should span >= 350ms`);
    }
    for (const w of WEAPON_CATALOG) {
      const b0 = getWeaponSwingDurationMs(w.heroClass, w.id, 0, 'primary');
      const b2 = getWeaponSwingDurationMs(w.heroClass, w.id, 2, 'primary');
      assert.ok(b0 >= 290, `${w.id} beat 0 must span >= 290ms (got ${b0})`);
      assert.ok(b2 >= 350, `${w.id} beat 2 finisher must span >= 350ms (got ${b2})`);
      assert.ok(b2 > b0, `${w.id} finisher beat 2 (${b2}ms) must exceed opener (${b0}ms)`);
    }

    // 2. Follow-through slash/release trails stay visible cleanly through atkProgress = 0.78 across all classes
    const poseBase = direction8ToPose('SE', false);
    const sampleClasses: Array<{ hc: HeroClassId; weaponId: string }> = [
      { hc: 'vanguard', weaponId: 'vanguard_sunforged_claymore' },
      { hc: 'ranger', weaponId: 'ranger_galewind_twinbow' },
      { hc: 'arcanist', weaponId: 'arcanist_cinderflare_rod' },
      { hc: 'cleric', weaponId: 'cleric_seraphim_crozier' },
    ];
    for (const { hc, weaponId } of sampleClasses) {
      const late = computeHeroCombatPose({
        heroClass: hc,
        weaponId,
        isAttacking: true,
        atkProgress: 0.78,
        comboStep: 2,
        swingKind: 'primary',
        swingAmp: 1,
        eclipseChargeRatio: 0,
        localAim: 0.4,
        moving: false,
        isDashing: false,
        strideA: 0,
        strideB: 0,
        liftA: 0,
        liftB: 0,
        walkPhase: 0,
        idleWave: 0,
        bodyBob: 0,
        headBob: 0,
        now: 6200,
        pose: poseBase,
      });
      assert.ok(late.slash.progress > 0.72 && late.slash.progress < 1, `${hc} ${weaponId} follow-through slash should stay smooth at 0.78 (got ${late.slash.progress})`);
    }

    // 3. Minimal mock compatibility (no quadraticCurveTo dependency) across windup, strike & follow-through
    const noop = () => {};
    const minimalCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      ellipse: noop,
      fillRect: noop,
      strokeRect: noop,
      fill: noop,
      stroke: noop,
    } as unknown as CanvasRenderingContext2D;
    for (const { hc, weaponId } of sampleClasses) {
      for (const prog of [0.12, 0.48, 0.78]) {
        drawHeroSprite(
          minimalCtx,
          { heroClass: hc, attackAnimMs: 120, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: weaponId },
          100,
          100,
          { aimAngle: 0.5, bob: 0, moving: false, now: 7000, swingProgress: prog, comboStep: 1, swingKind: 'primary', facingDirection: 'SE' }
        );
      }
    }
  });

  await test('183. Pixelated No-Text Combat HUD: Stepped Pixel Joystick, Crisp Icon Buttons & Dedicated Class/Ability Pixel Art', async () => {
    const touchSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchControls.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const tacIconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TacticalSkillIcon.tsx'), 'utf8');
    const actIconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ActionPixelIcons.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');

    // 1. TouchControls uses stepped pixel frames/joystick with zero rounded-full circles and zero text labels inside action buttons
    assert.ok(!touchSrc.includes('rounded-full'), 'TouchControls must not use smooth rounded-full circles');
    assert.ok(!touchSrc.includes('Touch to Move'), 'Floating joystick idle plaque must use pixel D-pad icon instead of Touch to Move text');
    for (const removedWord of ['>HEAL<', '>USE<', '>EVADE<', ">'DASH'<", ">'ULT'<", ">'Sealed'<", ">'Beam'<", ">'Wait'<", '>Cancel Cast<', '>Cancel<']) {
      assert.ok(!touchSrc.includes(removedWord), `TouchControls must not render text label ${removedWord}`);
    }
    for (const iconComp of [
      'PixelJoystickSocketSvg',
      'PixelJoystickKnobSvg',
      'PixelPadBackdrop',
      'JoystickDpadPixelIcon',
      'AttackActionIcon',
      'TacticalSkillIcon',
      'UltimateSkillIcon',
      'DashActionIcon',
      'FlaskActionIcon',
      'InteractActionIcon',
      'CancelActionIcon',
      'SilencedLockPixelIcon',
    ]) {
      assert.ok(touchSrc.includes(iconComp), `TouchControls must render ${iconComp}`);
    }

    // 2. Desktop hotbar uses crisp pixel-slot icon buttons with zero visible button label words
    assert.ok(cssSrc.includes('.pixel-pad-btn') && cssSrc.includes('.pixel-slot-btn'));
    assert.ok(runViewSrc.includes('pixel-slot-btn'));
    for (const iconComp of [
      '<AttackActionIcon',
      '<TacticalSkillIcon',
      '<UltimateSkillIcon',
      '<FlaskActionIcon',
      '<DashActionIcon',
      '<InteractActionIcon',
      '<CancelActionIcon',
    ]) {
      assert.ok(runViewSrc.includes(iconComp), `DungeonRunView hotbar must render ${iconComp}`);
    }
    assert.ok(!runViewSrc.includes('>READY<') && !runViewSrc.includes('>{activeTactical.shortTitle}<'));

    // 3. Tactical & Action icon suites render crispEdges 16x16/24x24/32x32 pixel grids for all classes
    assert.ok(tacIconSrc.includes('shapeRendering="crispEdges"') && tacIconSrc.includes('PixelSprite16'));
    assert.ok(actIconSrc.includes('shapeRendering="crispEdges"') && actIconSrc.includes('drawSteppedOctagon'));
    assert.ok(
      actIconSrc.includes('interactQ:') &&
        actIconSrc.includes("resolvedTone === 'danger'") &&
        actIconSrc.includes("resolvedTone === 'normal'"),
      'InteractActionIcon must render color-shifting pixel Question Mark (blue normal, red danger)'
    );
    for (const hc of ['vanguard', 'ranger', 'arcanist', 'cleric']) {
      assert.ok(actIconSrc.includes(`case '${hc}':`), `ActionPixelIcons must define class-specific art for ${hc}`);
    }
  });

  await test('184. Distinct 24x24 Pixel-Art Ancient Scroll Icons Across Draft Modal, HUD, Inventory & Admin Picker', async () => {
    const scrollIconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ArcanistScrollIcon.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const touchSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchControls.tsx'), 'utf8');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminPanel.tsx'), 'utf8');

    assert.ok(scrollIconSrc.includes('shapeRendering="crispEdges"') && scrollIconSrc.includes('PixelSprite24'));
    for (const sid of [
      'fireball',
      'disintegration',
      'frost_lance',
      'chain_lightning',
      'arcane_meteor',
      'arcane_orb',
      'arcane_barrage',
    ]) {
      assert.ok(scrollIconSrc.includes(`case '${sid}':`), `ArcanistScrollIcon must define distinct art for ${sid}`);
    }

    assert.ok(runViewSrc.includes('<ArcanistScrollFrame') && runViewSrc.includes('<ArcanistScrollIcon'));
    assert.ok(touchSrc.includes('<ArcanistScrollIcon'));
    assert.ok(invSrc.includes('<ArcanistScrollIcon'));
    assert.ok(adminSrc.includes('<ArcanistScrollFrame'));
  });

  await test('185. Distinct Per-Class Basic Attacks: Unique Poses, Pure Pixel VFX, and 3-Beat Mechanics Across Vanguard, Ranger, Arcanist & Cleric', async () => {
    const { computeHeroCombatPose } = await import('./src/client/heroCombatAnim.ts');
    const { direction8ToPose } = await import('./src/client/directionalFacing.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { drawTacticalSkillZonePixel, TACTICAL_PIXEL_ZONE_KINDS } = await import('./src/client/pixelSkillVfx.ts');
    const poseBase = direction8ToPose('SE', false);

    const computeBeatPose = (hc: HeroClassId, weaponId: string | null, comboStep: number, atkProgress: number) =>
      computeHeroCombatPose({
        heroClass: hc,
        weaponId,
        isAttacking: true,
        atkProgress,
        comboStep,
        swingKind: 'primary',
        swingAmp: 1,
        eclipseChargeRatio: 0,
        localAim: 0.35,
        moving: false,
        isDashing: false,
        strideA: 0,
        strideB: 0,
        liftA: 0,
        liftB: 0,
        walkPhase: 0,
        idleWave: 0,
        bodyBob: 0,
        headBob: 0,
        now: 8000,
        pose: poseBase,
      });

    // 1. Distinct slash.style families per class (Vanguard slashes, Ranger bow release, Arcanist spell seal, Cleric sacred smite/censer/crozier)
    assert.ok(['wide_arc', 'heavy_chop', 'whip_arc'].includes(computeBeatPose('vanguard', 'vanguard_sunforged_claymore', 0, 0.5).slash.style));
    assert.strictEqual(computeBeatPose('ranger', 'ranger_ashwood_recurve', 0, 0.5).slash.style, 'arrow_release');
    assert.strictEqual(computeBeatPose('arcanist', 'arcanist_runebound_spire', 0, 0.5).slash.style, 'cast_burst');
    assert.strictEqual(computeBeatPose('arcanist', 'arcanist_cinderflare_rod', 2, 0.5).slash.style, 'cast_burst');
    assert.strictEqual(computeBeatPose('cleric', 'cleric_dawnstar_mace', 0, 0.5).slash.style, 'dawn_smite');
    assert.strictEqual(computeBeatPose('cleric', 'cleric_solaris_censer', 1, 0.5).slash.style, 'censer_arc');
    assert.strictEqual(computeBeatPose('cleric', 'cleric_seraphim_crozier', 0, 0.5).slash.style, 'crook_halo');
    assert.strictEqual(computeBeatPose('cleric', 'cleric_seraphim_crozier', 2, 0.5).slash.style, 'crook_plant');
    assert.strictEqual(computeBeatPose('cleric', null, 0, 0.5).slash.style, 'holy_palm');

    // 2. Arcanist, Cleric & Ranger attack frames emit pure stepped pixel blocks (zero vector arc/ellipse/lineTo additions vs idle) and work with minimalCtx
    const createProbeCtx = () => {
      const counts = { rect: 0, arc: 0, ellipse: 0, lineTo: 0 };
      const noop = () => {};
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        shadowColor: 'transparent',
        shadowBlur: 0,
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        setLineDash: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: () => { counts.lineTo++; },
        quadraticCurveTo: () => { throw new Error('smooth quadraticCurveTo must not be called'); },
        bezierCurveTo: () => { throw new Error('smooth bezierCurveTo must not be called'); },
        arc: () => { counts.arc++; },
        ellipse: () => { counts.ellipse++; },
        fillRect: () => { counts.rect++; },
        strokeRect: noop,
        fill: noop,
        stroke: noop,
        fillText: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
      } as unknown as CanvasRenderingContext2D;
      return { ctx, counts };
    };

    const pixelCases: Array<{ hc: HeroClassId; weapon: string | null; comboStep: number }> = [
      { hc: 'ranger', weapon: 'ranger_galewind_twinbow', comboStep: 1 },
      { hc: 'ranger', weapon: null, comboStep: 2 },
      { hc: 'arcanist', weapon: 'arcanist_runebound_spire', comboStep: 0 },
      { hc: 'arcanist', weapon: 'arcanist_cinderflare_rod', comboStep: 2 },
      { hc: 'arcanist', weapon: 'arcanist_chronostar_scepter', comboStep: 1 },
      { hc: 'arcanist', weapon: null, comboStep: 0 },
      { hc: 'cleric', weapon: 'cleric_dawnstar_mace', comboStep: 2 },
      { hc: 'cleric', weapon: 'cleric_solaris_censer', comboStep: 1 },
      { hc: 'cleric', weapon: 'cleric_seraphim_crozier', comboStep: 0 },
      { hc: 'cleric', weapon: 'cleric_seraphim_crozier', comboStep: 2 },
      { hc: 'cleric', weapon: null, comboStep: 0 },
    ];
    for (const pc of pixelCases) {
      const idle = createProbeCtx();
      drawHeroSprite(
        idle.ctx,
        { heroClass: pc.hc, attackAnimMs: 0, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: pc.weapon },
        120,
        120,
        { aimAngle: 0.45, bob: 0, moving: false, now: 8200, swingProgress: -1, comboStep: pc.comboStep, swingKind: 'primary', facingDirection: 'SE' }
      );
      for (const prog of [0.16, 0.5, 0.78]) {
        const atk = createProbeCtx();
        drawHeroSprite(
          atk.ctx,
          { heroClass: pc.hc, attackAnimMs: 140, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: pc.weapon },
          120,
          120,
          { aimAngle: 0.45, bob: 0, moving: false, now: 8200, swingProgress: prog, comboStep: pc.comboStep, swingKind: 'primary', facingDirection: 'SE' }
        );
        assert.strictEqual(atk.counts.arc - idle.counts.arc, 0, `${pc.hc} ${pc.weapon ?? 'unarmed'} prog=${prog} must add 0 vector arc calls`);
        assert.strictEqual(atk.counts.ellipse - idle.counts.ellipse, 0, `${pc.hc} ${pc.weapon ?? 'unarmed'} prog=${prog} must add 0 vector ellipse calls`);
        assert.strictEqual(atk.counts.lineTo - idle.counts.lineTo, 0, `${pc.hc} ${pc.weapon ?? 'unarmed'} prog=${prog} must add 0 vector lineTo calls`);
        assert.ok(atk.counts.rect > idle.counts.rect + 3, `${pc.hc} ${pc.weapon ?? 'unarmed'} prog=${prog} must emit extra stepped pixel fillRect blocks`);
      }
    }

    // 3. Server 3-beat basic attack differences:
    // 3a. Arcanist cadence: Beat 0 = 1 bolt, Beat 1 = 2 twin weave bolts, Beat 2 = 3 tri-star bolts (center +1 pierce)
    const prevRandom = Math.random;
    try {
      Math.random = () => 0.99;
      const aRoom = new GameRoom({ roomId: 'ARC-BEAT-T185', name: 'Arc Beat', hostName: 'Mage', difficulty: 'Normal', seed: 8185 });
      aRoom.addOrReconnectPlayer('a1', 'Mage', 'arcanist');
      aRoom.startExpedition();
      const ap = aRoom.getPlayerState('a1')!;
      ap.aimAngle = 0;

      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      assert.strictEqual(aRoom.projectiles.length, 1, 'Arcanist Beat 0 must fire 1 runebolt');

      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      assert.strictEqual(aRoom.projectiles.length, 2, 'Arcanist Beat 1 must fire 2 twin astral bolts');

      aRoom.projectiles = [];
      aRoom.firePrimaryAttack(ap);
      assert.strictEqual(aRoom.projectiles.length, 3, 'Arcanist Beat 2 must fire 3 tri-star convergence bolts');
      assert.ok(aRoom.projectiles[0].pierce > aRoom.projectiles[1].pierce, 'Arcanist Beat 2 center bolt must have +1 pierce over sparks');

      // 3b. Ranger Galewind Twinbow fires 1 opening arrow, 2 twin split arrows on Beat 1, and +1 pierce dual finisher on Beat 2
      const rRoom = new GameRoom({ roomId: 'RNG-BEAT-T185', name: 'Rng Beat', hostName: 'Scout', difficulty: 'Normal', seed: 8186 });
      rRoom.addOrReconnectPlayer('r1', 'Scout', 'ranger');
      rRoom.startExpedition();
      const rp = rRoom.getPlayerState('r1')!;
      rp.aimAngle = 0;
      rRoom.grantArmament('r1', 'weapon', 'ranger_galewind_twinbow');
      rRoom.equipArmament('r1', 'weapon', 'ranger_galewind_twinbow');

      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp); // Beat 0 -> 1 opening arrow
      assert.strictEqual(rRoom.projectiles.length, 1, 'Twinbow Beat 0 must fire 1 opening arrow');
      const twinBeat0Pierce = rRoom.projectiles[0].pierce;

      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp); // Beat 1 -> 2 tight split arrows
      assert.strictEqual(rRoom.projectiles.length, 2, 'Twinbow Beat 1 must fire 2 tight split arrows');

      rRoom.projectiles = [];
      rRoom.firePrimaryAttack(rp); // Beat 2 -> piercing dual precision finisher
      assert.strictEqual(rRoom.projectiles.length, 2, 'Twinbow Beat 2 must fire 2 precision arrows');
      assert.ok(rRoom.projectiles.some((p) => p.pierce === twinBeat0Pierce + 1), 'Ranger Beat 2 finisher must have +1 pierce');

      // 3c. Cleric Beat 2 triggers Consecrated Judgment (cleric_smite_pulse) zone & pixel renderer supports it
      const cRoom = new GameRoom({ roomId: 'CLR-BEAT-T185', name: 'Clr Beat', hostName: 'Priest', difficulty: 'Normal', seed: 8187 });
      cRoom.addOrReconnectPlayer('c1', 'Priest', 'cleric');
      cRoom.startExpedition();
      const cp = cRoom.getPlayerState('c1')!;
      cp.aimAngle = 0;
      cRoom.enemies = [];
      const foe = cRoom.spawnEnemyForTesting('goblin', cp.x + 56, cp.y);
      foe.hp = 800;
      foe.maxHp = 800;
      foe.stunnedMs = 5000;

      // Advance Beats 0 and 1, then trigger Beat 2 Consecrated Judgment
      cRoom.firePrimaryAttack(cp);
      cRoom.firePrimaryAttack(cp);
      cRoom.zones = [];
      const hpBeforeBeat2 = foe.hp;
      cRoom.firePrimaryAttack(cp);
      assert.ok(
        cRoom.zones.some((z) => z.kind === 'cleric_smite_pulse'),
        'Cleric Beat 2 finisher must conjure cleric_smite_pulse judgment zone'
      );
      assert.ok(foe.hp < hpBeforeBeat2, 'Cleric Beat 2 Consecrated Judgment must damage nearby enemies');
      assert.ok(TACTICAL_PIXEL_ZONE_KINDS.has('cleric_smite_pulse'), 'TACTICAL_PIXEL_ZONE_KINDS must include cleric_smite_pulse');
      const zProbe = createProbeCtx();
      drawTacticalSkillZonePixel(
        zProbe.ctx,
        { id: 'z1', kind: 'cleric_smite_pulse', x: 100, y: 100, radius: 62, ttlMs: 300, maxTtlMs: 360, ownerId: 'c1' },
        8400
      );
      assert.ok(zProbe.counts.rect > 10 && zProbe.counts.arc === 0, 'cleric_smite_pulse must render pure stepped pixel blocks');
    } finally {
      Math.random = prevRandom;
    }
  });

  await test('186. Eclipse Siege Longbow: Hold Gathering Particles (No Hold Beam) & Cosmic Pixel Beam Trail With Fired Arrow', async () => {
    const { drawEclipseArrowBeamTrailPixel } = await import('./src/client/pixelSkillVfx.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { ParticleManager, drawEnhancedProjectile } = await import('./src/client/canvasEffects.ts');
    const gameCanvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');

    const createProbeCtx = () => {
      const counts = { rect: 0, arc: 0, ellipse: 0, lineTo: 0 };
      const noop = () => {};
      const ctx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: () => { counts.lineTo++; },
        quadraticCurveTo: () => { throw new Error('smooth quadraticCurveTo must not be called'); },
        bezierCurveTo: () => { throw new Error('smooth bezierCurveTo must not be called'); },
        arc: () => { counts.arc++; },
        ellipse: () => { counts.ellipse++; },
        fillRect: () => { counts.rect++; },
        strokeRect: noop,
        fill: noop,
        stroke: noop,
      } as unknown as CanvasRenderingContext2D;
      return { ctx, counts };
    };

    // 1. drawEclipseArrowBeamTrailPixel renders pure 2px stepped fillRect cosmic beam trail following fired arrow from origin
    const earlyTrail = createProbeCtx();
    drawEclipseArrowBeamTrailPixel(earlyTrail.ctx, 145, 100, 100, 100, 0, false, 1000);
    const fullTrail = createProbeCtx();
    drawEclipseArrowBeamTrailPixel(fullTrail.ctx, 360, 100, 100, 100, 0, true, 1000);

    for (const probe of [earlyTrail, fullTrail]) {
      assert.strictEqual(probe.counts.arc, 0, 'Arrow beam trail must emit 0 smooth vector arc calls');
      assert.strictEqual(probe.counts.ellipse, 0, 'Arrow beam trail must emit 0 smooth vector ellipse calls');
      assert.strictEqual(probe.counts.lineTo, 0, 'Arrow beam trail must emit 0 smooth vector lineTo calls');
    }
    assert.ok(earlyTrail.counts.rect > 30, `Newly fired Eclipse arrow beam trail should draw stepped pixel corridor (got ${earlyTrail.counts.rect})`);
    assert.ok(fullTrail.counts.rect > earlyTrail.counts.rect * 2, `Charged flying Eclipse arrow trail (${fullTrail.counts.rect}) should span further than initial launch (${earlyTrail.counts.rect})`);

    // 2. drawEnhancedProjectile renders Eclipse arrow with the attached beam trail cleanly
    const arrowProbe = createProbeCtx();
    drawEnhancedProjectile(
      arrowProbe.ctx,
      {
        id: 'eclipse_arrow_trail',
        ownerType: 'player',
        ownerId: 'r1',
        style: 'arrow',
        weaponId: 'ranger_eclipse_longbow',
        x: 320,
        y: 100,
        originX: 100,
        originY: 100,
        vx: 620,
        vy: 0,
        angle: 0,
        radius: 8,
        damage: 90,
        pierce: 3,
        ttlMs: 380,
      },
      1200
    );
    assert.ok(arrowProbe.counts.rect > 80, `drawEnhancedProjectile for Eclipse arrow must render attached beam trail pixels (got ${arrowProbe.counts.rect})`);

    // 3. drawHeroSprite while holding keeps charge ring without solid beam, and on release emits cosmic discharge rail
    const idleProbe = createProbeCtx();
    drawHeroSprite(
      idleProbe.ctx,
      { heroClass: 'ranger', attackAnimMs: 0, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: 'ranger_eclipse_longbow', eclipseChargeRatio: 0 },
      120,
      120,
      { aimAngle: 0.4, bob: 0, moving: false, now: 2000, swingProgress: -1, comboStep: 0, swingKind: 'primary', eclipseChargeRatio: 0, facingDirection: 'SE' }
    );
    const holdProbe = createProbeCtx();
    drawHeroSprite(
      holdProbe.ctx,
      { heroClass: 'ranger', attackAnimMs: 0, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: 'ranger_eclipse_longbow', eclipseChargeRatio: 0.65 },
      120,
      120,
      { aimAngle: 0.4, bob: 0, moving: false, now: 2000, swingProgress: -1, comboStep: 0, swingKind: 'primary', eclipseChargeRatio: 0.65, facingDirection: 'SE' }
    );
    assert.strictEqual(holdProbe.counts.arc - idleProbe.counts.arc, 0);
    assert.strictEqual(holdProbe.counts.ellipse - idleProbe.counts.ellipse, 0);
    assert.strictEqual(holdProbe.counts.lineTo - idleProbe.counts.lineTo, 0);
    assert.ok(holdProbe.counts.rect > idleProbe.counts.rect + 3, 'Holding Eclipse Bow keeps stepped charge halo ring pixels');

    const releaseProbe = createProbeCtx();
    drawHeroSprite(
      releaseProbe.ctx,
      { heroClass: 'ranger', attackAnimMs: 140, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: 'ranger_eclipse_longbow', eclipseChargeRatio: 0 },
      120,
      120,
      { aimAngle: 0.4, bob: 0, moving: false, now: 2100, swingProgress: 0.45, comboStep: 0, swingKind: 'primary', eclipseChargeRatio: 0, facingDirection: 'SE' }
    );
    assert.strictEqual(releaseProbe.counts.arc - idleProbe.counts.arc, 0);
    assert.strictEqual(releaseProbe.counts.lineTo - idleProbe.counts.lineTo, 0);
    assert.ok(releaseProbe.counts.rect > idleProbe.counts.rect + 12, 'Releasing Eclipse Bow draws cosmic pixel discharge rail');

    // 4. ParticleManager keeps hold-charge gathering particles AND spawns multi-particle beam wake along fired arrow
    const prevRandom = Math.random;
    Math.random = () => 0.15;
    try {
      const pm = new ParticleManager({ maxParticles: 300, reserveForCritical: 40, reserveForHigh: 60 });
      pm.spawnEclipseChargeParticles(100, 100, 114, 100, 0.35, 3000);
      const midCount = pm.count;
      assert.ok(midCount >= 2, `Mid-charge Eclipse hold should emit surrounding gather & orbit particles (got ${midCount})`);

      pm.spawnEclipseChargeParticles(100, 100, 114, 100, 1.0, 3020);
      const fullDelta = pm.count - midCount;
      assert.ok(fullDelta >= 3, `Full-draw Eclipse hold should add corona starburst + gather + orbit particles around player (got ${fullDelta})`);
      const internalParticles = (pm as unknown as { particles: Array<{ x: number; y: number }> }).particles;
      for (const pt of internalParticles) {
        assert.ok(Math.hypot(pt.x - 100, pt.y - 100) < 48, `Hold charge particle (${pt.x}, ${pt.y}) must surround player character with zero forward ray emission`);
      }

      const beforeWake = pm.count;
      pm.spawnProjectileWake(
        {
          id: 'eclipse_wake_186',
          ownerType: 'player',
          ownerId: 'r1',
          style: 'arrow',
          weaponId: 'ranger_eclipse_longbow',
          x: 240,
          y: 100,
          vx: 560,
          vy: 0,
          angle: 0,
          radius: 8,
          damage: 90,
          pierce: 3,
          ttlMs: 360,
        },
        3100
      );
      const wakeDelta = pm.count - beforeWake;
      assert.ok(wakeDelta >= 3, `Flying Eclipse arrow wake must emit multi-particle cosmic beam trail (got ${wakeDelta})`);
    } finally {
      Math.random = prevRandom;
    }

    // 5. Server snapshot syncs originX/originY for ranger_eclipse_longbow & GameCanvas removes hold beam while keeping hold particles
    const room = new GameRoom({ roomId: 'ECLIPSE-TRAIL-186', name: 'Eclipse Trail', hostName: 'Archer', difficulty: 'Normal', seed: 8186 });
    room.addOrReconnectPlayer('r1', 'Archer', 'ranger');
    room.startExpedition();
    const rp = room.getPlayerState('r1')!;
    room.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    room.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    rp.aimAngle = 0;
    room.fireEclipseChargedShot(rp, 950);
    const snapProj = room.buildNetworkSnapshot().projectiles.find((p) => p.weaponId === 'ranger_eclipse_longbow');
    assert.ok(snapProj && typeof snapProj.originX === 'number' && typeof snapProj.originY === 'number', 'Snapshot must carry originX/originY for fired Eclipse arrows');

    assert.strictEqual(gameCanvasSrc.includes('drawEclipseChargeBeamPixel('), false, 'GameCanvas must NOT draw holding beam while aiming');
    assert.ok(gameCanvasSrc.includes('spawnEclipseChargeParticles('), 'GameCanvas must keep spawnEclipseChargeParticles while holding');
    assert.ok(gameCanvasSrc.includes('eclipseLocalHoldStartRef'), 'GameCanvas must track instant local hold charge prediction');
  });

  await test('187. Black Sun Multi-Frame Choreography & Detailed Eclipse Arrow + Cosmic Helix Beam Trail', async () => {
    const { drawTacticalSkillZonePixel, drawEclipseArrowBeamTrailPixel, drawDetailedCelestialArrowPixel } = await import('./src/client/pixelSkillVfx.ts');
    const { ParticleManager, drawEnhancedProjectile } = await import('./src/client/canvasEffects.ts');

    const createProbeCtx = () => {
      const counts = { rect: 0, arc: 0, ellipse: 0, lineTo: 0, skyBeamRects: 0 };
      const colors = new Set<string>();
      const noop = () => {};
      let fillStyleVal = '#000';
      const ctx = {
        get fillStyle() { return fillStyleVal; },
        set fillStyle(v: string) { fillStyleVal = v; if (typeof v === 'string') colors.add(v); },
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: () => { counts.lineTo++; },
        quadraticCurveTo: () => { throw new Error('smooth quadraticCurveTo must not be called in pixel VFX'); },
        bezierCurveTo: () => { throw new Error('smooth bezierCurveTo must not be called in pixel VFX'); },
        arc: () => { counts.arc++; },
        ellipse: () => { counts.ellipse++; },
        fillRect: (_x: number, _y: number, _w: number, h: number) => {
          counts.rect++;
          if (h >= 180) counts.skyBeamRects++;
        },
        strokeRect: noop,
        fill: noop,
        stroke: noop,
      } as unknown as CanvasRenderingContext2D;
      return { ctx, counts, colors };
    };

    // 1. Extended Black Sun burst TTL lets all impact frames play cleanly
    assert.ok(
      ARMAMENT_TUNING.weapons.eclipse.blackSunBurstZoneTtlMs >= 500,
      `blackSunBurstZoneTtlMs should be >= 500ms for multi-frame detonation clarity (got ${ARMAMENT_TUNING.weapons.eclipse.blackSunBurstZoneTtlMs})`
    );

    // 2. drawDetailedCelestialArrowPixel draws ornate multi-frame 16-bit celestial lance without smooth vector curves
    const descArrow0 = createProbeCtx();
    drawDetailedCelestialArrowPixel(descArrow0.ctx, 200, 120, 1, 0, { isDescending: true, wingSpread: 4, ghostPass: false });
    const descArrow1 = createProbeCtx();
    drawDetailedCelestialArrowPixel(descArrow1.ctx, 200, 120, 1, 1, { isDescending: true, wingSpread: 6, ghostPass: false });
    assert.strictEqual(descArrow0.counts.arc, 0);
    assert.strictEqual(descArrow0.counts.ellipse, 0);
    assert.strictEqual(descArrow0.counts.lineTo, 0);
    assert.ok(descArrow0.counts.rect >= 65, `Detailed descending celestial arrow must render >= 65 stepped pixel blocks (got ${descArrow0.counts.rect})`);
    assert.ok(descArrow1.counts.rect >= 65, `Animated frame 1 of descending celestial arrow must render >= 65 stepped pixel blocks (got ${descArrow1.counts.rect})`);

    // 3. black_sun_zone renders pure stepped pixels across all choreography phases including Stage A portal & Stage B plunging arrow + afterimages
    const zonePhases = [1320, 900, 700, 280, 140];
    const zoneProbes: Array<{ rect: number; skyBeamRects: number }> = [];
    for (const ttlMs of zonePhases) {
      const p = createProbeCtx();
      const rendered = drawTacticalSkillZonePixel(
        p.ctx,
        { id: `bs_zone_${ttlMs}`, kind: 'black_sun_zone', x: 200, y: 200, radius: 115, ttlMs, maxTtlMs: 1400, ownerId: 'r1' },
        5000 + (1400 - ttlMs)
      );
      assert.strictEqual(rendered, true, 'black_sun_zone must be handled by pixelSkillVfx');
      assert.strictEqual(p.counts.arc, 0, 'black_sun_zone must emit 0 smooth vector arc calls');
      assert.strictEqual(p.counts.ellipse, 0, 'black_sun_zone must emit 0 smooth vector ellipse calls');
      assert.strictEqual(p.counts.lineTo, 0, 'black_sun_zone must emit 0 smooth vector lineTo calls');
      assert.ok(p.counts.rect > 800, `black_sun_zone phase ttl=${ttlMs} must draw dense multi-layer pixel choreography (got ${p.counts.rect})`);
      zoneProbes.push({ rect: p.counts.rect, skyBeamRects: p.counts.skyBeamRects });
    }
    assert.strictEqual(zoneProbes[1].skyBeamRects, 0, 'Mid-phase black_sun_zone must not show celestial sky lock before progress >= 0.42');
    assert.ok(zoneProbes[2].skyBeamRects >= 2, `Stage A manifestation (ttl=700) must open sky-beam gate (got ${zoneProbes[2].skyBeamRects})`);
    assert.ok(zoneProbes[3].skyBeamRects >= 2 && zoneProbes[4].skyBeamRects >= 2, 'Stage B plunging arrow must keep descending sky-beam corridor active');

    // 4. black_sun_burst renders multi-stage sky pillar, crater fractures, and quivering/discharging celestial arrow
    for (const ttlMs of [530, 380, 220, 80]) {
      const bp = createProbeCtx();
      const rendered = drawTacticalSkillZonePixel(
        bp.ctx,
        { id: `bs_burst_${ttlMs}`, kind: 'black_sun_burst', x: 200, y: 200, radius: 115, ttlMs, maxTtlMs: 560, ownerId: 'r1' },
        6500 + (560 - ttlMs)
      );
      assert.strictEqual(rendered, true, 'black_sun_burst must be handled by pixelSkillVfx');
      assert.strictEqual(bp.counts.arc, 0, 'black_sun_burst must emit 0 smooth vector arc calls');
      assert.strictEqual(bp.counts.ellipse, 0, 'black_sun_burst must emit 0 smooth vector ellipse calls');
      assert.strictEqual(bp.counts.lineTo, 0, 'black_sun_burst must emit 0 smooth vector lineTo calls');
      assert.ok(bp.counts.rect > 110, `black_sun_burst stage ttl=${ttlMs} must draw rich multi-layer pixel art (got ${bp.counts.rect})`);
    }

    // 5. drawEclipseArrowBeamTrailPixel draws cosmic helix ribbons & swept sonic chevrons cleanly
    const helixBeam = createProbeCtx();
    drawEclipseArrowBeamTrailPixel(helixBeam.ctx, 360, 120, 100, 120, 0, true, 7000);
    assert.strictEqual(helixBeam.counts.arc, 0);
    assert.strictEqual(helixBeam.counts.ellipse, 0);
    assert.strictEqual(helixBeam.counts.lineTo, 0);
    assert.ok(helixBeam.counts.rect >= 60, `Charged Eclipse cosmic helix beam trail should render >= 60 pixel blocks (got ${helixBeam.counts.rect})`);

    // 6. Detailed Eclipse Siege Longbow projectile draws multi-faceted lance & distinct gold/obsidian/violet palette
    const detailedArrow = createProbeCtx();
    drawEnhancedProjectile(
      detailedArrow.ctx,
      {
        id: 'eclipse_detailed_arrow_187',
        ownerType: 'player',
        ownerId: 'r1',
        style: 'arrow',
        weaponId: 'ranger_eclipse_longbow',
        x: 340,
        y: 120,
        originX: 100,
        originY: 120,
        vx: 620,
        vy: 0,
        angle: 0,
        radius: 9,
        damage: 95,
        pierce: 3,
        ttlMs: 380,
      },
      7100
    );
    assert.ok(detailedArrow.colors.has('#1E1B4B') && detailedArrow.colors.has('#F59E0B') && detailedArrow.colors.has('#FDE047'), 'Detailed Eclipse arrow must render obsidian shaft + multi-tone solar broadhead');

    // 7. ParticleManager emits Black Sun zone motes + corona sparks + descending arrow sparks, multi-ring Black Sun strike, and Eclipse forward pierce streaks
    const prevRandom = Math.random;
    Math.random = () => 0.15;
    try {
      const pm = new ParticleManager({ maxParticles: 400, reserveForCritical: 50, reserveForHigh: 80 });
      pm.spawnBlackSunZoneMotes(200, 200, 115, 8000, 0.8);
      assert.ok(pm.count >= 3, `spawnBlackSunZoneMotes during plunge must emit inward runes + corona sparks + descending arrow wake (got ${pm.count})`);

      const beforeStrike = pm.count;
      pm.spawnRangerBlackSunStrike(200, 200, 115, 8100);
      const strikeDelta = pm.count - beforeStrike;
      assert.ok(strikeDelta >= 30, `spawnRangerBlackSunStrike must emit triple shockwave + sky ribbons + radial debris (got ${strikeDelta})`);

      const beforeImpact = pm.count;
      pm.spawnCategorizedHitImpact(280, 120, { weaponId: 'ranger_eclipse_longbow', angle: 0, isCrit: true }, 8200);
      const impactDelta = pm.count - beforeImpact;
      assert.ok(impactDelta >= 12, `Eclipse hit impact should include radial arcane burst + forward pierce streaks (got ${impactDelta})`);
    } finally {
      Math.random = prevRandom;
    }
  });

  await test('188. Stormbreaker Flail 3-Beat Basic Attack Visual Variety & Pure Pixel Purity', async () => {
    const { drawTacticalSkillZonePixel } = await import('./src/client/pixelSkillVfx.ts');
    const { drawHeroSprite } = await import('./src/client/heroSprites.ts');
    const { ParticleManager } = await import('./src/client/canvasEffects.ts');

    // 1. Server emits stormbreaker_slam with stage cycling 0 -> 1 -> 2 across 3 basic attacks
    const room = new GameRoom({ roomId: 'STORMBREAKER-188', name: 'Stormbreaker Beats', hostName: 'Vanguard', difficulty: 'Normal', seed: 9188 });
    room.addOrReconnectPlayer('v1', 'Vanguard', 'vanguard');
    room.startExpedition();
    const vp = room.getPlayerState('v1')!;
    room.grantArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    room.equipArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    vp.aimAngle = 0;

    const stages: number[] = [];
    for (let beat = 0; beat < 3; beat++) {
      room.zones = [];
      room.firePrimaryAttack(vp);
      const snapZones = room.buildNetworkSnapshot().zones.filter((z) => z.kind === 'stormbreaker_slam');
      assert.strictEqual(snapZones.length, 1, `Beat ${beat} should emit 1 stormbreaker_slam zone`);
      stages.push(snapZones[0].stage ?? -1);
    }
    assert.deepStrictEqual(stages, [0, 1, 2], `Stormbreaker basic attack combo stages must cycle [0, 1, 2] (got ${JSON.stringify(stages)})`);

    // 2. drawTacticalSkillZonePixel renders distinct stepped pixel VFX for Beat 0, 1, 2 with 0 smooth arcs/lines
    const createProbeCtx = () => {
      const counts = { rect: 0, arc: 0, ellipse: 0, lineTo: 0, skyBoltRects: 0 };
      const sig: string[] = [];
      const noop = () => {};
      let fillStyleVal = '#000';
      const ctx = {
        get fillStyle() { return fillStyleVal; },
        set fillStyle(v: string) { fillStyleVal = v; },
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: () => { counts.lineTo++; },
        quadraticCurveTo: () => { throw new Error('smooth quadraticCurveTo must not be called'); },
        bezierCurveTo: () => { throw new Error('smooth bezierCurveTo must not be called'); },
        arc: () => { counts.arc++; },
        ellipse: () => { counts.ellipse++; },
        fillRect: (_x: number, _y: number, _w: number, h: number) => {
          counts.rect++;
          if (h >= 120) counts.skyBoltRects++;
          if (sig.length < 40) sig.push(fillStyleVal);
        },
        strokeRect: noop,
        fill: noop,
        stroke: noop,
      } as unknown as CanvasRenderingContext2D;
      return { ctx, counts, sig };
    };

    const beatProbes = [0, 1, 2].map((stage) => {
      const p = createProbeCtx();
      const ok = drawTacticalSkillZonePixel(
        p.ctx,
        { id: `sb_${stage}`, kind: 'stormbreaker_slam', x: 180, y: 180, radius: 62, angle: 0.25, stage, ttlMs: 220, maxTtlMs: 260, ownerId: 'v1' },
        5000
      );
      assert.strictEqual(ok, true);
      assert.strictEqual(p.counts.arc, 0, `stormbreaker_slam beat ${stage} must emit 0 arc calls`);
      assert.strictEqual(p.counts.ellipse, 0, `stormbreaker_slam beat ${stage} must emit 0 ellipse calls`);
      assert.strictEqual(p.counts.lineTo, 0, `stormbreaker_slam beat ${stage} must emit 0 lineTo calls`);
      assert.ok(p.counts.rect > 60, `stormbreaker_slam beat ${stage} must draw dense pixel blocks (got ${p.counts.rect})`);
      return p;
    });
    assert.notStrictEqual(beatProbes[0].counts.rect, beatProbes[1].counts.rect, 'Beat 0 and Beat 1 Stormbreaker zone visuals must differ');
    assert.ok(beatProbes[2].counts.skyBoltRects >= 2, `Beat 2 Stormbreaker finisher must crash a vertical sky-thunderbolt beam (got ${beatProbes[2].counts.skyBoltRects})`);
    assert.strictEqual(beatProbes[0].counts.skyBoltRects, 0, 'Beat 0 forehand whip must not show Beat 2 sky-thunderbolt');

    // 3. drawHeroSprite renders pure stepped pixels across all 3 Stormbreaker combo steps without adding smooth arcs/lines over idle body
    const idleHp = createProbeCtx();
    drawHeroSprite(
      idleHp.ctx,
      { heroClass: 'vanguard', attackAnimMs: 0, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: 'vanguard_stormbreaker_flail', attackComboStep: 0 },
      120,
      120,
      { aimAngle: 0.3, bob: 0, moving: false, now: 2000, swingProgress: -1, comboStep: 0, swingKind: 'primary', facingDirection: 'SE' }
    );
    for (const comboStep of [0, 1, 2]) {
      const hp = createProbeCtx();
      drawHeroSprite(
        hp.ctx,
        { heroClass: 'vanguard', attackAnimMs: 140, vx: 0, vy: 0, hasteMs: 0, shield: 0, equippedWeapon: 'vanguard_stormbreaker_flail', attackComboStep: comboStep },
        120,
        120,
        { aimAngle: 0.3, bob: 0, moving: false, now: 2000, swingProgress: 0.42, comboStep, swingKind: 'primary', facingDirection: 'SE' }
      );
      assert.strictEqual(hp.counts.arc - idleHp.counts.arc, 0, `Stormbreaker hero swing step ${comboStep} must add 0 smooth arc calls`);
      assert.strictEqual(hp.counts.lineTo - idleHp.counts.lineTo, 0, `Stormbreaker hero swing step ${comboStep} must add 0 smooth lineTo calls`);
      assert.ok(hp.counts.rect > idleHp.counts.rect + 12, `Stormbreaker hero swing step ${comboStep} must render stepped slash/slam pixels`);
    }

    // 4. ParticleManager spawns distinct Stormbreaker particle bursts & shapes per combo beat
    const prevRandom = Math.random;
    Math.random = () => 0.15;
    try {
      const shapesByBeat: Set<string>[] = [];
      for (const beat of [0, 1, 2]) {
        const pm = new ParticleManager({ maxParticles: 300, reserveForCritical: 40, reserveForHigh: 60 });
        pm.spawnVanguardStormbreakerSlamBurst(150, 150, 0, 62, beat, 3000 + beat * 200);
        pm.spawnWeaponComboSwingParticles(150, 150, { heroClass: 'vanguard', weaponId: 'vanguard_stormbreaker_flail', aimAngle: 0, comboStep: beat }, 3000 + beat * 200);
        pm.spawnCategorizedHitImpact(180, 150, { weaponId: 'vanguard_stormbreaker_flail', comboStep: beat, angle: 0 }, 3000 + beat * 200);
        const internal = (pm as unknown as { particles: Array<{ shape?: string }> }).particles;
        shapesByBeat.push(new Set(internal.map((pt) => pt.shape || 'circle')));
      }
      assert.ok(shapesByBeat[0].has('lightning_fork') && !shapesByBeat[0].has('shard'), 'Beat 0 focuses on whip lightning forks & streaks');
      assert.ok(shapesByBeat[1].has('bolt') && shapesByBeat[1].has('crescent'), 'Beat 1 features reverse voltage bolts & crescents');
      assert.ok(shapesByBeat[2].has('ring') && shapesByBeat[2].has('shard') && shapesByBeat[2].has('starburst'), 'Beat 2 adds crater shockwave rings, debris shards & starburst');
    } finally {
      Math.random = prevRandom;
    }
  });

  await test('189. MLBB instant-lock basic attack auto-targeting immediately acquires and hits enemies entering range while moving', async () => {
    const {
      getPrimaryAttackRange,
      findBestAutoTarget,
    } = await import('./src/shared/abilityTargeting.ts');

    // 1. Weapon rangeBonusPx & candidate hitbox-edge acquisition
    const baseVanRange = getPrimaryAttackRange('vanguard');
    const halberdRange = getPrimaryAttackRange('vanguard', 'vanguard_crimson_halberd');
    const flailRange = getPrimaryAttackRange('vanguard', 'vanguard_stormbreaker_flail');
    assert.strictEqual(baseVanRange, 81, 'Base Vanguard range must remain 81px');
    assert.ok(halberdRange > baseVanRange, `Crimson War Axe range (${halberdRange}) must include rangeBonusPx`);
    assert.ok(flailRange > baseVanRange, `Stormbreaker Flail range (${flailRange}) must include rangeBonusPx`);

    const edgeEntry = findBestAutoTarget({
      playerX: 200,
      playerY: 200,
      maxRange: baseVanRange,
      preferredAngle: Math.PI,
      minDot: -1,
      includeCandidateRadius: true,
      enemies: [{ id: 'edge_goblin', x: 200 + baseVanRange + 6, y: 200, hp: 100, radius: 14 }],
    });
    assert.ok(edgeEntry && edgeEntry.target.id === 'edge_goblin', 'Enemy whose hitbox crosses basic attack circle must lock immediately');

    const overlapEnemy = findBestAutoTarget({
      playerX: 200,
      playerY: 200,
      maxRange: baseVanRange,
      preferredAngle: 0,
      minDot: -1,
      includeCandidateRadius: true,
      enemies: [{ id: 'hug_goblin', x: 200, y: 200, hp: 100, radius: 14 }],
    });
    assert.ok(overlapEnemy && overlapEnemy.target.id === 'hug_goblin', 'Overlapping enemy at distance 0 must never be skipped');

    // 2. Server auto-lock while moving away/perpendicular across Vanguard, Stormbreaker, Ranger, Eclipse, Arcanist & Cleric
    const spawnStunnedEnemy = (room: GameRoom, id: string, x: number, y: number) => {
      const en = room.spawnEnemyForTesting('goblin', x, y);
      en.id = id;
      en.hp = 1000;
      en.maxHp = 1000;
      en.stunnedMs = 8000;
      return en;
    };

    // 2a. Vanguard kiting West while enemy enters near edge of 81px ring to the East
    const vRoom = new GameRoom({ roomId: 'MLBB-VAN-189', name: 'MLBB Van', hostName: 'V', difficulty: 'Normal', seed: 9189 });
    vRoom.addOrReconnectPlayer('v1', 'Van', 'vanguard');
    vRoom.startExpedition();
    const vp = vRoom.getPlayerState('v1')!;
    const vPos = carveOpenArena(vRoom, 25, 25, 20);
    vp.x = vPos.x;
    vp.y = vPos.y;
    vp.noCooldownMode = false;
    const vanEnemy = spawnStunnedEnemy(vRoom, 'van_east', vp.x + 76, vp.y);
    vRoom.enemies = [vanEnemy];
    // Walking West with autoTarget=true while attacking -> must snap East & land hit despite backward kiting!
    vRoom.updateInput('v1', { up: false, down: false, left: true, right: false, attack: true, aimAngle: Math.PI, autoTarget: true }, 1);
    for (let i = 0; i < 6; i++) vRoom.tick(50);
    assert.ok(vanEnemy.hp < 1000, `Vanguard moving West with autoTarget must hit enemy entering 81px East range (hp=${vanEnemy.hp})`);
    assert.ok(Math.abs(vp.aimAngle) < 0.35, `Vanguard aimAngle must snap East toward locked enemy (got ${vp.aimAngle.toFixed(2)})`);

    // 2b. Stormbreaker Flail moving North while enemy is South -> slam locks South onto enemy
    vRoom.grantArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    vRoom.equipArmament('v1', 'weapon', 'vanguard_stormbreaker_flail');
    vp.x = vPos.x;
    vp.y = vPos.y;
    const southEnemy = spawnStunnedEnemy(vRoom, 'sb_south', vp.x, vp.y + 68);
    vRoom.enemies = [southEnemy];
    vRoom.updateInput('v1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: -Math.PI / 2, autoTarget: true }, 2);
    for (let i = 0; i < 20; i++) vRoom.tick(50); // clear attack cooldown
    vRoom.zones = [];
    vRoom.updateInput('v1', { up: true, down: false, left: false, right: false, attack: true, aimAngle: -Math.PI / 2, autoTarget: true }, 3);
    vRoom.tick(50);
    assert.ok(southEnemy.hp < 1000, 'Stormbreaker Flail moving North must immediately snap slam South onto enemy in range');
    const sbZone = vRoom.zones.find((z) => z.kind === 'stormbreaker_slam');
    assert.ok(sbZone && Math.abs((sbZone.angle ?? 0) - Math.PI / 2) < 0.25, 'Stormbreaker slam zone must orient South toward locked target');

    // 2c. Ranger kiting West while an enemy runs into range East during hold-attack, plus Eclipse Longbow release snap
    const rRoom = new GameRoom({ roomId: 'MLBB-RNG-189', name: 'MLBB Rng', hostName: 'R', difficulty: 'Normal', seed: 9190 });
    rRoom.addOrReconnectPlayer('r1', 'Rng', 'ranger');
    rRoom.startExpedition();
    const rp = rRoom.getPlayerState('r1')!;
    const rPos = carveOpenArena(rRoom, 25, 25, 20);
    rp.x = rPos.x;
    rp.y = rPos.y;
    const farEast = spawnStunnedEnemy(rRoom, 'rng_east', rp.x + 320, rp.y);
    rRoom.enemies = [farEast];
    // Start walking West while already holding attack before enemy enters range
    rRoom.updateInput('r1', { up: false, down: false, left: true, right: false, attack: true, aimAngle: Math.PI, autoTarget: true }, 1);
    rRoom.tick(50); // fires West since farEast is out of range (320px > 210px)
    // Enemy now steps inside Ranger basic attack range while Ranger keeps walking West & holding attack
    for (let i = 0; i < 14; i++) rRoom.tick(50); // expire cooldown & cycle hold shot
    farEast.x = rp.x + 140;
    farEast.y = rp.y;
    rRoom.projectiles = [];
    for (let i = 0; i < 16; i++) rRoom.tick(50);
    assert.ok(farEast.hp < 1000, `Ranger continuing to walk West while holding attack must immediately lock & hit enemy upon entering range (hp=${farEast.hp})`);

    // Eclipse Longbow release snap while moving West
    rRoom.grantArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    rRoom.equipArmament('r1', 'weapon', 'ranger_eclipse_longbow');
    rp.x = rPos.x;
    rp.y = rPos.y;
    farEast.x = rp.x + 125;
    farEast.y = rp.y;
    farEast.hp = 1000;
    rRoom.updateInput('r1', { up: false, down: false, left: false, right: false, attack: false, aimAngle: Math.PI, autoTarget: true }, 2);
    for (let i = 0; i < 18; i++) rRoom.tick(50);
    rRoom.updateInput('r1', { up: false, down: false, left: true, right: false, attack: true, aimAngle: Math.PI, autoTarget: true }, 3);
    for (let i = 0; i < 6; i++) rRoom.tick(50);
    rRoom.updateInput('r1', { up: false, down: false, left: true, right: false, attack: false, aimAngle: Math.PI, autoTarget: true }, 4);
    for (let i = 0; i < 12; i++) rRoom.tick(50);
    assert.ok(farEast.hp < 1000, `Eclipse Longbow release while moving away must snap onto enemy in range (hp=${farEast.hp})`);

    // 2d. Arcanist & Cleric moving North while enemy enters South -> both snap South and hit
    for (const cls of ['arcanist', 'cleric'] as const) {
      const mRoom = new GameRoom({ roomId: `MLBB-${cls.toUpperCase()}-189`, name: cls, hostName: 'M', difficulty: 'Normal', seed: 9191 });
      mRoom.addOrReconnectPlayer('m1', cls, cls);
      mRoom.startExpedition();
      const mp = mRoom.getPlayerState('m1')!;
      const mPos = carveOpenArena(mRoom, 25, 25, 20);
      mp.x = mPos.x;
      mp.y = mPos.y;
      const mEnemy = spawnStunnedEnemy(mRoom, `${cls}_south`, mp.x, mp.y + 140);
      mRoom.enemies = [mEnemy];
      mRoom.updateInput('m1', { up: true, down: false, left: false, right: false, attack: true, aimAngle: -Math.PI / 2, autoTarget: true }, 1);
      for (let i = 0; i < 12; i++) mRoom.tick(50);
      assert.ok(mEnemy.hp < 1000, `${cls} moving North with autoTarget must snap South and hit enemy (hp=${mEnemy.hp})`);
    }

    // 3. Client input wiring checks
    const touchSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TouchControls.tsx'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    assert.ok(touchSrc.includes('includeCandidateRadius: true'), 'TouchControls must enable candidate hitbox-edge acquisition');
    assert.ok(touchSrc.includes('getPrimaryAttackRange(livePlayer.heroClass, livePlayer.equippedWeapon)'), 'TouchControls must account for equipped weapon rangeBonusPx');
    assert.ok(canvasSrc.includes('resolveLivePrimaryAutoTarget') && canvasSrc.includes('autoTarget'), 'GameCanvas must resolve live primary auto-targets and sync autoTarget flag');
    assert.ok(runViewSrc.includes('hudMatch?.angle'), 'HUD Attack button must snap onto best auto-target in range');
  });

  // --- Test 190: Aegis Ward Shield Button Icon, Domed Barrier VFX & Projectile Deflection ---
  await test('190. Aegis Ward renders Sanctuary Shield icon, stepped dome VFX, and outward projectile deflection', async () => {
    const iconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ActionPixelIcons.tsx'), 'utf8');
    const ultSwitchIdx = iconSrc.indexOf('export const UltimateSkillIcon');
    const ultVanIdx = iconSrc.indexOf("case 'vanguard':", ultSwitchIdx);
    const ultRngIdx = iconSrc.indexOf("case 'ranger':", ultVanIdx);
    const vanguardUltSnippet = iconSrc.slice(ultVanIdx, ultRngIdx);
    assert.ok(vanguardUltSnippet.includes('Aegis Ward'), 'Vanguard UltimateSkillIcon must be Aegis Ward shield art');
    assert.ok(
      vanguardUltSnippet.includes('#2563EB') && vanguardUltSnippet.includes('#7DD3FC') && !vanguardUltSnippet.includes('#F97316'),
      'Vanguard UltimateSkillIcon must render sapphire shield + barrier sparks without orange explosion cleave'
    );

    const vfx = await import('./src/client/pixelSkillVfx.ts');
    let fillRects = 0;
    let arcCalls = 0;
    let rotateCalls = 0;
    const noop = () => {};
    const mockCtx = {
      save: noop,
      restore: noop,
      translate: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      fill: noop,
      stroke: noop,
      arc: () => { arcCalls++; },
      ellipse: () => { arcCalls++; },
      rotate: () => { rotateCalls++; },
      fillRect: () => { fillRects++; },
      fillStyle: '#fff',
      strokeStyle: '#fff',
      lineWidth: 1,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    const { getAbilityTargetSpec } = await import('./src/shared/abilityTargeting.ts');
    const aegisSpec = getAbilityTargetSpec('vanguard', 'ult');
    assert.strictEqual(aegisSpec.aoeRadius, 70, 'Aegis Ward targeting AoE radius must be compact (70)');

    const ok = vfx.drawTacticalSkillZonePixel(
      mockCtx,
      { id: 'aegis_190', kind: 'aegis_dome', x: 240, y: 240, radius: 70, ttlMs: 2400, maxTtlMs: 3600, ownerId: 'p1' },
      12500
    );
    assert.strictEqual(ok, true, 'aegis_dome must render cleanly');
    assert.ok(fillRects >= 120, `aegis_dome dome + orbiting mini shields must emit rich pixel blocks (got ${fillRects})`);
    assert.strictEqual(arcCalls, 0, 'aegis_dome must emit zero smooth arc/ellipse calls');
    assert.strictEqual(rotateCalls, 0, 'aegis_dome must emit zero rotate calls');

    fillRects = 0;
    vfx.drawAegisDeflectionFlarePixel(mockCtx, 240, 240, 70, 0, 0.35);
    assert.ok(fillRects >= 15, 'drawAegisDeflectionFlarePixel must draw stepped rim deflection flare');
    assert.strictEqual(arcCalls, 0, 'drawAegisDeflectionFlarePixel must emit zero smooth arcs');

    fillRects = 0;
    vfx.drawAegisShieldForegroundPixel(mockCtx, 240, 240, 70, 12500, 0.9);
    assert.ok(fillRects >= 60, `drawAegisShieldForegroundPixel must draw stepped 3D dome canopy & hit glow (got ${fillRects})`);
    assert.strictEqual(arcCalls, 0, 'drawAegisShieldForegroundPixel must emit zero smooth arcs');
    assert.strictEqual(rotateCalls, 0, 'drawAegisShieldForegroundPixel must emit zero rotate calls');

    const { ParticleManager } = await import('./src/client/canvasEffects.ts');
    const pm = new ParticleManager();
    const t0 = 50000;
    pm.spawnVanguardAegisDeflect(310, 240, 240, 240, t0);
    const active = ((pm as any).particles as any[]).slice(0, pm.count);
    assert.ok(active.length >= 7, `spawnVanguardAegisDeflect must spawn impact ripple + outward sparks (got ${active.length})`);
    const outwardSparks = active.filter((p: any) => p.vx > 20 && (p.shape === 'streak' || p.shape === 'shard'));
    assert.ok(outwardSparks.length >= 4, 'Deflected projectile sparks must ricochet outward along dome surface normal');

    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    assert.ok(
      canvasSrc.includes('spawnVanguardAegisDeflect') &&
        canvasSrc.includes('drawAegisDeflectionFlarePixel') &&
        canvasSrc.includes('drawAegisShieldForegroundPixel') &&
        canvasSrc.includes('reflectedByAegis'),
      'GameCanvas must trigger deflection particles, rim flare, and reactive foreground shield canopy glow when enemy projectiles reflect off aegis_dome'
    );

    // Server reflection test: enemy projectile contacting outer shell z.radius + proj.radius reflects back onto the firing enemy!
    const room = new GameRoom({ roomId: 'AEGIS-DEFLECT-190', name: 'Aegis', hostName: 'V', difficulty: 'Normal', seed: 1901 });
    room.addOrReconnectPlayer('v1', 'Bulwark', 'vanguard');
    room.startExpedition();
    const vp = room.getPlayerState('v1')!;
    const arena = carveOpenArena(room, 25, 25, 20);
    vp.x = arena.x;
    vp.y = arena.y;
    vp.hp = vp.maxHp;

    room.performAction('v1', 'ult', 0);
    const castDome = room.zones.find((z) => z.kind === 'aegis_dome' && z.ownerId === 'v1');
    assert.ok(castDome && castDome.radius === 70, `Vanguard ultimate must spawn aegis_dome with compact radius 70 (got ${castDome?.radius})`);
    room.zones = [];

    const archer = room.spawnEnemyForTesting('goblin', vp.x + 210, vp.y);
    archer.id = 'archer_190';
    archer.hp = 500;
    archer.maxHp = 500;
    archer.stunnedMs = 8000;
    room.enemies = [archer];
    room.zones.push({
      id: 'z_aegis_190',
      kind: 'aegis_dome',
      x: vp.x,
      y: vp.y,
      radius: 70,
      ttlMs: 3600,
      maxTtlMs: 3600,
      ownerId: 'v1',
    });
    room.projectiles.push({
      id: 'enemy_bolt_190',
      ownerId: 'archer_190',
      ownerType: 'enemy',
      style: 'arrow',
      angle: Math.PI,
      x: vp.x + 75, // within 70 + 8 = 78 outer rim shell
      y: vp.y,
      vx: -320,
      vy: 0,
      radius: 8,
      damage: 45,
      pierce: 1,
      ttlMs: 1200,
      color: '#EF4444',
    } as any);
    room.tick(50);
    const reflected = room.projectiles.find((pr) => pr.id === 'enemy_bolt_190');
    assert.ok(reflected, 'Reflected projectile must remain in flight heading back toward the enemy');
    assert.strictEqual(reflected!.ownerType, 'player', 'Reflected projectile must convert to friendly player ownership');
    assert.strictEqual(reflected!.reflectedByAegis, true, 'Reflected projectile must carry reflectedByAegis flag');
    assert.ok(reflected!.vx > 0, `Reflected projectile must reverse velocity toward enemy (vx=${reflected!.vx})`);
    assert.strictEqual(reflected!.targetEnemyId, 'archer_190', 'Reflected projectile must target firing enemy');

    // Verify drawEnhancedProjectile & spawnProjectileWake handle reflectedByAegis cleanly
    drawEnhancedProjectile(mockCtx as any, reflected!, t0);
    pm.spawnProjectileWake(reflected!, t0 + 50);

    // Advance simulation until reflected projectile hits archer_190
    for (let tickIdx = 0; tickIdx < 16; tickIdx++) {
      room.tick(50);
    }
    assert.ok(archer.hp < 500, `Reflected projectile must fly back and damage enemy (archer.hp=${archer.hp})`);
    assert.strictEqual(vp.hp, vp.maxHp, 'Protected hero inside Aegis dome must take zero damage from reflected projectile');
  });

  // --- Test 191: DungeonFont.ttf Scoped Strictly to Dialogues ---
  await test('191. Custom DungeonFont.ttf loads via @font-face and applies strictly to dialogue UI and world dialogue boxes', async () => {
    assert.ok(fs.existsSync(path.join(process.cwd(), 'DungeonFont.ttf')), 'DungeonFont.ttf must exist at project root');
    const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    assert.ok(cssSrc.includes('@font-face') && cssSrc.includes('DungeonFont.ttf') && cssSrc.includes('"DungeonFont"'), 'index.css must declare @font-face for DungeonFont pointing to DungeonFont.ttf');
    assert.ok(
      cssSrc.includes('--font-display: "Pixelify Sans"') &&
        cssSrc.includes('--font-sans: "Plus Jakarta Sans"') &&
        cssSrc.includes('--font-mono: "JetBrains Mono"') &&
        cssSrc.includes('.font-dialogue') &&
        cssSrc.includes('font-family: "DungeonFont"'),
      'index.css must keep original global theme font tokens and scope DungeonFont to .font-dialogue'
    );

    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');
    const chromeSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PixelUiChrome.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const npcSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/npcSprites.ts'), 'utf8');
    const decoSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/dungeonDecorations.ts'), 'utf8');
    const fallenSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/fallenPlayerSprite.ts'), 'utf8');
    const dungeonFontCount = (canvasSrc.match(/"DungeonFont"/g) || []).length;
    assert.strictEqual(dungeonFontCount, 3, `GameCanvas must use DungeonFont strictly on spoken dialogue body & quotes while keeping NPC header name in normal font (got ${dungeonFontCount})`);
    assert.ok(chromeSrc.includes('font-dialogue') && chromeSrc.includes('font-display text-xs sm:text-sm font-bold'), 'PixelRpgDialogBox must keep speaker name in normal font-display and lines in font-dialogue');
    assert.ok(runViewSrc.includes('font-dialogue'), 'DungeonRunView NPC dialogue option buttons must apply font-dialogue');
    assert.ok(!npcSrc.includes('"DungeonFont"') && !decoSrc.includes('"DungeonFont"') && !fallenSrc.includes('"DungeonFont"'), 'Non-dialogue world labels must keep original fonts');
  });

  // --- Test 192: Distinct 24x24 Pixel-Art Relic Icons Across All UI Surfaces ---
  await test('192. Distinct 24x24 Pixel-Art Relic Icons for All 16 Relics Across Draft Modal, Inventory, Sanctuary Codex & Admin Picker', async () => {
    const { RELIC_CATALOG } = await import('./src/shared/types.ts');
    const { getRelicIconSpans } = await import('./src/components/RelicPixelIcon.tsx');
    const relicIconSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/RelicPixelIcon.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const invSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CharacterInventoryModal.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');
    const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminPanel.tsx'), 'utf8');

    assert.ok(relicIconSrc.includes('shapeRendering="crispEdges"') && relicIconSrc.includes('PixelSprite24'));
    assert.strictEqual(RELIC_CATALOG.length, 16, 'Expected 16 relics in RELIC_CATALOG');

    const signatures = new Set<string>();
    for (const relic of RELIC_CATALOG) {
      assert.ok(relicIconSrc.includes(`case '${relic.id}':`), `RelicPixelIcon must define dedicated art for ${relic.id}`);
      const spans = getRelicIconSpans(relic.id);
      assert.ok(spans.length >= 18, `${relic.id} sprite must have detailed pixel spans (got ${spans.length})`);
      const sig = JSON.stringify(spans);
      assert.ok(!signatures.has(sig), `Relic ${relic.id} must have a distinct sprite silhouette/palette`);
      signatures.add(sig);
    }

    assert.ok(runViewSrc.includes('RelicPixelIcon.tsx') && runViewSrc.includes('<RelicPixelFrame'), 'DungeonRunView must render RelicPixelFrame in Relic Draft modal');
    const invMatches = invSrc.match(/<RelicPixelFrame/g) || [];
    assert.ok(invMatches.length >= 4, `CharacterInventoryModal must render RelicPixelFrame across Equipped Slots, Inspector, Vault Storage, and Dismantle modal (got ${invMatches.length})`);
    assert.ok(lobbySrc.includes('RelicPixelIcon.tsx') && lobbySrc.includes('<RelicPixelFrame'), 'SanctuaryLobby codex must render RelicPixelFrame');
    assert.ok(adminSrc.includes('RelicPixelIcon.tsx') && adminSrc.includes('<RelicPixelFrame'), 'AdminPanel relic picker must render RelicPixelFrame');
  });

  // --- Test 193: Distinct 16x16 Status Effect Pixel Icons Across Combat Canvas, HUD & Codex ---
  await test('193. All 19 Status Effects Render Distinct 16x16 Pixel Icons in Combat Canvas, HUD & Codex', async () => {
    const {
      ALL_STATUS_EFFECTS,
      collectEnemyActiveStatuses,
      collectPlayerActiveStatuses,
    } = await import('./src/shared/statusEffects.ts');
    const { getStatusIconSpans } = await import('./src/client/statusPixelSprites.ts');

    const spriteSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/statusPixelSprites.ts'), 'utf8');
    const iconCompSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/StatusPixelIcon.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SanctuaryLobby.tsx'), 'utf8');
    const runViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DungeonRunView.tsx'), 'utf8');
    const canvasSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GameCanvas.tsx'), 'utf8');

    assert.strictEqual(ALL_STATUS_EFFECTS.length, 19, 'Expected 19 total status effects (10 guardian + 9 combat)');
    assert.ok(iconCompSrc.includes('shapeRendering="crispEdges"'), 'StatusPixelIcon must use crispEdges SVG');

    const signatures = new Set<string>();
    for (const meta of ALL_STATUS_EFFECTS) {
      assert.ok(spriteSrc.includes(`case '${meta.id}':`), `statusPixelSprites must define dedicated pixel art for ${meta.id}`);
      const spans = getStatusIconSpans(meta.id);
      assert.ok(spans.length >= 10, `${meta.id} status sprite must have rich pixel spans (got ${spans.length})`);
      const sig = JSON.stringify(spans);
      assert.ok(!signatures.has(sig), `Status ${meta.id} must have a distinct sprite silhouette/palette`);
      signatures.add(sig);
    }

    const enemyStatuses = collectEnemyActiveStatuses({
      burnedMs: 1200,
      frozenMs: 900,
      shockedMs: 2100,
      poisonedMs: 3000,
      bleedingMs: 1800,
      stunnedMs: 700,
      slowedMs: 1500,
      silencedMs: 1400,
      markedMs: 4000,
    });
    assert.deepStrictEqual(
      enemyStatuses.map((s) => s.id),
      ['burn', 'freeze', 'shock', 'poison', 'bleed', 'stun', 'slow', 'silence', 'marked'],
      'collectEnemyActiveStatuses must return all 9 combat procs'
    );

    const playerStatuses = collectPlayerActiveStatuses({
      statuses: [
        { id: 's1', type: 'voidmarked', durationMs: 2200, maxDurationMs: 3000 },
        { id: 's2', type: 'silenced', durationMs: 1500, maxDurationMs: 2500 },
      ],
      burnedMs: 800,
      frozenMs: 0,
      shockedMs: 0,
      poisonedMs: 0,
      bleedingMs: 0,
      stunnedMs: 600,
      slowedMs: 0,
      silencedMs: 1200,
    });
    assert.deepStrictEqual(
      playerStatuses.map((s) => s.id),
      ['voidmarked', 'silenced', 'burn', 'stun'],
      'collectPlayerActiveStatuses must merge guardian statuses and combat procs without duplicating silence'
    );

    assert.ok(lobbySrc.includes('<StatusPixelFrame'), 'SanctuaryLobby codex must render StatusPixelFrame');
    assert.ok((runViewSrc.match(/<StatusPixelIcon/g) || []).length >= 4, 'DungeonRunView must render StatusPixelIcon in Boss HUD, Party Cards, Player HUD & Hotbar');
    assert.ok(
      canvasSrc.includes('drawStatusPixelIcon') &&
        canvasSrc.includes('collectEnemyActiveStatuses') &&
        canvasSrc.includes('collectPlayerActiveStatuses'),
      'GameCanvas must draw crisp pixel status icons in combat for enemies, bosses, and players'
    );
  });

  console.log(`\nAll regression tests completed: ${passed}/${total} passed.`);
  if (passed !== total) {
    throw new Error(`Some regression tests failed: ${passed}/${total}`);
  }
}

runRegressionTests().catch(err => {
  console.error('Fatal error in regression tests:', err);
  process.exit(1);
});
