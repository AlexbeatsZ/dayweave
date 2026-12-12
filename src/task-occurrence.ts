import {
  newTask,
  taskTemplateSchema,
  type AppState,
  type RecurrenceRule,
  type Task,
} from './model.js';
import { businessDateKey, shiftDay, wallTime } from './timezone.js';

type RepeatActivation = { enabled?: unknown; updatedAt?: unknown };

export function taskRepeatMode(cron?: RepeatActivation, rrule?: RepeatActivation) {
  if (rrule?.enabled !== true) return cron?.enabled === true ? 'cron' : null;
  if (cron?.enabled !== true) return 'rrule';
  // Historical profiles could have both enabled. Use the most recently updated rule.
  return String(rrule.updatedAt ?? '') > String(cron.updatedAt ?? '') ? 'rrule' : 'cron';
}

export const taskOccurrenceDate = (value: string, zone: string, start = '00:00') =>
  value.includes('T')
    ? businessDateKey(wallTime(value.slice(0, 10), value.slice(11), zone), zone, start)
    : value;

/** Use original ledger keys, even when an instance is moved, deleted, or no longer present. */
export function taskOccurrenceDays(state: AppState) {
  const days = new Map<string, Set<string>>();
  const mark = (prefix: string, when: string, zone: string) => {
    try {
      const day = taskOccurrenceDate(when, zone, state.settings.dayStartsAt);
      const occupied = days.get(prefix) ?? new Set<string>();
      occupied.add(day);
      days.set(prefix, occupied);
    } catch {
      // Older ledgers accept opaque keys. Leave unrecognized historical entries alone.
    }
  };
  for (const rule of state.repeatRules)
    for (const key of Object.keys(rule.occurrences))
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(key))
        mark(rule.prefix, key, state.settings.timeZone);
  for (const rule of state.recurrences) {
    if (rule.target !== 'task') continue;
    for (const key of Object.keys(rule.occurrences)) {
      const parts = /^(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?)\[([^\]]+)\]$/.exec(key);
      if (parts) mark(rule.prefix, parts[1], parts[2]);
    }
  }
  return days;
}

export function newTaskOccurrence(
  template: NonNullable<RecurrenceRule['taskTemplate']>,
  id: string,
  day: string,
  offsets: number[],
) {
  return newTask(template.title, {
    ...template,
    id,
    dates: Object.fromEntries(offsets.map((offset) => [shiftDay(day, offset), null])),
    subtasks: template.subtasks
      .filter((row) => !row.deletedAt)
      .map((row) => ({
        ...row,
        id: crypto.randomUUID(),
        done: false,
        completedAt: null,
        deletedAt: null,
        history: [],
      })),
  });
}

export function taskOccurrenceTemplate(task: Task) {
  return taskTemplateSchema.strip().parse({
    ...task,
    subtasks: task.subtasks
      .filter((row) => !row.deletedAt)
      .map((row) => ({ ...row, done: false, completedAt: null, history: [] })),
  });
}
