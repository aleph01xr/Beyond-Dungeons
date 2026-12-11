import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sfx } from '../client/sound.ts';
import { getMinecraftObfuscatedString } from '../client/dungeonDecorations.ts';

export const MinecraftObfuscatedText: React.FC<{ length?: number; className?: string }> = ({
  length = 12,
  className = '',
}) => {
  const [text, setText] = useState(() => getMinecraftObfuscatedString(length));

  useEffect(() => {
    const interval = setInterval(() => {
      setText(getMinecraftObfuscatedString(length, Date.now()));
    }, 50);
    return () => clearInterval(interval);
  }, [length]);

  return <span className={`font-mono tracking-widest text-[#FCD34D] drop-shadow ${className}`}>{text}</span>;
};
import { AdminPanel } from './AdminPanel.tsx';
import { ExpeditionGateModal } from './ExpeditionGateModal.tsx';
import { GameCanvas } from './GameCanvas.tsx';
import {
  TouchControls,
  loadSavedTouchSettings,
  saveTouchSettings,
  type TouchSettings,
} from './TouchControls.tsx';
import { TouchSettingsModal } from './TouchSettingsModal.tsx';
import { useFullscreenState } from '../client/fullscreen.ts';
import { CharacterInventoryModal } from './CharacterInventoryModal.tsx';
import { ExpandedMapModal } from './ExpandedMapModal.tsx';
import { CinematicIntroOverlay } from './CinematicIntroOverlay.tsx';
import { GameMenuModal } from './GameMenuModal.tsx';
import { VoiceHUD } from './VoiceHUD.tsx';
import { calculatePlayerStatProjections } from '../shared/statUtils.ts';
import {
  PixelCornerRivets,
  PixelCrownCrest,
  PixelDivider,
  PixelSkullCrest,
} from './PixelUiChrome.tsx';
import { RelicPixelFrame } from './RelicPixelIcon.tsx';
import { StatusPixelIcon } from './StatusPixelIcon.tsx';
import {
  HERO_CLASSES,
  MAX_ATTRIBUTE,
  MAX_LEVEL,
  RELIC_CATALOG,
  type ChatMessage,
  type ClientMessage,
  type DifficultyTier,
  type DungeonMap,
  type GameSnapshot,
  type HeroClassId,
  type PlayerInputState,
  type RoomSummary,
} from '../shared/types.ts';
import {
  collectEnemyActiveStatuses,
  collectPlayerActiveStatuses,
  getStatusEffectMeta,
} from '../shared/statusEffects.ts';
import {
  computeArcanistSpellDamage,
  getArcanistScrollDef,
} from '../shared/arcanist.ts';
import {
  findBestAutoTarget,
  getAbilityTargetSpec,
  getPrimaryAttackRange,
  resolveSkillSmartTarget,
  type AbilityAimState,
  type AimableAction,
} from '../shared/abilityTargeting.ts';
import {
  ARMAMENT_TUNING,
  resolveActiveTacticalDef,
  resolveActiveVestmentPassive,
} from '../shared/armaments.ts';
import { isShieldGainLocked } from '../shared/combatMechanics.ts';
import { TacticalSkillIcon } from './TacticalSkillIcon.tsx';
import { ArcanistScrollFrame, ArcanistScrollIcon } from './ArcanistScrollIcon.tsx';
import {
  AttackActionIcon,
  CancelActionIcon,
  DashActionIcon,
  FlaskActionIcon,
  InteractActionIcon,
  SilencedLockPixelIcon,
  UltimateSkillIcon,
} from './ActionPixelIcons.tsx';
import { StatIcon } from './StatIcon.tsx';
import {
  applyKeyboardToUnifiedInput,
  applyTouchStickToUnifiedInput,
  isEditableEventTarget,
} from '../client/desktopInput.ts';
import type { PingDiagnostics } from '../client/networkStats.ts';
import {
  COMBAT_STAT_COLORS,
  PRIMARY_STAT_ORDER,
  PRIMARY_STAT_THEME,
} from '../shared/statTheme.ts';

interface DungeonRunViewProps {
  authToken: string;
  playerId: string;
  map: DungeonMap;
  snapshot: GameSnapshot;
  latestSnapshotRef: React.MutableRefObject<GameSnapshot | null>;
  chatMessages: ChatMessage[];
  onSendInput: (input: PlayerInputState) => void;
  onTriggerAction: (
    action: 'tactical' | 'ult' | 'potion' | 'interact' | 'dash',
    aimAngle: number,
    opts?: { aimDistance?: number; explicitAim?: boolean }
  ) => void;
  onSelectRelic: (relicId: string) => void;
  onCloseChest?: () => void;
  onChangeClass: (heroClass: HeroClassId) => void;
  onSendPing: (label: string, x: number, y: number) => void;
  onSendChat: (text: string) => void;
  onRestartRun: () => void;
  onLeaveRoom: () => void;
  onSendAdminCommand?: (msg: ClientMessage) => void;
  pingMs?: number;
  pingDiagnostics?: PingDiagnostics;
  latestInputSeqRef?: React.MutableRefObject<number>;
  pingMsRef?: React.MutableRefObject<number>;
  onCreateRoom?: (opts: {
    name: string;
    difficulty: DifficultyTier;
    seed?: number;
    heroClass: HeroClassId;
  }) => void;
  onJoinRoom?: (roomId: string, heroClass: HeroClassId) => void;
  onReturnToTavern?: () => void;
  onReturnToPartyLobby?: () => void;
  errorBanner?: string | null;
  onDismissError?: () => void;
  rooms?: RoomSummary[];
}

export const DungeonRunView: React.FC<DungeonRunViewProps> = ({
  authToken,
  playerId,
  map,
  snapshot,
  latestSnapshotRef,
  chatMessages,
  onSendInput,
  onTriggerAction,
  onSelectRelic,
  onCloseChest,
  onChangeClass,
  onSendPing,
  onSendChat,
  onRestartRun,
  onLeaveRoom,
  onSendAdminCommand,
  pingMs = 18,
  pingDiagnostics,
  latestInputSeqRef,
  pingMsRef,
  onCreateRoom,
  onJoinRoom,
  onReturnToTavern,
  onReturnToPartyLobby,
  errorBanner,
  onDismissError,
  rooms = [],
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [chatFocused, setChatFocused] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [expeditionGateOpen, setExpeditionGateOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [attributesModalOpen, setAttributesModalOpen] = useState(false);
  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<'stats' | 'audio' | 'touch'>('stats');
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [expandedMapOpen, setExpandedMapOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [npcDialogueAnchor, setNpcDialogueAnchor] = useState<{
    npcId: string;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [isMuted, setIsMuted] = useState(() => sfx.isMuted());
  const [isFullscreen, toggleFullscreen] = useFullscreenState();
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const lastSystemChatIdRef = useRef<string | null>(
    chatMessages.length > 0 ? chatMessages[chatMessages.length - 1].id : null
  );

  useEffect(() => {
    if (chatMessages.length === 0) return;
    const latest = chatMessages[chatMessages.length - 1];
    if (latest.id !== lastSystemChatIdRef.current) {
      lastSystemChatIdRef.current = latest.id;
      if (
        latest.system &&
        (latest.text.includes('disconnected') ||
          latest.text.includes('reconnected') ||
          latest.text.includes('Host ownership') ||
          latest.text.includes('started the expedition'))
      ) {
        setPartyNotice(latest.text);
      }
    }
  }, [chatMessages]);

  useEffect(() => {
    if (!partyNotice) return;
    const t = window.setTimeout(() => setPartyNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [partyNotice]);

  // Cinematic Chapter & Floor Introductions (synchronized to map.floor to prevent stale biome races)
  const [cinematicIntro, setCinematicIntro] = useState<{
    transitionId: number;
    floor: number;
    biome: string;
    biomeTitle: string;
    difficulty: DifficultyTier;
    isInitialChapterEntry: boolean;
  } | null>(null);

  const lastSeenFloorRef = useRef<number>(0);
  const hasSeenChapter1Ref = useRef<boolean>(false);
  const transitionSeqRef = useRef<number>(0);

  const currentFloor = snapshot.floor !== undefined ? snapshot.floor : map.floor;
  const isTavern =
    map.floor === 0 || snapshot.floor === 0 || snapshot.roomId === 'TAVERN-HUB';
  const isOpenWorld =
    snapshot.roomMode === 'open_world' ||
    snapshot.roomId === 'OPEN-WORLD' ||
    map.biome === 'overworld';

  useEffect(() => {
    if (currentFloor === 0 || map.floor === 0 || isOpenWorld) {
      // In Tavern Hub or Open World: reset chapter/floor transition trackers
      hasSeenChapter1Ref.current = false;
      lastSeenFloorRef.current = 0;
      setCinematicIntro(null);
      return;
    }

    // Wait until DungeonMap and Snapshot agree on the floor so biomeTitle/biome always match the new level
    if (map.floor !== currentFloor || map.floor <= 0) {
      return;
    }

    if (map.floor !== lastSeenFloorRef.current) {
      const prevFloor = lastSeenFloorRef.current;
      lastSeenFloorRef.current = map.floor;
      const isInitialChapterEntry = map.floor === 1 && !hasSeenChapter1Ref.current;
      if (map.floor === 1) {
        hasSeenChapter1Ref.current = true;
      }
      transitionSeqRef.current += 1;
      sfx.playFloorTransition(map.floor, map.biome);
      setCinematicIntro({
        transitionId: transitionSeqRef.current,
        floor: map.floor,
        biome: map.biome,
        biomeTitle: map.biomeTitle || `Floor ${map.floor}`,
        difficulty: snapshot.difficulty,
        isInitialChapterEntry: isInitialChapterEntry && prevFloor <= 0,
      });
    }
  }, [currentFloor, isOpenWorld, map.biome, map.biomeTitle, map.floor, snapshot.difficulty]);

  const handleDismissIntro = useCallback(() => {
    setCinematicIntro(null);
  }, []);

  // Touch settings & visibility
  const [touchSettings, setTouchSettings] = useState<TouchSettings>(() => loadSavedTouchSettings());
  const [touchSettingsOpen, setTouchSettingsOpen] = useState(false);
  const [forceTouchGamepad, setForceTouchGamepad] = useState<boolean>(() => {
    try {
      return localStorage.getItem('beyond_force_touch') === 'true';
    } catch {
      return false;
    }
  });

  const me =
    snapshot.players.find((p) => p.id === playerId) || snapshot.players[0];
  const meXQuantized = me ? Math.round(me.x / 16) * 16 : 0;
  const meYQuantized = me ? Math.round(me.y / 16) * 16 : 0;
  const currentOverworldRegion = useMemo(() => {
    if (!isOpenWorld || !me || !map.regions || map.regions.length === 0) return null;
    let best: (typeof map.regions)[number] | null = null;
    let bestDist = Infinity;
    for (const r of map.regions) {
      const d = Math.hypot(me.x - r.x, me.y - r.y);
      if (d <= r.radius && d < bestDist) {
        best = r;
        bestDist = d;
      }
    }
    return best;
  }, [isOpenWorld, meXQuantized, meYQuantized, me, map.regions]);
  const [regionArrival, setRegionArrival] = useState<{ name: string; subtitle: string; color: string } | null>(null);
  const lastRegionIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpenWorld) {
      lastRegionIdRef.current = null;
      setRegionArrival(null);
      return;
    }
    const nextId = currentOverworldRegion?.id ?? null;
    if (nextId && nextId !== lastRegionIdRef.current) {
      const hadPrev = lastRegionIdRef.current !== null;
      lastRegionIdRef.current = nextId;
      if (hadPrev && currentOverworldRegion) {
        setRegionArrival({
          name: currentOverworldRegion.name,
          subtitle: currentOverworldRegion.subtitle,
          color: currentOverworldRegion.accentColor,
        });
        const timer = window.setTimeout(() => setRegionArrival(null), 2600);
        return () => window.clearTimeout(timer);
      }
    }
  }, [isOpenWorld, currentOverworldRegion]);
  const voiceMyPos = useMemo(
    () => ({ x: meXQuantized, y: meYQuantized }),
    [meXQuantized, meYQuantized]
  );
  const otherPlayersKey = snapshot.players
    .filter((p) => p.id !== playerId)
    .map((p) => `${p.id}:${p.username}`)
    .join(',');
  const voiceOtherPlayers = useMemo(
    () =>
      snapshot.players
        .filter((p) => p.id !== playerId)
        .map((p) => ({ id: p.id, x: p.x, y: p.y, username: p.username })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [otherPlayersKey]
  );
  const hasLootModalOpen = Boolean(
    me &&
      snapshot.status === 'playing' &&
      (me.pendingRelicChoices.length > 0 || (me.pendingScrollChoices?.length ?? 0) > 0)
  );

  const handleCloseLootChest = useCallback(() => {
    sfx.playUiClick();
    if (onCloseChest) {
      onCloseChest();
    } else {
      onSendAdminCommand?.({ type: 'player:close_chest' });
    }
  }, [onCloseChest, onSendAdminCommand]);

  const handleCloseLootChestRef = useRef(handleCloseLootChest);
  handleCloseLootChestRef.current = handleCloseLootChest;

  const hasNpcDialogueOpen = Boolean(me?.npcDialogue);
  const npcDialogueOptionsRef = useRef(me?.npcDialogue?.options);
  npcDialogueOptionsRef.current = me?.npcDialogue?.options;
  const onSendAdminCommandRef = useRef(onSendAdminCommand);
  onSendAdminCommandRef.current = onSendAdminCommand;

  const modalStateRef = useRef({
    adminPanelOpen,
    touchSettingsOpen,
    expeditionGateOpen,
    inventoryModalOpen,
    attributesModalOpen,
    expandedMapOpen,
    chatOpen,
    pauseOpen,
    hasLootModalOpen,
    hasNpcDialogueOpen,
    hasCinematic: Boolean(cinematicIntro),
    status: snapshot.status,
  });
  modalStateRef.current = {
    adminPanelOpen,
    touchSettingsOpen,
    expeditionGateOpen,
    inventoryModalOpen,
    attributesModalOpen,
    expandedMapOpen,
    chatOpen,
    pauseOpen,
    hasLootModalOpen,
    hasNpcDialogueOpen,
    hasCinematic: Boolean(cinematicIntro),
    status: snapshot.status,
  };

  // Hotkeys [I] Inventory, [M] Map, [P] Attributes, [Esc] Cancel Aim / Close Modal / Dialogue / Menu
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableEventTarget(e.target)) {
        if (e.key === 'Escape' && e.target instanceof HTMLElement) {
          e.target.blur();
        }
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'escape') {
        const curAim = abilityAimRef.current;
        if (curAim && curAim.source !== 'touch') {
          // Let GameCanvas cancel the active desktop ability aim first
          return;
        }
        const st = modalStateRef.current;
        if (st.hasLootModalOpen) {
          handleCloseLootChestRef.current();
          return;
        }
        sfx.playUiClick();
        if (st.adminPanelOpen) setAdminPanelOpen(false);
        else if (st.touchSettingsOpen) setTouchSettingsOpen(false);
        else if (st.expeditionGateOpen) setExpeditionGateOpen(false);
        else if (st.inventoryModalOpen) setInventoryModalOpen(false);
        else if (st.attributesModalOpen) setAttributesModalOpen(false);
        else if (st.expandedMapOpen) setExpandedMapOpen(false);
        else if (st.chatOpen) setChatOpen(false);
        else if (st.pauseOpen) setPauseOpen(false);
        else if (st.hasNpcDialogueOpen) {
          onSendAdminCommandRef.current?.({ type: 'player:dialogue_close' });
        } else if (st.status === 'playing' && !st.hasCinematic) setPauseOpen(true);
        return;
      }

      const dlgOpts = npcDialogueOptionsRef.current;
      if (dlgOpts && dlgOpts.length > 0 && (k === '1' || k === '2')) {
        const opt = dlgOpts[k === '1' ? 0 : 1];
        if (opt) {
          e.preventDefault();
          e.stopPropagation();
          sfx.playUiClick('confirm');
          if (opt.id === 'reset_stats') {
            onSendAdminCommandRef.current?.({ type: 'player:reset_attributes' });
          } else if (opt.id === 'goodbye') {
            onSendAdminCommandRef.current?.({ type: 'player:dialogue_close' });
          } else {
            onSendAdminCommandRef.current?.({ type: 'player:dialogue_pick', optionId: opt.id });
          }
          return;
        }
      }

      if (k === 'i') {
        sfx.playUiClick();
        setInventoryModalOpen((v) => !v);
      } else if (k === 'm') {
        sfx.playUiClick();
        setExpandedMapOpen((v) => !v);
      } else if (k === 'p') {
        sfx.playUiClick();
        setAttributesModalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Detect touch device or allow explicit toggle
  const [isTouchDevice, setIsTouchDevice] = useState(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  });

  useEffect(() => {
    const checkTouch = () => {
      if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
        setIsTouchDevice(true);
      }
    };
    window.addEventListener('touchstart', checkTouch, { once: true });
    return () => window.removeEventListener('touchstart', checkTouch);
  }, []);

  // Floor-specific Procedural Ambience (Floor 0 Tavern Hearth + Lute, Floors 1–10 Dungeon Biomes)
  useEffect(() => {
    const activeFloor = snapshot.floor ?? map.floor;
    const activeBiome = map.biome;
    sfx.unlockAudio();
    sfx.startFloorAmbience(activeFloor, activeBiome);

    const handleInteraction = () => {
      sfx.unlockAudio();
      sfx.startFloorAmbience(activeFloor, activeBiome);
    };
    window.addEventListener('pointerdown', handleInteraction, { once: true });
    window.addEventListener('keydown', handleInteraction, { once: true });

    return () => {
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
      sfx.stopFloorAmbience();
    };
  }, [map.floor, map.biome, snapshot.floor]);

  const handleUpdateTouchSettings = (newSettings: TouchSettings) => {
    setTouchSettings(newSettings);
    saveTouchSettings(newSettings);
  };

  const handleToggleForceGamepad = (forced: boolean) => {
    setForceTouchGamepad(forced);
    try {
      localStorage.setItem('beyond_force_touch', String(forced));
    } catch {
      // ignore
    }
  };

  const boss = isOpenWorld ? undefined : snapshot.enemies.find((e) => e.kind === 'boss');

  const nearPortal = Boolean(
    !isOpenWorld &&
      me &&
      Math.hypot(map.portalPos.x - me.x, map.portalPos.y - me.y) <= 80
  );

  // Check if player is near any chest, shrine, NPC, or portal
  const nearInteractable = Boolean(
    me &&
      (nearPortal ||
        snapshot.props.some((pr) => {
          if (Math.hypot(pr.x - me.x, pr.y - me.y) > 64) return false;
          if (!pr.opened) return true;
          if (pr.kind === 'relic_chest') {
            const relicDone = Boolean(pr.claimedRelicPlayerIds?.includes(me.id));
            const hasUnclaimedScroll = Boolean(
              me.heroClass === 'arcanist' &&
                pr.scrollChoicesByPlayer?.[me.id]?.length &&
                !pr.claimedScrollPlayerIds?.includes(me.id)
            );
            return !relicDone || hasUnclaimedScroll || me.activeChestPropId === pr.id;
          }
          if (pr.kind === 'chest') {
            const hasUnclaimedScroll = Boolean(
              me.heroClass === 'arcanist' &&
                pr.scrollChoicesByPlayer?.[me.id]?.length &&
                !pr.claimedScrollPlayerIds?.includes(me.id)
            );
            return !pr.chestGoldClaimed || hasUnclaimedScroll || me.activeChestPropId === pr.id;
          }
          return false;
        }) ||
        snapshot.npcs?.some(
          (n) => Math.hypot(n.x - me.x, n.y - me.y) <= 68
        ) ||
        snapshot.trainingDummies?.some(
          (d) => Math.hypot(d.x - me.x, d.y - me.y) <= 72
        ) ||
        (!isOpenWorld &&
          snapshot.bossDefeated &&
          Math.hypot(map.portalPos.x - me.x, map.portalPos.y - me.y) <= 68))
  );
  // Reserved for future dangerous/cursed interactions (renders red '?' icon & pad)
  const nearDangerousInteractable = false;

  const isTavernRef = useRef(isTavern);
  isTavernRef.current = isTavern;
  const nearPortalRef = useRef(nearPortal);
  nearPortalRef.current = nearPortal;

  const handleTriggerActionWithPortal = useCallback(
    (
      action: 'tactical' | 'ult' | 'potion' | 'interact' | 'dash',
      aimAngle: number,
      opts?: { aimDistance?: number; explicitAim?: boolean }
    ) => {
      if (action === 'interact' && isTavernRef.current && nearPortalRef.current) {
        sfx.playUiClick();
        setExpeditionGateOpen(true);
        return;
      }
      onTriggerAction(action, aimAngle, opts);
    },
    [onTriggerAction]
  );

  const handleCopyCode = () => {
    sfx.playUiClick();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(snapshot.roomId).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    onSendChat(chatDraft.trim());
    setChatDraft('');
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const myDef = me ? HERO_CLASSES[me.heroClass] : HERO_CLASSES.vanguard;
  const equippedScroll =
    me?.heroClass === 'arcanist' ? getArcanistScrollDef(me.equippedScrollId) : null;
  const activeTactical = me
    ? resolveActiveTacticalDef(me.heroClass, me.equippedWeapon, me.equippedScrollId)
    : resolveActiveTacticalDef('vanguard', null, null);
  const myShieldLocked = Boolean(me && isShieldGainLocked(me));
  const myActivePassive = me
    ? me.activePassiveId || resolveActiveVestmentPassive(me.heroClass, me.equippedVestment)
    : 'iron_will';
  const isChronoSuspended = Boolean(me && (me.chronoSuspendedMs || 0) > 0);
  const isChannelingDisintegration = Boolean(me?.disintegrationState?.active);
  const tacSec = me ? Math.ceil(me.skillCooldownMs / 1000) : 0;
  const ultSec = me ? Math.ceil(me.ultCooldownMs / 1000) : 0;
  const dashSec = me ? Math.ceil((me.dashCooldownMs || 0) / 1000) : 0;
  const isSilenced = Boolean(me && me.statuses && me.statuses.some((s) => s.type === 'silenced'));

  // Unified input state ref - prevents keyboard and touch inputs from clobbering each other
  const unifiedInputRef = useRef<PlayerInputState>({
    up: false,
    down: false,
    left: false,
    right: false,
    attack: false,
    aimAngle: 0,
    stickX: 0,
    stickY: 0,
  });
  const touchStickActiveRef = useRef(false);

  // Touch gamepad handlers
  const handleStickMove = (stickX: number, stickY: number, aimAngle?: number) => {
    const cur = unifiedInputRef.current;
    touchStickActiveRef.current = applyTouchStickToUnifiedInput(
      cur,
      stickX,
      stickY,
      aimAngle
    );
    onSendInput({ ...cur });
  };

  const handleAttackPress = (
    pressed: boolean,
    aimAngle?: number,
    autoTarget = true
  ) => {
    const cur = unifiedInputRef.current;
    cur.attack = pressed;
    cur.autoTarget = autoTarget;
    cur.manualAim = !autoTarget;
    if (typeof aimAngle === 'number' && Number.isFinite(aimAngle)) {
      cur.aimAngle = aimAngle;
    }
    onSendInput({ ...cur });
  };

  // Keyboard input handler from GameCanvas
  const handleKeyboardInput = useCallback(
    (keys: {
      up: boolean;
      down: boolean;
      left: boolean;
      right: boolean;
      attack: boolean;
      aimAngle: number;
      autoTarget?: boolean;
      manualAim?: boolean;
    }) => {
      const cur = unifiedInputRef.current;
      applyKeyboardToUnifiedInput(cur, keys, touchStickActiveRef.current);
      onSendInput({ ...cur });
    },
    [onSendInput]
  );

  const abilityAimRef = useRef<AbilityAimState | null>(null);
  const desktopCancelZoneRef = useRef<HTMLDivElement | null>(null);
  const [activeAimUi, setActiveAimUi] = useState<{
    action: AimableAction;
    cancelled: boolean;
    source: 'touch' | 'mouse' | 'keyboard';
  } | null>(null);

  const controlsBlocked = Boolean(
    chatFocused ||
      pauseOpen ||
      inventoryModalOpen ||
      attributesModalOpen ||
      expandedMapOpen ||
      expeditionGateOpen ||
      adminPanelOpen ||
      touchSettingsOpen ||
      cinematicIntro ||
      (me &&
        (me.pendingRelicChoices.length > 0 ||
          (me.pendingScrollChoices?.length ?? 0) > 0)) ||
      snapshot.status !== 'playing'
  );

  const startDesktopButtonAim = (
    action: AimableAction,
    clientX?: number,
    clientY?: number
  ) => {
    if (controlsBlocked || !me || me.downed) return;
    if (action !== 'dash' && isSilenced) {
      sfx.playUiClick();
      return;
    }
    if (action === 'tactical' && (me.skillCooldownMs > 0 || me.spellCastState || me.disintegrationState?.active || isChronoSuspended)) return;
    if (action === 'ult' && me.ultCooldownMs > 0) return;
    if (action === 'dash' && (me.dashCooldownMs || 0) > 0) return;

    const spec = getAbilityTargetSpec(
      me.heroClass,
      action,
      me.equippedScrollId,
      me.equippedWeapon
    );
    const liveSnap = latestSnapshotRef.current;
    const liveMe = liveSnap?.players.find((p) => p.id === playerId) || me;
    const pvpPlayers = liveSnap?.pvpEnabled
      ? liveSnap.players
          .filter(
            (p) =>
              p.id !== liveMe.id &&
              p.connected &&
              !p.downed &&
              (p.spawnProtectionMs || 0) <= 0
          )
          .map((p) => ({ id: p.id, x: p.x, y: p.y, radius: 14 }))
      : undefined;
    const smart = resolveSkillSmartTarget({
      spec,
      playerX: liveMe.x,
      playerY: liveMe.y,
      fallbackAngle: unifiedInputRef.current.aimAngle ?? liveMe.aimAngle ?? 0,
      fallbackDistance: spec.defaultDist,
      preferCursorCone: false,
      allowFullRangeFallback: true,
      map,
      props: liveSnap?.props,
      enemies: liveSnap?.enemies ?? [],
      pvpPlayers,
      trainingDummies: liveSnap?.trainingDummies,
    });
    abilityAimRef.current = {
      action,
      source: 'mouse',
      aimAngle: smart.aimAngle,
      magnitude: spec.range > 0 ? Math.min(1, smart.aimDistance / spec.range) : 1,
      aimDistance: smart.aimDistance,
      cancelled: false,
      originClientX: clientX,
      originClientY: clientY,
      hasDragged: clientX === undefined || clientY === undefined,
    };
    setActiveAimUi({ action, cancelled: false, source: 'mouse' });
  };

  return (
    <div className="fixed inset-0 w-full h-[100dvh] overflow-hidden select-none bg-[#111219] touch-none pt-safe pb-safe pl-safe pr-safe">
      {/* 60 FPS Pixel-Art Canvas */}
      <GameCanvas
        playerId={playerId}
        map={map}
        latestSnapshotRef={latestSnapshotRef}
        localInputRef={unifiedInputRef}
        latestInputSeqRef={latestInputSeqRef}
        pingMsRef={pingMsRef}
        abilityAimRef={abilityAimRef}
        desktopCancelZoneRef={desktopCancelZoneRef}
        onAbilityAimUiChange={setActiveAimUi}
        onSendKeyboardInput={handleKeyboardInput}
        onTriggerAction={handleTriggerActionWithPortal}
        onSendPing={onSendPing}
        onSendCommand={onSendAdminCommand}
        onNpcDialogueAnchor={setNpcDialogueAnchor}
        chatFocused={chatFocused}
        controlsBlocked={controlsBlocked}
      />

      {/* Top Header HUD */}
      <header className="pointer-events-none fixed top-0 inset-x-0 z-10 flex items-center justify-between gap-1.5 sm:gap-2 px-1.5 sm:px-5 py-1.5 sm:py-2.5 pt-safe">
        {/* Left: Pixel-Art Floor / Region Title Plaque */}
        <div className="pointer-events-auto pixel-plaque flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-sm font-display tabular-nums text-[#E4E2F0] min-w-0 shrink">
          {/* Crisp 16x16 Pixel Mode Icon */}
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            shapeRendering="crispEdges"
            className="pixelated shrink-0"
            aria-hidden="true"
          >
            {isTavern ? (
              <>
                <rect x="4" y="3" width="7" height="2" fill="#FEF08A" />
                <rect x="4" y="5" width="7" height="8" fill="#B45309" />
                <rect x="5" y="6" width="5" height="6" fill="#D97706" />
                <rect x="11" y="6" width="2" height="5" fill="#92400E" />
                <rect x="4" y="13" width="7" height="1" fill="#78350F" />
              </>
            ) : isOpenWorld ? (
              <>
                <rect x="11" y="2" width="2" height="2" fill="#E2E8F0" />
                <rect x="9" y="4" width="2" height="2" fill="#E2E8F0" />
                <rect x="7" y="6" width="2" height="2" fill="#CBD5E1" />
                <rect x="3" y="2" width="2" height="2" fill="#FCA5A5" />
                <rect x="5" y="4" width="2" height="2" fill="#FCA5A5" />
                <rect x="5" y="8" width="2" height="2" fill="#CBD5E1" />
                <rect x="9" y="8" width="2" height="2" fill="#CBD5E1" />
                <rect x="3" y="10" width="3" height="2" fill="#D9AA52" />
                <rect x="10" y="10" width="3" height="2" fill="#D9AA52" />
                <rect x="2" y="12" width="2" height="2" fill="#92400E" />
                <rect x="12" y="12" width="2" height="2" fill="#92400E" />
              </>
            ) : (
              <>
                <rect x="6" y="1" width="4" height="2" fill="#FDE047" />
                <rect x="5" y="3" width="6" height="3" fill="#F59E0B" />
                <rect x="7" y="4" width="2" height="2" fill="#FFFBEB" />
                <rect x="4" y="6" width="8" height="2" fill="#94A3B8" />
                <rect x="5" y="8" width="6" height="5" fill="#55535F" />
                <rect x="6" y="9" width="4" height="4" fill="#181722" />
                <rect x="3" y="13" width="10" height="2" fill="#67647A" />
              </>
            )}
          </svg>

          {isTavern ? (
            <>
              <span className="font-display text-xs sm:text-base text-[#FCD34D] font-bold tracking-wide whitespace-nowrap [text-shadow:2px_2px_0_#09080E]">
                TAVERN
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#78768A]">·</span>
              <span className="hidden sm:inline text-emerald-400 font-bold text-xs tracking-wide [text-shadow:1px_1px_0_#09080E]">
                HUB
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#78768A]">·</span>
              <span className="hidden sm:inline text-[#BDBACF] text-xs">
                {snapshot.players.length} {snapshot.players.length === 1 ? 'Adventurer' : 'Adventurers'}
              </span>
            </>
          ) : isOpenWorld ? (
            <>
              <span className="hidden sm:inline font-display text-base text-white font-bold tracking-wide whitespace-nowrap [text-shadow:2px_2px_0_#09080E]">
                {(map.biomeTitle || 'Verdant Borderlands').toUpperCase()}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#78768A]">·</span>
              <span
                className="hidden sm:inline font-bold text-xs whitespace-nowrap [text-shadow:1px_1px_0_#09080E]"
                style={{ color: currentOverworldRegion?.accentColor || '#A7F3D0' }}
              >
                {(currentOverworldRegion?.name || 'Borderlands').toUpperCase()}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#78768A]">·</span>
              <span className="text-[#FCA5A5] font-bold text-[11px] sm:text-xs whitespace-nowrap [text-shadow:1px_1px_0_#09080E]">
                <span className="sm:hidden">PVP</span>
                <span className="hidden sm:inline">OPEN PVP</span>
              </span>
              <span aria-hidden="true" className="text-[#78768A]">·</span>
              <span className="text-[#FCD34D] text-[11px] sm:text-xs font-bold whitespace-nowrap [text-shadow:1px_1px_0_#09080E]">
                {me?.level >= MAX_LEVEL ? 'MAX' : `LV.${me?.level || 1}`}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#78768A]">·</span>
              <span className="hidden sm:inline text-[#BDBACF] text-xs whitespace-nowrap">
                {snapshot.players.length} Online
              </span>
              <span aria-hidden="true" className="hidden md:inline text-[#78768A]">·</span>
              <span className="hidden md:inline text-[#FB7185] font-bold text-xs whitespace-nowrap">
                PvP Kills {me?.kills || 0}
              </span>
            </>
          ) : (
            <>
              <span className="font-display text-xs sm:text-base text-[#FDE68A] font-bold flex items-center gap-1.5 leading-none whitespace-nowrap tracking-wide [text-shadow:2px_2px_0_#09080E]">
                <span className="hidden sm:inline">FLOOR {snapshot.floor}:</span>
                <span className="sm:hidden">F{snapshot.floor}</span>
                <span className="hidden sm:inline text-white truncate max-w-none">
                  {map.biomeTitle.toUpperCase()}
                </span>
              </span>
              <span aria-hidden="true" className="text-[#78768A]">·</span>
              <span className="text-[#FCD34D] text-[11px] sm:text-xs font-bold whitespace-nowrap [text-shadow:1px_1px_0_#09080E]">
                {me?.level >= MAX_LEVEL ? 'MAX' : `LV.${me?.level || 1}`}
              </span>
              <span aria-hidden="true" className="text-[#78768A]">·</span>
              <span className="tabular-nums text-[11px] sm:text-xs text-[#E4E2F0]">{formatTime(snapshot.elapsedSec)}</span>
              {(snapshot.combatRoomsTotal ?? 0) > 0 && (
                <>
                  <span aria-hidden="true" className="hidden md:inline text-[#78768A]">·</span>
                  <span
                    className={`hidden md:inline tabular-nums text-xs ${
                      (snapshot.combatRoomsCleared ?? 0) >= (snapshot.combatRoomsTotal ?? 0)
                        ? 'text-emerald-400 font-bold'
                        : 'text-[#BDBACF]'
                    }`}
                  >
                    Rooms {snapshot.combatRoomsCleared ?? 0}/{snapshot.combatRoomsTotal ?? 0}
                  </span>
                </>
              )}
              {snapshot.bossDefeated ? (
                <>
                  <span aria-hidden="true" className="hidden lg:inline text-[#78768A]">·</span>
                  <span className="hidden lg:inline text-xs text-emerald-400 font-bold">
                    Portal Open
                  </span>
                </>
              ) : !snapshot.bossRoomCleared && (snapshot.bossWards ?? 0) === 0 && snapshot.floor > 0 ? (
                <>
                  <span aria-hidden="true" className="hidden lg:inline text-[#78768A]">·</span>
                  <span className="hidden lg:inline text-xs text-rose-400 font-bold">
                    Boss Vulnerable
                  </span>
                </>
              ) : (snapshot.bossWards ?? 0) > 0 ? (
                <>
                  <span aria-hidden="true" className="hidden lg:inline text-[#78768A]">·</span>
                  <span className="hidden lg:inline tabular-nums text-xs text-amber-300 font-bold">
                    Wards {snapshot.bossWards}
                  </span>
                </>
              ) : null}
            </>
          )}
        </div>

        {/* Right: Clean HUD Action Strip */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto custom-scrollbar max-w-[82vw] sm:max-w-none shrink-0 py-0.5 font-mono">
          {isTavern && (
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setExpeditionGateOpen(true);
              }}
              className="stone-button stone-button-gold text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] py-1 px-2.5 whitespace-nowrap shrink-0"
              title="Open Expedition Gate"
            >
              <span className="hidden sm:inline">Expedition Gate</span>
              <span className="sm:hidden">Gate</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sfx.playUiClick();
              setExpandedMapOpen(true);
            }}
            className="stone-button stone-button-dark text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] py-1 px-2.5 shrink-0"
            title="Map [M]"
          >
            <span className="hidden sm:inline">[M] Map</span>
            <span className="sm:hidden">Map</span>
          </button>

          {me && (
            <>
              <button
                type="button"
                onClick={() => {
                  sfx.playUiClick();
                  setInventoryModalOpen(true);
                }}
                className="stone-button stone-button-dark text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] relative flex items-center gap-1 py-1 px-2.5 shrink-0"
                title="Inventory & Loadout [I]"
              >
                <span className="hidden sm:inline">[I] Inv</span>
                <span className="sm:hidden">Inv</span>
                {me.relics && me.relics.length > 0 && (
                  <span className="bg-[#252336] px-1 py-0.2 border border-[#353442] text-[#FCD34D] text-[9px] font-mono font-bold">
                    {me.relics.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  sfx.playUiClick();
                  setAttributesModalOpen(true);
                }}
                className="stone-button stone-button-dark text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] relative py-1 px-2.5 shrink-0"
                title="Attributes [P]"
              >
                <span className="hidden sm:inline">[P] Stats</span>
                <span className="sm:hidden">Stats</span>
                {me.attributePoints > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 px-1 py-0.2 bg-[#FACC15] text-black font-mono tabular-nums text-[9px] font-bold border border-[#854D0E] shadow-[2px_2px_0_#050508]">
                    {me.attributePoints}
                  </span>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              sfx.playUiClick();
              setChatOpen((v) => !v);
            }}
            className="stone-button stone-button-dark text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] relative py-1 px-2.5 whitespace-nowrap shrink-0"
          >
            <span>Chat</span>
            {chatMessages.length > 0 && (
              <span className="ml-1 text-[#FCD34D] text-[9px]">
                {chatMessages.length}
              </span>
            )}
          </button>

          {me && Boolean(me.isAdmin) && (
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setAdminPanelOpen(true);
              }}
              className="stone-button stone-button-gold text-[10px] min-h-[36px] sm:min-h-[34px] py-1 px-2 text-amber-950 font-bold whitespace-nowrap shrink-0"
              title="Open Exclusive Admin Control Console"
            >
              ADMIN
            </button>
          )}

          <div
            className="hidden md:flex items-center gap-1.5 px-2 py-1.5 bg-[#14131C]/90 border border-[#353442] text-[10px] text-[#BDBACF] tabular-nums"
            title={
              pingDiagnostics && pingDiagnostics.samples > 0
                ? `RTT: ${pingMs}ms · Avg: ${pingDiagnostics.avgRttMs}ms`
                : 'Connection Latency'
            }
          >
            <span
              className={`w-1.5 h-1.5 ${
                pingMs < 80
                  ? 'bg-emerald-400'
                  : pingMs < 180
                    ? 'bg-amber-400'
                    : 'bg-rose-500'
              }`}
            />
            <span>{pingMs}ms</span>
          </div>

          <button
            type="button"
            onClick={() => {
              sfx.playUiClick();
              setPauseOpen((v) => !v);
            }}
            className="stone-button stone-button-gold text-[11px] sm:text-xs min-h-[36px] sm:min-h-[34px] py-1 px-2.5 sm:px-3 text-black font-bold shrink-0"
            title="Open Sanctuary Menu [Esc]"
          >
            Menu
          </button>
        </div>
      </header>

      {/* Non-blocking Overworld Region Arrival Banner */}
      {isOpenWorld && regionArrival && (
        <div className="pointer-events-none fixed top-14 sm:top-16 inset-x-0 z-10 flex justify-center px-4">
          <div className="pixel-banner-plaque relative px-6 py-2 text-center">
            <PixelCornerRivets color={regionArrival.color} />
            <div
              className="pixel-heading text-sm sm:text-base font-bold tracking-wide"
              style={{ color: regionArrival.color }}
            >
              {regionArrival.name}
            </div>
            <div className="font-mono text-[10px] sm:text-xs text-[#E2E0EC]">
              {regionArrival.subtitle}
            </div>
          </div>
        </div>
      )}

      {/* Boss Health Bar (Only visible when near boss or engaged in combat) */}
      {boss && me && (boss.hp < boss.maxHp || Math.hypot(boss.x - me.x, boss.y - me.y) <= 480) && (() => {
        const isCatacombs = map.biome === 'catacombs' || snapshot.floor === 2;
        const isEmber = map.biome === 'ember' || snapshot.floor === 3;
        const isVoid = map.biome === 'void' || snapshot.floor === 4;
        const isAstral = map.biome === 'astral' || snapshot.floor === 5;
        const isHymns = map.biome === 'hymns' || snapshot.floor === 6;
        const isReliquary = map.biome === 'reliquary' || snapshot.floor === 7;
        const isScripture = map.biome === 'scripture' || snapshot.floor === 8;
        const isNave = map.biome === 'nave' || snapshot.floor === 9;
        const isWardenGate = map.biome === 'wardengate' || snapshot.floor === 10;
        const hpPct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));

        const theme = isCatacombs
          ? {
              border: 'border-[#7C3AED]',
              bg: 'bg-[#1D1130]',
              barTrack: 'bg-[#281742]',
              barFill: 'bg-[#A855F7]',
              rivet: '#A855F7',
              titleColor: 'text-[#DDD6FE]',
              badge: 'ANCIENT ARCHLICH',
              badgeColor: 'text-[#67E8F9] border-[#0891B2]',
            }
          : isEmber
            ? {
                border: 'border-[#EA580C]',
                bg: 'bg-[#26120E]',
                barTrack: 'bg-[#3A1810]',
                barFill: 'bg-[#EA580C]',
                rivet: '#F59E0B',
                titleColor: 'text-[#FED7AA]',
                badge: 'CINDER SOVEREIGN',
                badgeColor: 'text-[#FEF08A] border-[#D97706]',
              }
            : isVoid
              ? {
                  border: 'border-[#9333EA]',
                  bg: 'bg-[#160B24]',
                  barTrack: 'bg-[#2B1242]',
                  barFill: 'bg-[#C026D3]',
                  rivet: '#C084FC',
                  titleColor: 'text-[#F0ABFC]',
                  badge: 'ABYSSAL VOID LORD',
                  badgeColor: 'text-[#FDA4AF] border-[#E11D48]',
                }
              : isAstral
                ? {
                    border: 'border-[#0EA5E9]',
                    bg: 'bg-[#0B172B]',
                    barTrack: 'bg-[#142A4A]',
                    barFill: 'bg-[#38BDF8]',
                    rivet: '#38BDF8',
                    titleColor: 'text-[#BAE6FD]',
                    badge: 'CELESTIAL TITAN',
                    badgeColor: 'text-[#FEF08A] border-[#EAB308]',
                  }
                : isHymns
                  ? {
                      border: 'border-[#F59E0B]',
                      bg: 'bg-[#211A10]',
                      barTrack: 'bg-[#382C18]',
                      barFill: 'bg-[#FBBF24]',
                      rivet: '#FCD34D',
                      titleColor: 'text-[#FEF08A]',
                      badge: 'SACRED CHOIR KEEPER',
                      badgeColor: 'text-[#FEF08A] border-[#D97706]',
                    }
                  : isReliquary
                    ? {
                        border: 'border-[#D9AA52]',
                        bg: 'bg-[#1E1B14]',
                        barTrack: 'bg-[#332D1F]',
                        barFill: 'bg-[#D9AA52]',
                        rivet: '#FDE68A',
                        titleColor: 'text-[#FDE68A]',
                        badge: 'RELIQUARY WARDEN',
                        badgeColor: 'text-[#FDE68A] border-[#D9AA52]',
                      }
                    : isScripture
                      ? {
                          border: 'border-[#E11D48]',
                          bg: 'bg-[#220F17]',
                          barTrack: 'bg-[#381622]',
                          barFill: 'bg-[#FB7185]',
                          rivet: '#FB7185',
                          titleColor: 'text-[#FECDD3]',
                          badge: 'SCRIPTURE WARDEN',
                          badgeColor: 'text-[#FECDD3] border-[#E11D48]',
                        }
                      : isNave
                        ? {
                            border: 'border-[#EAB308]',
                            bg: 'bg-[#211F16]',
                            barTrack: 'bg-[#363422]',
                            barFill: 'bg-[#FACC15]',
                            rivet: '#FACC15',
                            titleColor: 'text-[#FEF08A]',
                            badge: 'FINAL SEAL SENTINEL',
                            badgeColor: 'text-[#FEF08A] border-[#EAB308]',
                          }
                        : isWardenGate
                          ? {
                              border: 'border-[#F59E0B]',
                              bg: 'bg-[#231B12]',
                              barTrack: 'bg-[#3A2D1B]',
                              barFill: 'bg-[#FBBF24]',
                              rivet: '#FCD34D',
                              titleColor: 'text-[#FEF08A]',
                              badge: 'THE LAST WARDEN',
                              badgeColor: 'text-[#FEF08A] border-[#F59E0B]',
                            }
                          : {
                              border: 'border-[#991B1B]',
                              bg: 'bg-[#17121A]',
                              barTrack: 'bg-[#2A171B]',
                              barFill: 'bg-[#DC2626]',
                              rivet: '#EF4444',
                              titleColor: 'text-[#FCA5A5]',
                              badge: 'HIGHKEEP WARDEN',
                              badgeColor: 'text-[#FDE68A] border-[#B45309]',
                            };

        return (
          <div
            className={`pointer-events-none fixed top-[52px] left-[92px] right-[112px] sm:top-14 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-10 sm:w-[min(460px,92vw)] ${theme.bg} border-2 ${theme.border} px-2.5 py-1.5 sm:px-4 sm:py-2 shadow-[4px_4px_0_#050508]`}
          >
            <PixelCornerRivets color={theme.rivet} />
            <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums mb-1">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className={`pixel-heading text-xs sm:text-sm font-semibold truncate ${theme.titleColor}`}>
                  {boss.name}
                </span>
                {boss.enraged ? (
                  <span className="text-[9px] px-1.5 py-0.2 bg-[#7F1D1D] text-[#FECACA] border border-[#DC2626] font-mono tracking-wider font-bold">
                    ENRAGED
                  </span>
                ) : (
                  <span
                    className={`text-[9px] px-1 py-0.2 border font-mono tracking-wider shrink-0 hidden sm:inline bg-[#0D0C14] ${theme.badgeColor}`}
                  >
                    {theme.badge}
                  </span>
                )}
              </div>
              <span className="text-[#FECACA] text-[10px] sm:text-xs shrink-0 font-medium">
                HP {boss.hp}/{boss.maxHp}
              </span>
            </div>
            <div className={`pixel-meter w-full h-2 sm:h-2.5 ${theme.barTrack}`}>
              <div
                style={{ width: `${hpPct}%` }}
                className={`pixel-meter-fill ${theme.barFill}`}
              />
            </div>
            {/* Boss Resistances, Tenacity & Sanctum Wards */}
            <div className="flex items-center justify-between text-[8px] sm:text-[9px] font-mono text-[#D4D2E0] mt-1 pt-0.5 border-t border-white/10 tabular-nums">
              <span className="text-[#C084FC]">Tenacity {Math.round((boss.resistances?.tenacity ?? 0.55) * 100)}%</span>
              <span className="text-[#CBD5E1]">Armor {Math.round((boss.resistances?.physical ?? 0.25) * 100)}%</span>
              {(snapshot.bossWards ?? 0) > 0 ? (
                <span className="text-[#38BDF8] font-semibold">
                  Sanctum Wards: {snapshot.bossWards} (-{Math.min(48, (snapshot.bossWards ?? 0) * 12)}% DMG)
                </span>
              ) : (
                <span className="text-[#34D399]">Wards Shattered</span>
              )}
            </div>
            {(() => {
              const bossStatuses = collectEnemyActiveStatuses(boss);
              if (bossStatuses.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1 mt-1 pt-1 border-t border-white/10">
                  {bossStatuses.map((st) => {
                    const sec = (st.durationMs / 1000).toFixed(1);
                    return (
                      <div
                        key={st.id}
                        className="px-1 py-0.5 border flex items-center gap-1 text-[9px] font-mono leading-none bg-[#0D0C14]/90"
                        style={{ borderColor: `${st.meta.color}88` }}
                      >
                        <StatusPixelIcon statusId={st.id} size={13} />
                        <span style={{ color: st.meta.color }} className="font-bold">
                          {sec}s
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* Error & Party Event Notification Banners */}
      {errorBanner && (
        <div
          role="alert"
          className="pointer-events-auto fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92vw] px-4 py-2.5 bg-[#2A1419] border-2 border-[#EF4444] text-xs sm:text-sm text-[#FECACA] shadow-[4px_4px_0_#050508] flex items-center justify-between gap-3"
        >
          <span>{errorBanner}</span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="text-[11px] font-mono text-[#FCA5A5] hover:text-white cursor-pointer shrink-0"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {!errorBanner && partyNotice && (
        <div className="pointer-events-auto fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-40 max-w-md w-[92vw] pixel-banner-plaque px-4 py-2 text-xs font-mono text-[#FDE68A] flex items-center justify-between gap-3">
          <span>{partyNotice}</span>
          <button
            type="button"
            onClick={() => setPartyNotice(null)}
            className="text-[11px] text-[#A9A7BA] hover:text-white cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Collapsible Co-op Party / Open World Roster Dropdown */}
      <div className="pointer-events-auto fixed top-13 sm:top-14 left-2 sm:left-5 z-20">
        <button
          type="button"
          onClick={() => {
            sfx.playUiClick();
            setPartyOpen((v) => !v);
          }}
          className="pixel-plaque px-2.5 py-1.5 hover:border-[#D9AA52] font-mono text-[11px] sm:text-xs text-[#E6E4EE] transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer min-h-[36px]"
          title={isOpenWorld ? 'Toggle Online Players List' : 'Toggle Party Members List'}
        >
          <span>{isOpenWorld ? `World (${snapshot.players.length})` : `Party (${snapshot.players.length})`}</span>
          <span className="text-[9px] sm:text-[10px] text-[#FCD34D]">{partyOpen ? '▴' : '▾'}</span>
        </button>

        {partyOpen && (
          <aside className="pixel-banner-plaque relative mt-1 space-y-1.5 w-48 sm:w-60 max-h-[45dvh] overflow-y-auto custom-scrollbar p-2">
            <PixelCornerRivets />
            {snapshot.players.map((p) => {
              const cDef = HERO_CLASSES[p.heroClass];
              const isMe = p.id === playerId;
              const isPvpRival = Boolean(snapshot.pvpEnabled && !isMe);
              const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
              const memberIsHost =
                !isTavern &&
                !isOpenWorld &&
                (snapshot.hostId ? snapshot.hostId === p.id : snapshot.hostName === p.username);
              return (
                <div
                  key={p.id}
                  className={`bg-[#242332] border px-2 py-1.5 space-y-1 ${
                    !p.connected
                      ? 'border-[#6E2932] opacity-75'
                      : isPvpRival
                        ? 'border-[#EF4444]/40'
                        : 'border-[#3E3C50]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs">
                    <span className="font-display text-xs text-white truncate flex items-center gap-1">
                      <span className={`truncate ${isPvpRival ? 'text-[#FCA5A5]' : ''}`}>
                        {p.username} {isMe ? '(You)' : ''}
                      </span>
                      {memberIsHost && (
                        <span className="px-1 py-0.2 bg-[#D9AA52]/20 border border-[#D9AA52]/60 text-[#FDE68A] font-mono text-[8px] font-bold shrink-0">
                          HOST
                        </span>
                      )}
                      {isPvpRival && (
                        <span className="px-1 py-0.2 bg-[#7F1D1D]/50 border border-[#EF4444]/60 text-[#FCA5A5] font-mono text-[8px] font-bold shrink-0">
                          PVP
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[9px] text-[#B3B1C4] tabular-nums whitespace-nowrap">
                      {!p.connected ? 'OFFLINE' : cDef.name}
                    </span>
                  </div>

                  {!isPvpRival ? (
                    <>
                      <div className="w-full h-1.5 bg-[#171622] overflow-hidden">
                        <div
                          style={{ width: `${hpPct}%` }}
                          className={`h-full ${
                            p.downed
                              ? 'bg-[#64748B]'
                              : hpPct <= 30
                                ? 'bg-[#EF4444]'
                                : 'bg-[#22C55E]'
                          }`}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#C9C7D8]">
                        <span>
                          HP {p.hp}/{p.maxHp}
                          {p.shield > 0 ? ` (+${p.shield})` : ''}
                        </span>
                        <span>{p.downed ? 'DOWN' : `${Math.round(hpPct)}%`}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#FCA5A5]">
                      <span>Lv.{p.level} · {p.kills} Kills</span>
                      <span>{p.downed ? 'FALLEN' : 'ACTIVE'}</span>
                    </div>
                  )}
                  {(() => {
                    const allyStatuses = collectPlayerActiveStatuses(p);
                    if (allyStatuses.length === 0) return null;
                    return (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {allyStatuses.slice(0, 5).map((st) => (
                          <div
                            key={st.id}
                            title={`${st.meta.name} (${(st.durationMs / 1000).toFixed(1)}s)`}
                            className="p-0.5 border bg-[#0E0D15]"
                            style={{ borderColor: `${st.meta.color}88` }}
                          >
                            <StatusPixelIcon statusId={st.id} size={12} />
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </aside>
        )}
      </div>

      {/* Dedicated Fixed Player HP & Status Effects HUD */}
      {me && (
        <div className="pointer-events-auto fixed top-24 sm:top-24 left-2 sm:left-5 z-20 w-44 sm:w-64 pixel-banner-plaque p-2 sm:p-2.5 space-y-1.5 font-mono">
          <PixelCornerRivets />
          <div className="flex items-center justify-between gap-1 text-xs">
            <span className="pixel-heading text-xs sm:text-sm text-white font-bold truncate">
              {me.username}
            </span>
            <span className="text-[10px] text-[#FCD34D] font-bold uppercase tracking-wider">
              {HERO_CLASSES[me.heroClass].name}
            </span>
          </div>

          {/* HP Bar */}
          <div className="space-y-0.5">
            <div className="pixel-meter w-full h-2.5 sm:h-3">
              <div
                style={{ width: `${Math.max(0, Math.min(100, (me.hp / Math.max(1, me.maxHp)) * 100))}%` }}
                className="pixel-meter-fill bg-[#22C55E]"
              />
              {me.shield > 0 && (
                <div
                  style={{ width: `${Math.min(100, (me.shield / 60) * 100)}%` }}
                  className="absolute inset-0 h-full bg-[#38BDF8]/55 border-t border-[#93C5FD]"
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#C9C7D8] tabular-nums">
              <span className="font-bold text-emerald-400">
                HP {me.hp} / {me.maxHp}
              </span>
              {me.shield > 0 && (
                <span className="font-bold text-sky-300">
                  Shield +{me.shield}
                </span>
              )}
            </div>
          </div>

          {/* Status Effects directly below the HP bar */}
          {(() => {
            const activeMyStatuses = collectPlayerActiveStatuses(me);
            if (activeMyStatuses.length === 0) return null;
            return (
              <div className="pt-1 border-t border-[#2E2B3D] flex flex-wrap gap-1 max-h-24 overflow-y-auto custom-scrollbar">
                {activeMyStatuses.map((s) => {
                  const meta = s.meta || getStatusEffectMeta(s.id);
                  const remainSec = (s.durationMs / 1000).toFixed(1);
                  const pct = Math.max(0, Math.min(100, (s.durationMs / s.maxDurationMs) * 100));
                  return (
                    <div
                      key={s.id}
                      title={`${meta.name} (${remainSec}s): ${meta.summary}`}
                      className="px-1.5 py-0.5 border flex items-center gap-1 text-[9px]"
                      style={{
                        borderColor: `${meta.color}88`,
                        backgroundColor: `${meta.color}22`,
                      }}
                    >
                      <StatusPixelIcon statusId={s.id} size={14} />
                      <span
                        className="font-bold font-mono leading-none"
                        style={{ color: meta.color }}
                      >
                        {meta.badge}
                      </span>
                      <span className="font-mono text-white/90 leading-none">
                        {remainSec}s
                      </span>
                      <div className="w-4 h-1 bg-[#08070D] overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {/* Armament / Tactical Buff & Channel Status Indicators */}
          {(myShieldLocked ||
            (me.spawnProtectionMs ?? 0) > 0 ||
            (me.bastionCounterMs ?? 0) > 0 ||
            (me.crimsonFrenzyMs ?? 0) > 0 ||
            isChronoSuspended ||
            isChannelingDisintegration ||
            me.equippedScrollId) && (
            <div className="pt-1 border-t border-[#2E2B3D] space-y-1">
              <div className="flex flex-wrap gap-1">
                {(me.spawnProtectionMs ?? 0) > 0 && (
                  <div className="px-1.5 py-0.5 border border-[#FACC15]/80 bg-[#422006]/75 text-[#FEF08A] text-[9px] font-mono font-bold tracking-wide">
                    PROTECTED {((me.spawnProtectionMs || 0) / 1000).toFixed(1)}s
                  </div>
                )}
                {myShieldLocked && (
                  <div
                    title="Shield gain blocked while Crimson War Axe is equipped."
                    className="px-1.5 py-0.5 border border-[#EF4444]/75 bg-[#450A0A]/75 text-[#FCA5A5] text-[9px] font-mono font-bold tracking-wide"
                  >
                    SHIELD LOCKED
                  </div>
                )}
                {isChronoSuspended && (
                  <div className="px-1.5 py-0.5 border border-[#38BDF8]/80 bg-[#0C4A6E]/60 text-[#BAE6FD] text-[9px] font-bold tracking-wider uppercase">
                    TIME SUSPENDED {((me.chronoSuspendedMs || 0) / 1000).toFixed(1)}s
                  </div>
                )}
                {isChannelingDisintegration && (
                  <div className="px-1.5 py-0.5 border border-[#A855F7]/80 bg-[#4C1D95]/60 text-[#E9D5FF] text-[9px] font-bold tracking-wider uppercase">
                    CHANNELING DISINTEGRATION
                  </div>
                )}
                {equippedScroll && (
                  <div
                    title={`${equippedScroll.name}: ${equippedScroll.summary}`}
                    className="px-1.5 py-0.5 border text-[9px] font-bold tracking-wide inline-flex items-center gap-1"
                    style={{
                      borderColor: `${equippedScroll.accentColor}88`,
                      backgroundColor: `${equippedScroll.accentColor}22`,
                      color: equippedScroll.accentColor,
                    }}
                  >
                    <ArcanistScrollIcon scrollId={equippedScroll.id} size={13} />
                    <span>Scroll: {equippedScroll.tacticalTitle}</span>
                  </div>
                )}
              </div>

              {(me.bastionCounterMs ?? 0) > 0 && (
                <div className="text-[9px] font-mono tabular-nums">
                  <div className="flex justify-between text-[#FEF08A]">
                    <span>BASTION BRACE (-{Math.round(ARMAMENT_TUNING.weapons.sunforged.bastionDamageReduction * 100)}% DMG)</span>
                    <span>{((me.bastionCounterMs || 0) / 1000).toFixed(1)}s</span>
                  </div>
                  <div className="pixel-meter w-full h-1.5 border-[#F59E0B]/50">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.bastionCounterMs ?? 0) / Math.max(1, me.bastionCounterMaxMs || ARMAMENT_TUNING.weapons.sunforged.bastionBraceMs)) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#F59E0B]"
                    />
                  </div>
                </div>
              )}

              {(me.crimsonFrenzyMs ?? 0) > 0 && (
                <div className="text-[9px] font-mono tabular-nums">
                  <div className="flex justify-between text-[#FCA5A5]">
                    <span>
                      FRENZY +{Math.round(ARMAMENT_TUNING.weapons.crimson.frenzyDamageBonusPct * 100)}% DMG ·{' '}
                      {Math.round(ARMAMENT_TUNING.weapons.crimson.frenzyLifestealPct * 100)}% LS · +
                      {Math.round(ARMAMENT_TUNING.weapons.crimson.frenzyAttackSpeedBonusPct * 100)}% SPD · +
                      {Math.round(ARMAMENT_TUNING.weapons.crimson.frenzyMoveSpeedBonusPct * 100)}% MS
                    </span>
                    <span>{((me.crimsonFrenzyMs || 0) / 1000).toFixed(1)}s</span>
                  </div>
                  <div className="pixel-meter w-full h-1.5 border-[#EF4444]/60">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.crimsonFrenzyMs ?? 0) / Math.max(1, me.crimsonFrenzyMaxMs || ARMAMENT_TUNING.weapons.crimson.frenzyDurationMs)) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#EF4444]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Active Vestment Passive & Eclipse Charge Gauges */}
          {(myActivePassive === 'heat' ||
            myActivePassive === 'momentum' ||
            myActivePassive === 'predators_instinct' ||
            myActivePassive === 'void_consumption' ||
            myActivePassive === 'shared_grace' ||
            myActivePassive === 'sacred_retribution' ||
            (me.eclipseChargeRatio ?? 0) > 0) && (
            <div className="pt-1 border-t border-[#2E2B3D] space-y-1 text-[9px] tabular-nums">
              {myActivePassive === 'heat' && (
                <div>
                  <div className="flex justify-between text-[#FDBA74]">
                    <span>HEAT</span>
                    <span>
                      {Math.round(me.vanguardHeat ?? 0)}/{ARMAMENT_TUNING.passives.heat.cap} (+
                      {Math.round(
                        (Math.min(ARMAMENT_TUNING.passives.heat.cap, me.vanguardHeat ?? 0) /
                          ARMAMENT_TUNING.passives.heat.cap) *
                          ARMAMENT_TUNING.passives.heat.maxDamageBonusPct *
                          100
                      )}
                      % DMG)
                    </span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.vanguardHeat ?? 0) / ARMAMENT_TUNING.passives.heat.cap) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#EA580C]"
                    />
                  </div>
                </div>
              )}

              {myActivePassive === 'momentum' && (
                <div>
                  <div className="flex justify-between text-[#7DD3FC]">
                    <span>MOMENTUM</span>
                    <span>
                      {Math.round(me.rangerMomentum ?? 0)}/{ARMAMENT_TUNING.passives.momentum.cap} (+
                      {Math.round(
                        (Math.min(ARMAMENT_TUNING.passives.momentum.cap, me.rangerMomentum ?? 0) /
                          ARMAMENT_TUNING.passives.momentum.cap) *
                          ARMAMENT_TUNING.passives.momentum.maxAttackSpeedBonusPct *
                          100
                      )}
                      % SPD)
                    </span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.rangerMomentum ?? 0) / ARMAMENT_TUNING.passives.momentum.cap) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#0EA5E9]"
                    />
                  </div>
                </div>
              )}

              {myActivePassive === 'predators_instinct' && (
                <div className="flex items-center justify-between text-[#6EE7B7]">
                  <span>PREDATOR HUNT</span>
                  <span className="font-bold">
                    {me.predatorStacks ?? 0}/{ARMAMENT_TUNING.passives.predatorsInstinct.maxStacks} (+
                    {(me.predatorStacks ?? 0) *
                      Math.round(ARMAMENT_TUNING.passives.predatorsInstinct.damagePerStackPct * 100)}
                    %{me.predatorTargetId ? ' · LOCK' : ''})
                  </span>
                </div>
              )}

              {myActivePassive === 'void_consumption' && (
                <div>
                  <div className="flex justify-between text-[#E879F9]">
                    <span>VOID ENERGY</span>
                    <span className={(me.voidEnergy ?? 0) >= ARMAMENT_TUNING.passives.voidConsumption.cap ? 'font-bold text-[#FDE047]' : ''}>
                      {(me.voidEnergy ?? 0) >= ARMAMENT_TUNING.passives.voidConsumption.cap
                        ? 'READY (+35% Q)'
                        : `${Math.round(me.voidEnergy ?? 0)}/${ARMAMENT_TUNING.passives.voidConsumption.cap}`}
                    </span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.voidEnergy ?? 0) / ARMAMENT_TUNING.passives.voidConsumption.cap) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#A855F7]"
                    />
                  </div>
                </div>
              )}

              {myActivePassive === 'shared_grace' && (
                <div>
                  <div className="flex justify-between text-[#86EFAC]">
                    <span>SHARED GRACE</span>
                    <span>
                      {Math.round(me.storedGrace ?? 0)}/{ARMAMENT_TUNING.passives.sharedGrace.maxCap}
                    </span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.storedGrace ?? 0) / ARMAMENT_TUNING.passives.sharedGrace.maxCap) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#22C55E]"
                    />
                  </div>
                </div>
              )}

              {myActivePassive === 'sacred_retribution' && (
                <div>
                  <div className="flex justify-between text-[#FDE047]">
                    <span>SANCTITY</span>
                    <span className={(me.clericSanctity ?? 0) >= ARMAMENT_TUNING.passives.sacredRetribution.cap ? 'font-bold text-white' : ''}>
                      {(me.clericSanctity ?? 0) >= ARMAMENT_TUNING.passives.sacredRetribution.cap
                        ? 'READY (NEXT ATK)'
                        : `${Math.round(me.clericSanctity ?? 0)}/${ARMAMENT_TUNING.passives.sacredRetribution.cap}`}
                    </span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{
                        width: `${Math.min(
                          100,
                          ((me.clericSanctity ?? 0) / ARMAMENT_TUNING.passives.sacredRetribution.cap) * 100
                        )}%`,
                      }}
                      className="pixel-meter-fill bg-[#EAB308]"
                    />
                  </div>
                </div>
              )}

              {(me.eclipseChargeRatio ?? 0) > 0 && (
                <div>
                  <div className="flex justify-between text-[#C4B5FD]">
                    <span>ECLIPSE DRAW</span>
                    <span>{Math.round((me.eclipseChargeRatio ?? 0) * 100)}%</span>
                  </div>
                  <div className="pixel-meter w-full h-1.5">
                    <div
                      style={{ width: `${Math.min(100, (me.eclipseChargeRatio ?? 0) * 100)}%` }}
                      className="pixel-meter-fill bg-[#818CF8]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MOBILE ON-SCREEN TOUCH GAMEPAD (Virtual Joystick + Action Cluster) */}
      {me && (isTouchDevice || forceTouchGamepad) && (
        <TouchControls
          player={me}
          enemies={snapshot.enemies}
          map={map}
          latestSnapshotRef={latestSnapshotRef}
          nearInteractable={nearInteractable}
          interactDanger={nearDangerousInteractable}
          abilityAimRef={abilityAimRef}
          onAbilityAimUiChange={setActiveAimUi}
          onStickMove={handleStickMove}
          onAttackPress={handleAttackPress}
          onTriggerAction={handleTriggerActionWithPortal}
          onSendPing={onSendPing}
          onSendCommand={onSendAdminCommand}
          settings={touchSettings}
          onOpenSettings={() => setTouchSettingsOpen(true)}
        />
      )}

      {/* DESKTOP AIMING CANCEL DROP ZONE */}
      {me && !(isTouchDevice || forceTouchGamepad) && activeAimUi && activeAimUi.source !== 'touch' && (
        <div
          ref={desktopCancelZoneRef}
          title="Release here or press [ESC] to cancel cast"
          aria-label="Cancel cast drop zone"
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-20 hidden sm:flex items-center justify-center w-14 h-14 border-2 transition-transform pointer-events-auto shadow-[4px_4px_0_#050508] ${
            activeAimUi.cancelled
              ? 'bg-[#7F1D1D] border-[#FECACA] scale-110'
              : 'bg-[#1B1B26]/95 border-[#EF4444]/85'
          }`}
        >
          <CancelActionIcon size={24} />
        </div>
      )}

      {/* DESKTOP PIXEL-ART ICON HOTBAR (Visible when touch gamepad is not active) */}
      {me && !(isTouchDevice || forceTouchGamepad) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 hidden sm:flex flex-col items-center gap-1.5">
          {(() => {
            const activeHotbarStatuses = collectPlayerActiveStatuses(me);
            if (activeHotbarStatuses.length === 0) return null;
            return (
              <div className="flex gap-1.5 items-center justify-center flex-wrap max-w-[440px]">
                {activeHotbarStatuses.map((s) => {
                  const meta = s.meta || getStatusEffectMeta(s.id);
                  const remainSec = (s.durationMs / 1000).toFixed(1);
                  const pct = Math.max(0, Math.min(100, (s.durationMs / s.maxDurationMs) * 100));
                  return (
                    <div
                      key={s.id}
                      title={`${meta.name} (${remainSec}s): ${meta.summary}`}
                      className={`px-1.5 py-0.5 border flex items-center gap-1.5 ${meta.iconSlotId}`}
                      style={{
                        borderColor: `${meta.color}88`,
                        backgroundColor: `${meta.color}22`,
                      }}
                    >
                      <StatusPixelIcon statusId={s.id} size={16} />
                      <span
                        className="text-[9px] font-bold font-mono leading-none"
                        style={{ color: meta.color }}
                      >
                        {meta.badge}
                      </span>
                      <span className="text-[9px] font-mono text-white/90 leading-none">
                        {remainSec}s
                      </span>
                      <div className="w-5 h-1 bg-[#08070D] overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          <div className="pixel-banner-plaque flex items-center justify-center gap-2 px-3 py-2">
            <PixelCornerRivets />

            <button
              type="button"
              onMouseDown={(e) => {
                if (e.button !== 0 || controlsBlocked || !me || me.downed) return;
                e.preventDefault();
                const liveSnap = latestSnapshotRef.current;
                const liveMe = liveSnap?.players.find((p) => p.id === playerId) || me;
                const pvpPlayers = liveSnap?.pvpEnabled
                  ? liveSnap.players
                      .filter(
                        (p) =>
                          p.id !== liveMe.id &&
                          p.connected &&
                          !p.downed &&
                          (p.spawnProtectionMs || 0) <= 0
                      )
                      .map((p) => ({ id: p.id, x: p.x, y: p.y, radius: 14 }))
                  : undefined;
                const hudMatch = findBestAutoTarget({
                  playerX: liveMe.x,
                  playerY: liveMe.y,
                  maxRange: getPrimaryAttackRange(liveMe.heroClass, liveMe.equippedWeapon),
                  preferredAngle: unifiedInputRef.current.aimAngle,
                  minDot: -1,
                  includeCandidateRadius: true,
                  map,
                  props: liveSnap?.props,
                  enemies: liveSnap?.enemies ?? [],
                  pvpPlayers,
                  trainingDummies: liveSnap?.trainingDummies,
                });
                handleAttackPress(
                  true,
                  hudMatch?.angle ?? unifiedInputRef.current.aimAngle,
                  true
                );
              }}
              onMouseUp={() => handleAttackPress(false, undefined, true)}
              onMouseLeave={() => {
                if (unifiedInputRef.current.attack) handleAttackPress(false, undefined, true);
              }}
              title="[LMB / Space] Basic Attack"
              aria-label="[LMB / Space] Basic Attack"
              className="stone-button stone-button-red pixel-slot-btn"
            >
              <AttackActionIcon heroClass={me.heroClass} size={30} />
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                if (e.button !== 0 || controlsBlocked || !me || me.downed) return;
                e.preventDefault();
                if (me.heroClass === 'arcanist' && me.equippedScrollId === 'disintegration') {
                  if (isSilenced || isChronoSuspended || tacSec > 0 || me.spellCastState) return;
                  const spec = getAbilityTargetSpec('arcanist', 'tactical', 'disintegration');
                  const liveSnap = latestSnapshotRef.current;
                  const liveMe = liveSnap?.players.find((p) => p.id === playerId) || me;
                  const pvpPlayers = liveSnap?.pvpEnabled
                    ? liveSnap.players
                        .filter(
                          (p) =>
                            p.id !== liveMe.id &&
                            p.connected &&
                            !p.downed &&
                            (p.spawnProtectionMs || 0) <= 0
                        )
                        .map((p) => ({ id: p.id, x: p.x, y: p.y, radius: 14 }))
                    : undefined;
                  const smart = resolveSkillSmartTarget({
                    spec,
                    playerX: liveMe.x,
                    playerY: liveMe.y,
                    fallbackAngle: unifiedInputRef.current.aimAngle ?? liveMe.aimAngle ?? 0,
                    fallbackDistance: spec.defaultDist,
                    preferCursorCone: false,
                    allowFullRangeFallback: true,
                    map,
                    props: liveSnap?.props,
                    enemies: liveSnap?.enemies ?? [],
                    pvpPlayers,
                    trainingDummies: liveSnap?.trainingDummies,
                  });
                  sfx.playArcanistSpell('disintegration');
                  onSendAdminCommand?.({
                    type: 'player:channel_start',
                    spellId: 'disintegration',
                    aimAngle: smart.aimAngle,
                  });
                  return;
                }
                startDesktopButtonAim('tactical', e.clientX, e.clientY);
              }}
              onMouseUp={() => {
                if (isChannelingDisintegration) {
                  onSendAdminCommand?.({ type: 'player:channel_stop' });
                }
              }}
              onMouseLeave={() => {
                if (isChannelingDisintegration) {
                  onSendAdminCommand?.({ type: 'player:channel_stop' });
                }
              }}
              title={
                isSilenced
                  ? `${equippedScroll?.isChannel ? '[HOLD 1/RMB]' : '[1 / RMB]'} Silenced: Tactical sealed`
                  : `${equippedScroll?.isChannel ? '[HOLD 1/RMB]' : '[1 / RMB]'} ${activeTactical.name}: ${activeTactical.description} (${(activeTactical.cooldownMs / 1000).toFixed(1)}s CD)`
              }
              aria-label={`${equippedScroll?.isChannel ? '[HOLD 1/RMB]' : '[1 / RMB]'} ${activeTactical.name}`}
              style={
                !isSilenced && tacSec === 0 && activeTactical.source !== 'class'
                  ? { borderColor: activeTactical.accentColor }
                  : undefined
              }
              className={`stone-button stone-button-dark pixel-slot-btn ${
                isChannelingDisintegration
                  ? 'ring-2 ring-[#A855F7] border-[#A855F7] bg-[#2D1A47]'
                  : activeAimUi?.action === 'tactical'
                  ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                  : isSilenced
                  ? 'border-[#C084FC] bg-[#241A33]'
                  : tacSec > 0
                  ? 'bg-[#161520]'
                  : ''
              }`}
            >
              {activeTactical.source === 'scroll' ? (
                <ArcanistScrollIcon
                  scrollId={activeTactical.id}
                  size={32}
                  className={isSilenced || tacSec > 0 ? 'opacity-35 grayscale' : ''}
                />
              ) : (
                <TacticalSkillIcon
                  tacticalId={activeTactical.id}
                  color={activeTactical.accentColor}
                  size={30}
                  className={isSilenced || tacSec > 0 ? 'opacity-35 grayscale' : ''}
                />
              )}
              {isSilenced ? (
                <SilencedLockPixelIcon size={20} className="absolute z-20" />
              ) : tacSec > 0 && !isChannelingDisintegration ? (
                <span className="absolute z-20 font-mono text-base font-bold leading-none tabular-nums text-white pixel-num-outline">
                  {tacSec}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                if (e.button === 0) {
                  e.preventDefault();
                  startDesktopButtonAim('ult', e.clientX, e.clientY);
                }
              }}
              title={
                isSilenced
                  ? '[2] Silenced: Ultimate sealed'
                  : `[2] ${myDef.ultName}: ${myDef.ultDesc}`
              }
              aria-label={`[2] ${myDef.ultName}`}
              className={`stone-button pixel-slot-btn ${
                activeAimUi?.action === 'ult'
                  ? 'stone-button-gold ring-2 ring-[#FEF08A]'
                  : isSilenced
                  ? 'stone-button-dark border-[#C084FC] bg-[#241A33]'
                  : ultSec > 0
                  ? 'stone-button-dark bg-[#161520]'
                  : 'stone-button-gold'
              }`}
            >
              <UltimateSkillIcon
                heroClass={me.heroClass}
                size={30}
                className={isSilenced || ultSec > 0 ? 'opacity-35 grayscale' : ''}
              />
              {isSilenced ? (
                <SilencedLockPixelIcon size={20} className="absolute z-20" />
              ) : ultSec > 0 ? (
                <span className="absolute z-20 font-mono text-base font-bold leading-none tabular-nums text-white pixel-num-outline">
                  {ultSec}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                if (!me.downed && me.potions > 0 && me.hp < me.maxHp) {
                  sfx.playHeal();
                }
                onTriggerAction('potion', unifiedInputRef.current.aimAngle);
              }}
              title={`[3] Flasks: ${me.potions}`}
              aria-label={`[3] Flasks: ${me.potions}`}
              className={`stone-button pixel-slot-btn ${
                me.potions > 0 ? 'stone-button-red' : 'stone-button-dark opacity-70'
              }`}
            >
              <FlaskActionIcon empty={me.potions <= 0} size={28} />
              <span className="absolute bottom-1 right-1.5 z-20 font-mono text-xs font-bold leading-none tabular-nums text-white pixel-num-outline">
                {me.potions}
              </span>
            </button>

            <button
              type="button"
              onMouseDown={(e) => {
                if (e.button === 0) {
                  e.preventDefault();
                  startDesktopButtonAim('dash', e.clientX, e.clientY);
                }
              }}
              title="[SHIFT] Dash (hold Shift to aim, release to dash)"
              aria-label="[SHIFT] Dash"
              className={`stone-button pixel-slot-btn ${
                activeAimUi?.action === 'dash'
                  ? 'stone-button-gold ring-2 ring-[#FDE68A]'
                  : dashSec > 0
                  ? 'stone-button-dark bg-[#161520]'
                  : 'stone-button-gold border-[#F59E0B]'
              }`}
            >
              <DashActionIcon
                size={28}
                className={dashSec > 0 ? 'opacity-35 grayscale' : ''}
              />
              {dashSec > 0 && (
                <span className="absolute z-20 font-mono text-base font-bold leading-none tabular-nums text-white pixel-num-outline">
                  {dashSec}
                </span>
              )}
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                sfx.playUiClick();
                handleTriggerActionWithPortal('interact', unifiedInputRef.current.aimAngle);
              }}
              title={isTavern && nearPortal ? '[E] Expedition Gate' : '[E] Interact'}
              aria-label={isTavern && nearPortal ? '[E] Expedition Gate' : '[E] Interact'}
              className={`stone-button pixel-slot-btn ${
                nearDangerousInteractable
                  ? 'stone-button-red'
                  : (isTavern && nearPortal) || nearInteractable
                  ? 'stone-button-blue'
                  : 'stone-button-dark'
              }`}
            >
              <InteractActionIcon
                tone={
                  nearDangerousInteractable
                    ? 'danger'
                    : (isTavern && nearPortal) || nearInteractable
                    ? 'normal'
                    : 'idle'
                }
                size={28}
              />
            </button>

            <div className="px-2.5 py-0.5 font-mono text-xs tabular-nums text-[#E5E3F0] space-y-1">
              <div className="text-[#F4D378]">{me.gold} Gold</div>
              <div className="text-[#A5A3B8]">{me.relics.length} Relics</div>
              <div className="pixel-meter w-24 h-2 relative">
                {me.level >= MAX_LEVEL ? (
                  <div className="pixel-meter-fill bg-[#FCD34D] text-[#181820] text-[7px] font-bold flex items-center justify-center w-full">
                    MAX LEVEL
                  </div>
                ) : (
                  <div
                    className="pixel-meter-fill bg-[#D9AA52]"
                    style={{ width: `${Math.min(100, (me.xp / Math.max(1, me.nextXp)) * 100)}%` }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Party Chat Drawer */}
      {chatOpen && (
        <section className="pixel-banner-plaque fixed bottom-24 right-4 sm:right-6 z-30 w-88 sm:w-[420px] flex flex-col overflow-hidden">
          <PixelCornerRivets />
          <div className="pixel-battlement-bar px-4 py-2.5 flex items-center justify-between">
            <span className="pixel-heading text-base text-white font-bold tracking-wide">Party Chat</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="text-xs sm:text-sm text-[#9E9CAE] hover:text-white cursor-pointer min-h-[36px] flex items-center px-2.5 font-mono"
            >
              [X] Close
            </button>
          </div>
          <div className="h-64 sm:h-80 overflow-y-auto p-3.5 space-y-2.5 text-xs sm:text-sm">
            {chatMessages.map((m) => (
              <div key={m.id} className="leading-relaxed">
                <span
                  className={`font-semibold ${
                    m.system ? 'text-[#FCD34D]' : 'text-[#60A5FA]'
                  }`}
                >
                  {m.sender}:
                </span>{' '}
                <span className="text-[#F3F2F8]">{m.text}</span>
              </div>
            ))}
          </div>
          <form
            onSubmit={handleChatSubmit}
            className="pixel-battlement-footer p-3 flex gap-2"
          >
            <input
              type="text"
              value={chatDraft}
              onFocus={() => setChatFocused(true)}
              onBlur={() => setChatFocused(false)}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="Send a message to party..."
              maxLength={160}
              className="stone-input flex-1 px-3 py-2 text-xs sm:text-sm text-white"
            />
            <button
              type="submit"
              className="stone-button stone-button-gold px-4 py-2 text-xs sm:text-sm font-bold text-black cursor-pointer whitespace-nowrap min-h-[38px]"
            >
              Send
            </button>
          </form>
        </section>
      )}

      {/* Relic Draft Modal */}
      {me && me.pendingRelicChoices.length > 0 && snapshot.status === 'playing' && (
        <div className="fixed inset-0 z-40 pixel-backdrop flex items-center justify-center p-4 overflow-y-auto">
          <div className="pixel-banner-plaque max-w-2xl w-full p-5 sm:p-7 space-y-5 my-auto relative">
            <PixelCornerRivets size="md" />
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 flex-1 min-w-0 text-left">
                <h2 className="font-display text-xl sm:text-2xl text-white">
                  Choose Relic
                </h2>
                <p className="text-xs text-[#D0CEDB]">
                  {me.activeChestPropId
                    ? 'Claim one relic, or close to leave it inside.'
                    : 'Pick one permanent boon.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseLootChest}
                className="stone-button stone-button-dark px-3 py-1.5 text-xs font-mono text-[#E5E3F0] hover:text-white border border-[#4A4766] shrink-0"
                title="Close [Esc]"
              >
                Close [Esc]
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
              {me.pendingRelicChoices.map((rid) => {
                const relic = RELIC_CATALOG.find((r) => r.id === rid);
                if (!relic) return null;
                return (
                  <button
                    key={rid}
                    type="button"
                    onClick={() => {
                      sfx.playRelicChime();
                      onSelectRelic(rid);
                    }}
                    className="stone-choice-card h-full p-4 gap-3 hover:border-[#F4D378]"
                  >
                    <div className="space-y-2 w-full min-w-0">
                      <div className="flex items-center gap-3 w-full min-w-0">
                        <RelicPixelFrame
                          relicId={relic.id}
                          accent={relic.accent}
                          size={34}
                          boxSize={46}
                        />
                        <div className="min-w-0 flex-1 text-left">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#BDBBC9]">
                            {relic.category}
                          </div>
                          <div
                            style={{ color: relic.accent }}
                            className="font-display text-base font-semibold leading-snug break-words"
                          >
                            {relic.name}
                          </div>
                        </div>
                      </div>
                      <p className="text-xs font-sans normal-case tracking-normal font-normal text-[#E8E6F2] leading-relaxed break-words">
                        {relic.summary}
                      </p>
                    </div>
                    <span className="font-display text-xs font-bold uppercase tracking-wide text-[#FDE68A] underline mt-auto pt-1">
                      Claim Relic
                    </span>
                  </button>
                );
              })}
            </div>

            {(me.pendingScrollChoices?.length ?? 0) > 0 && me.activeChestPropId && (
              <div className="text-center text-[11px] font-mono text-[#A5B4FC]">
                Chest also contains Ancient Scrolls.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ancient Scroll Draft Modal (Arcanist Tactical Skill Replacement — Separate from Relics) */}
      {me &&
        me.pendingRelicChoices.length === 0 &&
        (me.pendingScrollChoices?.length ?? 0) > 0 &&
        snapshot.status === 'playing' && (
          <div className="fixed inset-0 z-40 pixel-backdrop flex items-center justify-center p-4 overflow-y-auto">
            <div className="pixel-banner-plaque relative max-w-2xl w-full p-5 sm:p-7 space-y-5 my-auto border-[#6366F1]/70">
              <PixelCornerRivets color="#818CF8" size="md" />
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-0 text-left">
                  <div className="text-[11px] font-mono uppercase tracking-widest text-[#A5B4FC]">
                    Arcanist Scroll · Skill [1] Override
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl text-white">
                    Choose Ancient Scroll
                  </h2>
                  <p className="text-xs text-[#D0CEDB]">
                    {me.activeChestPropId
                      ? 'Replaces your [1] skill. Close to leave in chest.'
                      : 'Replaces your [1] skill, or dismiss to keep current.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseLootChest}
                  className="stone-button stone-button-dark px-3 py-1.5 text-xs font-mono text-[#E5E3F0] hover:text-white border border-[#4A4766] shrink-0"
                  title="Close [Esc]"
                >
                  {me.activeChestPropId ? 'Close [Esc]' : 'Keep [Esc]'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                {me.pendingScrollChoices!.map((sid) => {
                  const scroll = getArcanistScrollDef(sid);
                  if (!scroll) return null;
                  const furyStacks = me.floorBlessings?.filter((b) => b === 'fury').length ?? 0;
                  const estDmg = computeArcanistSpellDamage(
                    scroll.baseDamage,
                    {
                      level: me.level,
                      intelligence: me.intelligence,
                      relics: me.relics,
                      furyStacks,
                    },
                    scroll.intCoeff
                  );
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => {
                        sfx.playRelicChime();
                        onSendAdminCommand?.({
                          type: 'player:select_scroll',
                          scrollId: scroll.id,
                        });
                      }}
                      className="stone-choice-card h-full p-4 gap-2.5 hover:border-[#818CF8]"
                    >
                      <div className="space-y-1.5 w-full min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[#BDBBC9]">
                          <span>Replaces Astral Nova [1]</span>
                          <span className="shrink-0">CD {(scroll.cooldownMs / 1000).toFixed(1)}s</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <ArcanistScrollFrame
                            scrollId={scroll.id}
                            accent={scroll.accentColor}
                            size={34}
                            boxSize={46}
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              style={{ color: scroll.accentColor }}
                              className="font-display text-base font-semibold leading-snug break-words"
                            >
                              {scroll.scrollName}
                            </div>
                            <div className="text-[11px] font-mono text-[#E2E8F0]">
                              {scroll.role}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 text-xs font-mono text-[#E2E8F0]">
                          <span className="text-emerald-300 shrink-0">
                            Est. {estDmg}{scroll.isChannel ? '/tick' : ''} (+{(scroll.intCoeff * 100).toFixed(2).replace(/\.?0+$/, '')}%/INT)
                          </span>
                        </div>
                        <p className="text-xs font-sans normal-case tracking-normal font-normal text-[#E8E6F2] leading-relaxed break-words">
                          {scroll.summary}
                        </p>
                        <p className="text-[11px] font-sans normal-case tracking-normal font-normal text-[#93C5FD] leading-snug pt-1 break-words">
                          Chrono Well: {scroll.chronoInteraction}
                        </p>
                      </div>
                      <span className="font-display text-xs font-bold uppercase tracking-wide text-[#A5B4FC] underline mt-auto pt-1">
                        Inscribe Scroll
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      {/* Unified Master Game Menu Modal */}
      {pauseOpen && snapshot.status === 'playing' && me && (
        <GameMenuModal
          player={me}
          floor={Math.max(1, snapshot?.floor || 1)}
          mapBiome={map.biomeTitle}
          isTavern={isTavern}
          isOpenWorld={isOpenWorld}
          onClose={() => setPauseOpen(false)}
          onOpenInventory={() => setInventoryModalOpen(true)}
          onOpenAttributes={() => setAttributesModalOpen(true)}
          onOpenMap={() => setExpandedMapOpen(true)}
          onOpenTouchSettings={() => setTouchSettingsOpen(true)}
          onOpenAdminPanel={() => setAdminPanelOpen(true)}
          onReturnToTavern={() => {
            if (onReturnToTavern) {
              onReturnToTavern();
            } else if (onJoinRoom) {
              onJoinRoom('TAVERN-HUB', me.heroClass);
            }
          }}
          onLeaveRoom={onLeaveRoom}
          isAdmin={Boolean(me.isAdmin)}
        />
      )}

      {/* Compact Floating Option Buttons Anchored Below World Typewriter Bubble (Local Player Only) */}
      {me?.npcDialogue && (() => {
        const dlg = me.npcDialogue!;
        const handlePickOption = (optionId: string) => {
          sfx.playUiClick('confirm');
          if (optionId === 'reset_stats') {
            onSendAdminCommand?.({ type: 'player:reset_attributes' });
          } else if (optionId === 'goodbye') {
            onSendAdminCommand?.({ type: 'player:dialogue_close' });
          } else {
            onSendAdminCommand?.({ type: 'player:dialogue_pick', optionId });
          }
        };
        const anchored = npcDialogueAnchor && npcDialogueAnchor.npcId === dlg.npcId;
        const clampedLeft =
          anchored && typeof window !== 'undefined'
            ? Math.max(130, Math.min(window.innerWidth - 130, npcDialogueAnchor.screenX))
            : undefined;
        const clampedTop =
          anchored && typeof window !== 'undefined'
            ? Math.max(88, Math.min(window.innerHeight - 64, npcDialogueAnchor.screenY))
            : undefined;

        return (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={
              anchored && clampedLeft !== undefined && clampedTop !== undefined
                ? { left: `${clampedLeft}px`, top: `${clampedTop}px`, transform: 'translateX(-50%)' }
                : undefined
            }
            className={`pixel-banner-plaque fixed z-40 pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-2 border-2 border-[#D9AA52] ${
              anchored ? '' : 'bottom-24 left-1/2 -translate-x-1/2'
            }`}
          >
            {dlg.options && dlg.options.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handlePickOption(opt.id)}
                className="stone-button stone-button-gold font-dialogue text-[10px] sm:text-[11px] py-1 px-2.5 min-h-0"
              >
                [{idx + 1}] {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                onSendAdminCommand?.({ type: 'player:dialogue_close' });
              }}
              className="stone-button stone-button-dark font-dialogue text-[10px] sm:text-[11px] py-1 px-2 min-h-0"
              title="Close [Esc]"
            >
              [Esc] Close
            </button>
          </div>
        );
      })()}

      {/* Open World Respawn Countdown Overlay */}
      {isOpenWorld && me?.downed && (
        <div className="fixed inset-x-0 top-24 sm:top-28 z-30 flex justify-center px-4 pointer-events-none">
          <div className="pixel-banner-plaque relative px-6 py-3 border-2 border-[#EF4444] text-center space-y-1">
            <PixelCornerRivets color="#EF4444" />
            <div className="pixel-heading text-base sm:text-lg font-bold text-[#FCA5A5]">
              Fallen in Battle
            </div>
            <div className="font-mono text-xs text-[#FDE68A] tabular-nums">
              Respawning in {Math.max(0.1, (me.downedTimerMs || 0) / 1000).toFixed(1)}s...
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Modal (Dungeon Expeditions only) */}
      {(snapshot.status === 'victory' || snapshot.status === 'defeat') && !isOpenWorld && (
        <div className="fixed inset-0 z-50 pixel-backdrop flex items-center justify-center p-4">
          <div className="pixel-banner-plaque relative max-w-lg w-full p-5 sm:p-7 space-y-5 my-auto">
            <PixelCornerRivets
              color={snapshot.status === 'victory' ? '#FCD34D' : '#EF4444'}
              size="md"
            />
            <div className="flex flex-col items-center text-center space-y-2">
              {snapshot.status === 'victory' ? (
                <PixelCrownCrest size={28} />
              ) : (
                <PixelSkullCrest size={28} />
              )}
              <h2
                className={`pixel-heading text-2xl sm:text-3xl font-bold ${
                  snapshot.status === 'victory'
                    ? 'text-[#FDE68A]'
                    : 'text-[#FCA5A5]'
                }`}
              >
                {snapshot.status === 'victory'
                  ? 'Victory — Beyond Reclaimed!'
                  : 'Expedition Fallen'}
              </h2>
              <PixelDivider
                accent={snapshot.status === 'victory' ? '#D9AA52' : '#EF4444'}
                secondary={snapshot.status === 'victory' ? '#FCD34D' : '#FCA5A5'}
              />
              <p className="text-xs sm:text-sm text-[#D6D4E2] font-mono tabular-nums">
                Floor {snapshot.floor} · {snapshot.difficulty} · Seed {snapshot.seed} · {formatTime(snapshot.elapsedSec)}
              </p>
            </div>

            <div className="pixel-plaque divide-y divide-[#2E2B3E]">
              {snapshot.players.map((p) => (
                <div
                  key={p.id}
                  className="px-3 py-2 sm:px-4 sm:py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-mono tabular-nums"
                >
                  <div className="truncate">
                    <span className="font-display text-sm sm:text-base text-white">
                      {p.username}
                    </span>{' '}
                    <span className="text-[#B8B6C6]">
                      · Lv.{p.level} {HERO_CLASSES[p.heroClass].name}
                    </span>
                  </div>
                  <div className="text-[#E6E4F0] whitespace-nowrap text-right">
                    {p.kills} Kills · {p.revives} Revives
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col items-center justify-center gap-3 pt-1">
              {(() => {
                const isHost = Boolean(
                  snapshot.hostId
                    ? snapshot.hostId === playerId
                    : snapshot.hostName === me?.username
                );

                if (isTavern || isHost) {
                  return (
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      {!isTavern && onReturnToPartyLobby && (
                        <button
                          type="button"
                          onClick={() => {
                            sfx.playUiClick('confirm');
                            onReturnToPartyLobby();
                          }}
                          className="stone-button stone-button-gold px-7 py-3 text-base"
                        >
                          Return to Party Lobby
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          sfx.playUiClick();
                          onRestartRun();
                        }}
                        className={`stone-button ${
                          !isTavern && onReturnToPartyLobby
                            ? 'stone-button-blue px-6 py-3'
                            : 'stone-button-gold px-8 py-3 text-lg'
                        }`}
                      >
                        Play Again
                      </button>
                      {!isTavern && (
                        <button
                          type="button"
                          onClick={() => {
                            sfx.playUiClick();
                            onLeaveRoom();
                          }}
                          className="stone-button stone-button-dark px-6 py-3"
                        >
                          Leave Party
                        </button>
                      )}
                    </div>
                  );
                }

                return (
                  <>
                    <p className="text-xs font-mono text-[#FDE68A] text-center">
                      Waiting for host ({snapshot.hostName || 'Party Host'}) to return to the party lobby or restart...
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        sfx.playUiClick();
                        onLeaveRoom();
                      }}
                      className="stone-button stone-button-dark px-6 py-3"
                    >
                      Leave Party
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Floating Prompt near Portal in Tavern */}
      {isTavern && nearPortal && !expeditionGateOpen && (
        <div className="pixel-banner-plaque fixed bottom-24 left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex items-center gap-2.5 px-4 py-2 border-2 border-[#D9AA52]">
          <PixelCornerRivets />
          <span className="pixel-heading font-bold text-xs sm:text-sm text-[#FCD34D] flex items-center gap-1.5">
            Ancient Expedition Portal
          </span>
          <button
            type="button"
            onClick={() => {
              sfx.playUiClick();
              setExpeditionGateOpen(true);
            }}
            className="stone-button stone-button-gold h-9 text-xs px-4"
          >
            [E] Open Gate
          </button>
        </div>
      )}

      {/* Expedition Gate Modal */}
      {expeditionGateOpen && (
        <ExpeditionGateModal
          userHeroClass={me.heroClass}
          defaultHostName={me.username}
          rooms={rooms}
          onCreateExpedition={(opts) => {
            if (onCreateRoom) {
              onCreateRoom(opts);
            }
          }}
          onJoinExpedition={(targetRoomId, heroClass) => {
            if (onJoinRoom) {
              onJoinRoom(targetRoomId, heroClass);
            }
          }}
          onClose={() => setExpeditionGateOpen(false)}
        />
      )}

      {/* Touch Controls Setup Modal */}
      {touchSettingsOpen && (
        <TouchSettingsModal
          settings={touchSettings}
          forceTouchGamepad={forceTouchGamepad}
          onUpdateSettings={handleUpdateTouchSettings}
          onToggleForceGamepad={handleToggleForceGamepad}
          onClose={() => setTouchSettingsOpen(false)}
        />
      )}

      {/* Stat Allocation Modal Panel */}
      {attributesModalOpen && me && (() => {
        const currentFloor = Math.max(1, snapshot?.floor || 1);
        const liveStats = calculatePlayerStatProjections(me, currentFloor);
        return (
          <div className="fixed inset-0 z-50 pixel-backdrop flex items-center justify-center p-2 sm:p-4 pb-safe pt-safe pl-safe pr-safe">
            <div className="pixel-banner-plaque relative w-full max-w-lg max-h-[92dvh] overflow-hidden flex flex-col">
              <PixelCornerRivets size="md" />
              <div className="pixel-battlement-bar px-4 sm:px-6 py-3 flex items-center justify-between shrink-0">
                <div>
                  <h2 className="pixel-heading text-lg text-white font-bold flex items-center gap-2">
                    <span>Adventurer Attributes</span>
                    <span className="text-xs font-mono px-2 py-0.5 bg-[#1B1926] border border-[#D9AA52]/55 text-[#D9AA52]">
                      {me.level >= MAX_LEVEL ? 'MAX LEVEL' : `Lv. ${me.level}`}
                    </span>
                  </h2>
                  <p className="text-xs text-[#8E8C9E]">
                    {me.username} · {HERO_CLASSES[me.heroClass].name}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-mono text-[#8E8C9E]">Available</div>
                    <div className="text-sm font-mono font-bold text-[#FCD34D]">
                      {me.attributePoints} PTS
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playUiClick();
                      setAttributesModalOpen(false);
                    }}
                    className="stone-button stone-button-dark w-8 h-8 p-0 text-white text-sm font-bold"
                    title="Close [Esc]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-3 sm:space-y-5 custom-scrollbar">

              {/* Live Stat Projections Quick Card */}
              <div className="stone-input p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono uppercase text-[#FCD34D] font-bold">PROJECTIONS</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playUiClick();
                      setAttributesModalOpen(false);
                      setInventoryModalOpen(true);
                    }}
                    className="stone-button stone-button-gold py-0.5 px-2.5 text-[10px] font-mono font-bold"
                  >
                    Inventory [I]
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center font-mono text-[11px]">
                  <div className="bg-[#1A1828] p-1.5 border border-[#3A384C]">
                    <div className="text-[9px] text-[#94A3B8] uppercase">Eff. DPS</div>
                    <div className="font-bold" style={{ color: COMBAT_STAT_COLORS.dps }}>{liveStats.effectiveDps}</div>
                  </div>
                  <div className="bg-[#1A1828] p-1.5 border border-[#3A384C]">
                    <div className="text-[9px] text-[#94A3B8] uppercase">Eff. HP</div>
                    <div className="font-bold" style={{ color: COMBAT_STAT_COLORS.ehp }}>{liveStats.effectiveHp}</div>
                  </div>
                  <div className="bg-[#1A1828] p-1.5 border border-[#3A384C]">
                    <div className="text-[9px] text-[#94A3B8] uppercase">Max HP</div>
                    <div className="font-bold" style={{ color: COMBAT_STAT_COLORS.hp }}>{liveStats.maxHp}</div>
                  </div>
                  <div className="bg-[#1A1828] p-1.5 border border-[#3A384C]">
                    <div className="text-[9px] text-[#94A3B8] uppercase">
                      {me.heroClass === 'cleric' ? 'Sustain' : 'Crit Rate'}
                    </div>
                    <div
                      className="font-bold"
                      style={{ color: me.heroClass === 'cleric' ? COMBAT_STAT_COLORS.hp : COMBAT_STAT_COLORS.crit }}
                    >
                      {me.heroClass === 'cleric' ? `${liveStats.healingPerSec}/s` : `${liveStats.critChancePct}%`}
                    </div>
                  </div>
                  <div className="bg-[#1A1828] p-1.5 border border-[#3A384C] col-span-2 sm:col-span-1">
                    <div className="text-[9px] text-[#94A3B8] uppercase">Armor</div>
                    <div className="font-bold" style={{ color: COMBAT_STAT_COLORS.armor }}>{liveStats.physicalResistPct}%</div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {(() => {
                  const renderQuickButtons = (attrKey: 'strength' | 'dexterity' | 'vitality' | 'intelligence' | 'faith', currentVal: number) => {
                    const atMax = currentVal >= MAX_ATTRIBUTE;
                    const noPts = me.attributePoints <= 0;
                    return (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={noPts || atMax}
                          onClick={() => {
                            sfx.playUiClick('confirm');
                            onSendAdminCommand?.({ type: 'player:spend_attribute', attribute: attrKey, amount: 1 });
                          }}
                          className="stone-button stone-button-dark py-1.5 px-2 text-[11px] font-bold disabled:opacity-30"
                          title="+1"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          disabled={me.attributePoints < 5 || atMax}
                          onClick={() => {
                            sfx.playUiClick('confirm');
                            onSendAdminCommand?.({ type: 'player:spend_attribute', attribute: attrKey, amount: 5 });
                          }}
                          className="stone-button stone-button-dark py-1.5 px-2 text-[11px] font-bold disabled:opacity-30"
                          title="+5"
                        >
                          +5
                        </button>
                        <button
                          type="button"
                          disabled={me.attributePoints < 10 || atMax}
                          onClick={() => {
                            sfx.playUiClick('confirm');
                            onSendAdminCommand?.({ type: 'player:spend_attribute', attribute: attrKey, amount: 10 });
                          }}
                          className="stone-button stone-button-dark py-1.5 px-2 text-[11px] font-bold disabled:opacity-30"
                          title="+10"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          disabled={noPts || atMax}
                          onClick={() => {
                            sfx.playUiClick('confirm');
                            const maxSpend = Math.max(1, MAX_ATTRIBUTE - currentVal);
                            onSendAdminCommand?.({ type: 'player:spend_attribute', attribute: attrKey, amount: maxSpend });
                          }}
                          className="stone-button stone-button-dark py-1.5 px-2.5 text-[11px] font-bold text-[#FCD34D] disabled:opacity-30"
                          title="Spend remaining points"
                        >
                          MAX
                        </button>
                      </div>
                    );
                  };

                  return PRIMARY_STAT_ORDER.map((attrKey) => {
                    const meta = PRIMARY_STAT_THEME[attrKey];
                    const currentVal = me[attrKey] || 0;
                    return (
                      <div
                        key={attrKey}
                        className="stone-plaque px-3.5 py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <StatIcon attr={attrKey} size={32} framed />
                          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                            <span
                              className="text-xs font-mono font-bold tracking-wide"
                              style={{ color: meta.color }}
                            >
                              {meta.short} · {meta.name.toUpperCase()}
                            </span>
                            <span
                              className="text-xs font-mono font-bold bg-[#252336] px-2 py-0.5 border tabular-nums"
                              style={{ color: meta.textColor, borderColor: meta.borderColor }}
                            >
                              {currentVal} / {MAX_ATTRIBUTE}
                            </span>
                          </div>
                        </div>
                        {renderQuickButtons(attrKey, currentVal)}
                      </div>
                    );
                  });
                })()}
              </div>

              </div>
              <div className="pixel-battlement-footer px-4 sm:px-6 py-2.5 flex items-center justify-between shrink-0">
                <p className="text-[11px] font-mono text-[#8E8C9E]">
                  +3 PTS / level (Cap Lv. {MAX_LEVEL})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick('confirm');
                    onSendAdminCommand?.({ type: 'player:reset_attributes' });
                  }}
                  className="stone-button stone-button-red text-xs py-1.5 px-3 font-mono font-bold"
                  title="Refund all allocated points"
                >
                  Reset Stats
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Advanced Inventory & Character Sheet Modal */}
      {inventoryModalOpen && me && (
        <CharacterInventoryModal
          player={me}
          floor={Math.max(1, snapshot?.floor || 1)}
          onClose={() => setInventoryModalOpen(false)}
          onSendAdminCommand={onSendAdminCommand}
          onUnequipRelic={(relicId) => onSendAdminCommand?.({ type: 'player:unequip_relic', relicId })}
        />
      )}

      {/* Exclusive Developer Admin Control Panel Modal */}
      {me && (
        <AdminPanel
          me={me}
          players={snapshot.players}
          isOpen={adminPanelOpen}
          onClose={() => setAdminPanelOpen(false)}
          onSendAdminCommand={(msg) => {
            if (onSendAdminCommand) {
              onSendAdminCommand(msg);
            }
          }}
        />
      )}

      {/* Expanded Fullscreen Tactical Map Modal */}
      {expandedMapOpen && (
        <ExpandedMapModal
          map={map}
          snapshot={snapshot}
          playerId={playerId}
          onClose={() => setExpandedMapOpen(false)}
        />
      )}

      {/* Cinematic Chapter I & Floor Descent Transition Overlay */}
      {cinematicIntro && (
        <CinematicIntroOverlay
          key={cinematicIntro.transitionId}
          floor={cinematicIntro.floor}
          biome={cinematicIntro.biome}
          biomeTitle={cinematicIntro.biomeTitle}
          difficulty={cinematicIntro.difficulty}
          isInitialChapterEntry={cinematicIntro.isInitialChapterEntry}
          onComplete={handleDismissIntro}
        />
      )}

      {/* Proximity Voice HUD */}
      {me && (
        <VoiceHUD
          roomId={snapshot.roomId}
          tokenAuthHeader={authToken ? `Bearer ${authToken}` : ''}
          userId={playerId}
          username={me.username}
          latestSnapshotRef={latestSnapshotRef}
          myPos={voiceMyPos}
          otherPlayers={voiceOtherPlayers}
          hasTouchControls={Boolean(isTouchDevice || forceTouchGamepad)}
          mapWidth={map.width}
          mapHeight={map.height}
        />
      )}
    </div>
  );
};
