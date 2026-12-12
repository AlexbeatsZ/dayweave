import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { startApi } from '../electron/api.js';
import { StateService } from '../electron/state-service.js';
import { FileStore } from '../electron/storage.js';
import { DesktopSync } from '../electron/sync.js';
import { configureRecurrence, newEvent } from '../src/event-domain.js';
import {
  emptyState,
  newTask,
  type AppState,
  type RecurrenceRule,
  type RepeatRule,
  type Task,
} from '../src/model.js';
import { setTaskDone, taskPrefix } from '../src/task-domain.js';
import { configureRepeat } from '../src/task-repeat.js';
import type { SyncStatus } from '../src/sync/types.js';
import { shiftDay, zoneDateKey } from '../src/timezone.js';

const prefix = 'a90c1234-1eaa-46dd-8f0d-c2a431cae9a0';
const day = '2026-11-05';
const completedAt = `${day}T10:00:00.000Z`;
const recurrence = {
  definitions: [
    { dtstart: day, rrule: 'FREQ=DAILY;COUNT=4', timeZone: 'UTC', rdate: [], exdate: [] },
  ],
};

async function startFixture(t: TestContext, state: AppState, withSync = false) {
  const root = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, 'dayweave-task-series-'));
  const service = new StateService(new FileStore(directory));
  const hub = withSync ? new DesktopSync(service, directory, false) : undefined;
  let api: Awaited<ReturnType<typeof startApi>> | undefined;
  t.after(async () => {
    await api?.close();
    await hub?.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  });
  await service.restore(state);
  await hub?.initialize();
  api = await startApi(service, 0, () => hub);
  const { url, token } = api.info;
  async function request(method: string, route: string, body?: unknown, ifMatch?: string) {
    return fetch(url + route, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(ifMatch ? { 'If-Match': ifMatch } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  return { request, directory, hub };
}

async function read<T>(response: Response): Promise<{ data: T; revision: string }> {
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(response.headers.get('etag'), `"${body.revision}"`);
  return body;
}

test('task series PATCH scopes real HTTP and CLI writes to changed fields and persists one transaction', async (t) => {
  const state = emptyState();
  state.lists.push({ id: 'study-list', name: '学习', color: '#4264b2', order: 1 });
  const target = newTask('任务', {
    id: `${prefix}-0`,
    notes: '当前实例备注',
    difficulty: 'hard',
    dates: { [day]: null },
    subtasks: [{ id: 'current-child', title: '当前子任务', done: false }],
  });
  const sibling = setTaskDone(
    newTask('独立标题', {
      id: `${prefix}-1`,
      notes: '独立备注',
      difficulty: 'medium',
      estimatedMinutes: 48,
      actualMinutes: 37,
      dates: { '2026-11-06': null },
      pinned: true,
      order: 5,
      subtasks: [{ id: 'completed-child', title: '历史子任务', done: false }],
    }),
    true,
    completedAt,
    null,
  );
  const deleted = newTask('已删除实例', { id: `${prefix}-2`, deletedAt: completedAt });
  const independent = newTask(target.title);
  state.tasks = [target, sibling, deleted, independent];
  state.calendarEvents = [newEvent({ id: `${prefix}-3`, title: '同前缀日程', date: day })];
  const initial = configureRecurrence(
    configureRepeat(state, target, '0 6 * * *'),
    target,
    'task',
    recurrence.definitions,
  );
  const cronTemplate = initial.repeatRules[0].template;
  const rruleTemplate = initial.recurrences[0].taskTemplate!;
  Object.assign(cronTemplate, { notes: 'Cron 备注', estimatedMinutes: 25 });
  Object.assign(rruleTemplate, { notes: 'RRULE 备注', estimatedMinutes: 40 });
  const { request, directory } = await startFixture(t, initial);
  const taskRoute = `/tasks/${target.id}`;
  const seriesRoute = `${taskRoute}?scope=all&confirm=true`;
  const exportProfile = async () => read<AppState>(await request('GET', '/export'));

  const initialRead = await exportProfile();
  assert.equal(Object.hasOwn(initialRead.data.tasks[0], 'estimatedMinutes'), false);
  await read<Task>(await request('PATCH', taskRoute, { title: '默认只改本次' }));
  await read<Task>(await request('PATCH', `${taskRoute}?scope=single`, { title: '明确只改本次' }));
  const before = await exportProfile();
  assert.equal(before.data.tasks[0].title, '明确只改本次');
  assert.deepEqual(before.data.tasks.slice(1), initialRead.data.tasks.slice(1));
  assert.deepEqual(before.data.recurrences, initialRead.data.recurrences);
  assert.deepEqual(before.data.repeatRules, initialRead.data.repeatRules);

  for (const [route, patch, status, etag] of [
    [`${taskRoute}?scope=all`, { title: '缺少确认' }, 400, before.revision],
    [`${taskRoute}?scope=all&confirm=false`, { title: '拒绝确认' }, 400, before.revision],
    [`${taskRoute}?scope=future&confirm=true`, { title: '无效范围' }, 400, before.revision],
    [seriesRoute, { title: '过期并发' }, 409, initialRead.revision],
    [seriesRoute, { title: '无效时段', dates: { [day]: 'missing-slot' } }, 400, before.revision],
    [seriesRoute, { title: '无效清单', listId: 'missing-list' }, 400, before.revision],
  ] as const) {
    const response = await request('PATCH', route, patch, `"${etag}"`);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    assert.equal(body.error.code, status);
    assert.deepEqual(await exportProfile(), before);
    assert.deepEqual((await new FileStore(directory).load()).state, before.data);
  }

  const patch = {
    title: '批量标题',
    notes: target.notes,
    listId: 'study-list',
    tags: ['复习'],
    estimatedMinutes: null,
    actualMinutes: 3.25,
    dates: { '2026-11-07': null },
    subtasks: [{ id: 'current-child', title: '只改本次子任务', done: true }],
    pinned: true,
    order: 10,
  };
  const bodyFile = path.join(directory, 'series-request.json');
  await writeFile(bodyFile, JSON.stringify(patch));
  const cli = (revision: string) =>
    promisify(execFile)(process.execPath, [
      'scripts/api.mjs',
      '--profile',
      directory,
      '--body-file',
      bodyFile,
      '--if-match',
      `"${revision}"`,
      'PATCH',
      seriesRoute,
    ]);
  await assert.rejects(cli(initialRead.revision), (error: Error & { stdout?: string }) => {
    assert.equal(JSON.parse(error.stdout ?? '{}').error.code, 409);
    return true;
  });
  assert.deepEqual(await exportProfile(), before);
  const { data: edited, revision } = JSON.parse((await cli(before.revision)).stdout) as {
    data: Task;
    revision: string;
  };
  const after = await exportProfile();
  assert.equal(after.revision, revision);
  assert.notEqual(after.revision, before.revision);
  assert.deepEqual(after.data.tasks[0], edited);
  assert.deepEqual(edited, {
    ...before.data.tasks[0],
    ...patch,
    subtasks: edited.subtasks,
    completedAt: edited.completedAt,
    history: edited.history,
    updatedAt: edited.updatedAt,
  });
  const [child] = edited.subtasks;
  assert.deepEqual({ id: child.id, title: child.title, done: child.done }, patch.subtasks[0]);
  assert.equal(edited.subtasks.length, 1);
  assert.equal(edited.completedAt, child.completedAt);
  assert.equal(edited.history.length, 1);
  assert.equal(edited.history[0].done, true);
  assert.equal(child.history.length, 1);
  assert.equal(child.history[0].done, true);
  const propagated = { title: patch.title, listId: patch.listId, tags: patch.tags };
  assert.deepEqual(after.data.tasks[1], { ...sibling, ...propagated, updatedAt: edited.updatedAt });
  assert.deepEqual(after.data.tasks.slice(2), before.data.tasks.slice(2));
  assert.deepEqual(after.data.calendarEvents, before.data.calendarEvents);
  assert.deepEqual(after.data.recurrences, [
    {
      ...before.data.recurrences[0],
      taskTemplate: { ...before.data.recurrences[0].taskTemplate, ...propagated },
      updatedAt: edited.updatedAt,
    },
  ]);
  assert.deepEqual(after.data.repeatRules, [
    {
      ...before.data.repeatRules[0],
      template: { ...before.data.repeatRules[0].template, ...propagated },
      updatedAt: edited.updatedAt,
    },
  ]);

  const remainingFields = { notes: '全部备注', difficulty: 'easy', estimatedMinutes: 0 };
  await read<Task>(await request('PATCH', seriesRoute, remainingFields, `"${revision}"`));
  const final = await exportProfile();
  for (const row of [
    ...final.data.tasks.slice(0, 2),
    final.data.recurrences[0].taskTemplate!,
    final.data.repeatRules[0].template,
  ])
    for (const [key, value] of Object.entries(remainingFields))
      assert.equal(row[key as keyof typeof remainingFields], value);
  assert.deepEqual((await new FileStore(directory).load()).state, final.data);

  const response = await request('GET', '/openapi.json');
  assert.equal(response.status, 200);
  const document = await response.json();
  const checkedIn = JSON.parse(
    await readFile(new URL('../docs/api/openapi.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(document, checkedIn);
  assert.equal(document.info.version, '2.14.0');
  const operation = document.paths['/tasks/{id}'].patch;
  assert.deepEqual(
    operation.parameters.map(
      (param: { in?: string; name?: string; $ref?: string }) =>
        param.$ref ?? `${param.in}:${param.name}`,
    ),
    ['path:id', 'query:scope', 'query:confirm', '#/components/parameters/IfMatch'],
  );
  assert.deepEqual(operation.parameters[1].schema.enum, ['single', 'all']);
  assert.equal(operation.parameters[1].schema.default, 'single');
  assert.equal(operation.parameters[2].schema.type, 'boolean');
  assert.equal(document.components.parameters.IfMatch.required, false);
  assert.ok(operation.responses['200'].headers.ETag);
  assert.equal(
    operation.responses['200'].content['application/json'].schema.properties.data.properties.id
      .type,
    'string',
  );
});

test('real recurrence endpoints reject cross-type writes while ordinary instance edits still work', async (t) => {
  const eventPrefix = '8318d8dd-f8b0-4b13-9bea-4a897dbb02fe';
  const task = newTask('待办规则', { id: `${prefix}-0`, dates: { [day]: null } });
  const eventSibling = newEvent({ id: `${prefix}-1`, title: '同前缀日程', date: day });
  const event = newEvent({ id: `${eventPrefix}-0`, title: '日程规则', date: day, timeZone: 'UTC' });
  const taskSibling = newTask('同前缀待办', { id: `${eventPrefix}-1` });
  const initial = emptyState();
  initial.tasks = [task, taskSibling];
  initial.calendarEvents = [eventSibling, event];
  const seeded = configureRecurrence(
    configureRepeat(initial, task, '0 6 * * *'),
    event,
    'event',
    recurrence.definitions,
  );
  const { request } = await startFixture(t, seeded);
  const taskRrule = `/tasks/${task.id}/recurrence`;
  const eventSiblingRule = `/events/${eventSibling.id}/recurrence`;
  const eventRule = `/events/${event.id}/recurrence`;
  const taskSiblingRule = `/tasks/${taskSibling.id}/recurrence`;
  const taskSiblingCron = `/tasks/${taskSibling.id}/repeat`;
  const exportProfile = async () => read<AppState>(await request('GET', '/export'));
  const assertConflict = async (method: string, route: string, body?: unknown) => {
    const before = await exportProfile();
    const response = await request(method, route, body, `"${before.revision}"`);
    assert.equal(response.status, 409, JSON.stringify(await response.json()));
    assert.deepEqual(await exportProfile(), before);
  };

  await assertConflict('PUT', eventSiblingRule, recurrence);
  await assertConflict('PUT', taskSiblingRule, recurrence);
  await assertConflict('DELETE', taskSiblingRule);
  await assertConflict('PUT', taskSiblingCron, { cron: '0 6 * * *', dateOffsets: [0] });
  assert.equal((await read(await request('DELETE', eventSiblingRule))).data, null);
  await read(await request('PUT', taskRrule, recurrence));
  const converted = await exportProfile();
  assert.equal(converted.data.repeatRules[0].enabled, false);
  assert.deepEqual(converted.data.repeatRules[0].occurrences, seeded.repeatRules[0].occurrences);
  assert.equal(converted.data.recurrences.find((row) => row.prefix === prefix)?.enabled, true);
  await assertConflict('DELETE', eventSiblingRule);
  await assertConflict('PUT', eventSiblingRule, recurrence);

  await read(
    await request('PATCH', `/tasks/${taskSibling.id}?scope=all&confirm=true`, {
      title: '待办修改',
    }),
  );
  await read(
    await request('PATCH', `/events/${eventSibling.id}?scope=all&confirm=true`, {
      title: '日程修改',
    }),
  );
  await read(await request('DELETE', `/events/${eventSibling.id}?scope=all&confirm=true`));
  const edited = await exportProfile();
  assert.deepEqual(edited.data.recurrences, converted.data.recurrences);
  assert.deepEqual(edited.data.repeatRules, converted.data.repeatRules);
  assert.equal(edited.data.tasks[1].title, '待办修改');
  assert.equal(edited.data.calendarEvents[0].title, '日程修改');
  assert.ok(edited.data.calendarEvents[0].deletedAt);
  assert.equal(edited.data.tasks[0].deletedAt, null);

  await read(await request('DELETE', eventRule));
  const stopped = await exportProfile();
  assert.equal(stopped.data.recurrences.find((row) => row.prefix === eventPrefix)?.enabled, false);
  await assertConflict('PUT', taskSiblingRule, recurrence);
  assert.deepEqual(await exportProfile(), stopped);
});

test('Cron and RRULE can be edited offline and the same HTTP window request generates both at the hub', async (t) => {
  const date = shiftDay(zoneDateKey(Date.now(), 'UTC'), 50);
  const through = shiftDay(date, 2);
  const state = emptyState();
  state.settings = { ...state.settings, timeZone: 'UTC', dayStartsAt: '00:00' };
  const cron = newTask('Cron', { dates: { [date]: null } });
  const rrule = newTask('RRULE', { dates: { [date]: null } });
  state.tasks = [cron, rrule];
  const dateOffsets = [0, 2];
  const schedules = [
    { route: `/tasks/${cron.id}/repeat`, body: { cron: '0 6,12 * * *', dateOffsets } },
    {
      route: `/tasks/${rrule.id}/recurrence`,
      body: {
        definitions: ['06:00', '12:00'].map((time) => ({
          dtstart: `${date}T${time}`,
          rrule: 'FREQ=DAILY;COUNT=5',
          timeZone: 'UTC',
        })),
        dateOffsets,
      },
    },
  ];
  const { request, hub } = await startFixture(t, state, true);
  assert.ok(hub);
  const generate = '/repeat-rules/generate';
  const exportProfile = async () => (await read<AppState>(await request('GET', '/export'))).data;

  for (const { route, body } of schedules) {
    const { data } = await read<RepeatRule | RecurrenceRule>(await request('PUT', route, body));
    assert.equal(data.enabled, true);
    assert.deepEqual(data.dateOffsets, dateOffsets);
  }
  const offline = await exportProfile();
  assert.deepEqual(offline.tasks, [cron, rrule]);
  assert.equal((await request('POST', generate, { through })).status, 503);
  assert.deepEqual(await exportProfile(), offline);

  await hub.enableHub(0);
  assert.equal((await request('POST', generate, { through: '2026-02-30' })).status, 400);
  const { data: generated } = await read<SyncStatus>(await request('POST', generate, { through }));
  assert.equal(generated.mode, 'hub');
  assert.equal(generated.connected, true);
  const after = await exportProfile();
  for (const task of [cron, rrule]) {
    const series = after.tasks.filter((row) => taskPrefix(row.id) === taskPrefix(task.id));
    assert.deepEqual(
      series.map((row) => row.dates),
      [
        { [date]: null },
        { [shiftDay(date, 1)]: null, [shiftDay(date, 3)]: null },
        { [through]: null, [shiftDay(date, 4)]: null },
      ],
    );
  }
  const { data: cronRules } = await read<RepeatRule[]>(await request('GET', '/repeat-rules'));
  const { data: recurrenceRules } = await read<RecurrenceRule[]>(
    await request('GET', '/recurrences'),
  );
  for (const rule of [cronRules[0], recurrenceRules[0]])
    assert.equal(Object.keys(rule.occurrences).length, 3);

  await read<SyncStatus>(await request('POST', '/sync/ensure-tasks', { through }));
  assert.deepEqual(await exportProfile(), after);
  await hub.disconnect();
  for (const [{ route }, rule] of [
    [schedules[0], cronRules[0]],
    [schedules[1], recurrenceRules[0]],
  ] as const) {
    const { data } = await read<RepeatRule | RecurrenceRule>(await request('DELETE', route));
    assert.equal(data.enabled, false);
    assert.deepEqual(data.occurrences, rule.occurrences);
  }
  assert.deepEqual((await exportProfile()).tasks, after.tasks);
});
