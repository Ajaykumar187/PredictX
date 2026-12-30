import { useEffect, useRef } from 'react';

export interface VisiblePollerOptions {
  intervalMs: number;
  isVisible?: () => boolean;
  onTick: (ctx: { reason: 'initial' | 'interval' | 'resume' }) => Promise<void> | void;
  minResumeGapMs?: number;
}

export interface VisiblePollerHandle {
  start: () => void;
  stop: () => void;
  trigger: (reason?: 'initial' | 'interval' | 'resume') => Promise<void>;
  handleVisibilityChange: () => void;
}

export function createVisiblePoller({
  intervalMs,
  isVisible = () => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'),
  onTick,
  minResumeGapMs = Math.min(intervalMs, 5_000),
}: VisiblePollerOptions): VisiblePollerHandle {
  let stopped = false;
  let inFlight = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let lastCompletedAt = 0;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const scheduleNext = () => {
    clearTimer();
    if (stopped) return;
    timerId = setTimeout(() => {
      if (stopped) return;
      if (isVisible()) {
        void trigger('interval');
      } else {
        scheduleNext();
      }
    }, intervalMs);
  };

  const trigger = async (reason: 'initial' | 'interval' | 'resume' = 'interval'): Promise<void> => {
    if (stopped || inFlight) return;
    if (reason !== 'initial' && !isVisible()) {
      scheduleNext();
      return;
    }

    clearTimer();
    inFlight = true;
    try {
      await onTick({ reason });
      lastCompletedAt = Date.now();
    } finally {
      inFlight = false;
      if (!stopped) {
        scheduleNext();
      }
    }
  };

  const handleVisibilityChange = () => {
    if (stopped || !isVisible()) return;
    const elapsed = Date.now() - lastCompletedAt;
    if (!inFlight && elapsed >= minResumeGapMs) {
      void trigger('resume');
    } else if (!inFlight && timerId === null) {
      scheduleNext();
    }
  };

  const start = () => {
    stopped = false;
    void trigger('initial');
  };

  const stop = () => {
    stopped = true;
    clearTimer();
  };

  return {
    start,
    stop,
    trigger,
    handleVisibilityChange,
  };
}

export function useVisiblePolling(
  onTick: (ctx: { reason: 'initial' | 'interval' | 'resume' }) => Promise<void> | void,
  intervalMs: number,
  enabled = true
) {
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  useEffect(() => {
    if (!enabled) return;

    const poller = createVisiblePoller({
      intervalMs,
      onTick: (ctx) => onTickRef.current(ctx),
    });

    poller.start();

    const onVisibility = () => poller.handleVisibilityChange();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibility);
    }

    return () => {
      poller.stop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisibility);
      }
    };
  }, [intervalMs, enabled]);
}
