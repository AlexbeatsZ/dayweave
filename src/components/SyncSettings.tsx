import { useEffect, useState } from 'react';
import { Copy, RefreshCw, Link, Unlink, Server } from 'lucide-react';
import type { Peer, SyncStatus } from '../sync/types';
import { pairingLink, pendingPairingKey } from '../sync/invitation';

export function SyncSettings() {
  const bridge = window.clearlist?.sync;
  const [status, setStatus] = useState<SyncStatus>();
  const [peers, setPeers] = useState<Peer[]>([]);
  const [invitation, setInvitation] = useState(
      () => sessionStorage.getItem(pendingPairingKey) ?? '',
    ),
    [generated, setGenerated] = useState(''),
    [endpoint, setEndpoint] = useState('');
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false),
    [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      setStatus(await bridge!.status());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const receive = () => {
      const text = sessionStorage.getItem(pendingPairingKey);
      if (text) {
        setInvitation(text);
        setError('');
        sessionStorage.removeItem(pendingPairingKey);
      }
    };
    receive();
    document.addEventListener('dayweave:pairing', receive);
    return () => document.removeEventListener('dayweave:pairing', receive);
  }, []);
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    const update = () =>
      void bridge
        .status()
        .then((value) => {
          if (live) setStatus(value);
        })
        .catch((e) => {
          if (live) setError(e instanceof Error ? e.message : String(e));
        });
    update();
    const timer = setInterval(update, 2500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [bridge]);
  const inlineSyncError = Boolean(status?.mode === 'client' && !status.connected && status.error);
  const bannerError = error || (!inlineSyncError ? status?.error : '');
  return (
    <section className="settings-section sync-settings">
      <h3>设备同步</h3>
      {!bridge ? (
        <p>设备同步在 Windows、macOS 和 Android 应用中可用。</p>
      ) : (
        <>
          {status && (
            <div className="sync-status">
              <i className={status.connected ? 'online' : ''} />
              <strong>
                {status.mode === 'off'
                  ? '尚未连接'
                  : status.mode === 'hub'
                    ? '本机是同步中心'
                    : status.delivery === 'local-error'
                      ? '本地保存失败 · 暂停同步'
                      : status.connected
                        ? '已连接同步中心'
                        : '离线 · 修改保存在本机'}
              </strong>
              {status.lastSync && (
                <small>最近同步 {new Date(status.lastSync).toLocaleTimeString()}</small>
              )}
              {status.delivery && (
                <small>
                  {
                    {
                      off: '未启用同步',
                      saved: '本地已保存 · 同步中心',
                      pending: '本地已保存 · 待上传',
                      syncing: '正在同步',
                      synced: '已同步',
                      offline: status.pendingChanges
                        ? '离线 · 本地已保存，待上传'
                        : '离线 · 下次打开或联网后重试',
                      'local-error': '本地尚未保存 · 暂停上传',
                    }[status.delivery]
                  }
                </small>
              )}
              {/* Without the reason, a retry loop only reads as "离线 / 正在同步". */}
              {status.mode === 'client' && !status.connected && status.error && (
                <small className="sync-error" role="status">
                  上次失败：{status.error}
                </small>
              )}
            </div>
          )}
          {status?.mode === 'hub' ? (
            <>
              {!!status.addresses?.length && (
                <p className="field-hint">监听地址：{status.addresses.join(' · ')}</p>
              )}
              <button
                type="button"
                className="m3-action m3-action-filled"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setGenerated(pairingLink(await bridge.invite!()));
                    setCopied(false);
                  })
                }
              >
                <Link aria-hidden="true" />
                生成配对邀请
              </button>
              {generated && (
                <div className="pairing-invitation">
                  <label>
                    在其他设备粘贴此邀请
                    <textarea readOnly value={generated} />
                  </label>
                  <button
                    type="button"
                    className="m3-action"
                    onClick={() =>
                      void run(async () => {
                        await navigator.clipboard.writeText(generated);
                        setCopied(true);
                      })
                    }
                  >
                    <Copy aria-hidden="true" />
                    {copied ? '已复制' : '复制邀请'}
                  </button>
                  <p className="field-hint">仅限本人设备使用，5 分钟内单次有效。</p>
                </div>
              )}
              {status.peers?.map((peer) => (
                <div className="sync-peer" key={peer.id}>
                  <span>{peer.name}</span>
                  <button
                    type="button"
                    className="m3-action m3-action-danger"
                    disabled={busy}
                    onClick={() => void run(() => bridge.revoke!(peer.id))}
                  >
                    取消配对
                  </button>
                </div>
              ))}
            </>
          ) : status?.mode === 'client' ? (
            <>
              {(status.activeEndpoint ?? status.endpoint) && (
                <p className="field-hint">当前地址：{status.activeEndpoint ?? status.endpoint}</p>
              )}
              {bridge.setEndpoint && (
                <details
                  onToggle={(event) => {
                    if (event.currentTarget.open)
                      setEndpoint((status.endpoints ?? [status.endpoint!]).join('\n'));
                  }}
                >
                  <summary>更换同步地址（保留配对）</summary>
                  <label>
                    同步中心地址（每行一个，按顺序尝试）
                    <textarea
                      aria-label="新的同步中心地址"
                      rows={3}
                      placeholder={'192.168.1.10:49732\nhttps://sync.example.com'}
                      value={endpoint}
                      onChange={(event) => setEndpoint(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="m3-action m3-action-filled"
                    disabled={busy || !endpoint.trim()}
                    onClick={() =>
                      void run(async () => {
                        await bridge.setEndpoint!(endpoint);
                        setEndpoint('');
                      })
                    }
                  >
                    保存地址并同步
                  </button>
                  <p className="field-hint">按顺序连接同一同步中心，不影响现有配对与数据。</p>
                </details>
              )}
              <div className="data-actions">
                <button
                  type="button"
                  className="m3-action"
                  disabled={busy}
                  onClick={() => void run(() => bridge.now())}
                >
                  <RefreshCw aria-hidden="true" />
                  立即同步
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                className="m3-action"
                disabled={busy}
                onClick={() => void run(async () => setPeers(await bridge.discover()))}
              >
                <RefreshCw aria-hidden="true" />
                查找局域网同步中心
              </button>
              {peers.map((peer) => (
                <button
                  type="button"
                  className={`sync-found ${endpoint === peer.endpoint ? 'selected' : ''}`}
                  key={peer.endpoint}
                  onClick={() => setEndpoint(peer.endpoint)}
                >
                  <Server size={16} />
                  <span>
                    {peer.name}
                    <small>{peer.endpoint}</small>
                  </span>
                </button>
              ))}
              <label>
                同步中心地址（可选，每行一个）
                <textarea
                  aria-label="同步中心地址"
                  rows={3}
                  placeholder="自动使用邀请内地址"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                />
              </label>
              <label>
                配对邀请
                <textarea
                  aria-label="配对邀请"
                  placeholder="粘贴同步中心生成的配对邀请"
                  value={invitation}
                  onChange={(e) => setInvitation(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="m3-action m3-action-filled"
                disabled={busy || !invitation.trim()}
                onClick={() =>
                  void run(async () => {
                    await bridge.pair(invitation, endpoint);
                    setInvitation('');
                  })
                }
              >
                <Link aria-hidden="true" />
                配对并同步
              </button>
              {bridge.enableHub && (
                <details>
                  <summary>将本机作为同步中心</summary>
                  <p className="field-hint">
                    仅需在一台常在线的设备上开启一次，其他设备通过上方配对连接。
                  </p>
                  <button
                    type="button"
                    className="m3-action"
                    disabled={busy}
                    onClick={() => void run(() => bridge.enableHub!())}
                  >
                    <Server aria-hidden="true" />
                    开启同步中心
                  </button>
                </details>
              )}
            </>
          )}
          {status && status.mode !== 'off' && (
            <div className="data-actions sync-disconnect-row">
              {confirmDisconnect ? (
                <>
                  <button
                    type="button"
                    className="m3-action"
                    disabled={busy}
                    onClick={() => setConfirmDisconnect(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="m3-action m3-action-danger"
                    disabled={busy}
                    onClick={() => {
                      setConfirmDisconnect(false);
                      void run(() => bridge.disconnect());
                    }}
                  >
                    <Unlink aria-hidden="true" />
                    {status.mode === 'hub' ? '确认关闭同步中心' : '确认断开同步'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="m3-action m3-action-danger"
                  disabled={busy}
                  onClick={() => setConfirmDisconnect(true)}
                >
                  <Unlink aria-hidden="true" />
                  {status.mode === 'hub' ? '关闭同步中心' : '断开同步'}
                </button>
              )}
            </div>
          )}
          {bannerError && (
            <p role="alert" className="form-error">
              {bannerError}
            </p>
          )}
        </>
      )}
    </section>
  );
}
