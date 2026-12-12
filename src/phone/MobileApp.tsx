import { slotIds, slotValue, taskHasSlotFacts } from '../task-domain';
import { readPlanGroupBounds } from '../plan-groups';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CircleAlert,
  CircleCheck,
  Clock3,
  Menu,
  Pause,
  Pencil,
  Play,
  Plus,
  X,
} from 'lucide-react';
import {
  finiteTaskDates,
  repeatingTaskIds,
  taskOverview,
  taskCompleted,
  taskDoneOn,
  dateKey,
  dayPlanGroups,
  startTaskTimer,
  TaskTimerActivityRequired,
  formatDate,
  now,
  reorderTasks,
  selectTasks,
  type PlanGroup,
  type Task,
  type View,
} from '../model';
import { store, useStore } from '../store';
import { useClock } from '../runtime';
import { activeActivity, duration, formatClock, liveSpans, toggleTimer } from '../timelog/domain';
import { TaskRow } from '../components/TaskRow';
import { Settings } from '../components/Settings';
import { PlanGroupModal } from '../components/PlanGroupModal';
import { Modal } from '../components/Modal';
import { StorageRecovery } from '../components/StorageRecovery';
import { NextClass } from '../components/Timetable';
import { Arrangements } from '../components/Arrangements';
import { Calendar } from '../components/Calendar';
import { TimeLog } from '../components/TimeLog';
import { pendingPairingKey } from '../sync/invitation';
import type { RecordPage } from '../timelog/Workspace';
import type { GoalsPage } from '../timelog/components/Goals';
import { TaskComposer } from './TaskComposer';
import { FloatingAdd, PhoneTabs, PhoneTopbar, useSwipeTabs, useTabTransition } from './Navigation';
import { DateNavigator } from './DateNavigator';
import { PhoneStatistics, type StatisticsPage } from './Statistics';
import { PhoneSidebar, type RecordFilter } from './Sidebar';
import { usePhone } from './usePhone';
import { MaterialSymbol } from '../material/MaterialSymbol';
import { LoadingIndicator } from '../material/LoadingIndicator';

const titles: Record<string, string> = {
  today: '日视图',
  all: '总视图',
  inbox: '待办箱',
  calendar: '任务日历',
  timetable: '安排',
  goals: '目标',
  stats: '统计',
};
type TaskDeletion = { id: string; deletedAt: string };
type Slot = { group: PlanGroup | null; bounds: ReturnType<typeof readPlanGroupBounds> };
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** "约 90 分钟 · 15:00 前 · 任务约 70 分钟", whatever of it is known. */
function planGroupMeta(group: PlanGroup, rows: Task[], invalid: boolean) {
  const estimated = rows.reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);
  const time =
    group.from && group.until ? `${group.from}–${group.until}` : group.until && `${group.until} 前`;
  return [
    group.minutes && `约 ${group.minutes} 分钟`,
    invalid ? '时间范围需修正' : time,
    estimated > 0 && `任务约 ${Math.round(estimated)} 分钟`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function MobileApp() {
  const snapshot = useStore(),
    { data } = snapshot;
  const phone = usePhone();
  const [view, setView] = useState<View>(location.hash === '#timetable' ? 'timetable' : 'today');
  const [timePage, setTimePage] = useState<RecordPage>('timeline');
  const [goalsPage, setGoalsPage] = useState<GoalsPage>('active');
  const clock = useClock();
  const [day, setDay] = useState(dateKey());
  const [drawer, setDrawer] = useState(false),
    [composer, setComposer] = useState(false),
    [settings, setSettings] = useState(false);
  const [planGroup, setPlanGroup] = useState<{ group?: PlanGroup } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [taskToTrack, setTaskToTrack] = useState<string | null>(null);
  const [recordFilter, setRecordFilter] = useState<RecordFilter>({});
  const [arrangement, setArrangement] = useState<'calendar' | 'timetable'>(
    location.hash === '#timetable' ? 'timetable' : 'calendar',
  );
  const [statisticsPage, setStatisticsPage] = useState<StatisticsPage>('daily');
  const [statisticsDate, setStatisticsDate] = useState(dateKey());
  const [recordDate, setRecordDate] = useState<string>();
  const [toast, setToast] = useState<{ text: string; undo?: TaskDeletion; error?: boolean } | null>(
    null,
  );
  const [undoing, setUndoing] = useState(false);
  const scroll = useRef<HTMLElement>(null);
  const today = dateKey(new Date(clock));
  const previousToday = useRef(today);
  useEffect(() => {
    const previous = previousToday.current;
    if (previous !== today) setDay((day) => (day === previous ? today : day));
    previousToday.current = today;
  }, [today]);
  const timeView = view === 'timelog';
  const goalView = view === 'goals';
  const taskView = !['timetable', 'timelog', 'goals', 'calendar', 'focus', 'stats'].includes(view);
  const live = data.tasks.filter((task) => !taskCompleted(task) && !task.deletedAt);
  const title =
    view === 'timelog'
      ? '记录'
      : view.startsWith('list:')
        ? data.lists.find((item) => item.id === view.slice(5))?.name || '清单'
        : view.startsWith('tag:')
          ? `#${view.slice(4)}`
          : titles[view] || '任务';
  const repeating = repeatingTaskIds(data.tasks);
  const selectedTasks = selectTasks(
    data,
    view === 'timetable' ? 'today' : view,
    '',
    ['today', 'timetable'].includes(view) ? day : today,
  );
  const tasks = view === 'all' ? taskOverview(selectedTasks, today, repeating) : selectedTasks;
  const doneForDay = (task: Task) =>
    view === 'today' && day < today ? taskDoneOn(task, day) : taskCompleted(task);
  const unfinished = tasks.filter((task) => !doneForDay(task));
  // Sections of the day's plan; overdue tasks from earlier days fall outside them.
  const planGroups = view === 'today' ? dayPlanGroups(data, day) : [];
  const filled = [...planGroups, null]
    .map((group) => {
      const id = group?.id ?? null;
      const bounds = group
        ? readPlanGroupBounds(group, data.settings.dayStartsAt ?? '00:00', data.settings.timeZone)
        : null;
      const rows = tasks.filter((task) => {
        const ids = slotIds(task.dates[day]);
        const facts = taskHasSlotFacts(task, day, id);
        if (!(id ? ids.includes(id) || facts : !ids.length || facts)) return false;
        return !doneForDay(task) || facts;
      });
      return { group, bounds, rows };
    })
    .filter(({ bounds, rows }) => rows.length || bounds === undefined);
  // With no slot in use the day is a plain list, without a lone "未定时段" heading.
  const sections = filled.some((section) => section.group) ? filled : [];
  const ordered = sections.length ? sections.flatMap((section) => section.rows) : unfinished;
  const ordinal = new Map<string, number>();
  for (const task of ordered)
    if (!taskCompleted(task) && !ordinal.has(task.id)) ordinal.set(task.id, ordinal.size + 1);
  const completed = tasks.filter(
    (task) => doneForDay(task) && !sections.some((section) => section.rows.includes(task)),
  );
  function moveTask(source: string, target: string) {
    const [sourceId] = source.split('@'),
      [targetId, targetGroup] = target.split('@');
    if (!tasks.some((task) => task.id === sourceId) || !tasks.some((task) => task.id === targetId))
      return;
    void store
      .transact((state) => {
        const reordered = reorderTasks(
          state,
          ordered.map((task) => task.id),
          sourceId,
          targetId,
        );
        if (!sections.length || sourceId === targetId) return reordered;
        return {
          ...reordered,
          tasks: reordered.tasks.map((task) =>
            task.id === sourceId
              ? {
                  ...task,
                  updatedAt: now(),
                  dates: {
                    ...task.dates,
                    [day]: targetGroup
                      ? slotValue([...slotIds(task.dates[day]), targetGroup])
                      : null,
                  },
                }
              : task,
          ),
        };
      })
      .catch((error) => notice(String(error)));
  }
  const notice = (text: string) => setToast({ text });
  function navigate(next: View, panel?: RecordPage) {
    setView(next);
    if (panel) setTimePage(panel);
    setSelected(null);
    setDrawer(false);
    scroll.current?.scrollTo(0, 0);
  }
  const taskTabs = [
    { id: 'today' as const, label: '日视图' },
    {
      id: 'all' as const,
      label: '总视图',
      count: taskOverview(live, today, repeating).length,
    },
    {
      id: 'inbox' as const,
      label: '待办箱',
      count: live.filter((task) => !Object.keys(task.dates).length).length,
    },
  ];
  const recordTabs = [
    { id: 'timeline' as const, label: '时间线' },
    { id: 'timer' as const, label: '计时' },
  ];
  const statisticsTabs = [
    { id: 'daily', label: '每日' },
    { id: 'tasks', label: '待办' },
    { id: 'records', label: '记录' },
  ];
  const goalTabs = [
    { id: 'active', label: '进行' },
    { id: 'completed', label: '完成' },
  ];
  const showTaskTabs = taskTabs.some((tab) => tab.id === view);
  const tabs = showTaskTabs
    ? taskTabs
    : timeView
      ? recordTabs
      : goalView
        ? goalTabs
        : view === 'stats'
          ? statisticsTabs
          : [];
  const activeTab = showTaskTabs
    ? view
    : timeView
      ? timePage
      : goalView
        ? goalsPage
        : view === 'timetable'
          ? arrangement
          : statisticsPage;
  useTabTransition(scroll, showTaskTabs ? view : `${view}:${activeTab}`, [
    'today',
    'all',
    'inbox',
    'timelog:timeline',
    'timelog:timer',
    'goals:active',
    'goals:completed',
    'timetable:calendar',
    'timetable:timetable',
    'stats:daily',
    'stats:tasks',
    'stats:records',
  ]);
  useEffect(() => {
    if (!snapshot.loaded || !['today', 'calendar', 'timetable'].includes(view)) return;
    if (day >= today)
      void window.clearlist?.sync
        ?.ensureTasks?.(day)
        .then((status) => {
          if (
            status.error &&
            (data.repeatRules.some((rule) => rule.enabled) ||
              data.recurrences.some((rule) => rule.target === 'task' && rule.enabled))
          )
            setToast({ text: status.error });
        })
        .catch((error) => setToast({ text: String(error) }));
  }, [day, view, snapshot.loaded]);
  const changeTab = (id: string) => {
    if (showTaskTabs) navigate(id as View);
    else if (timeView) setTimePage(id as RecordPage);
    else if (goalView) setGoalsPage(id as GoalsPage);
    else setStatisticsPage(id as StatisticsPage);
    scroll.current?.scrollTo(0, 0);
  };
  const swipe = useSwipeTabs(tabs, activeTab, changeTab);
  const openRecords = (date: string) => {
    setRecordDate(date);
    navigate('timelog', 'timeline');
  };
  useEffect(() => {
    if (snapshot.loaded) setDay(dateKey());
  }, [snapshot.loaded, data.settings.timeZone]);
  useEffect(() => {
    if (!toast || undoing) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 9000 : 4500);
    return () => clearTimeout(timer);
  }, [toast, undoing]);
  useEffect(() => {
    const open = () => setSettings(true);
    const hash = () => {
      if (location.hash === '#timetable') {
        setArrangement('timetable');
        navigate('timetable');
      }
    };
    document.addEventListener('clearlist:settings', open);
    window.addEventListener('hashchange', hash);
    if (snapshot.loaded && sessionStorage.getItem(pendingPairingKey)) setSettings(true);
    return () => {
      document.removeEventListener('clearlist:settings', open);
      window.removeEventListener('hashchange', hash);
    };
  }, [snapshot.loaded]);
  useEffect(() => {
    const back = (event: Event) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]') || view === 'today')
        return;
      event.preventDefault();
      navigate('today');
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') back(event);
      if (
        !phone &&
        event.key.toLowerCase() === 'n' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.repeat &&
        !(event.target as Element | null)?.closest(
          'input, textarea, select, [contenteditable="true"]',
        ) &&
        !document.querySelector('dialog[open], .modal-backdrop')
      ) {
        event.preventDefault();
        if (!taskView && !(view === 'timetable' && arrangement === 'calendar')) navigate('today');
        setComposer(true);
      }
    };
    document.addEventListener('clearlist:back', back);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('clearlist:back', back);
      document.removeEventListener('keydown', keyboard);
    };
  });

  async function track(id: string, activityId?: string) {
    try {
      await store.transact((state) => startTaskTimer(state, id, Date.now(), activityId));
      navigate('timelog', 'timer');
    } catch (error) {
      if (error instanceof TaskTimerActivityRequired) setTaskToTrack(id);
      else notice(error instanceof Error ? error.message : String(error));
    }
  }
  async function remove(task: Task) {
    const deletedAt = now();
    await store.transact((state) => {
      const latest = state.tasks.find((row) => row.id === task.id);
      if (!latest || latest.deletedAt) throw new Error('任务已删除，请刷新后再试。');
      return {
        ...state,
        tasks: state.tasks.map((row) =>
          row.id === task.id ? { ...row, deletedAt, updatedAt: deletedAt } : row,
        ),
      };
    });
    setSelected((current) => (current === task.id ? null : current));
    setToast({ text: '任务已删除', undo: { id: task.id, deletedAt } });
  }
  async function undoDelete({ id, deletedAt }: TaskDeletion) {
    if (undoing) return;
    setUndoing(true);
    try {
      await store.transact((state) => {
        const latest = state.tasks.find((row) => row.id === id);
        if (!latest || latest.deletedAt !== deletedAt)
          throw new Error('任务状态已变化，请重新查看。');
        return {
          ...state,
          tasks: state.tasks.map((row) =>
            row.id === id ? { ...row, deletedAt: null, updatedAt: now() } : row,
          ),
        };
      });
      notice('任务已恢复');
    } catch (error) {
      setToast({ text: `撤销失败：${errorText(error)}`, error: true });
    } finally {
      setUndoing(false);
    }
  }
  function row(task: Task, rowDay = view === 'today' ? day : undefined, slot?: Slot) {
    const historicalSlot =
      !!slot && (slot.bounds === undefined || (!!slot.bounds && slot.bounds.end <= clock));
    return (
      <TaskRow
        key={`${task.id}:${rowDay ?? ''}:${slot?.group?.id ?? ''}`}
        task={task}
        repeating={repeating.has(task.id)}
        today={today}
        day={rowDay}
        planGroupId={slot ? (slot.group?.id ?? null) : undefined}
        slotBounds={slot?.bounds}
        slotHistory={historicalSlot}
        index={ordinal.get(task.id)}
        onMove={taskCompleted(task) || historicalSlot ? undefined : moveTask}
        selected={task.id === selected}
        onSelect={setSelected}
        onDelete={(task) =>
          void remove(task).catch((error) =>
            setToast({ text: `删除失败：${errorText(error)}`, error: true }),
          )
        }
        onTrack={track}
      />
    );
  }
  if (!snapshot.loaded)
    return (
      <main className="loading-screen">
        {!snapshot.error && <LoadingIndicator label="正在打开你的安排" />}
        <h1>Dayweave</h1>
        <p>{snapshot.error || '正在打开你的安排…'}</p>
        {snapshot.error && <StorageRecovery loaded={false} />}
      </main>
    );
  const timer = data.timelog.timer;
  const dock = timer && !(timeView && timePage === 'timer');
  const listId = view.startsWith('list:') ? view.slice(5) : 'inbox';
  const sidebar = (
    <PhoneSidebar
      persistent={!phone}
      open={drawer}
      kind={taskView ? 'tasks' : timeView ? 'records' : 'other'}
      view={view}
      recordFilter={recordFilter}
      close={() => setDrawer(false)}
      onSettings={() => {
        setDrawer(false);
        setSettings(true);
      }}
      onList={(id) => navigate(id === 'inbox' ? 'inbox' : `list:${id}`)}
      onTaskTag={(tag) => navigate(`tag:${tag}`)}
      onRecordFilter={(filter) => {
        setRecordFilter(filter);
        navigate('timelog', 'timeline');
      }}
    />
  );

  return (
    <div
      className={`phone-shell app-shell material-expressive ${phone ? 'mobile-shell' : 'desktop-shell'} ${timeView ? 'phone-time-view' : ''} ${dock ? 'has-timer-dock' : ''}`}
      data-layout={phone ? 'phone' : 'desktop'}
      data-section={
        taskView
          ? 'tasks'
          : timeView
            ? 'records'
            : goalView
              ? 'goals'
              : view === 'timetable'
                ? 'arrangements'
                : 'statistics'
      }
      data-view={view}
    >
      <PhoneTopbar
        title={showTaskTabs ? '待办' : title}
        openMenu={
          phone && (
            <button className="icon-button" aria-label="打开导航" onClick={() => setDrawer(true)}>
              <Menu size={23} />
            </button>
          )
        }
      >
        {tabs.length > 0 && (
          <PhoneTabs
            tabs={tabs}
            value={activeTab}
            onChange={changeTab}
            label={
              showTaskTabs
                ? '待办子页面'
                : timeView
                  ? '记录子页面'
                  : goalView
                    ? '目标子页面'
                    : '统计子页面'
            }
          />
        )}
      </PhoneTopbar>
      <main
        ref={scroll}
        className="phone-content"
        aria-label={title}
        {...(tabs.length ? swipe : {})}
      >
        {snapshot.recovered && (
          <div className="recovery-banner" role="status">
            已从备份恢复最近可用的数据。可在设置中导出备份并检查内容。
            <button className="text-button" onClick={() => setSettings(true)}>
              数据与备份
            </button>
          </div>
        )}
        {snapshot.error && (
          <div className="error-banner" role="alert">
            <span>{snapshot.error}</span>
            <StorageRecovery loaded conflict={snapshot.errorKind === 'conflict'} />
          </div>
        )}
        {timeView && (recordFilter.activityId || recordFilter.tag) && (
          <div className="phone-filter-bar">
            <span>
              {recordFilter.tag
                ? `#${recordFilter.tag}`
                : data.timelog.activities.find(
                    (activity) => activity.id === recordFilter.activityId,
                  )?.name}
            </span>
            <button className="text-button" onClick={() => setRecordFilter({})}>
              清除筛选
            </button>
          </div>
        )}
        {view === 'today' && (
          <DateNavigator
            date={day}
            onDate={setDay}
            label="待办日期"
            taskDates={live.flatMap(finiteTaskDates)}
          />
        )}
        {view === 'today' && data.calendarEvents.some((event) => !event.deletedAt) && (
          <NextClass
            clock={clock}
            compact
            onOpen={() => {
              setArrangement('timetable');
              navigate('timetable');
            }}
          />
        )}
        {taskView && (
          <section className="phone-tasks">
            <div className="phone-section-heading">
              <h2>
                {view === 'today'
                  ? `${formatDate(day)} · ${tasks.length} 件`
                  : `${title} · ${tasks.length}`}
              </h2>
              {view === 'today' && (
                <button className="text-button" onClick={() => setPlanGroup({})}>
                  <Plus size={15} />
                  时段
                </button>
              )}
            </div>
            {tasks.length || sections.length ? (
              sections.length ? (
                <div className="plan-groups">
                  {sections.map((slot) => {
                    const { group, bounds, rows } = slot;
                    return group ? (
                      <section
                        className="plan-group"
                        key={group.id}
                        aria-label={`时段 ${group.title}`}
                      >
                        <header>
                          <Clock3 size={15} aria-hidden />
                          <h3>{group.title}</h3>
                          <span>{planGroupMeta(group, rows, bounds === undefined)}</span>
                          <button
                            className="icon-button"
                            aria-label={`编辑时段 ${group.title}`}
                            onClick={() => setPlanGroup({ group })}
                          >
                            <Pencil size={15} />
                          </button>
                        </header>
                        {group.note && <p className="plan-group-note">{group.note}</p>}
                        {rows.map((task) => row(task, day, slot))}
                      </section>
                    ) : (
                      <section className="plan-group unscheduled" key="" aria-label="未定时段">
                        <header>
                          <h3>未定时段</h3>
                        </header>
                        {rows.map((task) => row(task, day, slot))}
                      </section>
                    );
                  })}
                </div>
              ) : (
                unfinished.map((task) => row(task))
              )
            ) : (
              <div className="phone-empty">
                <CircleCheck size={35} />
                <h2>{view === 'today' ? '这一天暂时没有安排' : '这里暂时没有任务'}</h2>
                <p>点右下角 +，记下下一件事</p>
              </div>
            )}
            {completed.length > 0 && (
              <details className="completed-plans" open>
                <summary>已完成 · {completed.length}</summary>
                {completed.map((task) => row(task))}
              </details>
            )}
          </section>
        )}
        {(timeView || goalView) && (
          <TimeLog
            page={goalView ? 'goals' : timePage}
            onPageChange={(page) => {
              navigate('timelog', page);
            }}
            initialDate={recordDate}
            filter={timeView ? recordFilter : undefined}
            goalsPage={goalsPage}
          />
        )}
        {view === 'timetable' && (
          <Arrangements
            mode={arrangement === 'calendar' ? 'task' : 'event'}
            onModeChange={(mode) => setArrangement(mode === 'task' ? 'calendar' : 'timetable')}
            date={day}
            onDate={setDay}
            onTask={setSelected}
            onAddTask={(date) => {
              setDay(date);
              setComposer(true);
            }}
            onOpenDay={(date) => {
              setDay(date);
              navigate('today');
            }}
          />
        )}
        {view === 'calendar' && (
          <Calendar
            tasks={data.tasks.filter((task) => !task.deletedAt)}
            selectedDate={day}
            onDate={setDay}
            onSelect={setSelected}
            onWindow={(through) => {
              void window.clearlist?.sync
                ?.ensureTasks?.(through)
                .catch((error) => notice(String(error)));
            }}
            onDrop={(id, date, from) => {
              const task = store.get().tasks.find((row) => row.id === id);
              if (task) {
                const dates = { ...task.dates };
                if (from) delete dates[from];
                dates[date] = null;
                store.patchTask(id, { dates });
              }
            }}
          />
        )}
        {view === 'stats' && (
          <PhoneStatistics
            page={statisticsPage}
            date={statisticsDate}
            setDate={setStatisticsDate}
            onTimeline={openRecords}
          />
        )}
      </main>
      {taskView && !['trash', 'completed'].includes(view) && (
        <FloatingAdd label="新建任务" onClick={() => setComposer(true)} />
      )}
      {dock && (
        <div className="phone-timer-dock">
          <button onClick={() => navigate('timelog', 'timer')}>
            <i className={timer.runningSince === null ? '' : 'running-dot'} />
            <span>
              {data.timelog.activities.find((activity) => activity.id === timer.activityId)?.name}
              <small>{timer.runningSince === null ? '已暂停' : '正在计时'}</small>
            </span>
            <strong>{formatClock(duration(liveSpans(timer, clock)))}</strong>
          </button>
          <button
            className="icon-button"
            aria-label={timer.runningSince === null ? '继续当前计时' : '暂停当前计时'}
            onClick={() =>
              void store
                .transact((state) => {
                  if (state.timelog.timer?.id !== timer.id) throw new Error('计时已变化');
                  return { ...state, timelog: toggleTimer(state.timelog, Date.now()) };
                })
                .catch((error) => notice(String(error)))
            }
          >
            {timer.runningSince === null ? <Play size={20} /> : <Pause size={20} />}
          </button>
        </div>
      )}
      <div className="app-navigation">
        <nav className="phone-nav app-nav" aria-label={phone ? '手机底部导航' : '主导航'}>
          <div className="app-brand" aria-label="时织 Dayweave">
            <div>
              <strong>时织</strong>
              <small>Dayweave</small>
            </div>
          </div>
          {[
            {
              key: 'tasks',
              label: '待办',
              icon: 'checklist' as const,
              active: taskView,
              action: () => navigate('today'),
            },
            {
              key: 'records',
              label: '记录',
              icon: 'schedule' as const,
              active: timeView,
              action: () => navigate('timelog', 'timeline'),
            },
            {
              key: 'goals',
              label: '目标',
              icon: 'goals' as const,
              active: goalView,
              action: () => navigate('goals'),
            },
            {
              key: 'courses',
              label: '安排',
              icon: 'calendar' as const,
              active: view === 'timetable',
              action: () => navigate('timetable'),
            },
            {
              key: 'statistics',
              label: '统计',
              icon: 'chart' as const,
              active: view === 'stats',
              action: () => navigate('stats'),
            },
          ].map(({ key, label, icon, active, action }) => (
            <button
              key={key}
              className={active ? 'active' : ''}
              aria-label={phone ? `手机${label}` : label}
              aria-current={active ? 'page' : undefined}
              onClick={action}
            >
              <span>
                <MaterialSymbol name={icon} />
                {key === 'records' && timer && <i className="running-dot" />}
              </span>
              <small>{label}</small>
            </button>
          ))}
        </nav>
        {sidebar}
      </div>
      {composer && (
        <TaskComposer
          initialDate={['today', 'calendar', 'timetable'].includes(view) ? day : ''}
          listId={listId}
          today={today}
          close={() => setComposer(false)}
          saved={() => {
            setComposer(false);
            notice('任务已添加');
          }}
        />
      )}
      {selected && data.tasks.find((task) => task.id === selected) && (
        <TaskComposer
          key={selected}
          task={data.tasks.find((task) => task.id === selected)}
          initialDate=""
          listId="inbox"
          today={today}
          close={() => setSelected(null)}
          saved={() => {
            setSelected(null);
            notice('任务已保存');
          }}
          onDelete={remove}
          onTrack={track}
        />
      )}
      {planGroup && (
        <PlanGroupModal
          key={planGroup.group?.id ?? 'new'}
          date={day}
          group={planGroup.group}
          onClose={() => setPlanGroup(null)}
          onSaved={notice}
        />
      )}
      {taskToTrack && (
        <Modal title="选择计时活动" close={() => setTaskToTrack(null)}>
          <div className="modal-body">
            <div className="phone-activity-chips">
              {data.timelog.activities.filter(activeActivity).map((activity) => (
                <button
                  type="button"
                  key={activity.id}
                  onClick={() => {
                    setTaskToTrack(null);
                    void track(taskToTrack, activity.id);
                  }}
                >
                  <i style={{ background: activity.color }} />
                  {activity.name}
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}
      {settings && <Settings onClose={() => setSettings(false)} onMessage={notice} />}
      {toast && (
        <div className="phone-toast" role={toast.error ? 'alert' : 'status'}>
          {toast.error ? <CircleAlert size={17} /> : <Check size={17} />}
          <span>{toast.text}</span>
          {toast.undo && (
            <button disabled={undoing} onClick={() => void undoDelete(toast.undo!)}>
              {undoing ? '正在撤销…' : '撤销'}
            </button>
          )}
          <button className="icon-button" aria-label="关闭提示" onClick={() => setToast(null)}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
