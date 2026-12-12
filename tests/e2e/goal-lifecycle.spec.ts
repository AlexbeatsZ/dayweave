import { expect, test } from '@playwright/test';
import { emptyState } from '../../src/model';

test('experience cards and archived habits move between ongoing and completed on phone and desktop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((state) => {
    if (!localStorage.getItem('dayweave.v1'))
      localStorage.setItem('dayweave.v1', JSON.stringify(state));
  }, emptyState());
  await page.goto('/');
  await page.getByRole('button', { name: '手机目标', exact: true }).click();
  await expect(page.getByRole('tablist', { name: '目标子页面' }).getByRole('tab')).toHaveText([
    '进行',
    '完成',
  ]);
  await expect(page.locator('.goal-groups > .section-note')).toHaveCount(0);
  await page.getByRole('button', { name: '添加目标', exact: true }).first().click();
  await page.getByLabel('判定方式').selectOption('experience');
  await expect(page.getByLabel('周期', { exact: true })).toHaveCount(0);
  await page.getByLabel('目标名称').fill('先开始再优化');
  await page.getByLabel('介绍', { exact: true }).fill('先做两分钟。\n再决定是否继续。');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const card = page.locator('.goal-card').filter({ hasText: '先开始再优化' });
  await expect(card.locator('.goal-experience-text')).toHaveText('先做两分钟。\n再决定是否继续。');
  await expect(card.locator('.progress-track, .goal-card-status, .goal-check')).toHaveCount(0);
  await expect(page.locator('.goal-group > header')).not.toContainText('上期');
  await card.getByLabel('目标操作 先开始再优化').click();
  await page
    .getByRole('menu', { name: '目标操作 先开始再优化' })
    .getByRole('menuitem', { name: '归档目标', exact: true })
    .click();
  await expect(card).toHaveCount(0);
  await page.getByRole('tab', { name: '完成', exact: true }).click();
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: '添加目标', exact: true })).toHaveCount(0);
  await card.getByRole('button', { name: '编辑目标 先开始再优化', exact: true }).click();
  await page.getByLabel('介绍', { exact: true }).fill('已经养成，保留经验。');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByLabel('介绍', { exact: true })).toHaveValue('已经养成，保留经验。');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('tab', { name: '完成', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(card).toContainText('已经养成，保留经验。');
  await page.reload();
  await page.getByRole('button', { name: '目标', exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('tab', { name: '完成', exact: true }).click();
  await expect(card).toContainText('已经养成，保留经验。');
  await card.getByLabel('目标操作 先开始再优化').click();
  await page
    .getByRole('menu', { name: '目标操作 先开始再优化' })
    .getByRole('menuitem', { name: '恢复进行', exact: true })
    .click();
  await expect(card).toHaveCount(0);
  await page.getByRole('tab', { name: '进行', exact: true }).click();
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: '添加目标', exact: true }).click();
  await page.getByLabel('目标名称').fill('每天开始学习');
  await page.getByLabel('介绍', { exact: true }).fill('先把书翻开。\n长期说明单独放在这里。');
  await page.getByLabel('判定方式').selectOption('manual');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const manual = page.locator('.goal-card').filter({ hasText: '每天开始学习' });
  await expect(manual.locator('h3')).toHaveText('每天开始学习');
  await expect(manual.locator('.goal-description')).toHaveText(
    '先把书翻开。\n长期说明单独放在这里。',
  );
  await manual.getByRole('button', { name: '勾选今天 每天开始学习', exact: true }).click();
  await expect(manual).toBeVisible();
  await manual.getByLabel('目标操作 每天开始学习').click();
  await page
    .getByRole('menu', { name: '目标操作 每天开始学习' })
    .getByRole('menuitem', { name: '归档目标', exact: true })
    .click();
  await page.getByRole('tab', { name: '完成', exact: true }).click();
  await expect(manual).toBeVisible();
  await expect(manual.locator('.goal-check')).toHaveCount(0);
});
