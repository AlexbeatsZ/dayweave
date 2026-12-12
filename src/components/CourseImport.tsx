import { useEffect, useRef, useState } from 'react';
import { importCourses, type ImportPreview } from '../course-import';
import { importFudanCourses } from '../fudan-import';
import { isMobileApp, pickText } from '../files';
import { store } from '../store';
import { confirmCourseImport, setFudanImportActive } from '../useFudanRefresh';
import { usePhone } from '../phone/usePhone';
import { zoneLabel } from '../timezone';
import { Modal } from './Modal';

export function useCourseImport(onImported: () => void) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setFudanImportActive(false);
    };
  }, []);
  async function receive(website = false) {
    if (pending.current || preview) return;
    pending.current = true;
    setFudanImportActive(true);
    setBusy(true);
    setError('');
    let next: ImportPreview | null = null;
    try {
      if (website) {
        next = await importFudanCourses(store.get().schedule);
      } else {
        const text = await pickText();
        if (!mounted.current) return;
        next =
          text === null
            ? null
            : importCourses(
                text,
                /BEGIN:VCALENDAR/i.test(text)
                  ? 'courses.ics'
                  : text
                        .trim()
                        .replace(/^\uFEFF/, '')
                        .startsWith('{')
                    ? 'courses.json'
                    : 'courses.csv',
                store.get().schedule,
              );
      }
      if (mounted.current) setPreview(next);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (mounted.current) {
        setBusy(false);
        setFudanImportActive(!!next);
      }
    }
  }

  async function confirm() {
    if (pending.current || !preview) return;
    pending.current = true;
    setBusy(true);
    setError('');
    let imported = false;
    try {
      await confirmCourseImport(preview);
      imported = true;
      if (mounted.current) {
        setPreview(null);
        onImported();
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (mounted.current) {
        setBusy(false);
        if (imported) setFudanImportActive(false);
      }
    }
  }

  function cancel() {
    if (pending.current) return;
    setPreview(null);
    setFudanImportActive(false);
  }
  return { preview, busy, error, receive, confirm, cancel, clearError: () => setError('') };
}

export function CourseImportDialog({ workflow }: { workflow: ReturnType<typeof useCourseImport> }) {
  const phone = usePhone();
  const { preview, busy, error, confirm, cancel } = workflow;
  if (!preview) return null;
  const items = [...preview.schedule.courses, ...preview.schedule.events];
  const shown = items.slice(0, 8);
  return (
    <Modal title="预览导入课程" close={cancel} sheet={phone}>
      <div className="course-form timetable-form">
        <p>
          <b>{preview.summary}</b>
        </p>
        <p className="field-hint">
          {preview.schedule.semesterStart} 起 · {preview.schedule.totalWeeks} 周 ·{' '}
          {zoneLabel(preview.schedule.timeZone)}
        </p>
        {preview.warnings.map((warning) => (
          <p className="form-notice" key={warning}>
            {warning}
          </p>
        ))}
        <ul>
          {shown.map((item) => (
            <li key={item.id}>{[item.name, item.location].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>
        {items.length > shown.length && <p className="field-hint">等共 {items.length} 项</p>}
        <p className="field-hint">导入将与现有课表合并，相同课程会自动更新。</p>
        {isMobileApp && preview.source?.kind === 'fudan' && (
          <p className="field-hint">
            确认后将在这台设备自动更新所选学期，手动添加的课程会保留。可在「设置 →
            日程」中随时关闭。
          </p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() => void confirm()}
          >
            合并导入
          </button>
        </footer>
      </div>
    </Modal>
  );
}
