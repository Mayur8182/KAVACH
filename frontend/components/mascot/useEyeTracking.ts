'use client';

import { useEffect, useRef } from 'react';
import { eyeTrackingEngine, type MascotController } from './MascotController';

export interface EyeTrackingOptions {
  /** Radius in CSS px that the pupil is allowed to travel from center */
  maxOffsetPx: number;
  controller: MascotController;
  enabled?: boolean;
}

interface EyeVector {
  x: number;
  y: number;
}

function clampToEllipticalBoundary(dx: number, dy: number, maxX: number, maxY: number): EyeVector {
  if (maxX <= 0 || maxY <= 0) return { x: 0, y: 0 };
  const norm = Math.hypot(dx / maxX, dy / maxY);
  if (norm <= 1) return { x: dx, y: dy };
  return {
    x: dx / norm,
    y: dy / norm,
  };
}

/**
 * Computes independent real-time rAF pupil transforms for left & right eyes.
 * Zero per-frame React state updates: writes GPU `translate3d(...)` directly to refs.
 */
export function useEyeTracking({ maxOffsetPx, controller, enabled = true }: EyeTrackingOptions) {
  const leftEyeRef = useRef<HTMLDivElement | null>(null);
  const rightEyeRef = useRef<HTMLDivElement | null>(null);
  const leftPupilRef = useRef<HTMLDivElement | null>(null);
  const rightPupilRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    let reducedMotion = Boolean(reducedMotionQuery?.matches);
    const onMotionChange = () => {
      reducedMotion = Boolean(reducedMotionQuery?.matches);
    };
    reducedMotionQuery?.addEventListener?.('change', onMotionChange);

    let pointer = eyeTrackingEngine.getSample();
    const unsubPointer = eyeTrackingEngine.subscribe((s) => {
      pointer = s;
    });

    const curL: EyeVector = { x: 0, y: 0 };
    const curR: EyeVector = { x: 0, y: 0 };

    // Natural subtle saccade & idle drift state
    let saccadeOffset: EyeVector = { x: 0, y: 0 };
    let nextSaccadeAt = performance.now() + 1800;
    let lastFrameAt = performance.now();
    let rafId = 0;

    const computeTargetForEye = (
      eyeEl: HTMLDivElement | null,
      targetX: number | null,
      targetY: number | null,
      idleDriftX: number,
      idleDriftY: number
    ): EyeVector => {
      if (!eyeEl || targetX === null || targetY === null) {
        return clampToEllipticalBoundary(
          idleDriftX + saccadeOffset.x,
          idleDriftY + saccadeOffset.y,
          maxOffsetPx,
          maxOffsetPx * 0.88
        );
      }

      const rect = eyeEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return { x: 0, y: 0 };
      }

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const dx = targetX - centerX;
      const dy = targetY - centerY;
      const distance = Math.hypot(dx, dy);

      if (distance < 0.5) {
        return { x: saccadeOffset.x * 0.4, y: saccadeOffset.y * 0.4 };
      }

      // Smooth response curve: gentle saturation at ~180px across viewport so nearby AND far targets feel alive
      const reach = Math.min(1, distance / 180);
      const easedReach = 1 - Math.pow(1 - reach, 1.5);
      const nx = (dx / distance) * maxOffsetPx * easedReach + saccadeOffset.x * 0.35;
      const ny = (dy / distance) * (maxOffsetPx * 0.9) * easedReach + saccadeOffset.y * 0.35;

      return clampToEllipticalBoundary(nx, ny, maxOffsetPx, maxOffsetPx * 0.9);
    };

    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(4, now - lastFrameAt));
      lastFrameAt = now;

      // Update tiny organic eye saccades every ~2.2-4.4s unless reduced motion
      if (!reducedMotion && now >= nextSaccadeAt) {
        nextSaccadeAt = now + 2200 + Math.random() * 2200;
        const angle = Math.random() * Math.PI * 2;
        const mag = 0.35 + Math.random() * 0.65;
        saccadeOffset = {
          x: Math.cos(angle) * mag,
          y: Math.sin(angle) * mag * 0.7,
        };
      } else if (reducedMotion) {
        saccadeOffset = { x: 0, y: 0 };
      }

      // Priority-ordered gaze resolution:
      // 1/2: Critical booking reactions & focused/hovered interactive elements
      // 3: Active cursor / touch interaction (if moved within last 2.6s on mouse or 1.9s on touch)
      // 4: Gradual return to natural idle drift
      const overridePoint = controller.resolveActiveGazePoint();
      let targetX: number | null = null;
      let targetY: number | null = null;

      if (overridePoint) {
        targetX = overridePoint.x;
        targetY = overridePoint.y;
      } else if (pointer.active) {
        const idleTimeout = pointer.isCoarse ? 1900 : 2600;
        if (now - pointer.lastMoveAt < idleTimeout) {
          targetX = pointer.x;
          targetY = pointer.y;
        }
      }

      // Very gentle biological idle gaze drift when neither target nor fresh pointer is active
      const idleDriftX = reducedMotion ? 0 : Math.sin(now * 0.00075) * (maxOffsetPx * 0.14);
      const idleDriftY = reducedMotion ? 0 : Math.cos(now * 0.00055) * (maxOffsetPx * 0.1);

      const destL = computeTargetForEye(leftEyeRef.current, targetX, targetY, idleDriftX, idleDriftY);
      const destR = computeTargetForEye(rightEyeRef.current, targetX, targetY, idleDriftX, idleDriftY);

      if (reducedMotion) {
        // Under prefers-reduced-motion: settle softly without jitter or fast sweeps
        curL.x = destL.x * 0.55;
        curL.y = destL.y * 0.55;
        curR.x = destR.x * 0.55;
        curR.y = destR.y * 0.55;
      } else {
        // Time-normalized exponential damping for smooth 60fps/120fps tracking
        const smoothing = 1 - Math.exp((-0.0155 * dt));
        curL.x += (destL.x - curL.x) * smoothing;
        curL.y += (destL.y - curL.y) * smoothing;
        curR.x += (destR.x - curR.x) * smoothing;
        curR.y += (destR.y - curR.y) * smoothing;
      }

      // Apply strict final clamp & write GPU transforms cleanly
      const finalL = clampToEllipticalBoundary(curL.x, curL.y, maxOffsetPx, maxOffsetPx * 0.9);
      const finalR = clampToEllipticalBoundary(curR.x, curR.y, maxOffsetPx, maxOffsetPx * 0.9);

      if (leftPupilRef.current) {
        leftPupilRef.current.style.transform = `translate3d(${finalL.x.toFixed(2)}px, ${finalL.y.toFixed(2)}px, 0px)`;
      }
      if (rightPupilRef.current) {
        rightPupilRef.current.style.transform = `translate3d(${finalR.x.toFixed(2)}px, ${finalR.y.toFixed(2)}px, 0px)`;
      }
    };

    const loop = (now: number) => {
      tick(now);
      rafId = window.requestAnimationFrame(loop);
    };

    // Write initial frame immediately on mount so pupil transform is populated right away
    if (leftEyeRef.current) leftEyeRef.current.dataset.mascotActive = 'true';
    if (rightEyeRef.current) rightEyeRef.current.dataset.mascotActive = 'true';
    tick(performance.now());
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      unsubPointer();
      reducedMotionQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [controller, enabled, maxOffsetPx]);

  return {
    leftEyeRef,
    rightEyeRef,
    leftPupilRef,
    rightPupilRef,
  };
}

