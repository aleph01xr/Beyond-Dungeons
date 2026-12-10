import React, { useEffect, useRef, useState } from 'react';
import { sfx } from '../client/sound.ts';
import {
  findBestAutoTarget,
  getAbilityTargetSpec,
  getPrimaryAttackRange,
  resolveSkillSmartTarget,
  type AbilityAimState,
  type AimableAction,
} from '../shared/abilityTargeting.ts';
import type {
  ClientMessage,
  DungeonMap,
  EnemyState,
  GameSnapshot,
  PlayerState,
} from '../shared/types.ts';
import { HERO_CLASSES, MAX_LEVEL } from '../shared/types.ts';
import { getArcanistScrollDef } from '../shared/arcanist.ts';
import { resolveActiveTacticalDef } from '../shared/armaments.ts';
import { TacticalSkillIcon } from './TacticalSkillIcon.tsx';
import { ArcanistScrollIcon } from './ArcanistScrollIcon.tsx';
import {
  AttackActionIcon,
  CancelActionIcon,
  DashActionIcon,
  FlaskActionIcon,
  InteractActionIcon,
  JoystickDpadPixelIcon,
  PingBeaconPixelIcon,
  PixelJoystickKnobSvg,
  PixelJoystickSocketSvg,
  PixelPadBackdrop,
  SettingsGearPixelIcon,
  SilencedLockPixelIcon,
  UltimateSkillIcon,
} from './ActionPixelIcons.tsx';

export type JoystickSizeOption = 'small' | 'medium' | 'large' | 'huge';
export type JoystickModeOption = 'fixed' | 'floating';
export type ButtonSizeOption = 'compact' | 'standard' | 'large';

export interface TouchSettings {
  joystickSize: JoystickSizeOption;
  joystickMode: JoystickModeOption;
  buttonSize: ButtonSizeOption;
  opacity: number;
  haptics: boolean;
}

const DEFAULT_TOUCH_SETTINGS: TouchSettings = {
  joystickSize: 'medium',
  joystickMode: 'floating',
  buttonSize: 'standard',
  opacity: 0.9,
  haptics: true,
};

const JOYSTICK_CONFIGS: Record<
  JoystickSizeOption,
  { basePx: number; knobPx: number; maxRadius: number }
> = {
  small: { basePx: 108, knobPx: 48, maxRadius: 38 },
  medium: { basePx: 136, knobPx: 58, maxRadius: 48 },
  large: { basePx: 166, knobPx: 68, maxRadius: 58 },
  huge: { basePx: 204, knobPx: 80, maxRadius: 74 },
};

const BUTTON_CONFIGS: Record<
  ButtonSizeOption,
  { util: number; skill: number; attack: number; icon: number }
> = {
  compact: { util: 44, skill: 58, attack: 78, icon: 20 },
  standard: { util: 50, skill: 68, attack: 90, icon: 24 },
  large: { util: 56, skill: 78, attack: 104, icon: 28 },
};

interface TouchControlsProps {
  player: PlayerState;
  enemies: EnemyState[];
  map?: DungeonMap;
  latestSnapshotRef?: React.MutableRefObject<GameSnapshot | null>;
  nearInteractable: boolean;
  interactDanger?: boolean;
  abilityAimRef?: React.MutableRefObject<AbilityAimState | null>;
  onAbilityAimUiChange?: (
    ui: {
      action: AimableAction;
      cancelled: boolean;
      source: 'touch' | 'mouse' | 'keyboard';
    } | null
  ) => void;
  onStickMove: (stickX: number, stickY: number, aimAngle?: number) => void;
  onAttackPress: (pressed: boolean, aimAngle?: number) => void;
  onTriggerAction: (
    action: 'tactical' | 'ult' | 'potion' | 'interact' | 'dash',
    aimAngle: number,
    opts?: { aimDistance?: number; explicitAim?: boolean }
  ) => void;
  onSendPing: (label: string, x: number, y: number) => void;
  onSendCommand?: (msg: ClientMessage) => void;
  settings: TouchSettings;
  onOpenSettings: () => void;
}

export function loadSavedTouchSettings(): TouchSettings {
  try {
    const raw = localStorage.getItem('beyond_touch_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_TOUCH_SETTINGS, ...parsed };
    }
  } catch {
    // ignore
  }
  return DEFAULT_TOUCH_SETTINGS;
}

export function saveTouchSettings(s: TouchSettings): void {
  try {
    localStorage.setItem('beyond_touch_settings', JSON.stringify(s));
  } catch {
    // ignore
  }
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  player,
  enemies,
  map,
  latestSnapshotRef,
  nearInteractable,
  interactDanger = false,
  abilityAimRef,
  onAbilityAimUiChange,
  onStickMove,
  onAttackPress,
  onTriggerAction,
  onSendPing,
  onSendCommand,
  settings,
  onOpenSettings,
}) => {
  const joystickTouchIdRef = useRef<number | null>(null);
  const [knobPos, setKnobPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isStickActive, setIsStickActive] = useState(false);

  // Position of floating joystick base in screen coordinates
  const [floatingOrigin, setFloatingOrigin] = useState<{ x: number; y: number } | null>(null);
  const fixedBaseRef = useRef<HTMLDivElement | null>(null);
  const joystickCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const attackTouchIdRef = useRef<number | null>(null);
  const [attackAiming, setAttackAiming] = useState(false);
  const attackAimingRef = useRef(false);
  const lastStickAngleRef = useRef<number>(player.aimAngle || 0);
  const playerRef = useRef(player);
  playerRef.current = player;
  const enemiesRef = useRef(enemies);
  enemiesRef.current = enemies;
  const mapRef = useRef(map);
  mapRef.current = map;
  const onAttackPressRef = useRef(onAttackPress);
  onAttackPressRef.current = onAttackPress;

  // Ability drag-to-aim tracking
  const abilityTouchRef = useRef<{
    id: number;
    action: AimableAction;
    originX: number;
    originY: number;
    dragDist: number;
  } | null>(null);
  const cancelZoneRef = useRef<HTMLDivElement | null>(null);
  const [skillWheelUi, setSkillWheelUi] = useState<{
    action: AimableAction;
    originX: number;
    originY: number;
    knobX: number;
    knobY: number;
    cancelled: boolean;
    accentColor: string;
    label: string;
  } | null>(null);

  const heroDef = HERO_CLASSES[player.heroClass] || HERO_CLASSES.vanguard;
  const equippedScroll =
    player.heroClass === 'arcanist' ? getArcanistScrollDef(player.equippedScrollId) : null;
  const activeTactical = resolveActiveTacticalDef(
    player.heroClass,
    player.equippedWeapon,
    player.equippedScrollId
  );
  const tacticalLabel = activeTactical.shortTitle;
  const isChronoSuspended = (player.chronoSuspendedMs || 0) > 0;
  const isChanneling = Boolean(player.disintegrationState?.active);
  const tacSec = Math.ceil(player.skillCooldownMs / 1000);
  const ultSec = Math.ceil(player.ultCooldownMs / 1000);
  const dashSec = Math.ceil((player.dashCooldownMs || 0) / 1000);
  const isSilenced = Boolean(player.statuses && player.statuses.some((s) => s.type === 'silenced'));

  const [viewportDims, setViewportDims] = useState(() => ({
    w: typeof window !== 'undefined' ? window.visualViewport?.width || window.innerWidth : 400,
    h: typeof window !== 'undefined' ? window.visualViewport?.height || window.innerHeight : 800,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateDims = () => {
      setViewportDims({
        w: Math.round(window.visualViewport?.width || window.innerWidth),
        h: Math.round(window.visualViewport?.height || window.innerHeight),
      });
    };
    window.addEventListener('resize', updateDims);
    window.addEventListener('orientationchange', updateDims);
    window.visualViewport?.addEventListener('resize', updateDims);
    return () => {
      window.removeEventListener('resize', updateDims);
      window.removeEventListener('orientationchange', updateDims);
      window.visualViewport?.removeEventListener('resize', updateDims);
    };
  }, []);

  const isLandscapeMobile = viewportDims.w >= 540 && viewportDims.h < 520;

  // Gentle scaling only on ultra-narrow (<360px) or short landscape (<400px) screens while enforcing >=44px touch targets
  const mobileViewportScale = React.useMemo(() => {
    const minDim = Math.min(viewportDims.w, viewportDims.h);
    if (minDim < 340) return 0.88;
    if (isLandscapeMobile && viewportDims.h < 400) return 0.88;
    if (minDim < 380) return 0.93;
    return 1;
  }, [viewportDims, isLandscapeMobile]);

  const baseJoySpec = JOYSTICK_CONFIGS[settings.joystickSize] || JOYSTICK_CONFIGS.medium;
  const joySpec = React.useMemo(() => {
    if (mobileViewportScale === 1) return baseJoySpec;
    return {
      basePx: Math.max(96, Math.round(baseJoySpec.basePx * mobileViewportScale)),
      knobPx: Math.max(44, Math.round(baseJoySpec.knobPx * mobileViewportScale)),
      maxRadius: Math.max(34, Math.round(baseJoySpec.maxRadius * mobileViewportScale)),
    };
  }, [baseJoySpec, mobileViewportScale]);

  const baseBtnSpec = BUTTON_CONFIGS[settings.buttonSize] || BUTTON_CONFIGS.standard;
  const btnSpec = React.useMemo(() => {
    if (mobileViewportScale === 1) return baseBtnSpec;
    return {
      util: Math.max(44, Math.round(baseBtnSpec.util * mobileViewportScale)),
      skill: Math.max(56, Math.round(baseBtnSpec.skill * mobileViewportScale)),
      attack: Math.max(76, Math.round(baseBtnSpec.attack * mobileViewportScale)),
      icon: Math.max(18, Math.round(baseBtnSpec.icon * mobileViewportScale)),
    };
  }, [baseBtnSpec, mobileViewportScale]);

  const arcDims = React.useMemo(() => {
    const maxPortraitW = Math.max(184, Math.round(viewportDims.w * 0.56));
    const desiredW = Math.round(btnSpec.attack * 2.45);
    const width = isLandscapeMobile ? desiredW : Math.min(maxPortraitW, desiredW);
    const height = Math.round(btnSpec.attack * 2.02);
    return { width, height };
  }, [btnSpec.attack, isLandscapeMobile, viewportDims.w]);

  const triggerHaptic = (ms = 12) => {
    if (settings.haptics && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(ms);
      } catch {
        // ignore
      }
    }
  };

  const getPvpTargetsForTouch = (liveSnap: GameSnapshot | null | undefined, myId: string) =>
    liveSnap?.pvpEnabled
      ? liveSnap.players
          .filter(
            (p) =>
              p.id !== myId &&
              p.connected &&
              !p.downed &&
              (p.spawnProtectionMs || 0) <= 0
          )
          .map((p) => ({ id: p.id, x: p.x, y: p.y, radius: 14 }))
      : undefined;

  const getAutoTarget = (maxRangeOverride?: number) => {
    const liveSnap = latestSnapshotRef?.current;
    const fallbackPlayer = playerRef.current;
    const livePlayer =
      liveSnap?.players.find((p) => p.id === fallbackPlayer.id) ?? fallbackPlayer;
    const liveEnemies = liveSnap?.enemies ?? enemiesRef.current;
    const liveDummies = liveSnap?.trainingDummies;
    const pvpPlayers = getPvpTargetsForTouch(liveSnap, livePlayer.id);
    const baseAngle = lastStickAngleRef.current;
    const maxDist =
      typeof maxRangeOverride === 'number'
        ? maxRangeOverride
        : getPrimaryAttackRange(livePlayer.heroClass, livePlayer.equippedWeapon);

    return findBestAutoTarget({
      playerX: livePlayer.x,
      playerY: livePlayer.y,
      maxRange: maxDist,
      preferredAngle: baseAngle,
      minDot: -1,
      includeCandidateRadius: true,
      map: mapRef.current,
      props: liveSnap?.props,
      enemies: liveEnemies,
      pvpPlayers,
      trainingDummies: liveDummies,
    });
  };

  const getAutoTargetAngle = (maxRangeOverride?: number) => {
    return getAutoTarget(maxRangeOverride)?.angle ?? lastStickAngleRef.current;
  };

  const getSkillSmartAim = (action: AimableAction) => {
    const liveSnap = latestSnapshotRef?.current;
    const fallbackPlayer = playerRef.current;
    const livePlayer =
      liveSnap?.players.find((p) => p.id === fallbackPlayer.id) ?? fallbackPlayer;
    const spec = getAbilityTargetSpec(
      livePlayer.heroClass,
      action,
      livePlayer.equippedScrollId,
      livePlayer.equippedWeapon
    );
    const liveEnemies = liveSnap?.enemies ?? enemiesRef.current;
    const liveDummies = liveSnap?.trainingDummies;
    const pvpPlayers = getPvpTargetsForTouch(liveSnap, livePlayer.id);
    const smart = resolveSkillSmartTarget({
      spec,
      playerX: livePlayer.x,
      playerY: livePlayer.y,
      fallbackAngle: lastStickAngleRef.current,
      fallbackDistance: spec.defaultDist,
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map: mapRef.current,
      props: liveSnap?.props,
      enemies: liveEnemies,
      pvpPlayers,
      trainingDummies: liveDummies,
    });
    return { spec, ...smart };
  };

  // Touch handlers for floating zone on the left half of screen
  const handleLeftZoneTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joystickTouchIdRef.current !== null) return;
    const touch = e.changedTouches[0];
    joystickTouchIdRef.current = touch.identifier;

    let cx = 0;
    let cy = 0;

    if (settings.joystickMode === 'floating') {
      cx = touch.clientX;
      cy = touch.clientY;
      setFloatingOrigin({ x: cx, y: cy });
    } else {
      const rect = fixedBaseRef.current?.getBoundingClientRect();
      if (rect) {
        cx = rect.left + rect.width / 2;
        cy = rect.top + rect.height / 2;
      } else {
        cx = touch.clientX;
        cy = touch.clientY;
      }
    }

    joystickCenterRef.current = { x: cx, y: cy };
    setKnobPos({ x: 0, y: 0 });
    setIsStickActive(true);
    triggerHaptic(10);
  };

  const handleLeftZoneTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joystickTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === joystickTouchIdRef.current) {
        const cx = joystickCenterRef.current.x;
        const cy = joystickCenterRef.current.y;
        const dx = touch.clientX - cx;
        const dy = touch.clientY - cy;
        const dist = Math.hypot(dx, dy);
        const maxR = joySpec.maxRadius;
        const clampedDist = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        const kx = Math.cos(angle) * clampedDist;
        const ky = Math.sin(angle) * clampedDist;

        setKnobPos({ x: kx, y: ky });

        // Normalize -1 to 1 with smooth deadzone
        const deadzone = 8;
        if (clampedDist > deadzone) {
          const normMagnitude = (clampedDist - deadzone) / (maxR - deadzone);
          const normX = Math.cos(angle) * normMagnitude;
          const normY = Math.sin(angle) * normMagnitude;
          lastStickAngleRef.current = angle;
          onStickMove(normX, normY, attackAimingRef.current ? undefined : angle);
        } else {
          onStickMove(
            0,
            0,
            attackAimingRef.current ? undefined : lastStickAngleRef.current
          );
        }
        break;
      }
    }
  };

  const handleLeftZoneTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joystickTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joystickTouchIdRef.current) {
        joystickTouchIdRef.current = null;
        setKnobPos({ x: 0, y: 0 });
        setIsStickActive(false);
        setFloatingOrigin(null);
        onStickMove(
          0,
          0,
          attackAimingRef.current ? undefined : lastStickAngleRef.current
        );
        break;
      }
    }
  };

  const lastSentTouchAimRef = useRef<number | null>(null);

  // Attack Touch
  const handleAttackStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (attackTouchIdRef.current !== null) return;
    const touch = e.changedTouches[0];
    attackTouchIdRef.current = touch.identifier;
    attackAimingRef.current = true;
    setAttackAiming(true);
    triggerHaptic(18);
    sfx.playAttack(player.heroClass, {
      weaponId: player.equippedWeapon,
      comboStep: player.attackComboStep,
      playerId: player.id,
      isLocal: true,
    });
    const targetAngle = getAutoTargetAngle();
    lastSentTouchAimRef.current = targetAngle;
    onAttackPress(true, targetAngle);
  };

  const handleAttackEnd = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (attackTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === attackTouchIdRef.current) {
        attackTouchIdRef.current = null;
        attackAimingRef.current = false;
        lastSentTouchAimRef.current = null;
        setAttackAiming(false);
        const releaseAngle = getAutoTargetAngle();
        onAttackPress(false, releaseAngle);
        break;
      }
    }
  };

  // Continuous auto-target tracking while holding attack button (snappy 28ms MLBB acquisition)
  useEffect(() => {
    if (!attackAiming) return;
    const interval = setInterval(() => {
      const angle = getAutoTargetAngle();
      const prev = lastSentTouchAimRef.current;
      let diff = prev === null ? Math.PI : Math.abs(angle - prev);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff >= 0.025) {
        lastSentTouchAimRef.current = angle;
        onAttackPressRef.current(true, angle);
      }
    }, 28);
    return () => clearInterval(interval);
  }, [attackAiming]);

  // Clear active ability aim on unmount
  useEffect(() => {
    return () => {
      abilityTouchRef.current = null;
      if (abilityAimRef) abilityAimRef.current = null;
      onAbilityAimUiChange?.(null);
    };
  }, [abilityAimRef, onAbilityAimUiChange]);

  const canAimAbility = (action: AimableAction): boolean => {
    const liveSnap = latestSnapshotRef?.current;
    const livePlayer = liveSnap?.players.find((p) => p.id === player.id) ?? player;
    if (livePlayer.downed) return false;
    const silenced = Boolean(
      livePlayer.statuses && livePlayer.statuses.some((s) => s.type === 'silenced')
    );
    if (action !== 'dash' && silenced) {
      sfx.playUiClick();
      return false;
    }
    if (action === 'tactical' && (livePlayer.skillCooldownMs > 0 || livePlayer.spellCastState || livePlayer.disintegrationState?.active || (livePlayer.chronoSuspendedMs || 0) > 0)) return false;
    if (action === 'ult' && livePlayer.ultCooldownMs > 0) return false;
    if (action === 'dash' && (livePlayer.dashCooldownMs || 0) > 0) return false;
    return true;
  };

  const handleAbilityTouchStart = (
    action: AimableAction,
    e: React.TouchEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    if (abilityTouchRef.current !== null) return;
    if (!canAimAbility(action)) return;

    const livePlayer =
      latestSnapshotRef?.current?.players.find((p) => p.id === player.id) ?? player;
    const touch = e.changedTouches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    const { spec, aimAngle: defaultAngle, aimDistance: defaultDist } =
      getSkillSmartAim(action);

    abilityTouchRef.current = {
      id: touch.identifier,
      action,
      originX,
      originY,
      dragDist: 0,
    };

    if (abilityAimRef) {
      abilityAimRef.current = {
        action,
        source: 'touch',
        aimAngle: defaultAngle,
        magnitude: spec.range > 0 ? Math.min(1, defaultDist / spec.range) : 0,
        aimDistance: defaultDist,
        cancelled: false,
      };
    }

    if (
      action === 'tactical' &&
      livePlayer.heroClass === 'arcanist' &&
      livePlayer.equippedScrollId === 'disintegration' &&
      onSendCommand
    ) {
      sfx.playArcanistSpell('disintegration', { isLocal: true });
      onSendCommand({
        type: 'player:channel_start',
        spellId: 'disintegration',
        aimAngle: defaultAngle,
      });
    }

    onAbilityAimUiChange?.({ action, cancelled: false, source: 'touch' });
    setSkillWheelUi({
      action,
      originX,
      originY,
      knobX: 0,
      knobY: 0,
      cancelled: false,
      accentColor: spec.accentColor,
      label: spec.label,
    });
    triggerHaptic(10);
  };

  const handleAbilityTouchMove = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const active = abilityTouchRef.current;
    if (!active) return;

    let matched: React.Touch | null = null;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === active.id) {
        matched = e.changedTouches[i];
        break;
      }
    }
    if (!matched) return;

    const dx = matched.clientX - active.originX;
    const dy = matched.clientY - active.originY;
    const dist = Math.hypot(dx, dy);
    active.dragDist = Math.max(active.dragDist, dist);

    const wheelRadius = 46;
    const deadzone = 10;
    const clampedDist = Math.min(dist, wheelRadius);
    const angle = Math.atan2(dy, dx);
    const knobX = dist > 0.5 ? Math.cos(angle) * clampedDist : 0;
    const knobY = dist > 0.5 ? Math.sin(angle) * clampedDist : 0;

    // Check cancel target bounding box (with thumb forgiveness padding)
    let isCancelled = false;
    const cancelRect = cancelZoneRef.current?.getBoundingClientRect();
    if (cancelRect) {
      const pad = 14;
      if (
        matched.clientX >= cancelRect.left - pad &&
        matched.clientX <= cancelRect.right + pad &&
        matched.clientY >= cancelRect.top - pad &&
        matched.clientY <= cancelRect.bottom + pad
      ) {
        isCancelled = true;
      }
    }

    const livePlayer =
      latestSnapshotRef?.current?.players.find((p) => p.id === player.id) ?? player;
    const spec = getAbilityTargetSpec(
      livePlayer.heroClass,
      active.action,
      livePlayer.equippedScrollId,
      livePlayer.equippedWeapon
    );
    const prevCancelled = abilityAimRef?.current?.cancelled ?? false;

    if (dist > deadzone) {
      const mag = Math.min(1, (dist - deadzone) / (wheelRadius - deadzone));
      const aimDistance =
        spec.kind === 'ground_aoe'
          ? Math.round(mag * spec.range)
          : spec.kind === 'dash'
          ? Math.round(Math.max(36, mag * spec.range))
          : spec.range;
      if (abilityAimRef?.current) {
        abilityAimRef.current.aimAngle = angle;
        abilityAimRef.current.magnitude = mag;
        abilityAimRef.current.aimDistance = aimDistance;
        abilityAimRef.current.cancelled = isCancelled;
      }
      if (
        active.action === 'tactical' &&
        livePlayer.heroClass === 'arcanist' &&
        livePlayer.equippedScrollId === 'disintegration' &&
        onSendCommand
      ) {
        onSendCommand({ type: 'player:channel_update', aimAngle: angle });
      }
    } else {
      const smart = getSkillSmartAim(active.action);
      if (abilityAimRef?.current) {
        abilityAimRef.current.aimAngle = smart.aimAngle;
        abilityAimRef.current.magnitude =
          spec.range > 0 ? Math.min(1, smart.aimDistance / spec.range) : 0;
        abilityAimRef.current.aimDistance = smart.aimDistance;
        abilityAimRef.current.cancelled = isCancelled;
      }
    }

    if (isCancelled !== prevCancelled) {
      if (isCancelled) triggerHaptic(14);
      onAbilityAimUiChange?.({
        action: active.action,
        cancelled: isCancelled,
        source: 'touch',
      });
    }

    setSkillWheelUi((prev) =>
      prev
        ? {
            ...prev,
            knobX,
            knobY,
            cancelled: isCancelled,
          }
        : null
    );
  };

  const handleAbilityTouchEnd = (
    e: React.TouchEvent<HTMLButtonElement>,
    forceCancel = false
  ) => {
    e.stopPropagation();
    const active = abilityTouchRef.current;
    if (!active) return;

    let found = false;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === active.id) {
        found = true;
        break;
      }
    }
    if (!found) return;

    const currentAim = abilityAimRef?.current ? { ...abilityAimRef.current } : null;
    abilityTouchRef.current = null;
    if (abilityAimRef) abilityAimRef.current = null;
    setSkillWheelUi(null);
    onAbilityAimUiChange?.(null);

    const livePlayer =
      latestSnapshotRef?.current?.players.find((p) => p.id === player.id) ?? player;
    if (
      active.action === 'tactical' &&
      livePlayer.heroClass === 'arcanist' &&
      livePlayer.equippedScrollId === 'disintegration' &&
      onSendCommand
    ) {
      onSendCommand({ type: 'player:channel_stop' });
      triggerHaptic(8);
      return;
    }

    if (forceCancel || currentAim?.cancelled) {
      sfx.playUiClick();
      triggerHaptic(8);
      return;
    }

    const smartQuick = getSkillSmartAim(active.action);
    const dragged = active.dragDist > 10;

    const castAngle = dragged
      ? currentAim?.aimAngle ?? lastStickAngleRef.current
      : active.action === 'dash'
      ? lastStickAngleRef.current
      : smartQuick.aimAngle;
    const castDist = dragged
      ? currentAim?.aimDistance ?? smartQuick.spec.defaultDist
      : smartQuick.aimDistance;

    if (active.action === 'dash') {
      sfx.playDash({ heroClass: livePlayer.heroClass, isLocal: true });
      triggerHaptic(14);
    } else if (active.action === 'tactical') {
      if (livePlayer.heroClass === 'arcanist' && livePlayer.equippedScrollId) {
        sfx.playArcanistSpell(livePlayer.equippedScrollId, { isLocal: true });
      } else {
        sfx.playSkill('tactical', {
          heroClass: livePlayer.heroClass,
          skillId: livePlayer.equippedWeapon,
          isLocal: true,
        });
      }
      triggerHaptic(16);
    } else {
      if (livePlayer.heroClass === 'arcanist') {
        sfx.playChronoWell({ isLocal: true });
      } else {
        sfx.playSkill('ult', { heroClass: livePlayer.heroClass, isLocal: true });
      }
      triggerHaptic(25);
    }

    onTriggerAction(active.action, castAngle, {
      aimDistance: castDist,
      explicitAim: dragged,
    });
  };

  return (
    <div
      aria-label="Mobile Touch Gamepad"
      style={{ opacity: settings.opacity }}
      className="fixed inset-0 pointer-events-none select-none z-20 touch-none"
    >
      {/* LEFT JOYSTICK CATCH AREA (Bounded cleanly so right combat cluster never overlaps) */}
      <div
        onTouchStart={handleLeftZoneTouchStart}
        onTouchMove={handleLeftZoneTouchMove}
        onTouchEnd={handleLeftZoneTouchEnd}
        onTouchCancel={handleLeftZoneTouchEnd}
        className={`pointer-events-auto absolute left-0 bottom-0 touch-none flex items-end p-2.5 sm:p-5 pl-safe pb-safe ${
          isLandscapeMobile
            ? 'top-14 w-[35vw] max-w-[300px]'
            : 'top-36 w-[40vw] max-w-[240px]'
        }`}
      >
        {/* Floating Joystick Base */}
        {settings.joystickMode === 'floating' && floatingOrigin && isStickActive && (
          <div
            style={{
              position: 'fixed',
              left: `${floatingOrigin.x}px`,
              top: `${floatingOrigin.y}px`,
              width: `${joySpec.basePx}px`,
              height: `${joySpec.basePx}px`,
              marginLeft: `-${joySpec.basePx / 2}px`,
              marginTop: `-${joySpec.basePx / 2}px`,
              filter: 'drop-shadow(4px 4px 0 #050508)',
            }}
            className="flex items-center justify-center pointer-events-none"
          >
            <PixelJoystickSocketSvg active={isStickActive} />
            <div
              style={{
                width: `${joySpec.knobPx}px`,
                height: `${joySpec.knobPx}px`,
                transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)`,
                filter: 'drop-shadow(2px 3px 0 #050508)',
              }}
              className="relative flex items-center justify-center"
            >
              <PixelJoystickKnobSvg active={isStickActive} />
            </div>
          </div>
        )}

        {/* Fixed Joystick Base */}
        {settings.joystickMode === 'fixed' && (
          <div
            ref={fixedBaseRef}
            style={{
              width: `${joySpec.basePx}px`,
              height: `${joySpec.basePx}px`,
              filter: 'drop-shadow(4px 4px 0 #050508)',
            }}
            className="relative flex items-center justify-center pointer-events-none"
          >
            <PixelJoystickSocketSvg active={isStickActive} />
            <div
              style={{
                width: `${joySpec.knobPx}px`,
                height: `${joySpec.knobPx}px`,
                transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)`,
                transition: isStickActive ? 'none' : 'transform 120ms steps(4, end)',
                filter: 'drop-shadow(2px 3px 0 #050508)',
              }}
              className="relative flex items-center justify-center"
            >
              <PixelJoystickKnobSvg active={isStickActive} />
            </div>
          </div>
        )}

        {settings.joystickMode === 'floating' && !isStickActive && (
          <div
            className="pixel-plaque p-2 pointer-events-none flex items-center justify-center opacity-85"
            aria-hidden="true"
          >
            <JoystickDpadPixelIcon size={24} />
          </div>
        )}
      </div>

      {/* LANDSCAPE BOTTOM-CENTER MICRO UTILITIES (Keeps right combat cluster compact & below minimap) */}
      {isLandscapeMobile && (
        <div className="pointer-events-auto fixed bottom-2.5 left-1/2 -translate-x-1/2 pb-safe flex items-center gap-3 z-20">
          <div className="flex flex-col items-center gap-0.5 mr-1">
            <div className="pixel-plaque text-[10px] font-mono font-bold text-[#FCD34D] px-2 py-0.5">
              {player.level >= MAX_LEVEL ? 'MAX' : `LV.${player.level}`}
            </div>
            <div className="pixel-meter w-16 h-1.5">
              {player.level >= MAX_LEVEL ? (
                <div className="pixel-meter-fill bg-[#FCD34D] w-full" />
              ) : (
                <div
                  className="pixel-meter-fill bg-[#D9AA52]"
                  style={{ width: `${Math.min(100, (player.xp / Math.max(1, player.nextXp)) * 100)}%` }}
                />
              )}
            </div>
          </div>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              sfx.playUiClick();
              triggerHaptic(12);
              onOpenSettings();
            }}
            onClick={(e) => {
              e.stopPropagation();
              sfx.playUiClick();
              onOpenSettings();
            }}
            style={{ width: `${Math.max(44, btnSpec.util - 4)}px`, height: `${Math.max(44, btnSpec.util - 4)}px` }}
            className="pixel-pad-btn"
            aria-label="Touch Controls Settings"
            title="Touch Controls Settings"
          >
            <PixelPadBackdrop theme="stone" />
            <SettingsGearPixelIcon size={btnSpec.icon} className="relative z-10" />
          </button>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              sfx.playUiClick();
              triggerHaptic(14);
              onSendPing('Rally Here', player.x, player.y - 18);
            }}
            style={{ width: `${Math.max(44, btnSpec.util - 4)}px`, height: `${Math.max(44, btnSpec.util - 4)}px` }}
            className="pixel-pad-btn"
            aria-label="Rally Ping"
            title="Rally Ping"
          >
            <PixelPadBackdrop theme="stone" />
            <PingBeaconPixelIcon size={btnSpec.icon} className="relative z-10" />
          </button>
        </div>
      )}

      {/* RIGHT ACTION CLUSTER (Compact horizontal width, spacious radial gaps) */}
      <div
        className={`pointer-events-auto absolute right-2.5 sm:right-5 bottom-2.5 sm:bottom-5 pr-safe pb-safe flex ${
          isLandscapeMobile ? 'flex-row items-end gap-4' : 'flex-col items-end gap-3'
        }`}
      >
        {/* Portrait Top Utility Row */}
        {!isLandscapeMobile && (
          <div className="flex flex-col items-end gap-2.5">
            {/* Micro Utility + Level Row */}
            <div className="flex items-center gap-3">
              <div className="flex flex-col items-end gap-1 mr-0.5">
                <div className="pixel-plaque text-[10px] font-mono font-bold text-[#FCD34D] px-2 py-0.5">
                  {player.level >= MAX_LEVEL ? 'MAX LEVEL' : `LV.${player.level}`}
                </div>
                <div className="pixel-meter w-20 h-1.5">
                  {player.level >= MAX_LEVEL ? (
                    <div className="pixel-meter-fill bg-[#FCD34D] w-full" />
                  ) : (
                    <div
                      className="pixel-meter-fill bg-[#D9AA52]"
                      style={{ width: `${Math.min(100, (player.xp / Math.max(1, player.nextXp)) * 100)}%` }}
                    />
                  )}
                </div>
              </div>

              <button
                type="button"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  sfx.playUiClick();
                  triggerHaptic(12);
                  onOpenSettings();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  sfx.playUiClick();
                  onOpenSettings();
                }}
                style={{ width: `${Math.max(44, btnSpec.util - 4)}px`, height: `${Math.max(44, btnSpec.util - 4)}px` }}
                className="pixel-pad-btn"
                aria-label="Touch Controls Settings"
                title="Touch Controls Settings"
              >
                <PixelPadBackdrop theme="stone" />
                <SettingsGearPixelIcon size={btnSpec.icon} className="relative z-10" />
              </button>

              <button
                type="button"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  sfx.playUiClick();
                  triggerHaptic(14);
                  onSendPing('Rally Here', player.x, player.y - 18);
                }}
                style={{ width: `${Math.max(44, btnSpec.util - 4)}px`, height: `${Math.max(44, btnSpec.util - 4)}px` }}
                className="pixel-pad-btn"
                aria-label="Rally Ping"
                title="Rally Ping"
              >
                <PixelPadBackdrop theme="stone" />
                <PingBeaconPixelIcon size={btnSpec.icon} className="relative z-10" />
              </button>
            </div>

            {/* Flask + Interact Row */}
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  if (player.potions > 0) {
                    sfx.playHeal();
                    triggerHaptic(20);
                    onTriggerAction('potion', player.aimAngle);
                  }
                }}
                style={{ width: `${btnSpec.util + 4}px`, height: `${btnSpec.util + 4}px` }}
                className="pixel-pad-btn"
                aria-label={`Healing Flask (${player.potions})`}
                title={`Healing Flask (${player.potions})`}
              >
                <PixelPadBackdrop theme={player.potions > 0 ? 'crimson' : 'cooldown'} />
                <FlaskActionIcon
                  empty={player.potions <= 0}
                  size={Math.round(btnSpec.icon * 1.05)}
                  className="relative z-10"
                />
                <span className="absolute bottom-1 right-1.5 z-20 font-mono text-[11px] font-bold leading-none tabular-nums text-white pixel-num-outline">
                  {player.potions}
                </span>
              </button>

              <button
                type="button"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  sfx.playUiClick();
                  triggerHaptic(16);
                  onTriggerAction('interact', player.aimAngle);
                }}
                style={{ width: `${btnSpec.util + 4}px`, height: `${btnSpec.util + 4}px` }}
                className="pixel-pad-btn"
                aria-label="Interact"
                title="Interact"
              >
                <PixelPadBackdrop
                  theme={interactDanger ? 'crimson' : nearInteractable ? 'azure' : 'stone'}
                  active={interactDanger || nearInteractable}
                />
                <InteractActionIcon
                  tone={interactDanger ? 'danger' : nearInteractable ? 'normal' : 'idle'}
                  size={Math.round(btnSpec.icon * 1.05)}
                  className="relative z-10"
                />
              </button>
            </div>
          </div>
        )}

        {/* Landscape Wing: Flask + Interact stacked vertically beside Combat Arc */}
        {isLandscapeMobile && (
          <div className="flex flex-col items-center gap-3.5 pb-1">
            <button
              type="button"
              onTouchStart={(e) => {
                e.stopPropagation();
                if (player.potions > 0) {
                  sfx.playHeal();
                  triggerHaptic(20);
                  onTriggerAction('potion', player.aimAngle);
                }
              }}
              style={{ width: `${btnSpec.util + 4}px`, height: `${btnSpec.util + 4}px` }}
              className="pixel-pad-btn"
              aria-label={`Healing Flask (${player.potions})`}
              title={`Healing Flask (${player.potions})`}
            >
              <PixelPadBackdrop theme={player.potions > 0 ? 'crimson' : 'cooldown'} />
              <FlaskActionIcon
                empty={player.potions <= 0}
                size={Math.round(btnSpec.icon * 1.05)}
                className="relative z-10"
              />
              <span className="absolute bottom-1 right-1.5 z-20 font-mono text-[11px] font-bold leading-none tabular-nums text-white pixel-num-outline">
                {player.potions}
              </span>
            </button>

            <button
              type="button"
              onTouchStart={(e) => {
                e.stopPropagation();
                sfx.playUiClick();
                triggerHaptic(16);
                onTriggerAction('interact', player.aimAngle);
              }}
              style={{ width: `${btnSpec.util + 4}px`, height: `${btnSpec.util + 4}px` }}
              className="pixel-pad-btn"
              aria-label="Interact"
              title="Interact"
            >
              <PixelPadBackdrop
                theme={interactDanger ? 'crimson' : nearInteractable ? 'azure' : 'stone'}
                active={interactDanger || nearInteractable}
              />
              <InteractActionIcon
                tone={interactDanger ? 'danger' : nearInteractable ? 'normal' : 'idle'}
                size={Math.round(btnSpec.icon * 1.05)}
                className="relative z-10"
              />
            </button>
          </div>
        )}

        {/* Combat Arc: Attack + Tactical + Ult + Dash with generous radial gaps */}
        <div
          style={{
            width: `${arcDims.width}px`,
            height: `${arcDims.height}px`,
          }}
          className="relative flex items-end justify-end"
        >
          {/* Skill 1: Tactical - Hold & Drag to Aim */}
          <button
            type="button"
            onTouchStart={(e) => handleAbilityTouchStart('tactical', e)}
            onTouchMove={handleAbilityTouchMove}
            onTouchEnd={(e) => handleAbilityTouchEnd(e, false)}
            onTouchCancel={(e) => handleAbilityTouchEnd(e, true)}
            style={{
              width: `${btnSpec.skill}px`,
              height: `${btnSpec.skill}px`,
              bottom: '4px',
              left: '0px',
            }}
            className={`!absolute pixel-pad-btn ${
              skillWheelUi?.action === 'tactical' ? 'pixel-pad-btn-aim' : ''
            }`}
            aria-label={tacticalLabel}
            title={tacticalLabel}
          >
            <PixelPadBackdrop
              theme={
                skillWheelUi?.action === 'tactical'
                  ? 'azure'
                  : isSilenced
                  ? 'silenced'
                  : tacSec > 0
                  ? 'cooldown'
                  : 'arcane'
              }
              active={skillWheelUi?.action === 'tactical' || isChanneling}
              customRim={
                skillWheelUi?.action === 'tactical' || isSilenced || tacSec > 0
                  ? undefined
                  : activeTactical.accentColor
              }
            />
            {activeTactical.source === 'scroll' ? (
              <ArcanistScrollIcon
                scrollId={activeTactical.id}
                size={Math.round(btnSpec.icon * 1.24)}
                className={`relative z-10 ${isSilenced || tacSec > 0 ? 'opacity-35 grayscale' : ''}`}
              />
            ) : (
              <TacticalSkillIcon
                tacticalId={activeTactical.id}
                color={activeTactical.accentColor}
                size={Math.round(btnSpec.icon * 1.18)}
                className={`relative z-10 ${isSilenced || tacSec > 0 ? 'opacity-35 grayscale' : ''}`}
              />
            )}
            {isSilenced ? (
              <SilencedLockPixelIcon
                size={Math.round(btnSpec.icon * 0.9)}
                className="absolute z-20"
              />
            ) : tacSec > 0 && !isChanneling ? (
              <span className="absolute z-20 font-mono text-base font-bold leading-none tabular-nums text-white pixel-num-outline">
                {tacSec}
              </span>
            ) : null}
          </button>

          {/* Skill 2: Ultimate - Hold & Drag to Aim */}
          <button
            type="button"
            onTouchStart={(e) => handleAbilityTouchStart('ult', e)}
            onTouchMove={handleAbilityTouchMove}
            onTouchEnd={(e) => handleAbilityTouchEnd(e, false)}
            onTouchCancel={(e) => handleAbilityTouchEnd(e, true)}
            style={{
              width: `${btnSpec.skill}px`,
              height: `${btnSpec.skill}px`,
              top: `${Math.round(arcDims.height * 0.08)}px`,
              left: `${Math.round(arcDims.width * 0.08)}px`,
            }}
            className={`!absolute pixel-pad-btn ${
              skillWheelUi?.action === 'ult' ? 'pixel-pad-btn-aim' : ''
            }`}
            aria-label={heroDef.ultName}
            title={heroDef.ultName}
          >
            <PixelPadBackdrop
              theme={
                isSilenced
                  ? 'silenced'
                  : ultSec > 0
                  ? 'cooldown'
                  : 'gold'
              }
              active={skillWheelUi?.action === 'ult'}
            />
            <UltimateSkillIcon
              heroClass={player.heroClass}
              size={Math.round(btnSpec.icon * 1.22)}
              className={`relative z-10 ${isSilenced || ultSec > 0 ? 'opacity-35 grayscale' : ''}`}
            />
            {isSilenced ? (
              <SilencedLockPixelIcon
                size={Math.round(btnSpec.icon * 0.9)}
                className="absolute z-20"
              />
            ) : ultSec > 0 ? (
              <span className="absolute z-20 font-mono text-base font-bold leading-none tabular-nums text-white pixel-num-outline">
                {ultSec}
              </span>
            ) : null}
          </button>

          {/* Dash Button (Anchored neatly above Attack inside the radial arc) */}
          <button
            type="button"
            onTouchStart={(e) => handleAbilityTouchStart('dash', e)}
            onTouchMove={handleAbilityTouchMove}
            onTouchEnd={(e) => handleAbilityTouchEnd(e, false)}
            onTouchCancel={(e) => handleAbilityTouchEnd(e, true)}
            style={{
              width: `${btnSpec.util + 6}px`,
              height: `${btnSpec.util + 6}px`,
              top: '0px',
              right: '4px',
            }}
            className={`!absolute pixel-pad-btn ${
              skillWheelUi?.action === 'dash' ? 'pixel-pad-btn-aim' : ''
            }`}
            aria-label="Dash Evasion"
            title="Dash Evasion"
          >
            <PixelPadBackdrop
              theme={dashSec > 0 ? 'cooldown' : 'gold'}
              active={skillWheelUi?.action === 'dash'}
            />
            <DashActionIcon
              size={Math.round(btnSpec.icon * 1.1)}
              className={`relative z-10 ${dashSec > 0 ? 'opacity-35 grayscale' : ''}`}
            />
            {dashSec > 0 && (
              <span className="absolute z-20 font-mono text-sm font-bold leading-none tabular-nums text-white pixel-num-outline">
                {dashSec}
              </span>
            )}
          </button>

          {/* Giant Primary Attack Button */}
          <button
            type="button"
            onTouchStart={handleAttackStart}
            onTouchEnd={handleAttackEnd}
            onTouchCancel={handleAttackEnd}
            style={{
              width: `${btnSpec.attack}px`,
              height: `${btnSpec.attack}px`,
            }}
            className={`pixel-pad-btn ${attackAiming ? 'pixel-pad-btn-aim' : ''}`}
            aria-label="Attack"
            title="Attack"
          >
            <PixelPadBackdrop theme="crimson" active={attackAiming} />
            <AttackActionIcon
              heroClass={player.heroClass}
              size={Math.round(btnSpec.attack * 0.48)}
              className="relative z-10"
            />
          </button>
        </div>
      </div>

      {/* MOBILE SKILL AIM WHEEL & CANCEL TARGET OVERLAY */}
      {skillWheelUi && (
        <>
          {/* Cancel Cast Drop Zone */}
          <div
            ref={cancelZoneRef}
            style={{ filter: 'drop-shadow(4px 4px 0 #050508)' }}
            className={`fixed right-44 sm:right-56 bottom-48 sm:bottom-56 z-30 w-18 h-18 flex items-center justify-center pointer-events-none transition-transform ${
              skillWheelUi.cancelled ? 'scale-115' : ''
            }`}
          >
            <PixelPadBackdrop
              theme={skillWheelUi.cancelled ? 'crimson' : 'cancel'}
              active={skillWheelUi.cancelled}
            />
            <CancelActionIcon size={26} className="relative z-10" />
          </div>

          {/* Floating Mini Pixel Skill Joystick Wheel centered on pressed skill button */}
          <div
            style={{
              position: 'fixed',
              left: `${skillWheelUi.originX}px`,
              top: `${skillWheelUi.originY}px`,
              width: '96px',
              height: '96px',
              marginLeft: '-48px',
              marginTop: '-48px',
              filter: 'drop-shadow(4px 4px 0 #050508)',
            }}
            className="z-30 flex items-center justify-center pointer-events-none"
          >
            <PixelJoystickSocketSvg active={skillWheelUi.cancelled} />
            <div
              style={{
                width: '30px',
                height: '30px',
                transform: `translate3d(${skillWheelUi.knobX}px, ${skillWheelUi.knobY}px, 0)`,
                filter: 'drop-shadow(2px 2px 0 #050508)',
              }}
              className="relative flex items-center justify-center"
            >
              <PixelJoystickKnobSvg
                active={!skillWheelUi.cancelled}
                tint={skillWheelUi.cancelled ? '#EF4444' : skillWheelUi.accentColor}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
