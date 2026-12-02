import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact Team & Book a Demo',
  description:
    'Contact Kavach Security engineers, schedule a live 15-minute DevSecOps walkthrough, or submit reports under our responsible disclosure policy.',
  alternates: {
    canonical: '/contact',
  },
  openGraph: {
    title: 'Contact Kavach Security Engineering',
    description:
      'Schedule a live architectural walkthrough, request custom enterprise pricing, or contact security disclosure.',
    url: 'https://kavachsecurity.me/contact',
  },
};

export default function ContactLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
