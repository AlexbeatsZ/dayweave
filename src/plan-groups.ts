import type { AppState, PlanGroup } from './model.js';
import {
  businessDayStart,
  getDayStart,
  getTimeZone,
  minuteOf,
  shiftDay,
  wallTime,
} from './timezone.js';

class PlanGroupRangeError extends Error {
  readonly status = 400;
}

type SlotClocks = Pick<PlanGroup, 'date' | 'from' | 'until'>;

export const planGroupPresets = [
  { title: '上午', from: '08:00', until: '12:00' },
  { title: '下午', from: '13:00', until: '18:00' },
  { title: '晚上', from: '19:00', until: '23:00' },
] as const;

/** The wall clock rules in existing saved profiles, before converting to instants. */
export function validatePlanGroupClocks(group: SlotClocks, boundary: string) {
  if (!group.until) {
    if (group.from) throw new PlanGroupRangeError('设置开始时间时也需要设置结束时间。');
    return;
  }
  const start = group.from ?? boundary;
  const startOffset = (minuteOf(start) - minuteOf(boundary) + 1440) % 1440;
  const endOffset = (minuteOf(group.until) - minuteOf(boundary) + 1440) % 1440 || 1440;
  if (endOffset <= startOffset)
    throw new PlanGroupRangeError('结束时间须晚于开始时间，且位于同一业务日内。');
}

/** Wall clocks are anchored to the selected business day, including the following early morning. */
export function planGroupBounds(group: SlotClocks, boundary = getDayStart(), zone = getTimeZone()) {
  validatePlanGroupClocks(group, boundary);
  if (!group.until) return null;
  const start = group.from ?? boundary;
  const nextDate = shiftDay(group.date, 1);
  const first = businessDayStart(group.date, zone, boundary);
  const last = businessDayStart(nextDate, zone, boundary);
  const startAt =
    start === boundary ? first : wallTime(start < boundary ? nextDate : group.date, start, zone);
  const endAt =
    group.until === boundary
      ? last
      : wallTime(group.until < boundary ? nextDate : group.date, group.until, zone);
  if (startAt < first || endAt > last || endAt <= startAt)
    throw new PlanGroupRangeError(
      '按日程时区换算后，结束时间须晚于开始时间，且范围须在同一业务日内。请检查夏令时切换时刻。',
    );
  return { start: startAt, end: endAt };
}

export function validatePlanGroup(group: SlotClocks, boundary: string, zone: string) {
  planGroupBounds(group, boundary, zone);
}

/** Null is an open-ended slot; undefined is an invalid range kept from an older profile. */
export function readPlanGroupBounds(group: SlotClocks, boundary: string, zone: string) {
  try {
    return planGroupBounds(group, boundary, zone);
  } catch (error) {
    if (!(error instanceof PlanGroupRangeError)) throw error;
    return undefined;
  }
}

/** Preserve older invalid ranges as-is. New or reinterpreted ranges must be valid. */
export function assertPlanGroupChanges(
  previous: Pick<AppState, 'planGroups' | 'settings'>,
  next: Pick<AppState, 'planGroups' | 'settings'>,
) {
  const { dayStartsAt = '00:00', timeZone } = next.settings;
  const sameSettings =
    dayStartsAt === (previous.settings.dayStartsAt ?? '00:00') &&
    timeZone === previous.settings.timeZone;
  const previousGroups = new Map(previous.planGroups.map((group) => [group.id, group]));
  for (const group of next.planGroups) {
    if (group.deletedAt) continue;
    const old = previousGroups.get(group.id);
    if (
      sameSettings &&
      old &&
      !old.deletedAt &&
      old.date === group.date &&
      (old.from ?? null) === (group.from ?? null) &&
      old.until === group.until
    )
      continue;
    validatePlanGroup(group, dayStartsAt, timeZone);
  }
}
