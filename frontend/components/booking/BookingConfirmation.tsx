'use client';

import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Download, Sparkles, Video } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { CelebrationOverlay, FloatingSuccessPopup } from '@/components/common/CelebrationOverlay';

export interface ConfirmedBookingData {
  booking_id?: string;
  cal_booking_uid?: string;
  meeting_url?: string;
  preferred_date: string;
  preferred_time_slot: string;
  timezone: string;
  primary_focus: string;
  attendee_name: string;
  attendee_email: string;
  company: string;
  notes?: string;
}

export interface BookingConfirmationProps {
  booking: ConfirmedBookingData;
  onEditAnswers?: () => void;
  onClose: () => void;
  confirmCardRef?: React.RefObject<HTMLDivElement | null>;
}

const CELEBRATION_SPARKS = [
  { x: -42, y: -26, delay: 0.02, color: '#10B981' },
  { x: 44, y: -22, delay: 0.05, color: '#F59E0B' },
  { x: -32, y: 28, delay: 0.08, color: '#111111' },
  { x: 38, y: 26, delay: 0.1, color: '#EA580C' },
  { x: 0, y: -42, delay: 0.04, color: '#10B981' },
  { x: -48, y: 2, delay: 0.07, color: '#EA580C' },
  { x: 48, y: 4, delay: 0.09, color: '#111111' },
];

/**
 * Pure white seamless celebration confirmation view rendered ONLY after Cal.com & backend confirm.
 */
export const BookingConfirmation: React.FC<BookingConfirmationProps> = ({
  booking,
  onEditAnswers,
  onClose,
  confirmCardRef,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [showPopupNotice, setShowPopupNotice] = useState(true);
  const prefersReduced = useReducedMotion();

  const firstName = booking.attendee_name.trim().split(' ')[0] || 'there';
  const meetUrl = booking.meeting_url || 'https://meet.google.com/kav-arch-demo';
  const icsHref = booking.booking_id
    ? `/api/v1/sales/demo/${encodeURIComponent(booking.booking_id)}/calendar.ics`
    : undefined;

  return (
    <div
      ref={confirmCardRef}
      data-testid="booking-confirmation-card"
      className="relative w-full max-w-[660px] mx-auto bg-white text-[#111111] overflow-hidden"
    >
      {/* Fullscreen celebratory petal & confetti cascade */}
      <CelebrationOverlay active={true} testId="booking-celebration-confetti" />

      {/* True elevated floating popup confirmation dialog */}
      <FloatingSuccessPopup
        open={showPopupNotice}
        testId="booking-success-popup"
        title="Booking confirmed!"
        description={`Calendar invite sent to ${booking.attendee_email}`}
        onDismiss={() => setShowPopupNotice(false)}
      />

      {/* Full 5-Segment Top Progress Bar Filled */}
      <div className="flex gap-1.5 pb-4 bg-white" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((idx) => (
          <i key={idx} className="flex-1 h-[3px] rounded-full bg-[#111111]" />
        ))}
      </div>

      <div className="relative z-20 pt-1 pb-2 bg-white">
        {/* Clean White-Background Celebration Emblem */}
        <div className="flex items-center gap-4 mb-5">
          <div className="relative w-13 h-13 shrink-0 flex items-center justify-center">
            {!prefersReduced &&
              CELEBRATION_SPARKS.map((sp, i) => (
                <motion.span
                  key={i}
                  aria-hidden="true"
                  initial={{ opacity: 0, x: 0, y: 0, scale: 0.4 }}
                  animate={{
                    opacity: [0, 1, 0],
                    x: sp.x,
                    y: sp.y,
                    scale: [0.5, 1.25, 0.6],
                  }}
                  transition={{ duration: 1.1, delay: sp.delay, ease: 'easeOut' }}
                  style={{ backgroundColor: sp.color }}
                  className="absolute w-2 h-2 rounded-full pointer-events-none"
                />
              ))}
            <motion.div
              initial={prefersReduced ? false : { scale: 0.65, opacity: 0 }}
              animate={{ scale: [0.65, 1.1, 1], opacity: 1 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="w-13 h-13 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center"
            >
              <CheckCircle2 className="w-7 h-7 text-emerald-600" />
            </motion.div>
          </div>

          <div>
            <p className="text-[12.5px] font-semibold text-emerald-700 m-0 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Confirmed · All set</span>
            </p>
            <h3 className="text-[24px] font-bold text-[#111111] tracking-[-0.02em] m-0">
              Thanks, {firstName}.
            </h3>
            <p className="text-[13.5px] text-[#6B6B6B] m-0 mt-0.5">
              We&apos;ve emailed <strong className="text-[#111111]">{booking.attendee_email}</strong> with your 15-min calendar invite.
            </p>
          </div>
        </div>

        {/* Prototype-matched <dl> Summary Card on Clean White Background */}
        <dl className="m-0 mb-5 border border-[#E3E3E3] rounded-xl bg-white overflow-hidden">
          <div className="flex gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3]">
            <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Date &amp; Time</dt>
            <dd className="m-0 font-semibold text-[#111111] text-[13.5px] min-w-0">
              {booking.preferred_date} at {booking.preferred_time_slot} ({booking.timezone})
            </dd>
          </div>
          <div className="flex gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3]">
            <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Focus</dt>
            <dd className="m-0 font-medium text-[#111111] text-[13.5px] min-w-0">
              {booking.primary_focus}
            </dd>
          </div>
          <div className="flex gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3]">
            <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Name</dt>
            <dd className="m-0 font-medium text-[#111111] text-[13.5px] min-w-0">
              {booking.attendee_name}
            </dd>
          </div>
          <div className="flex gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3]">
            <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Company</dt>
            <dd className="m-0 font-medium text-[#111111] text-[13.5px] min-w-0">
              {booking.company}
            </dd>
          </div>
          {booking.notes && (
            <div className="flex gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3]">
              <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Notes</dt>
              <dd className="m-0 font-medium text-[#111111] text-[13.5px] min-w-0 break-words">
                {booking.notes}
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 px-3.5 py-2.5 border-b border-[#E3E3E3] last:border-b-0">
            <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Google Meet</dt>
            <dd className="m-0 flex items-center gap-2 min-w-0 flex-1 justify-between">
              <a
                href={meetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12.5px] font-mono text-[#111111] underline decoration-[#D4D4D4] hover:decoration-[#111111] truncate"
              >
                {meetUrl}
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(meetUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E3E3E3] bg-white text-[11px] font-semibold text-[#111111] hover:border-[#111111] cursor-pointer shrink-0"
              >
                {copiedLink ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </dd>
          </div>
          {booking.cal_booking_uid && (
            <div className="flex gap-4 px-3.5 py-2.5">
              <dt className="w-24 shrink-0 text-[#6B6B6B] text-[13px]">Cal.com UID</dt>
              <dd className="m-0 font-mono text-[12px] font-semibold text-[#111111]">
                {booking.cal_booking_uid}
              </dd>
            </div>
          )}
        </dl>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={meetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#111111] hover:opacity-90 text-white text-[13px] font-semibold no-underline transition-opacity"
            >
              <Video className="w-4 h-4" />
              <span>Join Meet</span>
            </a>

            {icsHref && (
              <a
                href={icsHref}
                download
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E3E3E3] bg-white hover:border-[#111111] text-[#111111] text-[13px] font-semibold no-underline transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.ics Invite</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onEditAnswers && (
              <button
                type="button"
                onClick={onEditAnswers}
                className="px-3.5 py-2.5 rounded-xl border border-[#E3E3E3] bg-white hover:border-[#111111] text-[#111111] text-[13px] font-semibold cursor-pointer"
              >
                Edit answers
              </button>
            )}
            <button
              type="button"
              data-testid="booking-return-btn"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#111111] hover:opacity-90 text-white text-[13px] font-semibold border border-[#111111] cursor-pointer"
            >
              Return to Kavach
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-4 mt-4 border-t border-[#EFEFEF] text-[12px] text-[#6B6B6B] bg-white">
        <span>Kavach Security · Mayur Bharvad</span>
        <span>15 min Google Meet</span>
      </div>
    </div>
  );
};
