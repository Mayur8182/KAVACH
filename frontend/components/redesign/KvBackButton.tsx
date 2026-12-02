'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

interface KvBackButtonProps {
  href: string;
  label?: string;
  trail?: Array<{ label: string; href?: string }>;
}

export function KvBackButton({ href, label = 'Back', trail = [] }: KvBackButtonProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <Link href={href} className="kv-back">
        <ArrowLeft size={15} />
        <span>{label}</span>
      </Link>
      {trail.length > 0 && (
        <nav className="kv-bc" aria-label="Breadcrumb">
          {trail.map((item, idx) => (
            <React.Fragment key={`${item.label}-${idx}`}>
              {idx > 0 && <span>/</span>}
              {item.href ? <Link href={item.href}>{item.label}</Link> : <b>{item.label}</b>}
            </React.Fragment>
          ))}
        </nav>
      )}
    </div>
  );
}

