'use client';

import React from 'react';
import { CalendarX2, Clock } from 'lucide-react';
import type { CalSlotItem } from './BookingCalendar';

export interface BookingTimeSlotsProps {
  viewMode: 'calendar' | 'list';
  selectedDateKey: string | null;
  availableDaysMap: Record<string, CalSlotItem[]>;
  slots: CalSlotItem[];
  selectedSlot: string | null;
  is24Hour: boolean;
  loading: boolean;
  onToggle24Hour: (val: boolean) => void;
  onSelectSlot: (dateKey: string, slotLabel: string, btnEl: HTMLButtonElement | null) => void;
}

function getOrdinalSuffix(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatWeekdayOrdinal(dateKey: string | null): { weekday: string; ordinal: string } {
  if (!dateKey) return { weekday: 'Select a date', ordinal: '' };
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return { weekday: dateKey, ordinal: '' };
  const dt = new Date(y, m - 1, d);
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'long' });
  const ordinal = getOrdinalSuffix(d);
  return { weekday, ordinal };
}

export const BookingTimeSlots: React.FC<BookingTimeSlotsProps> = ({
  viewMode,
  selectedDateKey,
  availableDaysMap,
  slots,
  selectedSlot,
  is24Hour,
  loading,
  onToggle24Hour,
  onSelectSlot,
}) => {
  const formatSlotDisplay = (s: CalSlotItem) => {
    if (is24Hour && s.time_24h) return s.time_24h;
    return s.time_12h || s.time;
  };

  if (viewMode === 'list') {
    const sortedDates = Object.keys(availableDaysMap)
      .filter((dk) => (availableDaysMap[dk] || []).some((s) => s.available && !s.booked))
      .sort();

    return (
      <div
        data-testid="booking-list-view"
        className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[14px] font-bold text-[#0F172A] m-0">
            Upcoming Open Dates
          </h2>
          <div className="inline-flex border border-slate-200 rounded-lg overflow-hidden text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => onToggle24Hour(false)}
              className={`px-2.5 py-1 cursor-pointer ${!is24Hour ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              12h
            </button>
            <button
              type="button"
              onClick={() => onToggle24Hour(true)}
              className={`px-2.5 py-1 cursor-pointer ${is24Hour ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              24h
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-2" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : sortedDates.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-500">
            <CalendarX2 className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <p className="m-0 font-medium text-slate-700">No open slots in this month</p>
            <p className="m-0 mt-1 text-[12px]">Switch to next month to inspect upcoming Cal.com openings.</p>
          </div>
        ) : (
          <div className="space-y-4 max-h-[360px] overflow-y-auto pr-1">
            {sortedDates.map((dk) => {
              const { weekday, ordinal } = formatWeekdayOrdinal(dk);
              const daySlots = (availableDaysMap[dk] || []).filter((s) => s.available && !s.booked);
              return (
                <div key={dk} className="pb-3.5 border-b border-slate-100 last:border-b-0 last:pb-0">
                  <div className="text-[12.5px] font-bold text-[#0F172A] mb-2">
                    {weekday}{' '}
                    <span className="font-normal text-slate-500">the {ordinal}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {daySlots.map((s) => {
                      const label = formatSlotDisplay(s);
                      const isSel = selectedDateKey === dk && selectedSlot === label;
                      return (
                        <button
                          key={`${dk}-${s.time}`}
                          type="button"
                          onClick={(e) => onSelectSlot(dk, label, e.currentTarget)}
                          className={`px-3.5 py-2 rounded-lg text-[12.5px] font-semibold transition-all cursor-pointer ${
                            isSel
                              ? 'bg-[#111111] text-white'
                              : 'bg-[#F3F4F6] text-[#111111] hover:bg-[#111111] hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const { weekday, ordinal } = formatWeekdayOrdinal(selectedDateKey);
  const openSlots = slots.filter((s) => s.available && !s.booked);

  return (
    <div
      data-testid="booking-slots-card"
      className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col"
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="text-[13.5px] font-bold text-[#0F172A]">
          {weekday}{' '}
          {ordinal && <span className="font-normal text-slate-500">the {ordinal}</span>}
        </div>
        <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-[11px] font-semibold shrink-0">
          <button
            type="button"
            onClick={() => onToggle24Hour(false)}
            className={`px-2 py-0.5 cursor-pointer transition-colors ${!is24Hour ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'}`}
          >
            12h
          </button>
          <button
            type="button"
            onClick={() => onToggle24Hour(true)}
            className={`px-2 py-0.5 cursor-pointer transition-colors ${is24Hour ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'}`}
          >
            24h
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5 flex-1" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : !selectedDateKey ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-[12.5px] text-slate-500">
          <Clock className="w-5 h-5 text-slate-300 mb-2" />
          <span>Choose an available date to view open times.</span>
        </div>
      ) : openSlots.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-[12.5px] text-slate-500">
          <CalendarX2 className="w-6 h-6 text-slate-300 mb-2" />
          <span className="font-medium text-slate-700">No open slots on this date</span>
          <span className="mt-1 text-[11.5px]">Select a highlighted date from Cal.com.</span>
        </div>
      ) : (
        <div
          data-testid="booking-slots-list"
          className="flex flex-col gap-2 max-h-[320px] overflow-y-auto pr-0.5"
        >
          {openSlots.map((slot) => {
            const label = formatSlotDisplay(slot);
            const isSlotSelected = selectedSlot === label;
            return (
              <button
                key={slot.iso || slot.time}
                type="button"
                data-testid={`time-slot-${label.replace(/\s+/g, '-')}`}
                onClick={(e) => {
                  if (selectedDateKey) {
                    onSelectSlot(selectedDateKey, label, e.currentTarget);
                  }
                }}
                className={`w-full py-3 px-3.5 rounded-xl text-[13.5px] font-semibold text-center transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                  isSlotSelected
                    ? 'bg-[#111111] text-white shadow-sm'
                    : 'bg-[#F3F4F6] text-[#111111] hover:bg-[#111111] hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

