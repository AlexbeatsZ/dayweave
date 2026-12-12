import { test, expect } from '@playwright/test';
import { materialPreviewState } from '../fixtures/material-preview';

test('custom and native palettes update complete surfaces, survive reload and resolve per device', async ({
  page,
}) => {
  await page.addInitScript((state) => {
    if (!localStorage.getItem('dayweave.v1'))
      localStorage.setItem('dayweave.v1', JSON.stringify(state));
    Object.assign(window, {
      nativeSeed: '#006a67',
      clearlist: {
        platform: 'android',
        load: async () => ({
          state: JSON.parse(localStorage.getItem('dayweave.v1')!),
          recovered: false,
          path: 'isolated',
        }),
        save: async (value: unknown) => localStorage.setItem('dayweave.v1', JSON.stringify(value)),
        onBeforeClose: () => {},
        readyToClose: () => {},
        systemPalette: async () => ({
          source: 'android',
          seed: (window as unknown as { nativeSeed: string }).nativeSeed,
        }),
      },
    });
  }, materialPreviewState());
  await page.goto('/');
  await page.getByRole('button', { name: '设置与同步', exact: true }).click();
  const sources = page.getByRole('radiogroup', { name: '主题配色', exact: true });
  const customSource = sources.getByRole('radio', { name: '自定义', exact: true });
  const systemSource = sources.getByRole('radio', { name: '系统配色', exact: true });
  const primary = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim(),
    );
  const original = await primary();
  await customSource.check();
  await page.getByRole('button', { name: '主题色 #6750a4', exact: true }).click();
  await expect.poll(primary).not.toBe(original);
  const custom = await primary();
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect.poll(primary).not.toBe(custom);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '设置与同步', exact: true }).click();
  await expect(customSource).toBeChecked();
  await page.getByRole('button', { name: '浅色', exact: true }).click();
  await expect.poll(primary).toBe(custom);
  await systemSource.check();
  await expect(systemSource).toBeChecked();
  await expect(
    page.getByText('使用此设备的系统动态配色。更换系统配色后会自动更新。'),
  ).toBeVisible();
  await expect.poll(primary).not.toBe(custom);
  const native = await primary();
  await page.evaluate(() => {
    Object.assign(window, { nativeSeed: '#984061' });
    window.dispatchEvent(new Event('dayweave:system-palette'));
  });
  await expect.poll(primary).not.toBe(native);
  await page.evaluate(() => {
    window.clearlist!.systemPalette = async () => ({ source: 'unavailable' });
    window.dispatchEvent(new Event('dayweave:system-palette'));
  });
  await expect.poll(primary).toBe(original);
  await expect(page.getByText('此环境暂不提供系统配色，当前使用默认配色。')).toBeVisible();
});

test('theme source keyboard navigation keeps the selected label on one line at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    materialPreviewState(),
  );
  await page.goto('/');
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await page.getByRole('button', { name: '设置与同步', exact: true }).click();

  const sources = page.getByRole('radiogroup', { name: '主题配色', exact: true });
  const defaultSource = sources.getByRole('radio', { name: '默认', exact: true });
  const systemSource = sources.getByRole('radio', { name: '系统配色', exact: true });
  await expect(defaultSource).toBeChecked();
  await defaultSource.press('ArrowRight');
  await expect(systemSource).toBeFocused();
  await expect(systemSource).toBeChecked();
  await expect(page.getByText('此环境暂不提供系统配色，当前使用默认配色。')).toBeVisible();

  const selectedLabel = sources.getByText('系统配色', { exact: true });
  await expect(selectedLabel).toBeInViewport({ ratio: 1 });
  expect(
    await selectedLabel.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element.lastChild!);
      const bounds = element.getBoundingClientRect();
      const visibleText = text.getBoundingClientRect();
      return {
        lines: text.getClientRects().length,
        fits: visibleText.left >= bounds.left && visibleText.right <= bounds.right,
        height: bounds.height,
      };
    }),
  ).toEqual({ lines: 1, fits: true, height: 48 });
  expect(await sources.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );

  await systemSource.press('ArrowLeft');
  await expect(defaultSource).toBeFocused();
  await expect(defaultSource).toBeChecked();
});

test('goal list and editor retain readable geometry, one surface and reachable actions on compact screens', async ({
  page,
}) => {
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    materialPreviewState(),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '手机目标', exact: true }).click();
  const grid = page.locator('.goal-grid').last();
  expect(
    await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
  ).toBe(1);
  await page.getByRole('button', { name: '编辑目标 先开始，再优化', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑目标' });
  const backgrounds = await dialog.evaluate((el) =>
    [el, el.querySelector('header')!, el.querySelector('footer')!].map(
      (node) => getComputedStyle(node).backgroundColor,
    ),
  );
  expect(new Set(backgrounds).size).toBe(1);
  expect(
    await dialog.getByLabel('目标名称').evaluate((el) => el.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(56);
  await dialog.getByLabel('介绍').fill('长内容保持在介绍里，标题仍然简短。');
  await page.setViewportSize({ width: 390, height: 500 });
  const save = dialog.getByRole('button', { name: '保存', exact: true });
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('长内容保持在介绍里，标题仍然简短。')).toBeVisible();
});

test('activity choices use category icons without nested background blocks', async ({ page }) => {
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    materialPreviewState('dark'),
  );
  await page.goto('/');
  await page.getByRole('button', { name: '记录', exact: true }).click();
  await page.getByRole('tab', { name: '计时', exact: true }).click();
  const tile = page.getByRole('button', { name: '开始 学习', exact: true });
  const colors = await tile.evaluate((el) =>
    [el, el.querySelector('.activity-mark')!].map((node) => getComputedStyle(node).backgroundColor),
  );
  expect(colors).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  await tile.hover();
  await expect
    .poll(() => tile.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe('rgba(0, 0, 0, 0)');
});
