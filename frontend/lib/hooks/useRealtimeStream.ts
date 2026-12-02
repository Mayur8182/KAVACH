'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthToken } from '@/lib/auth/token';

export type StreamConnectionState = 'connecting' | 'live' | 'reconnecting' | 'error';

export interface UseRealtimeStreamOptions {
  enabled?: boolean;
  headers?: Record<string, string>;
  reconnectDelayMs?: number;
}

export interface UseRealtimeStreamResult<T> {
  data: T | null;
  status: StreamConnectionState;
  error: string | null;
  lastUpdated: Date | null;
  reconnect: () => void;
}

/**
 * Reusable SSE streaming hook over fetch + Authorization Bearer header.
 * Works natively behind Next.js /api/* rewrites without passing tokens in URL query strings.
 */
export function useRealtimeStream<T = any>(
  url: string | null,
  options: UseRealtimeStreamOptions = {}
): UseRealtimeStreamResult<T> {
  const { enabled = true, headers, reconnectDelayMs = 3000 } = options;
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<StreamConnectionState>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [nonce, setNonce] = useState(0);

  const headersKey = JSON.stringify(headers || {});
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reconnect = useCallback(() => {
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!url || !enabled || typeof window === 'undefined') {
      return;
    }

    let cancelled = false;
    let attempt = 0;

    const connect = async () => {
      if (cancelled) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        const token = getAuthToken();
        const parsedHeaders: Record<string, string> = headersKey ? JSON.parse(headersKey) : {};
        const reqHeaders: Record<string, string> = {
          Accept: 'text/event-stream',
          ...parsedHeaders,
        };
        if (token) {
          reqHeaders.Authorization = `Bearer ${token}`;
        }

        const res = await fetch(url, {
          method: 'GET',
          headers: reqHeaders,
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `Stream returned HTTP ${res.status}`);
        }

        attempt = 0;
        if (!cancelled) {
          setError(null);
          setStatus('live');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(':')) continue;
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) continue;
            const rawJson = dataLines.join('\n');
            try {
              const parsed = JSON.parse(rawJson);
              if (eventName === 'error') {
                setError(parsed?.detail || 'Real-time stream encountered an error.');
              } else {
                setData(parsed as T);
                setLastUpdated(new Date());
                setError(null);
                setStatus('live');
              }
            } catch {
              // Ignore malformed heartbeat frames
            }
          }
        }

        if (!cancelled) {
          attempt += 1;
          setStatus('reconnecting');
          timerRef.current = setTimeout(connect, Math.min(12000, reconnectDelayMs * attempt));
        }
      } catch (err: any) {
        if (cancelled || err?.name === 'AbortError') return;
        attempt += 1;
        setError(err?.message || 'Real-time telemetry connection interrupted.');
        setStatus(attempt >= 4 ? 'error' : 'reconnecting');
        timerRef.current = setTimeout(connect, Math.min(15000, reconnectDelayMs * attempt));
      }
    };

    connect();

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [url, enabled, headersKey, reconnectDelayMs, nonce]);

  return { data, status, error, lastUpdated, reconnect };
}

