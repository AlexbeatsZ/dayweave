import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { IconAction } from './IconAction';
import type { CalendarEvent } from '../event-model';
import { eventsOnDate } from '../event-domain';
import {
  civilDateKey,
  dateKey,
  fromDateKey,
  shiftDate,
  taskCompleted,
  taskDoneOn,
  type Task,
} from '../model';

export function Calendar({
  tasks,
  events,
  timeZone = 'Asia/Shanghai',
  selectedDate,
  onDate,
  onAdd,
  onOpenDay,
  onSelect,
  onDrop,
  onWindow,
  toolbarAction,
}: {
  tasks: Task[];
  events?: CalendarEvent[];
  timeZone?: string;
  selectedDate: string;
  onDate: (date: string) => void;
  onAdd?: (date: string) => void;
  /** Opens the whole day when its cell cannot show every task. */
  onOpenDay?: (date: string) => void;
  onSelect: (id: string) => void;
  onDrop: (id: string, date: string, fromDate?: string) => void;
  onWindow?: (through: string) => void;
  toolbarAction?: ReactNode;
}) {
  const [month, setMonth] = useState(() => fromDateKey(dateKey().slice(0, 7) + '-01'));
  const first = civilDateKey(month);
  const mondayOffset = (month.getDay() + 6) % 7;
  const start = shiftDate(first, -mondayOffset);
  const days = Array.from({ length: 42 }, (_, i) => shiftDate(start, i));
  useEffect(() => {
    onWindow?.(shiftDate(start, 41));
  }, [start]);
  const moveMonth = (offset: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + offset, 1, 12));
  return (
    <section className="calendar-view" aria-label="月历">
      <div className="calendar-toolbar">
        <h2>{month.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' })}</h2>
        <div>
          {toolbarAction}
          <button
            type="button"
            className="m3-action"
            onClick={() => {
              const today = fromDateKey(dateKey());
              setMonth(new Date(today.getFullYear(), today.getMonth(), 1, 12));
              onDate(dateKey());
            }}
          >
            今天
          </button>
          <IconAction label="上个月" onClick={() => moveMonth(-1)}>
            <ChevronLeft />
          </IconAction>
          <IconAction label="下个月" onClick={() => moveMonth(1)}>
            <ChevronRight />
          </IconAction>
        </div>
      </div>
      <div className="calendar-weekdays">
        {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
          <span key={d}>周{d}</span>
        ))}
      </div>
      <div className="calendar-grid">
        {days.map((day) => {
          // Completed plans stay visible, dimmed, after the open ones.
          const dayTasks = tasks
            .filter((t) => Object.hasOwn(t.dates, day) && !t.deletedAt)
            .sort(
              (a, b) =>
                Number(day < dateKey() ? taskDoneOn(a, day) : taskCompleted(a)) -
                  Number(day < dateKey() ? taskDoneOn(b, day) : taskCompleted(b)) ||
                a.order - b.order,
            );
          const out = fromDateKey(day).getMonth() !== month.getMonth();
          const dayEvents = events ? eventsOnDate(events, day, timeZone) : [];
          return (
            <div
              className={`calendar-day ${out ? 'outside' : ''} ${day === selectedDate ? 'selected-day' : ''}`}
              key={day}
              data-date={day}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/clearlist-task')) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('application/clearlist-task');
                if (id)
                  onDrop(
                    id,
                    day,
                    e.dataTransfer.getData('application/dayweave-task-date') || undefined,
                  );
              }}
            >
              <button
                className={`day-number ${day === dateKey() ? 'today-number' : ''}`}
                aria-label={`选择日期 ${day}`}
                onClick={() => onDate(day)}
              >
                {Number(day.slice(-2))}
              </button>
              <div className="calendar-events">
                {events
                  ? dayEvents.slice(0, 3).map((event) => (
                      <button
                        key={event.id}
                        className="calendar-event"
                        onClick={() => onSelect(event.id)}
                        title={event.title}
                      >
                        <i style={{ background: event.color }} />
                        {!event.allDay && (
                          <span className="calendar-event-clock">{event.periods[0][0]} </span>
                        )}
                        {event.title}
                      </button>
                    ))
                  : dayTasks.slice(0, 3).map((task) => (
                      <button
                        key={task.id}
                        className={`calendar-event ${(day < dateKey() ? taskDoneOn(task, day) : taskCompleted(task)) ? 'event-done' : ''}`}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/clearlist-task', task.id);
                          e.dataTransfer.setData('application/dayweave-task-date', day);
                        }}
                        onClick={() => onSelect(task.id)}
                        title={task.title}
                      >
                        <i />
                        {task.title}
                      </button>
                    ))}
                {(events ? dayEvents.length : dayTasks.length) > 3 && (
                  <button className="calendar-more" onClick={() => (onOpenDay ?? onDate)(day)}>
                    还有 {(events ? dayEvents.length : dayTasks.length) - 3} 件
                  </button>
                )}
              </div>
              <button
                className="day-add"
                aria-label={`在 ${day} 添加${events ? '日程' : '任务'}`}
                onClick={() => (onAdd ? onAdd(day) : onDate(day))}
              >
                <Plus size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
