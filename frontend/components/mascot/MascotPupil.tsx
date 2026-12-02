'use client';

import React, { forwardRef } from 'react';

export interface MascotPupilProps {
  side: 'left' | 'right';
  sizePx: number;
  scale?: number;
}

export const MascotPupil = forwardRef<HTMLDivElement, MascotPupilProps>(function MascotPupil(
  { side, sizePx, scale = 1 },
  ref
) {
  const dotSize = Math.max(2, Math.round(sizePx * 0.24));

  return (
    <div
      ref={ref}
      data-testid={`mascot-pupil-${side}`}
      className="kavach-mascot-pupil-group"
      aria-hidden="true"
      style={{
        position: 'relative',
        width: `${sizePx}px`,
        height: `${sizePx}px`,
        borderRadius: '9999px',
        backgroundColor: '#0A0B0E',
        boxShadow: 'inset 0 0 1px rgba(255,255,255,0.18)',
        pointerEvents: 'none',
        transform: 'translate3d(0px, 0px, 0px)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '22%',
          left: '24%',
          width: `${dotSize}px`,
          height: `${dotSize}px`,
          borderRadius: '9999px',
          backgroundColor: '#FFFFFF',
          opacity: 0.94,
          transform: `scale(${scale})`,
          transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
    </div>
  );
});

