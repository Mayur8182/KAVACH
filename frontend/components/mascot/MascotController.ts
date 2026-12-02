'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  type EyeExpression,
  type MascotContextMessage,
  type MascotControllerState,
  type MascotEvent,
  SECURITY_PRODUCTS,
  type SecurityProductId,
} from './mascotTypes';

export interface PointerSample {
  x: number;
  y: number;
  active: boolean;
  isCoarse: boolean;
  lastMoveAt: number;
  velocity: number;
}

type PointerListener = (sample: PointerSample) => void;

/**
 * EyeTrackingEngine — Singleton reference-counted viewport pointer & touch listener.
 * Ensures multiple <KavachMascot /> instances never attach duplicate window listeners.
 */
class GlobalEyeTrackingEngine {
  private listeners = new Set<PointerListener>();
  private mounted = false;
  private sample: PointerSample = {
    x: 0,
    y: 0,
    active: false,
    isCoarse: false,
    lastMoveAt: 0,
    velocity: 0,
  };
  private coarseQuery: MediaQueryList | null = null;

  subscribe(fn: PointerListener): () => void {
    this.listeners.add(fn);
    this.attach();
    fn({ ...this.sample });
    return () => {
      this.listeners.delete(fn);
      if (this.listeners.size === 0) {
        this.detach();
      }
    };
  }

  getSample(): PointerSample {
    return this.sample;
  }

  private emit() {
    for (const fn of this.listeners) {
      fn(this.sample);
    }
  }

  private onPointerMove = (e: PointerEvent) => {
    // On mobile/coarse pointers, ignore passive hover pointermove unless touch drag is active
    if (e.pointerType === 'touch' || (this.sample.isCoarse && e.buttons === 0)) {
      return;
    }
    const now = performance.now();
    const dt = Math.max(8, now - (this.sample.lastMoveAt || now));
    const dx = e.clientX - this.sample.x;
    const dy = e.clientY - this.sample.y;
    const dist = Math.hypot(dx, dy);
    this.sample = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      isCoarse: this.sample.isCoarse,
      lastMoveAt: now,
      velocity: dist / dt,
    };
    this.emit();
  };

  private onPointerDown = (e: PointerEvent) => {
    const now = performance.now();
    this.sample = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      isCoarse: e.pointerType === 'touch' ? true : this.sample.isCoarse,
      lastMoveAt: now,
      velocity: 0,
    };
    this.emit();
  };

  private onTouchStartOrMove = (e: TouchEvent) => {
    const t = e.touches?.[0];
    if (!t) return;
    const now = performance.now();
    this.sample = {
      x: t.clientX,
      y: t.clientY,
      active: true,
      isCoarse: true,
      lastMoveAt: now,
      velocity: 0,
    };
    this.emit();
  };

  private onDocumentLeave = () => {
    this.sample = {
      ...this.sample,
      active: false,
    };
    this.emit();
  };

  private onCoarseChange = () => {
    this.sample = {
      ...this.sample,
      isCoarse: Boolean(this.coarseQuery?.matches),
    };
    this.emit();
  };

  private attach() {
    if (this.mounted || typeof window === 'undefined') return;
    this.mounted = true;
    this.coarseQuery = window.matchMedia?.('(pointer: coarse)') ?? null;
    this.sample.isCoarse = Boolean(this.coarseQuery?.matches);
    this.coarseQuery?.addEventListener?.('change', this.onCoarseChange);

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('touchstart', this.onTouchStartOrMove, { passive: true });
    window.addEventListener('touchmove', this.onTouchStartOrMove, { passive: true });
    document.addEventListener('mouseleave', this.onDocumentLeave, { passive: true });
  }

  private detach() {
    if (!this.mounted || typeof window === 'undefined') return;
    this.mounted = false;
    this.coarseQuery?.removeEventListener?.('change', this.onCoarseChange);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('touchstart', this.onTouchStartOrMove);
    window.removeEventListener('touchmove', this.onTouchStartOrMove);
    document.removeEventListener('mouseleave', this.onDocumentLeave);
  }
}

export const eyeTrackingEngine = new GlobalEyeTrackingEngine();

const DEFAULT_MESSAGE_TEXT = 'Watching your code & cloud security';

function getElementCenter(el?: HTMLElement | null): { x: number; y: number } | null {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/**
 * Centralized MascotController orchestrating:
 * - GazeTargetManager (priority-ordered target selection)
 * - ExpressionManager (flicker-free transitions)
 * - ContextMessageController (single concise non-blocking message)
 * - BookingEventListener (typed journey event reducer)
 */
export class MascotController {
  private state: MascotControllerState;
  private listeners = new Set<(state: MascotControllerState) => void>();
  private msgCounter = 1;
  private revertTimer: number | null = null;
  private messageTimer: number | null = null;

  constructor(initialMessage = DEFAULT_MESSAGE_TEXT) {
    this.state = {
      expression: 'idle',
      bookingStep: 'browsing',
      selectedProduct: null,
      gazeTarget: null,
      contextMessage: {
        id: this.msgCounter,
        text: initialMessage,
        tone: 'neutral',
        updatedAt: Date.now(),
      },
      celebrating: false,
      lastConfirmedBooking: null,
    };
  }

  getState(): MascotControllerState {
    return this.state;
  }

  subscribe(fn: (state: MascotControllerState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  private clearTimers() {
    if (typeof window === 'undefined') return;
    if (this.revertTimer !== null) {
      window.clearTimeout(this.revertTimer);
      this.revertTimer = null;
    }
    if (this.messageTimer !== null) {
      window.clearTimeout(this.messageTimer);
      this.messageTimer = null;
    }
  }

  private scheduleGazeAndExpressionReset(delayMs: number, fallbackExpression: EyeExpression = 'idle') {
    if (typeof window === 'undefined') return;
    if (this.revertTimer !== null) window.clearTimeout(this.revertTimer);
    this.revertTimer = window.setTimeout(() => {
      this.state = {
        ...this.state,
        expression: fallbackExpression,
        gazeTarget:
          this.state.gazeTarget && this.state.gazeTarget.priority >= 3
            ? this.state.gazeTarget
            : null,
      };
      this.emit();
    }, delayMs);
  }

  private scheduleAutoMessage(delayMs: number, nextText: string) {
    if (typeof window === 'undefined') return;
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      if (this.state.bookingStep === 'browsing') {
        this.setMessage(nextText, 'neutral');
        this.emit();
      }
    }, delayMs);
  }

  private setMessage(text: string, tone: MascotContextMessage['tone'] = 'neutral') {
    if (this.state.contextMessage.text === text && this.state.contextMessage.tone === tone) {
      return;
    }
    this.msgCounter += 1;
    this.state = {
      ...this.state,
      contextMessage: {
        id: this.msgCounter,
        text,
        tone,
        updatedAt: Date.now(),
      },
    };
  }

  /**
   * Resolves highest-priority gaze target at read time (no stale rects!).
   */
  resolveActiveGazePoint(): { x: number; y: number; priority: number } | null {
    const gt = this.state.gazeTarget;
    if (!gt) return null;
    if (gt.expiresAt && performance.now() > gt.expiresAt) {
      return null;
    }
    if (gt.element) {
      const c = getElementCenter(gt.element);
      if (c) return { x: c.x, y: c.y, priority: gt.priority };
    }
    if (typeof gt.x === 'number' && typeof gt.y === 'number') {
      return { x: gt.x, y: gt.y, priority: gt.priority };
    }
    return null;
  }

  dispatch(event: MascotEvent): void {
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;

    switch (event.type) {
      case 'RESET_IDLE': {
        this.clearTimers();
        this.state = {
          ...this.state,
          expression: 'idle',
          gazeTarget: null,
          celebrating: false,
        };
        this.emit();
        break;
      }

      case 'INTERACTIVE_HOVER_START': {
        // Respect higher-priority booking reactions (priority >= 3) without overriding them
        const curPriority = this.state.gazeTarget?.priority ?? 0;
        const shouldSetGaze = curPriority <= 2 || !this.state.gazeTarget?.expiresAt || nowPerf > this.state.gazeTarget.expiresAt;
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          expression: this.state.celebrating ? 'excited' : 'hover',
          gazeTarget: shouldSetGaze
            ? {
                id: event.targetId,
                type: 'hover-element',
                priority: 2,
                element: event.element,
                x: center?.x,
                y: center?.y,
              }
            : this.state.gazeTarget,
        };
        if (event.label && this.state.bookingStep === 'browsing') {
          this.setMessage(event.label, 'attentive');
        }
        this.emit();
        break;
      }

      case 'INTERACTIVE_HOVER_END': {
        const gt = this.state.gazeTarget;
        if (gt && gt.type === 'hover-element' && (!event.targetId || gt.id === event.targetId)) {
          this.state = {
            ...this.state,
            expression: this.state.celebrating ? 'excited' : 'idle',
            gazeTarget: null,
          };
          this.emit();
        }
        break;
      }

      case 'INTERACTIVE_CLICK': {
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          expression: 'click',
          gazeTarget: {
            id: event.targetId,
            type: 'hover-element',
            priority: 2,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 450,
          },
        };
        if (event.label && this.state.bookingStep === 'browsing') {
          this.setMessage(event.label, 'happy');
          this.scheduleAutoMessage(4500, DEFAULT_MESSAGE_TEXT);
        }
        this.emit();
        this.scheduleGazeAndExpressionReset(340, 'idle');
        break;
      }

      case 'MCP_SECURITY_SELECTED': {
        this.dispatch({
          type: 'PRODUCT_SELECTED',
          productId: 'mcp-security',
          element: event.element,
        });
        break;
      }

      case 'PRODUCT_SELECTED': {
        const spec = SECURITY_PRODUCTS.find((p) => p.id === event.productId);
        if (!spec) break;
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          selectedProduct: event.productId,
          expression: spec.expression,
          celebrating: false,
          gazeTarget: {
            id: `product-${event.productId}`,
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 2200,
          },
        };
        this.setMessage(spec.message, event.productId === 'complete-platform' ? 'happy' : 'attentive');
        this.emit();
        this.scheduleGazeAndExpressionReset(2200, 'idle');
        break;
      }

      case 'CALENDAR_OPENED': {
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          bookingStep: 'picker',
          expression: 'excited',
          celebrating: false,
          lastConfirmedBooking: null,
          gazeTarget: {
            id: 'calendar-opened',
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 1800,
          },
        };
        this.setMessage("Let's find a time that works for you.", 'attentive');
        this.emit();
        this.scheduleGazeAndExpressionReset(1800, 'idle');
        break;
      }

      case 'AVAILABILITY_LOADING': {
        this.state = {
          ...this.state,
          bookingStep: 'picker',
          expression: 'thinking',
          celebrating: false,
        };
        this.setMessage('Checking live Cal.com availability...', 'attentive');
        this.emit();
        break;
      }

      case 'AVAILABILITY_LOADED': {
        if (this.state.bookingStep === 'picker') {
          this.state = {
            ...this.state,
            expression: event.availableDaysCount > 0 ? 'attentive' : 'idle',
          };
          this.setMessage(
            event.availableDaysCount > 0
              ? "Let's find a time that works for you."
              : 'No open dates found in this month — try next month.',
            event.availableDaysCount > 0 ? 'attentive' : 'neutral'
          );
          this.emit();
        }
        break;
      }

      case 'AVAILABILITY_FAILED': {
        this.state = {
          ...this.state,
          expression: 'attentive',
        };
        this.setMessage(event.reason || 'Unable to load Cal.com availability right now.', 'error');
        this.emit();
        break;
      }

      case 'MONTH_CHANGED': {
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          expression: 'tracking',
          gazeTarget: {
            id: `month-${event.direction}`,
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 900,
          },
        };
        this.emit();
        this.scheduleGazeAndExpressionReset(900, 'idle');
        break;
      }

      case 'DATE_SELECTED': {
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          bookingStep: 'picker',
          expression: 'attentive',
          gazeTarget: {
            id: `date-${event.dateLabel}`,
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 1800,
          },
        };
        this.setMessage("Perfect! Now let's choose your meeting time.", 'attentive');
        this.emit();
        this.scheduleGazeAndExpressionReset(1800, 'idle');
        break;
      }

      case 'TIME_SLOT_SELECTED': {
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          bookingStep: 'details',
          expression: 'happy',
          gazeTarget: {
            id: `slot-${event.slot}`,
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 1900,
          },
        };
        this.setMessage("That works! Let's confirm your meeting.", 'happy');
        this.emit();
        this.scheduleGazeAndExpressionReset(1900, 'idle');
        break;
      }

      case 'FORM_FIELD_FOCUSED': {
        const center = getElementCenter(event.element);
        const msgMap: Record<MascotEvent extends never ? never : 'name' | 'company' | 'email' | 'notes', string> = {
          name: 'Nice to meet you!',
          company: 'Looking forward to learning more about your team.',
          email: "Got it — we'll send your calendar invite there.",
          notes: "Anything specific you'd like us to cover?",
        };
        this.state = {
          ...this.state,
          bookingStep: 'details',
          expression: event.field === 'email' ? 'happy' : 'attentive',
          gazeTarget: {
            id: `field-${event.field}`,
            type: 'focused-interaction',
            priority: 3,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 2400,
          },
        };
        this.setMessage(msgMap[event.field], event.field === 'email' ? 'happy' : 'attentive');
        this.emit();
        this.scheduleGazeAndExpressionReset(2400, 'idle');
        break;
      }

      case 'FORM_FIELD_TYPING': {
        // Subtle attentive confirmation without spamming new messages on every keystroke
        if (event.valueLength === 1 && this.state.expression === 'idle') {
          this.state = { ...this.state, expression: 'attentive' };
          this.emit();
        }
        break;
      }

      case 'BOOKING_SUBMITTED': {
        this.state = {
          ...this.state,
          bookingStep: 'submitting',
          expression: 'attentive',
          celebrating: false,
        };
        this.setMessage('Checking availability with Kavach scheduling...', 'attentive');
        this.emit();
        break;
      }

      case 'BOOKING_CONFIRMED': {
        this.clearTimers();
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          bookingStep: 'confirmed',
          expression: 'happy',
          celebrating: true,
          lastConfirmedBooking: {
            preferredDate: event.preferredDate,
            preferredTimeSlot: event.preferredTimeSlot,
            timezone: event.timezone,
          },
          gazeTarget: {
            id: 'booking-confirmed',
            type: 'critical-reaction',
            priority: 4,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 4500,
          },
        };
        this.setMessage('Awesome! Your security demo is booked!', 'excited');
        this.emit();
        this.scheduleGazeAndExpressionReset(4500, 'happy');
        break;
      }

      case 'BOOKING_FAILED': {
        this.clearTimers();
        const center = getElementCenter(event.element);
        this.state = {
          ...this.state,
          bookingStep: 'error',
          expression: 'attentive',
          celebrating: false,
          lastConfirmedBooking: null,
          gazeTarget: {
            id: 'booking-failed',
            type: 'critical-reaction',
            priority: 4,
            element: event.element,
            x: center?.x,
            y: center?.y,
            expiresAt: nowPerf + 3000,
          },
        };
        this.setMessage(event.reason || 'That slot could not be reserved — try another time.', 'error');
        this.emit();
        break;
      }

      case 'CALENDAR_CLOSED': {
        this.clearTimers();
        this.state = {
          ...this.state,
          bookingStep: 'browsing',
          expression: 'idle',
          celebrating: false,
          gazeTarget: null,
        };
        this.setMessage(DEFAULT_MESSAGE_TEXT, 'neutral');
        this.emit();
        break;
      }
    }
  }
}

export function mapFocusStringToProductId(focusStr: string): SecurityProductId {
  const lower = (focusStr || '').toLowerCase();
  if (lower.includes('mcp') || lower.includes('agent')) return 'mcp-security';
  if (lower.includes('cloud') || lower.includes('cspm')) return 'cloud-security';
  if (lower.includes('code') || lower.includes('sast') || lower.includes('secret')) return 'code-security';
  if (lower.includes('devsecops') || lower.includes('pipeline') || lower.includes('ci')) return 'devsecops';
  if (lower.includes('complete') || lower.includes('platform')) return 'complete-platform';
  return 'application-security';
}

const MascotContext = createContext<MascotController | null>(null);
const fallbackController = new MascotController();

export const MascotProvider: React.FC<{
  children: React.ReactNode;
  initialMessage?: string;
}> = ({ children, initialMessage }) => {
  const [controller] = useState(() => new MascotController(initialMessage));
  return React.createElement(MascotContext.Provider, { value: controller }, children);
};

export function useMascotController(): {
  controller: MascotController;
  state: MascotControllerState;
  dispatch: (event: MascotEvent) => void;
} {
  const ctx = useContext(MascotContext) ?? fallbackController;
  const [state, setState] = useState<MascotControllerState>(() => ctx.getState());

  useEffect(() => {
    return ctx.subscribe(setState);
  }, [ctx]);

  const dispatch = useCallback(
    (event: MascotEvent) => ctx.dispatch(event),
    [ctx]
  );

  return {
    controller: ctx,
    state,
    dispatch,
  };
}

