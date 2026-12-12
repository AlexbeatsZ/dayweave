import { expect, test, type Locator, type Page } from '@playwright/test';
import { configureRecurrence, newEvent } from '../../src/event-domain';
import { emptyState, newPlanGroup, newTask, stateSchema, type AppState } from '../../src/model';
import { setTaskDone } from '../../src/task-domain';
import { configureRepeat } from '../../src/task-repeat';

const today = '2026-12-10';
const tomorrow = '2026-12-11';
const completedAt = `${today}T02:00:00Z`;
const prefix = 'a90c1234-1eaa-46dd-8f0d-c2a431cae9a0';
const title = '处理工单 #123';
const definitions = [
  {
    dtstart: today,
    rrule: 'FREQ=DAILY;COUNT=5',
    rdate: [],
    exdate: [],
    timeZone: 'Asia/Shanghai',
  },
];

function fixture(active: 'rrule' | 'cron' = 'rrule') {
  const state = emptyState();
  state.settings.timeZone = state.schedule.timeZone = 'Asia/Shanghai';
  const selected = newTask(title, {
    id: `${prefix}-0`,
    dates: { [today]: null },
    notes: '当前实例的备注',
    estimatedMinutes: 15,
    actualMinutes: 8,
    tags: ['原子标签,含英文逗号', '原子标签，含中文逗号'],
    pinned: true,
    order: 12,
  });
  state.tasks = [
    selected,
    setTaskDone(
      newTask('已完成实例的独立标题', {
        id: `${prefix}-1`,
        dates: { [tomorrow]: null },
        notes: '已完成实例的独立备注',
        estimatedMinutes: 30,
        actualMinutes: 38,
        tags: ['独立标签'],
        subtasks: [{ id: 'completed-child', title: '已完成实例的子任务', done: false }],
      }),
      true,
      completedAt,
    ),
    newTask('已删除的实例', { id: `${prefix}-2`, deletedAt: completedAt }),
    newTask(title, { notes: '另一个系列的同名任务' }),
  ];
  const withCron = (base: AppState) => configureRepeat(base, selected, '0 6 * * *', [0, 3]);
  const withRrule = (base: AppState) =>
    configureRecurrence(base, selected, 'task', definitions, true, [0, 7]);
  const configured = active === 'cron' ? withCron(withRrule(state)) : withRrule(withCron(state));
  configured.recurrences[0].taskTemplate!.title = 'RRULE 独立模板';
  configured.recurrences[0].taskTemplate!.tags = ['RRULE 标签'];
  configured.repeatRules[0].template.title = 'Cron 独立模板';
  configured.repeatRules[0].template.tags = ['Cron 标签'];
  return stateSchema.parse(configured);
}

async function seed(page: Page, state: AppState, url = '/') {
  await page.clock.setFixedTime(new Date(`${today}T13:00:00+08:00`));
  await page.addInitScript((data) => {
    if (!localStorage.getItem('dayweave.v1'))
      localStorage.setItem('dayweave.v1', JSON.stringify(data));
  }, state);
  await page.goto(url);
  await expect(page.locator('[data-layout]')).toBeVisible();
}

const savedState = (page: Page): Promise<AppState> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('dayweave.v1')!));

async function editTask(page: Page) {
  await page.getByRole('button', { name: `编辑 ${title}`, exact: true }).click();
  return page.getByRole('dialog', { name: '编辑任务', exact: true });
}

async function showRepeat(editor: ReturnType<Page['getByRole']>, advanced = false) {
  const repeat = editor.getByRole('button', { name: /^重复 / });
  if ((await repeat.getAttribute('aria-expanded')) === 'false') await repeat.click();
  if (advanced) {
    const control = editor.getByRole('button', { name: '高级设置', exact: true });
    if ((await control.getAttribute('aria-expanded')) === 'false') await control.click();
  }
}

async function expectEditorAction(button: Locator) {
  await expect(button).toHaveCSS('min-height', '48px');
  await expect(button).toHaveCSS('border-width', '0px');
  await expect(button).toHaveCSS('font-size', '14px');
}

test('editor actions share touch targets, emphasis and labelled icons at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const state = fixture();
  const event = newEvent({ title: '有重复规则的日程', date: today });
  state.calendarEvents.push(event);
  await seed(page, configureRecurrence(state, event, 'event', definitions));

  const task = await editTask(page);
  const taskSave = task.getByRole('button', { name: '保存任务', exact: true });
  const start = task.getByRole('button', { name: '开始记录时间', exact: true });
  const copy = task.getByRole('button', { name: '复制任务', exact: true });
  const join = task.getByRole('button', { name: '加入子任务', exact: true });
  for (const button of [taskSave, start, copy, join]) await expectEditorAction(button);
  await expect(taskSave).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(start).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(copy).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(join).toBeDisabled();
  await expect(join).toHaveAttribute('title', '加入子任务');
  await expect(join).toHaveCSS('width', '48px');
  const todayShortcut = task.getByRole('button', { name: '今天', exact: true });
  const tomorrowShortcut = task.getByRole('button', { name: '明天', exact: true });
  await tomorrowShortcut.click();
  await expect(todayShortcut).toHaveAttribute('aria-pressed', 'true');
  await expect(tomorrowShortcut).toHaveAttribute('aria-pressed', 'true');
  const closeTask = task.getByRole('button', { name: '关闭编辑任务', exact: true });
  await expect(closeTask).toHaveAttribute('title', '关闭编辑任务');
  await closeTask.click();

  await page.goto('/#timetable');
  await page.getByRole('button', { name: '编辑日程 有重复规则的日程', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '编辑日程', exact: true });
  const save = editor.getByRole('button', { name: '保存', exact: true });
  await expectEditorAction(save);
  await expect(save).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const periods = editor.getByRole('group', { name: '时间段', exact: true });
  const addPeriod = periods.getByRole('button', { name: '添加时间段', exact: true });
  await showRepeat(editor, true);
  const addRule = editor.getByRole('button', { name: '添加关联规则', exact: true });
  for (const button of [addPeriod, addRule]) {
    await expectEditorAction(button);
    await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }

  await addPeriod.press('Enter');
  const removePeriod = periods.getByRole('button', { name: '移除时间段 2', exact: true });
  await expect(removePeriod).toHaveAttribute('title', '移除时间段 2');
  await expect(removePeriod).toHaveCSS('width', '48px');
  await removePeriod.press('Enter');
  await expect(periods.getByLabel('开始时间 2')).toHaveCount(0);

  await addRule.press('Enter');
  const removeRule = editor.getByRole('button', { name: '移除重复规则 2', exact: true });
  await expectEditorAction(removeRule);
  await expect(removeRule).toHaveAttribute('title', '移除重复规则 2');
  await removeRule.press('Enter');
  await expect(editor.getByLabel('RRULE 2')).toHaveCount(0);
});

test('named slots use a full-width row without expanding a day that has no named slots', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const state = fixture();
  state.planGroups = [newPlanGroup(today, { title: '上午', from: '08:00', until: '12:00' })];
  await seed(page, state);
  const editor = await editTask(page);
  await editor.getByRole('button', { name: '明天', exact: true }).click();
  const named = editor.getByRole('group', { name: `${today} 时段`, exact: true });
  const extra = editor.getByRole('group', { name: `${tomorrow} 时段`, exact: true });
  const addNamed = editor.getByRole('button', { name: `新建 ${today} 时段`, exact: true });
  const addExtra = editor.getByRole('button', { name: `新建 ${tomorrow} 时段`, exact: true });
  const [namedBox, addNamedBox, extraBox, addExtraBox] = await Promise.all([
    named.boundingBox(),
    addNamed.boundingBox(),
    extra.boundingBox(),
    addExtra.boundingBox(),
  ]);
  expect(namedBox!.y).toBeGreaterThanOrEqual(addNamedBox!.y + addNamedBox!.height);
  expect(namedBox!.width).toBeGreaterThan(240);
  expect(Math.abs(extraBox!.y - addExtraBox!.y)).toBeLessThan(4);
  await named.getByRole('button', { name: '上午 08:00–12:00' }).click();
  await expect(named.getByRole('button', { name: '上午 08:00–12:00' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('single save is the default and a confirmed series save propagates only changed fields', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, fixture());
  const before = await savedState(page);
  let editor = await editTask(page);
  await expect(editor.getByRole('radio', { name: '仅本次' })).toBeChecked();
  await editor.getByLabel('任务备注').fill('仅本次备注');
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const single = await savedState(page);
  expect(single.tasks[0]).toMatchObject({ title, notes: '仅本次备注', tags: before.tasks[0].tags });
  expect(single.tasks.slice(1)).toEqual(before.tasks.slice(1));
  expect(single.recurrences).toEqual(before.recurrences);
  expect(single.repeatRules).toEqual(before.repeatRules);

  editor = await editTask(page);
  await editor.getByLabel('任务备注').fill('共享备注');
  await editor.getByLabel('预计用时', { exact: true }).fill('0');
  await editor.getByLabel('实际用时').fill('12.5');
  await editor.getByRole('button', { name: '明天', exact: true }).click();
  await editor.getByLabel('添加子任务', { exact: true }).fill('本次新增的子任务');
  const singleChoice = editor.getByRole('radio', { name: '仅本次' });
  const seriesChoice = editor.getByRole('radio', { name: '整个系列' });
  await singleChoice.press('ArrowRight');
  await expect(seriesChoice).toBeChecked();
  await expect(seriesChoice).toBeFocused();
  await expect(editor.getByText('整个系列', { exact: true })).toHaveCSS('outline-style', 'solid');
  const save = editor.getByRole('button', { name: '保存任务', exact: true });
  await save.click();
  const confirmation = page.getByRole('dialog', { name: '更新整个系列？', exact: true });
  await expect(confirmation.getByText(/另外 1 个任务/)).toBeInViewport();
  for (const name of ['取消', '确认更新']) {
    const button = confirmation.getByRole('button', { name, exact: true });
    await expectEditorAction(button);
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await page.screenshot({
    path: '.local/preview/task-system/series-confirm.png',
    animations: 'disabled',
  });
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(editor.getByLabel('任务备注')).toHaveValue('共享备注');
  await expect(editor.getByLabel('添加子任务', { exact: true })).toHaveValue('本次新增的子任务');
  expect(await savedState(page)).toEqual(single);

  await save.click();
  const admitted = newTask('另一项关联任务', { id: `${prefix}-3`, notes: '后来加入' });
  await page.evaluate(async (task) => {
    const path = '/src/store.ts';
    const { store } = await import(path);
    await store.transact((current: AppState) => ({ ...current, tasks: [...current.tasks, task] }));
  }, admitted);
  await confirmation.getByRole('button', { name: '确认更新' }).click();
  await expect(confirmation.getByRole('status')).toHaveText('影响范围已更新，请重新确认。');
  await expect(confirmation.getByText(/另外 2 个任务/)).toBeVisible();
  await confirmation.getByRole('button', { name: '确认更新' }).click();
  await expect(editor).toHaveCount(0);
  const final = await savedState(page);
  const propagated = { notes: '共享备注', estimatedMinutes: 0 };
  expect(final.tasks[0]).toMatchObject({
    ...propagated,
    title,
    tags: before.tasks[0].tags,
    pinned: true,
    order: 12,
    dates: { [today]: null, [tomorrow]: null },
    actualMinutes: 12.5,
    subtasks: [{ title: '本次新增的子任务', done: false }],
  });
  expect(final.tasks[1]).toEqual({
    ...single.tasks[1],
    ...propagated,
    updatedAt: final.tasks[1].updatedAt,
  });
  expect(final.tasks.slice(2, 4)).toEqual(single.tasks.slice(2));
  expect(final.tasks[4]).toMatchObject({ ...propagated, id: admitted.id, title: admitted.title });
  expect(final.recurrences[0]).toEqual({
    ...single.recurrences[0],
    taskTemplate: { ...single.recurrences[0].taskTemplate, ...propagated },
    updatedAt: final.recurrences[0].updatedAt,
  });
  expect(final.repeatRules[0]).toEqual({
    ...single.repeatRules[0],
    template: { ...single.repeatRules[0].template, ...propagated },
    updatedAt: final.repeatRules[0].updatedAt,
  });
  await page.reload();
  editor = await editTask(page);
  await expect(editor.getByLabel('任务备注')).toHaveValue('共享备注');
  await expect(editor.getByRole('checkbox', { name: '子任务 本次新增的子任务' })).toBeVisible();
  expect(await savedState(page)).toEqual(final);
});

test('a later title with the same timestamp rejects a stale series draft', async ({ page }) => {
  await seed(page, fixture());
  const before = await savedState(page);
  const editor = await editTask(page);
  await editor.getByLabel('任务备注').fill('批量修改的备注草稿');
  await editor.getByRole('radio', { name: '整个系列' }).check();
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '更新整个系列？', exact: true });
  await page.evaluate(async (id) => {
    const path = '/src/store.ts';
    const { store } = await import(path);
    await store.transact((current: AppState) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        task.id === id ? { ...task, title: '中心新收到的标题' } : task,
      ),
    }));
  }, before.tasks[0].id);
  const external = await savedState(page);
  expect(external.tasks[0].updatedAt).toBe(before.tasks[0].updatedAt);
  await confirmation.getByRole('button', { name: '确认更新' }).click();
  await expect(editor.getByRole('alert')).toHaveText(/任务已在其他位置修改/);
  await expect(editor.getByLabel('任务备注')).toHaveValue('批量修改的备注草稿');
  expect(await savedState(page)).toEqual(external);
});

test('an external RRULE change survives a property edit and a stale generator edit is rejected', async ({
  page,
}) => {
  await seed(page, fixture());
  let editor = await editTask(page);
  await editor.getByLabel('任务备注').fill('保持编辑器草稿');
  await page.evaluate(async () => {
    const path = '/src/store.ts';
    const { store } = await import(path);
    await store.transact((state: AppState) => ({
      ...state,
      recurrences: state.recurrences.map((row) => ({
        ...row,
        dateOffsets: [0, 2],
        definitions: row.definitions.map((definition) => ({ ...definition, rrule: 'FREQ=WEEKLY' })),
        updatedAt: '2026-12-10T04:15:00.000Z',
      })),
    }));
  });
  const external = await savedState(page);
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const edited = await savedState(page);
  expect(edited.tasks[0].notes).toBe('保持编辑器草稿');
  expect(edited.recurrences).toEqual(external.recurrences);

  editor = await editTask(page);
  await showRepeat(editor, true);
  await expect(editor.getByLabel('日期偏移')).toHaveValue('0, 2');
  await editor.getByLabel('日期偏移').fill('0, 4');
  await page.evaluate(
    async ({ day, id }) => {
      const path = '/src/store.ts';
      const { store } = await import(path);
      await store.transact((state: AppState) => ({
        ...state,
        recurrences: state.recurrences.map((row) => ({
          ...row,
          occurrences: { ...row.occurrences, [`${day}[Asia/Shanghai]`]: id },
          updatedAt: '2026-12-10T04:30:00.000Z',
        })),
      }));
    },
    { day: tomorrow, id: edited.tasks[1].id },
  );
  const generated = await savedState(page);
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const reconfigured = await savedState(page);
  expect(reconfigured.recurrences[0].dateOffsets).toEqual([0, 4]);
  expect(reconfigured.recurrences[0].occurrences).toEqual(generated.recurrences[0].occurrences);

  editor = await editTask(page);
  await showRepeat(editor, true);
  await editor.getByLabel('日期偏移').fill('0, 6');
  await page.evaluate(async () => {
    const path = '/src/store.ts';
    const { store } = await import(path);
    await store.transact((state: AppState) => ({
      ...state,
      repeatRules: state.repeatRules.map((row) => ({
        ...row,
        dateOffsets: [0, 5],
      })),
    }));
  });
  const changedCron = await savedState(page);
  expect(changedCron.repeatRules[0].updatedAt).toBe(reconfigured.repeatRules[0].updatedAt);
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor.getByRole('alert')).toHaveText(/重复规则已在其他位置修改/);
  await expect(editor.getByLabel('日期偏移')).toHaveValue('0, 6');
  expect(await savedState(page)).toEqual(changedCron);
});

test('offline Cron edits and both generator switches preserve the active offsets and ledgers', async ({
  page,
}) => {
  await seed(page, fixture('cron'));
  const before = await savedState(page);
  let editor = await editTask(page);
  await showRepeat(editor);
  await expect(editor.getByLabel('重复频率')).toHaveValue('cron');
  await expect(editor.getByLabel('Cron 表达式')).toHaveValue('0 6 * * *');
  await expect(editor.getByLabel('日期偏移')).toHaveValue('0, 3');
  await editor.getByLabel('任务备注').fill('离线编辑属性');
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const offline = await savedState(page);
  expect(offline.tasks[0].notes).toBe('离线编辑属性');
  expect(offline.repeatRules).toEqual(before.repeatRules);
  expect(offline.recurrences).toEqual(before.recurrences);

  editor = await editTask(page);
  await showRepeat(editor);
  await editor.getByLabel('Cron 表达式').fill('15 7 * * *');
  await editor.getByLabel('日期偏移').fill('0, 4');
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const edited = await savedState(page);
  expect(edited.repeatRules[0]).toMatchObject({
    cron: '15 7 * * *',
    enabled: true,
    dateOffsets: [0, 4],
    occurrences: before.repeatRules[0].occurrences,
    template: before.repeatRules[0].template,
  });

  editor = await editTask(page);
  await showRepeat(editor);
  await editor.getByLabel('重复频率').selectOption('FREQ=WEEKLY');
  await showRepeat(editor, true);
  await expect(editor.getByLabel('日期偏移')).toHaveValue('0, 4');
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const converted = await savedState(page);
  expect(converted.repeatRules[0]).toMatchObject({ enabled: false, dateOffsets: [0, 4] });
  expect(converted.recurrences[0]).toMatchObject({
    enabled: true,
    dateOffsets: [0, 4],
    definitions: [{ ...definitions[0], rrule: 'FREQ=WEEKLY;COUNT=5' }],
    occurrences: before.recurrences[0].occurrences,
    taskTemplate: edited.repeatRules[0].template,
  });

  editor = await editTask(page);
  await showRepeat(editor, true);
  await editor.getByLabel('日期偏移').fill('0, 5');
  await editor.getByLabel('重复频率').selectOption('cron');
  await expect(editor.getByLabel('Cron 表达式')).toHaveValue('15 7 * * *');
  await expect(editor.getByLabel('日期偏移')).toHaveValue('0, 5');
  await editor.getByRole('button', { name: '保存任务', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const restored = await savedState(page);
  expect(restored.recurrences[0].enabled).toBe(false);
  expect(restored.repeatRules[0]).toMatchObject({
    enabled: true,
    cron: '15 7 * * *',
    dateOffsets: [0, 5],
    occurrences: before.repeatRules[0].occurrences,
    template: converted.recurrences[0].taskTemplate,
  });
});

for (const choice of ['cron', 'FREQ=DAILY'] as const) {
  test(`create and stop a ${choice} rule without a center connection`, async ({ page }) => {
    await seed(page, emptyState());
    await page.getByRole('button', { name: '新建任务', exact: true }).click();
    let editor = page.getByRole('dialog', { name: '新建任务', exact: true });
    await editor.getByLabel('新任务标题').fill('循环检查');
    await showRepeat(editor);
    await editor.getByLabel('重复频率').selectOption(choice);
    const add = editor.getByRole('button', { name: '添加任务', exact: true });
    if (choice === 'cron') {
      await add.click();
      await expect(editor.getByRole('alert')).toHaveText('请输入五字段 Cron。');
      await editor.getByLabel('Cron 表达式').fill('15 7 * * *');
    } else {
      await showRepeat(editor, true);
    }
    await editor.getByLabel('日期偏移').fill('2,,1');
    await add.click();
    await expect(editor.getByRole('alert')).toHaveText(/请输入日期偏移/);
    expect((await savedState(page)).tasks).toHaveLength(0);
    await editor.getByLabel('日期偏移').fill('2，1');
    await add.click();
    await expect(editor).toHaveCount(0);
    const saved = await savedState(page);
    const rules = (state: AppState) => (choice === 'cron' ? state.repeatRules : state.recurrences);
    expect(saved.tasks).toHaveLength(1);
    expect(rules(saved)[0]).toMatchObject({ enabled: true, dateOffsets: [1, 2] });

    await page.reload();
    await page.getByRole('button', { name: '编辑 循环检查', exact: true }).click();
    editor = page.getByRole('dialog', { name: '编辑任务', exact: true });
    await showRepeat(editor);
    const frequency = editor.getByLabel('重复频率');
    await expect(frequency).toHaveValue(choice);
    await frequency.selectOption('');
    await editor.getByRole('button', { name: '保存任务', exact: true }).click();
    await expect(editor).toHaveCount(0);
    const stopped = await savedState(page);
    expect(stopped.tasks).toEqual([{ ...saved.tasks[0], updatedAt: stopped.tasks[0].updatedAt }]);
    expect(rules(stopped)[0]).toMatchObject({
      enabled: false,
      dateOffsets: [1, 2],
      occurrences: rules(saved)[0].occurrences,
    });
  });
}

test('an external Event rule edit does not block saving a single event property', async ({
  page,
}) => {
  const state = emptyState();
  state.settings.timeZone = state.schedule.timeZone = 'Asia/Shanghai';
  const event = newEvent({ id: `${prefix}-0`, title: '系列日程', date: today, allDay: true });
  state.calendarEvents = [event];
  await seed(page, configureRecurrence(state, event, 'event', definitions), '/#timetable');
  await page.getByRole('button', { name: '编辑日程 系列日程', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '编辑日程', exact: true });
  await editor.getByLabel('日程地点').fill('新地点');
  await page.evaluate(async () => {
    const path = '/src/store.ts';
    const { store } = await import(path);
    await store.transact((current: AppState) => ({
      ...current,
      recurrences: current.recurrences.map((rule) => ({
        ...rule,
        definitions: rule.definitions.map((definition) => ({
          ...definition,
          rrule: 'FREQ=WEEKLY',
        })),
        updatedAt: '2026-12-10T04:15:00.000Z',
      })),
    }));
  });
  const external = await savedState(page);
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const saved = await savedState(page);
  expect(saved.calendarEvents[0].location).toBe('新地点');
  expect(saved.recurrences).toEqual(external.recurrences);
});

test('event series deletion requests its own confirmation and waits for persistence', async ({
  page,
}) => {
  const state = emptyState();
  state.settings.timeZone = state.schedule.timeZone = 'Asia/Shanghai';
  const event = newEvent({ id: `${prefix}-0`, title: '系列日程', date: today, allDay: true });
  const later = newEvent({ id: `${prefix}-1`, title: '后续日程', date: tomorrow, allDay: true });
  state.calendarEvents = [event, later];
  await seed(page, configureRecurrence(state, event, 'event', definitions), '/#timetable');
  const open = page.getByRole('button', { name: '编辑日程 系列日程', exact: true });
  await open.click();
  const editor = page.getByRole('dialog', { name: '编辑日程', exact: true });
  await editor.getByRole('radio', { name: '整个系列' }).check();
  await editor.getByLabel('日程地点').fill('供取消后保留的草稿');
  const initial = await savedState(page);
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  const update = page.getByRole('dialog', { name: '更新整个日程系列？' });
  await update.getByRole('button', { name: '取消' }).click();
  const remove = editor.getByRole('button', { name: '删除关联系列' });
  const warning = page.getByRole('dialog', { name: '删除整个日程系列？' });
  await remove.click();
  await expect(warning.getByText(/将删除\s*2 个日程.*停止生成/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(warning).toHaveCount(0);
  await expect(editor.getByLabel('日程地点')).toHaveValue('供取消后保留的草稿');
  expect(await savedState(page)).toEqual(initial);
  await remove.click();
  await warning.getByRole('button', { name: '删除整个系列' }).click();
  await expect(editor).toHaveCount(0);
  const saved = await savedState(page);
  expect(saved.calendarEvents.every((row) => !!row.deletedAt)).toBe(true);
  expect(saved.recurrences[0].enabled).toBe(false);
  await page.reload();
  await expect(open).toHaveCount(0);
});
