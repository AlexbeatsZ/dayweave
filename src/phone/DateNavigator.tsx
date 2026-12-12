import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconAction } from '../components/IconAction';
import { dateKey, shiftDate } from '../model';
import { weekday } from '../timezone';

export const calendarWeek = (date: string) => {
  const first = shiftDate(date, 1 - weekday(date));
  return Array.from({ length: 7 }, (_, index) => shiftDate(first, index));
};

/** One date navigation style for daily tasks, records and daily statistics. */
export function DateNavigator({
  date,
  onDate,
  label = '查看日期',
  taskDates = [],
}: {
  date: string;
  onDate: (value: string) => void;
  label?: string;
  taskDates?: string[];
}) {
  const days = calendarWeek(date),
    today = dateKey();
  return (
    <section className="phone-week date-navigator" aria-label="日期导航">
      <div className="phone-week-heading">
        <IconAction label="前一周" onClick={() => onDate(shiftDate(date, -7))}>
          <ChevronLeft />
        </IconAction>
        <label>
          {`${date.slice(0, 4)}年${Number(date.slice(5, 7))}月`}
          <input
            type="date"
            aria-label={label}
            value={date}
            onChange={(event) => {
              if (event.target.value) onDate(event.target.value);
            }}
          />
        </label>
        <button type="button" className="m3-action" onClick={() => onDate(today)}>
          今天
        </button>
        <IconAction label="后一周" onClick={() => onDate(shiftDate(date, 7))}>
          <ChevronRight />
        </IconAction>
      </div>
      <div className="phone-week-days">
        {days.map((value, index) => (
          <button
            key={value}
            aria-label={`查看 ${value} 的任务`}
            aria-pressed={date === value}
            aria-current={today === value ? 'date' : undefined}
            onClick={() => onDate(value)}
          >
            <span>{['一', '二', '三', '四', '五', '六', '日'][index]}</span>
            <strong>{Number(value.slice(-2))}</strong>
            <i className={taskDates.includes(value) ? 'has-tasks' : ''} />
          </button>
        ))}
      </div>
    </section>
  );
}
