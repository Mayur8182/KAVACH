'use client';

import React from 'react';
import './mascot.css';
import { MascotEyes } from './MascotEyes';
import { useMascotController } from './MascotController';

export interface KavachMascotProps {
  size?: 'sm' | 'md' | 'lg';
  showMessage?: boolean;
  /** Optional override text when resting outside active booking reactions */
  restingLabel?: string;
  trackingEnabled?: boolean;
  className?: string;
  testId?: string;
}

const SIZE_SPECS = {
  sm: { eyeSizePx: 21, pupilSizePx: 10 },
  md: { eyeSizePx: 26, pupilSizePx: 12 },
  lg: { eyeSizePx: 30, pupilSizePx: 14 },
};

/**
 * KavachMascot — Minimal black rounded character pill with independent cursor-tracking eyes,
 * natural randomized/double blinking, and context-aware booking journey reactions.
 */
export const KavachMascot: React.FC<KavachMascotProps> = ({
  size = 'md',
  showMessage = true,
  restingLabel,
  trackingEnabled = true,
  className = '',
  testId = 'kavach-mascot',
}) => {
  const { controller, state } = useMascotController();
  const dims = SIZE_SPECS[size];

  const displayedMessage =
    state.bookingStep === 'browsing' && state.selectedProduct === null && state.expression === 'idle' && restingLabel
      ? restingLabel
      : state.contextMessage.text;

  return (
    <div
      data-testid={testId}
      data-size={size}
      data-expression={state.expression}
      data-booking-step={state.bookingStep}
      data-celebrating={state.celebrating ? 'true' : 'false'}
      data-selected-product={state.selectedProduct || ''}
      className={`kavach-mascot-pill ${className}`.trim()}
    >
      <div className="kavach-mascot-head">
        <MascotEyes
          controller={controller}
          expression={state.expression}
          eyeSizePx={dims.eyeSizePx}
          pupilSizePx={dims.pupilSizePx}
          trackingEnabled={trackingEnabled}
        />
      </div>

      {showMessage && (
        <div className="kavach-mascot-message-slot" aria-live="polite">
          <span
            key={state.contextMessage.id}
            data-testid={`${testId}-message`}
            className="kavach-mascot-message-text"
          >
            {displayedMessage}
          </span>
        </div>
      )}
    </div>
  );
};

export interface KavachMascotButtonProps {
  /** Visible CTA text right next to the live eyes (e.g., "Intro call", "Book Intro Call", "Book Now") */
  label: string;
  size?: 'sm' | 'md';
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  hoverMessage?: string;
  targetId?: string;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
}

/**
 * KavachMascotButton — The actual Book Now / Intro Call capsule CTA containing the live
 * interactive eyes directly inside the dark rounded button, inspired by nina-ai.nl.
 */
export const KavachMascotButton: React.FC<KavachMascotButtonProps> = ({
  label,
  size = 'md',
  onClick,
  hoverMessage,
  targetId = 'book-intro-call',
  className = '',
  style,
  testId = 'kavach-mascot-button',
}) => {
  const { controller, state, dispatch } = useMascotController();
  const dims = SIZE_SPECS[size];

  return (
    <button
      type="button"
      data-testid={testId}
      data-size={size}
      data-expression={state.expression}
      data-booking-step={state.bookingStep}
      data-celebrating={state.celebrating ? 'true' : 'false'}
      data-selected-product={state.selectedProduct || ''}
      className={`kavach-mascot-button ${className}`.trim()}
      style={style}
      onMouseEnter={(e) =>
        dispatch({
          type: 'INTERACTIVE_HOVER_START',
          targetId,
          element: e.currentTarget,
          label: hoverMessage,
        })
      }
      onMouseLeave={() => dispatch({ type: 'INTERACTIVE_HOVER_END', targetId })}
      onClick={(e) => {
        dispatch({
          type: 'INTERACTIVE_CLICK',
          targetId,
          element: e.currentTarget,
        });
        onClick?.(e);
      }}
    >
      <span className="kavach-mascot-head" aria-hidden="true">
        <MascotEyes
          controller={controller}
          expression={state.expression}
          eyeSizePx={dims.eyeSizePx}
          pupilSizePx={dims.pupilSizePx}
          trackingEnabled={true}
        />
      </span>
      <span className="kavach-mascot-button-label">{label}</span>
    </button>
  );
};

