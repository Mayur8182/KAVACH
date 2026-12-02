'use client';

import React from 'react';
import { MascotEye } from './MascotEye';
import type { MascotController } from './MascotController';
import type { EyeExpression } from './mascotTypes';
import { useEyeExpressions } from './useEyeExpressions';
import { useEyeTracking } from './useEyeTracking';

export interface MascotEyesProps {
  controller: MascotController;
  expression: EyeExpression;
  eyeSizePx?: number;
  pupilSizePx?: number;
  trackingEnabled?: boolean;
}

export const MascotEyes: React.FC<MascotEyesProps> = ({
  controller,
  expression,
  eyeSizePx = 26,
  pupilSizePx = 11,
  trackingEnabled = true,
}) => {
  // Strictly keep pupils inside white eye boundary with 2px inner safety margin
  const maxOffsetPx = Math.max(2, (eyeSizePx - pupilSizePx) / 2 - 2);

  const { leftEyeRef, rightEyeRef, leftPupilRef, rightPupilRef } = useEyeTracking({
    maxOffsetPx,
    controller,
    enabled: trackingEnabled,
  });

  const visual = useEyeExpressions(expression);

  return (
    <div
      className="kavach-mascot-eyes"
      data-testid="kavach-mascot-eyes"
      data-expression={expression}
      aria-hidden="true"
    >
      <MascotEye
        ref={leftEyeRef}
        side="left"
        eyeSizePx={eyeSizePx}
        pupilSizePx={pupilSizePx}
        openness={visual.openness}
        pupilScale={visual.pupilScale}
        happyLift={visual.happyLift}
        isBlinking={visual.isBlinking}
        pupilRef={leftPupilRef}
      />
      <MascotEye
        ref={rightEyeRef}
        side="right"
        eyeSizePx={eyeSizePx}
        pupilSizePx={pupilSizePx}
        openness={visual.openness}
        pupilScale={visual.pupilScale}
        happyLift={visual.happyLift}
        isBlinking={visual.isBlinking}
        pupilRef={rightPupilRef}
      />
    </div>
  );
};

