'use client';

import React, { useState } from 'react';
import { BookingFullscreen } from './BookingFullscreen';
import { BookingIntro } from './BookingIntro';

export interface BookingExperienceProps {
  initialOpen?: boolean;
  initialFocus?: string;
  productName?: string;
  onCloseComplete?: () => void;
}

/**
 * Unified BookingExperience orchestrator combining the Homepage BookingIntro
 * and the full-viewport Cal.com scheduling experience.
 */
export const BookingExperience: React.FC<BookingExperienceProps> = ({
  initialOpen = false,
  initialFocus,
  productName,
  onCloseComplete,
}) => {
  const [open, setOpen] = useState(initialOpen);

  const handleClose = () => {
    setOpen(false);
    onCloseComplete?.();
  };

  return (
    <>
      <BookingIntro onScheduleDemo={() => setOpen(true)} />
      <BookingFullscreen
        isOpen={open}
        onClose={handleClose}
        initialFocus={initialFocus}
        productName={productName}
      />
    </>
  );
};

