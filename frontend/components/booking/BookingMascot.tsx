'use client';

import React from 'react';
import { KavachMascot, KavachMascotButton, type KavachMascotProps, type KavachMascotButtonProps } from '@/components/mascot';

/**
 * Reuses Kavach's centralized Mascot system inside the booking introduction
 * and full-screen scheduling workspace without duplicating tracking listeners.
 */
export const BookingMascot: React.FC<KavachMascotProps> = (props) => {
  return <KavachMascot {...props} />;
};

export const BookingMascotButton: React.FC<KavachMascotButtonProps> = (props) => {
  return <KavachMascotButton {...props} />;
};

