import { test, expect } from '@playwright/test';
import { stateWithActivities } from '../fixtures/activities';
import { newPlanGroup, newTask } from '../../src/model';
import { setTaskDone } from '../../src/task-domain';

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

test('slot controls show current parent and child progress after reopening through the editor', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 960 });
  const at = async (time: string) => page.clock.setFixedTime(new Date(`${day}T${time}:00+08:00`));
  await at('09:00');
  const state = stateWithActivities();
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
      subtasks: [{ id: 'reading', title: '读完第一章', done: false }],
    }),
  ];
  await page.addInitScript(
    (value) => localStorage.setItem('dayweave.v1', JSON.stringify(value)),
    state,
  );
  await page.goto('/');
  const am = page.getByRole('region', { name: '时段 上午', exact: true });
  const pm = page.getByRole('region', { name: '时段 下午', exact: true });
  const parent = am.getByRole('checkbox', { name: '完成 量子化学复习', exact: true });
  const child = am.getByRole('checkbox', { name: '子任务 读完第一章', exact: true });
  const editor = page.getByRole('dialog', { name: '编辑任务' });
  const reopenInEditor = async (time: string) => {
    await at(time);
    await am.getByRole('button', { name: '编辑 量子化学复习', exact: true }).click();
    const draft = editor.getByRole('checkbox', { name: '子任务 读完第一章', exact: true });
    await expect(draft).toBeChecked();
    await draft.click();
    await editor.getByRole('button', { name: '保存任务', exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect(child).not.toBeChecked();
    await expect(parent).not.toBeChecked();
    await expect(am.getByText('本时段曾完成', { exact: true })).toHaveCount(1);
    await expect(am.getByText('· 本时段曾完成', { exact: true })).toBeVisible();
    await expect(pm.getByText(/曾完成/)).toHaveCount(0);
  };
  await child.click();
  await expect(parent).toBeChecked();
  await reopenInEditor('09:10');
  await page.getByRole('button', { name: '关闭提示', exact: true }).click();
  await page.screenshot({
    path: info.outputPath('dayweave-slot-checkbox-fixed.png'),
    animations: 'disabled',
  });
  await at('09:20');
  await child.click();
  await expect(child).toBeChecked();
  await expect(parent).toBeChecked();
  await reopenInEditor('09:30');
  await at('09:40');
  await parent.click();
  await expect(parent).toBeChecked();
  await expect(child).toBeChecked();

  // Reopening outside the slot keeps the finished slot's facts after the slot ends.
  await reopenInEditor('09:50');
  await at('14:00');
  await expect(parent).toBeDisabled();
  await expect(parent).toBeChecked();
  await expect(child).toBeDisabled();
  await expect(child).toBeChecked();
  await expect(pm.getByRole('checkbox', { name: '子任务 读完第一章' })).not.toBeChecked();

  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('dayweave.v1')!).tasks[0] as (typeof state.tasks)[number],
  );
  const facts = [
    [true, morning.id],
    [false, undefined],
    [true, morning.id],
    [false, undefined],
    [true, morning.id],
    [false, undefined],
  ];
  expect(saved.history.map((event) => [event.done, event.planGroupId])).toEqual(facts);
  expect(saved.subtasks[0].history.map((event) => [event.done, event.planGroupId])).toEqual(facts);
});

test('slot numbering skips completed tasks and reuses the first number for a repeated display row', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(`${day}T10:00:00+08:00`));
  const state = stateWithActivities();
  const first = newPlanGroup(day, { title: '早间', from: '08:00', until: '09:00', order: 0 });
  const second = newPlanGroup(day, { title: '上午', from: '09:00', until: '12:00', order: 1 });
  const third = newPlanGroup(day, { title: '下午', from: '13:00', until: '18:00', order: 2 });
  state.planGroups = [first, second, third];
  state.tasks = [
    setTaskDone(
      newTask('已完成的准备', { dates: { [day]: first.id } }),
      true,
      new Date(`${day}T08:30:00+08:00`).toISOString(),
      first.id,
    ),
    newTask('分时复习', { dates: { [day]: [second.id, third.id] }, order: 1 }),
    newTask('整理笔记', { dates: { [day]: third.id }, order: 2 }),
  ];
  await page.addInitScript(
    (value) => localStorage.setItem('dayweave.v1', JSON.stringify(value)),
    state,
  );
  await page.goto('/');
  const completed = page.getByRole('checkbox', { name: '完成 已完成的准备' });
  await expect(completed).toBeChecked();
  await expect(completed).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: '完成 分时复习' })).toHaveText(['1', '1']);
  await expect(page.getByRole('checkbox', { name: '完成 整理笔记' })).toHaveText('2');
});

test('legacy invalid slot ranges can be opened, corrected or deleted without losing the task', async ({
  page,
}) => {
  const springDay = '2026-03-08';
  await page.clock.setFixedTime(new Date(`${springDay}T01:00:00-05:00`));
  const state = stateWithActivities();
  state.settings.timeZone = 'America/New_York';
  state.settings.dayStartsAt = '00:00';
  const withTask = {
    ...newPlanGroup(springDay, { title: '跨夏令时', order: 0 }),
    from: '02:30',
    until: '03:00',
  };
  const empty = { ...withTask, id: 'empty-legacy-slot', title: '旧空时段', order: 1 };
  state.planGroups = [withTask, empty];
  const task = newTask('早间任务', {
    dates: { [springDay]: withTask.id },
    subtasks: [{ id: 'reading', title: '检查实验记录', done: false }],
  });
  state.tasks = [task];
  state.timelog.records = [
    {
      id: 'task-record',
      activityId: 'study',
      taskId: task.id,
      note: '时段范围未知的执行记录',
      tags: [],
      spans: [
        {
          start: Date.parse(`${springDay}T00:15:00-05:00`),
          end: Date.parse(`${springDay}T00:30:00-05:00`),
        },
      ],
      nature: 'positive',
      deletedAt: null,
      updatedAt: Date.parse(`${springDay}T00:30:00-05:00`),
    },
  ];
  await page.addInitScript(
    (value) => localStorage.setItem('dayweave.v1', JSON.stringify(value)),
    state,
  );
  await page.goto('/');

  const assignedSlot = page.getByRole('region', { name: '时段 跨夏令时', exact: true });
  const emptySlot = page.getByRole('region', { name: '时段 旧空时段', exact: true });
  const completion = assignedSlot.getByRole('checkbox', { name: '完成 早间任务', exact: true });
  await expect(completion).toBeDisabled();
  await expect(assignedSlot.getByText(/时间范围需修正/)).toBeVisible();
  await expect(assignedSlot.getByText('时段范围未知的执行记录', { exact: false })).toHaveCount(0);
  await expect(emptySlot.getByText(/时间范围需修正/)).toBeVisible();

  const editor = page.getByRole('dialog', { name: '编辑时段', exact: true });
  await assignedSlot.getByRole('button', { name: '编辑时段 跨夏令时', exact: true }).click();
  await expect(editor.getByLabel('时段开始时间')).toHaveValue('02:30');
  await expect(editor.getByLabel('时段结束时间')).toHaveValue('03:00');
  await editor.getByLabel('时段结束时间').fill('04:00');
  await editor.getByRole('button', { name: '保存时段', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(assignedSlot.getByText('02:30–04:00', { exact: false })).toBeVisible();
  await expect(completion).toBeEnabled();

  await emptySlot.getByRole('button', { name: '编辑时段 旧空时段', exact: true }).click();
  await editor.getByRole('button', { name: '删除时段', exact: true }).click();
  await editor.getByRole('button', { name: '确认删除时段', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(emptySlot).toHaveCount(0);
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('dayweave.v1')!) as typeof state,
  );
  expect(saved.planGroups[0].until).toBe('04:00');
  expect(saved.planGroups.find((group) => group.id === empty.id)?.deletedAt).toBeTruthy();
  expect(saved.tasks[0].dates[springDay]).toBe(withTask.id);
  expect(saved.timelog.records[0].taskId).toBe(task.id);
});
