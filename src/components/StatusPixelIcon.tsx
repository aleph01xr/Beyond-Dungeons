import React from 'react';
import { getStatusIconSpans } from '../client/statusPixelSprites.ts';

interface StatusPixelIconProps {
  statusId: string;
  size?: number;
  className?: string;
}

/**
 * 16x16 crisp pixel-art Status Effect SVG icon for HUDs, Boss bars, and Codex cards.
 */
export const StatusPixelIcon: React.FC<StatusPixelIconProps> = ({
  statusId,
  size = 16,
  className = '',
}) => {
  const spans = getStatusIconSpans(statusId);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={`pixelated shrink-0 pointer-events-none ${className}`}
      aria-hidden="true"
    >
      {spans.map((s, idx) => (
        <rect key={idx} x={s.x} y={s.y} width={s.w} height={1} fill={s.fill} />
      ))}
    </svg>
  );
};

export const StatusPixelFrame: React.FC<{
  statusId: string;
  color?: string;
  size?: number;
  boxSize?: number;
  className?: string;
}> = ({ statusId, color = '#94A3B8', size = 28, boxSize = 40, className = '' }) => (
  <div
    className={`relative flex items-center justify-center shrink-0 bg-[#12111A] border-2 shadow-[inset_0_2px_0_rgba(255,255,255,0.06),inset_0_-2px_0_rgba(0,0,0,0.6)] ${className}`}
    style={{
      width: boxSize,
      height: boxSize,
      borderColor: color,
      backgroundImage: `radial-gradient(circle at 50% 45%, ${color}2E 0%, rgba(18,17,26,0.96) 74%)`,
    }}
  >
    <span className="absolute top-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: color }} />
    <span className="absolute top-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: color }} />
    <span className="absolute bottom-0.5 left-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: color }} />
    <span className="absolute bottom-0.5 right-0.5 w-1 h-1 pointer-events-none" style={{ backgroundColor: color }} />
    <StatusPixelIcon statusId={statusId} size={size} />
  </div>
);
