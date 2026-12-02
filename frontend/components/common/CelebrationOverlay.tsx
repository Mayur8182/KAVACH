'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';

interface ParticleSpec {
  id: number;
  startX: number; // vw 0..100
  startY: number; // vh
  endX: number; // vw drift
  midY: number; // peak vh arc
  endY: number; // vh final fall
  rotStart: number;
  rotEnd: number;
  w: number;
  h: number;
  delay: number;
  duration: number;
  color: string;
  shape: 'petal' | 'ribbon' | 'circle';
}

const CELEBRATION_COLORS = [
  '#10B981', // emerald
  '#F59E0B', // gold
  '#EA580C', // kavach orange
  '#111111', // ink black
  '#38BDF8', // sky accent
  '#FB7185', // rose
];

// Deterministic celebratory petal/confetti array (seeded across left, center, and right fans)
const PARTICLES: ParticleSpec[] = Array.from({ length: 56 }, (_, idx) => {
  const wave = idx % 3; // 0: left cannon, 1: center shower, 2: right cannon
  const t = (idx * 37) % 100;
  const startX =
    wave === 0
      ? 6 + (t % 24)
      : wave === 2
      ? 70 + (t % 24)
      : 12 + ((idx * 19) % 76);
  const startY = wave === 1 ? -6 - (idx % 5) * 3 : 86 + (idx % 3) * 4;
  const endX =
    wave === 0
      ? startX + 18 + (t % 28)
      : wave === 2
      ? startX - 18 - (t % 28)
      : startX + ((idx % 2 === 0 ? 1 : -1) * (8 + (t % 16)));
  const midY = wave === 1 ? 32 + (t % 24) : 10 + (t % 30);
  const endY = 108;

  const shapes: Array<'petal' | 'ribbon' | 'circle'> = ['petal', 'ribbon', 'circle'];
  return {
    id: idx,
    startX,
    startY,
    endX,
    midY,
    endY,
    rotStart: (idx * 29) % 180,
    rotEnd: ((idx % 2 === 0 ? 1 : -1) * (360 + ((idx * 53) % 360))),
    w: idx % 3 === 1 ? 12 : idx % 3 === 0 ? 9 : 8,
    h: idx % 3 === 1 ? 5 : idx % 3 === 0 ? 9 : 8,
    delay: (idx % 14) * 0.045,
    duration: 2.5 + (idx % 5) * 0.25,
    color: CELEBRATION_COLORS[idx % CELEBRATION_COLORS.length],
    shape: shapes[idx % shapes.length],
  };
});

export interface CelebrationOverlayProps {
  active: boolean;
  testId?: string;
}

/**
 * Full-viewport reduced-motion-safe celebration portal launching confetti petals and ribbons across the entire screen.
 */
export const CelebrationOverlay: React.FC<CelebrationOverlayProps> = ({
  active,
  testId = 'celebration-overlay',
}) => {
  const prefersReduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !active) return null;

  const content = (
    <div
      aria-hidden="true"
      data-testid={testId}
      style={{ zIndex: 1000020 }}
      className="fixed inset-0 pointer-events-none overflow-hidden"
    >
      {!prefersReduced &&
        PARTICLES.map((p) => (
          <motion.span
            key={p.id}
            initial={{
              left: `${p.startX}vw`,
              top: `${p.startY}vh`,
              opacity: 0,
              rotate: p.rotStart,
              scale: 0.65,
            }}
            animate={{
              left: [`${p.startX}vw`, `${(p.startX + p.endX) / 2}vw`, `${p.endX}vw`],
              top: [`${p.startY}vh`, `${p.midY}vh`, `${p.endY}vh`],
              opacity: [0, 1, 1, 0],
              rotate: [p.rotStart, p.rotStart + p.rotEnd * 0.5, p.rotStart + p.rotEnd],
              scale: [0.65, 1.15, 0.9],
            }}
            transition={{
              duration: p.duration,
              delay: p.delay,
              ease: [0.18, 0.85, 0.35, 1],
            }}
            style={{
              position: 'fixed',
              width: `${p.w}px`,
              height: `${p.h}px`,
              backgroundColor: p.color,
              borderRadius:
                p.shape === 'circle'
                  ? '9999px'
                  : p.shape === 'petal'
                  ? '9999px 0 9999px 0'
                  : '2px',
            }}
          />
        ))}
    </div>
  );

  return createPortal(content, document.body);
};

export interface FloatingSuccessPopupProps {
  open: boolean;
  title: string;
  description: string;
  onDismiss: () => void;
  testId?: string;
}

/**
 * Genuine elevated floating confirmation popup dialog rendered above modals via Portal.
 */
export const FloatingSuccessPopup: React.FC<FloatingSuccessPopupProps> = ({
  open,
  title,
  description,
  onDismiss,
  testId = 'floating-success-popup',
}) => {
  const prefersReduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !open) return null;

  const popup = (
    <div
      style={{ zIndex: 1000050 }}
      className="fixed top-5 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[460px] pointer-events-none flex justify-center"
    >
      <motion.div
        role="status"
        aria-live="polite"
        data-testid={testId}
        initial={prefersReduced ? false : { opacity: 0, y: -18, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={prefersReduced ? undefined : { opacity: 0, y: -12, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className="pointer-events-auto w-full rounded-2xl bg-[#111111] text-white border border-white/15 px-4 py-3.5 shadow-[0_24px_56px_-12px_rgba(17,17,17,0.48)] flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <Check className="w-4 h-4 stroke-[2.75]" />
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold leading-tight text-white">
              {title}
            </div>
            <div className="text-[12.5px] text-white/80 leading-snug mt-0.5 truncate">
              {description}
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss popup message"
          onClick={onDismiss}
          className="text-white/70 hover:text-white bg-transparent border-0 p-1 rounded-lg hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </motion.div>
    </div>
  );

  return createPortal(popup, document.body);
};

