'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Calendar, Clock } from 'lucide-react';
import type { SecurityProductId } from '@/components/mascot';

export interface FocusStepOption {
  id: SecurityProductId;
  title: string;
  desc: string;
  backendValue: string;
}

export const BOOKING_FOCUS_OPTIONS: FocusStepOption[] = [
  {
    id: 'code-security',
    title: 'Code & Build Security',
    desc: 'SAST, SCA, secrets, containers, CI/CD',
    backendValue: 'Code Security',
  },
  {
    id: 'cloud-security',
    title: 'Cloud & Infrastructure Security',
    desc: 'CSPM, IaC, Kubernetes, attack surface',
    backendValue: 'Cloud Security',
  },
  {
    id: 'application-security',
    title: 'Runtime & AI Security',
    desc: 'Runtime threats, LLM apps, AI agents',
    backendValue: 'Application Security',
  },
  {
    id: 'mcp-security',
    title: 'MCP Security',
    desc: 'AI agent governance & MCP gateway',
    backendValue: 'AI & MCP Security',
  },
  {
    id: 'devsecops',
    title: 'Security Operations',
    desc: 'SOC, investigation, compliance, reports',
    backendValue: 'DevSecOps',
  },
];

export interface BookingDetailsFormValues {
  name: string;
  email: string;
  company: string;
  mainInterest: SecurityProductId;
  notes: string;
}

export interface BookingDetailsFormProps {
  values: BookingDetailsFormValues;
  selectedDateKey: string;
  selectedSlot: string;
  timezone: string;
  loading: boolean;
  error: string | null;
  onChange: (patch: Partial<BookingDetailsFormValues>) => void;
  onFocusField: (field: 'name' | 'company' | 'email' | 'notes', el: HTMLElement | null) => void;
  onSelectInterest: (id: SecurityProductId, el: HTMLElement | null) => void;
  onBackToCalendar: () => void;
  onSubmitBooking: (overrideValues?: Partial<BookingDetailsFormValues>) => void;
  errorBoxRef?: React.RefObject<HTMLDivElement | null>;
}

const STEP_META = [
  {
    key: 'focus',
    q: 'What do you want to secure first?',
    h: 'Pick the closest match. You can add more later.',
    req: false,
  },
  {
    key: 'name',
    q: 'What’s your name?',
    h: '',
    req: true,
    ph: 'Jane Doe',
    type: 'text',
    ac: 'name',
  },
  {
    key: 'email',
    q: 'What’s your work email?',
    h: 'We’ll send the demo invite here.',
    req: true,
    ph: 'jane@company.com',
    type: 'email',
    ac: 'email',
  },
  {
    key: 'org',
    q: 'Which company are you with?',
    h: '',
    req: true,
    ph: 'Hyperion Future Tech',
    type: 'text',
    ac: 'organization',
  },
  {
    key: 'info',
    q: 'Anything we should prepare?',
    h: 'Optional. Skip if nothing comes to mind.',
    req: false,
    ph: 'Share repositories, compliance goals, or AI/MCP workflows you’d like us to cover…',
  },
] as const;

const TOPIC_CHIPS = ['Repositories', 'Compliance goals', 'MCP workflows', 'AI agents'];

function formatReadableDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const BookingDetailsForm: React.FC<BookingDetailsFormProps> = ({
  values,
  selectedDateKey,
  selectedSlot,
  timezone,
  loading,
  error,
  onChange,
  onFocusField,
  onSelectInterest,
  onBackToCalendar,
  onSubmitBooking,
  errorBoxRef,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [validationErr, setValidationErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setValidationErr(null);
    if (stepIdx >= 1 && stepIdx <= 3) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
    if (stepIdx === 4) {
      const t = window.setTimeout(() => areaRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [stepIdx]);

  const currentStep = STEP_META[stepIdx];

  const handleNext = () => {
    if (loading) return;
    setValidationErr(null);

    if (stepIdx === 1) {
      if (!values.name.trim()) {
        setValidationErr('Please fill this in to continue.');
        inputRef.current?.focus();
        return;
      }
    } else if (stepIdx === 2) {
      const email = values.email.trim();
      if (!email) {
        setValidationErr('Please fill this in to continue.');
        inputRef.current?.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        setValidationErr('Enter a valid email, like jane@company.com.');
        inputRef.current?.focus();
        return;
      }
    } else if (stepIdx === 3) {
      if (!values.company.trim()) {
        setValidationErr('Please fill this in to continue.');
        inputRef.current?.focus();
        return;
      }
    } else if (stepIdx === 4) {
      onSubmitBooking();
      return;
    }

    setStepIdx((prev) => Math.min(4, prev + 1));
  };

  const handleBack = () => {
    if (loading) return;
    setValidationErr(null);
    if (stepIdx === 0) {
      onBackToCalendar();
    } else {
      setStepIdx((prev) => Math.max(0, prev - 1));
    }
  };

  const activeError = error || validationErr;

  return (
    <div
      data-testid="booking-details-form-card"
      className="w-full max-w-[680px] mx-auto text-[#111111]"
    >
      {/* Inline Top Strip Flush Inside Right Panel (Single Mascot stays on left sidebar) */}
      <div className="pb-4 border-b border-[#EFEFEF] flex items-center justify-between gap-2.5">
        <div
          title={timezone}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F7F5F0] border border-[#E5E2DC] text-[12.5px] font-medium text-[#111111]"
        >
          <Calendar className="w-3.5 h-3.5 text-[#525252]" />
          <span>{formatReadableDate(selectedDateKey)}</span>
          <span className="text-[#A3A3A3]">·</span>
          <Clock className="w-3.5 h-3.5 text-[#525252]" />
          <span>{selectedSlot}</span>
        </div>

        <button
          type="button"
          onClick={onBackToCalendar}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#111111] bg-white border border-[#E3E3E3] hover:border-[#111111] rounded-lg px-3 py-1.5 cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Change time</span>
        </button>
      </div>

      {/* 5-Segment Progress Bar */}
      <div className="flex gap-1.5 pt-4 pb-1" aria-hidden="true">
        {STEP_META.map((s, idx) => (
          <i
            key={s.key}
            className={`flex-1 h-[3px] rounded-full transition-colors ${
              idx <= stepIdx ? 'bg-[#111111]' : 'bg-[#E3E3E3]'
            }`}
          />
        ))}
      </div>

      {/* Active Question Body Flush Inside Panel */}
      <div className="pt-4 pb-3 flex flex-col">
        <p className="text-[#6B6B6B] text-[13px] m-0 mb-1.5">
          Question {stepIdx + 1} of {STEP_META.length}
        </p>

        <h3 className="text-[21px] leading-[1.3] font-bold text-[#111111] tracking-[-0.015em] m-0 mb-1">
          {currentStep.q}
          {currentStep.req && (
            <span className="text-[#D33A2C] ml-1" aria-label="required">
              *
            </span>
          )}
        </h3>

        <p className="text-[#6B6B6B] text-[13.5px] m-0 mb-4 min-h-[20px]">
          {currentStep.h}
        </p>

        {/* Backend or Validation Error */}
        {activeError && stepIdx !== 1 && stepIdx !== 2 && stepIdx !== 3 && (
          <div
            ref={errorBoxRef}
            role="alert"
            data-testid="booking-error-alert"
            className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-[#D33A2C] text-[13px] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{activeError}</span>
          </div>
        )}

        {/* Step 1: 5 Radio Focus Cards */}
        {stepIdx === 0 && (
          <div
            className="grid gap-2"
            role="radiogroup"
            aria-label={currentStep.q}
          >
            {BOOKING_FOCUS_OPTIONS.map((opt) => {
              const checked = values.mainInterest === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  data-testid={`focus-option-${opt.id}`}
                  onClick={(e) => {
                    onChange({ mainInterest: opt.id });
                    onSelectInterest(opt.id, e.currentTarget);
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
                      {opt.title}
                    </b>
                    <span className="block text-[12.5px] text-[#6B6B6B] leading-snug">
                      {opt.desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Step 2 / 3 / 4: Single Clean Input Field */}
        {(stepIdx === 1 || stepIdx === 2 || stepIdx === 3) && (
          <div>
            <input
              ref={inputRef}
              id={`kavach-step-input-${currentStep.key}`}
              data-testid={`step-input-${currentStep.key}`}
              type={stepIdx === 2 ? 'email' : 'text'}
              placeholder={
                stepIdx === 1
                  ? 'Jane Doe'
                  : stepIdx === 2
                  ? 'jane@company.com'
                  : 'Hyperion Future Tech'
              }
              autoComplete={
                stepIdx === 1 ? 'name' : stepIdx === 2 ? 'email' : 'organization'
              }
              value={
                stepIdx === 1
                  ? values.name
                  : stepIdx === 2
                  ? values.email
                  : values.company
              }
              onFocus={() =>
                onFocusField(
                  stepIdx === 1 ? 'name' : stepIdx === 2 ? 'email' : 'company',
                  inputRef.current
                )
              }
              onChange={(e) => {
                setValidationErr(null);
                const val = e.target.value;
                if (stepIdx === 1) onChange({ name: val });
                else if (stepIdx === 2) onChange({ email: val });
                else onChange({ company: val });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleNext();
                }
              }}
              aria-label={currentStep.q}
              className="w-full font-inherit text-[15px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl px-3.5 py-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111]"
            />
            <p
              ref={errorBoxRef as React.RefObject<HTMLParagraphElement>}
              role="alert"
              data-testid="booking-error-alert"
              className="text-[#D33A2C] text-[13px] mt-2 mx-0.5 min-h-[18px]"
            >
              {activeError || ''}
            </p>
          </div>
        )}

        {/* Step 5: Optional Prep Notes + Topic Chips */}
        {stepIdx === 4 && (
          <div>
            <textarea
              ref={areaRef}
              id="kavach-step-input-notes"
              data-testid="step-input-notes"
              placeholder={STEP_META[4].ph}
              value={values.notes}
              onFocus={() => onFocusField('notes', areaRef.current)}
              onChange={(e) => onChange({ notes: e.target.value })}
              aria-label={currentStep.q}
              className="w-full min-h-[115px] font-inherit text-[14.5px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl p-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111] resize-y"
            />
            <div className="flex flex-wrap gap-2 mt-2.5">
              {TOPIC_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    const cur = values.notes;
                    const sep = cur && !/\s$/.test(cur) ? ', ' : '';
                    onChange({ notes: `${cur}${sep}${chip}` });
                    areaRef.current?.focus();
                  }}
                  className="text-[12.5px] font-medium text-[#111111] bg-[#FAFAFA] border border-[#D4D4D4] hover:border-[#111111] hover:bg-[#F2F2F2] rounded-full px-3 py-1 cursor-pointer transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step Navigation Row */}
        <div className="flex items-center gap-2.5 mt-auto pt-5">
          <button
            type="button"
            onClick={handleBack}
            disabled={loading}
            className="font-semibold text-[14px] text-[#111111] bg-transparent border border-[#E3E3E3] hover:border-[#111111] rounded-xl px-4 py-3 cursor-pointer disabled:opacity-50"
          >
            Back
          </button>

          {stepIdx === 4 && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onChange({ notes: '' });
                onSubmitBooking({ notes: '' });
              }}
              className="bg-transparent border-0 text-[#6B6B6B] hover:text-[#111111] text-[14px] font-medium px-2 cursor-pointer disabled:opacity-50"
            >
              Skip
            </button>
          )}

          <button
            type="button"
            data-testid={stepIdx === 4 ? 'booking-submit-btn' : 'step-next-btn'}
            disabled={loading}
            onClick={handleNext}
            className="flex-1 font-semibold text-[14.5px] bg-[#111111] hover:opacity-90 text-white border border-[#111111] rounded-xl px-5 py-3 cursor-pointer transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading
              ? 'Booking with Cal.com…'
              : stepIdx === 4
              ? 'Book demo'
              : 'Continue'}
          </button>
        </div>
      </div>

      {/* Clean monochrome Cal.com footer inside panel */}
      <div className="flex items-center justify-between pt-3 mt-2 border-t border-[#EFEFEF] text-[12px] text-[#6B6B6B]">
        <span>Kavach Security</span>
        <span>Synced with Cal.com</span>
      </div>
    </div>
  );
};
