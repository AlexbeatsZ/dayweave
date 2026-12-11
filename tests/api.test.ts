import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { FileStore } from '../electron/storage';
import { StateService } from '../electron/state-service';
import { request as httpRequest, Server } from 'node:http';
import { startApi } from '../electron/api';
import { Runtime } from '../electron/headless-runtime';
import { applyDelta, diffState, StateConflict } from '../src/state-delta';
import { emptyState, newTask, now } from '../src/model';

test('headless usage API uses native storage and keeps deleted activities unavailable', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-native-api-'));
  const runtime = await Runtime.open({
    directory,
    apiPort: 0,
    discovery: false,
    server: { version: 'test', appVersion: 'test', sourceCommit: 'test' },
  });
  try {
    await runtime.start(true);
    const info = runtime.api!.info;
    const request = (method: string, route: string, body?: unknown) =>
      fetch(info.url + route, {
        method,
        headers: { Authorization: `Bearer ${info.token}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const event = {
      id: 'observed',
      deviceId: 'phone',
      deviceName: 'Phone',
      platform: 'android',
      source: 'dayweave',
      kind: 'app',
      app: 'Reader',
      start: 1000,
      end: 2000,
      revision: 1,
    };
    const imported = await request('POST', '/usage/import', [event]);
    assert.equal(imported.status, 200);
    assert.equal((await imported.json()).data.imported, 1);
    const queried = await request('POST', '/usage/query', { start: 0, end: 3000, limit: 1 });
    assert.deepEqual(
      (await queried.json()).data.events.map((row: { id: string }) => row.id),
      ['observed'],
    );
    assert.equal(
      (await (await request('GET', '/usage/status')).json()).data.devices[0].id,
      'phone',
    );
    assert.equal((await (await request('GET', '/usage/applications')).json()).data[0].id, 'Reader');
    assert.equal((await request('POST', '/usage/query', { start: 3000, end: 0 })).status, 400);
    assert.equal((await request('PATCH', '/usage/settings', { browser: true })).status, 200);
    assert.equal((await (await request('GET', '/usage/settings')).json()).data.browser, true);
    await request('POST', '/usage/import', [{ ...event, deleted: true, revision: 2 }]);
    assert.equal(
      (await (await request('POST', '/usage/query', { start: 0, end: 3000 })).json()).data.events
        .length,
      0,
    );
    await runtime.service.mutate((state) => ({
      ...state,
      timelog: {
        ...state.timelog,
        activities: [
          {
            id: 'meal',
            name: 'Meal',
            nature: 'neutral',
            color: '#4264b2',
            archived: false,
            deletedAt: 1,
            updatedAt: 2,
          },
        ],
      },
    }));
    assert.equal((await (await request('GET', '/timelog/activities')).json()).data.items.length, 0);
    assert.equal(
      (
        await request('POST', '/timelog/records', {
          id: 'rejected',
          activityId: 'meal',
          spans: [{ start: 1000, end: 2000 }],
        })
      ).status,
      400,
    );
    assert.equal((await runtime.service.snapshot()).state.timelog.records.length, 0);
    const code =
      "export const name='Headless'; export default async ctx => ({met:true,progress:1,note:String((await ctx.usage()).length)})";
    assert.equal((await request('POST', '/timelog/scripts/inspect', { code })).status, 200);
    const createdScript = await request('POST', '/timelog/scripts', { name: 'Headless', code });
    assert.equal(createdScript.status, 201);
    const script = (await createdScript.json()).data;
    const day = (await (await request('GET', '/context')).json()).data.today;
    const run = await request('POST', '/timelog/scripts/test', { code, date: day });
    assert.equal(run.status, 200);
    assert.equal((await run.json()).data.outcome.met, true);
    assert.equal(
      (
        await request('PATCH', '/timelog/scripts/' + script.id, {
          name: 'Updated',
          expectedUpdatedAt: -1,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await request('PATCH', '/timelog/scripts/' + script.id, {
          name: 'Updated',
          expectedUpdatedAt: script.updatedAt,
        })
      ).status,
      200,
    );
    const savedScript = (await (await request('GET', '/timelog/scripts/' + script.id)).json()).data;
    const rule = (
      await (
        await request('POST', '/timelog/goals', {
          name: 'Behavior',
          kind: 'behaviorRule',
          period: 'day',
          trigger: 'Trigger',
          action: 'Action',
        })
      ).json()
    ).data;
    const countRoute = '/timelog/goals/' + rule.id + '/count?date=' + day;
    const counted = await request('POST', countRoute, {
      counter: 'action',
      expectedUpdatedAt: null,
    });
    assert.equal(counted.status, 200);
    const review = (await counted.json()).data;
    assert.equal(review.triggered, 1);
    assert.equal(review.executed, 1);
    assert.equal(
      (await request('POST', countRoute, { counter: 'action', expectedUpdatedAt: null })).status,
      409,
    );
    const undo = await request('POST', countRoute, {
      counter: 'action',
      step: -1,
      expectedUpdatedAt: review.updatedAt,
    });
    assert.equal(undo.status, 200);
    assert.equal((await undo.json()).data, null);
    assert.equal(
      (
        await request('DELETE', '/timelog/scripts/' + script.id, {
          expectedUpdatedAt: savedScript.updatedAt,
        })
      ).status,
      200,
    );
    assert.equal((await (await request('GET', '/timelog/scripts')).json()).data.total, 0);
    const spec = await (await request('GET', '/openapi.json')).json();
    for (const route of [
      '/server/status',
      '/server/shutdown',
      '/sync/peers/{id}',
      '/sync/pair',
      '/timelog/scripts/test',
      '/timelog/goals/{id}/count',
    ])
      assert.ok(spec.paths[route]);
    assert.equal(spec.paths['/sync/resolve'], undefined);
  } finally {
    await runtime.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('Event CRUD, RRULE and stale writes share the original authenticated state service', async () =>
  fixture(async ({ request }) => {
    const created = await request('POST', '/events', {
      title: '公开报告',
      date: '2026-11-05',
      type: 'presentation',
      periods: [
        ['08:00', '08:45'],
        ['08:55', '09:40'],
      ],
    });
    assert.equal(created.status, 200);
    const etag = created.headers.get('etag')!;
    const { data: event } = await created.json();
    assert.match(event.id, /-0$/);
    const configured = await request('PUT', `/events/${event.id}/recurrence`, {
      definitions: [
        {
          dtstart: '2026-11-05T08:00',
          rrule: 'FREQ=WEEKLY;INTERVAL=2;COUNT=8',
          rdate: [],
          exdate: [],
          timeZone: 'Asia/Shanghai',
        },
      ],
    });
    assert.equal(configured.status, 200);
    assert.equal(
      (await request('PATCH', `/events/${event.id}`, { location: '旧修改' }, { 'If-Match': etag }))
        .status,
      409,
    );
    assert.equal(
      (await request('PATCH', `/events/${event.id}`, { location: '会议室' })).status,
      200,
    );
    assert.equal(
      (await request('PATCH', `/events/${event.id}?scope=all`, { type: 'exam' })).status,
      400,
    );
    assert.equal(
      (await request('PATCH', `/events/${event.id}?scope=all&confirm=true`, { type: 'exam' }))
        .status,
      200,
    );
    const after = await (await request('GET', `/events/${event.id}`)).json();
    assert.deepEqual(after.data.periods, event.periods);
    assert.equal(after.data.location, '会议室');
    assert.equal(after.data.type, 'exam');
    assert.equal((await request('DELETE', `/events/${event.id}`)).status, 200);
    const cancelled = await (await request('GET', `/events/${event.id}`)).json();
    assert.ok(cancelled.data.deletedAt);
    const tasks = await (await request('GET', '/tasks')).json();
    assert.equal(tasks.data.total, 0);
  }));

test('headless script trial reads current course events after independent edits and deletion', async () =>
  fixture(async ({ request }) => {
    const originalDate = '2026-11-05';
    const movedDate = '2026-11-06';
    const created = await request('POST', '/events', {
      title: '原课程',
      date: originalDate,
      type: 'course',
      location: '原教室',
      periods: [
        ['08:00', '08:45'],
        ['08:55', '09:40'],
      ],
    });
    assert.equal(created.status, 200);
    const { data: event } = await created.json();
    const code = `export default async ctx => ({ met: true, note: (await ctx.classes()).map(row => row.name + '/' + row.location).join(',') });`;
    const trial = async (date: string) => {
      const response = await request('POST', '/timelog/scripts/test', { code, date });
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.error, undefined);
      return data.outcome.note;
    };
    assert.equal(await trial(originalDate), '原课程/原教室');
    assert.equal(
      (
        await request('PATCH', `/events/${event.id}`, {
          title: '改期课程',
          date: movedDate,
          location: '新教室',
        })
      ).status,
      200,
    );
    assert.equal(await trial(originalDate), '');
    assert.equal(await trial(movedDate), '改期课程/新教室');
    assert.equal((await request('DELETE', `/events/${event.id}`)).status, 200);
    assert.equal(await trial(movedDate), '');
  }));

test('start-only record is a live timer and stopping closes the same record ID', async () =>
  fixture(async ({ request }) => {
    assert.equal((await request('POST', '/timelog/activities', { name: '专注记录' })).status, 201);
    const startAt = Date.now() - 60000;
    const response = await request('POST', '/time-records', { startAt, note: 'AI 统一计时' });
    assert.equal(response.status, 200);
    const { data: record } = await response.json();
    assert.equal(record.startAt, startAt);
    assert.equal(record.endAt, null);
    assert.ok(record.elapsedMs >= 60000);
    const stopped = await request('POST', `/time-records/${record.id}/stop`, {});
    assert.equal(stopped.status, 200);
    const { data: closed } = await stopped.json();
    assert.equal(closed.id, record.id);
    assert.ok(closed.endAt > startAt);
    assert.equal((await request('POST', `/time-records/${record.id}/stop`, {})).status, 409);
    const { data: records } = await (await request('GET', '/time-records')).json();
    assert.equal(records.length, 1);
  }));

test('unified context, timetable writes and stale course revisions share the persisted API state', async () =>
  fixture(async ({ request }) => {
    let response = await request('PATCH', '/schedule', {
      semesterStart: '2026-09-07',
      totalWeeks: 18,
      timeZone: 'Asia/Shanghai',
    });
    assert.equal(response.status, 200);
    const input = {
      name: 'API Chemistry',
      weekday: 1,
      start: '08:00',
      end: '09:40',
      weeks: [1, 3],
      location: 'H4306',
      teacher: '',
      color: '#4264b2',
      excludedDates: [],
    };
    response = await request('POST', '/schedule/courses', input);
    assert.equal(response.status, 200);
    const etag = response.headers.get('etag')!,
      { data: course } = await response.json();
    assert.equal(
      (
        await request(
          'PATCH',
          `/schedule/courses/${course.id}`,
          { location: 'H3304' },
          { 'If-Match': etag },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await request(
          'PATCH',
          `/schedule/courses/${course.id}`,
          { location: 'stale' },
          { 'If-Match': etag },
        )
      ).status,
      409,
    );
    const { data: events } = await (
      await request('GET', '/schedule/occurrences?from=1788737400000&until=1791329400000')
    ).json();
    assert.equal(events[0].start, Date.parse('2026-09-07T00:00:00Z'));
    assert.equal(events[0].location, 'H3304');
    const { data: context } = await (await request('GET', '/context')).json();
    assert.equal(context.timeZone, 'Asia/Shanghai');
    assert.equal(context.courseTimeZone, 'Asia/Shanghai');
    assert.ok(Array.isArray(context.tasks));
  }));

test('task tracking appears in shared timer, survives pause/resume and writes the task-linked record', async () =>
  fixture(async ({ request, service }) => {
    assert.equal((await request('POST', '/timelog/activities', { name: '任务活动' })).status, 201);
    const { data: task } = await (await request('POST', '/tasks', { title: 'Track this' })).json();
    const response = await request('POST', `/tasks/${task.id}/track`, {});
    assert.equal(response.status, 200);
    const { data: timer } = await response.json();
    assert.equal(timer.taskId, task.id);
    assert.equal((await request('POST', '/timelog/timer/pause', { timerId: 'stale' })).status, 409);
    assert.equal(
      (await request('POST', '/timelog/timer/pause', { timerId: timer.id })).status,
      200,
    );
    await service.mutate((s) => ({
      ...s,
      timelog: {
        ...s.timelog,
        timer: {
          ...s.timelog.timer!,
          startedAt: Date.now() - 60000,
          runningSince: Date.now() - 60000,
          spans: [],
        },
      },
    }));
    assert.equal((await request('POST', '/timelog/timer/stop', { timerId: timer.id })).status, 200);
    const { data: records } = await (await request('GET', '/timelog/records')).json();
    assert.equal(records.items[0].taskId, task.id);
    assert.equal((await service.snapshot()).state.timelog.records[0].taskId, task.id);
  }));

test('course import preview is read-only and repeat import keeps a single stable course ID', async () =>
  fixture(async ({ request, service }) => {
    const content = 'name,weekday,start,end,weeks,location\nCSV Class,1,08:00,09:40,1-16,H4306';
    const input = { name: 'course.csv', content };
    assert.equal((await request('POST', '/schedule/import', input)).status, 200);
    assert.equal((await service.snapshot()).state.schedule.courses.length, 0);
    assert.equal(
      (await request('POST', '/schedule/import', { ...input, preview: false })).status,
      200,
    );
    assert.equal(
      (await request('POST', '/schedule/import', { ...input, preview: false })).status,
      200,
    );
    assert.equal((await service.snapshot()).state.schedule.courses.length, 1);
    assert.equal(
      (await request('POST', '/schedule/import', { ...input, content: 'bad', preview: false }))
        .status,
      400,
    );
    assert.equal((await service.snapshot()).state.schedule.courses.length, 1);
  }));

async function fixture(
  run: (context: {
    service: StateService;
    url: string;
    token: string;
    request: (
      method: string,
      route: string,
      body?: unknown,
      headers?: Record<string, string>,
    ) => Promise<Response>;
  }) => Promise<void>,
) {
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'clearlist-api-'));
  const service = new StateService(new FileStore(directory));
  const api = await startApi(service, 0);
  const request = (
    method: string,
    route: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(`${api.info.url}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${api.info.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    await run({ service, ...api.info, request });
  } finally {
    await api.close();
    assert.ok(directory.startsWith(base + path.sep));
    await rm(directory, { recursive: true, force: true });
  }
}
test('API rejects missing authentication, browser origins and forged hosts', async () =>
  fixture(async ({ url, request, service }) => {
    assert.equal((await fetch(`${url}/health`)).status, 401);
    assert.equal(
      (await request('GET', '/health', undefined, { Origin: 'https://example.com' })).status,
      403,
    );
    const forged = await new Promise<number>((resolve, reject) => {
      const req = httpRequest(`${url}/health`, { headers: { Host: 'example.com' } }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(forged, 403);
    const health = await request('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal((await health.json()).data.capabilities.taskRecordLinks, true);
    const config = JSON.parse(
      await readFile(path.join(service.storage.directory, 'api.json'), 'utf8'),
    );
    assert.equal(config.url, url);
  }));
test('task creation, lookup, pagination, search and strict validation share persisted state', async () =>
  fixture(async ({ service, request }) => {
    let response = await request('POST', '/tasks', {
      title: 'API task',
      notes: 'searchable',
      dates: { ['2026-10-26']: null },
    });
    assert.equal(response.status, 200);
    const { data: task } = await response.json();
    assert.equal((await (await request('GET', `/tasks/${task.id}`)).json()).data.title, 'API task');
    const list = (await (await request('GET', '/tasks?q=searchable&limit=1')).json()).data;
    assert.equal(list.total, 1);
    assert.equal(list.items[0].id, task.id);
    for (const input of [
      { title: 'Invalid', dates: { ['2026-02-30']: null } },
      { title: 'Invalid', listId: 'missing' },
      { title: 'Invalid', completedAt: now() },
    ])
      assert.equal((await request('POST', '/tasks', input)).status, 400);
    assert.equal((await request('GET', '/tasks?limit=9999')).status, 400);
    assert.equal((await service.snapshot()).state.tasks.length, 1);
    assert.equal(
      JSON.parse(await readFile(service.storage.file, 'utf8')).tasks[0].title,
      'API task',
    );
  }));
test('ETag protects stale API writes and field deltas merge disjoint UI edits', async () =>
  fixture(async ({ service, request }) => {
    const created = await request('POST', '/tasks', { title: 'Original' });
    const etag = created.headers.get('etag')!;
    const task = (await created.json()).data;
    const base = (await service.snapshot()).state;
    const local = {
      ...base,
      tasks: base.tasks.map((t) => ({ ...t, notes: 'UI notes', updatedAt: now() })),
    };
    assert.equal(
      (await request('PATCH', `/tasks/${task.id}`, { title: 'AI title' }, { 'If-Match': etag }))
        .status,
      200,
    );
    assert.equal(
      (await request('PATCH', `/tasks/${task.id}`, { estimatedMinutes: 20 }, { 'If-Match': etag }))
        .status,
      409,
    );
    await service.patch(diffState(base, local));
    const saved = (await service.snapshot()).state.tasks[0];
    assert.equal(saved.title, 'AI title');
    assert.equal(saved.notes, 'UI notes');
    const conflict = { ...base, tasks: [{ ...base.tasks[0], title: 'Conflicting UI title' }] };
    await assert.rejects(service.patch(diffState(base, conflict)), StateConflict);
    assert.equal((await service.snapshot()).state.tasks[0].title, 'AI title');
  }));
test('completion and reopening are idempotent and preserve recurring task history', async () =>
  fixture(async ({ request, service }) => {
    const task = (
      await (
        await request('POST', '/tasks', { title: 'Daily', dates: { ['2026-10-19']: null } })
      ).json()
    ).data;
    for (let i = 0; i < 2; i++)
      assert.equal((await request('POST', `/tasks/${task.id}/complete`)).status, 200);
    assert.equal((await service.snapshot()).state.tasks.length, 1);
    await request('POST', `/tasks/${task.id}/reopen`);
    await request('POST', `/tasks/${task.id}/complete`);
    assert.equal((await service.snapshot()).state.tasks.length, 1);
    assert.equal((await service.snapshot()).state.tasks.length, 1);
  }));
test('soft deletion and list removal preserve task data and support restoration', async () =>
  fixture(async ({ request, service }) => {
    const list = (
      await (await request('POST', '/lists', { name: 'Research', color: '#326559' })).json()
    ).data;
    const task = (
      await (await request('POST', '/tasks', { title: 'Keep me', listId: list.id })).json()
    ).data;
    await request('DELETE', `/tasks/${task.id}`);
    assert.equal((await request('PATCH', `/tasks/${task.id}`, { notes: 'blocked' })).status, 409);
    assert.equal((await (await request('GET', '/tasks?view=trash')).json()).data.total, 1);
    await request('POST', `/tasks/${task.id}/restore`);
    await request('DELETE', `/lists/${list.id}`);
    const state = (await service.snapshot()).state;
    assert.equal(state.tasks[0].listId, 'inbox');
    assert.equal(state.tasks[0].title, 'Keep me');
    assert.equal((await request('DELETE', '/lists/inbox')).status, 409);
  }));
test('removed Pomodoro routes cannot create or modify legacy focus data', async () =>
  fixture(async ({ request, service }) => {
    const original = await service.mutate((state) => ({
      ...state,
      timer: {
        id: 'legacy-focus-timer',
        taskId: null,
        title: 'Old active focus',
        kind: 'focus',
        duration: 1500,
        remaining: 1500,
        endAt: null,
      },
      sessions: [
        {
          id: 'legacy-focus-session',
          taskId: null,
          title: 'Old completed focus',
          minutes: 25,
          completedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    }));
    assert.equal((await request('GET', '/focus')).status, 404);
    for (const action of ['start', 'pause', 'resume', 'cancel'])
      assert.equal(
        (await request('POST', `/focus/${action}`, { minutes: 1, kind: 'focus' })).status,
        404,
      );
    assert.equal((await request('PATCH', '/settings', { focusMinutes: 1 })).status, 400);
    assert.equal((await request('PATCH', '/settings', { breakMinutes: 1 })).status, 400);
    assert.deepEqual(await service.snapshot(), original);
    const spec = await (await request('GET', '/openapi.json')).json();
    assert.equal(
      Object.keys(spec.paths).some((route) => route.startsWith('/focus')),
      false,
    );
  }));
test('JSON import/export excludes credentials and invalid imports do not change data', async () =>
  fixture(async ({ request, token, service }) => {
    const incoming = { ...emptyState(), tasks: [newTask('Imported')] };
    assert.equal((await request('POST', '/import', incoming)).status, 200);
    assert.equal((await request('POST', '/import', incoming)).status, 200);
    assert.equal((await request('POST', '/import', { version: 2 })).status, 400);
    const exported = await (await request('GET', '/export')).text();
    assert.equal(exported.includes(token), false);
    assert.equal(JSON.parse(exported).data.tasks.length, 1);
    assert.equal((await service.snapshot()).state.tasks[0].title, 'Imported');
    const spec = await (await request('GET', '/openapi.json')).json();
    assert.equal(spec.openapi, '3.0.3');
    assert.ok(spec.paths['/tasks']);
    const schema = spec.components.schemas.State;
    assert.equal(schema.type, 'object');
    assert.ok(schema.properties.tasks.items.properties.dates);
    assert.ok(schema.properties.repeatRules.items.properties.occurrences);
    assert.equal(schema.properties.tasks.items.properties.difficulty.default, 'easy');
    assert.equal(
      spec.paths['/import'].post.requestBody.content['application/json'].schema.type,
      'object',
    );
    for (const method of ['patch', 'delete'])
      assert.deepEqual(
        spec.paths['/tasks/{id}/subtasks/{subtaskId}'][method].parameters
          .filter((parameter: { in: string }) => parameter.in === 'path')
          .map((parameter: { name: string }) => parameter.name),
        ['id', 'subtaskId'],
      );
  }));
test('field delta rejects orphan references and does not mutate its input', () => {
  const task = newTask('Original');
  const base = { ...emptyState(), tasks: [task] };
  const next = { ...base, tasks: [{ ...task, listId: 'missing' }] };
  assert.throws(() => applyDelta(base, diffState(base, next)));
  assert.equal(base.tasks[0].listId, 'inbox');
});

test('failed persistence does not publish a state and a later mutation can recover', async () =>
  fixture(async ({ service }) => {
    const original = await service.snapshot();
    const save = service.storage.save.bind(service.storage);
    let broadcasts = 0;
    service.subscribe(() => {
      broadcasts++;
    });
    service.storage.save = async () => {
      throw new Error('Simulated disk failure');
    };
    await assert.rejects(
      service.mutate((s) => ({ ...s, tasks: [newTask('Unsaved')] })),
      /disk failure/,
    );
    assert.deepEqual(await service.snapshot(), original);
    assert.equal(broadcasts, 0);
    service.storage.save = save;
    await service.mutate((s) => ({ ...s, tasks: [newTask('Saved')] }));
    assert.equal(broadcasts, 1);
    assert.equal((await service.snapshot()).state.tasks[0].title, 'Saved');
  }));

test('desktop API uses an available port when Windows reserves its default; strict server keeps its port', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dayweave-reserved-port-'));
  const service = new StateService(new FileStore(directory));
  const original = Server.prototype.listen;
  const reserved = 49731;
  t.mock.method(
    Server.prototype,
    'listen',
    function (this: Server, ...args: Parameters<typeof original>) {
      if (Number(args[0]) === reserved) {
        queueMicrotask(() =>
          this.emit('error', Object.assign(new Error('reserved by Windows'), { code: 'EACCES' })),
        );
        return this;
      }
      return original.apply(this, args);
    },
  );
  try {
    const api = await startApi(service, reserved);
    try {
      assert.notEqual(new URL(api.info.url).port, String(reserved));
      const response = await fetch(api.info.url + '/health', {
        headers: { Authorization: 'Bearer ' + api.info.token },
      });
      assert.equal(response.status, 200);
      const credentials = JSON.parse(await readFile(path.join(directory, 'api.json'), 'utf8'));
      assert.equal(credentials.url, api.info.url);
    } finally {
      await api.close();
    }
    await assert.rejects(startApi(service, reserved, undefined, { strictPort: true }), {
      code: 'EACCES',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
