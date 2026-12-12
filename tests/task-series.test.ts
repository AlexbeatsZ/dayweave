import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { StateService } from '../electron/state-service.js';
import { FileStore } from '../electron/storage.js';
import { DesktopSync } from '../electron/sync.js';
import { configureRecurrence, disableRecurrence, newEvent } from '../src/event-domain.js';
import {
  emptyState,
  mergeImport,
  newPlanGroup,
  newTask,
  stateSchema,
  type AppState,
} from '../src/model.js';
import { applyDelta, commitState, diffState, StateConflict } from '../src/state-delta.js';
import { fetchEnvelope, SyncClient } from '../src/sync/client.js';
import {
  fromDocument,
  mergeDocuments,
  migrateLegacyDocument,
  overlayNewEdits,
  toDocument,
  type SyncDocument,
} from '../src/sync/document.js';
import {
  previewTaskSeries,
  saveTask,
  setTaskDone,
  type TaskSavePatch,
} from '../src/task-domain.js';
import { configureRepeat, generateRepeatedTasks } from '../src/task-repeat.js';
import { shiftDay, zoneDateKey } from '../src/timezone.js';
import { stateWithActivities } from './fixtures/activities.js';

const prefix = 'a90c1234-1eaa-46dd-8f0d-c2a431cae9a0';
const firstDay = '2026-11-05';
const completedAt = `${firstDay}T10:00:00.000Z`;
const at = Date.parse(`${firstDay}T12:00:00Z`);
const wireDocument = (state: AppState): SyncDocument =>
  JSON.parse(JSON.stringify(toDocument(state)));

function editSeries(state: AppState, id: string, patch: TaskSavePatch) {
  return commitState(
    state,
    saveTask(state, { kind: 'edit', id, patch, scope: { kind: 'all', confirmed: true } }),
  );
}

test('a finite series updates changed properties and retains each instance and its history', () => {
  const state = stateWithActivities();
  const slot = newPlanGroup(firstDay, { title: '历史时段' });
  const secondSlot = newPlanGroup(firstDay, { title: '另一时段' });
  state.planGroups = [slot, secondSlot];
  state.lists.push({ id: 'study-list', name: '学习计划', order: 1, color: '#4264b2' });
  const selected = newTask('原任务', {
    id: `${prefix}-10`,
    notes: '相同的提交值',
    tags: ['复习'],
    dates: { [firstDay]: slot.id },
    subtasks: [{ id: 'reading', title: '继续阅读', done: false }],
  });
  const older = setTaskDone(
    newTask('独立标题', {
      id: `${prefix}-2`,
      notes: '已完成实例的备注',
      tags: ['以前的标签'],
      difficulty: 'hard',
      actualMinutes: 50.5,
      estimatedMinutes: 90,
      dates: { [firstDay]: [slot.id, secondSlot.id].sort() },
      pinned: true,
      order: 15,
      subtasks: [
        { id: 'old-reading', title: '原子任务', done: false },
        { id: 'removed-child', title: '已删除子任务', done: false, deletedAt: completedAt },
      ],
    }),
    true,
    completedAt,
    slot.id,
  );
  const tombstone = newTask('已删实例', { id: `${prefix}-12`, deletedAt: completedAt });
  const stranger = newTask(selected.title, { id: `${prefix}-unrelated-0` });
  const event = newEvent({ title: '同前缀日程', id: `${prefix}-13`, date: firstDay });
  state.calendarEvents = [event];
  state.tasks = [selected, older, tombstone, stranger];
  state.timelog.records = [
    {
      id: 'linked-study',
      activityId: 'study',
      nature: 'positive',
      taskId: older.id,
      tags: [],
      note: '历史关联',
      spans: [{ start: at - 60000, end: at }],
      updatedAt: at,
      deletedAt: null,
    },
  ];
  const before = stateSchema.parse(state);
  const frozen = structuredClone(before);
  const patch = {
    title: '一起改名',
    notes: selected.notes,
    difficulty: 'medium',
    listId: 'study-list',
    tags: ['新标签'],
    estimatedMinutes: 0,
    actualMinutes: 3.25,
    dates: { '2026-11-06': null },
    subtasks: [{ id: 'reading', title: '本次读完', done: true }],
    pinned: true,
    order: 30,
  } satisfies TaskSavePatch;

  const { affectedFingerprint: _fingerprint, ...preview } = previewTaskSeries(
    before,
    selected.id,
    patch,
  );
  assert.deepEqual(preview, {
    fields: ['title', 'estimatedMinutes', 'difficulty', 'listId', 'tags'],
    additionalInstanceCount: 1,
    templateCount: 0,
  });
  assert.throws(
    () =>
      saveTask(before, {
        kind: 'edit',
        id: selected.id,
        patch,
        scope: { kind: 'all', confirmed: false },
      }),
    { status: 400 },
  );
  for (const id of [tombstone.id, `${prefix}-300`]) {
    assert.throws(() => saveTask(before, { kind: 'edit', id, patch, expectedTask: selected }), {
      status: 409,
      message: '任务已在其他位置修改，请重新打开后编辑。',
    });
  }
  assert.throws(() => saveTask(before, { kind: 'edit', id: tombstone.id, patch }), { status: 409 });
  assert.throws(() => saveTask(before, { kind: 'edit', id: `${prefix}-300`, patch }), {
    status: 404,
  });
  assert.throws(
    () =>
      saveTask(before, {
        kind: 'edit',
        id: selected.id,
        patch,
        expectedTask: { ...before.tasks[0], title: '更新时间相同的旧标题' },
      }),
    { status: 409, message: '任务已在其他位置修改，请重新打开后编辑。' },
  );
  const single = commitState(before, saveTask(before, { kind: 'edit', id: selected.id, patch }));
  assert.deepEqual(single.tasks.slice(1), before.tasks.slice(1));
  const after = editSeries(before, selected.id, patch);
  const [edited, sibling] = after.tasks;
  assert.equal(edited.title, '一起改名');
  assert.equal(edited.actualMinutes, 3.25);
  assert.deepEqual(edited.dates, { '2026-11-06': null });
  assert.equal(edited.order, 30);
  assert.equal(edited.subtasks[0].title, '本次读完');
  assert.equal(edited.subtasks[0].done, true);
  assert.equal(edited.subtasks[0].history.length, 1);
  assert.equal(edited.history.length, 1);
  assert.deepEqual(sibling, {
    ...before.tasks[1],
    title: '一起改名',
    listId: 'study-list',
    tags: ['新标签'],
    difficulty: 'medium',
    estimatedMinutes: 0,
    updatedAt: sibling.updatedAt,
  });
  assert.deepEqual(after.tasks.slice(2), before.tasks.slice(2));
  assert.deepEqual(after.calendarEvents, before.calendarEvents);
  assert.deepEqual(after.timelog.records, before.timelog.records);
  assert.deepEqual(after.repeatRules, []);
  assert.deepEqual(after.recurrences, []);
  assert.deepEqual(before, frozen);

  const cleared = editSeries(after, selected.id, { estimatedMinutes: null });
  assert.equal(cleared.tasks[0].estimatedMinutes, null);
  assert.equal(cleared.tasks[1].estimatedMinutes, null);
  assert.deepEqual(
    editSeries(before, selected.id, { notes: selected.notes, estimatedMinutes: null }).tasks[1],
    before.tasks[1],
  );
});

function repeatingFixture(activeRule: 'cron' | 'rrule', startDay = firstDay, count = 6) {
  const state = emptyState();
  state.settings = { ...state.settings, dayStartsAt: '00:00', timeZone: 'UTC' };
  const task = newTask('原重复任务', {
    id: `${prefix}-0`,
    dates: { [startDay]: null },
    actualMinutes: 35,
    subtasks: [{ id: 'original-child', title: '模板子任务', done: false }],
  });
  state.tasks = [task];
  const cron = (current: AppState) =>
    configureRepeat(current, task, `0 6 * ${Number(startDay.slice(5, 7))} *`, [0, 2]);
  const rrule = (current: AppState) =>
    configureRecurrence(
      current,
      task,
      'task',
      [
        {
          dtstart: startDay,
          rrule: `FREQ=DAILY;COUNT=${count}`,
          rdate: [],
          exdate: [shiftDay(startDay, 3)],
          timeZone: 'UTC',
        },
      ],
      true,
      [0, 2],
    );
  const configured = activeRule === 'cron' ? cron(rrule(state)) : rrule(cron(state));
  // Switching to Cron starts at the switch time. Model a switch on the fixture's first day.
  if (activeRule === 'cron') configured.repeatRules[0].startAt = `${startDay}T00:00:00.000Z`;
  configured.repeatRules[0].template.notes = 'Cron 模板备注';
  configured.recurrences[0].taskTemplate!.notes = 'RRULE 模板备注';
  return configured;
}

function offlineEdit(state: AppState, patch: TaskSavePatch, updatedAt: string) {
  const next = editSeries(state, `${prefix}-0`, patch);
  for (const row of [...next.tasks, ...next.repeatRules, ...next.recurrences]) {
    row.updatedAt = updatedAt;
  }
  return next;
}

function assertSeriesTitle(state: AppState, title: string, notes: string) {
  for (const item of [
    ...state.tasks,
    state.repeatRules[0].template,
    state.recurrences[0].taskTemplate!,
  ]) {
    assert.equal(item.title, title);
    assert.equal(item.notes, notes);
  }
}

test('the series preview counts only changed instances and templates, including disabled generators', () => {
  const state = stateSchema.parse(repeatingFixture('cron'));
  const target = state.tasks[0];
  state.tasks.push(newTask('已经相同', { id: `${prefix}-1` }));
  state.repeatRules[0].template.title = '已经相同';
  const patch = { title: '已经相同', estimatedMinutes: null, actualMinutes: 7 };
  const { affectedFingerprint, ...preview } = previewTaskSeries(state, target.id, patch);
  assert.deepEqual(preview, {
    fields: ['title'],
    additionalInstanceCount: 0,
    templateCount: 1,
  });
  const saved = editSeries(state, target.id, patch);
  assert.deepEqual(saved.tasks[1], state.tasks[1]);
  assert.deepEqual(saved.repeatRules[0], state.repeatRules[0]);
  assert.equal(saved.recurrences[0].enabled, false);
  assert.equal(saved.recurrences[0].taskTemplate!.title, '已经相同');
  const changed = structuredClone(state);
  changed.recurrences[0].taskTemplate!.notes = '无关的独立备注';
  assert.equal(
    previewTaskSeries(changed, target.id, patch).affectedFingerprint,
    affectedFingerprint,
  );
  changed.recurrences[0].taskTemplate!.title = '另一个模板修改';
  assert.notEqual(
    previewTaskSeries(changed, target.id, patch).affectedFingerprint,
    affectedFingerprint,
  );
});

for (const activeRule of ['cron', 'rrule'] as const) {
  test(`series edits preserve generation state and subsequent ${activeRule} occurrences inherit the patch`, () => {
    const initial = generateRepeatedTasks(repeatingFixture(activeRule), '2026-11-06', at);
    const removed = initial.tasks[1];
    removed.deletedAt = completedAt;
    initial.repeatRules[0].occurrences['2026-11-07T06:00'] = `${prefix}-20`;
    initial.recurrences[0].occurrences['2026-11-07[UTC]'] = `${prefix}-20`;
    const before = stateSchema.parse(initial);
    const edited = editSeries(before, `${prefix}-0`, {
      title: '新模板标题',
      estimatedMinutes: 2.5,
      actualMinutes: 70,
    });
    assert.deepEqual(edited.repeatRules[0], {
      ...before.repeatRules[0],
      template: { ...before.repeatRules[0].template, title: '新模板标题', estimatedMinutes: 2.5 },
      updatedAt: edited.repeatRules[0].updatedAt,
    });
    assert.deepEqual(edited.recurrences[0], {
      ...before.recurrences[0],
      taskTemplate: {
        ...before.recurrences[0].taskTemplate,
        title: '新模板标题',
        estimatedMinutes: 2.5,
      },
      updatedAt: edited.recurrences[0].updatedAt,
    });
    assert.deepEqual(edited.tasks[1], before.tasks[1]);

    const reloaded = stateSchema.parse(JSON.parse(JSON.stringify(edited)));
    assert.deepEqual(generateRepeatedTasks(reloaded, '2026-11-06', at), reloaded);
    const next = generateRepeatedTasks(reloaded, '2026-11-09', at);
    const generated = next.tasks.slice(2);
    assert.deepEqual(
      generated.map((row) => row.id),
      activeRule === 'cron' ? [`${prefix}-21`, `${prefix}-22`] : [`${prefix}-21`],
    );
    assert.deepEqual(
      generated[0].dates,
      activeRule === 'cron'
        ? { '2026-11-08': null, '2026-11-10': null }
        : { '2026-11-09': null, '2026-11-11': null },
    );
    for (const task of generated) {
      assert.equal(task.title, '新模板标题');
      assert.equal(task.notes, activeRule === 'cron' ? 'Cron 模板备注' : 'RRULE 模板备注');
      assert.equal(task.estimatedMinutes, 2.5);
      assert.equal(task.actualMinutes, undefined);
      assert.deepEqual(task.history, []);
      assert.notEqual(task.subtasks[0].id, 'original-child');
      assert.equal(task.subtasks[0].done, false);
    }
    assert.deepEqual(next.tasks[1], reloaded.tasks[1]);
    assert.equal(JSON.stringify(next.tasks[1]), JSON.stringify(before.tasks[1]));
    assert.deepEqual(generateRepeatedTasks(next, '2026-11-09', at), next);
  });
}

test('a series delta preserves concurrent history and generation; a conflicting sibling rejects the delta', () => {
  const base = stateSchema.parse(generateRepeatedTasks(repeatingFixture('cron'), '2026-11-06', at));
  const [anchor, sibling] = base.tasks;
  const edited = editSeries(base, anchor.id, { title: '批量改名' });
  const remote = generateRepeatedTasks(
    {
      ...base,
      tasks: [anchor, setTaskDone(sibling, true, completedAt)],
    },
    '2026-11-07',
    at,
  );
  const delta = diffState(base, edited);
  const patched = commitState(remote, applyDelta(remote, delta));
  const synced = commitState(
    remote,
    fromDocument(mergeDocuments(toDocument(base), toDocument(edited), toDocument(remote)), remote),
  );
  for (const next of [patched, synced]) {
    assert.equal(next.tasks[0].title, '批量改名');
    assert.equal(next.tasks[1].title, '批量改名');
    assert.deepEqual(next.tasks[1].history, remote.tasks[1].history);
    assert.deepEqual(next.tasks[1].subtasks, remote.tasks[1].subtasks);
    assert.deepEqual(next.tasks.slice(2), remote.tasks.slice(2));
    assert.equal(next.repeatRules[0].template.title, '批量改名');
    assert.deepEqual(next.repeatRules[0].occurrences, remote.repeatRules[0].occurrences);
    assert.equal(next.repeatRules[0].generatedThrough, remote.repeatRules[0].generatedThrough);
    assert.equal(next.recurrences[0].taskTemplate!.title, '批量改名');
  }

  const conflict = {
    ...remote,
    tasks: [remote.tasks[0], { ...remote.tasks[1], title: '中心单独改名' }, remote.tasks[2]],
  };
  const snapshot = structuredClone(conflict);
  assert.throws(() => applyDelta(conflict, delta), StateConflict);
  assert.deepEqual(conflict, snapshot);
});

for (const activeRule of ['cron', 'rrule'] as const) {
  test(`independent series fields reach persisted instances and the next ${activeRule} occurrence`, () => {
    const base = stateSchema.parse(
      generateRepeatedTasks(repeatingFixture(activeRule), '2026-11-06', at),
    );
    const id = base.tasks[0].id;
    const local = editSeries(base, id, { title: '客户端批量改名' });
    const remote = editSeries(base, id, { notes: '中心的备注' });
    const baseDoc = wireDocument(base);
    const localDoc = wireDocument(local);
    const remoteDoc = wireDocument(remote);
    const synced = fromDocument(mergeDocuments(baseDoc, localDoc, remoteDoc), remote);
    const overlaid = fromDocument(overlayNewEdits(baseDoc, localDoc, remoteDoc), remote);
    const patched = applyDelta(remote, diffState(base, local));

    for (const result of [synced, overlaid, patched]) {
      const committed = commitState(remote, result);
      assertSeriesTitle(committed, '客户端批量改名', '中心的备注');
      const generated = generateRepeatedTasks(committed, '2026-11-07', at);
      const occurrence = generated.tasks.at(-1)!;
      assert.equal(occurrence.id, `${prefix}-2`);
      assert.deepEqual(occurrence.dates, { '2026-11-07': null, '2026-11-09': null });
      assert.equal(occurrence.title, '客户端批量改名');
      assert.equal(occurrence.notes, '中心的备注');
    }
  });
}

for (const activeRule of ['cron', 'rrule'] as const) {
  test(`the last accepted series edit wins regardless of timestamp and reaches the next ${activeRule} occurrence`, () => {
    const base = stateSchema.parse(
      generateRepeatedTasks(repeatingFixture(activeRule), '2026-11-06', at),
    );
    const baseDoc = wireDocument(base);
    const a = { title: '设备一标题', notes: '设备一的独立备注' };
    const b = { title: '设备二标题' };
    for (const [firstPatch, lastPatch] of [
      [a, b],
      [b, a],
    ]) {
      const first = wireDocument(offlineEdit(base, firstPatch, '2026-11-06T16:00:00Z'));
      const last = wireDocument(offlineEdit(base, lastPatch, '2026-11-06T09:00:00Z'));
      const received = mergeDocuments(baseDoc, first, baseDoc);
      const synced = fromDocument(mergeDocuments(baseDoc, last, received), base);
      assertSeriesTitle(synced, lastPatch.title, a.notes);
      const occurrence = generateRepeatedTasks(synced, '2026-11-07', at).tasks.at(-1)!;
      assert.equal(occurrence.id, `${prefix}-2`);
      assert.equal(occurrence.title, lastPatch.title);
      assert.equal(occurrence.notes, a.notes);
    }
  });
}

test('in-flight template edits overlay only their own fields while a stale delta rejects atomically', () => {
  const base = stateSchema.parse(repeatingFixture('cron'));
  const local = editSeries(base, base.tasks[0].id, { title: '客户端标题' });
  const remote = structuredClone(base);
  remote.repeatRules[0].template.title = '中心标题';
  remote.repeatRules[0].template.notes = '中心 Cron 备注';
  remote.recurrences[0].taskTemplate!.title = '中心标题';
  remote.recurrences[0].taskTemplate!.notes = '中心 RRULE 备注';
  const overlaid = fromDocument(
    overlayNewEdits(toDocument(base), toDocument(local), toDocument(remote)),
    remote,
  );

  assert.deepEqual(overlaid.repeatRules[0].template, {
    ...remote.repeatRules[0].template,
    title: '客户端标题',
  });
  assert.deepEqual(overlaid.recurrences[0].taskTemplate, {
    ...remote.recurrences[0].taskTemplate,
    title: '客户端标题',
  });

  const delta = diffState(base, local);
  const cronConflict = { ...base, repeatRules: remote.repeatRules };
  const rruleConflict = { ...base, recurrences: remote.recurrences };
  for (const conflict of [cronConflict, rruleConflict]) {
    const snapshot = structuredClone(conflict);
    assert.throws(() => applyDelta(conflict, delta), StateConflict);
    assert.deepEqual(conflict, snapshot);
  }
});

test('offline rule choices share one active mode and generation preserves both histories', () => {
  const base = repeatingFixture('cron');
  const task = base.tasks[0];
  base.repeatRules = [];
  base.recurrences = [];
  const cron = configureRepeat(base, task, '0 6 * * *');
  const rrule = configureRecurrence(base, task, 'task', [
    { dtstart: firstDay, rrule: 'FREQ=DAILY', rdate: [], exdate: [], timeZone: 'UTC' },
  ]);
  const baseDoc = wireDocument(base);
  const modes = (state: AppState) => [state.repeatRules[0].enabled, state.recurrences[0].enabled];
  for (const [first, last, expected] of [
    [cron, rrule, [false, true]],
    [rrule, cron, [true, false]],
  ] as const) {
    const previous = generateRepeatedTasks(first, '2026-11-06', at);
    const received = wireDocument(previous);
    const changes = wireDocument(last);
    const merged = fromDocument(mergeDocuments(baseDoc, changes, received), previous);
    assert.deepEqual(modes(merged), expected);
    assert.deepEqual(
      modes(fromDocument(overlayNewEdits(baseDoc, changes, received), previous)),
      expected,
    );
    assert.throws(() => applyDelta(previous, diffState(base, last)), StateConflict);
    assert.deepEqual(modes(applyDelta(previous, diffState(base, last), false)), expected);

    const notes = '独立备注仍会合并';
    const staleNote = editSeries(previous, task.id, { notes });
    const unseen = newTask('中心单独新增的实例', { id: `${prefix}-20`, notes: '独立实例备注' });
    const destination = wireDocument({ ...merged, tasks: [...merged.tasks, unseen] });
    for (const result of [
      mergeDocuments(received, wireDocument(staleNote), destination),
      overlayNewEdits(received, wireDocument(staleNote), destination),
      mergeDocuments(received, destination, wireDocument(staleNote)),
    ]) {
      const updated = fromDocument(result, merged);
      assert.deepEqual(modes(updated), expected);
      assert.equal(updated.tasks[0].notes, notes);
      assert.deepEqual(
        updated.tasks.find((row) => row.id === unseen.id),
        unseen,
      );
      assert.equal(updated.repeatRules[0].template.notes, notes);
      assert.equal(updated.recurrences[0].taskTemplate!.notes, notes);
      const next = generateRepeatedTasks(updated, '2026-11-07', at);
      assert.deepEqual(
        next.tasks.filter((row) => row.id !== unseen.id).map((row) => row.dates),
        [{ [firstDay]: null }, { '2026-11-06': null }, { '2026-11-07': null }],
      );
      assert.equal(next.tasks.at(-1)?.notes, notes);
      const inactiveLedger = expected[0] ? next.recurrences[0] : next.repeatRules[0];
      assert.ok(Object.values(inactiveLedger.occurrences).includes(previous.tasks[1].id));
      assert.deepEqual(generateRepeatedTasks(next, '2026-11-07', at), next);
    }
  }
});

test('retired Cron conversion fields disappear from old state, backups and sync baselines', () => {
  const current = stateSchema.parse(repeatingFixture('cron'));
  const old = {
    ...current,
    repeatRules: [
      {
        ...current.repeatRules[0],
        recurrence: { dtstart: '2026-11-08', rrule: 'FREQ=MONTHLY' },
        migrationWarning: '旧版转换提示',
      },
    ],
  };
  const reloaded = stateSchema.parse(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(reloaded, current);
  assert.deepEqual(mergeImport(emptyState(), old).repeatRules, current.repeatRules);
  const oldBase = toDocument(old);
  assert.deepEqual(migrateLegacyDocument(oldBase), toDocument(current));
  assert.deepEqual(fromDocument(oldBase, emptyState()), current);
  const recovered = stateSchema.parse({
    ...old,
    recurrences: [{ ...old.recurrences[0], enabled: true, updatedAt: '2099-01-01T00:00:00Z' }],
  });
  assert.equal(recovered.repeatRules[0].enabled, false);
  assert.equal(recovered.recurrences[0].enabled, true);
  assert.deepEqual(recovered.repeatRules[0].occurrences, current.repeatRules[0].occurrences);
  assert.deepEqual(recovered.recurrences[0].occurrences, current.recurrences[0].occurrences);
});

test('encrypted hub converges two offline series edits and uses the last accepted values at the next window', async (t) => {
  const temp = path.join(os.tmpdir(), '.agents');
  await mkdir(temp, { recursive: true });
  const directory = await mkdtemp(path.join(temp, 'dayweave-series-sync-'));
  const service = new StateService(new FileStore(directory));
  const hub = new DesktopSync(service, directory, false);
  t.after(async () => {
    await hub.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  });
  const date = zoneDateKey(Date.now(), 'UTC');
  const future = shiftDay(date, 47);
  await service.restore(repeatingFixture('rrule', date, 90));
  await hub.initialize();
  await hub.enableHub(0);
  await hub.ensureTasks(shiftDay(date, 42));
  const endpoint = `http://127.0.0.1:${hub.client.config.hub!.port}`;

  async function pair(name: string) {
    let state = emptyState();
    let config: string | null = null;
    const client = new SyncClient(
      {
        read: async () => config,
        write: async (text) => {
          config = text;
        },
      },
      {
        snapshot: async () => ({ state }),
        mutate: async (transform) => {
          state = transform(state);
        },
      },
      fetchEnvelope,
      name,
    );
    async function exchange() {
      await client.now();
      assert.equal(client.connected, true, client.error);
    }
    await client.load();
    await client.pair(await hub.invite(), endpoint);
    await exchange();
    return {
      client,
      exchange,
      get: () => state,
      offline: (patch: TaskSavePatch, updatedAt: string) => {
        state = offlineEdit(state, patch, updatedAt);
      },
      configure: (change: (current: AppState) => AppState) => {
        state = commitState(state, change(state));
      },
    };
  }

  const a = await pair('设备一');
  const b = await pair('设备二');
  const baseline = wireDocument((await service.snapshot()).state);
  assert.deepEqual(wireDocument(a.get()), baseline);
  assert.deepEqual(wireDocument(b.get()), baseline);
  assert.ok(a.get().tasks.length > 1);
  assert.ok(a.get().tasks.every((task) => !Object.hasOwn(task.dates, future)));
  const firstTitle = '先到中心，设备时间较晚';
  const lastTitle = '后到中心，设备时间较早';
  const notes = '先到中心的独立备注';
  a.offline({ title: firstTitle, notes }, `${date}T16:00:00Z`);
  b.offline({ title: lastTitle }, `${date}T09:00:00Z`);
  await a.exchange();
  assertSeriesTitle((await service.snapshot()).state, firstTitle, notes);
  await b.exchange();
  await a.exchange();
  for (const state of [a.get(), b.get(), (await service.snapshot()).state]) {
    assertSeriesTitle(state, lastTitle, notes);
  }

  await b.client.ensureTasks(future);
  assert.equal(b.client.connected, true, b.client.error);
  await a.exchange();
  for (const state of [a.get(), b.get(), (await service.snapshot()).state]) {
    assertSeriesTitle(state, lastTitle, notes);
    const nextId = state.recurrences[0].occurrences[`${future}[UTC]`];
    assert.ok(nextId);
    assert.equal(state.tasks.find((task) => task.id === nextId)?.title, lastTitle);
    assert.deepEqual(state.tasks.find((task) => task.id === nextId)?.dates, {
      [future]: null,
      [shiftDay(future, 2)]: null,
    });
  }

  await service.mutate((state) => disableRecurrence(state, state.tasks[0].id, 'task'));
  await a.exchange();
  await b.exchange();
  a.configure((state) => configureRepeat(state, state.tasks[0], '0 6 * * *', [0, 2]));
  b.configure((state) =>
    configureRecurrence(state, state.tasks[0], 'task', [
      { dtstart: date, rrule: 'FREQ=DAILY;COUNT=90', rdate: [], exdate: [], timeZone: 'UTC' },
    ]),
  );
  await a.exchange();
  assert.equal(a.get().repeatRules[0].enabled, true);
  assert.equal(a.get().recurrences[0].enabled, false);
  await a.client.ensureTasks(shiftDay(future, 1));
  assert.equal(a.client.connected, true, a.client.error);
  const cronId = a.get().repeatRules[0].occurrences[`${shiftDay(future, 1)}T06:00`];
  assert.ok(cronId);
  await b.exchange();
  await b.client.ensureTasks(shiftDay(future, 2));
  assert.equal(b.client.connected, true, b.client.error);
  await a.exchange();
  for (const state of [a.get(), b.get(), (await service.snapshot()).state]) {
    assert.equal(state.repeatRules[0].enabled, false);
    assert.equal(state.recurrences[0].enabled, true);
    assert.equal(state.repeatRules[0].occurrences[`${shiftDay(future, 1)}T06:00`], cronId);
    assert.equal(state.recurrences[0].occurrences[`${shiftDay(future, 1)}[UTC]`], undefined);
    assert.ok(state.recurrences[0].occurrences[`${shiftDay(future, 2)}[UTC]`]);
  }
});
