'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';

export interface KavachActivityWaveformProps {
  active?: boolean;
  bars?: number;
  tone?: 'blue' | 'slate' | 'emerald' | 'amber';
  height?: number;
  label?: string;
  className?: string;
}

const WAVE_HEIGHT_PROFILE = [0.42, 0.78, 0.56, 0.96, 0.64, 0.88, 0.48, 0.72, 0.52];

const TONE_COLORS: Record<NonNullable<KavachActivityWaveformProps['tone']>, string> = {
  blue: '#2563EB',
  slate: '#0F172A',
  emerald: '#10B981',
  amber: '#F59E0B',
};

/**
 * ElevenLabs-inspired precision harmonic waveform for live Kavach AI & scanner activity.
 * Animates only while `active` is true; settles cleanly to a calm resting baseline when idle.
 */
export const KavachActivityWaveform: React.FC<KavachActivityWaveformProps> = ({
  active = false,
  bars = 7,
  tone = 'blue',
  height = 16,
  label,
  className = '',
}) => {
  const color = TONE_COLORS[tone];
  const barCount = Math.max(3, Math.min(bars, WAVE_HEIGHT_PROFILE.length));

  return (
    <span
      className={`inline-flex items-center gap-2 ${className}`}
      role="status"
      aria-live="polite"
      aria-label={label || (active ? 'Active security execution' : 'Idle')}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2.5px',
          height: `${height}px`,
        }}
      >
        {Array.from({ length: barCount }).map((_, idx) => {
          const factor = WAVE_HEIGHT_PROFILE[idx % WAVE_HEIGHT_PROFILE.length];
          const minH = Math.max(3, Math.round(height * 0.24));
          const maxH = Math.max(minH + 2, Math.round(height * factor));
          return (
            <span
              key={idx}
              className={active ? 'kv-wave-bar' : ''}
              style={{
                width: '2.5px',
                height: active ? `${maxH}px` : `${minH}px`,
                borderRadius: '999px',
                backgroundColor: color,
                opacity: active ? 0.92 : 0.35,
                transition: 'height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
                animationDelay: active ? `${idx * 95}ms` : undefined,
              }}
            />
          );
        })}
      </span>
      {label && (
        <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>{label}</span>
      )}
    </span>
  );
};

export interface KavachScanIndicatorProps {
  status: string;
  stage?: string | null;
  compact?: boolean;
  className?: string;
}

/**
 * Real-state animated security scan & remediation indicator.
 */
export const KavachScanIndicator: React.FC<KavachScanIndicatorProps> = ({
  status,
  stage,
  compact = false,
  className = '',
}) => {
  const norm = (status || '').toUpperCase();
  const isRunning = norm === 'RUNNING' || norm === 'GENERATING_PATCH' || norm === 'VALIDATING' || norm === 'INVESTIGATING';
  const isQueued = norm === 'QUEUED' || norm === 'PENDING';
  const isDone = norm === 'COMPLETED' || norm === 'VERIFIED' || norm === 'READY';
  const isFailed = norm === 'FAILED' || norm === 'ERROR';
  const isCancelled = norm === 'CANCELLED';

  return (
    <div
      className={`inline-flex items-center gap-2 ${className}`}
      style={{
        padding: compact ? '2px 8px' : '4px 10px',
        borderRadius: '999px',
        border: `1px solid ${
          isRunning
            ? '#BFDBFE'
            : isQueued
            ? '#FDE68A'
            : isDone
            ? '#A7F3D0'
            : isFailed
            ? '#FECACA'
            : '#E2E8F0'
        }`,
        backgroundColor: isRunning
          ? '#EFF6FF'
          : isQueued
          ? '#FFFBEB'
          : isDone
          ? '#ECFDF5'
          : isFailed
          ? '#FEF2F2'
          : '#F8FAFC',
        color: isRunning
          ? '#1D4ED8'
          : isQueued
          ? '#B45309'
          : isDone
          ? '#047857'
          : isFailed
          ? '#B91C1C'
          : '#475569',
        fontSize: '11.5px',
        fontWeight: 600,
        transition: 'all 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {isRunning && <KavachActivityWaveform active bars={5} tone="blue" height={12} />}
      {isQueued && <Clock size={12} />}
      {isDone && <CheckCircle2 size={12} />}
      {isFailed && <AlertTriangle size={12} />}
      {isCancelled && <XCircle size={12} />}
      <span>{stage || norm || 'READY'}</span>
    </div>
  );
};

export interface KavachTimelineStage {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'failed';
  detail?: string;
  duration?: string;
}

export interface KavachStageTimelineProps {
  stages: KavachTimelineStage[];
  className?: string;
}

/**
 * Smooth ElevenLabs-inspired stage-to-stage execution timeline for scans and AI remediation.
 */
export const KavachStageTimeline: React.FC<KavachStageTimelineProps> = ({
  stages,
  className = '',
}) => {
  return (
    <ol
      className={`space-y-2 ${className}`}
      style={{ listStyle: 'none', margin: 0, padding: 0 }}
    >
      {stages.map((st, idx) => {
        const isActive = st.status === 'active';
        const isDone = st.status === 'done';
        const isFailed = st.status === 'failed';
        return (
          <li
            key={st.id}
            className="kv-motion-stage"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: `1px solid ${
                isActive ? '#BFDBFE' : isFailed ? '#FECACA' : isDone ? '#E2E8F0' : '#F1F5F9'
              }`,
              backgroundColor: isActive ? '#F8FAFF' : isFailed ? '#FEF2F2' : '#FFFFFF',
              transition: 'background-color 220ms ease, border-color 220ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              animationDelay: `${Math.min(idx * 35, 210)}ms`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              {isActive ? (
                <KavachActivityWaveform active bars={4} tone="blue" height={12} />
              ) : isDone ? (
                <CheckCircle2 size={14} color="#10B981" />
              ) : isFailed ? (
                <AlertTriangle size={14} color="#EF4444" />
              ) : (
                <span
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '999px',
                    backgroundColor: '#CBD5E1',
                    marginLeft: '3px',
                    marginRight: '3px',
                  }}
                />
              )}
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '12.5px',
                    fontWeight: isActive ? 600 : 500,
                    color: isActive ? '#0F172A' : isDone ? '#334155' : '#64748B',
                  }}
                >
                  {st.label}
                </div>
                {st.detail && (
                  <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>
                    {st.detail}
                  </div>
                )}
              </div>
            </div>
            {st.duration && (
              <span
                style={{
                  fontSize: '11px',
                  fontFamily: 'var(--font-mono, monospace)',
                  color: '#64748B',
                  flexShrink: 0,
                }}
              >
                {st.duration}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};

export interface KavachFindingCardMotionProps {
  index?: number;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const KavachFindingCardMotion: React.FC<KavachFindingCardMotionProps> = ({
  index = 0,
  children,
  className = '',
  style,
}) => (
  <div
    className={`kv-motion-card ${className}`}
    style={{
      animationDelay: `${Math.min(index * 26, 260)}ms`,
      ...style,
    }}
  >
    {children}
  </div>
);

