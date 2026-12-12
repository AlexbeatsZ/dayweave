import { z } from 'zod';
import { mergeTaskEntity } from './task-merge.js';
import { normalizeTaskChanges, stateSchema, stateFields, type AppState } from './model.js';
import { assertPlanGroupChanges } from './plan-groups.js';
import { mergeTaskTemplate, stable } from './sync/document.js';
import { finishDueTimer, type State as TimeState } from './timelog/domain.js';
import { assertTimeOccupancy } from './timelog/occupancy.js';

/**
 * The single validation for a state transition, shared by the window store and the main-process
 * StateService: task normalization, due countdown completion, schema and time occupancy.
 * `receivedTime` is the occupancy baseline an incoming sync exchange is measured against.
 */
export function commitState(previous: AppState, next: AppState, receivedTime?: TimeState) {
  const normalized = normalizeTaskChanges(next, previous);
  const state = stateSchema.parse({ ...normalized, timelog: finishDueTimer(normalized.timelog) });
  assertPlanGroupChanges(previous, state);
  assertTimeOccupancy(receivedTime ?? previous.timelog, state.timelog);
  return state;
}

const jsonObject = z.record(z.string().max(100), z.unknown());
export const deltaSchema = z
  .object({
    entities: z
      .array(
        z
          .object({
            collection: z.enum([
              'tasks',
              'lists',
              'sessions',
              'planGroups',
              'repeatRules',
              'calendarEvents',
              'recurrences',
              'calendarSubscriptions',
            ]),
            id: z.string().min(1).max(100),
            before: jsonObject.nullable(),
            after: jsonObject.nullable(),
          })
          .strict(),
      )
      .max(150000),
    settings: z.object({ before: jsonObject, after: jsonObject }).strict().optional(),
    modules: z.object({ before: z.unknown(), after: z.unknown() }).optional(),
    timer: z.object({ before: z.unknown(), after: z.unknown() }).strict().optional(),
  })
  .strict();
export type StateDelta = z.infer<typeof deltaSchema>;
export class StateConflict extends Error {
  constructor() {
    super('STATE_CONFLICT: 同一项数据已被其他操作修改，请导出未保存内容或重新读取。');
  }
}
const equal = (a: unknown, b: unknown) => stable(a) === stable(b);
type Row = Record<string, unknown> & ({ id: string } | { prefix: string });
const rowId = (row: Row) => ('prefix' in row ? (row.prefix as string) : (row.id as string));
function diffRows(before: Row[], after: Row[]) {
  const left = new Map(before.map((item) => [rowId(item), item]));
  const right = new Map(after.map((item) => [rowId(item), item]));
  return [...new Set([...left.keys(), ...right.keys()])].flatMap((id) => {
    const previous = left.get(id) ?? null;
    const next = right.get(id) ?? null;
    return equal(previous, next) ? [] : [{ id, before: previous, after: next }];
  });
}

export function diffState(before: AppState, after: AppState): StateDelta {
  const delta: StateDelta = { entities: [] };
  for (const collection of [
    'tasks',
    'lists',
    'sessions',
    'planGroups',
    'repeatRules',
    'calendarEvents',
    'recurrences',
    'calendarSubscriptions',
  ] as const) {
    delta.entities.push(
      ...diffRows(before[collection], after[collection]).map((change) => ({
        collection,
        ...change,
      })),
    );
  }
  if (!equal(before.settings, after.settings))
    delta.settings = { before: before.settings, after: after.settings };
  if (!equal(before.timer, after.timer)) delta.timer = { before: before.timer, after: after.timer };
  if (
    !equal(before.timelog, after.timelog) ||
    !equal(before.schedule, after.schedule) ||
    !equal(before.tagColors, after.tagColors)
  )
    delta.modules = {
      before: { timelog: before.timelog, schedule: before.schedule, tagColors: before.tagColors },
      after: { timelog: after.timelog, schedule: after.schedule, tagColors: after.tagColors },
    };
  return delta;
}

export function applyDelta(state: AppState, value: StateDelta, strict = true): AppState {
  const delta = deltaSchema.parse(value);
  const next = structuredClone(state);
  const patch = (
    current: Record<string, unknown>,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    { timestamps = true, collection }: { timestamps?: boolean; collection?: string } = {},
  ) => {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype')
        throw new Error('Invalid field');
      if (equal(before[key], after[key])) continue;
      if (timestamps && key === 'updatedAt' && typeof after[key] === 'number') {
        current[key] = Math.max(typeof current[key] === 'number' ? current[key] : 0, after[key]);
        continue;
      }
      if (timestamps && key === 'updatedAt' && typeof after[key] === 'string') {
        current[key] = [current[key], after[key]]
          .filter((x): x is string => typeof x === 'string')
          .sort()
          .at(-1);
        continue;
      }
      const template = mergeTaskTemplate(collection, key, before, after, current, () => {
        if (strict) throw new StateConflict();
      });
      if (template) {
        current[key] = template;
        continue;
      }
      if (strict && !equal(current[key], before[key]) && !equal(current[key], after[key]))
        throw new StateConflict();
      if (Object.hasOwn(after, key)) current[key] = structuredClone(after[key]);
      else delete current[key];
    }
  };
  const applyChange = (
    rows: Array<Record<string, unknown>>,
    change: {
      id: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    },
    collection?: string,
  ) => {
    const index = rows.findIndex((item) => (item.prefix ?? item.id) === change.id);
    const current = rows[index];
    if (change.after === null) {
      if (current && strict && !equal(current, change.before)) throw new StateConflict();
      if (current) rows.splice(index, 1);
    } else if (change.before === null) {
      if (current && strict && !equal(current, change.after)) throw new StateConflict();
      if (!current) rows.push(structuredClone(change.after));
    } else {
      if (!current) {
        if (strict) throw new StateConflict();
        rows.push(structuredClone(change.after));
      } else if (collection === 'tasks' || collection === 'calendarEvents')
        rows[index] = mergeTaskEntity(change.before, change.after, current, () => {
          if (strict) throw new StateConflict();
        });
      else patch(current, change.before, change.after, { collection });
    }
  };
  const activatedRules = new Map<string, 'repeatRules' | 'recurrences'>();
  for (const change of delta.entities) {
    if (
      change.after?.enabled === true &&
      change.before?.enabled !== true &&
      (change.collection === 'repeatRules' ||
        (change.collection === 'recurrences' && change.after.target === 'task'))
    )
      activatedRules.set(change.id, change.collection);
    applyChange(next[change.collection], change, change.collection);
  }
  for (const [prefix, collection] of activatedRules) {
    const cron = next.repeatRules.find((rule) => rule.prefix === prefix && rule.enabled);
    const rrule = next.recurrences.find(
      (rule) => rule.prefix === prefix && rule.target === 'task' && rule.enabled,
    );
    if (!cron || !rrule) continue;
    if (strict) throw new StateConflict();
    (collection === 'repeatRules' ? rrule : cron).enabled = false;
  }
  if (delta.settings) patch(next.settings, delta.settings.before, delta.settings.after);
  if (delta.timer) {
    if (strict && !equal(next.timer, delta.timer.before) && !equal(next.timer, delta.timer.after))
      throw new StateConflict();
    next.timer = delta.timer.after as AppState['timer'];
  }
  if (delta.modules) {
    const schema = z.object({
      timelog: stateFields.shape.timelog,
      schedule: stateFields.shape.schedule,
      tagColors: stateFields.shape.tagColors,
    });
    const before = schema.parse(delta.modules.before);
    const after = schema.parse(delta.modules.after);
    for (const module of ['timelog', 'schedule', 'tagColors'] as const) {
      const current = next[module] as unknown as Record<string, unknown>;
      const previous = before[module] as unknown as Record<string, unknown>;
      const changed = after[module] as unknown as Record<string, unknown>;
      const collections =
        module === 'timelog'
          ? ['activities', 'records', 'goals', 'scripts', 'goalResults', 'behaviorReviews']
          : module === 'schedule'
            ? ['courses', 'events']
            : [];
      for (const field of new Set([...Object.keys(previous), ...Object.keys(changed)])) {
        if (equal(previous[field], changed[field])) continue;
        if (collections.includes(field)) {
          // Optional collections are omitted while empty.
          const oldRows = (previous[field] ?? []) as Row[];
          const newRows = (changed[field] ?? []) as Row[];
          current[field] ??= [];
          const rows = current[field] as Row[];
          if (equal(rows, oldRows) || equal(rows, newRows)) {
            current[field] = structuredClone(newRows);
            continue;
          }
          const oldIds = new Set(oldRows.map((row) => rowId(row)));
          const newIds = new Set(newRows.map((row) => rowId(row)));
          const reordered = !equal(
            oldRows.filter((row) => newIds.has(rowId(row))).map((row) => rowId(row)),
            newRows.filter((row) => oldIds.has(rowId(row))).map((row) => rowId(row)),
          );
          if (strict && reordered) throw new StateConflict();
          for (const change of diffRows(oldRows, newRows)) applyChange(rows, change);
          if (reordered) {
            const order = new Map(newRows.map((row, index) => [rowId(row), index]));
            rows.sort(
              (left, right) =>
                (order.get(rowId(left)) ?? Infinity) - (order.get(rowId(right)) ?? Infinity),
            );
          }
        } else if (module === 'tagColors' || (module === 'timelog' && field === 'settings')) {
          patch(
            current[field] as Record<string, unknown>,
            previous[field] as Record<string, unknown>,
            changed[field] as Record<string, unknown>,
            { timestamps: module !== 'tagColors' },
          );
        } else {
          patch(
            current,
            { [field]: previous[field] },
            Object.hasOwn(changed, field) ? { [field]: changed[field] } : {},
          );
        }
      }
    }
  }
  return stateSchema.parse(next);
}
