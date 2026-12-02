'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { StreamConnectionState } from '@/lib/hooks/useRealtimeStream';

export interface LiveIndicatorProps {
  status: StreamConnectionState;
  lastUpdated: Date | null;
  onRefresh?: () => void;
  className?: string;
}

export const LiveIndicator: React.FC<LiveIndicatorProps> = ({
  status,
  lastUpdated,
  onRefresh,
  className = '',
}) => {
  const palette =
    status === 'live'
      ? { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', label: 'LIVE' }
      : status === 'reconnecting'
      ? { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'RECONNECTING' }
      : status === 'error'
      ? { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'STREAM PAUSED' }
      : { dot: 'bg-slate-400', text: 'text-slate-600', bg: 'bg-slate-50 border-slate-200', label: 'CONNECTING' };

  const timeLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : null;

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold tracking-wide ${palette.bg} ${palette.text}`}
        title={timeLabel ? `Last synced at ${timeLabel}` : 'Connecting to real-time SSE stream'}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${palette.dot} ${status === 'live' ? 'animate-pulse' : ''}`} />
        {palette.label}
        {timeLabel && <span className="font-mono text-[10px] opacity-75">· {timeLabel}</span>}
      </span>
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Reconnect live stream"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
        >
          <RefreshCw size={13} />
        </button>
      )}
    </div>
  );
};

