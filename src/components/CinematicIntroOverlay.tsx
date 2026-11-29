import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { BiomeId, DifficultyTier } from '../shared/types.ts';

interface CinematicIntroOverlayProps {
  floor: number;
  biome?: BiomeId | string;
  biomeTitle: string;
  difficulty?: DifficultyTier;
  isInitialChapterEntry: boolean;
  onComplete: () => void;
}

const FLOOR_ROMAN_MAP: Record<number, string> = {
  1: 'FLOOR I',
  2: 'FLOOR II',
  3: 'FLOOR III',
  4: 'FLOOR IV',
  5: 'FLOOR V',
  6: 'FLOOR VI',
  7: 'FLOOR VII',
  8: 'FLOOR VIII',
  9: 'FLOOR IX',
  10: 'FLOOR X',
};

interface FloorTransitionTheme {
  accent: string;
  secondary: string;
  glowRgba: string;
  bgTint: string;
  subtitle: string;
  sparkColor: string;
}

const FLOOR_THEMES_BY_FLOOR: Record<number, FloorTransitionTheme> = {
  1: {
    accent: '#FCD34D',
    secondary: '#F59E0B',
    glowRgba: 'rgba(245, 158, 11, 0.16)',
    bgTint: '#19140E',
    subtitle: 'Breach the fallen outer keep',
    sparkColor: '#FCD34D',
  },
  2: {
    accent: '#22D3EE',
    secondary: '#818CF8',
    glowRgba: 'rgba(34, 211, 238, 0.16)',
    bgTint: '#0E1520',
    subtitle: 'Descend beneath drowned ossuaries',
    sparkColor: '#67E8F9',
  },
  3: {
    accent: '#FB923C',
    secondary: '#EF4444',
    glowRgba: 'rgba(234, 88, 12, 0.18)',
    bgTint: '#21100B',
    subtitle: 'Endure the forge of undying ash',
    sparkColor: '#FDBA74',
  },
  4: {
    accent: '#C084FC',
    secondary: '#F43F5E',
    glowRgba: 'rgba(168, 85, 247, 0.18)',
    bgTint: '#160B20',
    subtitle: 'Cross the rift where light unravels',
    sparkColor: '#E879F9',
  },
  5: {
    accent: '#38BDF8',
    secondary: '#FDE047',
    glowRgba: 'rgba(56, 189, 248, 0.18)',
    bgTint: '#0A1728',
    subtitle: 'Ascend the shattered starlit spire',
    sparkColor: '#7DD3FC',
  },
  6: {
    accent: '#FBBF24',
    secondary: '#FDE68A',
    glowRgba: 'rgba(251, 191, 36, 0.16)',
    bgTint: '#1B160D',
    subtitle: 'Echoes linger in the silent choir',
    sparkColor: '#FDE68A',
  },
  7: {
    accent: '#D9AA52',
    secondary: '#FCA5A5',
    glowRgba: 'rgba(217, 170, 82, 0.16)',
    bgTint: '#191410',
    subtitle: 'Trespass among sealed saintly vaults',
    sparkColor: '#FCD34D',
  },
  8: {
    accent: '#FB7185',
    secondary: '#C084FC',
    glowRgba: 'rgba(225, 29, 72, 0.18)',
    bgTint: '#200D14',
    subtitle: 'Walk the nave of broken oaths',
    sparkColor: '#FDA4AF',
  },
  9: {
    accent: '#FEF08A',
    secondary: '#FACC15',
    glowRgba: 'rgba(250, 204, 21, 0.18)',
    bgTint: '#1B1910',
    subtitle: 'Approach the penultimate seal',
    sparkColor: '#FEF08A',
  },
  10: {
    accent: '#F59E0B',
    secondary: '#FEF08A',
    glowRgba: 'rgba(245, 158, 11, 0.22)',
    bgTint: '#1F1409',
    subtitle: 'Stand before the Last Warden',
    sparkColor: '#FDE047',
  },
};

function resolveFloorTheme(floor: number, biome?: string): FloorTransitionTheme {
  const b = (biome || '').toLowerCase();
  if (b === 'courtyard') return FLOOR_THEMES_BY_FLOOR[1];
  if (b === 'catacombs') return FLOOR_THEMES_BY_FLOOR[2];
  if (b === 'ember') return FLOOR_THEMES_BY_FLOOR[3];
  if (b === 'void') return FLOOR_THEMES_BY_FLOOR[4];
  if (b === 'astral') return FLOOR_THEMES_BY_FLOOR[5];
  if (b === 'hymns') return FLOOR_THEMES_BY_FLOOR[6];
  if (b === 'reliquary') return FLOOR_THEMES_BY_FLOOR[7];
  if (b === 'scripture') return FLOOR_THEMES_BY_FLOOR[8];
  if (b === 'nave') return FLOOR_THEMES_BY_FLOOR[9];
  if (b === 'wardengate') return FLOOR_THEMES_BY_FLOOR[10];
  return FLOOR_THEMES_BY_FLOOR[floor] || FLOOR_THEMES_BY_FLOOR[1];
}

export const CinematicIntroOverlay: React.FC<CinematicIntroOverlayProps> = ({
  floor,
  biome,
  biomeTitle,
  difficulty,
  isInitialChapterEntry,
  onComplete,
}) => {
  const [curtainPhase, setCurtainPhase] = useState<'fadeIn' | 'hold' | 'fadeOut'>('fadeIn');
  const [step, setStep] = useState<number>(0);
  const dismissedRef = useRef(false);
  const fadeOutTimerRef = useRef<number | null>(null);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const romanFloor = FLOOR_ROMAN_MAP[floor] || `FLOOR ${floor}`;
  const isFullChapterI = floor === 1 && isInitialChapterEntry;
  const theme = resolveFloorTheme(floor, biome);

  const handleDismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setCurtainPhase('fadeOut');
    fadeOutTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current();
    }, 320);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDismiss]);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rafId = window.requestAnimationFrame(() => {
      setCurtainPhase('hold');
    });

    if (prefersReducedMotion) {
      setStep(4);
      const tOut = window.setTimeout(() => setCurtainPhase('fadeOut'), 1100);
      const tDone = window.setTimeout(() => onCompleteRef.current(), 1450);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(tOut);
        window.clearTimeout(tDone);
        if (fadeOutTimerRef.current !== null) window.clearTimeout(fadeOutTimerRef.current);
      };
    }

    if (isFullChapterI) {
      const t1 = window.setTimeout(() => setStep(1), 180);
      const t2 = window.setTimeout(() => setStep(2), 750);
      const t3 = window.setTimeout(() => setStep(3), 1250);
      const t4 = window.setTimeout(() => setStep(4), 1750);
      const t5 = window.setTimeout(() => setCurtainPhase('fadeOut'), 3600);
      const t6 = window.setTimeout(() => onCompleteRef.current(), 4180);

      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.clearTimeout(t3);
        window.clearTimeout(t4);
        window.clearTimeout(t5);
        window.clearTimeout(t6);
        if (fadeOutTimerRef.current !== null) window.clearTimeout(fadeOutTimerRef.current);
      };
    } else {
      const t1 = window.setTimeout(() => setStep(1), 140);
      const t2 = window.setTimeout(() => setStep(2), 340);
      const t3 = window.setTimeout(() => setCurtainPhase('fadeOut'), 1950);
      const t4 = window.setTimeout(() => onCompleteRef.current(), 2520);

      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.clearTimeout(t3);
        window.clearTimeout(t4);
        if (fadeOutTimerRef.current !== null) window.clearTimeout(fadeOutTimerRef.current);
      };
    }
  }, [floor, isFullChapterI]);

  const curtainOpacityClass =
    curtainPhase === 'fadeIn'
      ? 'opacity-0'
      : curtainPhase === 'fadeOut'
        ? 'opacity-0 pointer-events-none duration-500'
        : 'opacity-100 duration-300';

  return (
    <div
      role="region"
      aria-label="Cinematic Floor Introduction"
      onClick={handleDismiss}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center p-4 sm:p-6 bg-[#08070D] select-none cursor-pointer transition-opacity ease-linear ${curtainOpacityClass}`}
    >
      {/* Crisp 4px Pixel Checkerboard Dither Field (Zero Smooth Blur Gradients) */}
      <div
        className="absolute inset-0 pointer-events-none opacity-45"
        style={{
          backgroundColor: theme.bgTint,
          backgroundImage:
            'conic-gradient(#08070D 90deg, transparent 90deg 180deg, #08070D 180deg 270deg, transparent 270deg)',
          backgroundSize: '8px 8px',
        }}
      />

      {/* Stepped Pixel Vignette Border Frame */}
      <div
        className="absolute inset-2 sm:inset-4 border-4 pointer-events-none"
        style={{ borderColor: '#191824' }}
      />
      <div
        className="absolute inset-4 sm:inset-6 border-2 pointer-events-none"
        style={{ borderColor: `${theme.accent}33` }}
      />

      {/* Top & Bottom Pixel Stone Battlement Bars */}
      <div
        className="absolute top-0 inset-x-0 h-8 sm:h-10 bg-[#14131C] border-b-4 border-[#060509] pointer-events-none"
        style={{
          boxShadow: 'inset 0 -3px 0 0 #2E2C3E',
          backgroundImage:
            'repeating-linear-gradient(90deg, #1E1C2A 0px, #1E1C2A 16px, #14131C 16px, #14131C 32px)',
        }}
      />
      <div
        className="absolute bottom-0 inset-x-0 h-8 sm:h-10 bg-[#14131C] border-t-4 border-[#060509] pointer-events-none"
        style={{
          boxShadow: 'inset 0 3px 0 0 #2E2C3E',
          backgroundImage:
            'repeating-linear-gradient(90deg, #1E1C2A 0px, #1E1C2A 16px, #14131C 16px, #14131C 32px)',
        }}
      />

      {/* Crisp Square Pixel Ember / Spark Particles */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-65">
        {Array.from({ length: 14 }).map((_, i) => (
          <div
            key={`pixel_spark_${i}`}
            className="absolute w-1.5 h-1.5 animate-pixel-spark"
            style={{
              backgroundColor: i % 2 === 0 ? theme.sparkColor : theme.secondary,
              left: `${8 + ((i * 7.1) % 84)}%`,
              bottom: `${14 + ((i * 9.3) % 44)}%`,
              animationDelay: `${i * 0.24}s`,
              animationDuration: `${2.8 + (i % 3) * 0.6}s`,
            }}
          />
        ))}
      </div>

      {/* Chapter I Initial Expedition Intro */}
      {isFullChapterI ? (
        <div className="relative z-10 flex flex-col items-center text-center space-y-4 sm:space-y-5 max-w-2xl px-4">
          {step >= 1 && (
            <div className="font-display text-3xl sm:text-5xl font-bold tracking-[0.26em] text-[#FCD34D] [text-shadow:3px_3px_0_#09080E] animate-floor-plate">
              CHAPTER I
            </div>
          )}

          {step >= 2 && (
            <div className="font-display text-sm sm:text-base uppercase tracking-[0.22em] text-[#E2E8F0] font-bold [text-shadow:2px_2px_0_#09080E] animate-floor-plate">
              THE BEGINNING OF THE END
            </div>
          )}

          {step >= 3 && (
            <svg
              width="144"
              height="16"
              viewBox="0 0 72 8"
              shapeRendering="crispEdges"
              className="pixelated animate-floor-plate"
              aria-hidden="true"
            >
              <rect x="0" y="3" width="24" height="2" fill="#85632E" />
              <rect x="12" y="3" width="12" height="2" fill="#D9AA52" />
              <rect x="34" y="1" width="4" height="6" fill="#FCD34D" />
              <rect x="33" y="2" width="6" height="4" fill="#FCD34D" />
              <rect x="35" y="3" width="2" height="2" fill="#FFFBEB" />
              <rect x="48" y="3" width="24" height="2" fill="#85632E" />
              <rect x="48" y="3" width="12" height="2" fill="#D9AA52" />
            </svg>
          )}

          {step >= 4 && (
            <div className="relative pixel-banner-plaque px-6 py-4 sm:px-9 sm:py-5 space-y-2 animate-floor-plate">
              {/* Crisp 4px Brass Corner Rivets */}
              <span className="absolute top-1.5 left-1.5 w-1.5 h-1.5 bg-[#D9AA52]" />
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-[#D9AA52]" />
              <span className="absolute bottom-1.5 left-1.5 w-1.5 h-1.5 bg-[#D9AA52]" />
              <span className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 bg-[#D9AA52]" />

              <div className="font-display text-xs sm:text-sm font-bold tracking-[0.2em] uppercase text-[#C9C7D8] [text-shadow:2px_2px_0_#09080E]">
                ENTERING FLOOR {floor} · {romanFloor}
              </div>
              <div
                className="font-display text-xl sm:text-3xl font-bold tracking-[0.08em] [text-shadow:3px_3px_0_#09080E]"
                style={{ color: theme.accent }}
              >
                {biomeTitle.toUpperCase()}
              </div>
              <div className="font-display text-xs sm:text-sm text-[#D4D2E0] [text-shadow:2px_2px_0_#09080E]">
                {theme.subtitle}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Floors II - X Pixel Stone Stage Card */
        <div className="relative z-10 flex flex-col items-center text-center max-w-xl w-full px-4">
          {step >= 1 && (
            <div className="relative pixel-banner-plaque px-6 py-5 sm:px-10 sm:py-6 space-y-3 w-full max-w-lg animate-floor-plate">
              {/* Crisp Brass Corner Rivets */}
              <span className="absolute top-1.5 left-1.5 w-2 h-2 bg-[#D9AA52]" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#D9AA52]" />
              <span className="absolute bottom-1.5 left-1.5 w-2 h-2 bg-[#D9AA52]" />
              <span className="absolute bottom-1.5 right-1.5 w-2 h-2 bg-[#D9AA52]" />

              {/* 16-bit Pixel Torch / Dungeon Gate Crest */}
              <div className="flex justify-center">
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 16 16"
                  shapeRendering="crispEdges"
                  className="pixelated"
                  aria-hidden="true"
                >
                  <rect x="6" y="1" width="4" height="2" fill={theme.sparkColor} />
                  <rect x="5" y="3" width="6" height="3" fill={theme.accent} />
                  <rect x="7" y="4" width="2" height="2" fill="#FFFBEB" />
                  <rect x="4" y="6" width="8" height="2" fill="#8B88A1" />
                  <rect x="5" y="8" width="6" height="5" fill="#55535F" />
                  <rect x="6" y="9" width="4" height="4" fill="#181722" />
                  <rect x="3" y="13" width="10" height="2" fill="#67647A" />
                </svg>
              </div>

              <div className="flex items-center justify-center gap-2 font-display text-xs sm:text-sm font-bold tracking-[0.22em] uppercase text-[#C9C7D8] [text-shadow:2px_2px_0_#09080E]">
                <span className="w-2 h-2 inline-block" style={{ backgroundColor: theme.accent }} />
                <span>ENTERING FLOOR {floor}</span>
                {difficulty && <span className="text-[#94A3B8]">· {difficulty.toUpperCase()}</span>}
                <span className="w-2 h-2 inline-block" style={{ backgroundColor: theme.accent }} />
              </div>

              <div
                className="font-display text-2xl sm:text-4xl font-bold tracking-[0.1em] [text-shadow:3px_3px_0_#09080E]"
                style={{ color: theme.accent }}
              >
                {romanFloor} — {biomeTitle.toUpperCase()}
              </div>

              {/* Crisp Stepped Pixel Divider */}
              <div className="flex justify-center py-0.5">
                <svg
                  width="128"
                  height="12"
                  viewBox="0 0 64 6"
                  shapeRendering="crispEdges"
                  className="pixelated"
                  aria-hidden="true"
                >
                  <rect x="0" y="2" width="22" height="2" fill="#444254" />
                  <rect x="10" y="2" width="12" height="2" fill={theme.accent} />
                  <rect x="30" y="0" width="4" height="6" fill={theme.accent} />
                  <rect x="29" y="1" width="6" height="4" fill={theme.secondary} />
                  <rect x="31" y="2" width="2" height="2" fill="#FFFBEB" />
                  <rect x="42" y="2" width="22" height="2" fill="#444254" />
                  <rect x="42" y="2" width="12" height="2" fill={theme.accent} />
                </svg>
              </div>

              {step >= 2 && (
                <div className="font-display text-xs sm:text-base tracking-wide text-[#E2E0EC] [text-shadow:2px_2px_0_#09080E] animate-floor-plate">
                  {theme.subtitle}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Pixel-Font Skip Prompt */}
      <div className="absolute bottom-11 sm:bottom-14 font-display text-xs text-[#A19FAF] tracking-[0.16em] uppercase [text-shadow:2px_2px_0_#09080E]">
        Tap or press [Space] to continue
      </div>
    </div>
  );
};


