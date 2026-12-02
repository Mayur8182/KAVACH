'use client';

/**
 * FeedbackModal.tsx — Step-by-Step Interactive Feedback Wizard
 *
 * Matches Kavach's /login & Book Demo split-panel experience:
 * - Left white column: Kavach logo, circular HD founder portrait, single live eye-tracking mascot pill
 * - Right #F7F5F0 step workspace (pure #FFFFFF on completion): 5-step one-by-one flow
 *   (Category -> Rating -> Name (Optional) -> Work Email * -> Feedback *)
 * - Real PostgreSQL submission via POST /api/v1/contact (inquiry_type='feedback')
 * - Celebration confetti + dismissible confirmation popup banner + toast notice
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bug,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { KavachLogo } from '@/components/common/KavachLogo';
import { CelebrationOverlay, FloatingSuccessPopup } from '@/components/common/CelebrationOverlay';
import { KavachMascot, MascotProvider } from '@/components/mascot';

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: string;
}

const FEEDBACK_CATEGORIES = [
  {
    id: 'Product Feedback',
    label: 'Product Feedback',
    desc: 'Overall workflow, accuracy, and developer experience',
    icon: Sparkles,
  },
  {
    id: 'Bug Report',
    label: 'Bug Report',
    desc: 'Unexpected behavior, UI glitches, or scanner errors',
    icon: Bug,
  },
  {
    id: 'Feature Request',
    label: 'Feature Request',
    desc: 'New integrations, MCP checks, or policy capabilities',
    icon: MessageSquare,
  },
  {
    id: 'General Inquiry',
    label: 'General Inquiry',
    desc: 'Questions for the engineering or product team',
    icon: HelpCircle,
  },
];

const RATING_LABELS: Record<number, string> = {
  1: 'Needs work',
  2: 'Below expectations',
  3: 'Good',
  4: 'Very good',
  5: 'Exceptional',
};

const FEEDBACK_CHIPS = [
  'Scan speed',
  'GitHub integration',
  'MCP gateway',
  'False positive reduction',
  'Remediation diffs',
];

const FEEDBACK_STEPS = [
  {
    key: 'category',
    q: 'What type of feedback is this?',
    h: 'Pick the closest match so it routes to the right engineer.',
    req: false,
    mascotHint: 'Pick the closest category.',
  },
  {
    key: 'rating',
    q: 'How would you rate your experience?',
    h: 'Select 1 to 5 stars to benchmark product quality.',
    req: false,
    mascotHint: 'Rate your experience (1–5).',
  },
  {
    key: 'name',
    q: 'What’s your name?',
    h: 'Optional. Skip if you prefer to stay anonymous.',
    req: false,
    mascotHint: 'Optional — skip anytime.',
  },
  {
    key: 'email',
    q: 'What’s your work email?',
    h: 'Only used if our engineers need context or follow-up.',
    req: true,
    mascotHint: 'Strictly private for replies.',
  },
  {
    key: 'message',
    q: 'What can we improve or build?',
    h: 'Share specific workflows, bugs, or requests (at least 10 characters).',
    req: true,
    mascotHint: 'Tell us what we should build.',
  },
];

const CELEBRATION_SPARKS = [
  { x: -40, y: -24, delay: 0.02, color: '#10B981' },
  { x: 42, y: -20, delay: 0.05, color: '#F59E0B' },
  { x: -30, y: 26, delay: 0.08, color: '#111111' },
  { x: 36, y: 24, delay: 0.1, color: '#EA580C' },
  { x: 0, y: -40, delay: 0.04, color: '#10B981' },
];

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  isOpen,
  onClose,
  defaultCategory = 'Product Feedback',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  const [stepIdx, setStepIdx] = useState(0);
  const [category, setCategory] = useState(defaultCategory);
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuccessPopup, setShowSuccessPopup] = useState(true);
  const [submittedInquiry, setSubmittedInquiry] = useState<{
    inquiry_id: string;
    sla: string;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setStepIdx(0);
      setCategory(defaultCategory || 'Product Feedback');
      setError(null);
      setSubmittedInquiry(null);
      setShowSuccessPopup(true);
    }
  }, [isOpen, defaultCategory]);

  useEffect(() => {
    if (!isOpen || submittedInquiry) return;
    const t = window.setTimeout(() => {
      if (stepIdx === 2 || stepIdx === 3) inputRef.current?.focus();
      if (stepIdx === 4) areaRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen, stepIdx, submittedInquiry]);

  const handleClose = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleClose]);

  const submitFeedback = async () => {
    if (submittingRef.current || isSubmitting) return;
    const cleanEmail = email.trim();
    const cleanMsg = message.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid work email address.');
      setStepIdx(3);
      return;
    }
    if (cleanMsg.length < 10) {
      setError('Please provide at least 10 characters of detailed feedback.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await api.request<any>('/api/v1/contact', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || 'Anonymous User',
          email: cleanEmail,
          company: 'Kavach Community',
          inquiry_type: 'feedback',
          subject: `[${category}] Rating: ${rating}/5`,
          message: `Category: ${category}\nRating: ${rating}/5 Stars\n\nFeedback:\n${cleanMsg}`,
        }),
        skipAuth: true,
      });

      const rawRes = res as {
        data?: { inquiry_id?: string; estimated_response_sla?: string };
        inquiry_id?: string;
        estimated_response_sla?: string;
      };
      const inqId = rawRes?.data?.inquiry_id || rawRes?.inquiry_id;
      const sla = rawRes?.data?.estimated_response_sla || rawRes?.estimated_response_sla || '24 hours';

      if (!inqId) {
        throw new Error('No confirmation ID was returned from the server.');
      }

      setSubmittedInquiry({ inquiry_id: inqId, sla });
      setShowSuccessPopup(true);
      toast.success('Feedback received!', {
        description: `Reference ID: ${inqId}. Thank you for helping shape Kavach.`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Failed to submit feedback. Please verify your connection.';
      setError(msg);
      toast.error('Submission failed', { description: msg });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleNext = () => {
    setError(null);
    if (stepIdx === 3) {
      const cleanEmail = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('Enter a valid work email address.');
        inputRef.current?.focus();
        return;
      }
    }
    if (stepIdx === 4) {
      void submitFeedback();
      return;
    }
    setStepIdx((prev) => Math.min(FEEDBACK_STEPS.length - 1, prev + 1));
  };

  const handleBack = () => {
    setError(null);
    if (stepIdx > 0) {
      setStepIdx((prev) => prev - 1);
    } else {
      handleClose();
    }
  };

  const resetForAnother = () => {
    setStepIdx(0);
    setMessage('');
    setError(null);
    setSubmittedInquiry(null);
    setShowSuccessPopup(true);
  };

  if (!mounted || !isOpen) return null;

  const activeStep = FEEDBACK_STEPS[stepIdx] || FEEDBACK_STEPS[0];
  const displayRating = hoverRating || rating;
  const rightPanelBg = submittedInquiry ? '#FFFFFF' : '#F7F5F0';

  const modalContent = (
    <MascotProvider initialMessage={activeStep.mascotHint}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share your feedback with Kavach Security"
        data-testid="feedback-fullscreen-dialog"
        className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-5 bg-black/55 backdrop-blur-[4px] overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleClose();
        }}
      >
        <div
          className="relative w-full max-w-[1160px] rounded-[24px] bg-white border border-[#E6E6E4] shadow-[0_32px_70px_-15px_rgba(0,0,0,0.28)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Close button pinned cleanly in top-right corner of dialog */}
          <button
            type="button"
            data-testid="feedback-close-btn"
            aria-label="Close feedback modal"
            onClick={handleClose}
            className="inline-flex absolute top-4 right-4 sm:top-5 sm:right-5 z-40 w-10 h-10 rounded-full border border-[#D4D4D4] bg-white items-center justify-center text-[#111111] hover:border-[#111111] hover:bg-[#F4F4F5] shadow-[0_4px_14px_rgba(17,17,17,0.08)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          {/* LEFT COLUMN: White Editorial Sidebar matching Book Demo & /login */}
          <aside className="lg:col-span-5 bg-white border-b lg:border-b-0 lg:border-r border-[#EAEAEA] px-6 py-6 sm:px-9 sm:py-8 flex flex-col justify-between">
            <div className="flex items-center justify-between pr-10 lg:pr-0">
              <div className="flex items-center gap-2.5 text-[#111111]">
                <KavachLogo size={24} />
              </div>
            </div>

            <div className="my-auto py-4 space-y-5">
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-start xl:items-center gap-4">
                <img
                  src="/images/founder.jpg"
                  alt="Mayur Bharvad — Founder, Kavach Security"
                  data-testid="feedback-founder-photo"
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover object-center ring-4 ring-[#F7F5F0] border border-[#E5E2DC] shadow-[0_10px_24px_-10px_rgba(15,23,42,0.22)] shrink-0"
                />
                <div>
                  <div className="text-[17px] font-bold text-[#111111] tracking-[-0.015em] leading-snug">
                    Mayur Bharvad
                  </div>
                  <div className="text-[13px] text-[#6B6B6B] leading-snug mt-0.5">
                    Founder, Kavach Security
                  </div>
                  <div className="text-[12px] text-[#737373] mt-1.5">
                    Product & engineering review
                  </div>
                </div>
              </div>

              <h2 className="text-[23px] sm:text-[25px] font-extrabold text-[#111111] tracking-[-0.025em] leading-[1.18] m-0">
                Share Your Feedback
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#111111]">
                  <Clock className="w-3.5 h-3.5 text-[#525252]" />
                  <span>Under 1 min</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#6B6B6B]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#525252]" />
                  <span>Direct triage</span>
                </span>
              </div>

              {/* Single live mascot per screen */}
              <div>
                <KavachMascot
                  size="sm"
                  testId="feedback-kavach-mascot"
                  restingLabel={
                    submittedInquiry
                      ? 'Feedback logged!'
                      : activeStep.mascotHint
                  }
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[#F0EEE9] text-[12px] text-[#737373]">
              Logged in PostgreSQL audit trail · Reviewed by Kavach engineering
            </div>
          </aside>

          {/* RIGHT COLUMN: Warm #F7F5F0 Step Workspace -> Pure #FFFFFF Celebration */}
          <div
            data-testid="feedback-right-panel"
            style={{ backgroundColor: rightPanelBg }}
            className="lg:col-span-7 px-5 pt-16 pb-6 sm:px-10 sm:pt-14 sm:pb-9 flex flex-col justify-between transition-colors duration-300"
          >
            {/* Header Strip inside Right Panel */}
            <div className="flex items-center justify-between pb-3.5 border-b border-[#E5E3DD]">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#111111]">
                <span>{submittedInquiry ? 'Submission confirmed' : `Question ${stepIdx + 1} of ${FEEDBACK_STEPS.length}`}</span>
                {!submittedInquiry && (
                  <span className="text-[#737373] font-normal">· {category}</span>
                )}
              </div>
            </div>

            {submittedInquiry ? (
              /* PURE WHITE CELEBRATION CONFIRMATION */
              <div
                data-testid="feedback-confirmation-view"
                className="relative my-auto py-5 flex flex-col overflow-hidden"
              >
                <CelebrationOverlay active={true} testId="feedback-celebration-confetti" />
                <FloatingSuccessPopup
                  open={showSuccessPopup}
                  testId="feedback-success-popup"
                  title="Feedback logged!"
                  description={`Reference ${submittedInquiry.inquiry_id} · SLA ${submittedInquiry.sla}`}
                  onDismiss={() => setShowSuccessPopup(false)}
                />

                {/* Progress complete */}
                <div aria-hidden="true" className="relative z-10 flex gap-1.5 mb-5">
                  {FEEDBACK_STEPS.map((s) => (
                    <span key={s.key} className="flex-1 h-[3px] rounded-full bg-[#111111]" />
                  ))}
                </div>

                <div className="relative z-10 inline-flex items-center gap-2 text-emerald-700 text-[12.5px] font-semibold tracking-tight mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Confirmed · Saved to ledger</span>
                </div>

                <div className="relative z-10 flex items-start gap-4 mb-4">
                  <div className="relative w-11 h-11 rounded-full bg-emerald-50 border border-emerald-200 grid place-items-center shrink-0">
                    {!prefersReducedMotion &&
                      CELEBRATION_SPARKS.map((sp, i) => (
                        <motion.span
                          key={i}
                          aria-hidden="true"
                          initial={{ opacity: 0, x: 0, y: 0, scale: 0 }}
                          animate={{ opacity: [0, 1, 0], x: sp.x, y: sp.y, scale: [0, 1.25, 0] }}
                          transition={{ duration: 0.95, delay: sp.delay, ease: 'easeOut' }}
                          style={{ backgroundColor: sp.color }}
                          className="absolute w-2 h-2 rounded-full pointer-events-none"
                        />
                      ))}
                    <motion.div
                      initial={prefersReducedMotion ? false : { scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                    >
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    </motion.div>
                  </div>
                  <div>
                    <h3 className="text-[22px] font-bold tracking-[-0.02em] text-[#111111] leading-snug m-0">
                      Thanks{name.trim() ? `, ${name.trim()}` : ''}.
                    </h3>
                    <p className="text-[13.5px] text-[#6B6B6B] leading-[1.45] mt-1 mb-0">
                      Your <strong className="text-[#111111] font-semibold">{category}</strong> was
                      submitted with a <strong className="text-[#111111] font-semibold">{rating}/5</strong> rating.
                    </p>
                  </div>
                </div>

                <dl className="relative z-10 border border-[#E3E3E3] bg-white rounded-xl overflow-hidden text-[13px] mb-5">
                  <div className="grid grid-cols-[118px_1fr] gap-2.5 px-3.5 py-2.5 border-b border-[#F2F2F2]">
                    <dt className="text-[#6B6B6B]">Reference ID</dt>
                    <dd className="m-0 font-mono text-[12px] font-semibold text-[#111111] break-all">
                      {submittedInquiry.inquiry_id}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[118px_1fr] gap-2.5 px-3.5 py-2.5 border-b border-[#F2F2F2]">
                    <dt className="text-[#6B6B6B]">Category</dt>
                    <dd className="m-0 font-medium text-[#111111]">{category}</dd>
                  </div>
                  <div className="grid grid-cols-[118px_1fr] gap-2.5 px-3.5 py-2.5 border-b border-[#F2F2F2]">
                    <dt className="text-[#6B6B6B]">Contact</dt>
                    <dd className="m-0 font-medium text-[#111111] break-all">{email}</dd>
                  </div>
                  <div className="grid grid-cols-[118px_1fr] gap-2.5 px-3.5 py-2.5">
                    <dt className="text-[#6B6B6B]">Response SLA</dt>
                    <dd className="m-0 font-medium text-emerald-700">{submittedInquiry.sla}</dd>
                  </div>
                </dl>

                <div className="relative z-10 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={resetForAnother}
                    className="bg-transparent border-0 text-[13.5px] font-medium text-[#6B6B6B] hover:text-[#111111] cursor-pointer p-0"
                  >
                    Send another note
                  </button>
                  <button
                    type="button"
                    data-testid="feedback-done-btn"
                    onClick={handleClose}
                    className="px-6 py-2.5 rounded-xl bg-[#111111] hover:opacity-90 text-white text-[14px] font-semibold cursor-pointer border-0 transition-opacity"
                  >
                    Return to Kavach
                  </button>
                </div>
              </div>
            ) : (
              /* ONE-BY-ONE 5-STEP FEEDBACK WIZARD */
              <div className="flex flex-col flex-1 pt-4">
                {/* 5-segment progress bar matching Book Demo */}
                <div className="flex gap-1.5 mb-5" aria-hidden="true">
                  {FEEDBACK_STEPS.map((s, idx) => (
                    <span
                      key={s.key}
                      className={`flex-1 h-[3px] rounded-full transition-colors ${
                        idx <= stepIdx ? 'bg-[#111111]' : 'bg-[#E3E3E3]'
                      }`}
                    />
                  ))}
                </div>

                <div className="bg-white rounded-2xl border border-[#E3E3E3] p-5 sm:p-7 shadow-[0_1px_4px_rgba(17,17,17,0.04)] flex flex-col flex-1">
                  <p className="text-[#6B6B6B] text-[13px] m-0 mb-1.5">
                    Question {stepIdx + 1} of {FEEDBACK_STEPS.length}
                  </p>

                  <h3 className="text-[21px] leading-[1.3] font-bold text-[#111111] tracking-[-0.015em] m-0 mb-1">
                    {activeStep.q}
                    {activeStep.req && (
                      <span className="text-[#D33A2C] ml-1" aria-label="required">
                        *
                      </span>
                    )}
                  </h3>

                  <p className="text-[#6B6B6B] text-[13.5px] m-0 mb-5 min-h-[20px]">
                    {activeStep.h}
                  </p>

                  {error && stepIdx !== 3 && (
                    <div
                      role="alert"
                      data-testid="feedback-error-alert"
                      className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#D33A2C] text-[13px] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* STEP 1: Category Selection Cards */}
                  {stepIdx === 0 && (
                    <div className="grid gap-2" role="radiogroup" aria-label={activeStep.q}>
                      {FEEDBACK_CATEGORIES.map((cat) => {
                        const checked = category === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            data-testid={`feedback-cat-${cat.id.toLowerCase().replace(/\s+/g, '-')}`}
                            onClick={() => {
                              setCategory(cat.id);
                              setError(null);
                              if (advanceTimerRef.current !== null) {
                                window.clearTimeout(advanceTimerRef.current);
                              }
                              advanceTimerRef.current = window.setTimeout(() => {
                                setStepIdx(1);
                              }, 220);
                            }}
                            className={`flex items-start gap-3 text-left w-full rounded-xl px-3.5 py-2.5 border transition-all cursor-pointer ${
                              checked
                                ? 'border-[#111111] bg-[#F2F2F2] shadow-[inset_0_0_0_1px_#111111]'
                                : 'border-[#E3E3E3] bg-white hover:border-[#6B6B6B]'
                            }`}
                          >
                            <span
                              className={`w-[18px] h-[18px] rounded-full border-[1.5px] mt-0.5 grid place-items-center shrink-0 ${
                                checked ? 'border-[#111111]' : 'border-[#A3A3A3]'
                              }`}
                            >
                              {checked && <span className="w-2 h-2 rounded-full bg-[#111111]" />}
                            </span>
                            <span className="min-w-0">
                              <b className="block font-semibold text-[14px] text-[#111111] leading-snug">
                                {cat.label}
                              </b>
                              <span className="block text-[12.5px] text-[#6B6B6B] leading-snug">
                                {cat.desc}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* STEP 2: Experience Star Rating */}
                  {stepIdx === 1 && (
                    <div className="rounded-xl border border-[#E3E3E3] bg-[#FAFAFA] p-5 flex flex-col items-start gap-3">
                      <div className="flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((star) => {
                          const active = star <= displayRating;
                          return (
                            <button
                              key={star}
                              type="button"
                              data-testid={`feedback-star-${star}`}
                              onClick={() => setRating(star)}
                              onMouseEnter={() => setHoverRating(star)}
                              onMouseLeave={() => setHoverRating(0)}
                              aria-label={`Rate ${star} out of 5 stars`}
                              className="p-1.5 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#111111] transition-transform active:scale-95 cursor-pointer"
                            >
                              <Star
                                className={`w-6 h-6 transition-colors ${
                                  active ? 'fill-amber-400 text-amber-400' : 'text-[#D4D4D8]'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111111]">
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span>
                          {displayRating}/5 — {RATING_LABELS[displayRating]}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* STEP 3 & STEP 4: Single Input (Name Optional / Email Required) */}
                  {(stepIdx === 2 || stepIdx === 3) && (
                    <div>
                      <input
                        ref={inputRef}
                        data-testid={`feedback-input-${activeStep.key}`}
                        type={stepIdx === 3 ? 'email' : 'text'}
                        placeholder={stepIdx === 2 ? 'Jane Doe' : 'jane@company.com'}
                        autoComplete={stepIdx === 2 ? 'name' : 'email'}
                        value={stepIdx === 2 ? name : email}
                        onChange={(e) => {
                          setError(null);
                          if (stepIdx === 2) setName(e.target.value);
                          else setEmail(e.target.value);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleNext();
                          }
                        }}
                        aria-label={activeStep.q}
                        className="w-full font-inherit text-[15px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl px-3.5 py-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111]"
                      />
                      <p
                        role="alert"
                        data-testid="feedback-error-alert"
                        className="text-[#D33A2C] text-[13px] mt-2 mx-0.5 min-h-[18px]"
                      >
                        {error || ''}
                      </p>
                    </div>
                  )}

                  {/* STEP 5: Detailed Message + Topic Chips */}
                  {stepIdx === 4 && (
                    <div>
                      <textarea
                        ref={areaRef}
                        data-testid="feedback-input-message"
                        placeholder="Tell us what works well, what felt slow, or which security capability you want next…"
                        value={message}
                        onChange={(e) => {
                          setError(null);
                          setMessage(e.target.value);
                        }}
                        aria-label={activeStep.q}
                        className="w-full min-h-[120px] font-inherit text-[14.5px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl p-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111] resize-y"
                      />
                      <div className="flex items-center justify-between mt-2">
                        <div className="flex flex-wrap gap-1.5">
                          {FEEDBACK_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => {
                                const cur = message;
                                const sep = cur && !/\s$/.test(cur) ? ', ' : '';
                                setMessage(`${cur}${sep}${chip}`);
                                areaRef.current?.focus();
                              }}
                              className="text-[12px] font-medium text-[#111111] bg-[#FAFAFA] border border-[#D4D4D4] hover:border-[#111111] hover:bg-[#F2F2F2] rounded-full px-2.5 py-1 cursor-pointer transition-colors"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>
                        <span className="text-[11.5px] font-mono text-[#737373] shrink-0 ml-2">
                          {message.trim().length} chars
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Navigation Row */}
                  <div className="flex items-center gap-2.5 mt-auto pt-6">
                    <button
                      type="button"
                      onClick={handleBack}
                      disabled={isSubmitting}
                      className="font-semibold text-[14px] text-[#111111] bg-transparent border border-[#E3E3E3] hover:border-[#111111] rounded-xl px-4 py-3 cursor-pointer disabled:opacity-50"
                    >
                      {stepIdx === 0 ? 'Cancel' : 'Back'}
                    </button>

                    {stepIdx === 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setName('');
                          setStepIdx(3);
                        }}
                        className="bg-transparent border-0 text-[#6B6B6B] hover:text-[#111111] text-[14px] font-medium px-2 cursor-pointer"
                      >
                        Skip
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={stepIdx === 4 ? 'feedback-submit-btn' : 'feedback-next-btn'}
                      disabled={isSubmitting}
                      onClick={handleNext}
                      className="flex-1 inline-flex items-center justify-center gap-2 font-semibold text-[14.5px] bg-[#111111] hover:opacity-90 text-white border border-[#111111] rounded-xl px-5 py-3 cursor-pointer transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Submitting feedback…</span>
                        </>
                      ) : stepIdx === 4 ? (
                        'Submit feedback'
                      ) : (
                        'Continue'
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-4 mt-3 border-t border-[#E5E3DD] text-[12px] text-[#6B6B6B]">
              <span>Kavach Security · Feedback Loop</span>
              <span>PostgreSQL Verified</span>
            </div>
          </div>
        </div>
      </div>
    </MascotProvider>
  );

  return createPortal(modalContent, document.body);
};
