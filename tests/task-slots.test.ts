import { scriptPeriod, scriptSlots, scriptTasks } from '../src/timelog/script-api';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {
  changeSubtask,
  dateKey,
  deletePlanGroup,
  newPlanGroup,
  newTask,
  stateSchema,
} from '../src/model';
import { subtaskSlot, taskSlotSubtasks } from '../src/task-domain';
import { planGroupBounds, readPlanGroupBounds } from '../src/plan-groups';
import { getTimeZone, setTimeZone, setDayStart } from '../src/timezone';
import { fromDocument, mergeDocuments, toDocument } from '../src/sync/document';
import { applyDelta, commitState, diffState } from '../src/state-delta';
import { FileStore } from '../electron/storage';
import { StateService } from '../electron/state-service';
import { startApi } from '../electron/api';
import { stateWithActivities } from './fixtures/activities';

test('slot completion stays in its original slot after later work, undo, deletion and sync', () => {
  setTimeZone('Asia/Shanghai');
  setDayStart('04:00');
  const day = '2026-12-09';
  const state = stateWithActivities();
  state.settings.dayStartsAt = '04:00';
  const morning = newPlanGroup(day, { title: '上午', from: '08:00', until: '12:00' });
  const afternoon = newPlanGroup(day, { title: '下午', from: '13:00', until: '18:00' });
  state.planGroups = [morning, afternoon];
  const original = newTask('复习', {
    dates: { [day]: [morning.id, afternoon.id] },
    subtasks: ['1', '2', '3'].map((id) => ({ id, title: id, done: false })),
  });
  let task = changeSubtask(original, '1', { done: true }, `${day}T01:00:00Z`, morning.id);
  task = changeSubtask(task, '2', { done: true }, `${day}T02:00:00Z`, morning.id);
  assert.deepEqual(
    taskSlotSubtasks(task, day, afternoon.id).map((row) => row.id),
    ['3'],
  );
  assert.deepEqual(
    taskSlotSubtasks(task, day, morning.id, true).map((row) => row.id),
    ['1', '2'],
  );
  task = changeSubtask(task, '3', { done: true }, `${day}T06:00:00Z`, afternoon.id);
  assert.equal(task.history.at(-1)?.planGroupId, afternoon.id);
  task = changeSubtask(task, '1', { done: false }, `${day}T07:00:00Z`, afternoon.id);
  assert.equal(subtaskSlot(task.subtasks[0], day, morning.id), true);
  assert.equal(subtaskSlot(task.subtasks[0], day, afternoon.id), false);
  task = changeSubtask(task, '1', { deletedAt: `${day}T07:05:00Z` });
  state.tasks = [task];
  const saved = stateSchema.parse(state);
  assert.deepEqual(fromDocument(toDocument(saved), saved).tasks, saved.tasks);
  const before = { ...saved, tasks: [original] };
  assert.deepEqual(applyDelta(before, diffState(before, saved)).tasks, saved.tasks);
  const removed = deletePlanGroup(saved, morning.id);
  assert.equal(removed.tasks[0].dates[day], afternoon.id);
  assert.equal(subtaskSlot(removed.tasks[0].subtasks[0], day, morning.id), true);
  const period = scriptPeriod({ period: 'day' }, day, Date.parse(`${day}T14:00:00+08:00`));
  assert.equal(scriptSlots(saved, period)[0].start, Date.parse(`${day}T08:00:00+08:00`));
  assert.deepEqual(
    new Set(scriptTasks(saved, period)[0].slots[day] as string[]),
    new Set([morning.title, afternoon.title]),
  );
});

test('independent same-day membership edits merge without dropping another slot', () => {
  const state = stateWithActivities();
  const day = '2026-12-09';
  const groups = ['A', 'B', 'C'].map((title) => newPlanGroup(day, { title }));
  state.planGroups = groups;
  state.tasks = [newTask('分段', { dates: { [day]: groups[0].id } })];
  const local = structuredClone(state),
    remote = structuredClone(state);
  local.tasks[0].dates[day] = [groups[0].id, groups[1].id];
  remote.tasks[0].dates[day] = [groups[0].id, groups[2].id];
  const merged = fromDocument(
    mergeDocuments(toDocument(state), toDocument(local), toDocument(remote)),
    state,
  );
  assert.deepEqual(
    new Set(merged.tasks[0].dates[day] as string[]),
    new Set(groups.map((group) => group.id)),
  );
  const unplanned = structuredClone(state);
  unplanned.tasks[0].dates = {};
  const first = structuredClone(unplanned),
    second = structuredClone(unplanned);
  first.tasks[0].dates[day] = groups[0].id;
  second.tasks[0].dates[day] = groups[1].id;
  const both = fromDocument(
    mergeDocuments(toDocument(unplanned), toDocument(first), toDocument(second)),
    state,
  );
  assert.deepEqual(
    new Set(both.tasks[0].dates[day] as string[]),
    new Set([groups[0].id, groups[1].id]),
  );
  assert.throws(() =>
    stateSchema.parse({
      ...state,
      tasks: [{ ...state.tasks[0], dates: { [day]: ['same', 'same'] } }],
    }),
  );
});

test('slot ranges use the business boundary and DST wall clocks', () => {
  setTimeZone('Asia/Shanghai');
  setDayStart('04:00');
  const night = planGroupBounds({ date: '2026-12-09', from: '23:00', until: '02:00' })!;
  assert.equal(night.end - night.start, 3 * 3600000);
  assert.throws(() => newPlanGroup('2026-12-09', { title: '逆序', from: '15:00', until: '13:00' }));
  assert.throws(() => newPlanGroup('2026-12-09', { title: '缺结束', from: '15:00' }));
  setTimeZone('America/New_York');
  setDayStart('00:00');
  const dst = planGroupBounds({ date: '2026-03-08', from: '01:00', until: '04:00' })!;
  assert.equal(dst.end - dst.start, 2 * 3600000);
  setTimeZone('Asia/Shanghai');
  setDayStart('04:00');
});

test('slot ranges check resolved instants and keep Temporal compatible handling', () => {
  const zone = 'America/New_York';
  const spring = { date: '2026-03-08', from: '02:30' };
  assert.throws(() => planGroupBounds({ ...spring, until: '03:00' }, '00:00', zone), /夏令时/);
  assert.throws(
    () => planGroupBounds({ ...spring, from: '02:00', until: '03:00' }, '00:00', zone),
    /夏令时/,
  );
  assert.throws(
    () => planGroupBounds({ ...spring, from: '03:00', until: '04:00' }, '02:30', zone),
    /夏令时/,
  );
  assert.throws(
    () => planGroupBounds({ date: '2026-03-07', from: '23:00', until: '02:30' }, '03:00', zone),
    /夏令时/,
  );
  assert.deepEqual(planGroupBounds({ ...spring, until: '04:00' }, '00:00', zone), {
    start: Date.parse('2026-03-08T07:30:00Z'),
    end: Date.parse('2026-03-08T08:00:00Z'),
  });
  assert.deepEqual(
    planGroupBounds({ date: '2026-11-01', from: '01:30', until: '02:00' }, '00:00', zone),
    {
      start: Date.parse('2026-11-01T05:30:00Z'),
      end: Date.parse('2026-11-01T07:00:00Z'),
    },
  );
  assert.deepEqual(
    planGroupBounds({ date: '2026-03-07', from: '23:00', until: '03:00' }, '03:00', zone),
    {
      start: Date.parse('2026-03-08T04:00:00Z'),
      end: Date.parse('2026-03-08T07:00:00Z'),
    },
  );
});

test('state transitions and slot creation use the supplied settings zone', () => {
  const previousZone = getTimeZone();
  const state = stateWithActivities();
  const settings = { ...state.settings, dayStartsAt: '00:00', timeZone: 'Asia/Shanghai' };
  const fields = { title: '凌晨', from: '02:30', until: '03:00' };
  const date = '2026-03-08';
  try {
    setTimeZone('America/New_York');
    const group = newPlanGroup(date, fields, settings);
    const saved = commitState(state, { ...state, settings, planGroups: [group] });
    assert.deepEqual(saved.planGroups, [group]);

    setTimeZone('Asia/Shanghai');
    const newSettings = { ...settings, timeZone: 'America/New_York' };
    assert.throws(() => newPlanGroup(date, fields, newSettings), /夏令时/);
    assert.throws(() => commitState(saved, { ...saved, settings: newSettings }), /夏令时/);
    assert.deepEqual(
      commitState(saved, { ...deletePlanGroup(saved, group.id), settings: newSettings }).settings,
      newSettings,
    );

    const receiver = stateSchema.parse({ ...state, settings: newSettings });
    const legacyIncoming = fromDocument(toDocument({ ...receiver, planGroups: [group] }), receiver);
    assert.throws(() => commitState(receiver, legacyIncoming), /夏令时/);
    assert.doesNotThrow(() => commitState(legacyIncoming, legacyIncoming));
    const { dayStartsAt: _explicitBoundary, ...implicitSettings } = legacyIncoming.settings;
    assert.doesNotThrow(() =>
      commitState(legacyIncoming, { ...legacyIncoming, settings: implicitSettings }),
    );
  } finally {
    setTimeZone(previousZone);
  }
});

test('legacy slots that fail instant validation remain readable, editable and deletable', async () => {
  const root = path.join(os.tmpdir(), '.agents');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, 'dayweave-old-slot-'));
  const storage = new FileStore(directory);
  const service = new StateService(storage);
  const state = stateWithActivities();
  const settings = { ...state.settings, timeZone: 'America/New_York', dayStartsAt: '03:00' };
  const group = newPlanGroup('2026-03-07', { title: '旧夜间计划', minutes: 20 }, settings);
  const legacy = { ...group, until: '02:30' };
  const task = newTask('旧档案任务', { dates: { [legacy.date]: legacy.id } });
  const raw = JSON.stringify({ ...state, settings, planGroups: [legacy], tasks: [task] });
  try {
    await writeFile(storage.file, raw);
    await writeFile(storage.backup, JSON.stringify(state));
    const loaded = await service.snapshot();
    assert.equal(loaded.recovered, false);
    assert.equal(await readFile(storage.file, 'utf8'), raw);
    assert.deepEqual(loaded.state.planGroups, [legacy]);
    assert.equal(loaded.state.tasks[0].dates[legacy.date], legacy.id);
    assert.equal(readPlanGroupBounds(legacy, settings.dayStartsAt, settings.timeZone), undefined);
    assert.equal(readPlanGroupBounds(group, settings.dayStartsAt, settings.timeZone), null);

    const edited = await service.mutate((current) => ({
      ...current,
      planGroups: [{ ...current.planGroups[0], note: '保留原时间' }],
    }));
    assert.deepEqual(edited.state.planGroups, [{ ...legacy, note: '保留原时间' }]);
    assert.equal(await readFile(storage.backup, 'utf8'), raw);
    await assert.rejects(
      service.mutate((current) => ({ ...current, planGroups: [{ ...legacy, until: '02:45' }] })),
      /夏令时/,
    );
    await assert.rejects(
      service.mutate((current) => ({
        ...current,
        planGroups: [...current.planGroups, { ...legacy, id: 'new-slot' }],
      })),
      /夏令时/,
    );

    const removed = await service.mutate((current) => deletePlanGroup(current, legacy.id));
    assert.ok(removed.state.planGroups[0].deletedAt);
    assert.equal(removed.state.planGroups[0].until, legacy.until);
    assert.equal(removed.state.tasks[0].dates[legacy.date], null);
    await assert.rejects(
      service.mutate((current) => ({ ...current, planGroups: [legacy] })),
      /夏令时/,
    );
    const repaired = await service.mutate((current) => ({
      ...current,
      planGroups: [{ ...legacy, until: '03:00' }],
    }));
    assert.equal(repaired.state.planGroups[0].until, '03:00');
  } finally {
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  }
});

test('HTTP rejects invalid effective slot ranges and settings changes atomically', async () => {
  const root = path.join(os.tmpdir(), '.agents');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, 'dayweave-slot-time-zone-'));
  const service = new StateService(new FileStore(directory));
  await service.restore(stateWithActivities());
  const api = await startApi(service, 0);
  const request = async (method: string, route: string, body?: unknown, expected = 200) => {
    const response = await fetch(api.info.url + route, {
      method,
      headers: {
        Authorization: `Bearer ${api.info.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await response.json();
    assert.equal(response.status, expected, JSON.stringify(value));
    return value.data;
  };
  try {
    const timeZone = 'America/New_York';
    const fields = { date: '2026-03-08', title: '凌晨', from: '02:30', until: '03:00' };
    const original = await request('PATCH', '/settings', {
      timeZone: 'Asia/Shanghai',
      dayStartsAt: '00:00',
    });
    const shanghaiSlot = await request('POST', '/plan-groups', fields);
    await request('PATCH', '/settings', { timeZone }, 400);
    assert.deepEqual(await request('GET', '/settings'), original);
    await request('DELETE', `/plan-groups/${shanghaiSlot.id}`);
    await request('PATCH', '/settings', { timeZone });
    await request('POST', '/plan-groups', fields, 400);
    const nySlot = await request('POST', '/plan-groups', { ...fields, until: '04:00' });
    await request('PATCH', `/plan-groups/${nySlot.id}`, { until: fields.until }, 400);
    assert.deepEqual(await request('GET', `/plan-groups?date=${fields.date}`), [nySlot]);
    await request('DELETE', `/plan-groups/${nySlot.id}`);

    const lateSettings = await request('PATCH', '/settings', { dayStartsAt: '04:00' });
    await request('POST', '/plan-groups', {
      date: '2026-03-07',
      title: '睡前',
      from: '23:00',
      until: '02:30',
    });
    await request('PATCH', '/settings', { dayStartsAt: '03:00' }, 400);
    assert.deepEqual(await request('GET', '/settings'), lateSettings);
  } finally {
    await api.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  }
});

test('real HTTP and CLI preserve multiple assignments and scoped completion after reloading the profile', async () => {
  const root = path.join(os.tmpdir(), '.agents');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, 'dayweave-slots-'));
  const service = new StateService(new FileStore(directory));
  await service.restore(stateWithActivities());
  const api = await startApi(service, 0);
  const request = async (method: string, route: string, body?: unknown, expected = 200) => {
    const response = await fetch(api.info.url + route, {
      method,
      headers: {
        Authorization: `Bearer ${api.info.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await response.json();
    assert.equal(response.status, expected, JSON.stringify(value));
    return value.data;
  };
  try {
    const day = dateKey();
    const presets = await request('GET', '/plan-groups/presets');
    assert.equal(presets.length, 3);
    assert.equal(presets[0].from, '08:00');
    const a = await request('POST', '/plan-groups', {
      date: day,
      title: '上午',
      from: '08:00',
      until: '12:00',
    });
    const b = await request('POST', '/plan-groups', {
      date: day,
      title: '下午',
      from: '13:00',
      until: '18:00',
    });
    await request(
      'POST',
      '/plan-groups',
      { date: day, title: '逆序', from: '15:00', until: '12:00' },
      400,
    );
    const task = await request('POST', '/tasks', {
      title: '分段复习',
      dates: { [day]: [a.id, b.id] },
      subtasks: [{ id: '1', title: '第一节', done: false }],
    });
    await request('PATCH', `/tasks/${task.id}/subtasks/1`, { done: true, planGroupId: a.id });
    await writeFile(path.join(directory, 'api.json'), JSON.stringify(api.info));
    const { stdout } = await promisify(execFile)(process.execPath, [
      'scripts/api.mjs',
      '--profile',
      directory,
      'GET',
      `/tasks/${task.id}`,
    ]);
    const actual = JSON.parse(stdout).data;
    assert.equal(actual.subtasks[0].history[0].planGroupId, a.id);
    assert.equal(actual.history.at(-1).planGroupId, a.id);
    await request('POST', `/tasks/${task.id}/reopen`, { planGroupId: 'invalid' }, 400);
    await service.flush();
    const reload = new StateService(new FileStore(directory));
    try {
      assert.deepEqual((await reload.snapshot()).state.tasks[0], actual);
    } finally {
      reload.dispose();
      await reload.flush();
    }
  } finally {
    await api.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  }
});
