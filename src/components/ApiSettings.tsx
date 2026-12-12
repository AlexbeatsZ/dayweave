import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';

export function ApiSettings() {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [api, setApi] = useState<{ url: string; enabled: boolean } | null>(null);
  useEffect(() => {
    void window.clearlist
      ?.apiInfo?.()
      .then((info) => setApi({ url: info.url, enabled: info.enabled }))
      .catch(() => setApi({ url: '', enabled: false }));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <>
      {api && (
        <section className="settings-section api-settings">
          <h3>AI 接口</h3>
          {api.enabled ? (
            <>
              <code>{api.url}</code>
              <div className="data-actions">
                <button
                  className="m3-action"
                  onClick={async () => {
                    setError('');
                    setNotice('');
                    try {
                      await navigator.clipboard.writeText(api.url);
                      setNotice('接口地址已复制');
                    } catch {
                      setError('复制失败，请从地址栏手动复制');
                    }
                  }}
                >
                  <Copy aria-hidden="true" />
                  复制地址
                </button>
                <button
                  className="m3-action"
                  onClick={async () => {
                    setError('');
                    setNotice('');
                    try {
                      const info = await window.clearlist!.apiInfo!();
                      await navigator.clipboard.writeText(info.token);
                      setNotice('访问令牌已复制');
                    } catch {
                      setError('复制令牌失败，请查看用户数据目录的 api.json');
                    }
                  }}
                >
                  <Copy aria-hidden="true" />
                  复制访问令牌
                </button>
              </div>
            </>
          ) : (
            <p className="field-hint">接口未启用</p>
          )}
        </section>
      )}
      {notice && (
        <p className="form-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
