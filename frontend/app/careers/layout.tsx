import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Careers & Engineering Opportunities',
  description:
    'Explore systems engineering, AST static analysis, cloud infrastructure security, and DevSecOps career opportunities at Kavach Security.',
  alternates: { canonical: '/careers' },
};

export default function CareersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

