'use client';

import React from 'react';
import { BookingFullscreen, type BookingFullscreenProps } from '@/components/booking';

export type BookDemoModalProps = BookingFullscreenProps;

/**
 * Full-screen Kavach Security Demo booking modal powered by Cal.com API v2,
 * Mayur Bharvad founder host view, and context-aware eye-tracking mascot.
 */
export const BookDemoModal: React.FC<BookDemoModalProps> = (props) => {
  return <BookingFullscreen {...props} />;
};
