/** The silent local motor protocol; timers are supplied by the watch/runtime adapter. */
export function createWakeGuard<TimerHandle>(
  vibrate: (options: { mode: 'long' }) => unknown,
  send: (reply: {
    protocol: 'gadgetbridge.wake_guard.v1';
    id: string;
    op: 'ready' | 'executed' | 'failed';
  }) => unknown,
  now: () => number,
  schedule: (callback: () => void, delay: number) => TimerHandle,
  unschedule: (handle: TimerHandle) => unknown,
): { receive(body: unknown): boolean; close(): void };
