import { ChevronDown, Plus, Repeat, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import {
  recurrenceDefinitionSchema,
  type EventTemplate,
  type RecurrenceDefinition,
} from '../event-model';
import { IconAction } from './IconAction';
import './RecurrenceEditor.css';

const frequencies = {
  'FREQ=DAILY': '每天',
  'FREQ=WEEKLY': '每周',
  'FREQ=WEEKLY;INTERVAL=2': '每两周',
  'FREQ=MONTHLY': '每月',
  'FREQ=YEARLY': '每年',
} as const;
type Frequency = keyof typeof frequencies;
type RepeatChoice = Frequency | 'custom' | 'cron' | '';
export type TaskRepeatMode = 'none' | 'rrule' | 'cron';

function simpleRule(rule: string | null | undefined) {
  if (!rule) return;
  const parts = rule
    .trim()
    .replace(/^RRULE:/i, '')
    .toUpperCase()
    .split(';');
  const limits = parts.filter((part) => /^(COUNT|UNTIL)=/.test(part));
  const frequency = parts
    .filter((part) => !limits.includes(part) && part !== 'INTERVAL=1')
    .sort()
    .join(';');
  if (Object.hasOwn(frequencies, frequency)) return { frequency: frequency as Frequency, limits };
}

function replaceFrequency(rule: string | null, frequency: Frequency) {
  return [frequency, ...(simpleRule(rule)?.limits ?? [])].join(';');
}

function summary(value: RecurrenceDefinition[]) {
  if (!value.length) return '不重复';
  if (value.length > 1) return `${value.length} 条重复规则`;
  const rule = value[0].rrule
    ?.trim()
    .replace(/^RRULE:/i, '')
    .toUpperCase();
  if (!rule) return '指定日期';
  const [frequency, count] = [
    rule.match(/(?:^|;)FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;|$)/)?.[1],
    rule.match(/(?:^|;)COUNT=(\d+)(?:;|$)/)?.[1],
  ];
  const interval = Number(rule.match(/(?:^|;)INTERVAL=(\d+)(?:;|$)/)?.[1] ?? 1);
  const unit = { DAILY: '天', WEEKLY: '周', MONTHLY: '月', YEARLY: '年' }[
    frequency as 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'
  ];
  if (!unit) return '自定义重复';
  const text =
    interval === 2 && frequency === 'WEEKLY'
      ? '每两周'
      : `每${interval === 1 ? '' : interval}${unit}`;
  if (count) return `${text} · 共 ${count} 次`;
  const until = rule.match(/(?:^|;)UNTIL=(\d{4})(\d{2})(\d{2})(?:;|T|$)/);
  return until ? `${text} · 至 ${until[1]}-${until[2]}-${until[3]}` : text;
}

function FrequencyControl({
  rule,
  onChange,
  allowNone = false,
  allowCron = false,
  cron = false,
  index = 0,
}: {
  rule?: RecurrenceDefinition;
  onChange: (value: RepeatChoice) => void;
  allowNone?: boolean;
  allowCron?: boolean;
  cron?: boolean;
  index?: number;
}) {
  const [custom, setCustom] = useState(false);
  const hint = useId();
  const simple = simpleRule(rule?.rrule);
  const complex = !!rule?.rrule && !simple;
  const selected = cron ? 'cron' : !rule ? '' : !custom && simple ? simple.frequency : 'custom';
  return (
    <label>
      重复频率
      <select
        aria-label={index ? `重复预设 ${index + 1}` : '重复频率'}
        aria-describedby={complex ? hint : undefined}
        value={selected}
        onChange={(event) => {
          const next = event.target.value as RepeatChoice;
          setCustom(next === 'custom');
          onChange(next);
        }}
      >
        {allowNone && <option value="">不重复</option>}
        {Object.entries(frequencies).map(([frequency, name]) => (
          <option key={frequency} value={frequency} disabled={complex}>
            {name}
          </option>
        ))}
        <option value="custom">{allowCron ? '自定义（RRULE）' : '自定义'}</option>
        {allowCron && <option value="cron">Cron</option>}
      </select>
      {complex && (
        <span id={hint} className="field-hint">
          此规则含自定义条件，请在高级设置中修改。
        </span>
      )}
    </label>
  );
}

function StartControl({
  rule,
  index,
  onChange,
}: {
  rule: RecurrenceDefinition;
  index: number;
  onChange: (value: string) => void;
}) {
  const timed = rule.dtstart.includes('T');
  return (
    <label>
      {timed ? '首次发生时间' : '开始日期'}
      <input
        aria-label={`首次发生 ${index + 1}`}
        type={timed ? 'datetime-local' : 'date'}
        value={rule.dtstart}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

const parseDates = (text: string) =>
  text
    .split(/[,，\n]/)
    .map((part) => part.trim())
    .filter(Boolean);

function DateList({
  label,
  values,
  index,
  invalid,
  placeholder,
  onChange,
}: {
  label: string;
  values: string[];
  index: number;
  invalid: boolean;
  placeholder: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState(values.join(', '));
  const hint = useId();
  const parsed = parseDates(draft);
  // Preserve punctuation and caret position while the form receives the parsed date values.
  const text =
    parsed.length === values.length && parsed.every((day, i) => day === values[i])
      ? draft
      : values.join(', ');
  return (
    <label>
      {label}
      <textarea
        aria-label={`${label} ${index + 1}`}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? hint : undefined}
        rows={1}
        value={text}
        placeholder={placeholder}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(parseDates(event.target.value));
        }}
      />
      {invalid && (
        <span id={hint} className="recurrence-field-error">
          {placeholder.includes('T') ? '请输入有效日期和时间。' : '请输入有效日期。'}
        </span>
      )}
    </label>
  );
}

function AdvancedFields({
  rule,
  index,
  eventTemplate,
  onChange,
}: {
  rule: RecurrenceDefinition;
  index: number;
  eventTemplate?: EventTemplate;
  onChange: (changes: Partial<RecurrenceDefinition>) => void;
}) {
  const validation = recurrenceDefinitionSchema.safeParse(rule);
  const invalid = (field: keyof RecurrenceDefinition) =>
    !validation.success && validation.error.issues.some((issue) => issue.path[0] === field);
  const invalidDates = (field: 'rdate' | 'exdate') =>
    invalid(field) || rule[field].some((day) => day.includes('T') !== rule.dtstart.includes('T'));
  const placeholder = rule.dtstart.includes('T') ? 'YYYY-MM-DDTHH:mm' : 'YYYY-MM-DD';
  return (
    <>
      <label>
        RRULE
        <input
          aria-label={`RRULE ${index + 1}`}
          aria-invalid={invalid('rrule') || undefined}
          value={rule.rrule ?? ''}
          onChange={(event) => onChange({ rrule: event.target.value || null })}
          placeholder="FREQ=WEEKLY;COUNT=8"
        />
        {invalid('rrule') && <span className="recurrence-field-error">请输入有效的重复规则。</span>}
      </label>
      <label>
        重复时区
        <input
          aria-label={`重复时区 ${index + 1}`}
          aria-invalid={invalid('timeZone') || undefined}
          value={rule.timeZone}
          onChange={(event) => onChange({ timeZone: event.target.value })}
        />
        {invalid('timeZone') && <span className="recurrence-field-error">请输入有效的时区。</span>}
      </label>
      <DateList
        label="额外日期"
        index={index}
        values={rule.rdate}
        invalid={invalidDates('rdate')}
        placeholder={placeholder}
        onChange={(rdate) => onChange({ rdate })}
      />
      <DateList
        label="排除日期"
        index={index}
        values={rule.exdate}
        invalid={invalidDates('exdate')}
        placeholder={placeholder}
        onChange={(exdate) => onChange({ exdate })}
      />
      {eventTemplate && (
        <label>
          此规则的时间段
          <input
            aria-label={`规则时间段 ${index + 1}`}
            value={(rule.eventTemplate ?? eventTemplate).periods
              .map((period) => period.join('–'))
              .join(', ')}
            onChange={(event) =>
              onChange({
                eventTemplate: {
                  ...(rule.eventTemplate ?? eventTemplate),
                  periods: event.target.value
                    .split(/[,，]/)
                    .map((part) => part.trim().split(/[–-]/) as [string, string]),
                },
              })
            }
          />
        </label>
      )}
    </>
  );
}

export function RecurrenceEditor({
  value,
  onChange,
  date,
  timeZone,
  eventTemplate,
  taskRepeat,
  disabled = false,
  children,
}: {
  value: RecurrenceDefinition[];
  onChange: (value: RecurrenceDefinition[]) => void;
  date: string;
  timeZone: string;
  eventTemplate?: EventTemplate;
  disabled?: boolean;
  taskRepeat?: {
    mode: TaskRepeatMode;
    onModeChange: (mode: TaskRepeatMode) => void;
    cron: string;
    onCronChange: (cron: string) => void;
  };
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const id = useId();
  const advancedId = `${id}-advanced`;
  const first = value[0];
  const showRrule = !taskRepeat || taskRepeat.mode === 'rrule';
  const newRule = (rrule: Frequency): RecurrenceDefinition => ({
    dtstart:
      eventTemplate && !eventTemplate.allDay ? `${date}T${eventTemplate.periods[0][0]}` : date,
    rrule,
    rdate: [],
    exdate: [],
    timeZone,
  });
  const patch = (index: number, changes: Partial<RecurrenceDefinition>) =>
    onChange(value.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  const setFrequency = (frequency: RepeatChoice) => {
    taskRepeat?.onModeChange(frequency === '' ? 'none' : frequency === 'cron' ? 'cron' : 'rrule');
    if (frequency === '' || frequency === 'cron') {
      setAdvanced(false);
      if (!taskRepeat) onChange([]);
    } else if (frequency === 'custom') {
      setAdvanced(true);
      if (!first) onChange([newRule('FREQ=WEEKLY')]);
    } else if (first) {
      patch(0, { rrule: replaceFrequency(first.rrule, frequency) });
    } else {
      onChange([newRule(frequency)]);
    }
  };

  return (
    <div className="recurrence-editor">
      <button
        type="button"
        className="recurrence-trigger"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Repeat size={20} aria-hidden strokeWidth={1.8} />
        <span>重复</span>
        <span className="recurrence-summary">
          {showRrule ? summary(value) : taskRepeat?.mode === 'cron' ? 'Cron' : '不重复'}
        </span>
        <ChevronDown size={20} aria-hidden />
      </button>
      <div id={id} className="recurrence-content" hidden={!open}>
        <div className="recurrence-basic">
          <FrequencyControl
            rule={showRrule ? first : undefined}
            onChange={setFrequency}
            allowNone
            allowCron={!!taskRepeat}
            cron={taskRepeat?.mode === 'cron'}
          />
          {showRrule && first && (
            <StartControl rule={first} index={0} onChange={(dtstart) => patch(0, { dtstart })} />
          )}
        </div>
        {taskRepeat?.mode === 'cron' && (
          <>
            <label>
              Cron 表达式
              <input
                className="text-input"
                aria-label="Cron 表达式"
                aria-describedby={`${id}-cron-hint`}
                value={taskRepeat.cron}
                onChange={(event) => taskRepeat.onCronChange(event.target.value)}
                placeholder="0 6 * * *"
                spellCheck={false}
                maxLength={120}
              />
              <span id={`${id}-cron-hint`} className="field-hint">
                分钟、小时、月日、月份、星期，按 {timeZone} 触发。
              </span>
            </label>
            {children}
          </>
        )}
        {showRrule && first && (
          <button
            type="button"
            className="recurrence-advanced-trigger"
            aria-controls={advancedId}
            aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}
          >
            高级设置
            <ChevronDown size={18} aria-hidden />
          </button>
        )}
        {showRrule && (
          <div id={advancedId} className="recurrence-advanced" hidden={!advanced}>
            {value.map((rule, index) => (
              <div className="recurrence-definition" key={index}>
                {value.length > 1 && (
                  <header>
                    <h3>规则 {index + 1}</h3>
                    <IconAction
                      label={`移除重复规则 ${index + 1}`}
                      disabled={disabled}
                      onClick={() => onChange(value.filter((_, i) => i !== index))}
                    >
                      <X aria-hidden />
                    </IconAction>
                  </header>
                )}
                {index > 0 && (
                  <div className="recurrence-basic">
                    <FrequencyControl
                      rule={rule}
                      index={index}
                      onChange={(frequency) => {
                        if (frequency && frequency !== 'custom' && frequency !== 'cron')
                          patch(index, { rrule: replaceFrequency(rule.rrule, frequency) });
                      }}
                    />
                    <StartControl
                      rule={rule}
                      index={index}
                      onChange={(dtstart) => patch(index, { dtstart })}
                    />
                  </div>
                )}
                <AdvancedFields
                  rule={rule}
                  index={index}
                  eventTemplate={eventTemplate}
                  onChange={(changes) => patch(index, changes)}
                />
              </div>
            ))}
            {children}
            {first && (
              <button
                type="button"
                className="m3-action"
                disabled={disabled}
                onClick={() =>
                  onChange([
                    ...value,
                    { ...newRule('FREQ=WEEKLY'), ...(eventTemplate ? { eventTemplate } : {}) },
                  ])
                }
              >
                <Plus aria-hidden />
                添加关联规则
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
