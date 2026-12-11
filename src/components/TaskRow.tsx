import type { readPlanGroupBounds } from '../plan-groups';
import { projectTaskRow, setTaskDone } from '../task-domain';
import { RotateCcw, Pin, Trash2, ListChecks, GripVertical, Timer } from 'lucide-react';
import {
  difficultyLabels,
  taskDateLabel,
  changeSubtask,
  taskCompletedOnDay,
  formatDate,
  formatTaskMinutes,
  taskCompleted,
  now,
  type Task,
} from '../model';
import { businessDayStart, shiftDay, zoneClock } from '../timezone';
import { store, useStore } from '../store';
import { useSortDrag } from '../phone/useSortDrag';
import { TaskCheck } from './TaskCheck';
import '../phone/sort.css';

type Props = {
  task: Task;
  repeating: boolean;
  today: string;
  day?: string;
  planGroupId?: string | null;
  slotBounds?: ReturnType<typeof readPlanGroupBounds>;
  slotHistory?: boolean;
  index?: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onDelete: (task: Task) => void;
  onMove?: (source: string, target: string) => void;
  onTrack?: (id: string) => void;
};
export function TaskRow({
  task,
  repeating,
  today,
  day,
  planGroupId,
  slotBounds,
  slotHistory = false,
  index,
  selected,
  onSelect,
  onDelete,
  onMove,
  onTrack,
}: Props) {
  const { data } = useStore();
  const {
    historical,
    globalDone,
    parent,
    subtasks,
    live: allSubtasks,
  } = projectTaskRow(task, today, day, planGroupId, slotHistory);
  const sortable = !!onMove && !task.deletedAt && !globalDone;
  const sortId = planGroupId ? `${task.id}@${planGroupId}` : task.id;
  const drag = useSortDrag(sortId, 'task', onMove, !sortable);
  const list = data.lists.find((l) => l.id === task.listId);
  const scoped = !!day && planGroupId !== undefined;
  const completed = scoped
    ? subtasks.filter((row) => row.checked).length
    : allSubtasks.filter((row) => row.done).length;
  const boundary = data.settings.dayStartsAt ?? '00:00';
  const zone = data.settings.timeZone;
  const invalidSlot = planGroupId != null && slotBounds === undefined;
  const range =
    historical && !invalidSlot
      ? (slotBounds ?? {
          start: businessDayStart(day!, zone, boundary),
          end: businessDayStart(shiftDay(day!, 1), zone, boundary),
        })
      : null;
  const records = range
    ? data.timelog.records
        .filter((row) => row.taskId === task.id && !row.deletedAt)
        .map((row) => ({
          ...row,
          spans: row.spans
            .map((span) => ({
              start: Math.max(range.start, span.start),
              end: Math.min(range.end, span.end),
            }))
            .filter((span) => span.end > span.start),
        }))
        .filter((row) => row.spans.length)
    : [];
  const completionSlot = day === today ? planGroupId : undefined;
  function setCompletion(done: boolean | null, subtaskId?: string) {
    if (done === null) return;
    store.update((state) => ({
      ...state,
      tasks: state.tasks.map((latest) => {
        if (latest.id !== task.id || latest.deletedAt) return latest;
        if (subtaskId === undefined)
          return taskCompleted(latest) === done
            ? latest
            : setTaskDone(latest, done, now(), completionSlot);
        const subtask = latest.subtasks.find((row) => row.id === subtaskId && !row.deletedAt);
        return subtask && subtask.done !== done
          ? changeSubtask(latest, subtaskId, { done }, now(), completionSlot)
          : latest;
      }),
    }));
  }
  const slotFactText = (fact: boolean) => (fact ? '本时段曾完成' : '本时段曾取消完成');
  return (
    <article
      ref={drag.ref}
      className={`task-row ${selected ? 'selected' : ''} ${parent.checked ? 'done' : ''} difficulty-${task.difficulty} ${drag.dragging ? 'sort-source' : ''}`}
      data-testid="task-row"
      data-task-id={task.id}
      data-plan-group={planGroupId ?? undefined}
      data-sort-id={sortable ? sortId : undefined}
      data-sort-group={sortable ? 'task' : undefined}
      style={
        { '--task-color': list?.id === 'inbox' ? undefined : list?.color } as React.CSSProperties
      }
      onClickCapture={drag.onClickCapture}
    >
      <GripVertical size={14} className="drag-handle" aria-hidden />
      {task.deletedAt ? (
        <button
          className="icon-button"
          aria-label={`恢复 ${task.title}`}
          title="恢复任务"
          onClick={() => store.patchTask(task.id, { deletedAt: null })}
        >
          <RotateCcw size={17} />
        </button>
      ) : (
        <TaskCheck
          checked={parent.checked}
          repeating={repeating}
          label={`完成 ${task.title}`}
          ordinal={index}
          disabled={parent.nextDone === null}
          onChange={() => setCompletion(parent.nextDone)}
        />
      )}
      <div className="task-content">
        <button
          className="task-body"
          data-sort-handle
          aria-label={`编辑 ${task.title}`}
          onClick={() => onSelect(task.id)}
        >
          <span className="task-title">
            {task.pinned && <Pin size={12} className="inline-pin" />}
            {task.title}
          </span>
          {onTrack && task.notes && <span className="phone-task-preview">{task.notes}</span>}
          <span className="task-meta">
            <span className="list-meta">
              <i style={{ background: list?.color }} />
              {list?.id === 'inbox' ? '未分组' : list?.name}
            </span>
            <span>{taskDateLabel(task, formatDate)}</span>
            {parent.priorSlotFact !== null && <span>{slotFactText(parent.priorSlotFact)}</span>}
            {task.difficulty !== 'easy' && (
              <b className="difficulty-tier">{difficultyLabels[task.difficulty]}</b>
            )}
            {task.estimatedMinutes != null && (
              <span className="task-effort-meta">
                预计 {formatTaskMinutes(task.estimatedMinutes)}
              </span>
            )}
            {task.actualMinutes != null && (
              <span className="task-effort-meta">实际 {formatTaskMinutes(task.actualMinutes)}</span>
            )}
            {!!allSubtasks.length && (
              <span>
                <ListChecks size={12} />
                {completed}/{scoped ? subtasks.length : allSubtasks.length}
              </span>
            )}
            {task.tags.slice(0, 2).map((tag) => (
              <span className="tag-label" key={tag} style={{ color: data.tagColors.tasks[tag] }}>
                #{tag}
              </span>
            ))}
          </span>
        </button>
        {!!subtasks.length && (
          <ul className="task-subtasks" aria-label={`${task.title}的子任务`}>
            {subtasks.map(({ item, checked, nextDone, priorSlotFact }) => (
              <li className={`task-subtask ${checked ? 'subtask-done' : ''}`} key={item.id}>
                <TaskCheck
                  checked={checked}
                  disabled={nextDone === null}
                  label={`子任务 ${item.title}`}
                  onChange={() => setCompletion(nextDone, item.id)}
                />
                <span>
                  {item.title}
                  {priorSlotFact !== null && (
                    <small className="muted"> · {slotFactText(priorSlotFact)}</small>
                  )}
                  {day === today && item.done && !item.completedAt && !item.history.length && (
                    <small className="task-history-note">完成日期未知</small>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {historical && (
          <small className="task-history-note">
            {scoped
              ? subtasks.length
                ? `本时段完成 ${completed} 项`
                : parent.checked
                  ? '本时段完成'
                  : '本时段安排'
              : taskCompletedOnDay(task, day!)
                ? '当日完成'
                : '当日安排'}
            {!subtasks.length && !parent.checked ? ' · 无已知完成记录' : ''}
            {records.length ? ` · ${records.length} 条执行记录` : ''}
          </small>
        )}
        {records.map((record) => (
          <small className="task-history-note" key={record.id}>
            {record.spans
              .map((span) => `${zoneClock(span.start)}–${zoneClock(span.end)}`)
              .join('、')}{' '}
            ·{' '}
            {formatTaskMinutes(
              record.spans.reduce((sum, span) => sum + span.end - span.start, 0) / 60000,
            )}{' '}
            {record.note}
          </small>
        ))}
      </div>
      {onTrack && !task.deletedAt && !globalDone && (
        <button
          className="icon-button phone-task-track"
          aria-label={`计时 ${task.title}`}
          onClick={() => onTrack(task.id)}
        >
          <Timer size={17} />
        </button>
      )}
      {!task.deletedAt && (
        <button
          className={`icon-button row-action ${task.pinned ? 'is-pinned' : ''}`}
          title={task.pinned ? '取消置顶' : '置顶'}
          aria-label={task.pinned ? `取消置顶 ${task.title}` : `置顶 ${task.title}`}
          onClick={() => store.patchTask(task.id, { pinned: !task.pinned })}
        >
          <Pin size={15} />
        </button>
      )}
      {!task.deletedAt && (
        <button
          className="icon-button row-action danger-hover"
          title="删除任务"
          aria-label={`删除 ${task.title}`}
          onClick={() => onDelete(task)}
        >
          <Trash2 size={15} />
        </button>
      )}
      {task.deletedAt && (
        <span className="deleted-label">
          {new Date(task.deletedAt ?? now()).toLocaleDateString('zh-CN')}
        </span>
      )}
    </article>
  );
}
