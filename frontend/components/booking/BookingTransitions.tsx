'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const BookingOverlayMotion: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <>{children}</>;
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ position: 'fixed', inset: 0, zIndex: 999999 }}
    >
      {children}
    </motion.div>
  );
};

export const BookingStepMotion: React.FC<{
  stepKey: string;
  children: React.ReactNode;
}> = ({ stepKey, children }) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div>{children}</div>;
  }

  return (
    <motion.div
      key={stepKey}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
};

