import { z } from 'zod';
import { validatePlanGroup, validatePlanGroupClocks } from './plan-groups.js';
import { mergeTaskEntity } from './task-merge.js';
import { migrateTaskState } from './task-migration.js';
import { stripCronConversion, validateCron } from './task-cron.js';
import { taskRepeatMode } from './task-occurrence.js';
import {
  calendarEventSchema,
  eventTemplateSchema,
  recurrenceDefinitionSchema,
  calendarSubscriptionSchema,
  calendarFeedSchema,
  migrateCalendarFeed,
} from './event-model.js';
import { migrateArrangements } from './event-migration.js';
import {
  activeTask,
  finiteTaskDates,
  normalizeTask,
  setTaskDone,
  taskCompleted,
  taskCompletedOnDay,
  slotIds,
  slotValue,
} from './task-domain.js';
export {
  taskPrefix,
  taskSequence,
  repeatingTaskIds,
  taskOverview,
  finiteTaskDates,
  activeTask,
  changeSubtask,
  taskDaySubtasks,
  subtaskDay,
  taskCompleted,
  taskDoneOn,
  taskCompletedOnDay,
  taskDateLabel,
  slotIds,
  slotValue,
  taskSlotSubtasks,
  subtaskSlot,
} from './task-domain.js';
import {
  initialState,
  validateState,
  mergeBackup,
  parseBackup,
  activeActivity,
  retireUnusedActivityPresets,
  startTimer,
  duration,
} from './timelog/domain.js';
import { moveOrder } from './order.js';
import { scheduleSchema, emptySchedule, mergeSchedule, zoneSchema } from './schedule.js';
import {
  businessDateKey,
  getDayStart,
  getTimeZone,
  weekday,
  shiftDay as shiftCalendarDay,
  DAY_START_PATTERN,
} from './timezone.js';

export const idSchema = z.string().min(1).max(100);
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d, 12);
    return (
      y >= 2000 &&
      y <= 2200 &&
      date.getFullYear() === y &&
      date.getMonth() === m - 1 &&
      date.getDate() === d
    );
  }, '日期无效');
const instant = z.string().datetime();
export const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
export const listSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(60),
    color: colorSchema,
    activityId: idSchema.nullable().optional(),
    order: z.number().finite(),
  })
  .strict();
export const completionEventSchema = z
  .object({
    id: idSchema,
    at: instant,
    done: z.boolean(),
    planGroupId: idSchema.nullable().optional(),
  })
  .strict();
export const completionHistorySchema = z
  .array(completionEventSchema)
  .max(100000)
  .default(() => []);
export const subtaskSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(500),
    done: z.boolean(),
    completedAt: instant.nullable().default(null),
    deletedAt: instant.nullable().default(null),
    history: completionHistorySchema,
  })
  .strict();
export const datesSchema = z
  .record(
    z.union([dateSchema, z.literal('∞')]),
    z
      .union([
        idSchema,
        z
          .array(idSchema)
          .min(1)
          .max(48)
          .refine((ids) => new Set(ids).size === ids.length, '时段不能重复'),
      ])
      .nullable(),
  )
  .refine((dates) => !('∞' in dates) || dates['∞'] === null, '∞ 不能设置时段');
export const maxSubtasks = 200;
export const taskSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(500),
    notes: z.string().max(50000),
    estimatedMinutes: z.number().finite().nonnegative().nullable().optional(),
    actualMinutes: z.number().finite().nonnegative().nullable().optional(),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('easy'),
    // Kept only to read and exchange existing profiles with older clients.
    priority: z.number().int().min(0).max(3).optional().meta({ deprecated: true }),
    listId: idSchema,
    dates: datesSchema,
    tags: z.array(z.string().trim().min(1).max(40)).max(30),
    subtasks: z.array(subtaskSchema).max(maxSubtasks),
    pinned: z.boolean(),
    order: z.number().finite(),
    createdAt: instant,
    updatedAt: instant,
    completedAt: instant.nullable(),
    deletedAt: instant.nullable(),
    history: completionHistorySchema,
  })
  .strict();
export const taskTemplateSchema = taskSchema.pick({
  title: true,
  notes: true,
  estimatedMinutes: true,
  difficulty: true,
  priority: true,
  listId: true,
  tags: true,
  subtasks: true,
  pinned: true,
  order: true,
});
export const repeatRuleSchema = z
  .object({
    prefix: idSchema,
    cron: z
      .string()
      .trim()
      .min(9)
      .max(120)
      .refine((value) => {
        try {
          validateCron(value);
          return true;
        } catch {
          return false;
        }
      }, 'Cron 无效，请使用五字段表达式'),
    dateOffsets: z.array(z.number().int().min(0).max(365)).min(1).max(366),
    template: taskTemplateSchema,
    startAt: instant,
    generatedThrough: instant.nullable(),
    occurrences: z.record(z.string().max(40), idSchema),
    enabled: z.boolean(),
    createdAt: instant,
    updatedAt: instant,
  })
  .strict();
export const recurrenceRuleSchema = z
  .object({
    prefix: idSchema,
    target: z.enum(['task', 'event']),
    definitions: z.array(recurrenceDefinitionSchema).min(1).max(100),
    taskTemplate: taskTemplateSchema.optional(),
    eventTemplate: eventTemplateSchema.optional(),
    dateOffsets: z.array(z.number().int().min(0).max(365)).min(1).max(366).default([0]),
    occurrences: z.record(z.string().max(150), idSchema),
    enabled: z.boolean(),
    createdAt: instant,
    updatedAt: instant,
  })
  .strict()
  .refine(
    (rule) => (rule.target === 'task' ? !!rule.taskTemplate : !!rule.eventTemplate),
    '重复规则缺少对应模板',
  );
export type RecurrenceRule = z.infer<typeof recurrenceRuleSchema>;
/** A section of one day's plan, such as "午饭前"; each task date maps to its own section. */
export const planGroupSchema = z
  .object({
    id: idSchema,
    date: dateSchema,
    title: z.string().trim().min(1).max(60),
    minutes: z.number().int().min(1).max(1440).nullable(),
    from: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable()
      .optional(),
    until: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    note: z.string().max(2000),
    order: z.number().finite(),
    createdAt: instant,
    updatedAt: instant,
    deletedAt: instant.nullable(),
  })
  .strict();
export const focusSessionSchema = z
  .object({
    id: idSchema,
    taskId: idSchema.nullable(),
    title: z.string().max(500),
    minutes: z.number().int().min(1).max(180),
    completedAt: instant,
  })
  .strict();
export const timerSchema = z
  .object({
    id: idSchema,
    taskId: idSchema.nullable(),
    title: z.string().max(500),
    kind: z.enum(['focus', 'break']),
    duration: z.number().int().min(60).max(10800),
    remaining: z.number().int().min(0).max(10800),
    endAt: z.number().finite().nonnegative().nullable(),
  })
  .strict();
export const stateFields = z
  .object({
    version: z.literal(2),
    timelog: z
      .unknown()
      .default(initialState)
      .transform((v) => validateState(v)),
    schedule: scheduleSchema.default(emptySchedule),
    lists: z.array(listSchema).min(1).max(200),
    tagColors: z
      .object({
        tasks: z.record(z.string().min(1).max(40), colorSchema),
        records: z.record(z.string().min(1).max(40), colorSchema),
      })
      .strict()
      .default(() => ({ tasks: {}, records: {} })),
    tasks: z.array(taskSchema).max(50000),
    calendarEvents: z.array(calendarEventSchema).max(100000).default([]),
    recurrences: z.array(recurrenceRuleSchema).max(5000).default([]),
    calendarSubscriptions: z.array(calendarSubscriptionSchema).max(100).default([]),
    repeatRules: z
      .array(repeatRuleSchema)
      .max(5000)
      .default(() => []),
    planGroups: z
      .array(planGroupSchema)
      .max(20000)
      .default(() => []),
    sessions: z.array(focusSessionSchema).max(100000),
    timer: timerSchema.nullable(),
    settings: z
      .object({
        theme: z.enum(['light', 'dark', 'system']),
        /** Missing preserves the original blue theme; system colors are resolved per device. */
        colorSource: z.enum(['default', 'custom', 'system']).optional(),
        themeColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        timeZone: zoneSchema.default('Asia/Shanghai'),
        /** Absent means midnight; omitted rather than defaulted so older peers keep syncing. */
        dayStartsAt: z
          .string()
          .regex(DAY_START_PATTERN)
          .refine((value) => value <= '06:00', '一天的开始时间须在 00:00 到 06:00 之间')
          .optional(),
        focusMinutes: z.number().int().min(1).max(180),
        breakMinutes: z.number().int().min(1).max(60),
        showCompleted: z.boolean(),
        /** Absent until the first feed, so peers predating multiple feeds keep syncing. */
        calendarFeeds: z.array(calendarFeedSchema).max(20).optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((state, ctx) => {
    const unique = (values: string[], path: string) => {
      if (new Set(values).size !== values.length)
        ctx.addIssue({ code: 'custom', path: [path], message: '存在重复 ID' });
    };
    unique(
      state.lists.map((x) => x.id),
      'lists',
    );
    const feeds = state.settings.calendarFeeds ?? [];
    unique([...feeds.map((x) => x.id), ...feeds.map((x) => `token:${x.token}`)], 'settings');
    unique(
      state.tasks.map((x) => x.id),
      'tasks',
    );
    unique(
      [...state.tasks.map((row) => row.id), ...state.calendarEvents.map((row) => row.id)],
      'calendarEvents',
    );
    unique(
      state.recurrences.map((row) => row.prefix),
      'recurrences',
    );
    unique(
      state.calendarSubscriptions.map((row) => row.id),
      'calendarSubscriptions',
    );
    unique(
      state.repeatRules.map((row) => row.prefix),
      'repeatRules',
    );
    unique(
      state.sessions.map((x) => x.id),
      'sessions',
    );
    unique(
      state.planGroups.map((x) => x.id),
      'planGroups',
    );
    const lists = new Set(state.lists.map((x) => x.id));
    if (!lists.has('inbox'))
      ctx.addIssue({ code: 'custom', path: ['lists'], message: '缺少默认分组' });
    const { dayStartsAt = '00:00' } = state.settings;
    for (const group of state.planGroups) {
      if (group.deletedAt) continue;
      try {
        validatePlanGroupClocks(group, dayStartsAt);
      } catch (error) {
        ctx.addIssue({ code: 'custom', path: ['planGroups'], message: String(error) });
      }
    }
    for (const task of state.tasks) {
      if (!lists.has(task.listId))
        ctx.addIssue({ code: 'custom', path: ['tasks'], message: '任务引用了不存在的清单' });
      unique(
        task.subtasks.map((x) => x.id),
        'tasks',
      );
    }
  });

function migrateState(input: unknown) {
  const state = migrateCalendarFeed(migrateTaskState(input));
  if (
    !state ||
    typeof state !== 'object' ||
    !('repeatRules' in state) ||
    !Array.isArray(state.repeatRules)
  )
    return state;
  const repeatRules = state.repeatRules.map(stripCronConversion);
  return { ...state, repeatRules };
}

/** Invalid/deleted cross-day slots lose only the reference, never the date. */
export const stateSchema = z.preprocess(migrateState, stateFields).transform((state) => {
  const groups = new Map(
    state.planGroups.filter((row) => !row.deletedAt).map((row) => [row.id, row]),
  );
  // Older clients could enable both rules independently. Recover one active mode and both ledgers.
  const activeCron = new Map(
    state.repeatRules.filter((rule) => rule.enabled).map((rule) => [rule.prefix, rule]),
  );
  const activeRrule = new Map(
    state.recurrences
      .filter((rule) => rule.target === 'task' && rule.enabled)
      .map((rule) => [rule.prefix, rule]),
  );
  return migrateArrangements({
    ...state,
    repeatRules: state.repeatRules.map((rule) =>
      rule.enabled && taskRepeatMode(rule, activeRrule.get(rule.prefix)) === 'rrule'
        ? { ...rule, enabled: false }
        : rule,
    ),
    recurrences: state.recurrences.map((rule) =>
      rule.target === 'task' &&
      rule.enabled &&
      taskRepeatMode(activeCron.get(rule.prefix), rule) === 'cron'
        ? { ...rule, enabled: false }
        : rule,
    ),
    timelog: retireUnusedActivityPresets(
      state.timelog,
      state.lists.flatMap((list) => (list.activityId ? [list.activityId] : [])),
    ),
    tasks: state.tasks.map((task) =>
      normalizeTask({
        ...task,
        dates: Object.fromEntries(
          Object.entries(task.dates).map(([day, group]) => [
            day,
            slotValue(slotIds(group).filter((id) => groups.get(id)?.date === day)),
          ]),
        ),
      }),
    ),
  });
});
export type RepeatRule = z.infer<typeof repeatRuleSchema>;
export type AppState = z.infer<typeof stateSchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskList = z.infer<typeof listSchema>;
export type PlanGroup = z.infer<typeof planGroupSchema>;
export type Timer = z.infer<typeof timerSchema>;
export type View =
  | 'timetable'
  | 'timelog'
  | 'goals'
  | 'today'
  | 'upcoming'
  | 'all'
  | 'inbox'
  | 'calendar'
  | 'focus'
  | 'stats'
  | 'completed'
  | 'trash'
  | `list:${string}`
  | `tag:${string}`;
export const difficultyLabels = { easy: '简单', medium: '中等', hard: '困难' } as const;
export type TaskDifficulty = keyof typeof difficultyLabels;
export const colors = ['#326559', '#5274a3', '#ad6a48', '#9671a5', '#b18a32', '#bb6475'];
export const uid = () => globalThis.crypto.randomUUID();
export const now = () => new Date().toISOString();

/** The business day: before `settings.dayStartsAt` it is still the previous date. */
export function dateKey(date = new Date()): string {
  return businessDateKey(date.getTime());
}
export function civilDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function shiftDate(key: string, days: number): string {
  return shiftCalendarDay(key, days);
}
export function formatDate(key: string | null): string {
  if (!key) return '无日期';
  const today = dateKey();
  if (key === today) return '今天';
  if (key === shiftDate(today, 1)) return '明天';
  if (key === shiftDate(today, -1)) return '昨天';
  return fromDateKey(key).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
}
export function emptyState(): AppState {
  return {
    version: 2,
    timelog: initialState(),
    schedule: emptySchedule(),
    lists: [{ id: 'inbox', name: '未分组', color: '#7e8b8b', order: 0 }],
    tagColors: { tasks: {}, records: {} },
    tasks: [],
    calendarEvents: [],
    recurrences: [],
    calendarSubscriptions: [],
    repeatRules: [],
    planGroups: [],
    sessions: [],
    timer: null,
    settings: {
      timeZone: 'Asia/Shanghai',
      theme: 'system',
      focusMinutes: 25,
      breakMinutes: 5,
      showCompleted: false,
    },
  };
}
export function reorderTasks(
  state: AppState,
  visibleIds: string[],
  source: string,
  target: string,
  planDate?: string,
): AppState {
  const ids = [...new Set(visibleIds)].filter((id) =>
    state.tasks.some((task) => task.id === id && !task.deletedAt && !taskCompleted(task)),
  );
  const order = moveOrder(
    [...state.tasks].sort((a, b) => a.order - b.order).map((task) => task.id),
    ids,
    source,
    target,
  );
  if (!order) return state;
  // A drop across the pinned boundary moves into the target group. Keeping the
  // old flag would make selectTasks immediately put the source back again.
  const targetTask = state.tasks.find((task) => task.id === target)!;
  const targetPinned = targetTask.pinned;
  return {
    ...state,
    tasks: state.tasks.map((task) => {
      const pinned = task.id === source ? targetPinned : task.pinned;
      const dates =
        planDate && task.id === source
          ? { ...task.dates, [planDate]: targetTask.dates[planDate] ?? null }
          : task.dates;
      if (task.order === order.get(task.id) && task.pinned === pinned && dates === task.dates)
        return task;
      return { ...task, dates, order: order.get(task.id)!, pinned, updatedAt: now() };
    }),
  };
}
/** Live sections of one day's plan in display order. */
export function dayPlanGroups(state: Pick<AppState, 'planGroups'>, date: string): PlanGroup[] {
  return state.planGroups
    .filter((group) => !group.deletedAt && group.date === date)
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}
/** A slot belongs to exactly the requested business date. */
export function taskPlanGroup(
  state: Pick<AppState, 'planGroups'>,
  task: Task,
  date: string,
): PlanGroup | null {
  const id = slotIds(task.dates[date])[0];
  return (
    state.planGroups.find((row) => row.id === id && !row.deletedAt && row.date === date) ?? null
  );
}
export function newPlanGroup(
  date: string,
  input: Partial<Pick<PlanGroup, 'title' | 'minutes' | 'from' | 'until' | 'note' | 'order'>>,
  { dayStartsAt = '00:00', timeZone }: Pick<AppState['settings'], 'dayStartsAt' | 'timeZone'> = {
    dayStartsAt: getDayStart(),
    timeZone: getTimeZone(),
  },
): PlanGroup {
  const at = now();
  const group = planGroupSchema.parse({
    id: uid(),
    date,
    title: input.title ?? '',
    minutes: input.minutes ?? null,
    ...(input.from !== undefined ? { from: input.from } : {}),
    until: input.until ?? null,
    note: input.note ?? '',
    order: input.order ?? Date.now(),
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
  });
  validatePlanGroup(group, dayStartsAt, timeZone);
  return group;
}
/** Removing a section keeps its tasks on the same day, outside any section. */
export function deletePlanGroup(state: AppState, id: string): AppState {
  const group = state.planGroups.find((row) => row.id === id && !row.deletedAt);
  if (!group) return state;
  const at = now();
  return {
    ...state,
    planGroups: state.planGroups.map((row) =>
      row.id === id ? { ...row, deletedAt: at, updatedAt: at } : row,
    ),
    tasks: state.tasks.map((task) =>
      Object.values(task.dates).some((value) => slotIds(value).includes(id))
        ? {
            ...task,
            dates: Object.fromEntries(
              Object.entries(task.dates).map(([day, group]) => [
                day,
                slotValue(slotIds(group).filter((value) => value !== id)),
              ]),
            ),
            updatedAt: at,
          }
        : task,
    ),
  };
}
export class TaskTimerActivityRequired extends Error {
  readonly status = 400;
  constructor() {
    super('请选择任务计时使用的活动。');
  }
}

export function startTaskTimer(
  state: AppState,
  taskId: string,
  at = Date.now(),
  activityId?: string,
): AppState {
  const task = state.tasks.find(
    (task) => task.id === taskId && !task.deletedAt && !taskCompleted(task),
  );
  if (!task) throw new Error('未找到进行中的任务。');
  const list = state.lists.find((list) => list.id === task.listId);
  const mapped = activityId ?? list?.activityId;
  const activities = state.timelog.activities.filter(activeActivity);
  const activity = mapped ? activities.find((row) => row.id === mapped) : activities[0];
  if (mapped && !activity)
    throw Object.assign(
      new Error(
        activityId ? '请选择可用的活动。' : '清单绑定的活动已删除，请在清单设置中重新选择。',
      ),
      { status: 400 },
    );
  if (!activity) throw Object.assign(new Error('请先在计时页添加活动。'), { status: 400 });
  if (!mapped && activities.length > 1) throw new TaskTimerActivityRequired();
  return {
    ...state,
    timelog: startTimer(state.timelog, activity.id, task.title, at, {
      taskId: task.id,
      tags: task.tags,
    }),
  };
}
export function newTask(title: string, partial: Partial<z.input<typeof taskSchema>> = {}): Task {
  return taskSchema.parse({
    id: `${uid()}-0`,
    title: title.trim(),
    notes: '',
    listId: 'inbox',
    dates: {},
    difficulty: 'easy',
    tags: [],
    subtasks: [],
    pinned: false,
    order: Date.now(),
    createdAt: now(),
    updatedAt: now(),
    completedAt: null,
    deletedAt: null,
    ...partial,
  });
}
/** A copy has a fresh series identity and no completion or repetition metadata. */
export function copyTask(task: Task): Task {
  return newTask(task.title, {
    notes: task.notes,
    dates: { ...task.dates },
    listId: task.listId,
    tags: [...task.tags],
    difficulty: task.difficulty,
    estimatedMinutes: task.estimatedMinutes,
    actualMinutes: null,
    pinned: task.pinned,
    subtasks: task.subtasks
      .filter((row) => !row.deletedAt)
      .map((row) => ({ id: uid(), title: row.title, done: false })),
  });
}

/** Saved task-linked records are a reference value, never a replacement for an explicit actual time. */
export function recordedTaskMinutes(state: Pick<AppState, 'timelog'>, taskId: string): number {
  return state.timelog.records.reduce(
    (minutes, record) =>
      record.taskId === taskId && !record.deletedAt
        ? minutes + duration(record.spans) / 60000
        : minutes,
    0,
  );
}

export const formatTaskMinutes = (minutes: number) => `${Number(minutes.toFixed(1))} 分钟`;
export function toggleTask(state: AppState, id: string, planGroupId?: string | null): AppState {
  const task = state.tasks.find((row) => row.id === id && !row.deletedAt);
  if (!task) return state;
  return {
    ...state,
    tasks: state.tasks.map((row) =>
      row.id === id ? setTaskDone(row, !taskCompleted(row), now(), planGroupId) : row,
    ),
  };
}
/** New task drafts and edits use the same transition logic as API writes. */
export function normalizeTaskChanges(next: AppState, previous: AppState): AppState {
  const old = new Map(previous.tasks.map((row) => [row.id, row]));
  return {
    ...next,
    tasks: next.tasks.map((row) => normalizeTask(row, old.get(row.id), now(), true)),
  };
}
export function selectTasks(state: AppState, view: View, query = '', today = dateKey()): Task[] {
  const search = query.trim().toLocaleLowerCase();
  return state.tasks
    .filter((t) => {
      if (
        search &&
        !`${t.title} ${t.notes} ${t.tags.map((x) => `#${x}`).join(' ')} ${t.subtasks.map((x) => x.title).join(' ')}`
          .toLocaleLowerCase()
          .includes(search)
      )
        return false;
      if (view === 'trash') return !!t.deletedAt;
      if (t.deletedAt) return false;
      if (view === 'completed') return taskCompleted(t);
      if (search) return true;
      if (taskCompleted(t) && view !== 'today' && view !== 'upcoming') return false;
      if (view === 'today') return Object.hasOwn(t.dates, today);
      if (view === 'upcoming') {
        const monday = shiftDate(today, 1 - weekday(today));
        return finiteTaskDates(t).some((date) => date >= monday && date <= shiftDate(monday, 6));
      }
      if (view === 'inbox') return Object.keys(t.dates).length === 0;
      if (view.startsWith('list:')) return t.listId === view.slice(5);
      if (view.startsWith('tag:')) return t.tags.includes(view.slice(4));
      return activeTask(t, today);
    })
    .sort((a, b) => {
      if (view === 'completed') return (b.completedAt ?? '').localeCompare(a.completedAt ?? '');
      if (view === 'trash') return (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '');
      const complete = Number(taskCompleted(a)) - Number(taskCompleted(b));
      if (complete) return complete;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.order - b.order;
    });
}

/**
 * A full-state import (the AI's read-modify-write, or a Dayweave backup) merges history only.
 * Running timers stay those of this state: the incoming copy is a snapshot of them, and a
 * concurrent start or stop is already caught by the caller's revision check.
 */
function mergeAroundTimers(local: AppState['timelog'], incoming: AppState['timelog']) {
  const idle = (state: AppState['timelog']) => ({ ...state, timer: null, conflictedTimers: [] });
  return {
    ...mergeBackup(idle(local), idle(incoming)),
    timer: local.timer,
    ...(local.conflictedTimers?.length ? { conflictedTimers: local.conflictedTimers } : {}),
  };
}
export function mergeImport(
  local: AppState,
  incoming: unknown,
  { preserveBehaviorReviews = false } = {},
): AppState {
  const importableTimelog = (state: AppState['timelog']) =>
    preserveBehaviorReviews ? { ...state, behaviorReviews: undefined } : state;
  if (
    incoming &&
    typeof incoming === 'object' &&
    'format' in incoming &&
    incoming.format === 'open-timelog'
  ) {
    const backup = parseBackup(JSON.stringify(incoming));
    return { ...local, timelog: mergeBackup(local.timelog, importableTimelog(backup.data)) };
  }
  const imported = stateSchema.parse(incoming);
  const lists = new Map(local.lists.map((x) => [x.id, x]));
  for (const list of imported.lists) if (!lists.has(list.id)) lists.set(list.id, list);
  const tasks = new Map(local.tasks.map((x) => [x.id, x]));
  for (const task of imported.tasks) {
    const current = tasks.get(task.id);
    tasks.set(
      task.id,
      !current
        ? task
        : (mergeTaskEntity(
            undefined,
            current.updatedAt < task.updatedAt ? task : current,
            current.updatedAt < task.updatedAt ? current : task,
          ) as Task),
    );
  }
  const planGroups = new Map(local.planGroups.map((x) => [x.id, x]));
  for (const group of imported.planGroups)
    if (!planGroups.has(group.id) || planGroups.get(group.id)!.updatedAt < group.updatedAt)
      planGroups.set(group.id, group);
  const sessions = new Map(local.sessions.map((x) => [x.id, x]));
  for (const session of imported.sessions)
    if (!sessions.has(session.id)) sessions.set(session.id, session);
  const repeatRules = new Map(local.repeatRules.map((rule) => [rule.prefix, rule]));
  for (const rule of imported.repeatRules) {
    const current = repeatRules.get(rule.prefix);
    if (!current) {
      repeatRules.set(rule.prefix, rule);
      continue;
    }
    const preferred = current.updatedAt < rule.updatedAt ? rule : current;
    const other = preferred === rule ? current : rule;
    const sameSchedule =
      preferred.cron === other.cron &&
      preferred.startAt === other.startAt &&
      JSON.stringify(preferred.dateOffsets) === JSON.stringify(other.dateOffsets);
    repeatRules.set(rule.prefix, {
      ...preferred,
      occurrences: { ...other.occurrences, ...preferred.occurrences },
      generatedThrough: sameSchedule
        ? ([preferred.generatedThrough, other.generatedThrough]
            .filter((value) => value !== null)
            .sort()
            .at(-1) ?? null)
        : preferred.generatedThrough,
    });
  }
  const events = new Map(local.calendarEvents.map((row) => [row.id, row]));
  for (const row of imported.calendarEvents) {
    const previous = events.get(row.id);
    events.set(
      row.id,
      previous
        ? (mergeTaskEntity(
            undefined,
            previous.updatedAt < row.updatedAt ? row : previous,
            previous.updatedAt < row.updatedAt ? previous : row,
          ) as typeof row)
        : row,
    );
  }
  const recurrences = new Map(local.recurrences.map((row) => [row.prefix, row]));
  for (const row of imported.recurrences) {
    const previous = recurrences.get(row.prefix);
    if (!previous) {
      recurrences.set(row.prefix, row);
      continue;
    }
    for (const [key, id] of Object.entries(row.occurrences))
      if (previous.occurrences[key] && previous.occurrences[key] !== id)
        throw new Error('重复实例身份冲突，请核对备份中的发生台账');
    const preferred = row.updatedAt > previous.updatedAt ? row : previous;
    recurrences.set(row.prefix, {
      ...preferred,
      occurrences: { ...previous.occurrences, ...row.occurrences },
    });
  }
  const subscriptions = new Map(local.calendarSubscriptions.map((row) => [row.id, row]));
  for (const row of imported.calendarSubscriptions)
    if (!subscriptions.has(row.id) || subscriptions.get(row.id)!.updatedAt < row.updatedAt)
      subscriptions.set(row.id, row);
  return stateSchema.parse({
    ...local,
    timelog:
      incoming && typeof incoming === 'object' && 'timelog' in incoming
        ? mergeAroundTimers(local.timelog, importableTimelog(imported.timelog))
        : local.timelog,
    schedule:
      incoming && typeof incoming === 'object' && 'schedule' in incoming
        ? mergeSchedule(local.schedule, imported.schedule)
        : local.schedule,
    lists: [...lists.values()],
    tagColors: {
      tasks: { ...imported.tagColors.tasks, ...local.tagColors.tasks },
      records: { ...imported.tagColors.records, ...local.tagColors.records },
    },
    tasks: [...tasks.values()],
    planGroups: [...planGroups.values()],
    sessions: [...sessions.values()],
    repeatRules: [...repeatRules.values()],
    calendarEvents: [...events.values()],
    recurrences: [...recurrences.values()],
    calendarSubscriptions: [...subscriptions.values()],
  });
}
export function statistics(state: AppState, today = dateKey()) {
  const live = state.tasks.filter((t) => !t.deletedAt);
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
  const completionDay = (value: string) => dateKey(new Date(value));
  return days.map((day) => ({
    day,
    completed: live.filter((t) => taskCompletedOnDay(t, day)).length,
    minutes: state.sessions
      .filter((s) => completionDay(s.completedAt) === day)
      .reduce((sum, s) => sum + s.minutes, 0),
  }));
}
