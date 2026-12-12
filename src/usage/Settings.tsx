import { useEffect, useState } from 'react';
import { ChevronRight, Plus, X } from 'lucide-react';
import { IconAction } from '../components/IconAction';
import { usageBridge, usageChanged, useUsage } from './client';
import { ApplicationPicker } from './ApplicationPicker';
import type { UsageSettings } from './domain';
import './usage.css';

function PrivacyRules({
  title,
  placeholder,
  values,
  onChange,
}: {
  title: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [input, setInput] = useState('');
  function add() {
    const value = input.trim();
    if (
      !value ||
      values.length >= 200 ||
      values.some((item) => item.toLowerCase() === value.toLowerCase())
    )
      return;
    onChange([...values, value]);
    setInput('');
  }
  return (
    <div className="usage-privacy-rules">
      <span className="settings-field-label">{title}</span>
      {values.length > 0 && (
        <div className="usage-rule-tags">
          {values.map((value) => (
            <span key={value}>
              <span className="usage-rule-value">{value}</span>
              <IconAction
                onClick={() => onChange(values.filter((item) => item !== value))}
                label={`移除${title} ${value}`}
              >
                <X aria-hidden="true" />
              </IconAction>
            </span>
          ))}
        </div>
      )}
      <div className="usage-rule-input">
        <input
          aria-label={`添加${title}`}
          placeholder={placeholder}
          value={input}
          maxLength={512}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <button
          className="m3-action"
          type="button"
          disabled={!input.trim() || values.length >= 200}
          onClick={add}
        >
          <Plus aria-hidden="true" />
          添加
        </button>
      </div>
    </div>
  );
}

export function UsageSettingsPanel() {
  const result = useUsage();
  const status = result.status;
  const [draft, setDraft] = useState<UsageSettings>();
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (status) setDraft((previous) => previous ?? status.settings);
  }, [status]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await usageBridge().configure(draft);
      setDraft(next.settings);
      setNotice('已保存');
      usageChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-section usage-settings">
      <h3>自动记录</h3>
      {draft && (
        <fieldset className="usage-settings-fields" disabled={busy} aria-label="自动记录配置">
          <label className="usage-setting-row">
            <span>
              <strong>本机记录</strong>
              <small>{status?.capture}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="m3-switch"
              aria-label="本机记录"
              checked={draft.enabled}
              onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
            />
          </label>
          {
            <div className="usage-setting-grid">
              <label>
                记录间隔（秒）
                <input
                  type="number"
                  min={2}
                  max={300}
                  value={draft.sampleSeconds}
                  onChange={(event) =>
                    setDraft({ ...draft, sampleSeconds: Number(event.target.value) })
                  }
                />
              </label>
              <label>
                无操作暂停（分钟）
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={draft.idleMinutes}
                  onChange={(event) =>
                    setDraft({ ...draft, idleMinutes: Number(event.target.value) })
                  }
                />
              </label>
            </div>
          }
          <label className="usage-setting-row">
            <strong>浏览器网址</strong>
            <input
              type="checkbox"
              role="switch"
              className="m3-switch"
              aria-label="浏览器网址"
              checked={draft.browser}
              onChange={(event) => setDraft({ ...draft, browser: event.target.checked })}
            />
          </label>
          <button
            type="button"
            className="usage-setting-row usage-apps-button"
            onClick={() => setPicker(true)}
          >
            <span>
              <strong>忽略应用</strong>
              <small>
                {draft.excludedApps.length
                  ? `已忽略 ${draft.excludedApps.length} 项`
                  : '未忽略应用'}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
          <PrivacyRules
            title="忽略域名"
            placeholder="例如 example.com，回车添加"
            values={draft.excludedDomains}
            onChange={(values) => setDraft({ ...draft, excludedDomains: values })}
          />
          <PrivacyRules
            title="敏感词"
            placeholder="例如 密码、银行，回车添加"
            values={draft.excludedKeywords}
            onChange={(values) => setDraft({ ...draft, excludedKeywords: values })}
          />
          {usageBridge().permission && (
            <div className="usage-privacy-rules">
              <span className="settings-field-label">系统权限</span>
              <div className="data-actions">
                {(window.clearlist?.platform === 'android'
                  ? (['usage', 'browser', 'battery'] as const)
                  : (['usage'] as const)
                ).map((kind) => (
                  <button
                    className="m3-action"
                    type="button"
                    key={kind}
                    onClick={() =>
                      void usageBridge().permission!(kind).catch((error) =>
                        setError(error instanceof Error ? error.message : String(error)),
                      )
                    }
                  >
                    {
                      {
                        usage:
                          window.clearlist?.platform === 'darwin'
                            ? '辅助功能权限'
                            : status?.permissionRequired
                              ? '授权使用情况'
                              : '使用情况权限',
                        browser: '无障碍权限',
                        battery: '电池与后台',
                      }[kind]
                    }
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            className="m3-action m3-action-filled"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? '正在保存…' : '保存'}
          </button>
          {picker && (
            <ApplicationPicker
              selected={draft.excludedApps}
              close={() => setPicker(false)}
              onSave={(values) => {
                setDraft({ ...draft, excludedApps: values });
                setPicker(false);
              }}
            />
          )}
        </fieldset>
      )}
      {(error || result.error || status?.error) && (
        <p className="form-error" role="alert">
          {error || result.error || status?.error}
        </p>
      )}
      {notice && (
        <p className="form-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
