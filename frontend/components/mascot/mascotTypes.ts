export type EyeExpression =
  | 'idle'
  | 'tracking'
  | 'hover'
  | 'click'
  | 'blink'
  | 'surprised'
  | 'happy'
  | 'attentive'
  | 'thinking'
  | 'excited';

export type SecurityProductId =
  | 'code-security'
  | 'cloud-security'
  | 'application-security'
  | 'mcp-security'
  | 'devsecops'
  | 'complete-platform';

export type BookingStep = 'browsing' | 'picker' | 'details' | 'submitting' | 'confirmed' | 'error';

export type GazeTargetType =
  | 'critical-reaction'
  | 'focused-interaction'
  | 'hover-element'
  | 'cursor'
  | 'idle';

export interface GazeTargetSpec {
  id: string;
  type: GazeTargetType;
  /** Priority rank (higher wins): 4 = critical booking reaction, 3 = focused/selected, 2 = hover element, 1 = cursor, 0 = idle */
  priority: number;
  x?: number;
  y?: number;
  element?: HTMLElement | null;
  expiresAt?: number | null;
}

export type BookingFormField = 'name' | 'company' | 'email' | 'notes';

export type MascotEvent =
  | { type: 'RESET_IDLE' }
  | { type: 'INTERACTIVE_HOVER_START'; targetId: string; element?: HTMLElement | null; label?: string }
  | { type: 'INTERACTIVE_HOVER_END'; targetId?: string }
  | { type: 'INTERACTIVE_CLICK'; targetId: string; element?: HTMLElement | null; label?: string }
  | {
      type: 'PRODUCT_SELECTED';
      productId: SecurityProductId;
      element?: HTMLElement | null;
    }
  | {
      type: 'MCP_SECURITY_SELECTED';
      element?: HTMLElement | null;
    }
  | { type: 'CALENDAR_OPENED'; element?: HTMLElement | null }
  | { type: 'MONTH_CHANGED'; direction: 'prev' | 'next'; element?: HTMLElement | null }
  | { type: 'DATE_SELECTED'; dateLabel: string; element?: HTMLElement | null }
  | { type: 'TIME_SLOT_SELECTED'; slot: string; element?: HTMLElement | null }
  | { type: 'FORM_FIELD_FOCUSED'; field: BookingFormField; element?: HTMLElement | null }
  | { type: 'FORM_FIELD_TYPING'; field: BookingFormField; valueLength: number }
  | { type: 'BOOKING_SUBMITTED' }
  | {
      type: 'BOOKING_CONFIRMED';
      preferredDate: string;
      preferredTimeSlot: string;
      timezone: string;
      element?: HTMLElement | null;
    }
  | { type: 'BOOKING_FAILED'; reason?: string; element?: HTMLElement | null }
  | { type: 'AVAILABILITY_LOADING' }
  | { type: 'AVAILABILITY_LOADED'; availableDaysCount: number }
  | { type: 'AVAILABILITY_FAILED'; reason?: string }
  | { type: 'CALENDAR_CLOSED' };

export interface ProductReactionSpec {
  id: SecurityProductId;
  label: string;
  bookingFocusValue: string;
  message: string;
  expression: EyeExpression;
}

export const SECURITY_PRODUCTS: ProductReactionSpec[] = [
  {
    id: 'code-security',
    label: 'Code Security',
    bookingFocusValue: 'Static SAST & Secret Detection',
    message: "Let's take a closer look at your code security.",
    expression: 'attentive',
  },
  {
    id: 'cloud-security',
    label: 'Cloud Security',
    bookingFocusValue: 'Full Cloud Infrastructure CSPM',
    message: "Let's explore how your cloud infrastructure is protected.",
    expression: 'attentive',
  },
  {
    id: 'application-security',
    label: 'Application Security',
    bookingFocusValue: 'Container Security & Reachability',
    message: "Let's see how we can strengthen your application security.",
    expression: 'attentive',
  },
  {
    id: 'mcp-security',
    label: 'MCP Security',
    bookingFocusValue: 'AI Agent Governance & MCP Gateway',
    message: "Interested in AI agent security? Let's explore how Kavach protects MCP servers, tools and agent interactions.",
    expression: 'surprised',
  },
  {
    id: 'devsecops',
    label: 'DevSecOps',
    bookingFocusValue: 'DevSecOps Pipeline & Automated PR Remediation',
    message: "Let's see how security fits into your development pipeline.",
    expression: 'attentive',
  },
  {
    id: 'complete-platform',
    label: 'Complete Kavach Platform',
    bookingFocusValue: 'Complete Kavach Security Platform',
    message: "Great! Let's explore the complete Kavach security platform.",
    expression: 'happy',
  },
];

export interface MascotContextMessage {
  id: number;
  text: string;
  tone: 'neutral' | 'attentive' | 'happy' | 'excited' | 'error';
  updatedAt: number;
}

export interface MascotControllerState {
  expression: EyeExpression;
  bookingStep: BookingStep;
  selectedProduct: SecurityProductId | null;
  gazeTarget: GazeTargetSpec | null;
  contextMessage: MascotContextMessage;
  celebrating: boolean;
  lastConfirmedBooking: {
    preferredDate: string;
    preferredTimeSlot: string;
    timezone: string;
  } | null;
}
