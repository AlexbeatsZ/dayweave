import { useEffect, useState } from 'react';
import { CalendarDays, Copy, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { store, useStore } from '../store';
import {
  eventTypes,
  feedLink,
  legacyFeedName,
  type CalendarFeed,
  type EventType,
} from '../event-model';
import { Modal } from './Modal';

const newToken = () => (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '');

/** Read-only ICS feeds that Google, Outlook and Apple calendars subscribe to. */
export function CalendarFeedSettings() {
  const feeds = useStore().data.settings.calendarFeeds ?? [];
  const [fallbackBase, setFallbackBase] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void window.clearlist?.sync
      ?.status()
      .then((status) => {
        const addresses = [...(status.endpoints ?? []), ...(status.addresses ?? [])];
        setFallbackBase(addresses.find((address) => address.startsWith('https:')) ?? '');
      })
      .catch(() => undefined);
  }, []);
  const save = async (change: (rows: CalendarFeed[]) => CalendarFeed[]) => {
    setError('');
    try {
      await store.transact((state) => {
        const rows = change(state.settings.calendarFeeds ?? []);
        const { calendarFeeds: _previous, ...settings } = state.settings;
        return {
          ...state,
          settings: rows.length ? { ...settings, calendarFeeds: rows } : settings,
        };
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const patch = (id: string, value: Partial<CalendarFeed>) =>
    save((rows) => rows.map((row) => (row.id === id ? { ...row, ...value } : row)));
  return (
    <section className="settings-section calendar-feeds">
      <h3>日历订阅</h3>
      {feeds.map((feed) => (
        <FeedRow
          key={feed.id}
          feed={feed}
          fallbackBase={fallbackBase}
          patch={(value) => patch(feed.id, value)}
          remove={() => save((rows) => rows.filter((row) => row.id !== feed.id))}
          onError={setError}
        />
      ))}
      <button
        type="button"
        className="m3-action"
        onClick={() =>
          void save((rows) => [
            ...rows,
            {
              id: crypto.randomUUID(),
              name: rows.length ? `日历订阅 ${rows.length + 1}` : legacyFeedName,
              enabled: true,
              token: newToken(),
              types: [],
              ...(fallbackBase ? { baseUrl: fallbackBase.replace(/\/$/, '') } : {}),
            },
          ])
        }
      >
        <Plus aria-hidden="true" /> 新建订阅
      </button>
      <p className="field-hint">复制链接后，可在 Google、Apple 或 Outlook 日历中通过网址订阅。</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function FeedRow({
  feed,
  fallbackBase,
  patch,
  remove,
  onError,
}: {
  feed: CalendarFeed;
  fallbackBase: string;
  patch: (value: Partial<CalendarFeed>) => Promise<void>;
  remove: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(feed.name);
  const [base, setBase] = useState(feed.baseUrl ?? fallbackBase);
  const [copied, setCopied] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'reset' | 'delete' | null>(null);
  useEffect(() => setName(feed.name), [feed.name]);
  useEffect(() => setBase(feed.baseUrl ?? fallbackBase), [feed.baseUrl, fallbackBase]);
  const link = base ? feedLink(feed, base) : '';
  const content = feed.content ?? 'events';
  const toggleType = (type: EventType) =>
    patch({
      types: feed.types.includes(type)
        ? feed.types.filter((value) => value !== type)
        : [...feed.types, type],
    });
  return (
    <div className={`calendar-feed ${feed.enabled ? '' : 'disabled'}`}>
      <div className="calendar-feed-head">
        <CalendarDays size={17} aria-hidden="true" />
        <input
          aria-label="订阅名称"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== feed.name) void patch({ name: name.trim() });
            else setName(feed.name);
          }}
        />
        <label className="calendar-feed-switch">
          <span>启用</span>
          <input
            type="checkbox"
            role="switch"
            className="m3-switch"
            aria-label={`启用 ${feed.name}`}
            checked={feed.enabled}
            onChange={(event) => void patch({ enabled: event.target.checked })}
          />
        </label>
      </div>
      <label className="calendar-feed-field">
        订阅内容
        <select
          aria-label="订阅内容"
          value={content}
          onChange={(event) =>
            void patch({ content: event.target.value as 'events' | 'reference' | 'combined' })
          }
        >
          <option value="events">实际日程</option>
          <option value="reference">学习休息参考</option>
          <option value="combined">实际日程与参考时段</option>
        </select>
      </label>
      {content !== 'reference' && (
        <div className="calendar-feed-types" role="group" aria-label="包含的日程类型">
          <button
            type="button"
            aria-pressed={!feed.types.length}
            onClick={() => void patch({ types: [] })}
          >
            全部
          </button>
          {(Object.keys(eventTypes) as EventType[]).map((type) => (
            <button
              type="button"
              key={type}
              aria-pressed={feed.types.includes(type)}
              onClick={() => void toggleType(type)}
            >
              {eventTypes[type]}
            </button>
          ))}
        </div>
      )}
      <label className="calendar-feed-field">
        同步中心地址
        <input
          aria-label="中心地址"
          value={base}
          placeholder="https://sync.example.com"
          onChange={(event) => setBase(event.target.value.trim())}
          onBlur={() => {
            const value = base.replace(/\/$/, '');
            if (value && value !== feed.baseUrl) void patch({ baseUrl: value });
          }}
        />
      </label>
      <div className="calendar-feed-field">
        <span>订阅链接</span>
        <div className="calendar-feed-link">
          <input
            aria-label="订阅链接"
            value={link}
            readOnly
            placeholder="填写中心地址后生成链接"
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            className="m3-action calendar-feed-copy"
            disabled={!link || !feed.enabled}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                onError('复制失败，请手动选中链接复制');
              }
            }}
          >
            <Copy aria-hidden="true" /> {copied ? '已复制' : '复制'}
          </button>
        </div>
      </div>
      <div className="calendar-feed-actions">
        <button type="button" className="m3-action" onClick={() => setConfirmAction('reset')}>
          <RefreshCw aria-hidden="true" /> 重置链接
        </button>
        <button
          type="button"
          className="m3-action m3-action-danger"
          onClick={() => setConfirmAction('delete')}
        >
          <Trash2 aria-hidden="true" /> 删除
        </button>
      </div>
      {confirmAction && (
        <Modal
          title={confirmAction === 'reset' ? '重置订阅链接' : '删除日历订阅'}
          close={() => setConfirmAction(null)}
        >
          <div className="modal-confirm-body">
            <p>
              {confirmAction === 'reset'
                ? `重置后「${feed.name}」的原链接将立即失效，需在外部日历重新订阅。`
                : `删除「${feed.name}」后，外部日历将无法继续同步此订阅。`}
            </p>
            <footer className="dialog-actions">
              <button type="button" className="m3-action" onClick={() => setConfirmAction(null)}>
                取消
              </button>
              <button
                type="button"
                className={`m3-action m3-action-${confirmAction === 'delete' ? 'danger' : 'filled'}`}
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'reset') void patch({ token: newToken() });
                  else void remove();
                }}
              >
                {confirmAction === 'reset' ? '确认重置' : '确认删除'}
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  );
}
