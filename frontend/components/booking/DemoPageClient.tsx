'use client';

import React, { useState } from 'react';
import { Calendar } from 'lucide-react';
import { BookingFullscreen } from './BookingFullscreen';
import { MascotProvider } from '@/components/mascot';

export function DemoPageClient() {
  const [open, setOpen] = useState(true);

  return (
    <MascotProvider initialMessage="Let's find a time that works for you.">
      <div className="mb-8">
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="demo-reopen-booking-btn"
          className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-slate-950 text-white text-sm font-semibold hover:bg-slate-800 transition-colors border-0 cursor-pointer"
        >
          <Calendar size={16} aria-hidden="true" />
          <span>Book 15-Minute Live Demo</span>
        </button>
      </div>

      <BookingFullscreen
        isOpen={open}
        onClose={() => setOpen(false)}
        initialFocus="Complete Kavach Platform"
      />
    </MascotProvider>
  );
}

