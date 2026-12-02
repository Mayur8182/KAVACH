import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Direct Workspace Access',
  description: 'Private evaluation link for authorized Kavach Security guests.',
  robots: { index: false, follow: false },
};

export default function AccessSlugLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

