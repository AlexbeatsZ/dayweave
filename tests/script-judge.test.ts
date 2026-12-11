import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FileStore } from '../electron/storage';
import { ScriptJudge, write } from '../electron/script-judge';
import { StateService } from '../electron/state-service';
import { UsageStore } from '../electron/usage-store';
import { newEvent } from '../src/event-domain';
import { emptyState } from '../src/model';
import {
  goalResultId,
  goalStatus,
  scriptResult,
  type GoalResult,
  type ScriptGoal,
} from '../src/timelog/domain';
import { resultPeriods } from '../src/timelog/script-api';
import { businessDateKey, setDayStart, setTimeZone, shiftDay } from '../src/timezone';
import type { UsageEvent } from '../src/usage/domain';

setTimeZone('Asia/Shanghai');
setDayStart('00:00');

test('the hub judges every kept period once, distributes results in state and keeps them stable', async (t) => {
  const now = Date.parse('2026-12-10T04:00:00Z');
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now });
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-judge-'));
  const service = new StateService(new FileStore(directory));
  const usage = new UsageStore(':memory:');
  const today = businessDateKey(now);
  const event: UsageEvent = {
    id: 'u1',
    deviceId: 'phone',
    deviceName: 'Redmi',
    platform: 'android',
    source: 'dayweave',
    kind: 'app',
    start: now - 20 * 60000,
    end: now - 10 * 60000,
    app: 'tv.danmaku.bilibili',
    title: '',
    url: '',
    category: '',
    revision: 1,
    deleted: false,
  };
  usage.import([event], 'phone');
  let owner = true;
  const judge = new ScriptJudge(
    service,
    () => usage,
    () => owner,
  );
  try {
    const goal: ScriptGoal = {
      id: 'g',
      name: '少刷 B 站',
      period: 'day',
      archived: false,
      updatedAt: 1,
      kind: 'script',
      scriptId: 's',
      params: { limit: 5 },
    };
    await service.mutate(() => {
      const state = emptyState();
      state.timelog.scripts = [
        {
          id: 's',
          name: 'B 站',
          code: `export const params = { limit: { type: 'number', default: 30 } };
export default async (ctx) => {
  const minutes = ctx.util.minutes(await ctx.usage({ apps: ['bilibili'] }));
  return { met: minutes <= ctx.params.limit, note: Math.round(minutes) + ' 分钟' };
}`,
          updatedAt: 2,
        },
      ];
      state.timelog.goals = [goal];
      return state;
    });
    const pass = t.mock.method(judge, 'pass');
    judge.start();
    t.mock.timers.tick(3000);
    assert.equal(pass.mock.callCount(), 1);
    await pass.mock.calls[0].result;
    let { state } = await service.snapshot();
    const results = state.timelog.goalResults ?? [];
    assert.equal(results.length, resultPeriods(goal, today).length, 'one result per kept day');
    assert.equal(scriptResult(state.timelog, goal, today)?.note, '10 分钟');
    assert.equal(scriptResult(state.timelog, goal, shiftDay(today, -1))?.note, '0 分钟');
    assert.equal(
      goalStatus(state.timelog, goal, shiftDay(today, -1), now).met,
      true,
      'every device reads the same settled result from state',
    );
    t.mock.timers.tick(3000);
    assert.equal(pass.mock.callCount(), 1, 'the judge does not schedule a pass for its own write');
    // Nothing changed: another pass must not write, so sync carries no new revision.
    const revision = (await service.snapshot()).revision;
    await judge.pass();
    assert.equal((await service.snapshot()).revision, revision);

    // Editing parameters (on any device) makes the hub recompute every period.
    await service.mutate((current) => ({
      ...current,
      timelog: {
        ...current.timelog,
        goals: [{ ...goal, params: { limit: 20 }, updatedAt: 3 }],
      },
    }));
    ({ state } = await service.snapshot());
    assert.equal(
      scriptResult(state.timelog, state.timelog.goals[0] as ScriptGoal, today),
      undefined,
    );
    await judge.pass();
    ({ state } = await service.snapshot());
    const edited = state.timelog.goals[0] as ScriptGoal;
    assert.equal(scriptResult(state.timelog, edited, today)?.met, true);

    // A paired client never computes.
    owner = false;
    await service.mutate((current) => ({
      ...current,
      timelog: { ...current.timelog, goals: [{ ...edited, params: { limit: 1 }, updatedAt: 4 }] },
    }));
    await judge.pass();
    ({ state } = await service.snapshot());
    assert.equal(
      scriptResult(state.timelog, state.timelog.goals[0] as ScriptGoal, today),
      undefined,
    );

    // Deleting the goal drops its results.
    owner = true;
    await service.mutate((current) => ({ ...current, timelog: { ...current.timelog, goals: [] } }));
    await judge.pass();
    ({ state } = await service.snapshot());
    assert.equal(state.timelog.goalResults, undefined);
    const saved = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'));
    assert.equal(saved.timelog.goalResults, undefined);
  } finally {
    await judge.close();
    usage.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  }
});

test('the judge splits a usage observation at the configured business-day boundary', async (t) => {
  const now = Date.parse('2026-12-10T20:19:00Z'); // Shanghai, next morning at 04:19.
  t.mock.timers.enable({ apis: ['Date'], now });
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-judge-boundary-'));
  const service = new StateService(new FileStore(directory));
  const usage = new UsageStore(':memory:');
  const judge = new ScriptJudge(
    service,
    () => usage,
    () => true,
  );
  t.after(async () => {
    await judge.close();
    usage.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  });
  usage.import(
    [
      {
        id: 'boundary',
        deviceId: 'phone',
        deviceName: 'Redmi',
        platform: 'android',
        source: 'dayweave',
        kind: 'app',
        start: now - 20 * 60000,
        end: now - 10 * 60000,
        app: 'Reader',
        title: '',
        url: '',
        category: '',
        revision: 1,
        deleted: false,
      },
    ],
    'phone',
  );
  const goal: ScriptGoal = {
    id: 'g',
    name: '用量',
    period: 'day',
    archived: false,
    updatedAt: 1,
    kind: 'script',
    scriptId: 's',
    params: {},
  };
  await service.mutate(() => {
    const state = emptyState();
    state.settings.dayStartsAt = '04:00';
    state.timelog.goals = [goal];
    state.timelog.scripts = [
      {
        id: 's',
        name: '用量',
        updatedAt: 1,
        code: 'export default async ctx => ({ met: true, note: String(ctx.util.minutes(await ctx.usage())) })',
      },
    ];
    return state;
  });
  await judge.pass();
  const { state } = await service.snapshot();
  assert.equal(scriptResult(state.timelog, goal, '2026-12-10')?.note, '1');
  assert.equal(scriptResult(state.timelog, goal, '2026-12-11')?.note, '9');
});

test('historical results refresh from changed inputs and skip stale results if inputs change mid-pass', async (t) => {
  const now = Date.parse('2026-12-10T04:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-judge-refresh-'));
  const service = new StateService(new FileStore(directory));
  const usage = new UsageStore(':memory:');
  const judge = new ScriptJudge(
    service,
    () => usage,
    () => true,
  );
  t.after(async () => {
    await judge.close();
    usage.close();
    service.dispose();
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  });
  const older = '2026-12-07';
  const goal: ScriptGoal = {
    id: 'g',
    name: '课程',
    period: 'day',
    archived: false,
    updatedAt: 1,
    kind: 'script',
    scriptId: 's',
    params: {},
  };
  await service.mutate(() => {
    const state = emptyState();
    state.calendarEvents = [newEvent({ date: older, title: '课甲', type: 'course' })];
    state.timelog.activities = [
      {
        id: 'learn',
        name: '学习',
        nature: 'positive',
        color: '#357a9e',
        archived: false,
        updatedAt: 1,
      },
    ];
    state.timelog.goals = [goal];
    state.timelog.scripts = [
      {
        id: 's',
        name: '课程',
        updatedAt: 1,
        code: `
export default async ctx => {
  await ctx.usage();
  const [activity] = await ctx.activities();
  const [course] = await ctx.classes();
  return { met: true, note: [activity.name, course?.name, ctx.period.timeZone, ctx.period.dayStartsAt].join('|') };
}`,
      },
    ];
    return state;
  });
  const note = async () =>
    scriptResult((await service.snapshot()).state.timelog, goal, older)?.note;
  await judge.pass();
  assert.equal(await note(), '学习|课甲|Asia/Shanghai|00:00');
  await service.mutate((state) => {
    state.timelog.activities[0].name = '阅读';
    return state;
  });
  await judge.pass();
  assert.equal(await note(), '阅读|课甲|Asia/Shanghai|00:00');
  await service.mutate((state) => {
    state.calendarEvents[0].title = '课乙';
    return state;
  });
  await judge.pass();
  assert.equal(await note(), '阅读|课乙|Asia/Shanghai|00:00');

  await service.mutate((state) => {
    state.settings.dayStartsAt = '03:00';
    return state;
  });
  const published: (string | undefined)[] = [];
  const unsubscribe = service.subscribe(({ state }) => {
    published.push(scriptResult(state.timelog, goal, older)?.note);
  });
  t.after(unsubscribe);
  const query = usage.query.bind(usage);
  let concurrentWrite: ReturnType<StateService['mutate']> | undefined;
  t.mock.method(usage, 'query', (range: Parameters<UsageStore['query']>[0]) => {
    concurrentWrite ??= service.mutate((state) => {
      state.settings.timeZone = 'Asia/Tokyo';
      state.settings.dayStartsAt = '04:00';
      return state;
    });
    return query(range);
  });
  await judge.pass();
  assert.ok(concurrentWrite, 'the input changes inside the script run');
  await concurrentWrite;
  assert.deepEqual(published, ['阅读|课乙|Asia/Shanghai|00:00', '阅读|课乙|Asia/Tokyo|04:00']);
  assert.equal(await note(), '阅读|课乙|Asia/Tokyo|04:00');
});

test('writing results skips ones computed from an outdated goal and trims the window', () => {
  const state = emptyState();
  const goal: ScriptGoal = {
    id: 'g',
    name: 'x',
    period: 'day',
    archived: false,
    updatedAt: 1,
    kind: 'script',
    scriptId: 's',
    params: {},
  };
  state.timelog.scripts = [{ id: 's', name: 's', code: '', updatedAt: 1 }];
  state.timelog.goals = [goal];
  const today = '2026-11-04';
  const row = (period: string, basis: string): GoalResult => ({
    id: goalResultId('g', period),
    goalId: 'g',
    period,
    met: true,
    progress: 1,
    note: '',
    basis,
    updatedAt: 1,
  });
  const current = JSON.stringify(['s', 1, 'day', {}]);
  state.timelog.goalResults = [row('2026-01-01', current)];
  const next = write(state, [row(today, current), row('2026-11-03', 'old basis')], today);
  assert.deepEqual(
    next.timelog.goalResults?.map((item) => item.period),
    [today],
    'outside the window and outdated rows are dropped',
  );
});
