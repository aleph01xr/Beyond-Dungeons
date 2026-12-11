import React, { useEffect, useState } from 'react';
import { sfx } from '../client/sound.ts';
import {
  HERO_CLASSES,
  RELIC_CATALOG,
  type DifficultyTier,
  type HeroClassId,
  type RoomSummary,
  type UserProfile,
} from '../shared/types.ts';
import {
  GUARDIAN_STATUS_EFFECTS,
  COMBAT_STATUS_EFFECTS,
  ALL_STATUS_EFFECTS,
} from '../shared/statusEffects.ts';
import { PixelHeroPreview } from './PixelHeroPreview.tsx';
import { RelicPixelFrame } from './RelicPixelIcon.tsx';
import { StatusPixelFrame } from './StatusPixelIcon.tsx';
import { StatIcon } from './StatIcon.tsx';
import {
  resolveActiveTacticalDef,
} from '../shared/armaments.ts';
import {
  loadSavedTouchSettings,
  saveTouchSettings,
  type TouchSettings,
} from './TouchControls.tsx';
import { TouchSettingsModal } from './TouchSettingsModal.tsx';
import { useFullscreenState } from '../client/fullscreen.ts';
import { hydrateDailyQuestsForAccount } from '../shared/dailyQuests.ts';
import { hydrateArmamentShopForAccount } from '../shared/armamentShop.ts';
import { DailyQuestsPanel } from './DailyQuestsPanel.tsx';
import { ArmamentShopPanel } from './ArmamentShopPanel.tsx';
import { COMBAT_STAT_COLORS, PRIMARY_STAT_THEME } from '../shared/statTheme.ts';
import {
  PixelCornerRivets,
  PixelCrownCrest,
  PixelDivider,
  PixelDungeonBackdrop,
  PixelRpgDialogBox,
  PixelScenicBackdrop,
  PixelScrollBanner,
} from './PixelUiChrome.tsx';

interface SanctuaryLobbyProps {
  user: UserProfile;
  authToken: string;
  onUserUpdated: (user: UserProfile) => void;
  rooms: RoomSummary[];
  onlineCount: number;
  selectedClass: HeroClassId;
  onSelectClass: (heroClass: HeroClassId) => void;
  onCreateRoom: (opts: {
    name: string;
    difficulty: DifficultyTier;
    seed?: number;
    heroClass: HeroClassId;
  }) => void;
  onJoinRoom: (roomId: string, heroClass: HeroClassId) => void;
  onLogout: () => void;
  errorBanner: string | null;
  wsStatus?: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  joiningRoomLabel?: string | null;
}

type LobbyView = 'home' | 'expeditions' | 'quests' | 'shop' | 'classes' | 'codex' | 'controls';
type MenuHintKey = 'default' | 'tavern' | 'coop' | 'openworld' | 'quests' | 'shop' | 'codex' | 'controls';

export const SanctuaryLobby: React.FC<SanctuaryLobbyProps> = ({
  user,
  authToken,
  onUserUpdated,
  rooms,
  onlineCount,
  selectedClass,
  onCreateRoom,
  onJoinRoom,
  onLogout,
  errorBanner,
  wsStatus,
  joiningRoomLabel,
}) => {
  const [activeView, setActiveView] = useState<LobbyView>('home');
  const [hoveredHint, setHoveredHint] = useState<MenuHintKey>('default');
  const [roomName, setRoomName] = useState(`${user.username}'s Party`);
  const [difficulty, setDifficulty] = useState<DifficultyTier>('Normal');
  const [seedInput, setSeedInput] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [muted, setMuted] = useState(() => sfx.isMuted());
  const [isFullscreen, toggleFullscreen] = useFullscreenState();
  const [relicFilter, setRelicFilter] = useState<'all' | 'status' | 'offensive' | 'defensive' | 'mobility' | 'coop'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'guardian' | 'combat'>('all');
  const [codexSubTab, setCodexSubTab] = useState<'relics' | 'statuses'>('relics');

  const [touchSettings, setTouchSettings] = useState<TouchSettings>(() => loadSavedTouchSettings());
  const [touchSettingsOpen, setTouchSettingsOpen] = useState(false);
  const [forceTouchGamepad, setForceTouchGamepad] = useState<boolean>(() => {
    try {
      return localStorage.getItem('beyond_force_touch') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    sfx.startTavernAmbience();

    const handleFirstUserGesture = () => {
      sfx.unlockAudio();
      sfx.startTavernAmbience();
    };

    window.addEventListener('pointerdown', handleFirstUserGesture, { once: true });
    window.addEventListener('keydown', handleFirstUserGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstUserGesture);
      window.removeEventListener('keydown', handleFirstUserGesture);
      sfx.stopTavernAmbience();
    };
  }, []);

  const handleQuickStart = () => {
    sfx.playUiClick();
    const joinable = rooms.find(
      (r) =>
        r.roomId !== 'TAVERN-HUB' &&
        r.roomId !== 'OPEN-WORLD' &&
        r.status === 'waiting' &&
        r.playerCount < r.maxPlayers
    );
    if (joinable) {
      onJoinRoom(joinable.roomId, selectedClass);
    } else {
      onCreateRoom({
        name: `${user.username}'s Expedition`,
        difficulty,
        heroClass: selectedClass,
      });
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sfx.playUiClick();
    const parsedSeed = seedInput.trim() ? Number(seedInput.trim()) : undefined;
    onCreateRoom({
      name: roomName.trim() || `${user.username}'s Expedition`,
      difficulty,
      seed: parsedSeed && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
      heroClass: selectedClass,
    });
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    sfx.playUiClick();
    onJoinRoom(joinCode.trim().toUpperCase(), selectedClass);
  };

  const handleEnterTavern = () => {
    sfx.playUiClick();
    onJoinRoom('TAVERN-HUB', selectedClass);
  };

  const handleEnterOpenWorld = () => {
    sfx.playUiClick();
    onJoinRoom('OPEN-WORLD', selectedClass);
  };

  const currentClassDef = HERO_CLASSES[selectedClass] || HERO_CLASSES.vanguard;
  const dailySummary = hydrateDailyQuestsForAccount(user);
  const readyDailyCount = dailySummary.quests.filter((q) => q.completed && !q.claimed).length;
  const shopSummary = hydrateArmamentShopForAccount(user);
  const affordableShopCount = shopSummary.items.filter(
    (item) => item.classMatch && !item.owned && item.canAfford
  ).length;

  const openPartyCount = rooms.filter(
    (r) => r.roomId !== 'TAVERN-HUB' && r.roomId !== 'OPEN-WORLD' && r.status === 'waiting'
  ).length;

  const homeDialogLines: Record<MenuHintKey, string[]> = {
    default: [
      `Welcome, ${user.username}. Choose your path in the Sanctuary.`,
      'New here? Enter the Tavern Hub to test your skills on training dummies, or host a Co-op Dungeon.',
    ],
    tavern: [
      'Sanctuary Tavern Hub (Safe Zone)',
      'Walk around in real time, speak with Aleph & Vesper, practice on dummies, or enter the Expedition Gate.',
    ],
    coop: [
      'Co-op Dungeon Expeditions (1–4 Players)',
      openPartyCount > 0
        ? `${openPartyCount} open party lobby waiting. Host your own run or join with a room code.`
        : 'Host a new multi-floor expedition (Floors 1–10) or enter a friend’s room code.',
    ],
    openworld: [
      'Verdant Borderlands (Open World PvP)',
      'Shared wilderness arena with live players, open PvP skirmishes, and healing shrine fonts.',
    ],
    quests: [
      'Daily Sanctuary Quests',
      readyDailyCount > 0
        ? `You have ${readyDailyCount} completed quest reward${readyDailyCount > 1 ? 's' : ''} ready to claim!`
        : 'Complete daily challenges for extra Gold and progression.',
    ],
    shop: [
      'Sanctuary Armory Shop',
      affordableShopCount > 0
        ? `Spend your ${user.gold ?? 0} Gold — ${affordableShopCount} upgrade${affordableShopCount > 1 ? 's' : ''} affordable now.`
        : `Browse weapons & vestments for your ${currentClassDef.name}.`,
    ],
    codex: [
      'Hero Classes & Relic Codex',
      `Inspect all 4 hero classes, ${RELIC_CATALOG.length} ancient relics, and status effects.`,
    ],
    controls: [
      'Controls & Touch Settings',
      'View desktop hotkeys, co-op mechanics, or configure mobile virtual controls.',
    ],
  };

  // HOME SCREEN: Calm, uncluttered 100dvh Phaser-PixUI RPG Hub
  if (activeView === 'home') {
    return (
      <div className="relative h-[100dvh] w-screen overflow-y-auto overflow-x-hidden bg-[#08070D] text-[#ECEAF2] flex flex-col justify-between p-4 sm:p-6 select-none">
        <PixelScenicBackdrop variant="sanctuary" />

        {/* Quiet Top Bar: Compact Hero Plaque + Utility Actions */}
        <header className="relative z-10 w-full max-w-[1040px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="pixel-plaque px-3 py-1.5 flex items-center gap-2.5">
            <PixelHeroPreview
              heroClass={currentClassDef.id}
              equippedWeapon={currentClassDef.id === user.lockedClass ? user.equippedWeapon : undefined}
              equippedVestment={currentClassDef.id === user.lockedClass ? user.equippedVestment : undefined}
              size={28}
            />
            <div className="font-mono text-xs tabular-nums flex items-center gap-2">
              <span className="font-bold text-white">{user.username}</span>
              {user.isAdmin && (
                <span className="px-1.5 py-0.2 bg-[#D9AA52] text-[#141008] text-[10px] font-bold">
                  ADMIN
                </span>
              )}
              <span className="text-[#8E8C9E]" aria-hidden="true">·</span>
              <span className="text-[#FCD34D]">{currentClassDef.name} Lv.{user.level || 1}</span>
              <span className="text-[#8E8C9E]" aria-hidden="true">·</span>
              <span className="text-[#FDE68A]">{user.gold ?? 0}G</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setTouchSettingsOpen(true);
              }}
              className="stone-button stone-button-dark px-2.5 py-1.5 text-[11px] min-h-[38px]"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.unlockAudio();
                if (muted) {
                  sfx.startTavernAmbience(true);
                  setMuted(false);
                } else {
                  sfx.stopTavernAmbience();
                  sfx.toggleMute();
                  setMuted(true);
                }
              }}
              className={`stone-button px-2.5 py-1.5 text-[11px] min-h-[38px] ${
                muted ? 'stone-button-red' : 'stone-button-green'
              }`}
            >
              Hearth Ambience: {muted ? 'Off' : 'On'}
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                toggleFullscreen();
              }}
              className="hidden sm:inline-flex stone-button stone-button-dark px-2.5 py-1.5 text-[11px] min-h-[38px]"
            >
              {isFullscreen ? 'Exit FS' : 'Full Screen'}
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                onLogout();
              }}
              className="stone-button stone-button-dark px-2.5 py-1.5 text-[11px] min-h-[38px]"
            >
              Sign Out
            </button>
          </div>
        </header>

        {errorBanner && (
          <div
            role="alert"
            className="relative z-10 w-full max-w-[540px] mx-auto stone-plaque px-4 py-2.5 border-[#8E3B46] bg-[#2D1418] text-xs sm:text-sm text-[#FECACA] text-center"
          >
            {errorBanner}
          </div>
        )}

        {joiningRoomLabel && !errorBanner && (
          <div
            role="status"
            className="relative z-10 w-full max-w-[540px] mx-auto stone-plaque px-4 py-2 border-[#D9AA52] bg-[#221A10] text-xs sm:text-sm text-[#FDE68A] text-center font-mono"
          >
            {wsStatus === 'connected'
              ? `Entering ${joiningRoomLabel}...`
              : `Connecting to server to enter ${joiningRoomLabel}...`}
          </div>
        )}

        {/* Centerpiece: Scroll Title + Centered RPG Menu Buttons */}
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center gap-6 sm:gap-7 py-4">
          <PixelScrollBanner
            title="SANCTUARY KEEP"
            subtitle="Beyond · Select Mode"
          />

          {/* 3 Primary Play Choices */}
          <div className="flex flex-col items-center gap-3 w-full max-w-[280px]">
            <button
              type="button"
              onClick={handleEnterTavern}
              onMouseEnter={() => setHoveredHint('tavern')}
              onFocus={() => setHoveredHint('tavern')}
              onMouseLeave={() => setHoveredHint('default')}
              className="pixel-rpg-btn pixel-rpg-btn-gold w-full h-12 text-lg"
            >
              Enter Tavern Hub
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('expeditions');
              }}
              onMouseEnter={() => setHoveredHint('coop')}
              onFocus={() => setHoveredHint('coop')}
              onMouseLeave={() => setHoveredHint('default')}
              className="pixel-rpg-btn pixel-rpg-btn-crimson w-full h-12 text-lg gap-2"
            >
              <span>Co-op Dungeon</span>
              {openPartyCount > 0 && (
                <span className="px-1.5 py-0.5 bg-[#160D1C] border border-[#D9AA52] font-mono text-[10px] text-[#FCD34D]">
                  {openPartyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleEnterOpenWorld}
              onMouseEnter={() => setHoveredHint('openworld')}
              onFocus={() => setHoveredHint('openworld')}
              onMouseLeave={() => setHoveredHint('default')}
              className="pixel-rpg-btn pixel-rpg-btn-plum w-full h-11 text-base"
            >
              Enter Open World
            </button>
          </div>

          {/* 4 Quiet Sanctuary Side Books / Utilities */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full max-w-[540px]">
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('quests');
              }}
              onMouseEnter={() => setHoveredHint('quests')}
              onFocus={() => setHoveredHint('quests')}
              onMouseLeave={() => setHoveredHint('default')}
              className="stone-button stone-button-dark py-2 px-3 text-xs min-h-[40px] gap-1.5"
            >
              <span>Daily Quests</span>
              {readyDailyCount > 0 && (
                <span className="px-1.5 py-0.2 bg-[#15803D] border border-[#061D0F] text-[#DCFCE7] font-mono text-[10px]">
                  {readyDailyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('shop');
              }}
              onMouseEnter={() => setHoveredHint('shop')}
              onFocus={() => setHoveredHint('shop')}
              onMouseLeave={() => setHoveredHint('default')}
              className="stone-button stone-button-dark py-2 px-3 text-xs min-h-[40px] gap-1.5"
            >
              <span>Armory Shop</span>
              {affordableShopCount > 0 && (
                <span className="px-1.5 py-0.2 bg-[#D9AA52] border border-[#1A1206] text-[#141008] font-mono text-[10px]">
                  {affordableShopCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('classes');
              }}
              onMouseEnter={() => setHoveredHint('codex')}
              onFocus={() => setHoveredHint('codex')}
              onMouseLeave={() => setHoveredHint('default')}
              className="stone-button stone-button-dark py-2 px-3 text-xs min-h-[40px]"
            >
              Hero &amp; Codex
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('controls');
              }}
              onMouseEnter={() => setHoveredHint('controls')}
              onFocus={() => setHoveredHint('controls')}
              onMouseLeave={() => setHoveredHint('default')}
              className="stone-button stone-button-dark py-2 px-3 text-xs min-h-[40px]"
            >
              Controls
            </button>
          </div>
        </main>

        {/* Bottom Quiet Stats + Signature RPG Dialogue Guide Box */}
        <footer className="relative z-10 w-full max-w-[920px] mx-auto space-y-2">
          <div className="flex items-center justify-end px-1 font-mono text-xs text-[#E2E0EC]/80 tabular-nums [text-shadow:1px_1px_0_#07050A]">
            {onlineCount} Online · Best Floor {user.highestFloor}
          </div>

          <PixelRpgDialogBox lines={homeDialogLines[hoveredHint]} />
        </footer>

        {touchSettingsOpen && (
          <TouchSettingsModal
            settings={touchSettings}
            forceTouchGamepad={forceTouchGamepad}
            onUpdateSettings={(newSettings) => {
              setTouchSettings(newSettings);
              saveTouchSettings(newSettings);
            }}
            onToggleForceGamepad={(forced) => {
              setForceTouchGamepad(forced);
              try {
                localStorage.setItem('beyond_force_touch', String(forced));
              } catch {
                // ignore
              }
            }}
            onClose={() => setTouchSettingsOpen(false)}
          />
        )}
      </div>
    );
  }

  // SUB-VIEW HEADER TITLE
  const subViewTitle =
    activeView === 'expeditions'
      ? 'Co-op Dungeon Expeditions'
      : activeView === 'quests'
        ? 'Daily Sanctuary Quests'
        : activeView === 'shop'
          ? 'Sanctuary Armory Shop'
          : activeView === 'classes'
            ? 'Hero Classes'
            : activeView === 'codex'
              ? 'Relic & Status Codex'
              : 'Controls Guide';

  // FOCUSED SUB-VIEW SCREEN (One clean screen at a time with explicit Back button)
  return (
    <div className="relative min-h-screen bg-[#08070D] text-[#ECEAF2] flex flex-col">
      <PixelDungeonBackdrop accent="#D9AA52" />

      <header className="pixel-battlement-bar sticky top-0 z-30 px-4 sm:px-8 py-3">
        <div className="max-w-[1140px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setActiveView('home');
              }}
              className="stone-button stone-button-gold px-3.5 py-2 text-xs min-h-[38px]"
            >
              Back to Sanctuary
            </button>
            <h1 className="font-display text-lg sm:text-2xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
              {subViewTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {(activeView === 'classes' || activeView === 'codex') && (
              <div className="flex items-center gap-1.5 bg-[#14131C] p-1 border-2 border-[#0B0A10]">
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick();
                    setActiveView('classes');
                  }}
                  className={`stone-button px-3 py-1 text-xs ${
                    activeView === 'classes' ? 'stone-button-gold' : 'stone-button-dark'
                  }`}
                >
                  Heroes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick();
                    setActiveView('codex');
                  }}
                  className={`stone-button px-3 py-1 text-xs ${
                    activeView === 'codex' ? 'stone-button-gold' : 'stone-button-dark'
                  }`}
                >
                  Relics &amp; Status
                </button>
              </div>
            )}

            {activeView === 'expeditions' && (
              <button
                type="button"
                onClick={handleQuickStart}
                className="stone-button stone-button-blue px-3.5 py-2 text-xs min-h-[38px]"
              >
                Quick Co-op
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-[1140px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        {errorBanner && (
          <div
            role="alert"
            className="stone-plaque px-4 py-3 border-[#8E3B46] bg-[#2D1418] text-sm text-[#FECACA]"
          >
            {errorBanner}
          </div>
        )}

        {joiningRoomLabel && !errorBanner && (
          <div
            role="status"
            className="stone-plaque px-4 py-2.5 border-[#D9AA52] bg-[#221A10] text-sm text-[#FDE68A] font-mono"
          >
            {wsStatus === 'connected'
              ? `Entering ${joiningRoomLabel}...`
              : `Connecting to server to enter ${joiningRoomLabel}...`}
          </div>
        )}

        {/* SUB-VIEW: CO-OP DUNGEON EXPEDITIONS */}
        {activeView === 'expeditions' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Active Parties & Join by Code */}
            <section className="lg:col-span-7 space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                    Active Co-op Expeditions
                  </h2>
                  <p className="text-xs sm:text-sm text-[#A19FAF] mt-0.5">
                    Join an open dungeon party or enter a room code.
                  </p>
                </div>

                <form onSubmit={handleJoinByCode} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="BYND-XXXX"
                    maxLength={10}
                    className="stone-input w-28 sm:w-32 px-3 py-2 font-mono text-xs text-white placeholder:text-[#747285]"
                  />
                  <button
                    type="submit"
                    className="stone-button stone-button-dark h-9 text-xs"
                  >
                    Join
                  </button>
                </form>
              </div>

              {rooms.length === 0 ? (
                <div className="pixel-plaque relative p-8 text-center space-y-3">
                  <PixelCornerRivets size="sm" />
                  <p className="font-display text-lg text-[#E6E4EE] [text-shadow:1px_1px_0_#09080E]">
                    No Open Parties Waiting
                  </p>
                  <p className="text-xs sm:text-sm text-[#9B99AB] max-w-md mx-auto">
                    Create a party lobby on the right to start a solo or co-op run across Floors 1–10.
                  </p>
                </div>
              ) : (
                <div className="pixel-banner-plaque relative divide-y-2 divide-[#14131C]">
                  <PixelCornerRivets size="sm" />
                  {rooms.map((room) => {
                    const isFull = room.playerCount >= room.maxPlayers;
                    const isLocked = room.status === 'playing';
                    const isEnded = room.status === 'victory' || room.status === 'defeat';
                    const joinDisabled = isFull || isLocked || isEnded;
                    const statusLabel =
                      room.status === 'waiting'
                        ? 'Waiting Lobby'
                        : room.status === 'playing'
                          ? 'In Progress'
                          : room.status === 'victory'
                            ? 'Victory'
                            : 'Fallen';
                    const statusColor =
                      room.status === 'waiting'
                        ? 'text-[#6EE7B7]'
                        : room.status === 'playing'
                          ? 'text-[#FCA5A5]'
                          : 'text-[#FDE68A]';

                    return (
                      <div
                        key={room.roomId}
                        className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#252533] transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-display text-base sm:text-lg text-white">
                              {room.name}
                            </span>
                            <span className="font-mono text-xs text-[#D9AA52] tabular-nums">
                              {room.roomId}
                            </span>
                            <span className={`font-mono text-[11px] font-semibold ${statusColor}`}>
                              {statusLabel}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9E9CAE] font-mono tabular-nums">
                            <span>Host: {room.hostName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{room.difficulty}</span>
                            <span aria-hidden="true">·</span>
                            <span>{room.status === 'waiting' ? 'Lobby' : `Floor ${room.floor}`}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {room.playerCount}/{room.maxPlayers} Heroes
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={joinDisabled}
                          onClick={() => {
                            sfx.playUiClick();
                            onJoinRoom(room.roomId, selectedClass);
                          }}
                          className={`stone-button px-5 py-2 h-auto text-xs ${
                            joinDisabled ? 'stone-button-dark opacity-50' : 'stone-button-blue'
                          }`}
                        >
                          {isLocked ? 'In Progress' : isEnded ? 'Ended' : isFull ? 'Full' : 'Join Lobby'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Host New Expedition */}
            <section className="lg:col-span-5 pixel-banner-plaque relative p-5 sm:p-6 space-y-5">
              <PixelCornerRivets size="md" />
              <div>
                <h2 className="font-display text-xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                  Create Party Lobby
                </h2>
                <p className="text-xs sm:text-sm text-[#A19FAF] mt-0.5">
                  Playing as {currentClassDef.name} ({resolveActiveTacticalDef(currentClassDef.id, user.equippedWeapon, null).name}).
                </p>
              </div>

              <div className="flex justify-center">
                <PixelDivider width={160} />
              </div>

              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-display tracking-wide uppercase text-[#C8C6D6]">
                    Expedition Name
                  </label>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    maxLength={28}
                    className="stone-input w-full px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-display tracking-wide uppercase text-[#C8C6D6]">
                    Difficulty Tier
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#14131C] border-2 border-[#0B0A10]">
                    {(['Normal', 'Heroic', 'Abyssal'] as DifficultyTier[]).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => {
                          sfx.playUiClick();
                          setDifficulty(tier);
                        }}
                        className={`stone-button py-2 px-1 text-xs min-h-[40px] ${
                          difficulty === tier ? 'stone-button-gold' : 'stone-button-dark'
                        }`}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-display tracking-wide uppercase text-[#C8C6D6]">
                    Dungeon Seed (Optional)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={seedInput}
                    onChange={(e) =>
                      setSeedInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))
                    }
                    placeholder="Random procedural seed"
                    className="stone-input w-full px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-[#6E6C80]"
                  />
                </div>

                <button
                  type="submit"
                  className="pixel-rpg-btn pixel-rpg-btn-gold w-full h-12 text-lg"
                >
                  Create Party Lobby
                </button>
              </form>
            </section>
          </div>
        )}

        {/* SUB-VIEW: DAILY QUESTS */}
        {activeView === 'quests' && (
          <DailyQuestsPanel
            user={user}
            authToken={authToken}
            onUserUpdated={onUserUpdated}
          />
        )}

        {/* SUB-VIEW: SANCTUARY ARMORY SHOP */}
        {activeView === 'shop' && (
          <ArmamentShopPanel
            user={user}
            authToken={authToken}
            onUserUpdated={onUserUpdated}
          />
        )}

        {/* SUB-VIEW: HERO CLASSES */}
        {activeView === 'classes' && (
          <section className="space-y-6">
            <div className="pixel-plaque relative flex flex-col md:flex-row md:items-center justify-between gap-4 p-5">
              <PixelCornerRivets size="sm" />
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                  Hero Classes
                </h2>
                <p className="text-xs sm:text-sm text-[#A8A6B8] mt-1">
                  Each account binds permanently to one hero class, weapon line, and passive kit.
                </p>
              </div>
              <div className="p-3 bg-[#14131C] border-2 border-[#D9AA52]/50 text-xs text-[#E6E4EE] font-mono shrink-0">
                <div className="text-[#9E9CAE] text-[11px]">Your Sworn Class:</div>
                <div className="text-sm font-display text-[#FCD34D] font-bold flex items-center gap-1.5 mt-0.5">
                  <PixelCrownCrest size={16} />
                  <span>{currentClassDef.name} — {currentClassDef.title}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {(Object.keys(HERO_CLASSES) as HeroClassId[]).map((cid) => {
                const c = HERO_CLASSES[cid];
                const isMyClass = selectedClass === cid;
                const statKey =
                  cid === 'vanguard'
                    ? 'strength'
                    : cid === 'ranger'
                      ? 'dexterity'
                      : cid === 'arcanist'
                        ? 'intelligence'
                        : 'faith';
                const statMeta = PRIMARY_STAT_THEME[statKey];

                return (
                  <div
                    key={cid}
                    className={`pixel-banner-plaque p-5 sm:p-6 flex flex-col justify-between gap-4 relative ${
                      isMyClass ? '' : 'opacity-90'
                    }`}
                    style={isMyClass ? { borderColor: '#85632E' } : undefined}
                  >
                    <PixelCornerRivets size="md" color={isMyClass ? '#FCD34D' : '#66637C'} />

                    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                      <div className="p-3 bg-[#15141E] border border-[#353346] shrink-0">
                        <PixelHeroPreview
                          heroClass={cid}
                          equippedWeapon={isMyClass ? user.equippedWeapon : undefined}
                          equippedVestment={isMyClass ? user.equippedVestment : undefined}
                          size={72}
                        />
                      </div>
                      <div className="space-y-1.5 flex-1 text-center sm:text-left min-w-0">
                        <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
                          <h3 className="font-display text-xl sm:text-2xl text-white font-semibold">
                            {c.name}
                          </h3>
                          <span className="text-[11px] font-mono text-[#FCD34D]">
                            {isMyClass ? 'Your Class' : c.roleBadge}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#D9AA52] font-mono">{c.title}</p>
                        <p className="text-xs text-[#E2E8F0]">
                          <strong className="text-[#9E9CAE] font-mono">Weapon:</strong> {c.weapon}
                        </p>

                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1 text-xs font-mono tabular-nums">
                          <span
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#171622] border font-bold"
                            style={{ color: statMeta.color, borderColor: statMeta.borderTint }}
                          >
                            <StatIcon attr={statKey} size={16} />
                            <span>{statMeta.short}</span>
                          </span>
                          <span className="px-2 py-0.5 bg-[#171622] border border-[#2F2E40]" style={{ color: COMBAT_STAT_COLORS.hp }}>
                            HP {c.maxHp}
                          </span>
                          <span className="px-2 py-0.5 bg-[#171622] border border-[#2F2E40]" style={{ color: COMBAT_STAT_COLORS.damage }}>
                            DMG {c.damage}
                          </span>
                          <span className="px-2 py-0.5 bg-[#171622] border border-[#2F2E40]" style={{ color: COMBAT_STAT_COLORS.speed }}>
                            SPD {c.speed}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#2C2B3B] text-xs leading-relaxed">
                      <div className="p-2.5 bg-[#1B1A26] border border-[#2D2C3D]">
                        <span className="font-semibold text-[#FDE047] font-mono">
                          Passive — {c.passiveName}:
                        </span>{' '}
                        <span className="text-[#C7C5D6]">{c.passiveDesc}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-white font-mono">
                          [1] {c.tacticalName}:
                        </span>{' '}
                        <span className="text-[#B4B2C4]">{c.tacticalDesc}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#D9AA52] font-mono">
                          [2] {c.ultName}:
                        </span>{' '}
                        <span className="text-[#B4B2C4]">{c.ultDesc}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SUB-VIEW: RELIC CODEX & STATUS EFFECTS */}
        {activeView === 'codex' && (
          <section className="space-y-4">
            <div className="pixel-plaque relative p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <PixelCornerRivets size="sm" />
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                Codex Archives
              </h2>

              <div className="flex items-center gap-2 bg-[#14131C] p-1 border-2 border-[#0B0A10]">
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick();
                    setCodexSubTab('relics');
                  }}
                  className={`stone-button px-3.5 py-1.5 text-xs ${
                    codexSubTab === 'relics' ? 'stone-button-gold' : 'stone-button-dark'
                  }`}
                >
                  Ancient Relics ({RELIC_CATALOG.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick();
                    setCodexSubTab('statuses');
                  }}
                  className={`stone-button px-3.5 py-1.5 text-xs ${
                    codexSubTab === 'statuses' ? 'stone-button-gold' : 'stone-button-dark'
                  }`}
                >
                  Status Effects ({ALL_STATUS_EFFECTS.length})
                </button>
              </div>
            </div>

            {codexSubTab === 'relics' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[#8E8C9E] font-mono mr-1">Filter:</span>
                  {(
                    [
                      { id: 'all', label: `All (${RELIC_CATALOG.length})` },
                      { id: 'status', label: 'Status Procs (6)' },
                      { id: 'offensive', label: 'Offense' },
                      { id: 'defensive', label: 'Defense' },
                      { id: 'mobility', label: 'Mobility' },
                      { id: 'coop', label: 'Co-op' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        sfx.playUiClick();
                        setRelicFilter(f.id);
                      }}
                      className={`stone-button px-2.5 py-1 text-xs ${
                        relicFilter === f.id ? 'stone-button-gold' : 'stone-button-dark'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {RELIC_CATALOG.filter((relic) => {
                    if (relicFilter === 'status') {
                      return [
                        'cinder_heart',
                        'rimefrost_shard',
                        'stormcaller_lodestone',
                        'viper_crucible',
                        'bloodletter_talisman',
                        'thorned_aegis',
                      ].includes(relic.id);
                    }
                    if (relicFilter === 'offensive') return relic.category === 'Offense';
                    if (relicFilter === 'defensive') return relic.category === 'Defense';
                    if (relicFilter === 'mobility') return relic.category === 'Mobility';
                    if (relicFilter === 'coop') return relic.category === 'Co-op';
                    return true;
                  }).map((relic) => (
                    <div key={relic.id} className="stone-plaque p-3.5 flex items-start gap-3 relative">
                      <RelicPixelFrame
                        relicId={relic.id}
                        accent={relic.accent}
                        size={30}
                        boxSize={42}
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            style={{ color: relic.accent }}
                            className="font-display text-base font-bold [text-shadow:1px_1px_0_#09080E] truncate"
                          >
                            {relic.name}
                          </h3>
                          <span className="text-[10px] text-[#9E9CAE] font-mono uppercase shrink-0">
                            {relic.category}
                          </span>
                        </div>
                        <p className="text-xs text-[#C7C5D5] leading-snug">{relic.summary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {codexSubTab === 'statuses' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[#8E8C9E] font-mono mr-1">Filter:</span>
                  {(
                    [
                      { id: 'all', label: `All (${ALL_STATUS_EFFECTS.length})` },
                      { id: 'guardian', label: `Boss Afflictions (${Object.keys(GUARDIAN_STATUS_EFFECTS).length})` },
                      { id: 'combat', label: `Combat Procs (${Object.keys(COMBAT_STATUS_EFFECTS).length})` },
                    ] as const
                  ).map((sf) => (
                    <button
                      key={sf.id}
                      type="button"
                      onClick={() => {
                        sfx.playUiClick();
                        setStatusFilter(sf.id);
                      }}
                      className={`stone-button px-2.5 py-1 text-xs ${
                        statusFilter === sf.id ? 'stone-button-gold' : 'stone-button-dark'
                      }`}
                    >
                      {sf.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(statusFilter === 'all'
                    ? ALL_STATUS_EFFECTS
                    : statusFilter === 'guardian'
                      ? Object.values(GUARDIAN_STATUS_EFFECTS)
                      : Object.values(COMBAT_STATUS_EFFECTS)
                  ).map((meta) => (
                    <div key={meta.id} className="stone-plaque p-3.5 flex items-start gap-3 relative">
                      <StatusPixelFrame
                        statusId={meta.id}
                        color={meta.color}
                        size={28}
                        boxSize={40}
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            style={{ color: meta.color }}
                            className="font-display text-base font-bold [text-shadow:1px_1px_0_#09080E] truncate"
                          >
                            {meta.name}
                          </h3>
                          <span className="text-[10px] text-[#9E9CAE] font-mono uppercase shrink-0">
                            {meta.category === 'guardian' ? 'Boss Affliction' : 'Combat Proc'}
                          </span>
                        </div>
                        <p className="text-xs text-[#C7C5D5] leading-snug">{meta.summary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* SUB-VIEW: CONTROLS & MOBILE GUIDE */}
        {activeView === 'controls' && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="pixel-banner-plaque relative p-5 sm:p-6 space-y-4">
              <PixelCornerRivets size="md" />
              <h2 className="font-display text-xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                Mobile &amp; Desktop Controls
              </h2>
              <div className="divide-y-2 divide-[#14131C] text-xs sm:text-sm">
                {[
                  ['Move Hero', 'Left Joystick (Mobile) or WASD / Arrows'],
                  ['Attack & Aim', 'Attack Button (Mobile) or LMB / Space'],
                  ['Evade Dash [Shift]', 'Dash Button (Mobile) or Shift'],
                  ['Skill 1 · Tactical [1]', 'Skill 1 Button (Mobile) or 1 / RMB'],
                  ['Skill 2 · Ultimate [2]', 'Skill 2 Button (Mobile) or 2'],
                  ['Skill 3 · Heal Flask [3]', 'HP Potion Button (Mobile) or 3'],
                  ['Interact [E]', 'Interact Button or E key'],
                  ['Rally Ping [G]', 'Ping Button or G key'],
                ].map(([action, keys]) => (
                  <div
                    key={action}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <span className="text-[#C7C5D5]">{action}</span>
                    <span className="font-mono text-xs text-[#FCD34D] text-right">{keys}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pixel-banner-plaque relative p-5 sm:p-6 space-y-4">
              <PixelCornerRivets size="md" />
              <h2 className="font-display text-xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                Co-op &amp; Mobile Tips
              </h2>
              <ul className="space-y-3 text-xs sm:text-sm text-[#C7C5D5] leading-relaxed">
                <li>
                  <strong className="text-white">Smart Auto-Aim:</strong>{' '}
                  Tap attacks or skills on touch to aim at the nearest enemy in range.
                </li>
                <li>
                  <strong className="text-white">Virtual Joystick:</strong>{' '}
                  Drag the left thumbstick for 360° movement.
                </li>
                <li>
                  <strong className="text-white">Co-op Revivals:</strong>{' '}
                  Stand inside a fallen ally&apos;s ring for 2.2s to revive them.
                </li>
              </ul>
              <button
                type="button"
                onClick={() => {
                  sfx.playUiClick();
                  setTouchSettingsOpen(true);
                }}
                className="stone-button stone-button-gold px-4 py-2 text-xs"
              >
                Configure Touch Controls
              </button>
            </div>
          </section>
        )}
      </main>

      {touchSettingsOpen && (
        <TouchSettingsModal
          settings={touchSettings}
          forceTouchGamepad={forceTouchGamepad}
          onUpdateSettings={(newSettings) => {
            setTouchSettings(newSettings);
            saveTouchSettings(newSettings);
          }}
          onToggleForceGamepad={(forced) => {
            setForceTouchGamepad(forced);
            try {
              localStorage.setItem('beyond_force_touch', String(forced));
            } catch {
              // ignore
            }
          }}
          onClose={() => setTouchSettingsOpen(false)}
        />
      )}
    </div>
  );
};
