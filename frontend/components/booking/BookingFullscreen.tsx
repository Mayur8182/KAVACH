'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  Clock,
  Globe,
  List as ListIcon,
  Video,
  X,
} from 'lucide-react';
import { KavachLogo } from '@/components/common/KavachLogo';
import {
  mapFocusStringToProductId,
  useMascotController,
} from '@/components/mascot';
import { api } from '@/lib/api/client';
import { trackDemoRequest } from '@/lib/analytics/gtag';
import { toast } from '@/lib/toast';
import { BookingCalendar, type CalSlotItem } from './BookingCalendar';
import { BookingConfirmation, type ConfirmedBookingData } from './BookingConfirmation';
import {
  BOOKING_FOCUS_OPTIONS,
  BookingDetailsForm,
  type BookingDetailsFormValues,
} from './BookingDetailsForm';
import { BookingMascot } from './BookingMascot';
import { BookingTimeSlots } from './BookingTimeSlots';
import { BookingOverlayMotion, BookingStepMotion } from './BookingTransitions';

export interface BookingFullscreenProps {
  isOpen: boolean;
  onClose: () => void;
  initialFocus?: string;
  productName?: string;
}

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Singapore',
  'UTC',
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

function isMutualBusinessSlot(slot: CalSlotItem, visitorTz: string): boolean {
  if (!slot.available || slot.booked) return false;
  if (slot.iso) {
    const visitorMins = getHourMinutesInTz(slot.iso, visitorTz);
    const hostMins = getHourMinutesInTz(slot.iso, 'Asia/Kolkata');
    if (visitorMins !== null && hostMins !== null) {
      // Mutual core daytime overlap: visitor 09:00-18:00 local AND host 10:30-17:30 IST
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

/**
 * In-page Large Two-Sided Scheduling Experience styled after Kavach's Login Split UI:
 * - Opens smoothly in-place over the active page (no forced navigation)
 * - Left Column (#FFFFFF): Minimal branding, Mayur Bharvad portrait, Mascot, 15 minutes
 * - Right Column (#F7F5F0 warm beige on picker/details; pure #FFFFFF on celebration)
 */
export const BookingFullscreen: React.FC<BookingFullscreenProps> = ({
  isOpen,
  onClose,
  initialFocus,
  productName,
}) => {
  const [mounted, setMounted] = useState(false);
  const { dispatch } = useMascotController();

  const [step, setStep] = useState<'picker' | 'details' | 'confirmation'>('picker');
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [is24Hour, setIs24Hour] = useState(false);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [tzOpen, setTzOpen] = useState(false);
  const [mutualOnly, setMutualOnly] = useState(false);

  const [currentMonth, setCurrentMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // Real Cal.com availability state (https://cal.com/mayur-4bo7cv/15min)
  const [availableDaysMap, setAvailableDaysMap] = useState<Record<string, CalSlotItem[]>>({});
  const [availLoading, setAvailLoading] = useState(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [daySlots, setDaySlots] = useState<CalSlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

  const [formValues, setFormValues] = useState<BookingDetailsFormValues>(() => ({
    name: '',
    email: '',
    company: '',
    mainInterest: mapFocusStringToProductId(initialFocus || productName || 'mcp-security'),
    notes: '',
  }));

  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<ConfirmedBookingData | null>(null);

  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const prevMonthBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextMonthBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmCardRef = useRef<HTMLDivElement | null>(null);
  const errorBoxRef = useRef<HTMLDivElement | null>(null);
  const submittingLockRef = useRef(false);
  const tzDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Body scroll lock, accessible hiding of underlying page, and focus restoration
  useEffect(() => {
    if (!isOpen || !mounted) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const mainEl = document.getElementById('main-content');
    const prevAriaHidden = mainEl?.getAttribute('aria-hidden') ?? null;
    if (mainEl) mainEl.setAttribute('aria-hidden', 'true');

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 30);

    dispatch({ type: 'CALENDAR_OPENED', element: workspaceRef.current });

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      if (mainEl) {
        if (prevAriaHidden === null) mainEl.removeAttribute('aria-hidden');
        else mainEl.setAttribute('aria-hidden', prevAriaHidden);
      }
      previouslyFocusedRef.current?.focus?.();
    };
  }, [isOpen, mounted, dispatch]);

  useEffect(() => {
    if (!isOpen) return;
    const synced = mapFocusStringToProductId(initialFocus || productName || 'mcp-security');
    setFormValues((prev) => ({ ...prev, mainInterest: synced }));
  }, [isOpen, initialFocus, productName]);

  const handleClose = useCallback(() => {
    dispatch({ type: 'CALENDAR_CLOSED' });
    onClose();
  }, [dispatch, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (tzOpen) {
          setTzOpen(false);
        } else {
          handleClose();
        }
      }
    };
    const onDocClick = (e: MouseEvent) => {
      if (tzOpen && tzDropdownRef.current && !tzDropdownRef.current.contains(e.target as Node)) {
        setTzOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, [isOpen, tzOpen, handleClose]);

  // Fetch genuine Cal.com slots for visible month (mayur-4bo7cv/15min)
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
        const nextFirst = availableKeys[0] || null;
        setDaySlots(nextFirst ? days[nextFirst] || [] : []);
        return nextFirst;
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
    if (!isOpen || !mounted) return;
    void fetchMonthAvailability();
  }, [isOpen, mounted, fetchMonthAvailability]);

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
      // Keep month-batch real Cal.com slots cleanly if day refresh encounters transient glitch
    }
  };

  const handleSelectSlot = (dateKey: string, slotLabel: string, btnEl: HTMLButtonElement | null) => {
    setSelectedDateKey(dateKey);
    setSelectedSlot(slotLabel);
    setSubmitError(null);
    setStep('details');
    dispatch({ type: 'TIME_SLOT_SELECTED', slot: slotLabel, element: btnEl });
  };

  const handleSubmitBooking = async (overrideValues?: Partial<BookingDetailsFormValues>) => {
    if (submittingLockRef.current || submitLoading) return;
    const merged = { ...formValues, ...(overrideValues || {}) };
    const cleanName = merged.name.trim();
    const cleanEmail = merged.email.trim();
    const cleanCompany = merged.company.trim();

    if (!cleanName || !cleanEmail || !cleanCompany || !selectedDateKey || !selectedSlot) {
      setSubmitError('Please complete all required fields to reserve your slot.');
      return;
    }

    submittingLockRef.current = true;
    setSubmitLoading(true);
    setSubmitError(null);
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

      const confirmed: ConfirmedBookingData = {
        booking_id: res?.booking_id || res?.id,
        cal_booking_uid: res?.cal_booking_uid,
        meeting_url: res?.meeting_url,
        preferred_date: res?.preferred_date || selectedDateKey,
        preferred_time_slot: res?.preferred_time_slot || selectedSlot,
        timezone,
        primary_focus: interestSpec.backendValue,
        attendee_name: cleanName,
        attendee_email: cleanEmail,
        company: cleanCompany,
        notes: merged.notes.trim() || undefined,
      };
      setConfirmedBooking(confirmed);
      trackDemoRequest({
        method: 'booking_inpage_split',
        plan: 'enterprise',
        primary_focus: interestSpec.backendValue,
      });
      toast.success('Meeting booked!', {
        description: `${confirmed.preferred_date} at ${confirmed.preferred_time_slot} (${timezone}). Invite emailed to ${cleanEmail}.`,
      });
      setStep('confirmation');
      window.requestAnimationFrame(() => {
        dispatch({
          type: 'BOOKING_CONFIRMED',
          preferredDate: confirmed.preferred_date,
          preferredTimeSlot: confirmed.preferred_time_slot,
          timezone,
          element: confirmCardRef.current,
        });
      });
    } catch (err: any) {
      const errMsg =
        err?.message || 'Unable to confirm slot with Cal.com right now. Please try another time.';
      setSubmitError(errMsg);
      dispatch({ type: 'BOOKING_FAILED', reason: errMsg, element: errorBoxRef.current });
    } finally {
      submittingLockRef.current = false;
      setSubmitLoading(false);
    }
  };

  const effectiveDaysMap = useMemo(() => {
    if (!mutualOnly) return availableDaysMap;
    const next: Record<string, CalSlotItem[]> = {};
    for (const [dk, list] of Object.entries(availableDaysMap)) {
      const filtered = (list || []).filter((s) => isMutualBusinessSlot(s, timezone));
      if (filtered.length > 0) next[dk] = filtered;
    }
    return next;
  }, [availableDaysMap, mutualOnly, timezone]);

  const effectiveDaySlots = useMemo(() => {
    const raw = selectedDateKey ? (effectiveDaysMap[selectedDateKey] ?? daySlots) : daySlots;
    if (!mutualOnly) return raw;
    return (raw || []).filter((s) => isMutualBusinessSlot(s, timezone));
  }, [effectiveDaysMap, selectedDateKey, daySlots, mutualOnly, timezone]);

  if (!isOpen || !mounted) return null;

  // Warm beige (#F7F5F0 matching /login) on calendar picker; clean solid #FFFFFF when filling inline details & celebrating!
  const rightPanelColor = step === 'picker' ? '#F7F5F0' : '#FFFFFF';

  const modalUi = (
    <BookingOverlayMotion>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Schedule a Kavach Security Demo"
        data-testid="booking-fullscreen-dialog"
        onClick={handleClose}
        className="w-full h-full bg-black/55 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 lg:p-5 overflow-y-auto"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative w-[96vw] max-w-[1400px] min-h-[min(830px,94vh)] max-h-[95vh] bg-white text-[#111111] rounded-3xl overflow-hidden shadow-[0_28px_72px_-16px_rgba(15,23,42,0.42)] border border-[#EBE7DF] flex flex-col lg:grid lg:grid-cols-12"
        >
          {/* Close button pinned cleanly in top-right corner of the dialog */}
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="booking-close-btn"
            aria-label="Close booking experience"
            onClick={handleClose}
            className="inline-flex absolute top-4 right-4 sm:top-5 sm:right-5 z-40 w-10 h-10 rounded-full border border-[#D4D4D4] bg-white items-center justify-center text-[#111111] hover:border-[#111111] hover:bg-[#F4F4F5] shadow-[0_4px_14px_rgba(17,17,17,0.08)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          {/* ============================================================ */}
          {/* LEFT COLUMN (Clean monochrome sidebar — photo + 15m + mascot) */}
          {/* ============================================================ */}
          <aside
            data-testid="booking-left-panel"
            className="lg:col-span-4 bg-white border-b lg:border-b-0 lg:border-r border-[#EBE7DF] px-6 py-7 sm:px-9 sm:py-10 flex flex-col justify-between gap-6 overflow-y-auto"
          >
            {/* Brand Logo */}
            <div className="flex items-center justify-between gap-3 pr-10 lg:pr-0">
              <div className="flex items-center gap-2.5">
                <KavachLogo size={24} />
              </div>
            </div>

            {/* Crisp Circular HD Founder Portrait + Identity + 15 min + Mascot */}
            <div className="my-auto py-3 space-y-5">
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-start xl:items-center gap-4">
                <img
                  src="/images/founder.jpg"
                  alt="Mayur Bharvad — Founder, Kavach Security"
                  data-testid="booking-founder-photo"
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

              <h2 className="text-[24px] sm:text-[26px] font-extrabold text-[#111111] tracking-[-0.025em] leading-[1.18] m-0">
                Kavach Intro Call
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="booking-duration-badge"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#111111]"
                >
                  <Clock className="w-3.5 h-3.5 text-[#525252]" />
                  <span>15 minutes</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E3E3] bg-white text-[12.5px] font-medium text-[#6B6B6B]">
                  <Video className="w-3.5 h-3.5 text-[#525252]" />
                  <span>Google Meet</span>
                </span>
              </div>

              <div>
                <BookingMascot
                  size="sm"
                  testId="booking-kavach-mascot"
                  restingLabel="Let's find a time that works for you."
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[#F0EEE9] text-[12px] text-[#737373]">
              <span>Live Cal.com availability · Instant calendar invite</span>
            </div>
          </aside>

          {/* ============================================================ */}
          {/* RIGHT COLUMN (Warm Login Beige #F7F5F0; White on Success!)   */}
          {/* ============================================================ */}
          <div
            ref={workspaceRef}
            data-testid="booking-right-panel"
            style={{ backgroundColor: rightPanelColor }}
            className="lg:col-span-8 px-5 pt-16 pb-6 sm:px-10 sm:pt-16 sm:pb-9 flex flex-col justify-start sm:justify-center overflow-y-auto"
          >
            <div className="w-full max-w-[840px] mx-auto">
              {/* Top Floating Bar: Custom Monochrome Timezone Picker + Show Mutual Availability + View Toggle + Close */}
              <div className="bg-white rounded-2xl border border-[#E3E3E3] px-4 py-2.5 mb-5 shadow-[0_1px_3px_rgba(17,17,17,0.04)] flex flex-wrap items-center justify-between gap-3">
                {/* Custom Zero-Blue Timezone Dropdown */}
                <div ref={tzDropdownRef} className="relative min-w-0">
                  <button
                    type="button"
                    data-testid="booking-timezone-select"
                    aria-haspopup="listbox"
                    aria-expanded={tzOpen}
                    aria-label="Select timezone"
                    onClick={() => setTzOpen((prev) => !prev)}
                    className="inline-flex items-center gap-2 min-h-[38px] text-[13px] font-semibold text-[#111111] bg-transparent border border-transparent hover:bg-[#F4F4F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] rounded-lg px-2.5 py-1.5 cursor-pointer transition-colors"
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
                      data-testid="booking-timezone-menu"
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
                            data-testid={`tz-option-${tz}`}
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

                {/* Show mutual availability + Calendar/List View Toggle + Close Button */}
                <div className="flex flex-wrap items-center gap-3">
                  {step === 'picker' && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={mutualOnly}
                      data-testid="booking-mutual-toggle"
                      onClick={() => setMutualOnly((prev) => !prev)}
                      className="inline-flex items-center gap-2 min-h-[38px] bg-transparent border-0 px-2 py-1 rounded-lg cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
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
                  )}

                  {step === 'picker' && (
                    <div
                      role="group"
                      aria-label="Availability view mode"
                      className="inline-flex items-center border border-[#E3E3E3] rounded-xl p-0.5 bg-[#F4F5F7]"
                    >
                      <button
                        type="button"
                        data-testid="booking-view-calendar"
                        aria-label="Calendar grid view"
                        aria-pressed={viewMode === 'calendar'}
                        onClick={() => setViewMode('calendar')}
                        className={`w-[36px] h-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                          viewMode === 'calendar'
                            ? 'bg-[#111111] text-white shadow-xs'
                            : 'text-[#6B6B6B] hover:text-[#111111]'
                        }`}
                      >
                        <CalendarIcon className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        data-testid="booking-view-list"
                        aria-label="List view"
                        aria-pressed={viewMode === 'list'}
                        onClick={() => setViewMode('list')}
                        className={`w-[36px] h-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                          viewMode === 'list'
                            ? 'bg-[#111111] text-white shadow-xs'
                            : 'text-[#6B6B6B] hover:text-[#111111]'
                        }`}
                      >
                        <ListIcon className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {step === 'picker' && mutualOnly && (
                <div
                  data-testid="mutual-availability-banner"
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

              {/* Workspace Step Body */}
              <BookingStepMotion stepKey={`${step}-${viewMode}`}>
                {step === 'picker' && viewMode === 'calendar' && (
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

                {step === 'picker' && viewMode === 'list' && (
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

                {step === 'details' && selectedDateKey && selectedSlot && (
                  <BookingDetailsForm
                    values={formValues}
                    selectedDateKey={selectedDateKey}
                    selectedSlot={selectedSlot}
                    timezone={timezone}
                    loading={submitLoading}
                    error={submitError}
                    errorBoxRef={errorBoxRef}
                    onChange={(patch) => {
                      setFormValues((prev) => ({ ...prev, ...patch }));
                      if (submitError) setSubmitError(null);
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
                      setSubmitError(null);
                      setStep('picker');
                    }}
                    onSubmitBooking={(ov) => void handleSubmitBooking(ov)}
                  />
                )}

                {step === 'confirmation' && confirmedBooking && (
                  <BookingConfirmation
                    booking={confirmedBooking}
                    confirmCardRef={confirmCardRef}
                    onEditAnswers={() => setStep('details')}
                    onClose={handleClose}
                  />
                )}
              </BookingStepMotion>
            </div>
          </div>
        </div>
      </div>
    </BookingOverlayMotion>
  );

  return createPortal(modalUi, document.body);
};
