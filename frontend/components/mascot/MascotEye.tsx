'use client';

import React, { forwardRef, useId } from 'react';
import { MascotPupil } from './MascotPupil';

export interface MascotEyeProps {
  side: 'left' | 'right';
  eyeSizePx: number;
  pupilSizePx: number;
  openness: number;
  pupilScale: number;
  happyLift: number;
  isBlinking: boolean;
  pupilRef: React.RefObject<HTMLDivElement | null>;
}

export const MascotEye = forwardRef<HTMLDivElement, MascotEyeProps>(function MascotEye(
  {
    side,
    eyeSizePx,
    pupilSizePx,
    openness,
    pupilScale,
    happyLift,
    isBlinking,
    pupilRef,
  },
  eyeRef
) {
  const rawId = useId().replace(/:/g, '');
  const gradId = `kavach-sclera-${rawId}`;
  const clipId = `kavach-eye-clip-${rawId}`;

  // Upper eyelid drop during blink
  const topLidY = isBlinking ? 56 : Math.max(-12, (1 - openness) * 28);
  // Lower eyelid lift for blink (upward) or warm happy crescent squint
  const bottomLidY = isBlinking ? 50 : 104 - happyLift * 30;
  const crescentCurveY = isBlinking ? 50 : bottomLidY - happyLift * 14;

  // Subtle vertical scale when surprised/widened
  const scaleY = isBlinking ? 0.94 : Math.min(1.12, Math.max(0.88, 0.96 + (openness - 1) * 0.5));

  return (
    <div
      ref={eyeRef}
      data-testid={`mascot-eye-${side}`}
      data-blinking={isBlinking ? 'true' : 'false'}
      className="kavach-mascot-eye-wrap"
      aria-hidden="true"
      style={{
        width: `${eyeSizePx}px`,
        height: `${eyeSizePx}px`,
        borderRadius: '9999px',
        overflow: 'hidden',
        transform: `scaleY(${scaleY.toFixed(3)})`,
      }}
    >
      {/* Layer 1: White spherical sclera */}
      <svg
        viewBox="0 0 100 100"
        width={eyeSizePx}
        height={eyeSizePx}
        style={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none' }}
      >
        <defs>
          <radialGradient id={gradId} cx="46%" cy="38%" r="62%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="72%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </radialGradient>
          <clipPath id={clipId}>
            <circle cx="50" cy="50" r="49" />
          </clipPath>
        </defs>
        <circle cx="50" cy="50" r="49" fill={`url(#${gradId})`} />
      </svg>

      {/* Layer 2: Independently positioned GPU-transformed black pupil */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      >
        <MascotPupil ref={pupilRef} side={side} sizePx={pupilSizePx} scale={pupilScale} />
      </div>

      {/* Layer 3: Dynamic SVG upper/lower eyelids for realistic blink & happy squint */}
      <svg
        viewBox="0 0 100 100"
        width={eyeSizePx}
        height={eyeSizePx}
        style={{ position: 'absolute', inset: 0, zIndex: 3, pointerEvents: 'none' }}
      >
        <g clipPath={`url(#${clipId})`}>
          <path
            d={`M -4 -4 L 104 -4 L 104 ${topLidY.toFixed(1)} Q 50 ${(topLidY + (isBlinking ? 6 : 2)).toFixed(1)} -4 ${topLidY.toFixed(1)} Z`}
            fill="#0A0B0E"
          />
          <path
            d={`M -4 106 L 104 106 L 104 ${bottomLidY.toFixed(1)} Q 50 ${crescentCurveY.toFixed(1)} -4 ${bottomLidY.toFixed(1)} Z`}
            fill="#0A0B0E"
          />
        </g>
      </svg>
    </div>
  );
});

