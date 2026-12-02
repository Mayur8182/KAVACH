'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export interface PromptDialogProps {
  isOpen: boolean;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: 'text' | 'number' | 'password';
  required?: boolean;
  minLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onSubmit: (value: string) => Promise<void> | void;
  onCancel: () => void;
}

export function PromptDialog({
  isOpen,
  title,
  description,
  label,
  placeholder = '',
  defaultValue = '',
  inputType = 'text',
  required = true,
  minLength = 1,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  onSubmit,
  onCancel,
}: PromptDialogProps) {
  const [value, setValue] = useState(defaultValue);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setValue(defaultValue);
      setSubmitting(false);
    }
  }, [isOpen, defaultValue]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const trimmed = value.trim();
  const isValid = !required || trimmed.length >= minLength;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
      onClick={() => !submitting && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
            {description && <p className="text-[12.5px] text-slate-500 mt-0.5 leading-relaxed">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div>
            <label htmlFor="prompt-dialog-input" className="block text-[12px] font-semibold text-slate-700 mb-1.5">
              {label}
            </label>
            <input
              id="prompt-dialog-input"
              type={inputType}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              autoFocus
              className="w-full px-3.5 py-2.5 text-[13px] text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="px-4 py-2 text-[12.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={!isValid || submitting}
              className={`px-4 py-2 text-[12.5px] font-semibold text-white rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                tone === 'danger' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {submitting ? 'Executing...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

