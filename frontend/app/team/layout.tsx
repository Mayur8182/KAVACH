import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Leadership & Security Research Team',
  description:
    'Meet the Kavach Security engineering and research team building deterministic DevSecOps scanners, OPA policy gates, and AI defense systems.',
  alternates: { canonical: '/team' },
};

export default function TeamLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

