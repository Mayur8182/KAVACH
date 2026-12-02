'use client';

/**
 * /contact — Kavach Unified Contact & Demo Walkthrough Experience
 *
 * Matches the split two-column layout & one-by-one step flow of /login and Book Demo:
 * - Left white sidebar: KavachLogo, circular HD founder portrait, "Live product walkthrough",
 *   mode switcher (Send a Message | Book 15-Min Walkthrough), and a single cursor-tracking mascot.
 * - Right workspace (#F7F5F0 during scheduling/questions -> pure #FFFFFF on completion):
 *   - Demo mode: Live Cal.com availability (BookingCalendar + BookingTimeSlots),
 *     5-step inline BookingDetailsForm, confetti celebration + popup notice.
 *   - Message mode: 5-step one-by-one question wizard wired to real POST /api/v1/contact,
 *     confetti celebration + popup notice + SLA summary.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Globe,
  List as ListIcon,
  Loader2,
  Mail,
  MessageSquare,
  Sparkles,
  Video,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { SearchModal } from '@/components/common/SearchModal';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import { KavachLogo } from '@/components/common/KavachLogo';
import { CelebrationOverlay, FloatingSuccessPopup } from '@/components/common/CelebrationOverlay';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { MascotProvider, useMascotController } from '@/components/mascot';
import {
  BOOKING_FOCUS_OPTIONS,
  BookingCalendar,
  BookingConfirmation,
  BookingDetailsForm,
  BookingMascot,
  BookingStepMotion,
  BookingTimeSlots,
  type BookingDetailsFormValues,
  type CalSlotItem,
  type ConfirmedBookingData,
} from '@/components/booking';

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'UTC',
];

const CONTACT_TOPIC_OPTIONS = [
  {
    id: 'Container & Code Security',
    title: 'Container & Code Security',
    desc: 'SAST, SCA reachability, secrets & supply chain defense',
  },
  {
    id: 'AI Agent Governance & MCP',
    title: 'AI Agent Governance & MCP',
    desc: 'Zero-trust policy checks, OAuth & audit trails for MCP tools',
  },
  {
    id: 'Enterprise Pricing & POC',
    title: 'Enterprise Pricing & POC',
    desc: 'Custom deployment, VPC hosting, and volume licensing',
  },
  {
    id: 'Partnerships & Careers',
    title: 'Partnerships & Careers',
    desc: 'Technology alliances, integrations, or joining Kavach',
  },
  {
    id: 'General Inquiry',
    title: 'General Engineering Inquiry',
    desc: 'Architecture questions, security compliance, or support',
  },
];

const CONTACT_STEPS = [
  {
    key: 'topic',
    q: 'What would you like to discuss?',
    h: 'Pick the closest topic so it routes directly to the right engineer.',
    req: false,
  },
  {
    key: 'name',
    q: 'What’s your full name?',
    h: '',
    req: true,
  },
  {
    key: 'email',
    q: 'What’s your work email?',
    h: 'We’ll send our engineering response here.',
    req: true,
  },
  {
    key: 'org',
    q: 'Which company are you with?',
    h: 'Optional. Skip if emailing individually, or add an optional phone number.',
    req: false,
  },
  {
    key: 'message',
    q: 'How can Kavach help your team?',
    h: 'Share your codebase, compliance timeline, or deployment details (min 10 chars).',
    req: true,
  },
];

const MESSAGE_CHIPS = [
  'Enterprise POC',
  'MCP gateway audit',
  'GitHub & CI/CD integration',
  'SOC 2 readiness',
];

const CELEBRATION_SPARKS = [
  { x: -40, y: -24, delay: 0.02, color: '#10B981' },
  { x: 42, y: -20, delay: 0.05, color: '#F59E0B' },
  { x: -30, y: 26, delay: 0.08, color: '#111111' },
  { x: 36, y: 24, delay: 0.1, color: '#EA580C' },
  { x: 0, y: -40, delay: 0.04, color: '#10B981' },
];

function getHourMinutesInTz(iso: string, tz: string): number | null {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(dt);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 'NaN');
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return (h % 24) * 60 + m;
  } catch {
    return null;
  }
}

function isMutualSlot(slot: CalSlotItem, visitorTz: string): boolean {
  if (!slot.available || slot.booked) return false;
  if (slot.iso) {
    const visitorMins = getHourMinutesInTz(slot.iso, visitorTz);
    const hostMins = getHourMinutesInTz(slot.iso, 'Asia/Kolkata');
    if (visitorMins !== null && hostMins !== null) {
      return (
        visitorMins >= 9 * 60 &&
        visitorMins <= 18 * 60 &&
        hostMins >= 10 * 60 + 30 &&
        hostMins <= 17 * 60 + 30
      );
    }
  }
  const raw = slot.time_24h || slot.time || '';
  const match = /^(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i.exec(raw.trim());
  if (!match) return true;
  let hr = Number(match[1]);
  const mn = Number(match[2]);
  const mer = (match[3] || '').toLowerCase();
  if (mer === 'pm' && hr < 12) hr += 12;
  if (mer === 'am' && hr === 12) hr = 0;
  const totalMins = hr * 60 + mn;
  return totalMins >= 10 * 60 + 30 && totalMins <= 17 * 60 + 30;
}

function ContactWorkspace() {
  const prefersReducedMotion = useReducedMotion();
  const { dispatch } = useMascotController();

  const [searchOpen, setSearchOpen] = useState(false);
  const [activeMode, setActiveMode] = useState<'demo' | 'message'>('demo');

  // ── DEMO WALKTHROUGH STATE (REAL CAL.COM AVAILABILITY) ──
  const [demoStep, setDemoStep] = useState<'picker' | 'details' | 'confirmation'>('picker');
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [mutualOnly, setMutualOnly] = useState<boolean>(false);
  const [is24Hour, setIs24Hour] = useState<boolean>(false);
  const [timezone, setTimezone] = useState<string>('Asia/Kolkata');
  const [tzOpen, setTzOpen] = useState<boolean>(false);
  const tzDropdownRef = useRef<HTMLDivElement | null>(null);

  const [currentMonth, setCurrentMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [availableDaysMap, setAvailableDaysMap] = useState<Record<string, CalSlotItem[]>>({});
  const [availLoading, setAvailLoading] = useState<boolean>(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [daySlots, setDaySlots] = useState<CalSlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

  const [demoFormValues, setDemoFormValues] = useState<BookingDetailsFormValues>({
    name: '',
    email: '',
    company: '',
    mainInterest: 'mcp-security',
    notes: '',
  });
  const [demoSubmitLoading, setDemoSubmitLoading] = useState<boolean>(false);
  const [demoSubmitError, setDemoSubmitError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<ConfirmedBookingData | null>(null);
  const demoSubmittingLock = useRef(false);

  const prevMonthBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextMonthBtnRef = useRef<HTMLButtonElement | null>(null);
  const demoErrorRef = useRef<HTMLDivElement | null>(null);
  const demoConfirmRef = useRef<HTMLDivElement | null>(null);

  // ── SEND A MESSAGE ONE-BY-ONE STEP WIZARD STATE ──
  const [msgStepIdx, setMsgStepIdx] = useState<number>(0);
  const [msgTopic, setMsgTopic] = useState<string>(CONTACT_TOPIC_OPTIONS[1].id);
  const [msgName, setMsgName] = useState<string>('');
  const [msgEmail, setMsgEmail] = useState<string>('');
  const [msgCompany, setMsgCompany] = useState<string>('');
  const [msgPhone, setMsgPhone] = useState<string>('');
  const [msgContent, setMsgContent] = useState<string>('');
  const [msgLoading, setMsgLoading] = useState<boolean>(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [msgSuccessPopup, setMsgSuccessPopup] = useState<boolean>(true);
  const [msgSuccess, setMsgSuccess] = useState<{
    inquiry_id: string;
    sla: string;
    message: string;
  } | null>(null);

  const msgInputRef = useRef<HTMLInputElement | null>(null);
  const msgAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const msgAdvanceRef = useRef<number | null>(null);
  const msgSubmittingLock = useRef(false);

  // Respect ?mode=message or ?mode=demo URL parameter safely
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const modeParam = (params.get('mode') || '').toLowerCase();
    if (modeParam === 'message' || modeParam === 'demo') {
      setActiveMode(modeParam);
    }
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        setTimezone(detected === 'Asia/Calcutta' ? 'Asia/Kolkata' : detected);
      }
    } catch {
      // keep Asia/Kolkata
    }
    return () => {
      if (msgAdvanceRef.current !== null) {
        window.clearTimeout(msgAdvanceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (tzOpen && tzDropdownRef.current && !tzDropdownRef.current.contains(e.target as Node)) {
        setTzOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tzOpen) setTzOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [tzOpen]);

  // Autofocus message step inputs on step transitions
  useEffect(() => {
    if (activeMode !== 'message' || msgSuccess) return;
    const t = window.setTimeout(() => {
      if (msgStepIdx >= 1 && msgStepIdx <= 3) msgInputRef.current?.focus();
      if (msgStepIdx === 4) msgAreaRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [activeMode, msgStepIdx, msgSuccess]);

  const effectiveDaysMap = useMemo(() => {
    if (!mutualOnly) return availableDaysMap;
    const filtered: Record<string, CalSlotItem[]> = {};
    for (const [dk, list] of Object.entries(availableDaysMap)) {
      const next = (list || []).filter((s) => isMutualSlot(s, timezone));
      if (next.length > 0) filtered[dk] = next;
    }
    return filtered;
  }, [availableDaysMap, mutualOnly, timezone]);

  const effectiveDaySlots = useMemo(() => {
    const base = selectedDateKey ? (effectiveDaysMap[selectedDateKey] ?? daySlots) : daySlots;
    if (!mutualOnly) return base;
    return (base || []).filter((s) => isMutualSlot(s, timezone));
  }, [effectiveDaysMap, selectedDateKey, daySlots, mutualOnly, timezone]);

  const fetchMonthAvailability = useCallback(async () => {
    setAvailLoading(true);
    setAvailError(null);
    dispatch({ type: 'AVAILABILITY_LOADING' });

    try {
      const res = await api.sales.getMonthAvailability(
        currentMonth.year,
        currentMonth.month + 1,
        timezone
      );
      const days = res?.days || {};
      setAvailableDaysMap(days);

      const availableKeys = Object.keys(days)
        .filter((dk) => (days[dk] || []).some((s) => s.available && !s.booked))
        .sort();

      setSelectedDateKey((prev) => {
        if (prev && availableKeys.includes(prev)) {
          setDaySlots(days[prev] || []);
          return prev;
        }
        const first = availableKeys[0] || null;
        setDaySlots(first ? days[first] || [] : []);
        return first;
      });
      dispatch({ type: 'AVAILABILITY_LOADED', availableDaysCount: availableKeys.length });
    } catch (err: any) {
      const msg =
        err?.message ||
        'Cal.com scheduling availability could not be retrieved right now.';
      setAvailableDaysMap({});
      setDaySlots([]);
      setAvailError(msg);
      dispatch({ type: 'AVAILABILITY_FAILED', reason: msg });
    } finally {
      setAvailLoading(false);
    }
  }, [currentMonth.year, currentMonth.month, timezone, dispatch]);

  useEffect(() => {
    if (activeMode !== 'demo') return;
    void fetchMonthAvailability();
  }, [activeMode, fetchMonthAvailability]);

  const handleSelectDate = async (dateKey: string, btnEl: HTMLButtonElement | null) => {
    setSelectedDateKey(dateKey);
    setSelectedSlot(null);
    dispatch({ type: 'DATE_SELECTED', dateLabel: dateKey, element: btnEl });

    if (availableDaysMap[dateKey]) {
      setDaySlots(availableDaysMap[dateKey]);
    }
    try {
      const res = await api.sales.getAvailability(dateKey, undefined, timezone);
      if (Array.isArray(res?.slots)) {
        setDaySlots(res.slots);
        setAvailableDaysMap((prev) => ({ ...prev, [dateKey]: res.slots }));
      }
    } catch {
      // retain real month-level slots if per-day refresh is transient
    }
  };

  const handleSelectSlot = (dateKey: string, slotLabel: string, btnEl: HTMLButtonElement | null) => {
    setSelectedDateKey(dateKey);
    setSelectedSlot(slotLabel);
    setDemoSubmitError(null);
    setDemoStep('details');
    dispatch({ type: 'TIME_SLOT_SELECTED', slot: slotLabel, element: btnEl });
  };

  const handleSubmitBooking = async (overrideValues?: Partial<BookingDetailsFormValues>) => {
    if (demoSubmittingLock.current || demoSubmitLoading) return;
    const merged = { ...demoFormValues, ...(overrideValues || {}) };
    const cleanName = merged.name.trim();
    const cleanEmail = merged.email.trim();
    const cleanCompany = merged.company.trim();

    if (!cleanName || !cleanEmail || !cleanCompany || !selectedDateKey || !selectedSlot) {
      setDemoSubmitError('Please complete all required fields to reserve your slot.');
      return;
    }

    demoSubmittingLock.current = true;
    setDemoSubmitLoading(true);
    setDemoSubmitError(null);
    dispatch({ type: 'BOOKING_SUBMITTED' });

    const interestSpec =
      BOOKING_FOCUS_OPTIONS.find((o) => o.id === merged.mainInterest) ||
      BOOKING_FOCUS_OPTIONS[3];

    try {
      const res = await api.sales.bookDemo({
        name: cleanName,
        email: cleanEmail,
        company: cleanCompany,
        preferred_date: selectedDateKey,
        preferred_time_slot: selectedSlot,
        timezone,
        primary_focus: interestSpec.backendValue,
        assigned_expert: 'Mayur Bharvad',
        notes: merged.notes.trim() || undefined,
      });

      setConfirmedBooking({
        booking_id: res?.booking_id,
        cal_booking_uid: res?.cal_booking_uid,
        meeting_url: res?.meeting_url,
        preferred_date: selectedDateKey,
        preferred_time_slot: selectedSlot,
        timezone,
        primary_focus: interestSpec.backendValue,
        attendee_name: cleanName,
        attendee_email: cleanEmail,
        company: cleanCompany,
        notes: merged.notes.trim(),
      });
      setDemoStep('confirmation');
      dispatch({
        type: 'BOOKING_CONFIRMED',
        preferredDate: selectedDateKey,
        preferredTimeSlot: selectedSlot,
        timezone,
        element: demoConfirmRef.current,
      });
      toast.success('Meeting booked!', {
        description: `Calendar invite emailed to ${cleanEmail} for ${selectedDateKey} at ${selectedSlot}.`,
      });
    } catch (err: any) {
      const msg =
        err?.message ||
        'We could not finalize that booking slot right now. Please select another slot or try again.';
      setDemoSubmitError(msg);
      dispatch({ type: 'BOOKING_FAILED', reason: msg, element: demoErrorRef.current });
      toast.error('Booking failed', { description: msg });
    } finally {
      demoSubmittingLock.current = false;
      setDemoSubmitLoading(false);
    }
  };

  // ── CONTACT MESSAGE WIZARD SUBMISSION ──
  const handleSendMessage = async () => {
    if (msgSubmittingLock.current || msgLoading) return;
    const cleanName = msgName.trim();
    const cleanEmail = msgEmail.trim();
    const cleanMessage = msgContent.trim();

    if (!cleanName) {
      setMsgError('Please tell us your full name.');
      setMsgStepIdx(1);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setMsgError('Enter a valid work email address.');
      setMsgStepIdx(2);
      return;
    }
    if (cleanMessage.length < 10) {
      setMsgError('Please share at least 10 characters so our team can assist effectively.');
      setMsgStepIdx(4);
      return;
    }

    msgSubmittingLock.current = true;
    setMsgLoading(true);
    setMsgError(null);

    try {
      const res = await api.contact.submit({
        name: cleanName,
        email: cleanEmail,
        company: msgCompany.trim() || undefined,
        phone: msgPhone.trim() || undefined,
        inquiry_type: msgTopic,
        subject: `[${msgTopic}] Contact from ${msgCompany.trim() || cleanName}`,
        message: cleanMessage,
      });

      const inqId = res?.inquiry_id;
      const sla = res?.estimated_response_sla || '24 business hours';
      if (!inqId) {
        throw new Error('No inquiry confirmation was returned from the server.');
      }

      setMsgSuccess({
        inquiry_id: inqId,
        sla,
        message: res?.message || 'Your message was persisted to our security inquiry ledger.',
      });
      setMsgSuccessPopup(true);
      toast.success('Message delivered!', {
        description: `Reference ID: ${inqId}. Estimated response SLA: ${sla}.`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Failed to submit contact inquiry. Please check your connection.';
      setMsgError(msg);
      toast.error('Submission failed', { description: msg });
    } finally {
      msgSubmittingLock.current = false;
      setMsgLoading(false);
    }
  };

  const handleMsgNext = () => {
    setMsgError(null);
    if (msgStepIdx === 1 && !msgName.trim()) {
      setMsgError('Please enter your name.');
      msgInputRef.current?.focus();
      return;
    }
    if (msgStepIdx === 2 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msgEmail.trim())) {
      setMsgError('Enter a valid work email address (e.g. jane@company.com).');
      msgInputRef.current?.focus();
      return;
    }
    if (msgStepIdx === 4) {
      void handleSendMessage();
      return;
    }
    setMsgStepIdx((prev) => Math.min(CONTACT_STEPS.length - 1, prev + 1));
  };

  const handleMsgBack = () => {
    setMsgError(null);
    if (msgStepIdx > 0) {
      setMsgStepIdx((prev) => prev - 1);
    }
  };

  const isSuccessScreen =
    (activeMode === 'demo' && demoStep === 'confirmation' && confirmedBooking !== null) ||
    (activeMode === 'message' && msgSuccess !== null);

  const rightPanelColor =
    (activeMode === 'demo' && demoStep !== 'picker') || isSuccessScreen ? '#FFFFFF' : '#F7F5F0';
  const activeContactStep = CONTACT_STEPS[msgStepIdx] || CONTACT_STEPS[0];

  const mascotHintText =
    activeMode === 'demo'
      ? "Let's find a time that works for you."
      : msgSuccess
      ? 'Message logged! Engineering will reply shortly.'
      : msgStepIdx === 0
      ? 'Pick what you want to discuss.'
      : msgStepIdx === 1
      ? 'Nice to meet you!'
      : msgStepIdx === 2
      ? 'Where should engineering send a reply?'
      : msgStepIdx === 3
      ? 'Optional — skip anytime if not needed.'
      : 'Tell us how Kavach can help.';

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#111111] flex flex-col font-sans antialiased">
      <SecuLayerHeader onOpenSearch={() => setSearchOpen(true)} />

      <main className="flex-1 px-4 py-8 sm:px-6 lg:py-12">
        <div
          data-testid="contact-split-shell"
          className="w-full max-w-[1220px] mx-auto rounded-[24px] bg-white border border-[#E6E6E4] shadow-[0_24px_60px_-15px_rgba(17,17,17,0.12)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[760px]"
        >
          {/* ============================================================== */}
          {/* LEFT COLUMN — White Founder & Identity Panel matching Demo UI */}
          {/* ============================================================== */}
          <aside className="lg:col-span-4 bg-white border-b lg:border-b-0 lg:border-r border-[#EAEAEA] px-6 py-7 sm:px-8 sm:py-9 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#111111]">
                <KavachLogo size={24} />
              </div>
              <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#737373]">
                Contact
              </span>
            </div>

            <div className="my-auto py-5 space-y-5">
              {/* Circular HD Founder Portrait matching Booking Modal */}
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-start xl:items-center gap-4">
                <img
                  src="/images/founder.jpg"
                  alt="Mayur Bharvad — Founder, Kavach Security"
                  data-testid="contact-founder-photo"
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover object-center ring-4 ring-[#F7F5F0] border border-[#E5E2DC] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.22)] shrink-0"
                />
                <div>
                  <div className="text-[18px] font-bold text-[#111111] tracking-[-0.015em] leading-snug">
                    Mayur Bharvad
                  </div>
                  <div className="text-[13.5px] text-[#6B6B6B] leading-snug mt-0.5">
                    Founder, Kavach Security
                  </div>
                  <div className="text-[12px] text-[#737373] mt-2">
                    Live product walkthrough
                  </div>
                </div>
              </div>

              <div>
                <h1 className="text-[24px] sm:text-[26px] font-extrabold text-[#111111] tracking-[-0.025em] leading-[1.18] m-0">
                  {activeMode === 'demo' ? 'Kavach Intro Call' : 'Talk to Kavach'}
                </h1>

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#111111]">
                    <Clock className="w-3.5 h-3.5 text-[#525252]" />
                    <span>{activeMode === 'demo' ? '15 minutes' : '24h SLA'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#6B6B6B]">
                    {activeMode === 'demo' ? (
                      <>
                        <Video className="w-3.5 h-3.5 text-[#525252]" />
                        <span>Google Meet</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-3.5 h-3.5 text-[#525252]" />
                        <span>Engineering Triage</span>
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* Channel Mode Switcher */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  data-testid="contact-mode-demo"
                  onClick={() => setActiveMode('demo')}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-[13.5px] font-semibold transition-all cursor-pointer ${
                    activeMode === 'demo'
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#111111] border-[#E3E3E3] hover:border-[#111111]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 shrink-0" />
                    <span>Book 15-min Walkthrough</span>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="contact-mode-message"
                  onClick={() => {
                    dispatch({ type: 'CALENDAR_CLOSED' });
                    setActiveMode('message');
                  }}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-[13.5px] font-semibold transition-all cursor-pointer ${
                    activeMode === 'message'
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#111111] border-[#E3E3E3] hover:border-[#111111]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span>Send a Message</span>
                  </span>
                </button>
              </div>

              {/* ONLY ONE Mascot per screen */}
              <div>
                <BookingMascot
                  size="sm"
                  testId="contact-kavach-mascot"
                  restingLabel={mascotHintText}
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[#F0EEE9] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#737373]">
              <span>
                {activeMode === 'demo'
                  ? 'Live Cal.com availability · Instant invite'
                  : 'PostgreSQL Verified · Direct response'}
              </span>
              <a
                href="mailto:support@kavachsecurity.me"
                className="font-medium text-[#111111] hover:underline"
              >
                support@kavachsecurity.me
              </a>
            </div>
          </aside>

          {/* ============================================================== */}
          {/* RIGHT COLUMN — #F7F5F0 Warm Stone Canvas (#FFFFFF on Confirm) */}
          {/* ============================================================== */}
          <div
            data-testid="contact-right-panel"
            style={{ backgroundColor: rightPanelColor }}
            className="lg:col-span-8 px-5 py-6 sm:px-10 sm:py-9 flex flex-col justify-start sm:justify-center transition-colors duration-300"
          >
            <div className="w-full max-w-[820px] mx-auto">
              {activeMode === 'demo' ? (
                <>
                  {/* Top Bar: Monochrome Timezone Picker + Show Mutual Availability + Calendar/List Switch */}
                  <div className="bg-white rounded-2xl border border-[#E3E3E3] px-4 py-2.5 mb-5 shadow-[0_1px_3px_rgba(17,17,17,0.04)] flex flex-wrap items-center justify-between gap-3">
                    <div ref={tzDropdownRef} className="relative min-w-0">
                      <button
                        type="button"
                        data-testid="contact-timezone-select"
                        aria-haspopup="listbox"
                        aria-expanded={tzOpen}
                        aria-label="Select timezone"
                        onClick={() => setTzOpen((prev) => !prev)}
                        className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#111111] bg-transparent border border-transparent hover:bg-[#F4F4F5] focus:outline-none rounded-lg px-2 py-1.5 cursor-pointer transition-colors"
                      >
                        <Globe className="w-4 h-4 text-[#525252] shrink-0" />
                        <span>{timezone}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#525252] transition-transform duration-150 ${
                            tzOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {tzOpen && (
                        <div
                          role="listbox"
                          aria-label="Available timezones"
                          className="absolute left-0 top-full mt-1.5 w-[220px] rounded-xl bg-white border border-[#E3E3E3] shadow-[0_14px_34px_-10px_rgba(17,17,17,0.18)] p-1.5 z-50"
                        >
                          {TIMEZONE_OPTIONS.map((tz) => {
                            const active = tz === timezone;
                            return (
                              <button
                                key={tz}
                                type="button"
                                role="option"
                                aria-selected={active}
                                onClick={() => {
                                  setTimezone(tz);
                                  setTzOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] text-left cursor-pointer border-0 transition-colors ${
                                  active
                                    ? 'bg-[#111111] text-white font-semibold'
                                    : 'bg-white text-[#111111] font-medium hover:bg-[#F4F4F5]'
                                }`}
                              >
                                <span>{tz}</span>
                                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {demoStep === 'picker' && (
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={mutualOnly}
                          data-testid="contact-mutual-toggle"
                          onClick={() => setMutualOnly((prev) => !prev)}
                          className="inline-flex items-center gap-2 bg-transparent border-0 p-1 rounded-lg cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
                              mutualOnly ? 'bg-[#111111]' : 'bg-[#E5E7EB]'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transform transition-transform duration-200 mt-0.5 ${
                                mutualOnly ? 'translate-x-4.5 ml-0.5' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                          <span className="text-[12.5px] font-medium text-[#111111] whitespace-nowrap">
                            Show mutual availability
                          </span>
                        </button>

                        <div
                          role="group"
                          aria-label="Availability view mode"
                          className="inline-flex items-center border border-[#E3E3E3] rounded-xl p-0.5 bg-[#F4F5F7]"
                        >
                          <button
                            type="button"
                            aria-label="Calendar grid view"
                            aria-pressed={viewMode === 'calendar'}
                            onClick={() => setViewMode('calendar')}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              viewMode === 'calendar'
                                ? 'bg-[#111111] text-white shadow-xs'
                                : 'text-[#6B6B6B] hover:text-[#111111]'
                            }`}
                          >
                            <CalendarIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="List view"
                            aria-pressed={viewMode === 'list'}
                            onClick={() => setViewMode('list')}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              viewMode === 'list'
                                ? 'bg-[#111111] text-white shadow-xs'
                                : 'text-[#6B6B6B] hover:text-[#111111]'
                            }`}
                          >
                            <ListIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {demoStep === 'picker' && mutualOnly && (
                    <div
                      data-testid="contact-mutual-banner"
                      className="mb-4 px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="text-[#111111] font-medium">
                        Mutual core window active (10:30–17:30 IST ∩ {timezone} 09:00–18:00) ·{' '}
                        <strong>{effectiveDaySlots.length}</strong>{' '}
                        {effectiveDaySlots.length === 1 ? 'slot' : 'slots'} match on{' '}
                        {selectedDateKey || 'selected date'}
                      </span>
                      {effectiveDaySlots.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setMutualOnly(false)}
                          className="text-[12px] font-semibold text-[#111111] underline bg-transparent border-0 cursor-pointer p-0"
                        >
                          Show all hours
                        </button>
                      )}
                    </div>
                  )}

                  <BookingStepMotion stepKey={`contact-demo-${demoStep}-${viewMode}`}>
                    {demoStep === 'picker' && viewMode === 'calendar' && (
                      <div className="grid grid-cols-1 md:grid-cols-[1.25fr_0.9fr] gap-4 items-stretch">
                        <BookingCalendar
                          year={currentMonth.year}
                          month={currentMonth.month}
                          selectedDateKey={selectedDateKey}
                          availableDaysMap={effectiveDaysMap}
                          loading={availLoading}
                          error={availError}
                          onRetry={() => void fetchMonthAvailability()}
                          prevBtnRef={prevMonthBtnRef}
                          nextBtnRef={nextMonthBtnRef}
                          onPrevMonth={(btn) => {
                            setCurrentMonth((prev) =>
                              prev.month === 0
                                ? { year: prev.year - 1, month: 11 }
                                : { year: prev.year, month: prev.month - 1 }
                            );
                            dispatch({ type: 'MONTH_CHANGED', direction: 'prev', element: btn });
                          }}
                          onNextMonth={(btn) => {
                            setCurrentMonth((prev) =>
                              prev.month === 11
                                ? { year: prev.year + 1, month: 0 }
                                : { year: prev.year, month: prev.month + 1 }
                            );
                            dispatch({ type: 'MONTH_CHANGED', direction: 'next', element: btn });
                          }}
                          onSelectDate={(dk, btn) => void handleSelectDate(dk, btn)}
                        />

                        <BookingTimeSlots
                          viewMode="calendar"
                          selectedDateKey={selectedDateKey}
                          availableDaysMap={effectiveDaysMap}
                          slots={effectiveDaySlots}
                          selectedSlot={selectedSlot}
                          is24Hour={is24Hour}
                          loading={availLoading}
                          onToggle24Hour={setIs24Hour}
                          onSelectSlot={handleSelectSlot}
                        />
                      </div>
                    )}

                    {demoStep === 'picker' && viewMode === 'list' && (
                      <BookingTimeSlots
                        viewMode="list"
                        selectedDateKey={selectedDateKey}
                        availableDaysMap={effectiveDaysMap}
                        slots={effectiveDaySlots}
                        selectedSlot={selectedSlot}
                        is24Hour={is24Hour}
                        loading={availLoading}
                        onToggle24Hour={setIs24Hour}
                        onSelectSlot={handleSelectSlot}
                      />
                    )}

                    {demoStep === 'details' && selectedDateKey && selectedSlot && (
                      <BookingDetailsForm
                        values={demoFormValues}
                        selectedDateKey={selectedDateKey}
                        selectedSlot={selectedSlot}
                        timezone={timezone}
                        loading={demoSubmitLoading}
                        error={demoSubmitError}
                        errorBoxRef={demoErrorRef}
                        onChange={(patch) => {
                          setDemoFormValues((prev) => ({ ...prev, ...patch }));
                          if (demoSubmitError) setDemoSubmitError(null);
                        }}
                        onFocusField={(field, el) =>
                          dispatch({ type: 'FORM_FIELD_FOCUSED', field, element: el })
                        }
                        onSelectInterest={(prodId, el) => {
                          if (prodId === 'mcp-security') {
                            dispatch({ type: 'MCP_SECURITY_SELECTED', element: el });
                          } else {
                            dispatch({ type: 'PRODUCT_SELECTED', productId: prodId, element: el });
                          }
                        }}
                        onBackToCalendar={() => {
                          setDemoSubmitError(null);
                          setDemoStep('picker');
                        }}
                        onSubmitBooking={(ov) => void handleSubmitBooking(ov)}
                      />
                    )}

                    {demoStep === 'confirmation' && confirmedBooking && (
                      <BookingConfirmation
                        booking={confirmedBooking}
                        confirmCardRef={demoConfirmRef}
                        onEditAnswers={() => setDemoStep('details')}
                        onClose={() => {
                          setConfirmedBooking(null);
                          setSelectedSlot(null);
                          setDemoStep('picker');
                          dispatch({ type: 'CALENDAR_CLOSED' });
                        }}
                      />
                    )}
                  </BookingStepMotion>
                </>
              ) : (
                /* SEND A MESSAGE ONE-BY-ONE STEP WIZARD & CELEBRATION */
                <BookingStepMotion stepKey={`contact-msg-${msgSuccess ? 'done' : msgStepIdx}`}>
                  {msgSuccess ? (
                    <div
                      data-testid="contact-message-confirmation"
                      className="relative px-2 py-4 sm:px-6 sm:py-6 flex flex-col overflow-hidden"
                    >
                      <CelebrationOverlay active={true} testId="contact-celebration-confetti" />
                      <FloatingSuccessPopup
                        open={msgSuccessPopup}
                        testId="contact-success-popup"
                        title="Message delivered!"
                        description={`Reference ${msgSuccess.inquiry_id} · SLA: ${msgSuccess.sla}`}
                        onDismiss={() => setMsgSuccessPopup(false)}
                      />

                      {/* Progress Complete */}
                      <div aria-hidden="true" className="relative z-10 flex gap-1.5 mb-5">
                        {CONTACT_STEPS.map((s) => (
                          <span key={s.key} className="flex-1 h-[3px] rounded-full bg-[#111111]" />
                        ))}
                      </div>

                      <div className="relative z-10 inline-flex items-center gap-2 text-emerald-700 text-[12.5px] font-semibold tracking-tight mb-2">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Confirmed · Logged in audit ledger</span>
                      </div>

                      <div className="relative z-10 flex items-start gap-4 mb-5">
                        <div className="relative w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 grid place-items-center shrink-0">
                          {!prefersReducedMotion &&
                            CELEBRATION_SPARKS.map((sp, i) => (
                              <motion.span
                                key={i}
                                aria-hidden="true"
                                initial={{ opacity: 0, x: 0, y: 0, scale: 0 }}
                                animate={{
                                  opacity: [0, 1, 0],
                                  x: sp.x,
                                  y: sp.y,
                                  scale: [0, 1.25, 0],
                                }}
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
                            <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                          </motion.div>
                        </div>
                        <div>
                          <h2 className="text-[24px] font-bold tracking-[-0.02em] text-[#111111] leading-snug m-0">
                            Thanks, {msgName}.
                          </h2>
                          <p className="text-[14px] text-[#6B6B6B] leading-[1.45] mt-1 mb-0">
                            Our team has received your inquiry regarding{' '}
                            <strong className="text-[#111111] font-semibold">{msgTopic}</strong> and
                            will respond to{' '}
                            <strong className="text-[#111111] font-semibold">{msgEmail}</strong>.
                          </p>
                        </div>
                      </div>

                      <dl className="relative z-10 border border-[#E3E3E3] bg-white rounded-xl overflow-hidden text-[13.5px] mb-6">
                        <div className="grid grid-cols-[120px_1fr] gap-2.5 px-4 py-2.5 border-b border-[#F2F2F2]">
                          <dt className="text-[#6B6B6B]">Reference ID</dt>
                          <dd className="m-0 font-mono text-[12.5px] font-semibold text-[#111111] break-all">
                            {msgSuccess.inquiry_id}
                          </dd>
                        </div>
                        <div className="grid grid-cols-[120px_1fr] gap-2.5 px-4 py-2.5 border-b border-[#F2F2F2]">
                          <dt className="text-[#6B6B6B]">Topic</dt>
                          <dd className="m-0 font-medium text-[#111111]">{msgTopic}</dd>
                        </div>
                        <div className="grid grid-cols-[120px_1fr] gap-2.5 px-4 py-2.5 border-b border-[#F2F2F2]">
                          <dt className="text-[#6B6B6B]">Email</dt>
                          <dd className="m-0 font-medium text-[#111111] break-all">{msgEmail}</dd>
                        </div>
                        {msgCompany && (
                          <div className="grid grid-cols-[120px_1fr] gap-2.5 px-4 py-2.5 border-b border-[#F2F2F2]">
                            <dt className="text-[#6B6B6B]">Company</dt>
                            <dd className="m-0 font-medium text-[#111111]">{msgCompany}</dd>
                          </div>
                        )}
                        <div className="grid grid-cols-[120px_1fr] gap-2.5 px-4 py-2.5">
                          <dt className="text-[#6B6B6B]">Estimated SLA</dt>
                          <dd className="m-0 font-medium text-emerald-700">{msgSuccess.sla}</dd>
                        </div>
                      </dl>

                      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setMsgSuccess(null);
                            setMsgContent('');
                            setMsgStepIdx(0);
                          }}
                          className="bg-transparent border-0 text-[13.5px] font-medium text-[#6B6B6B] hover:text-[#111111] cursor-pointer p-0"
                        >
                          Send another message
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveMode('demo')}
                          className="px-5 py-2.5 rounded-xl bg-[#111111] hover:opacity-90 text-white text-[14px] font-semibold cursor-pointer border-0 transition-opacity"
                        >
                          Book a 15-min call instead
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* ONE-BY-ONE 5-STEP CONTACT QUESTION WIZARD */
                    <div className="bg-white rounded-2xl border border-[#E3E3E3] p-5 sm:p-8 shadow-[0_1px_4px_rgba(17,17,17,0.04)] flex flex-col min-h-[540px]">
                      {/* Top Header */}
                      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#EFEFEF]">
                        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111111]">
                          <MessageSquare className="w-4 h-4 text-[#525252]" />
                          <span>Direct Engineering Inquiry</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveMode('demo')}
                          className="text-[12.5px] font-medium text-[#6B6B6B] hover:text-[#111111] bg-transparent border-0 cursor-pointer"
                        >
                          Prefer a live call? →
                        </button>
                      </div>

                      {/* 5-Segment Progress Bar */}
                      <div className="flex gap-1.5 pt-4 mb-5" aria-hidden="true">
                        {CONTACT_STEPS.map((s, idx) => (
                          <span
                            key={s.key}
                            className={`flex-1 h-[3px] rounded-full transition-colors ${
                              idx <= msgStepIdx ? 'bg-[#111111]' : 'bg-[#E3E3E3]'
                            }`}
                          />
                        ))}
                      </div>

                      <p className="text-[#6B6B6B] text-[13px] m-0 mb-1.5">
                        Question {msgStepIdx + 1} of {CONTACT_STEPS.length}
                      </p>

                      <h2 className="text-[22px] leading-[1.3] font-bold text-[#111111] tracking-[-0.015em] m-0 mb-1">
                        {activeContactStep.q}
                        {activeContactStep.req && (
                          <span className="text-[#D33A2C] ml-1" aria-label="required">
                            *
                          </span>
                        )}
                      </h2>

                      <p className="text-[#6B6B6B] text-[13.5px] m-0 mb-5 min-h-[20px]">
                        {activeContactStep.h}
                      </p>

                      {msgError && msgStepIdx !== 1 && msgStepIdx !== 2 && (
                        <div
                          role="alert"
                          data-testid="contact-error-alert"
                          className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#D33A2C] text-[13px] flex items-start gap-2"
                        >
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{msgError}</span>
                        </div>
                      )}

                      {/* STEP 1: Topic Cards */}
                      {msgStepIdx === 0 && (
                        <div className="grid gap-2" role="radiogroup" aria-label={activeContactStep.q}>
                          {CONTACT_TOPIC_OPTIONS.map((opt) => {
                            const checked = msgTopic === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="radio"
                                aria-checked={checked}
                                data-testid={`contact-topic-${opt.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                                onClick={() => {
                                  setMsgTopic(opt.id);
                                  setMsgError(null);
                                  if (msgAdvanceRef.current !== null) {
                                    window.clearTimeout(msgAdvanceRef.current);
                                  }
                                  msgAdvanceRef.current = window.setTimeout(() => {
                                    setMsgStepIdx(1);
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

                      {/* STEP 2 & 3: Name / Work Email */}
                      {(msgStepIdx === 1 || msgStepIdx === 2) && (
                        <div>
                          <input
                            ref={msgInputRef}
                            data-testid={`contact-input-${activeContactStep.key}`}
                            type={msgStepIdx === 2 ? 'email' : 'text'}
                            placeholder={msgStepIdx === 1 ? 'Jane Doe' : 'jane@company.com'}
                            autoComplete={msgStepIdx === 1 ? 'name' : 'email'}
                            value={msgStepIdx === 1 ? msgName : msgEmail}
                            onChange={(e) => {
                              setMsgError(null);
                              if (msgStepIdx === 1) setMsgName(e.target.value);
                              else setMsgEmail(e.target.value);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleMsgNext();
                              }
                            }}
                            aria-label={activeContactStep.q}
                            className="w-full font-inherit text-[15px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl px-3.5 py-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111]"
                          />
                          <p
                            role="alert"
                            data-testid="contact-error-alert"
                            className="text-[#D33A2C] text-[13px] mt-2 mx-0.5 min-h-[18px]"
                          >
                            {msgError || ''}
                          </p>
                        </div>
                      )}

                      {/* STEP 4: Company & Optional Phone */}
                      {msgStepIdx === 3 && (
                        <div className="space-y-4">
                          <div>
                            <label className="block text-[12.5px] font-semibold text-[#525252] mb-1.5">
                              Company / Organization (Optional)
                            </label>
                            <input
                              ref={msgInputRef}
                              data-testid="contact-input-company"
                              type="text"
                              placeholder="Acme Engineering Inc."
                              autoComplete="organization"
                              value={msgCompany}
                              onChange={(e) => setMsgCompany(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleMsgNext();
                                }
                              }}
                              className="w-full font-inherit text-[15px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl px-3.5 py-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111]"
                            />
                          </div>
                          <div>
                            <label className="block text-[12.5px] font-semibold text-[#525252] mb-1.5">
                              Phone Number (Optional)
                            </label>
                            <input
                              data-testid="contact-input-phone"
                              type="tel"
                              placeholder="+1 (555) 000-0000"
                              autoComplete="tel"
                              value={msgPhone}
                              onChange={(e) => setMsgPhone(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleMsgNext();
                                }
                              }}
                              className="w-full font-inherit text-[15px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl px-3.5 py-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111]"
                            />
                          </div>
                        </div>
                      )}

                      {/* STEP 5: Detailed Message + Topic Chips */}
                      {msgStepIdx === 4 && (
                        <div>
                          <textarea
                            ref={msgAreaRef}
                            data-testid="contact-input-message"
                            placeholder="Tell us about your repositories, MCP servers, compliance deadlines, or how we can help…"
                            value={msgContent}
                            onChange={(e) => {
                              setMsgError(null);
                              setMsgContent(e.target.value);
                            }}
                            aria-label={activeContactStep.q}
                            className="w-full min-h-[130px] font-inherit text-[14.5px] text-[#111111] bg-white border border-[#E3E3E3] rounded-xl p-3.5 outline-none placeholder:text-[#A3A3A3] focus:border-[#111111] resize-y"
                          />
                          <div className="flex flex-wrap gap-2 mt-2.5">
                            {MESSAGE_CHIPS.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() => {
                                  const cur = msgContent;
                                  const sep = cur && !/\s$/.test(cur) ? ', ' : '';
                                  setMsgContent(`${cur}${sep}${chip}`);
                                  msgAreaRef.current?.focus();
                                }}
                                className="text-[12.5px] font-medium text-[#111111] bg-[#FAFAFA] border border-[#D4D4D4] hover:border-[#111111] hover:bg-[#F2F2F2] rounded-full px-3 py-1 cursor-pointer transition-colors"
                              >
                                {chip}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Navigation Footer */}
                      <div className="flex items-center gap-2.5 mt-auto pt-6">
                        {msgStepIdx > 0 && (
                          <button
                            type="button"
                            onClick={handleMsgBack}
                            disabled={msgLoading}
                            className="font-semibold text-[14px] text-[#111111] bg-transparent border border-[#E3E3E3] hover:border-[#111111] rounded-xl px-4 py-3 cursor-pointer disabled:opacity-50"
                          >
                            Back
                          </button>
                        )}

                        {msgStepIdx === 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              setMsgCompany('');
                              setMsgPhone('');
                              setMsgStepIdx(4);
                            }}
                            className="bg-transparent border-0 text-[#6B6B6B] hover:text-[#111111] text-[14px] font-medium px-2 cursor-pointer"
                          >
                            Skip
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid={msgStepIdx === 4 ? 'contact-submit-btn' : 'contact-next-btn'}
                          disabled={msgLoading}
                          onClick={handleMsgNext}
                          className="flex-1 inline-flex items-center justify-center gap-2 font-semibold text-[14.5px] bg-[#111111] hover:opacity-90 text-white border border-[#111111] rounded-xl px-5 py-3 cursor-pointer transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {msgLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Sending message…</span>
                            </>
                          ) : msgStepIdx === 4 ? (
                            'Send message'
                          ) : (
                            'Continue'
                          )}
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-3 mt-4 border-t border-[#EFEFEF] text-[12px] text-[#6B6B6B]">
                        <span>Kavach Security</span>
                        <span>Saved to inquiry ledger</span>
                      </div>
                    </div>
                  )}
                </BookingStepMotion>
              )}
            </div>
          </div>
        </div>
      </main>

      <EnterpriseFooter />

      <SearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}

export default function ContactPage() {
  return (
    <MascotProvider initialMessage="Let's find a time that works for you.">
      <ContactWorkspace />
    </MascotProvider>
  );
}
