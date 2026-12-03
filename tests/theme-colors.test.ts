import test from 'node:test';
import assert from 'node:assert/strict';
import { createPalette, resolvePalette } from '../src/material/palette';
import { materialColors } from '../src/material/colors';
import { emptyState, stateSchema } from '../src/model';
import { diffState, applyDelta } from '../src/state-delta';
import { toDocument, fromDocument } from '../src/sync/document';
import { settingsPatchSchema } from '../src/api-contract';
import { FileStore } from '../electron/storage';
import { StateService } from '../electron/state-service';
import { startApi } from '../electron/api';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('custom seeds generate legible complete light/dark roles and default tokens remain identical', () => {
  assert.deepEqual(createPalette(), materialColors);
  for (const seed of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#6750a4']) {
    for (const colors of Object.values(createPalette(seed))) {
      for (const [foreground, background] of [
        ['onPrimary', 'primary'],
        ['onSurface', 'surface'],
        ['onPrimaryContainer', 'primaryContainer'],
      ] as const) {
        // WCAG luminance of actual rendered hex values, independent of HCT implementation.
        const luminance = (hex: string) => {
          const channels = [1, 3, 5]
            .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
          return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        };
        const a = luminance(colors[foreground]),
          b = luminance(colors[background]);
        assert.ok(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
          `${seed} ${foreground}`,
        );
      }
    }
  }
  assert.deepEqual(createPalette('bad'), createPalette());
});

test('system roles are local, custom overrides them and missing/invalid roles fall back', () => {
  const system = {
    source: 'android' as const,
    seed: '#006a67',
    light: { primary: '#123456', onPrimary: 'invalid' },
  };
  const colors = resolvePalette({ colorSource: 'system' }, system);
  assert.equal(colors.light.primary, '#123456');
  assert.equal(colors.light.onPrimary, createPalette(system.seed).light.onPrimary);
  assert.deepEqual(
    resolvePalette({ colorSource: 'custom', themeColor: '#6750a4' }, system),
    createPalette('#6750a4'),
  );
  assert.deepEqual(
    resolvePalette({ colorSource: 'system' }, { source: 'unavailable' }),
    createPalette(),
  );
});

test('appearance preferences round trip through API schema, delta and sync without resetting unrelated fields', () => {
  const before = emptyState();
  before.settings.timeZone = 'America/Los_Angeles';
  const patch = settingsPatchSchema.parse({ colorSource: 'custom', themeColor: '#6750a4' });
  assert.deepEqual(Object.keys(patch).sort(), ['colorSource', 'themeColor']);
  const after = stateSchema.parse({ ...before, settings: { ...before.settings, ...patch } });
  assert.deepEqual(applyDelta(before, diffState(before, after)), after);
  assert.deepEqual(fromDocument(toDocument(after), before).settings, after.settings);
  assert.equal(after.settings.timeZone, before.settings.timeZone);
  assert.throws(() => settingsPatchSchema.parse({ themeColor: 'red' }));
  assert.throws(() => settingsPatchSchema.parse({ colorSource: 'wallpaper' }));
});

test('headless settings API saves color preferences without changing time zone or brightness', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-theme-'));
  const service = new StateService(new FileStore(directory));
  const api = await startApi(service, 0);
  const request = async (method: string, body?: unknown) => {
    const response = await fetch(api.info.url + '/settings', {
      method,
      headers: { Authorization: `Bearer ${api.info.token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, data: (await response.json()).data };
  };
  try {
    assert.equal(
      (await request('PATCH', { timeZone: 'America/Los_Angeles', theme: 'dark' })).status,
      200,
    );
    assert.equal(
      (await request('PATCH', { colorSource: 'custom', themeColor: '#6750a4' })).status,
      200,
    );
    const settings = (await request('GET')).data;
    assert.equal(settings.timeZone, 'America/Los_Angeles');
    assert.equal(settings.theme, 'dark');
    assert.equal(settings.themeColor, '#6750a4');
    assert.equal(settings.colorSource, 'custom');
    assert.equal((await request('PATCH', { themeColor: '#bad' })).status, 400);
    const disk = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'));
    assert.deepEqual(disk.settings, settings);
  } finally {
    await api.close();
    service.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});
