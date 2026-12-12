import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Modal } from './Modal';
import { IconAction } from './IconAction';
import { RecurrenceEditor } from './RecurrenceEditor';
import { SeriesConfirmationDialog, SeriesScope } from './SeriesScope';
import { ColorPicker } from './ColorPicker';
import { usePhone } from '../phone/usePhone';
import { store, useStore } from '../store';
import {
  calendarEventSchema,
  eventTemplateSchema,
  eventTypes,
  type CalendarEvent,
} from '../event-model';
import {
  newEvent,
  saveEvent,
  deleteEvent,
  configureRecurrence,
  disableRecurrence,
  recurrenceConfiguration,
} from '../event-domain';
import { taskPrefix } from '../task-domain';
import type { AppState } from '../model';
import { stable } from '../sync/document';
import { zoneDateKey } from '../timezone';

const eventScopes = [
  { value: 'single', label: '仅本次' },
  { value: 'future', label: '后续模板' },
  { value: 'all', label: '整个系列' },
] as const;
const scopeDescriptions = {
  single: '仅修改本次日程。',
  future: '修改本次日程和以后生成日程的模板。',
  all: '修改本次日程、关联日程和后续生成模板。',
};
function eventRule(state: AppState, id: string) {
  return state.recurrences.find((row) => row.prefix === taskPrefix(id) && row.target === 'event');
}
function seriesImpact(state: AppState, id: string) {
  const related = state.calendarEvents.filter(
    (row) => row.id !== id && !row.deletedAt && taskPrefix(row.id) === taskPrefix(id),
  );
  const rule = eventRule(state, id);
  return {
    count: related.length,
    hasRule: !!rule,
    enabled: !!rule?.enabled,
    fingerprint: stable([
      related.slice().sort((a, b) => a.id.localeCompare(b.id)),
      recurrenceConfiguration(rule),
    ]),
  };
}
type EventConfirmation = {
  action: 'save' | 'delete';
  impact: ReturnType<typeof seriesImpact>;
  refreshed?: boolean;
};

export function EventComposer({
  event,
  date,
  close,
}: {
  event?: CalendarEvent;
  date: string;
  close: () => void;
}) {
  const { data } = useStore();
  const phone = usePhone();
  const [originalEvent] = useState(event);
  const [draft, setDraft] = useState(
    () =>
      event ?? {
        ...newEvent({ title: '新日程', date, timeZone: data.schedule.timeZone }),
        title: '',
      },
  );
  const [ruleBaseline] = useState(() => event && eventRule(data, event.id));
  const initialDefinitions = ruleBaseline?.enabled ? ruleBaseline.definitions : [];
  const [definitions, setDefinitions] = useState(initialDefinitions);
  const [scope, setScope] = useState<'single' | 'future' | 'all'>('single');
  const [confirmation, setConfirmation] = useState<EventConfirmation>();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const patch = (changes: Partial<CalendarEvent>) =>
    setDraft({ ...draft, ...changes, ...('periods' in changes ? { precision: undefined } : {}) });
  const prefix = originalEvent && taskPrefix(originalEvent.id);
  const repeated =
    !!originalEvent &&
    (eventRule(data, originalEvent.id) ||
      data.calendarEvents.some(
        (row) => row.id !== originalEvent.id && !row.deletedAt && taskPrefix(row.id) === prefix,
      ));
  function verifyEvent(state: AppState, action: '编辑' | '删除') {
    if (!originalEvent) return;
    const latest = state.calendarEvents.find((row) => row.id === originalEvent.id);
    if (!latest || latest.deletedAt || stable(latest) !== stable(originalEvent))
      throw new Error(`日程已在其他位置修改，请重新打开后${action}`);
  }
  function updatedImpact(state: AppState, approval?: EventConfirmation) {
    if (!originalEvent || !approval) return;
    const latest = seriesImpact(state, originalEvent.id);
    if (latest.fingerprint !== approval.impact.fingerprint) return latest;
  }
  async function save(input: FormEvent) {
    input.preventDefault();
    if (busy || confirmation) return;
    if (originalEvent && scope === 'all' && repeated) {
      setError('');
      setConfirmation({ action: 'save', impact: seriesImpact(store.get(), originalEvent.id) });
      return;
    }
    await persist();
  }
  async function persist(approval?: EventConfirmation) {
    setBusy(true);
    setError('');
    let refreshed: ReturnType<typeof seriesImpact> | undefined;
    try {
      const parsed = calendarEventSchema.parse({
        ...draft,
        periods: [...draft.periods].sort((a, b) => a[0].localeCompare(b[0])),
      });
      const ruleChanged = stable(definitions) !== stable(initialDefinitions);
      if (
        originalEvent &&
        scope !== 'single' &&
        ruleChanged &&
        stable(originalEvent.periods) !== stable(parsed.periods) &&
        definitions.some(
          (definition, index) =>
            stable(definition.eventTemplate?.periods) !==
            stable(initialDefinitions[index]?.eventTemplate?.periods),
        )
      )
        throw new Error('请分别保存系列时间段和单条重复规则的时间段。');
      await store.transact((state) => {
        verifyEvent(state, '编辑');
        refreshed = updatedImpact(state, approval);
        if (refreshed) throw new Error('影响范围已更新');
        const current = ruleChanged ? eventRule(state, parsed.id) : undefined;
        if (
          ruleChanged &&
          stable(recurrenceConfiguration(current)) !== stable(recurrenceConfiguration(ruleBaseline))
        )
          throw new Error('系列规则已在其他位置修改，请重新打开');
        if (originalEvent && ruleChanged && definitions.length) {
          const configured = configureRecurrence(state, parsed, 'event', definitions);
          return saveEvent(
            configured,
            parsed,
            originalEvent.updatedAt,
            repeated ? scope : 'single',
          );
        }
        const next = saveEvent(
          state,
          parsed,
          originalEvent?.updatedAt,
          repeated ? scope : 'single',
        );
        if (!ruleChanged) return next;
        return definitions.length
          ? configureRecurrence(next, parsed, 'event', definitions)
          : disableRecurrence(next, parsed.id, 'event');
      });
      close();
    } catch (cause) {
      if (refreshed && approval)
        setConfirmation({ ...approval, impact: refreshed, refreshed: true });
      else {
        setConfirmation(undefined);
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setBusy(false);
    }
  }
  async function remove(approval?: EventConfirmation) {
    if (!originalEvent || busy) return;
    if (scope === 'all' && repeated && !approval) {
      setError('');
      setConfirmation({ action: 'delete', impact: seriesImpact(store.get(), originalEvent.id) });
      return;
    }
    setBusy(true);
    setError('');
    let refreshed: ReturnType<typeof seriesImpact> | undefined;
    try {
      await store.transact((state) => {
        verifyEvent(state, '删除');
        refreshed = updatedImpact(state, approval);
        if (refreshed) throw new Error('影响范围已更新');
        return deleteEvent(state, originalEvent.id, !!approval, originalEvent.updatedAt);
      });
      close();
    } catch (cause) {
      if (refreshed && approval)
        setConfirmation({ ...approval, impact: refreshed, refreshed: true });
      else {
        setConfirmation(undefined);
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={event ? '编辑日程' : '新建日程'}
      close={() => !busy && close()}
      sheet={phone}
      className="event-composer-dialog"
      closeLabel={event ? '关闭编辑日程' : '关闭新建日程'}
      closeDisabled={busy}
    >
      <form className="event-form" onSubmit={(input) => void save(input)}>
        <div className="event-composer-body">
          <label>
            标题
            <input
              className="composer-title-input"
              aria-label="日程标题"
              autoFocus
              required
              maxLength={500}
              value={draft.title}
              onChange={(input) => patch({ title: input.target.value })}
            />
          </label>
          <div className="event-form-pair">
            <label>
              类型
              <select
                aria-label="日程类型"
                value={draft.type}
                onChange={(input) => patch({ type: input.target.value as CalendarEvent['type'] })}
              >
                {Object.entries(eventTypes).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              日期
              <input
                aria-label="日程日期"
                type="date"
                required
                value={draft.date}
                onChange={(input) => patch({ date: input.target.value })}
              />
            </label>
          </div>
          <label className="event-checkbox">
            <input
              className="m3-switch"
              type="checkbox"
              checked={draft.allDay}
              onChange={(input) =>
                patch({
                  allDay: input.target.checked,
                  periods: input.target.checked ? [] : [['09:00', '10:00']],
                })
              }
            />
            全天
          </label>
          <label>
            持续天数
            <input
              aria-label="持续天数"
              type="number"
              min={1}
              max={366}
              value={draft.durationDays}
              onChange={(input) => patch({ durationDays: Number(input.target.value) })}
            />
          </label>
          {!draft.allDay && (
            <fieldset className="event-periods">
              <legend>时间段</legend>
              {draft.periods.map(([start, end], index) => (
                <div className="event-period" key={index}>
                  <input
                    aria-label={`开始时间 ${index + 1}`}
                    type="time"
                    required
                    value={start}
                    onChange={(input) =>
                      patch({
                        periods: draft.periods.map((period, i) =>
                          i === index ? [input.target.value, end] : period,
                        ),
                      })
                    }
                  />
                  <span>–</span>
                  <input
                    aria-label={`结束时间 ${index + 1}`}
                    type="time"
                    required
                    value={end}
                    onChange={(input) =>
                      patch({
                        periods: draft.periods.map((period, i) =>
                          i === index ? [start, input.target.value] : period,
                        ),
                      })
                    }
                  />
                  {draft.periods.length > 1 && (
                    <IconAction
                      label={`移除时间段 ${index + 1}`}
                      disabled={busy}
                      onClick={() =>
                        patch({ periods: draft.periods.filter((_, i) => i !== index) })
                      }
                    >
                      <X aria-hidden />
                    </IconAction>
                  )}
                </div>
              ))}
              <button
                type="button"
                className="m3-action"
                disabled={busy}
                onClick={() => patch({ periods: [...draft.periods, ['10:00', '10:45']] })}
              >
                <Plus aria-hidden />
                添加时间段
              </button>
            </fieldset>
          )}
          <label>
            地点
            <input
              aria-label="日程地点"
              maxLength={500}
              value={draft.location}
              onChange={(input) => patch({ location: input.target.value })}
            />
          </label>
          <label>
            教师 / 主持人
            <input
              value={draft.teacher}
              maxLength={300}
              onChange={(input) => patch({ teacher: input.target.value })}
            />
          </label>
          <label>
            时区
            <input
              aria-label="日程时区"
              required
              value={draft.timeZone}
              onChange={(input) => patch({ timeZone: input.target.value })}
            />
          </label>
          <label>
            备注
            <textarea
              aria-label="日程备注"
              value={draft.notes}
              onChange={(input) => patch({ notes: input.target.value })}
            />
          </label>
          <ColorPicker
            label="顶部标记颜色"
            value={draft.color}
            onChange={(color) => patch({ color })}
          />
          <RecurrenceEditor
            value={definitions}
            onChange={setDefinitions}
            disabled={busy}
            date={draft.date || zoneDateKey()}
            timeZone={draft.timeZone}
            eventTemplate={
              ruleBaseline?.eventTemplate ?? eventTemplateSchema.strip().safeParse(draft).data
            }
          />
          {repeated && (
            <SeriesScope
              value={scope}
              onChange={setScope}
              options={eventScopes}
              description={scopeDescriptions[scope]}
            />
          )}
        </div>
        <footer className="composer-footer">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {event && (
            <IconAction
              label={scope === 'all' && repeated ? '删除关联系列' : '删除本次'}
              destructive
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 aria-hidden />
            </IconAction>
          )}
          <button type="button" className="m3-action" disabled={busy} onClick={close}>
            取消
          </button>
          <button type="submit" className="m3-action m3-action-filled" disabled={busy}>
            保存
          </button>
        </footer>
      </form>
      {confirmation && (
        <SeriesConfirmationDialog
          title={confirmation.action === 'delete' ? '删除整个日程系列？' : '更新整个日程系列？'}
          busy={busy}
          cancel={() => setConfirmation(undefined)}
          accept={() =>
            confirmation.action === 'delete'
              ? void remove(confirmation)
              : void persist(confirmation)
          }
          action={confirmation.action === 'delete' ? '删除整个系列' : '更新整个系列'}
          destructive={confirmation.action === 'delete'}
        >
          {confirmation.refreshed && <p role="status">影响范围已更新，请重新确认。</p>}
          {confirmation.action === 'delete' ? (
            <p>
              将删除 {confirmation.impact.count + 1} 个日程。
              {confirmation.impact.enabled && '后续日程将停止生成。'}
            </p>
          ) : (
            <p>
              将更新本次日程
              {confirmation.impact.count > 0 && `和另外 ${confirmation.impact.count} 个日程`}
              {confirmation.impact.hasRule && '，并保存到重复设置'}。对应的原有内容会被替换。
            </p>
          )}
        </SeriesConfirmationDialog>
      )}
    </Modal>
  );
}
