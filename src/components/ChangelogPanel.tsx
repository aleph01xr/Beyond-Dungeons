import React from 'react';
import { sfx } from '../client/sound.ts';
import { MarkdownText } from './MarkdownText.tsx';
import {
  CATEGORY_ORDER,
  CATEGORY_STYLES,
  CHANGELOG_DATA,
  type ChangelogEntry,
} from '../data/changelog.ts';
import { PixelCornerRivets, PixelDivider } from './PixelUiChrome.tsx';

interface ChangelogPanelProps {
  onOpenFullChangelog: () => void;
  className?: string;
}

export const ChangelogPanel: React.FC<ChangelogPanelProps> = ({
  onOpenFullChangelog,
  className = '',
}) => {
  // The newest release always appears first
  const latest: ChangelogEntry = CHANGELOG_DATA[0];

  if (!latest) return null;

  // Only display categories that contain actual changes
  const activeCategories = CATEGORY_ORDER.filter(
    (cat) => latest.categories[cat] && latest.categories[cat]!.length > 0
  );

  return (
    <aside
      aria-label="Latest Updates Panel"
      className={`pixel-banner-plaque relative z-10 w-full max-w-[460px] p-5 sm:p-6 pt-9 pb-5 flex flex-col justify-between ${className}`}
    >
      <PixelCornerRivets size="md" />

      {/* Raised Top Stone Plaque Header */}
      <div className="pixel-plaque absolute -top-5 left-1/2 -translate-x-1/2 px-5 py-1.5 flex items-center justify-center gap-2.5 min-w-[210px] sm:min-w-[240px]">
        <PixelCornerRivets size="sm" />
        <span className="w-2 h-2 bg-[#FCD34D] shrink-0" aria-hidden="true" />
        <h2 className="font-display text-lg sm:text-xl font-bold tracking-[0.1em] text-[#FCD34D] [text-shadow:2px_2px_0_#09080E] whitespace-nowrap">
          LATEST UPDATES
        </h2>
        <span className="w-2 h-2 bg-[#FCD34D] shrink-0" aria-hidden="true" />
      </div>

      <div className="space-y-4 pt-1">
        <div className="flex justify-center">
          <PixelDivider width={132} />
        </div>

        {/* Release Version Banner */}
        <div className="pixel-plaque p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 text-xs font-mono font-bold bg-[#D9AA52] text-[#141008] border border-[#1A1206] shrink-0">
              {latest.version}
            </span>
            <h3 className="font-display text-sm sm:text-base font-bold text-[#F3F2F7] [text-shadow:1px_1px_0_#09080E] truncate">
              {latest.title}
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#A19FAF] whitespace-nowrap shrink-0 tabular-nums">
            {latest.releaseDate}
          </span>
        </div>

        {/* Short Description */}
        <p className="text-xs sm:text-[13px] text-[#D4D2DE] leading-relaxed font-sans px-1">
          <MarkdownText content={latest.description} />
        </p>

        {/* Categorized Changes List (Only non-empty categories) */}
        <div className="space-y-3 max-h-[300px] sm:max-h-[340px] overflow-y-auto pr-1">
          {activeCategories.map((catKey) => {
            const items = latest.categories[catKey]!;
            const style = CATEGORY_STYLES[catKey];
            return (
              <div
                key={catKey}
                className="bg-[#14131C] border-2 border-[#0B0A10] shadow-[inset_0_2px_0_#242230] p-3 space-y-2"
              >
                {/* Category Header */}
                <div className="flex items-center justify-between border-b border-[#2A2838] pb-1.5">
                  <span
                    className={`font-display text-xs font-bold uppercase tracking-[0.1em] ${style.text}`}
                  >
                    [{catKey}]
                  </span>
                  <span className="text-[10px] font-mono text-[#8B8996] tabular-nums">
                    {items.length} {items.length === 1 ? 'entry' : 'entries'}
                  </span>
                </div>

                {/* Bullets */}
                <ul className="space-y-1.5 pl-0.5">
                  {items.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-xs text-[#E6E4EE] leading-snug"
                    >
                      <span className="text-[#D9AA52] font-mono font-bold select-none shrink-0 mt-0.5">
                        ▸
                      </span>
                      <span className="font-sans text-[11.5px] sm:text-xs">
                        <MarkdownText content={item} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      {/* Action Footer */}
      <div className="pt-4 mt-3 border-t-2 border-[#14131C] flex flex-col sm:flex-row items-center justify-between gap-3">
        <span className="text-[11px] font-mono text-[#A19FAF] text-center sm:text-left tabular-nums">
          {CHANGELOG_DATA.length} releases documented
        </span>

        <button
          type="button"
          onClick={() => {
            sfx.playUiClick();
            onOpenFullChangelog();
          }}
          className="stone-button stone-button-gold w-full sm:w-auto px-4 py-2 text-xs sm:text-sm font-bold tracking-wide"
        >
          VIEW FULL CHANGELOG
        </button>
      </div>
    </aside>
  );
};
