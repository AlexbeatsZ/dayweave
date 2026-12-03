import { test, expect, type Locator } from '@playwright/test';
import { materialPreviewState, previewNow } from '../fixtures/material-preview';

async function expectContained(dialog: Locator) {
  await expect(dialog).toBeVisible();
  const layout = await dialog.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return {
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
      outside: [...element.querySelectorAll<HTMLElement>('input, select, textarea, button')]
        .filter((field) => {
          if (!field.getClientRects().length) return false;
          const rect = field.getBoundingClientRect();
          return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
        })
        .map((field) => field.getAttribute('aria-label') || field.textContent || field.tagName),
    };
  });
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width + 1);
  expect(layout.outside).toEqual([]);
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeInViewport();
}

for (const theme of ['light', 'dark'] as const) {
  test(`record add/edit fields and save fit without horizontal scrolling in ${theme}`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(previewNow);
    const state = materialPreviewState(theme);
    state.timelog.records[0].spans[0].start += 123;
    state.timelog.records[0].spans[0].end += 456;
    await page.addInitScript(
      (data) => localStorage.setItem('dayweave.v1', JSON.stringify(data)),
      state,
    );
    await page.goto('/');
    await page
      .getByRole('navigation', { name: '主导航', exact: true })
      .getByRole('button', { name: '记录', exact: true })
      .click();
    await page.getByRole('button', { name: '添加记录', exact: true }).click();
    const add = page.getByRole('dialog', { name: '添加记录', exact: true });
    await add.getByLabel('描述', { exact: true }).fill('跨断点保留记录草稿');
    for (const width of [1440, 900, 701, 700, 390, 320]) {
      await page.setViewportSize({ width, height: width > 700 ? 960 : 844 });
      await expectContained(add);
      await expect(add.getByLabel('描述', { exact: true })).toHaveValue('跨断点保留记录草稿');
      if ([1440, 701, 390].includes(width))
        await page.screenshot({ path: `.local/preview/record-layout/${theme}-add-${width}.png` });
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '编辑学习记录', exact: true }).click();
    const edit = page.getByRole('dialog', { name: '编辑记录', exact: true });
    const start = await edit.getByLabel('开始时间', { exact: true }).inputValue();
    const end = await edit.getByLabel('结束时间', { exact: true }).inputValue();
    for (const width of [320, 390, 700, 701, 900, 1440]) {
      await page.setViewportSize({ width, height: width > 700 ? 960 : 844 });
      await expectContained(edit);
    }
    await edit.getByRole('button', { name: '保存', exact: true }).click();
    await expect(edit).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('dayweave.v1')!).timelog.records.find(
            (record: { id: string }) => record.id === 'study-record',
          ).spans,
      ),
    ).toEqual(state.timelog.records[0].spans);
    await page.getByRole('button', { name: '编辑学习记录', exact: true }).click();
    const reopened = page.getByRole('dialog', { name: '编辑记录', exact: true });
    await expect(reopened.getByLabel('开始时间', { exact: true })).toHaveValue(start);
    await expect(reopened.getByLabel('结束时间', { exact: true })).toHaveValue(end);
  });
}
