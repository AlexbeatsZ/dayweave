import { CronExpressionParser } from 'cron-parser';
import { Temporal } from '@js-temporal/polyfill';
import type { AppState, RepeatRule, Task } from './model.js';
import { taskPrefix, finiteTaskDates } from './task-domain.js';
import {
  businessDateKey,
  businessDayStart,
  shiftDay,
  zoneClock,
  zoneDateKey,
  zonedDate,
} from './timezone.js';
import { cronZone, validateCron } from './task-cron.js';
import { generateRecurrences, recurrenceForTarget } from './event-domain.js';
import {
  newTaskOccurrence,
  taskOccurrenceDays,
  taskOccurrenceTemplate,
} from './task-occurrence.js';
import { nextInstanceId } from './recurrence.js';
export { validateCron } from './task-cron.js';
const triggerKey = (at: number, zone: string) => `${zoneDateKey(at, zone)}T${zoneClock(at, zone)}`;

function firstBusinessDayInstant(day: string, zone: string, start: string) {
  const boundary = Temporal.PlainDateTime.from(`${day}T${start}`);
  const earlier = boundary.toZonedDateTime(zone, { disambiguation: 'earlier' });
  // If the clock skips the boundary, the business day begins at the transition itself.
  return earlier.toPlainDateTime().equals(boundary)
    ? earlier.epochMilliseconds
    : earlier.getTimeZoneTransition('next')!.epochMilliseconds;
}

export function configureRepeat(
  state: AppState,
  task: Task,
  cron: string | null,
  offsets = [0],
): AppState {
  const prefix = taskPrefix(task.id),
    at = new Date().toISOString();
  const previous = state.repeatRules.find((row) => row.prefix === prefix);
  if (!cron)
    return previous?.enabled
      ? {
          ...state,
          repeatRules: state.repeatRules.map((row) =>
            row.prefix === prefix ? { ...row, enabled: false, updatedAt: at } : row,
          ),
        }
      : state;
  const recurrence = recurrenceForTarget(state, prefix, 'task');
  validateCron(cron);
  const dateOffsets = [...new Set(offsets)].sort((a, b) => a - b);
  if (
    previous?.enabled &&
    previous.cron === cron &&
    JSON.stringify(previous.dateOffsets) === JSON.stringify(dateOffsets)
  )
    return state;
  const { timeZone: zone, dayStartsAt = '00:00' } = state.settings;
  const day = finiteTaskDates(task)[0] ?? businessDateKey(Date.now(), zone, dayStartsAt);
  const start =
    previous || recurrence ? Date.now() : firstBusinessDayInstant(day, zone, dayStartsAt);
  const rule: RepeatRule = {
    prefix,
    cron,
    dateOffsets,
    template:
      (recurrence?.enabled && !previous?.enabled
        ? structuredClone(recurrence.taskTemplate)
        : undefined) ??
      previous?.template ??
      taskOccurrenceTemplate(task),
    enabled: true,
    startAt: new Date(start).toISOString(),
    generatedThrough: null,
    occurrences: { ...previous?.occurrences },
    createdAt: previous?.createdAt ?? at,
    updatedAt: at,
  };
  // Only the original configuration may designate the selected task as the first occurrence.
  if (!previous && !recurrence) {
    const iterator = CronExpressionParser.parse(cron, {
      currentDate: new Date(start - 1),
      tz: cronZone(zone),
    });
    const first = iterator.next().getTime();
    if (businessDateKey(first, zone, dayStartsAt) === day)
      rule.occurrences[triggerKey(first, zone)] = task.id;
  }
  return {
    ...state,
    repeatRules: [...state.repeatRules.filter((row) => row.prefix !== prefix), rule],
    recurrences: state.recurrences.map((row) =>
      row === recurrence && row.enabled ? { ...row, enabled: false, updatedAt: at } : row,
    ),
  };
}

/** Called only by the elected hub, inside its existing StateService transaction. */
export function generateRepeatedTasks(
  state: AppState,
  through?: string,
  at = Date.now(),
): AppState {
  const { timeZone: zone, dayStartsAt: start = '00:00' } = state.settings;
  const today = businessDateKey(at, zone, start);
  const target = through ?? shiftDay(today, 14);
  if (target > shiftDay(today, 366)) throw new Error('最多提前生成一年内的重复任务');
  const end =
    Temporal.ZonedDateTime.from(`${shiftDay(target, 1)}T${start}[${zone}]`, {
      disambiguation: 'later',
    }).epochMilliseconds - 1;
  const tasks = [...state.tasks];
  const taskDays = taskOccurrenceDays(state);
  let generated = 0;
  const rules = state.repeatRules.map((rule) => {
    if (!rule.enabled || (rule.generatedThrough && Date.parse(rule.generatedThrough) >= end))
      return rule;
    const from = Math.max(
      Date.parse(rule.startAt) - 1,
      rule.generatedThrough
        ? Date.parse(rule.generatedThrough)
        : firstBusinessDayInstant(today, zone, start) - 1,
    );
    if (from >= end || generated >= 256) return rule;
    const iterator = CronExpressionParser.parse(rule.cron, {
      currentDate: new Date(from),
      tz: cronZone(zone),
    });
    const occurrences = { ...rule.occurrences };
    const occupied = taskDays.get(rule.prefix) ?? new Set<string>();
    taskDays.set(rule.prefix, occupied);
    let cursor = from;
    let deferred = Infinity;
    let emitted = false;
    while (generated < 256) {
      const instant = iterator.next().getTime();
      if (instant > end) {
        cursor = end;
        break;
      }
      cursor = instant;
      const trigger = triggerKey(instant, zone);
      const day = businessDateKey(instant, zone, start);
      if (day > target) {
        // A DST transition can place part of the next business day before this window's end.
        deferred = Math.min(deferred, instant);
      } else if (!occurrences[trigger] && !occupied.has(day)) {
        const id = nextInstanceId(rule.prefix, [
          ...tasks.map((task) => task.id),
          ...state.calendarEvents.map((event) => event.id),
          ...Object.values(occurrences),
          ...state.recurrences.flatMap((row) => Object.values(row.occurrences)),
        ]);
        tasks.push(newTaskOccurrence(rule.template, id, day, rule.dateOffsets));
        occurrences[trigger] = id;
        occupied.add(day);
        generated++;
        emitted = true;
      }
      const next = businessDayStart(shiftDay(day, 1), zone, start);
      // A clock can cross the day boundary at a DST transition before the next scheduled day.
      const transition = zonedDate(instant, zone).getTimeZoneTransition('next')?.epochMilliseconds;
      const jump = Math.min(end, next - 1, transition === undefined ? Infinity : transition - 1);
      if (jump > instant) {
        cursor = jump;
        iterator.reset(new Date(cursor));
      }
    }
    const generatedThrough = new Date(Math.min(cursor, deferred - 1)).toISOString();
    if (!emitted && generatedThrough === rule.generatedThrough) return rule;
    return {
      ...rule,
      occurrences,
      generatedThrough,
      updatedAt: new Date(at).toISOString(),
    };
  });
  return generateRecurrences({ ...state, tasks, repeatRules: rules }, through, at, taskDays);
}
