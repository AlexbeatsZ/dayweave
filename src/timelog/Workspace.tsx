import { getTimeZone } from '../timezone';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Clock3, Pencil, Trash2, X } from 'lucide-react';
import {
  activeActivity,
  dayKey,
  dayRange,
  dayStart,
  duration,
  formatClock,
  formatDuration,
  formatTime,
  goalPeriodKey,
  reorderRows,
  countBehavior,
  sortGoals,
  liveSpans,
  natureLabels,
  timestamp,
  type State,
} from './domain';
import { mutateState } from './storage';
import { useStore } from '../store';
import { useClock } from '../runtime';
import { adjacentGap, buildTimeline, fillAdjacentGap, type TimelineEntry } from './timeline';
import { Dialog } from './components/Dialog';
import { CardActionMenu, CardActionMenus } from './components/CardActionMenu';
import { Editor, type EditTarget } from './components/Editor';
import { FloatingAdd } from '../phone/Navigation';
import { TimelineEntries } from './components/TimelineEntries';
import { Goals, type GoalsPage } from './components/Goals';
import { useTimelineDays } from '../phone/useTimelineDays';
import { TimerPanel } from './components/TimerPanel';
import { DateNavigator } from '../phone/DateNavigator';
import { AlignedUsageTimeline, UsageToolbar, type TimelineMode } from '../usage/Timeline';
export type RecordPage = 'timeline' | 'timer';
export type TimePage = RecordPage | 'goals';
type Confirm = {
  title: string;
  body: string;
  actionLabel: string;
  destructive?: boolean;
  action: (reportError: (text: string) => void) => Promise<boolean>;
};
const activityStyle = (color: string) => ({ '--activity-color': color }) as CSSProperties;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function RecordConfirmation({
  confirmation,
  blockedError,
  close,
}: {
  confirmation: Confirm;
  blockedError: string;
  close: () => void;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const message = blockedError || error;
  const cancel = () => {
    if (!pending.current) close();
  };
  return (
    <Dialog title={confirmation.title} close={cancel} closeDisabled={saving}>
      <div className="modal-confirm-body">
        <p>{confirmation.body}</p>
        {message && (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
        <footer className="dialog-actions">
          <button type="button" className="m3-action" disabled={saving} onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className={`m3-action ${confirmation.destructive ? 'm3-action-danger' : 'm3-action-filled'}`}
            disabled={saving || !!blockedError}
            onClick={async () => {
              if (pending.current || blockedError) return;
              pending.current = true;
              setSaving(true);
              setError('');
              try {
                if (await confirmation.action(setError)) close();
              } finally {
                pending.current = false;
                setSaving(false);
              }
            }}
          >
            {saving ? '正在保存…' : confirmation.actionLabel}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}

export default function Workspace({
  page,
  onPageChange,
  initialDate,
  filter,
  goalsPage = 'active',
}: {
  page: TimePage;
  onPageChange: (page: RecordPage) => void;
  initialDate?: string;
  filter?: { activityId?: string; tag?: string };
  goalsPage?: GoalsPage;
}) {
  const { data, loaded, error, errorKind } = useStore();
  const state = data.timelog;
  const [date, setVisibleDate] = useState(initialDate ?? dayKey(Date.now()));
  const now = useClock();
  const [timelineMode, setTimelineMode] = useState<TimelineMode>('manual');
  const timeline = useTimelineDays(page === 'timeline', date, setVisibleDate);
  const setDate = timeline.jump;
  const [editor, setEditor] = useState<EditTarget | null>(null),
    [confirmation, setConfirmation] = useState<Confirm | null>(null);
  const openManualRecord = useCallback(
    (id: string) => {
      const record = state.records.find((row) => row.id === id);
      if (record) setEditor({ kind: 'record', record });
    },
    [state.records],
  );
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.error ? 10000 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.title = state?.timer
      ? `${formatClock(duration(liveSpans(state.timer, now)))} · 时织`
      : '时织 · Dayweave';
  }, [state?.timer, now]);
  async function commit(
    transform: (current: State) => State,
    message = '已保存',
    onError?: (message: string) => void,
  ) {
    try {
      await mutateState(transform);
      if (message) setNotice({ text: message, error: false });
      return true;
    } catch (error) {
      if (onError) onError(errorText(error));
      else setNotice({ text: errorText(error), error: true });
      return false;
    }
  }
  if (!loaded)
    return (
      <main className="loading">
        <Clock3 />
        <p>正在打开时间记录…</p>
      </main>
    );
  const getActivity = (id: string) => state.activities.find((row) => row.id === id)!;
  const timer = state.timer;
  const matches = (row: TimelineEntry) =>
    (!filter?.activityId && !filter?.tag) ||
    (row.kind === 'record' &&
      (!filter.activityId || row.record.activityId === filter.activityId) &&
      (!filter.tag || row.record.tags.includes(filter.tag)));
  const endText = (at: number, day: string) =>
    at === dayRange(day).end && formatTime(at) === '00:00' ? '24:00' : formatTime(at);
  function requestFill(
    row: Extract<TimelineEntry, { kind: 'record' }>,
    direction: 'up' | 'down',
    day: string,
    group: TimelineEntry[],
  ) {
    const gap = adjacentGap(group, row, direction);
    if (!gap) return;
    setConfirmation({
      title: `填满${direction === 'up' ? '上方' : '下方'}空闲时间`,
      body: `将「${getActivity(row.record.activityId).name}」延长 ${formatDuration(gap.end - gap.start)}（${formatTime(gap.start)}–${endText(gap.end, day)}）。`,
      actionLabel: '填满空闲时间',
      action: (reportError) =>
        commit(
          (current) =>
            fillAdjacentGap(
              current,
              row.record.id,
              row.spanIndex,
              row.record.updatedAt,
              day,
              direction,
              Date.now(),
            ),
          '已填满空闲时间',
          reportError,
        ),
    });
  }
  function addRecord(range?: { start: number; end: number }) {
    const activity = state.activities.find(activeActivity);
    if (!activity) {
      onPageChange('timer');
      setNotice({ text: '请先添加一个活动。', error: false });
      return;
    }
    const end = Math.min(Date.now(), dayRange(date).end);
    setEditor({
      kind: 'record',
      activityId: activity.id,
      range: range ?? { start: Math.max(dayStart(date), end - 1800000), end },
    });
  }
  function renderRecord(
    row: Extract<TimelineEntry, { kind: 'record' }>,
    day: string,
    group: TimelineEntry[],
  ) {
    const record = row.record,
      activity = getActivity(record.activityId),
      up = adjacentGap(group, row, 'up'),
      down = adjacentGap(group, row, 'down');
    return (
      <article
        className="record-card"
        style={activityStyle(activity.color)}
        data-record-id={record.id}
      >
        <div className="card-main">
          <span className="activity-mark">{activity.name.slice(0, 1)}</span>
          <div
            className="card-content"
            role="button"
            tabIndex={0}
            aria-label={`编辑${activity.name}记录`}
            onClick={() => setEditor({ kind: 'record', record })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setEditor({ kind: 'record', record });
              }
            }}
          >
            <h3>
              {activity.name}
              <span className={`nature ${record.nature}`}>{natureLabels[record.nature]}</span>
            </h3>
            <div className="phone-record-numbers">
              <span>{formatDuration(row.end - row.start)}</span>
            </div>
            {record.note && <p className="record-note">{record.note}</p>}
            {!!record.tags.length && (
              <div className="tags">
                {record.tags.map((tag, index) => (
                  <span key={index} style={{ color: data.tagColors.records[tag] }}>
                    #{tag}
                  </span>
                ))}
              </div>
            )}
            <div className="card-meta">
              <span>
                {formatTime(row.start)}–{endText(row.end, day)}
              </span>
              <span>{formatDuration(row.end - row.start)}</span>
              {record.spans.length > 1 && <span>第 {row.spanIndex + 1} 段</span>}
            </div>
          </div>
          <CardActionMenu
            label={`记录操作 ${activity.name}`}
            actions={[
              {
                label: '编辑记录',
                icon: Pencil,
                run: () => setEditor({ kind: 'record', record }),
              },
              {
                label: '删除记录',
                icon: Trash2,
                destructive: true,
                run: () =>
                  setConfirmation({
                    title: '删除记录',
                    body: `删除「${activity.name}」${formatDuration(duration(record.spans))} 的记录？`,
                    actionLabel: '删除记录',
                    destructive: true,
                    action: (reportError) =>
                      commit(
                        (current) => {
                          const latest = current.records.find((item) => item.id === record.id);
                          if (latest?.updatedAt !== record.updatedAt)
                            throw new Error('记录已更新，请重新查看。');
                          return {
                            ...current,
                            records: current.records.map((item) =>
                              item.id === record.id
                                ? {
                                    ...item,
                                    deletedAt: Date.now(),
                                    updatedAt: timestamp(item.updatedAt),
                                  }
                                : item,
                            ),
                          };
                        },
                        '记录已删除',
                        reportError,
                      ),
                  }),
              },
            ]}
          />
        </div>
        {(up || down) && (
          <div className="fill-actions">
            {up && (
              <button
                aria-label={`填满上方空闲时间 ${activity.name}`}
                onClick={() => requestFill(row, 'up', day, group)}
              >
                <ArrowUp size={13} />
                填满上方空闲
              </button>
            )}
            {down && (
              <button
                aria-label={`填满下方空闲时间 ${activity.name}`}
                onClick={() => requestFill(row, 'down', day, group)}
              >
                <ArrowDown size={13} />
                填满下方空闲
              </button>
            )}
          </div>
        )}
      </article>
    );
  }
  const workspace = (
    <div className="workspace-shell">
      <main className="main">
        <div className={`panel-content ${page}`}>
          {page === 'timeline' && (
            <>
              <div className="phone-record-toolbar">
                <div className="panel-toolbar">
                  <DateNavigator date={date} onDate={setDate} />
                </div>
                <UsageToolbar mode={timelineMode} setMode={setTimelineMode} />
                <FloatingAdd
                  label="添加记录"
                  disabled={date > dayKey(now)}
                  onClick={() => addRecord()}
                />
              </div>
              <div ref={timeline.list} className="timeline-list phone-day-groups">
                {timeline.dates.map((day) => {
                  const group =
                    timelineMode === 'manual' ? buildTimeline(state, day, now, false) : [];
                  const shown = group.filter(matches);
                  return (
                    <section
                      key={day}
                      className="phone-timeline-day"
                      data-timeline-day={day}
                      aria-label={`${day} 时间线`}
                    >
                      <h2>
                        {day.slice(5).replace('-', '月')}日 ·{' '}
                        {new Date(dayStart(day)).toLocaleDateString('zh-CN', {
                          timeZone: getTimeZone(),
                          weekday: 'short',
                        })}
                      </h2>
                      {timelineMode !== 'manual' ? (
                        <AlignedUsageTimeline
                          day={day}
                          state={state}
                          now={now}
                          mode={timelineMode}
                          filter={filter}
                          onManual={openManualRecord}
                        />
                      ) : (
                        <TimelineEntries
                          entries={shown}
                          day={day}
                          renderRecord={(row) => renderRecord(row, day, group)}
                          addRecord={addRecord}
                          showTimer={() => onPageChange('timer')}
                          timerName={timer ? getActivity(timer.activityId).name : ''}
                        />
                      )}
                      {timelineMode === 'manual' && !shown.length && (
                        <p className="phone-analysis-empty">
                          {filter?.activityId || filter?.tag
                            ? '没有匹配记录'
                            : '这个日期还没有可记录的时间'}
                        </p>
                      )}
                    </section>
                  );
                })}
                <div className="phone-history-sentinel" aria-hidden="true" />
              </div>
            </>
          )}
          {page === 'timer' && (
            <TimerPanel
              tagColors={data.tagColors.records}
              state={state}
              tasks={data.tasks}
              now={now}
              commit={commit}
              editActivity={(activity, nature) => setEditor({ kind: 'activity', activity, nature })}
              onFinished={() => {
                setDate(dayKey(Date.now()));
                onPageChange('timeline');
              }}
            />
          )}
          {page === 'goals' && (
            <>
              {goalsPage === 'active' && (
                <FloatingAdd label="添加目标" onClick={() => setEditor({ kind: 'goal' })} />
              )}
              <Goals
                page={goalsPage}
                state={state}
                tasks={data.tasks}
                date={dayKey(now)}
                now={now}
                archive={(goal, archived) => {
                  void commit(
                    (current) => {
                      const latest = current.goals.find((row) => row.id === goal.id);
                      if (latest?.updatedAt !== goal.updatedAt)
                        throw new Error('目标已更新，请重新打开。');
                      return {
                        ...current,
                        goals: current.goals.map((row) =>
                          row.id === goal.id
                            ? { ...row, archived, updatedAt: timestamp(row.updatedAt) }
                            : row,
                        ),
                      };
                    },
                    archived ? '目标已归档' : '目标已恢复',
                  );
                }}
                review={(ruleId, date, counter, step = 1) =>
                  commit(
                    (current) => countBehavior(current, ruleId, date, counter, Date.now(), step),
                    '',
                  )
                }
                check={(goal, done) => {
                  void commit(
                    (current) => {
                      const latest = current.goals.find((row) => row.id === goal.id);
                      if (latest?.kind !== 'manual') throw new Error('目标已变化，请重新打开。');
                      const next = {
                        ...latest,
                        checks: {
                          ...latest.checks,
                          [goalPeriodKey(latest, dayKey(now))]: {
                            done,
                            by: 'user' as const,
                            at: Date.now(),
                          },
                        },
                        updatedAt: timestamp(latest.updatedAt),
                      };
                      return {
                        ...current,
                        goals: current.goals.map((row) => (row.id === next.id ? next : row)),
                      };
                    },
                    done ? '已勾选' : '已取消勾选',
                  );
                }}
                edit={(goal) => setEditor({ kind: 'goal', goal })}
                move={(visible, source, target) => {
                  void commit(
                    (current) => ({
                      ...current,
                      goals: reorderRows(sortGoals(current.goals), visible, source, target),
                    }),
                    '',
                  );
                }}
                remove={(goal) => {
                  void commit(
                    (current) => ({
                      ...current,
                      goals: current.goals.filter((row) => row.id !== goal.id),
                    }),
                    '目标已删除',
                  );
                }}
              />
            </>
          )}
        </div>
      </main>
      {notice && (
        <div
          className={`toast ${notice.error ? 'error' : ''}`}
          role={notice.error ? 'alert' : 'status'}
        >
          <span>{notice.text}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}>
            <X size={15} />
          </button>
        </div>
      )}
      {editor && (
        <Editor
          key={JSON.stringify(editor)}
          target={editor}
          state={state}
          commit={commit}
          close={() => setEditor(null)}
        />
      )}
      {confirmation && (
        <RecordConfirmation
          confirmation={confirmation}
          blockedError={errorKind === 'storage' || errorKind === 'conflict' ? error : ''}
          close={() => setConfirmation((current) => (current === confirmation ? null : current))}
        />
      )}
    </div>
  );
  return <CardActionMenus>{workspace}</CardActionMenus>;
}
