'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, AlertCircle, RefreshCw } from 'lucide-react';

export interface CalSlotItem {
  time: string;
  time_12h?: string;
  time_24h?: string;
  iso?: string;
  available: boolean;
  booked: boolean;
}

export interface BookingCalendarProps {
  year: number;
  month: number; // 0-indexed (0..11)
  selectedDateKey: string | null; // YYYY-MM-DD
  availableDaysMap: Record<string, CalSlotItem[]>;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onPrevMonth: (btnEl: HTMLButtonElement | null) => void;
  onNextMonth: (btnEl: HTMLButtonElement | null) => void;
  onSelectDate: (dateKey: string, btnEl: HTMLButtonElement | null) => void;
  prevBtnRef?: React.RefObject<HTMLButtonElement | null>;
  nextBtnRef?: React.RefObject<HTMLButtonElement | null>;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const BookingCalendar: React.FC<BookingCalendarProps> = ({
  year,
  month,
  selectedDateKey,
  availableDaysMap,
  loading,
  error,
  onRetry,
  onPrevMonth,
  onNextMonth,
  onSelectDate,
  prevBtnRef,
  nextBtnRef,
}) => {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<{ day: number | null; dateKey: string | null }> = [];
  for (let i = 0; i < firstDayOfWeek; i++) {
    cells.push({ day: null, dateKey: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const mStr = String(month + 1).padStart(2, '0');
    const dStr = String(d).padStart(2, '0');
    cells.push({ day: d, dateKey: `${year}-${mStr}-${dStr}` });
  }

  const now = new Date();
  const isAtCurrentMonth =
    year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth());

  return (
    <div
      data-testid="booking-calendar-card"
      className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
    >
      {/* Month Header */}
      <div className="flex items-center justify-between mb-5">
        <button
          ref={prevBtnRef}
          type="button"
          aria-label="Previous month"
          disabled={isAtCurrentMonth || loading}
          onClick={(e) => onPrevMonth(e.currentTarget)}
          className="w-[38px] h-[38px] rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <h2 className="text-[15px] font-bold text-[#0F172A] tracking-tight m-0">
          {MONTH_NAMES[month]}{' '}
          <span className="font-normal text-slate-500">{year}</span>
        </h2>

        <button
          ref={nextBtnRef}
          type="button"
          aria-label="Next month"
          disabled={loading}
          onClick={(e) => onNextMonth(e.currentTarget)}
          className="w-[38px] h-[38px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Day Column Labels */}
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold tracking-wider text-slate-400 mb-2">
        {WEEKDAYS.map((wd) => (
          <span key={wd} className="py-1">
            {wd}
          </span>
        ))}
      </div>

      {/* Availability Error Banner (never faked) */}
      {error ? (
        <div
          data-testid="booking-availability-error"
          className="my-4 p-4 rounded-xl border border-red-200 bg-red-50 text-red-800 text-[12.5px] flex flex-col gap-2.5"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-semibold text-[12px] hover:bg-red-100 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry availability</span>
          </button>
        </div>
      ) : loading ? (
        <div
          data-testid="booking-calendar-loading"
          className="grid grid-cols-7 gap-1.5 py-1"
          aria-busy="true"
          aria-label="Loading live Cal.com availability"
        >
          {Array.from({ length: 35 }).map((_, idx) => (
            <div
              key={idx}
              className="h-9 rounded-lg bg-slate-100 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {cells.map((cell, idx) => {
            if (!cell.day || !cell.dateKey) {
              return <span key={`empty-${idx}`} className="h-9" />;
            }

            const slotsForDay = availableDaysMap[cell.dateKey] || [];
            const hasAvailability = slotsForDay.some((s) => s.available && !s.booked);
            const isSelected = selectedDateKey === cell.dateKey;

            return (
              <button
                key={cell.dateKey}
                type="button"
                data-testid={`calendar-day-${cell.dateKey}`}
                data-available={hasAvailability ? 'true' : 'false'}
                disabled={!hasAvailability}
                onClick={(e) => {
                  if (hasAvailability && cell.dateKey) {
                    onSelectDate(cell.dateKey, e.currentTarget);
                  }
                }}
                aria-label={`${MONTH_NAMES[month]} ${cell.day}, ${year}${hasAvailability ? ` (${slotsForDay.length} slots open)` : ' (unavailable)'}`}
                aria-pressed={isSelected}
                className={`h-10 w-full rounded-xl text-[13.5px] transition-all flex items-center justify-center relative ${
                  isSelected
                    ? 'bg-[#111111] text-white font-bold shadow-sm cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]'
                    : hasAvailability
                    ? 'bg-[#F3F4F6] text-[#111111] font-semibold hover:bg-[#111111] hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]'
                    : 'bg-transparent text-slate-300 font-normal cursor-not-allowed'
                }`}
              >
                <span>{cell.day}</span>
                {hasAvailability && !isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 w-1 h-1 rounded-full bg-slate-400"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

