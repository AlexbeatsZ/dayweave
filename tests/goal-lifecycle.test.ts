import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { emptyState, stateSchema } from '../src/model';
import { goalStatus, MAX_GOAL_DESCRIPTION, type ExperienceGoal } from '../src/timelog/domain';
import { dataStamp, scriptGoals, scriptPeriod } from '../src/timelog/script-api';
import { toDocument, fromDocument } from '../src/sync/document';
import { applyDelta, diffState } from '../src/state-delta';
import { FileStore } from '../electron/storage';
import { StateService } from '../electron/state-service';
import { startApi } from '../electron/api';

test('experience text survives validation, sync and deltas without a period or judgment', () => {
  const before = emptyState();
  const experience: ExperienceGoal = {
    id: 'experience',
    name: '先开始再优化',
    description: '先做两分钟。\n再考虑是否继续。',
    kind: 'experience',
    group: '学习经验',
    archived: false,
    order: 10,
    updatedAt: 1,
  };
  const state = stateSchema.parse({
    ...before,
    timelog: { ...before.timelog, goals: [experience] },
  });
  assert.deepEqual(state.timelog.goals, [experience]);
  assert.equal(dataStamp(state), dataStamp(before));
  assert.deepEqual(fromDocument(toDocument(state), before).timelog.goals, [experience]);
  assert.deepEqual(applyDelta(before, diffState(before, state)).timelog.goals, [experience]);
  const status = goalStatus(state.timelog, experience, '2020-01-01', Date.now());
  assert.equal(status.met, null);
  assert.equal(status.settled, false);
  assert.equal(status.levels, 0);
  assert.deepEqual(
    scriptGoals(state, scriptPeriod({ period: 'day' }, '2020-01-01', Date.now())),
    [],
  );
  assert.throws(() =>
    stateSchema.parse({
      ...state,
      timelog: {
        ...state.timelog,
        goals: [{ ...experience, description: 'x'.repeat(MAX_GOAL_DESCRIPTION + 1) }],
      },
    }),
  );
});

test('headless API and CLI create, archive, edit and restore goals with concurrency and persistence', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'dayweave-goal-lifecycle-'));
  const service = new StateService(new FileStore(directory));
  const api = await startApi(service, 0);
  const request = async (method: string, route: string, body?: unknown) => {
    const response = await fetch(`${api.info.url}${route}`, {
      method,
      headers: { Authorization: `Bearer ${api.info.token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()).data };
  };
  const cli = async (method: string, route: string, body?: unknown) => {
    const args = ['scripts/api.mjs', '--profile', directory];
    if (body !== undefined) {
      const bodyFile = path.join(directory, 'goal-request.json');
      await writeFile(bodyFile, JSON.stringify(body));
      args.push('--body-file', bodyFile);
    }
    const result = await promisify(execFile)(process.execPath, [...args, method, route]);
    return JSON.parse(result.stdout).data;
  };
  try {
    let goal = await cli('POST', '/timelog/goals', {
      kind: 'experience',
      name: '先开始',
      description: '两分钟\n再决定',
      group: '经验',
    });
    assert.equal(goal.period, undefined);
    const original = { ...goal };
    assert.equal(goal.name, '先开始');
    assert.equal(goal.description, '两分钟\n再决定');
    let context = (await request('GET', '/context')).body;
    assert.equal(context.goals[0].current, null);
    assert.equal(context.goals[0].previous, null);
    const readback = (await request('GET', `/timelog/goals/${goal.id}`)).body;
    assert.equal(readback.met, null);
    assert.equal(readback.progress, null);
    assert.equal(readback.periodKey, null);
    assert.equal(
      (await request('PATCH', `/timelog/goals/${goal.id}`, { archived: true })).status,
      428,
    );
    goal = await cli('PATCH', `/timelog/goals/${goal.id}`, {
      expectedUpdatedAt: goal.updatedAt,
      archived: true,
    });
    assert.deepEqual({ ...goal, archived: false, updatedAt: original.updatedAt }, original);
    assert.equal(
      (
        await request('PATCH', `/timelog/goals/${goal.id}`, {
          expectedUpdatedAt: original.updatedAt,
          archived: false,
        })
      ).status,
      409,
    );
    assert.equal((await cli('GET', '/timelog/goals?status=active')).total, 0);
    assert.equal((await cli('GET', '/timelog/goals?status=completed')).items[0].id, goal.id);
    context = (await request('GET', '/context')).body;
    assert.equal(context.goals.length, 0);
    goal = (
      await request('PATCH', `/timelog/goals/${goal.id}`, {
        expectedUpdatedAt: goal.updatedAt,
        description: '养成后保留这条经验',
      })
    ).body;
    assert.equal(goal.archived, true, 'editing never silently restores an archived goal');
    assert.equal(
      (
        await request('PATCH', `/timelog/goals/${goal.id}`, {
          expectedUpdatedAt: goal.updatedAt,
          check: { done: true },
        })
      ).status,
      400,
    );
    goal = await cli('PATCH', `/timelog/goals/${goal.id}`, {
      expectedUpdatedAt: goal.updatedAt,
      archived: false,
    });
    assert.equal(
      (await cli('GET', '/timelog/goals?status=active')).items[0].description,
      goal.description,
    );
    assert.equal((await request('GET', '/timelog/goals?status=wrong')).status, 400);
    const manual = (
      await request('POST', '/timelog/goals', {
        name: '每日开始',
        kind: 'manual',
        description: '每天从一个小动作开始。',
      })
    ).body;
    const archived = (
      await request('PATCH', `/timelog/goals/${manual.id}`, {
        expectedUpdatedAt: manual.updatedAt,
        archived: true,
      })
    ).body;
    assert.equal(archived.description, '每天从一个小动作开始。');
    assert.equal(
      (
        await request('PATCH', `/timelog/goals/${manual.id}`, {
          expectedUpdatedAt: archived.updatedAt,
          check: { done: true },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request('PATCH', `/timelog/goals/${goal.id}`, {
          expectedUpdatedAt: goal.updatedAt,
          description: 'x'.repeat(MAX_GOAL_DESCRIPTION + 1),
        })
      ).status,
      400,
    );
    const disk = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'));
    assert.equal(
      disk.timelog.goals.find((row: { id: string }) => row.id === goal.id).description,
      goal.description,
    );
    assert.equal(
      disk.timelog.goals.find((row: { id: string }) => row.id === manual.id).archived,
      true,
    );
  } finally {
    await api.close();
    await rm(directory, { recursive: true, force: true });
  }
});
