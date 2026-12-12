import { useId, type ReactNode } from 'react';
import { ConnectedChoice } from './ConnectedChoice';
import { Modal } from './Modal';

export function SeriesScope<T extends string>({
  value,
  options,
  onChange,
  description,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  description?: string;
}) {
  const id = useId();
  return (
    <fieldset className="task-scope" aria-describedby={description ? id : undefined}>
      <legend>修改范围</legend>
      <ConnectedChoice label="修改范围" value={value} options={options} onChange={onChange} />
      {description && (
        <p className="field-hint" id={id}>
          {description}
        </p>
      )}
    </fieldset>
  );
}

export function SeriesConfirmationDialog({
  title,
  children,
  busy,
  cancel,
  accept,
  action,
  destructive = false,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  cancel: () => void;
  accept: () => void;
  action: string;
  destructive?: boolean;
}) {
  return (
    <Modal
      title={title}
      className="task-series-confirmation"
      hideHeader
      close={() => {
        if (!busy) cancel();
      }}
    >
      <div className="task-series-confirmation-body">
        <h2>{title}</h2>
        {children}
        <footer>
          <button className="m3-action" type="button" disabled={busy} autoFocus onClick={cancel}>
            取消
          </button>
          <button
            className={`m3-action${destructive ? ' m3-action-danger' : ''}`}
            type="button"
            disabled={busy}
            onClick={accept}
          >
            {action}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
