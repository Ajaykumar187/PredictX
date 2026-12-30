import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVisiblePoller } from '../src/utils/livePolling';

describe('livePolling (Visible Poller)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('schedules the next tick only after async work finishes and avoids overlap', async () => {
    vi.useFakeTimers();

    const reasons: string[] = [];
    const pendingResolvers: Array<() => void> = [];

    const poller = createVisiblePoller({
      intervalMs: 15_000,
      isVisible: () => true,
      onTick: ({ reason }) =>
        new Promise<void>((resolve) => {
          reasons.push(reason);
          pendingResolvers.push(resolve);
        }),
    });

    poller.start();
    expect(reasons).toEqual(['initial']);

    await poller.trigger('interval');
    expect(reasons).toEqual(['initial']);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(reasons).toEqual(['initial']);

    pendingResolvers.shift()?.();
    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(14_900);
    expect(reasons).toEqual(['initial']);

    await vi.advanceTimersByTimeAsync(200);
    expect(reasons).toEqual(['initial', 'interval']);

    pendingResolvers.shift()?.();
    poller.stop();
  });

  it('pauses interval ticks when hidden and triggers immediate catch-up when visible again', async () => {
    vi.useFakeTimers();

    let visible = true;
    const reasons: string[] = [];

    const poller = createVisiblePoller({
      intervalMs: 15_000,
      minResumeGapMs: 5_000,
      isVisible: () => visible,
      onTick: async ({ reason }) => {
        reasons.push(reason);
      },
    });

    poller.start();
    await Promise.resolve();
    expect(reasons).toEqual(['initial']);

    visible = false;
    await vi.advanceTimersByTimeAsync(45_000);
    expect(reasons).toEqual(['initial']);

    visible = true;
    poller.handleVisibilityChange();
    await Promise.resolve();
    expect(reasons).toEqual(['initial', 'resume']);

    poller.stop();
  });
});
