import React, { useState } from 'react';
import {
  getPrimaryStatKey,
  PRIMARY_STAT_THEME,
  type PrimaryAttributeKey,
} from '../shared/statTheme.ts';
import type { ScalingAttribute } from '../shared/types.ts';

interface StatIconProps {
  attr: PrimaryAttributeKey | ScalingAttribute | string;
  size?: number;
  framed?: boolean;
  className?: string;
  alt?: string;
}

export const StatIcon: React.FC<StatIconProps> = ({
  attr,
  size = 28,
  framed = false,
  className = '',
  alt = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const key = getPrimaryStatKey(attr);
  const meta = PRIMARY_STAT_THEME[key];
  const framePad = framed ? Math.max(4, Math.round(size * 0.16)) : 0;

  const content = imgFailed ? (
    <span
      role="img"
      aria-label={alt || meta.name}
      className="inline-flex items-center justify-center font-mono font-bold select-none leading-none"
      style={{
        width: size,
        height: size,
        color: meta.color,
        fontSize: Math.max(9, Math.round(size * 0.36)),
      }}
    >
      {meta.short}
    </span>
  ) : (
    <img
      src={meta.iconPath}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`pixelated block shrink-0 select-none object-contain ${!framed ? className : ''}`}
      style={{ width: size, height: size }}
    />
  );

  if (!framed) {
    return content;
  }

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 bg-[#15141E] border ${className}`}
      style={{
        width: size + framePad * 2,
        height: size + framePad * 2,
        borderColor: meta.borderTint,
      }}
    >
      {content}
    </span>
  );
};
