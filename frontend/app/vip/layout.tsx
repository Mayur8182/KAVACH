import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Guest Evaluation Access',
  description: 'Private guest evaluation workspace link for Kavach Security.',
  robots: { index: false, follow: false },
};

export default function VipLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

