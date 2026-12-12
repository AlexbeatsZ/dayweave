import {
  finiteTaskDates,
  previewTaskSeries,
  saveTask,
  slotIds,
  slotValue,
  type TaskSaveCommand,
} from '../task-domain';
import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ChevronDown, Copy, Gauge, ListChecks, Plus, Timer, Trash2, X } from 'lucide-react';
import {
  difficultyLabels,
  formatTaskMinutes,
  newTask,
  recordedTaskMinutes,
  taskPrefix,
  copyTask,
  uid,
  maxSubtasks,
  type RepeatRule,
  type Task,
  type TaskDifficulty,
} from '../model';
import { store, useStore } from '../store';
import { Modal } from '../components/Modal';
import { IconAction } from '../components/IconAction';
import { PlanGroupModal } from '../components/PlanGroupModal';
import { TaskDatesEditor } from '../components/TaskDatesEditor';
import { configureRepeat } from '../task-repeat';
import { TaskCheck } from '../components/TaskCheck';
import { RecurrenceEditor, type TaskRepeatMode } from '../components/RecurrenceEditor';
import { SeriesConfirmationDialog, SeriesScope } from '../components/SeriesScope';
import { configureRecurrence, disableRecurrence, recurrenceConfiguration } from '../event-domain';
import { stable } from '../sync/document';
import { usePhone } from './usePhone';

function repeatConfiguration(rule?: RepeatRule) {
  if (!rule) return;
  const { occurrences: _occurrences, generatedThrough: _cursor, updatedAt: _at, ...config } = rule;
  return config;
}

function parseDateOffsets(text: string) {
  const parts = text.split(/[,，]/).map((part) => part.trim());
  if (parts.some((part) => !/^\d+$/.test(part) || Number(part) > 365))
    throw new Error('请输入日期偏移，各项须为 0–365 的整数，并用逗号分隔。');
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}

type SeriesPreview = ReturnType<typeof previewTaskSeries>;
type SeriesConfirmation = {
  command: Extract<TaskSaveCommand, { kind: 'edit' }>;
  preview: SeriesPreview;
  track: boolean;
  refreshed?: boolean;
};
const seriesLabels: Record<SeriesPreview['fields'][number], string> = {
  title: '标题',
  notes: '备注',
  listId: '清单',
  tags: '标签',
  difficulty: '难度',
  estimatedMinutes: '预计用时',
};
const affectsSeries = (preview: SeriesPreview) =>
  preview.additionalInstanceCount > 0 || preview.templateCount > 0;
const taskScopes = [
  { value: 'single', label: '仅本次' },
  { value: 'all', label: '整个系列' },
] as const;

export function TaskComposer({
  initialDate,
  listId,
  today,
  close,
  saved,
  task,
  onDelete,
  onTrack,
}: {
  initialDate: string;
  listId: string;
  today: string;
  close: () => void;
  saved: () => void;
  task?: Task;
  onDelete?: (task: Task) => Promise<void>;
  onTrack?: (id: string) => void;
}) {
  const phone = usePhone();
  const { data } = useStore();
  const [originalTask] = useState(task);
  const [title, setTitle] = useState(task?.title ?? ''),
    [notes, setNotes] = useState(task?.notes ?? '');
  const [dates, setDates] = useState<Task['dates']>(
    task?.dates ?? (initialDate ? { [initialDate]: null } : {}),
  );
  const [creatingGroup, setCreatingGroup] = useState<string>();
  const [list, setList] = useState(task?.listId ?? listId);
  const [ruleBaseline] = useState(() => {
    const prefix = task ? taskPrefix(task.id) : undefined;
    const repeat = data.repeatRules.find((row) => row.prefix === prefix);
    const recurrence = data.recurrences.find(
      (row) => row.prefix === prefix && row.target === 'task',
    );
    const mode: TaskRepeatMode = recurrence?.enabled ? 'rrule' : repeat?.enabled ? 'cron' : 'none';
    return {
      repeat,
      recurrence,
      mode,
      offsets: (mode === 'rrule' ? recurrence : mode === 'cron' ? repeat : undefined)?.dateOffsets,
    };
  });
  const [repeatMode, setRepeatMode] = useState(ruleBaseline.mode);
  const [cron, setCron] = useState(ruleBaseline.repeat?.cron ?? '');
  const [definitions, setDefinitions] = useState(ruleBaseline.recurrence?.definitions ?? []);
  const [dateOffsets, setDateOffsets] = useState(ruleBaseline.offsets?.join(', '));
  const finiteDates = finiteTaskDates({ dates });
  const [scope, setScope] = useState<'single' | 'all'>('single');
  const [confirmation, setConfirmation] = useState<SeriesConfirmation>();
  const prefix = task ? taskPrefix(task.id) : undefined;
  const hasSeries =
    !!task &&
    (data.tasks.some(
      (row) => row.id !== task.id && !row.deletedAt && taskPrefix(row.id) === prefix,
    ) ||
      data.repeatRules.some((row) => row.prefix === prefix) ||
      data.recurrences.some(
        (row) => row.prefix === prefix && row.target === 'task' && row.taskTemplate,
      ));
  const [subtasks, setSubtasks] = useState<Task['subtasks']>(task?.subtasks ?? []),
    [subtask, setSubtask] = useState('');
  const originalTagText = originalTask?.tags.join(', ') ?? '';
  const [tagText, setTagText] = useState(originalTagText);
  const [estimatedMinutes, setEstimatedMinutes] = useState(
    task?.estimatedMinutes?.toString() ?? '',
  );
  const [actualMinutes, setActualMinutes] = useState(task?.actualMinutes?.toString() ?? '');
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(task?.difficulty ?? 'easy');
  const recordedMinutes = task ? recordedTaskMinutes(data, task.id) : 0;
  const [pending, setPending] = useState<'save' | 'delete' | 'copy' | null>(null),
    [error, setError] = useState('');
  const copying = useRef(false);
  const busy = pending !== null;
  const newSubtask = () => ({
    id: uid(),
    title: subtask.trim(),
    done: false,
    completedAt: null,
    deletedAt: null,
    history: [],
  });
  function appendSubtask() {
    if (!subtask.trim() || subtasks.length >= maxSubtasks) return;
    setSubtasks([...subtasks, newSubtask()]);
    setSubtask('');
  }
  function changeRepeatMode(mode: TaskRepeatMode) {
    if (mode !== 'none' && dateOffsets === undefined) {
      const previous = mode === 'rrule' ? ruleBaseline.recurrence : ruleBaseline.repeat;
      const offsets =
        previous?.dateOffsets ??
        (finiteDates.length
          ? finiteDates.map((day) => (Date.parse(day) - Date.parse(finiteDates[0])) / 86400000)
          : [0]);
      setDateOffsets(offsets.join(', '));
    }
    setRepeatMode(mode);
  }
  async function submit(event?: FormEvent, track = false) {
    event?.preventDefault();
    if (!title.trim() || busy || confirmation) return;
    setError('');
    try {
      if (subtask.trim() && subtasks.length >= maxSubtasks)
        throw new Error(`每个任务最多可保存 ${maxSubtasks} 个子任务。`);
      const titleChanged = title !== originalTask?.title;
      const titleTags = titleChanged
        ? [...title.matchAll(/(?:^|\s)#([^\s#]+)/g)]
            .map((match) => match[1])
            .filter((tag) => tag.length <= 40)
        : [];
      const tagsChanged = !originalTask || tagText !== originalTagText;
      const tags =
        !tagsChanged && originalTask
          ? originalTask.tags
          : tagText
              .split(/[,，]/)
              .map((tag) => tag.trim().replace(/^#+/, '').trim())
              .filter(Boolean);
      const patch = {
        title: titleChanged ? title.replace(/(?:^|\s)#[^\s#]+/g, '').trim() || title.trim() : title,
        dates,
        listId: list,
        notes,
        estimatedMinutes: estimatedMinutes.trim() === '' ? null : Number(estimatedMinutes),
        actualMinutes: actualMinutes.trim() === '' ? null : Number(actualMinutes),
        difficulty,
        tags:
          titleTags.length || tagsChanged
            ? [...new Set([...titleTags, ...tags])].slice(0, 30)
            : tags,
        subtasks: [
          ...subtasks.map(({ id, title, done, deletedAt }) => ({ id, title, done, deletedAt })),
          ...(subtask.trim() ? [newSubtask()] : []),
        ],
      };
      const command: TaskSaveCommand = originalTask
        ? {
            kind: 'edit',
            id: originalTask.id,
            patch,
            expectedTask: originalTask,
            scope: hasSeries && scope === 'all' ? { kind: 'all', confirmed: true } : undefined,
          }
        : { kind: 'create', task: newTask(patch.title, patch) };
      if (command.kind === 'edit' && command.scope) {
        const preview = previewTaskSeries(store.get(), command.id, command.patch);
        if (affectsSeries(preview)) {
          setConfirmation({ command, preview, track });
          return;
        }
        // A new series member appearing before a later save must receive a fresh preview.
        return await persist(command, track, preview);
      }
      await persist(command, track);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  async function persist(command: TaskSaveCommand, track: boolean, preview?: SeriesPreview) {
    setPending('save');
    setError('');
    let changedPreview: SeriesPreview | undefined;
    try {
      const offsets =
        repeatMode === 'none'
          ? undefined
          : dateOffsets === ruleBaseline.offsets?.join(', ')
            ? ruleBaseline.offsets
            : parseDateOffsets(dateOffsets ?? '0');
      const cronExpression = cron.trim();
      const repeatChanged =
        repeatMode !== ruleBaseline.mode ||
        stable(offsets) !== stable(ruleBaseline.offsets) ||
        (repeatMode === 'rrule' &&
          stable(definitions) !== stable(ruleBaseline.recurrence?.definitions)) ||
        (repeatMode === 'cron' && cronExpression !== ruleBaseline.repeat?.cron);
      if (repeatMode === 'cron' && !cronExpression) throw new Error('请输入五字段 Cron。');
      await store.transact((state) => {
        const next = saveTask(state, command);
        if (preview && command.kind === 'edit') {
          const currentPreview = previewTaskSeries(state, command.id, command.patch);
          if (stable(currentPreview) !== stable(preview)) {
            changedPreview = currentPreview;
            throw new Error('修改范围已更新');
          }
        }
        if (!repeatChanged) return next;

        const entity =
          command.kind === 'create'
            ? command.task
            : next.tasks.find((row) => row.id === command.id)!;
        const prefix = taskPrefix(entity.id);
        const currentRecurrence = state.recurrences.find(
          (row) => row.prefix === prefix && row.target === 'task',
        );
        const currentRepeat = state.repeatRules.find((row) => row.prefix === prefix);
        if (
          stable(recurrenceConfiguration(currentRecurrence)) !==
            stable(recurrenceConfiguration(ruleBaseline.recurrence)) ||
          stable(repeatConfiguration(currentRepeat)) !==
            stable(repeatConfiguration(ruleBaseline.repeat))
        )
          throw new Error('重复规则已在其他位置修改，请重新打开后编辑。');

        if (repeatMode === 'rrule')
          return configureRecurrence(next, entity, 'task', definitions, true, offsets);
        if (repeatMode === 'cron') return configureRepeat(next, entity, cronExpression, offsets);
        const disabled = currentRecurrence ? disableRecurrence(next, entity.id, 'task') : next;
        return currentRepeat ? configureRepeat(disabled, entity, null) : disabled;
      });
      setConfirmation(undefined);
      saved();
      if (track && command.kind === 'edit') onTrack?.(command.id);
    } catch (cause) {
      if (changedPreview && command.kind === 'edit') {
        setConfirmation({ command, preview: changedPreview, track, refreshed: true });
      } else {
        setConfirmation(undefined);
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setPending(null);
    }
  }
  async function remove() {
    if (!task || !onDelete || busy) return;
    setPending('delete');
    setError('');
    try {
      await onDelete(task);
    } catch (error) {
      setError(`删除失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPending(null);
    }
  }
  return (
    <Modal
      title={task ? '编辑任务' : '新建任务'}
      close={() => {
        if (pending !== 'delete') close();
      }}
      sheet={phone}
      className="task-composer-dialog"
      closeLabel={task ? '关闭编辑任务' : '关闭新建任务'}
      closeDisabled={pending === 'delete'}
    >
      <form className="phone-task-form" onSubmit={(event) => void submit(event)}>
        <div className="task-composer-body">
          <input
            className="phone-task-title composer-title-input"
            aria-label={task ? '任务标题' : '新任务标题'}
            placeholder="准备做什么？"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={500}
            required
          />
          <textarea
            className="phone-task-notes"
            aria-label={task ? '任务备注' : '新任务描述'}
            placeholder="添加备注"
            rows={2}
            maxLength={50000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="list-chips" role="group" aria-label="选择清单">
            {data.lists.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={list === item.id}
                onClick={() => setList(item.id)}
              >
                <i style={{ background: item.color }} />
                {item.id === 'inbox' ? '未分组' : item.name}
              </button>
            ))}
          </div>
          <TaskDatesEditor
            dates={dates}
            onChange={setDates}
            today={today}
            onCreateGroup={setCreatingGroup}
          />
          <div
            className="phone-subtasks"
            style={
              {
                '--task-color':
                  list === 'inbox' ? undefined : data.lists.find((item) => item.id === list)?.color,
              } as CSSProperties
            }
          >
            {subtasks
              .filter((item) => !item.deletedAt)
              .map((item) => (
                <div key={item.id} className={`task-subtask ${item.done ? 'subtask-done' : ''}`}>
                  <TaskCheck
                    label={`子任务 ${item.title}`}
                    checked={item.done}
                    onChange={() =>
                      setSubtasks(
                        subtasks.map((row) =>
                          row.id === item.id ? { ...row, done: !row.done } : row,
                        ),
                      )
                    }
                  />
                  <span>{item.title}</span>
                  <IconAction
                    label={`移除子任务 ${item.title}`}
                    disabled={busy}
                    onClick={() =>
                      setSubtasks(
                        subtasks.map((row) =>
                          row.id === item.id
                            ? { ...row, deletedAt: new Date().toISOString() }
                            : row,
                        ),
                      )
                    }
                  >
                    <X aria-hidden />
                  </IconAction>
                </div>
              ))}
            <div>
              <ListChecks size={18} />
              <input
                className="subtask-entry-input"
                aria-label={task ? '添加子任务' : '新任务子任务'}
                placeholder="添加子任务"
                maxLength={500}
                value={subtask}
                onChange={(e) => setSubtask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    appendSubtask();
                  }
                }}
              />
              <IconAction
                label="加入子任务"
                disabled={busy || !subtask.trim() || subtasks.length >= maxSubtasks}
                onClick={appendSubtask}
              >
                <Plus aria-hidden />
              </IconAction>
            </div>
            {subtasks.length >= maxSubtasks && (
              <p className="field-hint">已达到 {maxSubtasks} 个子任务上限。</p>
            )}
          </div>
          {Object.keys(data.tagColors.tasks).length > 0 && (
            <div className="phone-tag-chips">
              {Object.keys(data.tagColors.tasks).map((tag) => (
                <button
                  type="button"
                  key={tag}
                  style={{ color: data.tagColors.tasks[tag] }}
                  onClick={() =>
                    setTagText(
                      [
                        ...new Set([
                          ...tagText
                            .split(/[,，]/)
                            .map((item) => item.trim())
                            .filter(Boolean),
                          tag,
                        ]),
                      ].join(', '),
                    )
                  }
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
          <label className="form-label">
            相关标签
            <input
              className="text-input"
              aria-label="任务标签"
              value={tagText}
              onChange={(event) => setTagText(event.target.value)}
              placeholder="用逗号分隔"
            />
          </label>
          <div className="task-composer-settings">
            <label className="task-composer-difficulty">
              <Gauge size={20} aria-hidden />
              <span>任务难度</span>
              <span className="task-composer-setting-value" aria-hidden>
                {difficultyLabels[difficulty]}
              </span>
              <ChevronDown size={20} aria-hidden />
              <select
                aria-label="任务难度"
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as TaskDifficulty)}
              >
                {Object.entries(difficultyLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <RecurrenceEditor
              value={definitions}
              onChange={setDefinitions}
              disabled={busy}
              date={finiteDates[0] ?? today}
              timeZone={data.settings.timeZone}
              taskRepeat={{
                mode: repeatMode,
                onModeChange: changeRepeatMode,
                cron,
                onCronChange: setCron,
              }}
            >
              <label className="form-label">
                日期偏移
                <input
                  className="text-input"
                  aria-label="日期偏移"
                  value={dateOffsets ?? '0'}
                  onChange={(event) => setDateOffsets(event.target.value)}
                />
                <span className="field-hint">用逗号分隔。0 为发生所属的业务日，1 为次日。</span>
              </label>
            </RecurrenceEditor>
          </div>
          <div className="task-effort-fields">
            <label className="form-label">
              预计用时
              <span className="task-effort-input">
                <input
                  className="text-input"
                  type="number"
                  aria-label="预计用时"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={estimatedMinutes}
                  onChange={(event) => setEstimatedMinutes(event.target.value)}
                />
                <span>分钟</span>
              </span>
            </label>
            <label className="form-label">
              实际用时
              <span className="task-effort-input">
                <input
                  className="text-input"
                  type="number"
                  aria-label="实际用时"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={actualMinutes}
                  onChange={(event) => setActualMinutes(event.target.value)}
                />
                <span>分钟</span>
              </span>
            </label>
          </div>
          {actualMinutes.trim() === '' && recordedMinutes > 0 && (
            <p className="task-effort-reference">
              关联记录累计 {formatTaskMinutes(recordedMinutes)}
            </p>
          )}
          {hasSeries && <SeriesScope value={scope} onChange={setScope} options={taskScopes} />}
          {task && (
            <button
              type="button"
              className="m3-action task-composer-copy"
              disabled={busy}
              onClick={async () => {
                if (copying.current || busy) return;
                copying.current = true;
                setPending('copy');
                setError('');
                try {
                  const copy = copyTask(task);
                  await store.transact((state) => saveTask(state, { kind: 'create', task: copy }));
                  saved();
                } catch (error) {
                  setError(error instanceof Error ? error.message : String(error));
                } finally {
                  copying.current = false;
                  setPending(null);
                }
              }}
            >
              <Copy aria-hidden />
              复制任务
            </button>
          )}
        </div>
        <footer className="composer-footer">
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {task && (
            <>
              <IconAction label="删除当前任务" destructive disabled={busy} onClick={remove}>
                <Trash2 aria-hidden />
              </IconAction>
              <button
                type="button"
                className="m3-action"
                aria-label="开始记录时间"
                disabled={busy || !title.trim()}
                onClick={() => void submit(undefined, true)}
              >
                <Timer aria-hidden />
                开始记录
              </button>
            </>
          )}
          <button
            type="submit"
            className="m3-action m3-action-filled"
            disabled={busy || !title.trim()}
          >
            {pending === 'save' ? '正在保存…' : task ? '保存任务' : '添加任务'}
          </button>
        </footer>
      </form>
      {confirmation && (
        <SeriesConfirmationDialog
          title="更新整个系列？"
          busy={busy}
          cancel={() => setConfirmation(undefined)}
          accept={() =>
            void persist(confirmation.command, confirmation.track, confirmation.preview)
          }
          action={affectsSeries(confirmation.preview) ? '确认更新' : '保存本次'}
        >
          {confirmation.refreshed && <p role="status">影响范围已更新，请重新确认。</p>}
          {affectsSeries(confirmation.preview) ? (
            <>
              <p>
                将「{confirmation.preview.fields.map((field) => seriesLabels[field]).join('、')}」
                {confirmation.preview.additionalInstanceCount > 0 &&
                  `应用到另外 ${confirmation.preview.additionalInstanceCount} 个任务`}
                {confirmation.preview.templateCount > 0 &&
                  (confirmation.preview.additionalInstanceCount > 0
                    ? '，并保存到重复设置'
                    : '保存到重复设置')}
                。
              </p>
              <p>其余属性保持不变。</p>
            </>
          ) : (
            <p>当前更改只影响本次任务。</p>
          )}
        </SeriesConfirmationDialog>
      )}
      {creatingGroup && (
        <PlanGroupModal
          date={creatingGroup}
          onClose={() => setCreatingGroup(undefined)}
          onSaved={(_message, group) => {
            if (group)
              setDates((dates) => ({
                ...dates,
                [creatingGroup]: slotValue([...slotIds(dates[creatingGroup]), group.id]),
              }));
          }}
        />
      )}
    </Modal>
  );
}
