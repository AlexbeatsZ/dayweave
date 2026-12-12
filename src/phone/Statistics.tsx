import { taskCompletedOnDay, taskDoneOn } from '../model';
import { useStore } from '../store';
import { Statistics } from '../components/Statistics';
import { dayRange, formatDuration, stats } from '../timelog/domain';
import { DateNavigator } from './DateNavigator';
import { RecordStatistics } from '../usage/Statistics';
import { DayPie } from '../timelog/components/DayPie';

export type StatisticsPage = 'daily' | 'tasks' | 'records';
export function PhoneStatistics({
  page,
  date,
  setDate,
  onTimeline,
}: {
  page: StatisticsPage;
  date: string;
  setDate: (value: string) => void;
  onTimeline: (date: string) => void;
}) {
  const { data } = useStore();
  if (page === 'tasks') return <Statistics />;
  if (page === 'records')
    return (
      <RecordStatistics
        state={data.timelog}
        tasks={data.tasks}
        date={date}
        setDate={setDate}
        onTimeline={onTimeline}
      />
    );
  const tasks = data.tasks.filter((task) => !task.deletedAt),
    planned = tasks.filter((task) => Object.hasOwn(task.dates, date));
  const completed = tasks.filter((task) => taskCompletedOnDay(task, date));
  const summary = stats(data.timelog, dayRange(date));
  return (
    <div className="phone-daily-statistics">
      <DateNavigator date={date} onDate={setDate} label="每日统计日期" />
      <section className="phone-analysis-card">
        <header>
          <h2>每日待办</h2>
        </header>
        <div className="phone-summary-grid">
          <div>
            <strong>{planned.length}</strong>
            <span>计划任务</span>
          </div>
          <div>
            <strong>{completed.length}</strong>
            <span>当天完成</span>
          </div>
          <div>
            <strong>{planned.filter((task) => !taskDoneOn(task, date)).length}</strong>
            <span>未完成</span>
          </div>
        </div>
      </section>
      <section className="phone-analysis-card">
        <header>
          <h2>每日记录</h2>
        </header>
        <div className="phone-summary-grid record-summary">
          <div>
            <strong>{formatDuration(summary.tracked)}</strong>
            <span>记录时长</span>
          </div>
          <div>
            <strong>{summary.count}</strong>
            <span>记录条数</span>
          </div>
        </div>
        <DayPie state={data.timelog} day={date} />
        <button
          type="button"
          className="text-button phone-stat-link"
          onClick={() => onTimeline(date)}
        >
          查看当天时间线
        </button>
      </section>
    </div>
  );
}
