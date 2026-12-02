'use client';

import { useEffect, useState } from 'react';
import type { EyeExpression } from './mascotTypes';

export interface EyeVisualParams {
  isBlinking: boolean;
  openness: number; // 0 = closed, 1 = normal, 1.15 = widened
  pupilScale: number;
  happyLift: number; // 0..1 gentle lower eyelid crescent lift
  reducedMotion: boolean;
}

/**
 * BlinkController + ExpressionMapper hook.
 * Manages natural randomized blink intervals (2.8s-6.8s), occasional double-blinks (~22%),
 * smooth expression parameter mapping, and prefers-reduced-motion respect.
 */
export function useEyeExpressions(expression: EyeExpression): EyeVisualParams {
  const [isBlinking, setIsBlinking] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      setIsBlinking(false);
      return;
    }

    let cancelled = false;
    let blinkTimer: number | null = null;
    let openTimer: number | null = null;
    let secondBlinkTimer: number | null = null;
    let secondOpenTimer: number | null = null;

    const scheduleNextBlink = () => {
      if (cancelled) return;
      // Randomized natural interval: 2.8s to 6.6s
      const nextDelay = 2800 + Math.random() * 3800;
      blinkTimer = window.setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);

        openTimer = window.setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);

          // ~22% chance of an authentic quick double blink
          if (Math.random() < 0.22) {
            secondBlinkTimer = window.setTimeout(() => {
              if (cancelled) return;
              setIsBlinking(true);
              secondOpenTimer = window.setTimeout(() => {
                if (cancelled) return;
                setIsBlinking(false);
                scheduleNextBlink();
              }, 115);
            }, 155);
          } else {
            scheduleNextBlink();
          }
        }, 125);
      }, nextDelay);
    };

    // Stagger initial blink slightly per mounted instance
    blinkTimer = window.setTimeout(scheduleNextBlink, 900 + Math.random() * 1400);

    return () => {
      cancelled = true;
      if (blinkTimer !== null) window.clearTimeout(blinkTimer);
      if (openTimer !== null) window.clearTimeout(openTimer);
      if (secondBlinkTimer !== null) window.clearTimeout(secondBlinkTimer);
      if (secondOpenTimer !== null) window.clearTimeout(secondOpenTimer);
    };
  }, [reducedMotion]);

  if (isBlinking && !reducedMotion) {
    return {
      isBlinking: true,
      openness: 0.04,
      pupilScale: 1,
      happyLift: 0,
      reducedMotion,
    };
  }

  switch (expression) {
    case 'surprised':
      return {
        isBlinking: false,
        openness: 1.15,
        pupilScale: 1.07,
        happyLift: 0,
        reducedMotion,
      };
    case 'excited':
      return {
        isBlinking: false,
        openness: 1.12,
        pupilScale: 1.08,
        happyLift: 0.55,
        reducedMotion,
      };
    case 'happy':
      return {
        isBlinking: false,
        openness: 1.0,
        pupilScale: 1.03,
        happyLift: 0.78,
        reducedMotion,
      };
    case 'click':
      return {
        isBlinking: false,
        openness: 1.1,
        pupilScale: 1.08,
        happyLift: 0.22,
        reducedMotion,
      };
    case 'hover':
    case 'attentive':
      return {
        isBlinking: false,
        openness: 1.06,
        pupilScale: 1.03,
        happyLift: 0,
        reducedMotion,
      };
    case 'thinking':
      return {
        isBlinking: false,
        openness: 0.9,
        pupilScale: 0.96,
        happyLift: 0.14,
        reducedMotion,
      };
    case 'tracking':
    case 'idle':
    default:
      return {
        isBlinking: false,
        openness: 1.0,
        pupilScale: 1.0,
        happyLift: 0,
        reducedMotion,
      };
  }
}

