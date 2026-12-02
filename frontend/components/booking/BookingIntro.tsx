'use client';

import React from 'react';
import Link from 'next/link';
import { Clock, Mail, Video } from 'lucide-react';
import { KavachLogo } from '@/components/common/KavachLogo';
import { useMascotController } from '@/components/mascot';
import { BookingMascot, BookingMascotButton } from './BookingMascot';

export interface BookingIntroProps {
  onScheduleDemo: () => void;
  className?: string;
}

/**
 * §3 Booking Introduction Section for the Kavach Homepage.
 * Enterprise monochrome editorial styling + interactive Kavach mascot companion.
 */
export const BookingIntro: React.FC<BookingIntroProps> = ({
  onScheduleDemo,
  className = '',
}) => {
  const { dispatch } = useMascotController();

  return (
    <section
      id="schedule-demo-intro"
      data-testid="booking-intro-section"
      className={`bg-white py-14 sm:py-20 border-t border-slate-200 ${className}`.trim()}
    >
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10">
        <div className="rounded-2xl bg-[#FAF9F6] border border-slate-200 p-7 sm:p-11 lg:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          {/* Left Narrative + Branding + Availability */}
          <div className="flex-1 min-w-0 max-w-xl">
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <KavachLogo size={24} />
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11.5px] font-semibold text-slate-700">
                <Clock className="w-3.5 h-3.5 text-[#111111]" />
                <span>15 min walkthrough</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11.5px] font-semibold text-slate-700">
                <Video className="w-3.5 h-3.5 text-slate-600" />
                <span>Live Cal.com availability</span>
              </span>
            </div>

            <h2
              className="text-[#0F172A] font-extrabold tracking-[-0.03em] leading-[1.1] mb-3"
              style={{ fontSize: 'clamp(28px, 3.8vw, 40px)' }}
            >
              Let&apos;s secure what you&apos;re building.
            </h2>

            <p className="text-[15.5px] text-slate-600 leading-relaxed mb-6">
              Explore how Kavach enforces deterministic OPA policies, runs real Semgrep, Gitleaks, Trivy, OSV &amp; Checkov scanners, and governs AI &amp; MCP agents across your engineering workflows.
            </p>

            {/* Founder Host Preview + Non-reflowing Companion Mascot */}
            <div className="flex flex-wrap items-center gap-4 min-h-[42px]">
              <div className="inline-flex items-center gap-2.5 pr-3.5 py-1 pl-1 rounded-full bg-white border border-slate-200 shrink-0">
                <img
                  src="/images/founder.jpg"
                  alt="Mayur Bharvad — Founder, Kavach Security"
                  className="w-8 h-8 rounded-full object-cover object-top border border-slate-200"
                />
                <div className="text-left leading-tight">
                  <div className="text-[12px] font-bold text-[#0F172A]">Mayur Bharvad</div>
                  <div className="text-[10.5px] text-slate-500">Founder · Kavach Security</div>
                </div>
              </div>

              <div className="min-w-0 max-w-full overflow-hidden">
                <BookingMascot
                  size="sm"
                  testId="intro-kavach-mascot"
                  restingLabel="Ready to walk you through Kavach"
                />
              </div>
            </div>
          </div>

          {/* Right CTAs (Pinned shrink-0 with transition-colors only to prevent hover vibration) */}
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <BookingMascotButton
              label="Schedule a Security Demo"
              size="md"
              testId="schedule-demo-primary-btn"
              targetId="schedule-demo-primary"
              hoverMessage="Let's pick a time with Mayur"
              onClick={onScheduleDemo}
            />

            <Link
              href="/contact"
              data-testid="contact-team-secondary-btn"
              onMouseEnter={(e) =>
                dispatch({
                  type: 'INTERACTIVE_HOVER_START',
                  targetId: 'intro-contact-team',
                  element: e.currentTarget,
                  label: 'Want to message our team directly?',
                })
              }
              onMouseLeave={() =>
                dispatch({ type: 'INTERACTIVE_HOVER_END', targetId: 'intro-contact-team' })
              }
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-white hover:bg-[#F4F4F5] text-[#0F172A] border border-slate-300 hover:border-[#111111] text-[14px] font-semibold transition-colors shadow-sm whitespace-nowrap shrink-0"
            >
              <Mail className="w-4 h-4 text-[#111111]" />
              <span>Contact Security Team</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};

