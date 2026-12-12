import { test, expect } from '@playwright/test';
import { emptyState } from '../../src/model';

type UsageHarness = {
  manual: number;
  automatic: number;
  setAppActive: (isActive: boolean) => void;
};

test('pending automatic upload cannot stall foreground manual retries or queue duplicate uploads', async ({
  page,
}) => {
  const start = Date.parse('2026-10-27T12:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.addInitScript((state) => {
    const files: Record<string, string> = { 'data.json': JSON.stringify(state) };
    const appStateListeners = new Map<string, (state: { isActive: boolean }) => void>();
    let nextCallbackId = 0;
    const counters: UsageHarness = {
      manual: 0,
      automatic: 0,
      setAppActive(isActive) {
        if (!appStateListeners.size) throw new Error('No Android app state listeners registered');
        for (const listener of appStateListeners.values()) listener({ isActive });
      },
    };
    Object.assign(window, {
      __usageCounters: counters,
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [
          {
            name: 'DayweaveFiles',
            methods: ['read', 'write', 'deviceInfo', 'appearance', 'usage', 'discoverSync'].map(
              (name) => ({ name, rtype: 'promise' }),
            ),
          },
          {
            name: 'App',
            methods: [
              { name: 'addListener', rtype: 'callback' },
              ...['getLaunchUrl', 'removeListener'].map((name) => ({ name, rtype: 'promise' })),
            ],
          },
        ],
        nativePromise: async (
          plugin: string,
          method: string,
          options: Record<string, string> = {},
        ) => {
          if (plugin === 'App') {
            if (method === 'removeListener') appStateListeners.delete(options.callbackId);
            return {};
          }
          if (method === 'read') return { content: files[options.name] ?? null };
          if (method === 'write') {
            files[options.name] = options.content;
            return;
          }
          if (method === 'deviceInfo') return { name: 'Test Android' };
          if (method === 'appearance') return;
          if (method === 'discoverSync') return { peers: [] };
          if (method === 'usage' && options.action === 'sync') {
            counters.automatic++;
            return new Promise(() => {});
          }
          throw new Error('Unsupported synthetic native request');
        },
        nativeCallback: (
          _plugin: string,
          _method: string,
          { eventName }: { eventName: string },
          callback: (state: { isActive: boolean }) => void,
        ) => {
          const callbackId = String(++nextCallbackId);
          if (eventName === 'appStateChange') appStateListeners.set(callbackId, callback);
          return callbackId;
        },
      },
    });
  }, emptyState());
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/native-mobile/);
  await expect(page.getByRole('button', { name: '新建任务', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/src/sync/client.ts';
    const { SyncClient } = await import(modulePath);
    SyncClient.prototype.now = async function () {
      (window as unknown as { __usageCounters: UsageHarness }).__usageCounters.manual++;
      return { mode: 'client', name: 'Test Android', connected: false, error: 'Synthetic offline' };
    };
  });

  async function expectCounts(manual: number) {
    const counts = await page.evaluate(() => {
      const { manual, automatic } = (window as unknown as { __usageCounters: UsageHarness })
        .__usageCounters;
      return { manual, automatic };
    });
    expect(counts).toEqual({ manual, automatic: 1 });
  }
  await page.clock.runFor(1000);
  await expectCounts(1);
  await page.clock.runFor(3000);
  await expectCounts(1); // failed poll backs off instead of sending again every two seconds
  await page.clock.runFor(3000);
  await expectCounts(2);
  await page.clock.runFor(10000);
  await expectCounts(3);

  await page.clock.runFor(3000);
  await expectCounts(3);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.clock.runFor(200);
  await expectCounts(4); // coming online bypasses the delay, with the first upload still pending

  await page.evaluate(() => {
    (window as unknown as { __usageCounters: UsageHarness }).__usageCounters.setAppActive(false);
    window.dispatchEvent(new Event('online'));
  });
  await page.clock.runFor(35000);
  await expectCounts(4);
  await page.evaluate(() => {
    (window as unknown as { __usageCounters: UsageHarness }).__usageCounters.setAppActive(true);
  });
  await page.clock.runFor(200);
  await expectCounts(5);
});
