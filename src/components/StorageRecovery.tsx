import { useRef, useState } from 'react';
import { store } from '../store';
import { usePhone } from '../phone/usePhone';
import { Modal } from './Modal';

export function StorageRecovery({
  loaded,
  conflict = false,
}: {
  loaded: boolean;
  conflict?: boolean;
}) {
  const phone = usePhone();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="data-actions storage-recovery-actions">
        {loaded ? (
          <>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void run(() => store.exportData())}
            >
              导出未保存内容
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void run(() => store.retry())}
            >
              {conflict ? '重新检查冲突' : '重试保存'}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              重新读取已保存数据
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void run(() => store.initialize())}
            >
              重新读取
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                window.clearlist ? void run(() => store.restore()) : picker.current?.click()
              }
            >
              选择备份恢复
            </button>
            <input
              className="visually-hidden"
              ref={picker}
              type="file"
              accept="application/json,.json"
              aria-label="选择恢复备份"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file)
                  void run(async () => {
                    if (file.size > 50 * 1024 * 1024)
                      throw new Error('备份文件超过 50 MB 大小限制');
                    let parsed: unknown;
                    try {
                      parsed = JSON.parse(await file.text());
                    } catch {
                      throw new Error('备份文件格式无效，请选择正确的 JSON 备份文件');
                    }
                    await store.restore(parsed);
                  });
              }}
            />
          </>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {confirm && (
        <Modal
          sheet={phone}
          title="重新读取已保存数据"
          close={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <div className="modal-confirm-body">
            <p>将放弃本机尚未保存的修改并重新载入已保存数据（不影响其他设备）。建议先导出备份。</p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <footer className="dialog-actions storage-recovery-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setConfirm(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (await store.exportData()) {
                      await store.reload();
                      setConfirm(false);
                    }
                  })
                }
              >
                导出备份后重新读取
              </button>
              <button
                type="button"
                className="button danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await store.reload();
                    setConfirm(false);
                  })
                }
              >
                放弃未保存修改并重新读取
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
