import type { AppState, Task } from './model.js';
import { businessDateKey } from './timezone.js';

export const slotIds = (value: Task['dates'][string] | undefined): string[] =>
  Array.isArray(value) ? value : value ? [value] : [];
export const slotValue = (ids: string[]): Task['dates'][string] =>
  ids.length > 1 ? [...new Set(ids)].sort() : (ids[0] ?? null);

export const taskPrefix = (id: string) => id.replace(/-\d+$/, '');
export const taskSequence = (id: string) => Number(id.match(/-(\d+)$/)?.[1] ?? 0);
export const finiteTaskDates = (task: Pick<Task, 'dates'>) =>
  Object.keys(task.dates)
    .filter((key) => key !== '∞')
    .sort();

export const seriesFields = [
  'title',
  'notes',
  'estimatedMinutes',
  'difficulty',
  'listId',
  'tags',
] as const;
type SeriesField = (typeof seriesFields)[number];
type Subtask = Task['subtasks'][number];
export type TaskSavePatch = Partial<
  Pick<Task, SeriesField | 'actualMinutes' | 'dates' | 'pinned' | 'order'>
> & {
  subtasks?: Array<Pick<Subtask, 'id' | 'title' | 'done'> & Partial<Pick<Subtask, 'deletedAt'>>>;
};
export type TaskSaveCommand =
  | { kind: 'create'; task: Task }
  | {
      kind: 'edit';
      id: string;
      patch: TaskSavePatch;
      expectedTask?: Task;
      scope?: { kind: 'all'; confirmed: boolean };
    };

class TaskSaveError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

function assertTaskReferences(state: AppState, task: Pick<Task, 'listId' | 'dates'>) {
  if (!state.lists.some((list) => list.id === task.listId))
    throw new TaskSaveError(400, '清单已变化，请重新选择。');
  const slots = new Map(
    state.planGroups.filter((group) => !group.deletedAt).map((group) => [group.id, group.date]),
  );
  for (const [day, value] of Object.entries(task.dates))
    for (const id of slotIds(value))
      if (slots.get(id) !== day) throw new TaskSaveError(400, '时段已变化，请重新选择。');
}

function planTaskSeries(state: AppState, target: Task, patch: TaskSavePatch) {
  const differs = (row: Pick<Task, SeriesField>, key: SeriesField) =>
    JSON.stringify(row[key] ?? null) !== JSON.stringify(patch[key] ?? null);
  const fields = seriesFields.filter((key) => Object.hasOwn(patch, key) && differs(target, key));
  if (!fields.length) return;

  const prefix = taskPrefix(target.id);
  const matches = (row: Pick<Task, SeriesField>) => fields.some((key) => differs(row, key));
  const instances = new Set(
    state.tasks.filter(
      (row) => row !== target && !row.deletedAt && taskPrefix(row.id) === prefix && matches(row),
    ),
  );
  const repeatRules = new Set(
    state.repeatRules.filter((row) => row.prefix === prefix && matches(row.template)),
  );
  const recurrences = new Set(
    state.recurrences.filter(
      (row) =>
        row.prefix === prefix &&
        row.target === 'task' &&
        row.taskTemplate &&
        matches(row.taskTemplate),
    ),
  );
  return { fields, instances, repeatRules, recurrences };
}

/** Describe the series portion of an edit against the supplied snapshot. */
export function previewTaskSeries(state: AppState, id: string, patch: TaskSavePatch) {
  const target = state.tasks.find((row) => row.id === id && !row.deletedAt);
  const series = target && planTaskSeries(state, target, patch);
  const oldValues = (row: Pick<Task, SeriesField>) => series?.fields.map((key) => row[key] ?? null);
  const affected = series
    ? [
        [...series.instances]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((row) => [row.id, oldValues(row)]),
        [...series.repeatRules].map((row) => [row.prefix, oldValues(row.template)]),
        [...series.recurrences].map((row) => [row.prefix, oldValues(row.taskTemplate!)]),
      ]
    : [];
  return {
    fields: series?.fields ?? [],
    additionalInstanceCount: series?.instances.size ?? 0,
    templateCount: series ? series.repeatRules.size + series.recurrences.size : 0,
    affectedFingerprint: JSON.stringify(affected),
  };
}

/** Apply one create or edit inside the existing store or StateService write. */
export function saveTask(state: AppState, command: TaskSaveCommand): AppState {
  if (command.kind === 'create') {
    const { task } = command;
    if (
      state.tasks.some((row) => row.id === task.id) ||
      state.calendarEvents.some((row) => row.id === task.id)
    )
      throw new TaskSaveError(
        409,
        'Task ID already exists; read the existing task before deciding',
      );
    assertTaskReferences(state, task);
    return { ...state, tasks: [...state.tasks, task] };
  }
  const { id, expectedTask, scope } = command;
  if (scope && !scope.confirmed) throw new TaskSaveError(400, '请确认批量修改关联实例。');
  const previous = state.tasks.find((task) => task.id === id);
  if (
    expectedTask &&
    (!previous || previous.deletedAt || JSON.stringify(previous) !== JSON.stringify(expectedTask))
  )
    throw new TaskSaveError(409, '任务已在其他位置修改，请重新打开后编辑。');
  if (!previous) throw new TaskSaveError(404, 'Task not found');
  if (previous.deletedAt) throw new TaskSaveError(409, 'Restore task before editing');

  const { subtasks, ...fields } = command.patch;
  const at = new Date().toISOString();
  const next: Task = { ...previous, ...fields, updatedAt: at };
  if (subtasks !== undefined) {
    const saved = new Map(previous.subtasks.map((row) => [row.id, row]));
    next.subtasks = subtasks.map(({ id, title, done, deletedAt }) => {
      const old = saved.get(id);
      return {
        id,
        title,
        done,
        deletedAt: deletedAt === undefined ? (old?.deletedAt ?? null) : deletedAt,
        completedAt: old?.completedAt ?? null,
        history: old?.history ?? [],
      };
    });
  }
  assertTaskReferences(state, next);

  const series = scope && planTaskSeries(state, previous, fields);
  const seriesPatch = series && Object.fromEntries(series.fields.map((key) => [key, next[key]]));
  return {
    ...state,
    tasks: state.tasks.map((row) => {
      if (row.id === id) return next;
      return series?.instances.has(row) ? { ...row, ...seriesPatch, updatedAt: at } : row;
    }),
    ...(series && {
      recurrences: state.recurrences.map((row) =>
        row.taskTemplate && series.recurrences.has(row)
          ? { ...row, taskTemplate: { ...row.taskTemplate, ...seriesPatch }, updatedAt: at }
          : row,
      ),
      repeatRules: state.repeatRules.map((row) =>
        series.repeatRules.has(row)
          ? { ...row, template: { ...row.template, ...seriesPatch }, updatedAt: at }
          : row,
      ),
    }),
  };
}

export const activeTask = (task: Task, today: string) =>
  !task.deletedAt &&
  !taskCompleted(task) &&
  ('∞' in task.dates || finiteTaskDates(task).some((date) => date >= today));

/** A task repeats precisely when its ID has a higher-numbered sibling. */
export function repeatingTaskIds(tasks: readonly Task[]) {
  const last = new Map<string, number>();
  for (const task of tasks) {
    const prefix = taskPrefix(task.id);
    last.set(prefix, Math.max(last.get(prefix) ?? 0, taskSequence(task.id)));
  }
  return new Set(
    tasks
      .filter((task) => taskSequence(task.id) < last.get(taskPrefix(task.id))!)
      .map((task) => task.id),
  );
}

/** Keep one actual, eligible instance per series, then retain the caller's display order. */
export function taskOverview(
  tasks: readonly Task[],
  today: string,
  repeating: ReadonlySet<string>,
) {
  const first = new Map<string, Task>();
  for (const task of tasks) {
    if (!activeTask(task, today)) continue;
    const prefix = taskPrefix(task.id);
    if (repeating.has(task.id) && !finiteTaskDates(task).some((date) => date >= today)) continue;
    const previous = first.get(prefix);
    if (!previous || taskSequence(task.id) < taskSequence(previous.id)) first.set(prefix, task);
  }
  return tasks.filter((task) => first.get(taskPrefix(task.id)) === task);
}
export const liveSubtasks = (task: Task) => task.subtasks.filter((row) => !row.deletedAt);
export const taskCompleted = (task: Pick<Task, 'completedAt' | 'subtasks'>) =>
  !!task.completedAt ||
  (task.subtasks.some((row) => !row.deletedAt) &&
    task.subtasks.filter((row) => !row.deletedAt).every((row) => row.done));
export function taskDoneOn(task: Pick<Task, 'completedAt' | 'history'>, day: string) {
  const events = task.history.filter((event) => businessDateKey(Date.parse(event.at)) <= day);
  return (
    events.at(-1)?.done ??
    (!!task.completedAt && businessDateKey(Date.parse(task.completedAt)) <= day)
  );
}
export function taskCompletedOnDay(task: Pick<Task, 'completedAt' | 'history'>, day: string) {
  const events = task.history.filter((event) => businessDateKey(Date.parse(event.at)) === day);
  return (
    events.at(-1)?.done ??
    (!!task.completedAt && businessDateKey(Date.parse(task.completedAt)) === day)
  );
}
export function taskDateLabel(task: Task, format: (day: string) => string) {
  const days = finiteTaskDates(task);
  return (
    (days.length <= 3
      ? days.map(format).join('、')
      : `${format(days[0])} — ${format(days.at(-1)!)} · ${days.length} 天`) +
    ('∞' in task.dates ? ' ∞' : '')
  );
}

/** Apply an actual transition once. Unknown legacy times stay unknown until a new action. */
export function setSubtaskDone(
  row: Task['subtasks'][number],
  done: boolean,
  at: string,
  planGroupId?: string | null,
) {
  if (row.done === done) return row;
  return {
    ...row,
    done,
    completedAt: done ? at : null,
    history: [
      ...row.history,
      { id: crypto.randomUUID(), at, done, ...(planGroupId !== undefined ? { planGroupId } : {}) },
    ],
  };
}
export function normalizeTask(
  task: Task,
  previous?: Task,
  at = new Date().toISOString(),
  recordNew = false,
  planGroupId?: string | null,
): Task {
  const rows = [
    ...task.subtasks,
    ...(previous?.subtasks
      .filter((old) => !task.subtasks.some((row) => row.id === old.id))
      .map((row) => ({ ...row, deletedAt: at })) ?? []),
  ];
  const subtasks = rows.map((input) => {
    let row = input;
    const before = previous?.subtasks.find((old) => old.id === row.id);
    if (before)
      row = {
        ...row,
        history: [
          ...new Map(
            [...before.history, ...row.history].map((event) => [event.id, event]),
          ).values(),
        ],
        completedAt:
          row.done === before.done ? (row.completedAt ?? before.completedAt) : row.completedAt,
      };
    if (before && before.done !== row.done && row.history.length === before.history.length)
      return setSubtaskDone({ ...row, done: before.done }, row.done, at, planGroupId);
    if (!before && row.done && !row.completedAt && !row.history.length && (previous || recordNew))
      return {
        ...row,
        completedAt: at,
        history: [
          {
            id: crypto.randomUUID(),
            at,
            done: true,
            ...(planGroupId !== undefined ? { planGroupId } : {}),
          },
        ],
      };
    return row.done ? row : { ...row, completedAt: null };
  });
  const live = subtasks.filter((row) => !row.deletedAt);
  if (!live.length) return { ...task, subtasks };
  const allDone = live.every((row) => row.done);
  // Never invent a timestamp when normalizing imported legacy completion.
  const latest = live
    .map((row) => row.completedAt)
    .filter((value): value is string => !!value)
    .sort()
    .at(-1);
  const completedAt = allDone ? (task.completedAt ?? latest ?? null) : null;
  const changed = previous && taskCompleted(previous) !== allDone;
  const history = task.history ?? [];
  return {
    ...task,
    subtasks,
    completedAt,
    history:
      changed &&
      completedAt !== null &&
      !history.some((event) => event.at === completedAt && event.done === allDone)
        ? [
            ...history,
            {
              id: crypto.randomUUID(),
              at: completedAt,
              done: allDone,
              ...(planGroupId !== undefined ? { planGroupId } : {}),
            },
          ]
        : changed && !allDone && history.length === previous.history.length
          ? [
              ...history,
              {
                id: crypto.randomUUID(),
                at,
                done: false,
                ...(planGroupId !== undefined ? { planGroupId } : {}),
              },
            ]
          : history,
  };
}
export function setTaskDone(
  task: Task,
  done: boolean,
  at = new Date().toISOString(),
  planGroupId?: string | null,
): Task {
  return {
    ...task,
    completedAt: done ? at : null,
    updatedAt: at,
    history: [
      ...task.history,
      { id: crypto.randomUUID(), at, done, ...(planGroupId !== undefined ? { planGroupId } : {}) },
    ],
    subtasks: task.subtasks.map((row) =>
      row.deletedAt ? row : setSubtaskDone(row, done, at, planGroupId),
    ),
  };
}
export function changeSubtask(
  task: Task,
  id: string,
  patch: Partial<Task['subtasks'][number]>,
  at = new Date().toISOString(),
  planGroupId?: string | null,
) {
  return normalizeTask(
    {
      ...task,
      updatedAt: at,
      subtasks: task.subtasks.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    },
    task,
    at,
    false,
    planGroupId,
  );
}
/** Facts for a date, independently of a subtask's later current state. */
export function subtaskDay(row: Task['subtasks'][number], day: string) {
  const events = row.history.filter((event) => businessDateKey(Date.parse(event.at)) === day);
  return (
    events.at(-1)?.done ??
    (row.completedAt && businessDateKey(Date.parse(row.completedAt)) === day ? true : null)
  );
}
export function taskDaySubtasks(task: Task, day: string, today: string) {
  if (day < today) return task.subtasks.filter((row) => subtaskDay(row, day) !== null);
  return task.subtasks.filter(
    (row) =>
      !row.deletedAt &&
      (!row.done ||
        subtaskDay(row, day) !== null ||
        (day === today && !row.completedAt && !row.history.length)),
  );
}

/** Explicit slot provenance only: never guess an old event's slot from its clock time. */
export function subtaskSlot(
  row: Task['subtasks'][number],
  day: string,
  planGroupId: string | null,
) {
  return slotFact(row.history, day, planGroupId);
}

function slotFact(history: Task['history'], day: string, planGroupId: string | null) {
  const events = history.filter(
    (event) =>
      businessDateKey(Date.parse(event.at)) === day &&
      (planGroupId === null ? event.planGroupId == null : event.planGroupId === planGroupId),
  );
  return events.at(-1)?.done ?? null;
}
export function taskSlotSubtasks(
  task: Task,
  day: string,
  planGroupId: string | null,
  historyOnly = false,
) {
  return task.subtasks.filter((row) => {
    const fact = subtaskSlot(row, day, planGroupId);
    return historyOnly ? fact !== null : !row.deletedAt && (!row.done || fact !== null);
  });
}

export function taskHasSlotFacts(task: Task, day: string, planGroupId: string | null) {
  return (
    slotFact(task.history, day, planGroupId) !== null ||
    task.subtasks.some((row) => subtaskSlot(row, day, planGroupId) !== null)
  );
}

export function projectTaskRow(
  task: Task,
  today: string,
  day?: string,
  planGroupId?: string | null,
  ended = false,
) {
  const historical = !!day && (day < today || ended);
  const scope = day && planGroupId !== undefined ? { day, planGroupId } : null;
  const globalDone = taskCompleted(task);
  const live = liveSubtasks(task);
  const completion = (current: boolean, fact: boolean | null, deleted = false) => {
    const checked = historical ? fact === true : current;
    return {
      checked,
      nextDone: historical || deleted ? null : !checked,
      priorSlotFact: scope && !historical && fact !== current ? fact : null,
    };
  };
  const rows = scope
    ? taskSlotSubtasks(task, scope.day, scope.planGroupId, historical)
    : day
      ? taskDaySubtasks(task, day, today)
      : live;
  return {
    historical,
    globalDone,
    parent: completion(
      globalDone,
      scope
        ? slotFact(task.history, scope.day, scope.planGroupId)
        : historical && taskDoneOn(task, day!),
      !!task.deletedAt,
    ),
    subtasks: rows.map((item) => ({
      item,
      ...completion(
        item.done,
        scope
          ? subtaskSlot(item, scope.day, scope.planGroupId)
          : historical
            ? subtaskDay(item, day!)
            : null,
        !!(task.deletedAt || item.deletedAt),
      ),
    })),
    live,
  };
}
