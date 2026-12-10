import { test, expect } from '@playwright/test';
import { stateWithActivities } from '../fixtures/activities';
import { newPlanGroup, newTask } from '../../src/model';

const day = '2026-12-09';
for (const width of [390, 1440])
  for (const theme of ['light', 'dark'] as const) {
    test(`one task keeps morning facts and afternoon remaining work at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 960 });
      await page.clock.setFixedTime(new Date(`${day}T09:00:00+08:00`));
      const state = stateWithActivities();
      state.settings.theme = theme;
      state.settings.dayStartsAt = '04:00';
      const morning = newPlanGroup(day, { title: '上午', from: '08:00', until: '12:00', order: 0 });
      const afternoon = newPlanGroup(day, {
        title: '下午',
        from: '13:00',
        until: '18:00',
        order: 1,
      });
      state.planGroups = [morning, afternoon];
      state.tasks = [
        newTask('量子化学复习', {
          dates: { [day]: [morning.id, afternoon.id] },
          subtasks: ['1', '2', '3'].map((id) => ({ id, title: `章节 ${id}`, done: false })),
        }),
      ];
      await page.addInitScript((state) => {
        if (!localStorage.getItem('dayweave.v1'))
          localStorage.setItem('dayweave.v1', JSON.stringify(state));
      }, state);
      await page.goto('/');
      const am = page.getByRole('region', { name: '时段 上午', exact: true });
      const pm = page.getByRole('region', { name: '时段 下午', exact: true });
      await am.getByRole('checkbox', { name: '子任务 章节 1', exact: true }).click();
      await am.getByRole('checkbox', { name: '子任务 章节 2', exact: true }).click();
      await expect(am.getByRole('checkbox', { name: '子任务 章节 1', exact: true })).toBeChecked();
      await expect(pm.getByRole('checkbox', { name: '子任务 章节 1', exact: true })).toHaveCount(0);
      await expect(pm.getByRole('checkbox', { name: '子任务 章节 2', exact: true })).toHaveCount(0);
      await expect(pm.getByRole('checkbox', { name: '子任务 章节 3', exact: true })).toBeVisible();
      await page.clock.setFixedTime(new Date(`${day}T14:00:00+08:00`));
      await expect(am.getByRole('checkbox', { name: '子任务 章节 1', exact: true })).toBeDisabled();
      await expect(am.getByRole('checkbox', { name: '子任务 章节 3', exact: true })).toHaveCount(0);
      await page.reload();
      await expect(am.getByRole('checkbox', { name: '子任务 章节 2', exact: true })).toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `.local/preview/task-slots/tasks-${width}-${theme}.png`,
        animations: 'disabled',
      });
      await pm.getByRole('checkbox', { name: '子任务 章节 3', exact: true }).click();
      await expect(pm.getByRole('checkbox', { name: '子任务 章节 3', exact: true })).toBeChecked();
      await expect(am.getByRole('checkbox', { name: '子任务 章节 1', exact: true })).toBeChecked();
      const saved = await page.evaluate(
        () => JSON.parse(localStorage.getItem('dayweave.v1')!).tasks[0],
      );
      expect(
        saved.subtasks.map(
          (child: { history: { planGroupId: string }[] }) => child.history[0].planGroupId,
        ),
      ).toEqual([morning.id, morning.id, afternoon.id]);
    });
  }

test('presets create clock ranges and the editor selects multiple slots without replacing the first', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(`${day}T09:00:00+08:00`));
  const state = stateWithActivities();
  state.settings.dayStartsAt = '04:00';
  await page.addInitScript(
    (state) => localStorage.setItem('dayweave.v1', JSON.stringify(state)),
    state,
  );
  await page.goto('/');
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  const form = page.getByRole('dialog', { name: '新建任务', exact: true });
  await form.getByLabel('新任务标题').fill('分时复习');
  for (const title of ['上午', '下午']) {
    await form.getByRole('button', { name: `新建 ${day} 时段`, exact: true }).click();
    const group = page.getByRole('dialog', { name: '新的时段', exact: true });
    await group
      .getByRole('group', { name: '预设时段', exact: true })
      .getByRole('button', { name: new RegExp(`^${title}`) })
      .click();
    await expect(group.getByLabel('时段开始时间')).not.toHaveValue('');
    await expect(group.getByLabel('时段结束时间')).not.toHaveValue('');
    await group.getByRole('button', { name: '创建时段', exact: true }).click();
  }
  const choices = form.getByRole('group', { name: `${day} 时段`, exact: true });
  await expect(choices.locator('button[aria-pressed="true"]')).toHaveCount(2);
  await page.screenshot({ path: '.local/preview/task-slots/editor.png', animations: 'disabled' });
  await form.getByRole('button', { name: '添加任务', exact: true }).click();
  await expect(page.getByTestId('task-row')).toHaveCount(2);
});
