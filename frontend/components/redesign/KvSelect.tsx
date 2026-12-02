'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface KvSelectOption {
  value: string;
  label: string;
  badge?: string;
}

interface KvSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: KvSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  height?: number;
  minWidth?: number;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function KvSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  ariaLabel,
  height = 44,
  minWidth = 150,
  disabled = false,
  className = '',
  style,
}: KvSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => String(o.value) === String(value));

  return (
    <div
      ref={rootRef}
      className={`kv-dd ${open ? 'open' : ''} ${className}`}
      style={{ minWidth, ...style }}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        className="kv-dd-btn"
        style={{ height }}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className="kv-dd-lbl">{current ? current.label : placeholder}</span>
        <ChevronDown
          size={15}
          style={{
            color: '#6B7280',
            flexShrink: 0,
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {open && (
        <div id={listId} role="listbox" className="kv-dd-menu kv-scroll">
          {options.map((opt) => {
            const active = String(opt.value) === String(value);
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`kv-dd-opt ${active ? 'on' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opt.label}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {opt.badge && <span className="kv-chp">{opt.badge}</span>}
                  {active && <Check size={14} color="#4F46E5" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

