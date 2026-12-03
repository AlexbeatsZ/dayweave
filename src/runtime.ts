import { useEffect, useSyncExternalStore } from 'react';
import { useStore } from './store';
import { applyTheme, refreshSystemPalette } from './theme';
import { store } from './store';
import { finishDueTimer } from './timelog/domain';

let clock = Date.now();
let interval: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const subscribeClock = (notify: () => void) => {
  listeners.add(notify);
  if (!interval) {
    clock = Date.now();
    interval = setInterval(() => {
      clock = Date.now();
      listeners.forEach((listener) => listener());
    }, 1000);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(interval);
      interval = undefined;
    }
  };
};
export function useClock() {
  return useSyncExternalStore(subscribeClock, () => clock);
}

export function useApplicationTheme() {
  const { data, loaded } = useStore();
  useEffect(() => {
    if (!loaded) return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => applyTheme(data.settings.theme, data.settings);
    apply();
    void refreshSystemPalette();
    media.addEventListener('change', apply);
    const refresh = () => {
      if (!document.hidden) void refreshSystemPalette();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('dayweave:system-palette', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      media.removeEventListener('change', apply);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('dayweave:system-palette', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [data.settings.theme, data.settings.colorSource, data.settings.themeColor, loaded]);
}

export function useCountdownCompletion() {
  const { data, loaded } = useStore(),
    clock = useClock();
  const timer = data.timelog.timer;
  useEffect(() => {
    if (
      !loaded ||
      timer?.runningSince == null ||
      timer.plannedEndAt == null ||
      clock < timer.plannedEndAt
    )
      return;
    void store
      .transact((state) => ({ ...state, timelog: finishDueTimer(state.timelog, Date.now()) }))
      .catch(() => {});
  }, [loaded, clock, timer?.id, timer?.runningSince, timer?.plannedEndAt]);
}
