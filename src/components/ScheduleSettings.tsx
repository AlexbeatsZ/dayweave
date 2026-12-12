import { useState } from 'react';
import { useStore } from '../store';
import { exportText, isMobileApp, requestWidget } from '../files';
import { csvTemplate } from '../course-import';
import { useFudanSource, refreshFudan, stopFudanRefresh } from '../useFudanRefresh';
import { arrangementMigrationReport } from '../event-migration';
import { CourseImportDialog, useCourseImport } from './CourseImport';
import { SemesterEditor, PeriodEditor } from './Timetable';
import { CalendarFeedSettings } from './CalendarFeedSettings';

/** Course import, semester/period configuration and calendar feeds, all under Settings. */
export function ScheduleSettings() {
  const { data } = useStore();
  const imports = useCourseImport(() => undefined);
  const fudan = useFudanSource();
  const [editor, setEditor] = useState<'semester' | 'periods'>();
  const [error, setError] = useState('');
  const report = arrangementMigrationReport(data);
  const run = (action: () => Promise<unknown>) => {
    setError('');
    void action().catch((cause) =>
      setError(cause instanceof Error ? cause.message : String(cause)),
    );
  };
  const warnings = report.needsReview.map((task) => `${task.title} · ${task.reason}`);
  return (
    <>
      <section className="settings-section">
        <h3>课程导入</h3>
        <div className="data-actions">
          <button
            type="button"
            className="m3-action"
            disabled={imports.busy}
            title="从复旦教务网站导入课程"
            onClick={() => void imports.receive(true)}
          >
            复旦网站导入
          </button>
          <button
            type="button"
            className="m3-action"
            disabled={imports.busy}
            title="支持 CSV、JSON、ICS 文件"
            onClick={() => void imports.receive()}
          >
            文件导入
          </button>
          <button
            type="button"
            className="m3-action"
            onClick={() =>
              run(() => exportText('Dayweave-courses.csv', '﻿' + csvTemplate, 'text/csv'))
            }
          >
            下载 CSV 模板
          </button>
        </div>
        {imports.busy && <p className="field-hint">正在读取课程…</p>}
        {fudan.source && (
          <>
            <p className="field-hint">复旦课表自动更新已开启</p>
            {fudan.error && (
              <p className="form-error" role="alert">
                {fudan.error}
              </p>
            )}
            <div className="data-actions">
              <button
                type="button"
                className="m3-action"
                disabled={fudan.busy}
                onClick={() => void refreshFudan(true)}
              >
                立即更新课表
              </button>
              <button type="button" className="m3-action" onClick={stopFudanRefresh}>
                关闭自动更新，保留课程
              </button>
            </div>
          </>
        )}
      </section>
      <section className="settings-section">
        <h3>学期与节次</h3>
        <div className="data-actions">
          <button type="button" className="m3-action" onClick={() => setEditor('semester')}>
            学期与时区
          </button>
          <button type="button" className="m3-action" onClick={() => setEditor('periods')}>
            节次设置
          </button>
          {isMobileApp && (
            <button type="button" className="m3-action" onClick={() => run(requestWidget)}>
              添加桌面小组件
            </button>
          )}
        </div>
      </section>
      <CalendarFeedSettings />
      <section className="settings-section">
        <h3>课表数据</h3>
        <div className="data-actions">
          <button
            type="button"
            className="m3-action"
            onClick={() =>
              run(() =>
                exportText(
                  'Dayweave-timetable.json',
                  JSON.stringify(data.schedule, null, 2),
                  'application/json',
                ),
              )
            }
          >
            导出原课表数据
          </button>
        </div>
        {warnings.length > 0 && (
          <>
            <p className="field-hint">以下旧数据需手动核对：</p>
            {warnings.map((warning) => (
              <p className="field-hint" key={warning}>
                {warning}
              </p>
            ))}
          </>
        )}
      </section>
      {(error || imports.error) && (
        <p className="form-error" role="alert">
          {error || imports.error}
        </p>
      )}
      {editor === 'semester' && <SemesterEditor close={() => setEditor(undefined)} />}
      {editor === 'periods' && <PeriodEditor close={() => setEditor(undefined)} />}
      <CourseImportDialog workflow={imports} />
    </>
  );
}
