import type { PlanGroup } from './model.js';
import { getDayStart, getTimeZone, minuteOf, shiftDay, wallTime } from './timezone.js';

class PlanGroupRangeError extends Error {
  readonly status = 400;
}

export const planGroupPresets = [
  { title: '上午', from: '08:00', until: '12:00' },
  { title: '下午', from: '13:00', until: '18:00' },
  { title: '晚上', from: '19:00', until: '23:00' },
] as const;

/** Wall clocks are anchored to the selected business day, including the following early morning. */
export function planGroupBounds(
  group: Pick<PlanGroup, 'date' | 'from' | 'until'>,
  boundary = getDayStart(),
  zone = getTimeZone(),
) {
  if (!group.until) return null;
  const start = group.from ?? boundary;
  const startOffset = (minuteOf(start) - minuteOf(boundary) + 1440) % 1440;
  const endOffset = (minuteOf(group.until) - minuteOf(boundary) + 1440) % 1440 || 1440;
  if (endOffset <= startOffset)
    throw new PlanGroupRangeError('结束时间须晚于开始时间，且位于同一业务日内。');
  return {
    start: wallTime(start < boundary ? shiftDay(group.date, 1) : group.date, start, zone),
    end: wallTime(
      group.until <= boundary ? shiftDay(group.date, 1) : group.date,
      group.until,
      zone,
    ),
  };
}

export function validatePlanGroup(
  group: Pick<PlanGroup, 'date' | 'from' | 'until'>,
  boundary = getDayStart(),
) {
  if (group.from && !group.until)
    throw new PlanGroupRangeError('设置开始时间时也需要设置结束时间。');
  planGroupBounds(group, boundary);
}
