import { expect, test, type Page } from '@playwright/test';
import type { AppState } from '../../src/model';
import { materialPreviewState, previewNow } from '../fixtures/material-preview';

async function openTimeline(page: Page) {
  await page.clock.setFixedTime(previewNow);
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    materialPreviewState(),
  );
  await page.goto('/');
  await page.getByRole('button', { name: '记录', exact: true }).click();
}

test('record confirmation stays open through a failed write and retries the queued deletion from recovery', async ({
  page,
}) => {
  await openTimeline(page);
  await page.evaluate(() => {
    Object.assign(window, {
      clearlist: {
        save: async () => {
          localStorage.setItem('record-test-write-count', '1');
          await new Promise((_, reject) => {
            window.addEventListener(
              'record-test-fail-write',
              () => reject(new Error('测试保存失败')),
              {
                once: true,
              },
            );
          });
        },
      },
    });
  });
  await page.getByRole('button', { name: '记录操作 阅读', exact: true }).click();
  await page.getByRole('menuitem', { name: '删除记录', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '删除记录', exact: true });
  const deleteRecord = dialog.getByRole('button', { name: '删除记录', exact: true });
  await expect(deleteRecord).toHaveClass(/\bm3-action-danger\b/);
  await deleteRecord.click();
  await expect(dialog.getByRole('button', { name: '正在保存…', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '关闭对话框', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  const backAllowed = await page.evaluate(() =>
    document.dispatchEvent(new Event('clearlist:back', { cancelable: true })),
  );
  expect(backAllowed).toBe(false);
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('record-test-fail-write')));
  await expect(dialog.getByRole('alert')).toContainText('测试保存失败');
  await expect(deleteRecord).toBeDisabled();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.evaluate(() => {
    window.clearlist!.save = async (state) => {
      const attempts = localStorage.getItem('record-test-write-count');
      localStorage.setItem('record-test-write-count', String(Number(attempts) + 1));
      localStorage.setItem('dayweave.v1', JSON.stringify(state));
    };
  });
  await page.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect(page.locator('.error-banner')).toHaveCount(0);
  const writes = await page.evaluate(() => ({
    attempts: Number(localStorage.getItem('record-test-write-count')),
    deletedAt: (JSON.parse(localStorage.getItem('dayweave.v1')!) as AppState).timelog.records.find(
      ({ id }) => id === 'reading-record',
    )?.deletedAt,
  }));
  expect(writes).toEqual({ attempts: 2, deletedAt: previewNow });
});

test('a stale gap confirmation shows its error in the dialog and can be reopened against the latest record', async ({
  page,
}) => {
  await openTimeline(page);
  const trigger = page.getByRole('button', { name: '填满上方空闲时间 阅读', exact: true });
  await trigger.click();
  await page.evaluate(async () => {
    const modulePath = '/src/store.ts';
    const { store } = await import(modulePath);
    await store.transact((state: AppState) => ({
      ...state,
      timelog: {
        ...state.timelog,
        records: state.timelog.records.map((record) =>
          record.id === 'reading-record'
            ? { ...record, note: '已由另一处修改', updatedAt: Date.now() }
            : record,
        ),
      },
    }));
  });
  const dialog = page.getByRole('dialog', { name: '填满上方空闲时间', exact: true });
  const fillGap = dialog.getByRole('button', { name: '填满空闲时间', exact: true });
  await expect(fillGap).toHaveClass(/\bm3-action-filled\b/);
  await fillGap.click();
  await expect(dialog.getByRole('alert')).toHaveText('记录已发生变化，请重新查看时间线。');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await fillGap.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('已填满空闲时间');
});
