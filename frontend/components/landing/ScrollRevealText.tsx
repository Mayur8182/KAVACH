'use client';

import React, { useEffect, useRef, useState } from 'react';

interface ScrollRevealSegment {
  text: string;
  className?: string;
}

interface ScrollRevealTextProps {
  segments: ScrollRevealSegment[];
  as?: 'h2' | 'h3' | 'p';
  className?: string;
  style?: React.CSSProperties;
  delayBase?: number;
  staggerSec?: number;
}

/**
 * ScrollRevealText — Word-by-word scroll-triggered reveal with CSS transitions.
 * Preserves semantic heading hierarchy without pulling heavy animation runtimes.
 */
export const ScrollRevealText: React.FC<ScrollRevealTextProps> = ({
  segments,
  as = 'h2',
  className = '',
  style,
  delayBase = 0,
  staggerSec = 0.045,
}) => {
  const ref = useRef<HTMLHeadingElement & HTMLParagraphElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  let runningWordIdx = 0;
  const content = segments.map((seg, segIdx) => {
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    return (
      <span key={`${segIdx}-${seg.text.slice(0, 12)}`} className={seg.className}>
        {words.map((word) => {
          const idx = runningWordIdx++;
          return (
            <span
              key={idx}
              style={{
                opacity: visible ? 1 : 0,
                transform: visible ? 'translateY(0)' : 'translateY(10px)',
                transition: `opacity 0.42s cubic-bezier(0.22, 1, 0.36, 1) ${delayBase + idx * staggerSec}s, transform 0.42s cubic-bezier(0.22, 1, 0.36, 1) ${delayBase + idx * staggerSec}s`,
              }}
              className="inline-block mr-[0.26em] last:mr-0 will-change-transform"
            >
              {word}
            </span>
          );
        })}
        {segIdx < segments.length - 1 ? ' ' : null}
      </span>
    );
  });

  if (as === 'h3') {
    return (
      <h3 ref={ref} className={className} style={style}>
        {content}
      </h3>
    );
  }
  if (as === 'p') {
    return (
      <p ref={ref} className={className} style={style}>
        {content}
      </p>
    );
  }
  return (
    <h2 ref={ref} className={className} style={style}>
      {content}
    </h2>
  );
};

