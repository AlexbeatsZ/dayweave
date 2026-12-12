import { test, expect, type Locator } from '@playwright/test';
import { materialPreviewState, previewNow } from '../fixtures/material-preview';

test('Material surfaces, icons and task editing fit 360–1440px without loading remote assets', async ({
  page,
}) => {
  const remote: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:5178')) remote.push(request.url());
  });
  await page.clock.setFixedTime(previewNow);
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    materialPreviewState(),
  );
  await page.goto('/');
  await expect(page.locator('.material-expressive')).toBeVisible();
  for (const width of [360, 390, 700, 701, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const nav = page.getByRole('navigation', {
      name: width <= 700 ? '手机底部导航' : '主导航',
      exact: true,
    });
    await expect(nav.locator('.material-symbol svg')).toHaveCount(5);
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    const brand = page.locator('.app-brand');
    await expect(brand.locator('img, svg')).toHaveCount(0);
    if (width > 700) {
      await expect(brand).toBeVisible();
      await expect(brand.locator('strong')).toHaveText('时织');
      await expect(brand.locator('small')).toHaveText('Dayweave');
    } else await expect(brand).toBeHidden();
    await expect(page.locator('.phone-section-heading select')).toHaveCount(0);
    const button = await page.getByRole('button', { name: '新建任务', exact: true }).boundingBox();
    expect(button!.height).toBeGreaterThanOrEqual(48);
    expect(button!.x + button!.width).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: '新建任务', exact: true }).click();
    const save = page.getByRole('button', { name: '添加任务', exact: true });
    await expect(save).toBeVisible();
    await expect(page.getByLabel('任务优先级')).toHaveCount(0);
    if (width === 390)
      await page.screenshot({ path: '.local/preview/manual-order/task-editor-390.png' });
    await page.keyboard.press('Escape');
  }
  expect(remote).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`shared text roles have the same typography across pages at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(previewNow);
    await page.addInitScript(
      (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
      materialPreviewState(),
    );
    await page.goto('/');
    const mobile = width < 701;
    const nav = page.getByRole('navigation', { name: mobile ? '手机底部导航' : '主导航' });
    const primaryButton = (label: string) =>
      nav.getByRole('button', { name: mobile ? `手机${label}` : label, exact: true });
    const type = async (element: Locator, fontSize: number, lineHeight: number) => {
      await expect(element).toBeVisible();
      await expect(element).toHaveCSS('font-size', `${fontSize}px`);
      await expect(element).toHaveCSS('line-height', `${lineHeight}px`);
    };
    const openPage = async (label: string) => {
      const button = primaryButton(label);
      await type(button.locator('small'), 12, 16);
      await button.click();
      const heading = page.getByRole('heading', { level: 1, name: label, exact: true });
      await type(heading, 24, 32);
    };

    await openPage('待办');
    await type(page.locator('.phone-section-heading h2'), 16, 24);
    await type(page.locator('.task-title', { hasText: '整理量子化学课堂笔记' }), 16, 24);
    await type(page.locator('.task-meta').first(), 12, 16);

    await openPage('记录');
    await page.getByRole('tab', { name: '时间线' }).click();
    await type(page.locator('.phone-timeline-day > h2').first(), 16, 24);
    await type(page.locator('[data-record-id="study-record"] .card-content h3'), 16, 24);
    await type(page.locator('[data-record-id="study-record"] .record-note'), 14, 20);
    await type(page.getByRole('button', { name: /^填满上方空闲时间/ }).first(), 14, 20);
    await page.getByRole('tab', { name: '计时' }).click();
    await type(page.getByRole('heading', { name: '选择活动' }), 16, 24);
    await type(page.locator('.activity-text > strong').first(), 14, 20);
    await type(page.locator('.activity-create-label').first(), 14, 20);

    await openPage('目标');
    await type(page.getByRole('heading', { name: '经验', exact: true }), 16, 24);
    await type(page.getByRole('heading', { name: '先开始，再优化' }), 16, 24);
    await type(page.locator('.goal-experience-text'), 14, 20);

    await openPage('安排');
    await type(page.locator('.calendar-toolbar h2'), 16, 24);

    await openPage('统计');
    await type(page.getByRole('heading', { name: '每日待办' }), 16, 24);

    if (mobile) await page.getByRole('button', { name: '打开导航', exact: true }).click();
    await page.getByRole('button', { name: '设置与同步', exact: true }).click();
    const settings = page.getByRole('dialog', { name: '设置', exact: true });
    await type(settings.getByRole('heading', { name: '设置', exact: true }), 24, 32);
    await type(settings.getByRole('heading', { name: '外观', exact: true }), 16, 24);
    await type(settings.locator('.settings-nav button').first(), 12, 16);
    await type(settings.getByLabel('日程时区', { exact: true }), 16, 24);
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 640 });
      const categories = settings.getByRole('navigation', { name: '设置分类' });
      await expect(categories.getByRole('button')).toHaveCount(5);
      expect(await categories.evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
      const labelsFit = await categories.getByRole('button').evaluateAll((buttons) =>
        buttons.every((button) => {
          const range = document.createRange();
          range.selectNodeContents(button.querySelector('span')!);
          const label = range.getBoundingClientRect();
          const column = button.getBoundingClientRect();
          return label.left >= column.left && label.right <= column.right;
        }),
      );
      expect(labelsFit).toBe(true);
    }
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the actual loading state morphs and stops its spatial motion with preference ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript((state) => {
      Object.assign(window, {
        clearlist: {
          onBeforeClose: () => {},
          readyToClose: () => {},
          load: () =>
            new Promise((resolve) =>
              Object.assign(window, {
                finishMaterialLoad: () =>
                  resolve({ state, recovered: false, path: 'isolated-preview' }),
              }),
            ),
        },
      });
    }, materialPreviewState());
    await page.goto('/');
    const indicator = page.getByRole('progressbar', { name: '正在打开你的安排' });
    await expect(indicator).toBeVisible();
    const first = await indicator.locator('path').getAttribute('d');
    expect(first!.length).toBeGreaterThan(30);
    const size = await indicator.boundingBox();
    expect(size!.width).toBe(48);
    expect(size!.height).toBe(48);
    await expect(indicator).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(indicator).toHaveCSS('border-width', '0px');
    if (reducedMotion === 'reduce') {
      await page.waitForTimeout(700); // Observe the absence of RAF motion over a complete morph interval.
      expect(await indicator.locator('path').getAttribute('d')).toBe(first);
    } else {
      await expect.poll(() => indicator.locator('path').getAttribute('d')).not.toBe(first);
    }
    await page.evaluate(() =>
      (window as unknown as { finishMaterialLoad: () => void }).finishMaterialLoad(),
    );
    await expect(indicator).toHaveCount(0);
    await expect(page.locator('.material-expressive')).toBeVisible();
  });
}

test('startup loading has no colored container and follows cached default, custom and system palettes', async ({
  browser,
}) => {
  for (const source of ['default', 'custom', 'system'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      });
      try {
        await context.addInitScript(() => {
          Object.assign(window, {
            clearlist: {
              load: () => new Promise(() => {}),
              onBeforeClose: () => {},
              readyToClose: () => {},
            },
          });
        });
        const page = await context.newPage();
        await page.goto('/');
        const expected = await page.evaluate(
          async ({ theme, source }) => {
            const modulePath = '/src/material/palette.ts';
            const { createPalette } = await import(/* @vite-ignore */ modulePath);
            const colors = createPalette(source === 'default' ? '#3f5f90' : '#00857d');
            localStorage.setItem('dayweave.appearance', theme);
            localStorage.setItem(
              'dayweave.palette',
              JSON.stringify({ colors, colorSource: source, themeColor: '#00857d' }),
            );
            return colors[theme].primary as string;
          },
          { theme, source },
        );
        await page.reload();
        const indicator = page.getByRole('progressbar', { name: '正在打开你的安排' });
        await expect(indicator).toBeVisible();
        await expect(indicator).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(indicator).toHaveCSS('border-width', '0px');
        const rgb = expected
          .slice(1)
          .match(/../g)!
          .map((part) => parseInt(part, 16));
        await expect(indicator).toHaveCSS('color', `rgb(${rgb.join(', ')})`);
        await expect(indicator.locator('path')).toHaveCSS('fill', `rgb(${rgb.join(', ')})`);
        await page.screenshot({ path: `.local/preview/loading/${source}-${theme}.png` });
      } finally {
        await context.close();
      }
    }
  }
});

for (const [width, theme] of [
  [320, 'light'],
  [390, 'dark'],
  [701, 'light'],
  [1440, 'light'],
] as const) {
  test(`arrangement modes stay visible and remember separate views at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime(previewNow);
    await page.addInitScript(
      (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
      materialPreviewState(theme),
    );
    await page.goto('/');
    await page
      .getByRole('button', { name: width <= 700 ? '手机安排' : '安排', exact: true })
      .click();
    const modes = page.getByRole('radiogroup', { name: '安排模式' });
    const tasks = modes.getByRole('radio', { name: '待办' });
    const events = modes.getByRole('radio', { name: '日程' });
    const month = page.getByRole('tab', { name: '月视图' });
    const week = page.getByRole('tab', { name: '周视图' });
    await expect(tasks).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(month).toHaveAttribute('aria-selected', 'true');
    const loaded = await page.evaluate(async () => {
      const faces = await document.fonts.load('500 14px "Roboto Flex"', '2026');
      return faces.some((face) => face.status === 'loaded');
    });
    expect(loaded).toBe(true);
    for (const label of [modes.getByText('待办'), modes.getByText('日程'), month, week]) {
      await expect(label).toHaveCSS('font-size', '14px');
      await expect(label).toHaveCSS('line-height', '20px');
      await expect(label).toBeInViewport({ ratio: 1 });
      const rect = (await label.boundingBox())!;
      expect(rect.height).toBe(48);
      expect(rect.width).toBeGreaterThanOrEqual(48);
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const controls = page.locator('.arrangement-controls');
    expect(await controls.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({
      path: `.local/preview/arrangements/tasks-${width}-${theme}.png`,
      animations: 'disabled',
    });
    await tasks.press('ArrowRight');
    await expect(events).toBeChecked();
    await expect(events).toBeFocused();
    await expect(week).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: '日程安排' })).toBeVisible();
    await page.screenshot({
      path: `.local/preview/arrangements/modes-${width}-${theme}.png`,
      animations: 'disabled',
    });
    await month.click();
    await tasks.check();
    await week.click();
    await events.check();
    await expect(month).toHaveAttribute('aria-selected', 'true');
    await tasks.check();
    await expect(week).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: '待办安排' })).toBeVisible();
  });
}
