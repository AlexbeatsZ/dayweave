import { mergeTaskEntity } from '../task-merge.js';
import { stateSchema, emptyState, type AppState } from '../model.js';
import { stripCronConversion } from '../task-cron.js';
import { seriesFields } from '../task-domain.js';
import { taskRepeatMode } from '../task-occurrence.js';
import { type Timer, type TimeRecord, validateState } from '../timelog/domain.js';
import { newTimeOverlaps, timeOccupancy } from '../timelog/occupancy.js';

export type Entity = Record<string, unknown>;
export type SyncDocument = Record<string, Entity>;
const equal = (a: unknown, b: unknown) => stable(a) === stable(b);
export function stable(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + stable((value as Entity)[k]))
      .join(',') +
    '}'
  );
}

const isEntity = (value: unknown): value is Entity =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function mergeOccurrenceLedger(collection: string, field: string, incoming: Entity, saved: Entity) {
  if (
    field === 'occurrences' &&
    (collection === 'repeatRules' ||
      (collection === 'recurrences' && incoming.target === saved.target)) &&
    isEntity(incoming.occurrences) &&
    isEntity(saved.occurrences)
  )
    return { ...incoming.occurrences, ...saved.occurrences };
}

/** Field merge for an existing Task template. Callers retain their own conflict policy. */
export function mergeTaskTemplate(
  collection: string | undefined,
  field: string,
  before: Entity | undefined,
  after: Entity,
  current: Entity,
  conflict: () => void = () => {},
): Entity | undefined {
  if (
    !(collection === 'repeatRules' && field === 'template') &&
    !(
      collection === 'recurrences' &&
      field === 'taskTemplate' &&
      before?.target === 'task' &&
      after.target === 'task' &&
      current.target === 'task'
    )
  )
    return;
  const baseTemplate = before?.[field],
    incomingTemplate = after[field],
    savedTemplate = current[field];
  if (!isEntity(baseTemplate) || !isEntity(incomingTemplate) || !isEntity(savedTemplate)) return;
  const result = { ...savedTemplate };
  for (const key of new Set([...Object.keys(baseTemplate), ...Object.keys(incomingTemplate)])) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('同步字段无效');
    const base = baseTemplate[key],
      incoming = incomingTemplate[key],
      saved = savedTemplate[key];
    if (equal(incoming, base) || equal(incoming, saved)) continue;
    if (!equal(saved, base)) conflict();
    if (incoming === undefined) delete result[key];
    else result[key] = structuredClone(incoming);
  }
  return result;
}

const entityKey = (collection: string, id: string) => collection + '/' + encodeURIComponent(id);

function taskRepeatPrefix(key: string, before?: Entity, after?: Entity) {
  if (key.startsWith('repeatRules/')) return key.slice('repeatRules/'.length);
  if (key.startsWith('recurrences/') && (before?.target === 'task' || after?.target === 'task'))
    return key.slice('recurrences/'.length);
}

/** The rule rows share an active mode and inherit series edits when a new template appears. */
function mergeTaskRepeatSeries(
  prefixes: Set<string>,
  base: SyncDocument,
  incoming: SyncDocument,
  saved: SyncDocument,
  result: SyncDocument,
) {
  for (const prefix of prefixes) {
    const cron = 'repeatRules/' + prefix;
    const rrule = 'recurrences/' + prefix;
    const mode = (doc: SyncDocument) =>
      taskRepeatMode(doc[cron], doc[rrule]?.target === 'task' ? doc[rrule] : undefined);
    const proposed = mode(incoming);
    const next = mode(base) === proposed ? mode(saved) : proposed;
    if (result[cron]) result[cron].enabled = next === 'cron';
    if (result[rrule]?.target === 'task') result[rrule].enabled = next === 'rrule';

    if (result[rrule]?.target !== 'task') continue;
    for (const [sourceKey, sourceField, targetKey, targetField] of [
      [cron, 'template', rrule, 'taskTemplate'],
      [rrule, 'taskTemplate', cron, 'template'],
    ]) {
      const savedTarget = saved[targetKey];
      if (base[targetKey] || Boolean(savedTarget) === Boolean(incoming[targetKey])) continue;
      const before = base[sourceKey]?.[sourceField];
      const after = (savedTarget ? incoming : saved)[sourceKey]?.[sourceField];
      const target = result[targetKey]?.[targetField];
      if (!isEntity(before) || !isEntity(after) || !isEntity(target)) continue;

      const template = { ...target };
      for (const field of seriesFields) {
        if (equal(before[field], after[field])) continue;
        // A newly uploaded template can carry a later edit of the same field.
        if (!savedTarget && !equal(target[field], before[field])) continue;
        if (after[field] === undefined) delete template[field];
        else template[field] = structuredClone(after[field]);
      }
      result[targetKey][targetField] = template;
    }
  }
}

const ROOT_COLLECTIONS = [
  'tasks',
  'lists',
  'sessions',
  'planGroups',
  'repeatRules',
  'calendarEvents',
  'recurrences',
  'calendarSubscriptions',
] as const;
const TIMELOG_COLLECTIONS = [
  'activities',
  'goals',
  'scripts',
  'goalResults',
  'behaviorReviews',
] as const;
const SCHEDULE_COLLECTIONS = ['courses', 'events'] as const;
/** Removed collections older clients may still carry in a base; accepted and ignored. */
const LEGACY_COLLECTIONS = ['rewards', 'redemptions'];
const BASE_COLLECTIONS = new Set<string>([
  ...ROOT_COLLECTIONS,
  ...TIMELOG_COLLECTIONS,
  ...SCHEDULE_COLLECTIONS,
  'records',
  ...LEGACY_COLLECTIONS,
]);
/**
 * Keys a client's base document may contain: exactly what toDocument produces. Derived from
 * the same collection lists, so a new synced collection cannot be rejected by the hub.
 */
export function isDocumentKey(key: string): boolean {
  if (key === 'schedule' || key === 'preferences' || key === 'focus') return true;
  const slash = key.indexOf('/');
  return (
    slash > 0 &&
    key.indexOf('/', slash + 1) < 0 &&
    slash < key.length - 1 &&
    BASE_COLLECTIONS.has(key.slice(0, slash))
  );
}
export function toDocument(state: AppState): SyncDocument {
  const doc: SyncDocument = {};
  for (const collection of ROOT_COLLECTIONS)
    for (const row of state[collection])
      doc[entityKey(collection, 'prefix' in row ? row.prefix : row.id)] = { ...row };
  for (const collection of TIMELOG_COLLECTIONS)
    for (const row of state.timelog[collection] ?? [])
      doc[entityKey(collection, row.id)] = { ...row };
  for (const collection of SCHEDULE_COLLECTIONS)
    for (const row of state.schedule[collection]) doc[entityKey(collection, row.id)] = { ...row };
  for (const row of state.timelog.records)
    doc[entityKey('records', row.id)] = {
      id: row.id,
      activityId: row.activityId,
      note: row.note,
      tags: row.tags,
      nature: row.nature,
      deletedAt: row.deletedAt,
      updatedAt: row.updatedAt,
      ...(row.taskId ? { taskId: row.taskId } : {}),
      timing: {
        startAt: row.spans[0].start,
        endAt: row.spans.at(-1)!.end,
        runningSince: null,
        spans: row.spans,
      },
    };
  for (const row of [state.timelog.timer, ...(state.timelog.conflictedTimers ?? [])])
    if (row)
      doc[entityKey('records', row.id)] = {
        id: row.id,
        activityId: row.activityId,
        note: row.note,
        tags: row.tags,
        nature: row.nature,
        deletedAt: null,
        updatedAt: row.startedAt,
        ...(row.taskId ? { taskId: row.taskId } : {}),
        timing: {
          startAt: row.startedAt,
          ...(row.plannedEndAt === undefined ? {} : { plannedEndAt: row.plannedEndAt }),
          endAt: null,
          runningSince: row.runningSince,
          spans: row.spans,
        },
      };
  doc.schedule = {
    semesterStart: state.schedule.semesterStart,
    totalWeeks: state.schedule.totalWeeks,
    timeZone: state.schedule.timeZone,
    displayDays: state.schedule.displayDays,
    periods: state.schedule.periods,
    holidays: state.schedule.holidays,
  };
  doc.preferences = {
    taskTagColors: state.tagColors.tasks,
    recordTagColors: state.tagColors.records,
    timeZone: state.settings.timeZone,
    ...(state.settings.colorSource ? { colorSource: state.settings.colorSource } : {}),
    ...(state.settings.themeColor ? { themeColor: state.settings.themeColor } : {}),
    ...(state.settings.calendarFeeds ? { calendarFeeds: state.settings.calendarFeeds } : {}),
    ...(state.settings.dayStartsAt ? { dayStartsAt: state.settings.dayStartsAt } : {}),
    timerPresets: state.timelog.settings.timerPresets ?? [5, 30, 45, 60],
    timerPresetsUpdatedAt: state.timelog.settings.updatedAt,
  };
  if (state.timer) doc.focus = { ...state.timer };
  return doc;
}
export function fromDocument(doc: SyncDocument, local: AppState): AppState {
  const next = structuredClone(local);
  const rows = (name: string) =>
    Object.entries(doc)
      .filter(([k]) => k.startsWith(name + '/'))
      .map(([, row]) => structuredClone(row));
  next.tasks = rows('tasks') as AppState['tasks'];
  next.lists = rows('lists') as AppState['lists'];
  next.sessions = rows('sessions') as AppState['sessions'];
  next.planGroups = rows('planGroups') as AppState['planGroups'];
  next.repeatRules = rows('repeatRules') as AppState['repeatRules'];
  next.calendarEvents = rows('calendarEvents') as AppState['calendarEvents'];
  next.recurrences = rows('recurrences') as AppState['recurrences'];
  next.calendarSubscriptions = rows('calendarSubscriptions') as AppState['calendarSubscriptions'];
  if (!next.lists.some((x) => x.id === 'inbox'))
    next.lists.unshift({ id: 'inbox', name: '未分组', color: '#7e8b8b', order: 0 });
  for (const task of next.tasks)
    if (!next.lists.some((l) => l.id === task.listId)) task.listId = 'inbox';
  const timers: Timer[] = [],
    records: TimeRecord[] = [];
  for (const row of rows('records')) {
    const t = row.timing as {
      startAt: number;
      plannedEndAt?: number | null;
      endAt: number | null;
      runningSince: number | null;
      spans: TimeRecord['spans'];
    };
    const common = {
      id: row.id as string,
      activityId: row.activityId as string,
      note: row.note as string,
      tags: row.tags as string[],
      nature: row.nature as TimeRecord['nature'],
      ...(row.taskId ? { taskId: row.taskId as string } : {}),
    };
    if (t.endAt === null && !row.deletedAt)
      timers.push({
        ...common,
        startedAt: t.startAt,
        ...(t.plannedEndAt === undefined ? {} : { plannedEndAt: t.plannedEndAt }),
        runningSince: t.runningSince,
        spans: t.spans,
      });
    else if (t.spans.length)
      records.push({
        ...common,
        spans: t.spans,
        updatedAt: row.updatedAt as number,
        deletedAt: row.deletedAt as number | null,
      });
  }
  timers.sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
  next.timelog = validateState({
    ...next.timelog,
    activities: rows('activities'),
    // rewards/* and redemptions/* from older devices are ignored; points were removed.
    goals: rows('goals'),
    scripts: rows('scripts'),
    goalResults: rows('goalResults'),
    behaviorReviews: rows('behaviorReviews'),
    records,
    timer: timers[0] ?? null,
    settings: {
      ...next.timelog.settings,
      ...(doc.preferences?.timerPresets === undefined
        ? {}
        : {
            timerPresets: doc.preferences.timerPresets,
            updatedAt: doc.preferences.timerPresetsUpdatedAt ?? next.timelog.settings.updatedAt,
          }),
    },
    conflictedTimers: timers.slice(1),
  });
  next.schedule = {
    ...next.schedule,
    ...doc.schedule,
    courses: rows('courses'),
    events: rows('events'),
  } as AppState['schedule'];
  next.tagColors = {
    tasks: (doc.preferences?.taskTagColors ?? next.tagColors.tasks) as Record<string, string>,
    records: (doc.preferences?.recordTagColors ?? next.tagColors.records) as Record<string, string>,
  };
  const {
    taskTagColors: _taskColors,
    recordTagColors: _recordColors,
    timerPresets: _presets,
    timerPresetsUpdatedAt: _presetsAt,
    ...preferences
  } = doc.preferences ?? {};
  next.settings = { ...next.settings, ...preferences };
  if (!('dayStartsAt' in preferences)) delete next.settings.dayStartsAt;
  if (!('calendarFeeds' in preferences)) delete next.settings.calendarFeeds;
  next.timer = (doc.focus ?? null) as AppState['timer'];
  // Running record remains authoritative when a stale offline focus timer arrives.
  if (next.timelog.timer) next.timer = null;
  return stateSchema.parse(next);
}
/**
 * Three-way merge on the hub. Tasks, events and task templates accept the latest incoming write.
 * Other conflicting fields keep the hub's version. Neither path needs a conflict journal.
 */
export function mergeDocuments(base: SyncDocument, local: SyncDocument, remote: SyncDocument) {
  const doc = structuredClone(remote);
  const repeatPrefixes = new Set<string>();
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    const before = base[key],
      after = local[key],
      current = remote[key];
    if (equal(before, after)) continue;
    const prefix = taskRepeatPrefix(key, before, after);
    if (prefix) repeatPrefixes.add(prefix);
    if (equal(current, after)) continue;
    if ((key.startsWith('tasks/') || key.startsWith('calendarEvents/')) && after && current) {
      doc[key] = mergeTaskEntity(before, after, current);
      continue;
    }
    if (equal(current, before)) {
      if (after === undefined) delete doc[key];
      else doc[key] = structuredClone(after);
      continue;
    }
    // Deleted on one side and edited on the other: keep the hub's state.
    if (after === undefined || current === undefined) continue;
    const [collection] = key.split('/', 1);
    const result = { ...current };
    for (const field of new Set([...Object.keys(before ?? {}), ...Object.keys(after)])) {
      if (['__proto__', 'constructor', 'prototype'].includes(field))
        throw new Error('同步字段无效');
      const a = after[field],
        b = before?.[field],
        r = current[field];
      if (equal(a, b) || equal(a, r)) continue;
      if (field === 'updatedAt') {
        result[field] =
          typeof a === 'number' && typeof r === 'number'
            ? Math.max(a, r)
            : ([a, r]
                .filter((v) => typeof v === 'string')
                .sort()
                .at(-1) ?? a);
        continue;
      }
      if (key.startsWith('records/') && field === 'timing') {
        const incoming = a as { endAt: number | null },
          existing = r as { endAt: number | null };
        if (existing.endAt !== null && incoming.endAt === null) continue;
        if (existing.endAt === null && incoming.endAt !== null) {
          result[field] = structuredClone(a);
          continue;
        }
      }
      const merged =
        mergeTaskTemplate(collection, field, before, after, current) ??
        mergeOccurrenceLedger(collection, field, after, current);
      if (merged) result[field] = merged;
      // A field changed on both sides keeps the hub's value.
      else if (equal(r, b)) {
        if (a === undefined) delete result[field];
        else result[field] = structuredClone(a);
      }
    }
    doc[key] = result;
  }
  mergeTaskRepeatSeries(repeatPrefixes, base, local, remote, doc);
  return doc;
}

/** Records that would collide with the hub's accepted history are restored to the hub's version. */
export function reconcileTimeOverlaps(
  merged: SyncDocument,
  authoritative: AppState,
  local: AppState,
): AppState {
  const candidate = fromDocument(merged, local);
  const before = timeOccupancy(authoritative.timelog);
  const after = timeOccupancy(candidate.timelog);
  const overlaps = () =>
    new Map([...newTimeOverlaps(before, after)].map((error) => [error.detail.recordId, error]));
  let rejected = overlaps();
  if (!rejected.size) return candidate;
  const baseline = toDocument(authoritative);
  const doc = { ...merged };
  // Restoring a prior interval may expose another collision with a remaining edit.
  // Each pass restores an additional ID to its authoritative occupancy.
  while (rejected.size) {
    for (const id of rejected.keys()) {
      const key = entityKey('records', id);
      const existing = baseline[key];
      if (existing) {
        doc[key] = existing;
        const activity = entityKey('activities', existing.activityId as string);
        doc[activity] ??= baseline[activity];
      } else delete doc[key];
      const previous = before.get(id);
      if (previous) after.set(id, previous);
      else after.delete(id);
    }
    rejected = overlaps();
  }
  return fromDocument(doc, local);
}

// Keep edits made while the HTTP request was in flight; send them on the next exchange.
// An edit to something the hub deleted meanwhile, or a deletion of something the hub changed,
// yields to the hub.
export function overlayNewEdits(
  sent: SyncDocument,
  current: SyncDocument,
  received: SyncDocument,
): SyncDocument {
  const result = structuredClone(received);
  const repeatPrefixes = new Set<string>();
  for (const key of new Set([...Object.keys(sent), ...Object.keys(current)])) {
    if (equal(sent[key], current[key])) continue;
    const prefix = taskRepeatPrefix(key, sent[key], current[key]);
    if (prefix) repeatPrefixes.add(prefix);
    if (!current[key]) {
      if (!received[key] || equal(sent[key], received[key])) delete result[key];
      continue;
    }
    if (sent[key] && !result[key]) continue;
    if (!sent[key]) {
      const next = structuredClone(current[key]);
      if (result[key]) {
        const [collection] = key.split('/', 1);
        const ledger = mergeOccurrenceLedger(collection, 'occurrences', next, result[key]);
        if (ledger) next.occurrences = ledger;
      }
      result[key] = next;
      continue;
    }
    if ((key.startsWith('tasks/') || key.startsWith('calendarEvents/')) && result[key]) {
      result[key] = mergeTaskEntity(sent[key], current[key], result[key]);
      continue;
    }
    const [collection] = key.split('/', 1);
    for (const field of new Set([...Object.keys(sent[key]), ...Object.keys(current[key])]))
      if (!equal(sent[key][field], current[key][field])) {
        if (
          key.startsWith('records/') &&
          field === 'timing' &&
          (result[key][field] as { endAt: number | null })?.endAt !== null &&
          (current[key][field] as { endAt: number | null })?.endAt === null
        )
          continue;
        const merged =
          mergeTaskTemplate(collection, field, sent[key], current[key], result[key]) ??
          mergeOccurrenceLedger(collection, field, current[key], result[key]);
        if (merged) result[key][field] = merged;
        else if (current[key][field] === undefined) delete result[key][field];
        else result[key][field] = structuredClone(current[key][field]);
      }
  }
  mergeTaskRepeatSeries(repeatPrefixes, sent, current, received, result);
  return result;
}

/** Upgrade a persisted v1 sync baseline with the same migration as its complete state. */
export function migrateLegacyDocument(doc: SyncDocument): SyncDocument {
  if (Object.entries(doc).some(([key, row]) => key.startsWith('tasks/') && 'due' in row)) {
    // fromDocument runs the common state migration, including all linked records/timers.
    const legacy = { ...emptyState(), version: 1 } as unknown as AppState;
    return toDocument(fromDocument(doc, legacy));
  }
  return Object.fromEntries(
    Object.entries(doc).map(([key, row]) => [
      key,
      key.startsWith('repeatRules/') ? stripCronConversion(row) : row,
    ]),
  );
}
