import React from 'react';

interface PixelCornerRivetsProps {
  color?: string;
  size?: 'sm' | 'md';
  insetClass?: string;
}

export const PixelCornerRivets: React.FC<PixelCornerRivetsProps> = ({
  color = '#D9AA52',
  size = 'sm',
  insetClass,
}) => {
  const dim = size === 'md' ? 'w-2 h-2' : 'w-1.5 h-1.5';
  const tl = insetClass ? insetClass : 'top-1.5 left-1.5';
  const tr = insetClass ? insetClass : 'top-1.5 right-1.5';
  const bl = insetClass ? insetClass : 'bottom-1.5 left-1.5';
  const br = insetClass ? insetClass : 'bottom-1.5 right-1.5';

  if (insetClass) {
    return (
      <>
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-${insetClass} left-${insetClass} ${dim}`}
          style={{ backgroundColor: color }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-${insetClass} right-${insetClass} ${dim}`}
          style={{ backgroundColor: color }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-${insetClass} left-${insetClass} ${dim}`}
          style={{ backgroundColor: color }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-${insetClass} right-${insetClass} ${dim}`}
          style={{ backgroundColor: color }}
        />
      </>
    );
  }

  return (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute ${tl} ${dim}`}
        style={{ backgroundColor: color }}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute ${tr} ${dim}`}
        style={{ backgroundColor: color }}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute ${bl} ${dim}`}
        style={{ backgroundColor: color }}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute ${br} ${dim}`}
        style={{ backgroundColor: color }}
      />
    </>
  );
};

interface PixelDividerProps {
  accent?: string;
  secondary?: string;
  width?: number;
  className?: string;
}

export const PixelDivider: React.FC<PixelDividerProps> = ({
  accent = '#D9AA52',
  secondary = '#FCD34D',
  width = 144,
  className = '',
}) => (
  <svg
    width={width}
    height={12}
    viewBox="0 0 72 6"
    shapeRendering="crispEdges"
    className={`pixelated shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="0" y="2" width="26" height="2" fill="#3B384B" />
    <rect x="12" y="2" width="14" height="2" fill={accent} />
    <rect x="34" y="0" width="4" height="6" fill={secondary} />
    <rect x="33" y="1" width="6" height="4" fill={accent} />
    <rect x="35" y="2" width="2" height="2" fill="#FFFBEB" />
    <rect x="46" y="2" width="26" height="2" fill="#3B384B" />
    <rect x="46" y="2" width="14" height="2" fill={accent} />
  </svg>
);

export const PixelDungeonBackdrop: React.FC<{ accent?: string }> = ({ accent = '#D9AA52' }) => (
  <>
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 pixel-dither-bg opacity-55"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-2 sm:inset-3 border-4 border-[#191824]"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-4 sm:inset-5 border-2"
      style={{ borderColor: `${accent}26` }}
    />
  </>
);

export const PixelTorchCrest: React.FC<{ accent?: string; sparkColor?: string; size?: number }> = ({
  accent = '#F59E0B',
  sparkColor = '#FCD34D',
  size = 28,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    shapeRendering="crispEdges"
    className="pixelated shrink-0"
    aria-hidden="true"
  >
    <rect x="6" y="1" width="4" height="2" fill={sparkColor} />
    <rect x="5" y="3" width="6" height="3" fill={accent} />
    <rect x="7" y="4" width="2" height="2" fill="#FFFBEB" />
    <rect x="4" y="6" width="8" height="2" fill="#8B88A1" />
    <rect x="5" y="8" width="6" height="5" fill="#464357" />
    <rect x="6" y="9" width="4" height="4" fill="#14131C" />
    <rect x="3" y="13" width="10" height="2" fill="#67647A" />
  </svg>
);

export const PixelCrownCrest: React.FC<{ accent?: string; size?: number }> = ({
  accent = '#FCD34D',
  size = 24,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    shapeRendering="crispEdges"
    className="pixelated shrink-0"
    aria-hidden="true"
  >
    <rect x="2" y="4" width="2" height="7" fill={accent} />
    <rect x="7" y="2" width="2" height="9" fill={accent} />
    <rect x="12" y="4" width="2" height="7" fill={accent} />
    <rect x="4" y="7" width="3" height="4" fill="#D9AA52" />
    <rect x="9" y="7" width="3" height="4" fill="#D9AA52" />
    <rect x="2" y="11" width="12" height="2" fill="#85632E" />
    <rect x="7" y="4" width="2" height="2" fill="#FFFBEB" />
    <rect x="4" y="9" width="2" height="1" fill="#EF4444" />
    <rect x="10" y="9" width="2" height="1" fill="#38BDF8" />
  </svg>
);

export const PixelSwordCrest: React.FC<{ accent?: string; size?: number }> = ({
  accent = '#E2E8F0',
  size = 22,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    shapeRendering="crispEdges"
    className="pixelated shrink-0"
    aria-hidden="true"
  >
    <rect x="11" y="2" width="3" height="3" fill={accent} />
    <rect x="9" y="4" width="3" height="3" fill={accent} />
    <rect x="7" y="6" width="3" height="3" fill="#94A3B8" />
    <rect x="4" y="8" width="2" height="2" fill="#D9AA52" />
    <rect x="6" y="10" width="2" height="2" fill="#D9AA52" />
    <rect x="3" y="10" width="3" height="3" fill="#85632E" />
    <rect x="2" y="12" width="2" height="2" fill="#FCD34D" />
  </svg>
);

export const PixelSkullCrest: React.FC<{ accent?: string; size?: number }> = ({
  accent = '#F87171',
  size = 20,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    shapeRendering="crispEdges"
    className="pixelated shrink-0"
    aria-hidden="true"
  >
    <rect x="4" y="2" width="8" height="2" fill={accent} />
    <rect x="3" y="4" width="10" height="5" fill="#E2E0EC" />
    <rect x="5" y="5" width="2" height="2" fill="#0E0D14" />
    <rect x="9" y="5" width="2" height="2" fill="#0E0D14" />
    <rect x="7" y="7" width="2" height="2" fill="#0E0D14" />
    <rect x="4" y="9" width="8" height="3" fill="#9E9BB2" />
    <rect x="5" y="12" width="2" height="2" fill="#E2E0EC" />
    <rect x="9" y="12" width="2" height="2" fill="#E2E0EC" />
  </svg>
);

export const PixelScrollBanner: React.FC<{
  title: string;
  subtitle?: string;
  className?: string;
}> = ({ title, subtitle, className = '' }) => (
  <div className={`inline-flex items-center justify-center select-none ${className}`}>
    {/* Left curled scroll end */}
    <div className="pixel-scroll-curl w-5 sm:w-6 h-10 sm:h-12 -mr-1 z-0 flex flex-col justify-between py-1.5 items-center" aria-hidden="true">
      <span className="w-2 h-1 bg-[#7A5724]" />
      <span className="w-2 h-1 bg-[#7A5724]" />
    </div>
    {/* Main parchment scroll body */}
    <div className="pixel-scroll-banner relative z-10 px-8 sm:px-14 py-2 sm:py-2.5 text-center min-w-[220px] sm:min-w-[320px]">
      <div className="font-display text-2xl sm:text-3xl font-bold tracking-[0.14em] text-[#23160A] leading-none">
        {title}
      </div>
      {subtitle && (
        <div className="font-mono text-[10px] sm:text-[11px] font-bold tracking-[0.16em] uppercase text-[#6D4B1E] mt-1">
          {subtitle}
        </div>
      )}
    </div>
    {/* Right curled scroll end */}
    <div className="pixel-scroll-curl w-5 sm:w-6 h-10 sm:h-12 -ml-1 z-0 flex flex-col justify-between py-1.5 items-center" aria-hidden="true">
      <span className="w-2 h-1 bg-[#7A5724]" />
      <span className="w-2 h-1 bg-[#7A5724]" />
    </div>
  </div>
);

export const PixelRpgDialogBox: React.FC<{
  speaker?: string;
  lines: string[];
  className?: string;
}> = ({ speaker, lines, className = '' }) => (
  <div className={`pixel-rpg-dialog relative px-4 sm:px-6 py-3 sm:py-3.5 text-left ${className}`}>
    {/* Crisp filigree gold corner squares */}
    <span aria-hidden="true" className="pointer-events-none absolute top-1 left-1 w-2 h-2 bg-[#FCD34D]" />
    <span aria-hidden="true" className="pointer-events-none absolute top-1 right-1 w-2 h-2 bg-[#FCD34D]" />
    <span aria-hidden="true" className="pointer-events-none absolute bottom-1 left-1 w-2 h-2 bg-[#FCD34D]" />
    <span aria-hidden="true" className="pointer-events-none absolute bottom-1 right-1 w-2 h-2 bg-[#FCD34D]" />
    {speaker && (
      <div className="font-display text-xs sm:text-sm font-bold tracking-[0.12em] uppercase text-[#FCD34D] mb-1">
        {speaker}
      </div>
    )}
    <div className="space-y-0.5 font-dialogue text-xs sm:text-sm text-[#F4EFE4] leading-snug">
      {lines.map((line, i) => (
        <p key={i} className="m-0">
          {line}
        </p>
      ))}
    </div>
  </div>
);

export const PixelScenicBackdrop: React.FC<{ variant?: 'twilight' | 'sanctuary' }> = ({
  variant = 'twilight',
}) => {
  const skyBands =
    variant === 'sanctuary'
      ? ['#141026', '#1C1636', '#2A1D42', '#3B2347']
      : ['#0C1428', '#14203C', '#1F2B4D', '#2D3559'];

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden select-none z-0">
      {/* Stepped 16-bit sky strata (zero smooth CSS gradients) */}
      <div className="absolute inset-0 flex flex-col">
        <div className="flex-1" style={{ backgroundColor: skyBands[0] }} />
        <div className="flex-1" style={{ backgroundColor: skyBands[1] }} />
        <div className="flex-1" style={{ backgroundColor: skyBands[2] }} />
        <div className="flex-1" style={{ backgroundColor: skyBands[3] }} />
      </div>

      {/* Crisp pixel landscape: distant peaks, citadel towers, foliage & terrace ground */}
      <svg
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMax slice"
        shapeRendering="crispEdges"
        className="pixelated absolute inset-0 w-full h-full"
      >
        {/* Pixel stars / moon */}
        <rect x="42" y="16" width="2" height="2" fill="#FEF08A" opacity="0.65" />
        <rect x="96" y="24" width="2" height="2" fill="#E2E8F0" opacity="0.55" />
        <rect x="148" y="12" width="2" height="2" fill="#FEF08A" opacity="0.7" />
        <rect x="228" y="20" width="2" height="2" fill="#E2E8F0" opacity="0.5" />
        <rect x="276" y="14" width="2" height="2" fill="#FEF08A" opacity="0.6" />
        <rect x="256" y="22" width="12" height="12" fill="#FDE68A" opacity="0.85" />
        <rect x="260" y="24" width="8" height="8" fill="#FFFBEB" opacity="0.9" />

        {/* Distant mountain range */}
        <polygon points="0,128 38,84 84,128" fill={variant === 'sanctuary' ? '#241838' : '#1A2444'} />
        <polygon points="56,128 118,68 180,128" fill={variant === 'sanctuary' ? '#2D1E45' : '#212E54'} />
        <polygon points="154,128 214,76 276,128" fill={variant === 'sanctuary' ? '#241838' : '#1B2748'} />
        <polygon points="242,128 294,82 320,108 320,128" fill={variant === 'sanctuary' ? '#2D1E45' : '#212E54'} />

        {/* Citadel keep silhouette on right ridge */}
        <rect x="236" y="76" width="24" height="50" fill="#171324" />
        <rect x="232" y="70" width="6" height="6" fill="#171324" />
        <rect x="245" y="70" width="6" height="6" fill="#171324" />
        <rect x="258" y="70" width="6" height="6" fill="#171324" />
        <rect x="242" y="88" width="4" height="6" fill="#F59E0B" />
        <rect x="250" y="88" width="4" height="6" fill="#FCD34D" />
        <rect x="246" y="102" width="4" height="6" fill="#F59E0B" />

        {/* Secondary west watchtower */}
        <rect x="34" y="92" width="16" height="34" fill="#171324" />
        <rect x="31" y="87" width="5" height="5" fill="#171324" />
        <rect x="40" y="87" width="5" height="5" fill="#171324" />
        <rect x="49" y="87" width="4" height="5" fill="#171324" />
        <rect x="40" y="100" width="4" height="5" fill="#FCD34D" />

        {/* Midground evergreen silhouettes */}
        <rect x="0" y="116" width="320" height="14" fill={variant === 'sanctuary' ? '#1A2424' : '#132A2B'} />
        <rect x="12" y="110" width="18" height="10" fill={variant === 'sanctuary' ? '#20322E' : '#193C38'} />
        <rect x="74" y="112" width="24" height="8" fill={variant === 'sanctuary' ? '#20322E' : '#193C38'} />
        <rect x="196" y="110" width="30" height="10" fill={variant === 'sanctuary' ? '#20322E' : '#193C38'} />
        <rect x="280" y="111" width="28" height="9" fill={variant === 'sanctuary' ? '#20322E' : '#193C38'} />

        {/* Foreground warm cobblestone / earthen terrace */}
        <rect x="0" y="128" width="320" height="4" fill="#2A3E36" />
        <rect x="0" y="132" width="320" height="48" fill={variant === 'sanctuary' ? '#241B24' : '#1F1B28'} />
        <rect x="0" y="132" width="320" height="3" fill={variant === 'sanctuary' ? '#3D2C3A' : '#322B40'} />

        {/* Subtle cobble brick details */}
        <rect x="24" y="140" width="12" height="2" fill="#2D2638" />
        <rect x="86" y="146" width="16" height="2" fill="#2D2638" />
        <rect x="164" y="138" width="14" height="2" fill="#2D2638" />
        <rect x="232" y="144" width="18" height="2" fill="#2D2638" />
        <rect x="284" y="150" width="12" height="2" fill="#2D2638" />
      </svg>

      {/* Subtle border frame matching floor transition vignette */}
      <div className="absolute inset-2 sm:inset-3 border-4 border-[#120F1C]/80" />
      <div className="absolute inset-3.5 sm:inset-5 border border-[#D9AA52]/20" />
    </div>
  );
};

