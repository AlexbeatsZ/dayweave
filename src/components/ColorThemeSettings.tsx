import { useEffect, useState } from 'react';
import type { AppState } from '../model';
import { colorPattern, createPalette, defaultThemeColor } from '../material/palette';
import { systemPaletteStatus } from '../theme';

export function ColorThemeSettings({
  settings,
  update,
}: {
  settings: AppState['settings'];
  update: (patch: Partial<AppState['settings']>) => Promise<unknown>;
}) {
  const [capability, setCapability] = useState(systemPaletteStatus);
  const [error, setError] = useState('');
  const source = settings.colorSource ?? 'default';
  const seed = settings.themeColor ?? defaultThemeColor;
  useEffect(() => {
    const change = () => setCapability(systemPaletteStatus());
    window.addEventListener('dayweave:palette-resolved', change);
    return () => window.removeEventListener('dayweave:palette-resolved', change);
  }, []);
  const save = async (patch: Partial<AppState['settings']>) => {
    try {
      await update(patch);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <div className="color-theme-settings">
      <span id="color-source-label" className="settings-field-label">
        主题配色
      </span>
      <div className="color-source-choices" role="group" aria-labelledby="color-source-label">
        {(
          [
            ['default', '默认'],
            ['system', '系统配色'],
            ['custom', '自定义'],
          ] as const
        ).map(([value, title]) => (
          <button
            key={value}
            type="button"
            aria-pressed={source === value}
            onClick={() => void save({ colorSource: value })}
          >
            {title}
          </button>
        ))}
      </div>
      {source === 'system' && (
        <p className="field-hint" role="status">
          {capability === 'android'
            ? '使用此设备的系统动态配色。更换系统配色后会自动更新。'
            : capability === 'accent'
              ? '根据此设备的系统强调色生成配色。'
              : '此环境暂不提供系统配色，当前使用默认配色。'}
        </p>
      )}
      {source === 'custom' && (
        <div className="custom-theme-color">
          <div className="theme-color-presets" role="group" aria-label="预设主题色">
            {['#3f5f90', '#6750a4', '#386a20', '#006a67', '#984061', '#8b5000'].map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`主题色 ${color}`}
                aria-pressed={seed.toLowerCase() === color}
                style={{
                  background: createPalette(color).light.primary,
                  color: createPalette(color).light.onPrimary,
                }}
                onClick={() => void save({ themeColor: color })}
              >
                {seed.toLowerCase() === color ? '✓' : ''}
              </button>
            ))}
          </div>
          <div className="theme-color-inputs">
            <label>
              选择颜色
              <input
                aria-label="选择主题色"
                type="color"
                value={seed}
                onChange={(event) => void save({ themeColor: event.target.value })}
              />
            </label>
            <label>
              十六进制颜色
              <input
                key={seed}
                aria-label="主题色代码"
                defaultValue={seed}
                maxLength={7}
                spellCheck={false}
                onBlur={(event) => {
                  const color = event.target.value.trim();
                  if (colorPattern.test(color)) void save({ themeColor: color.toLowerCase() });
                  else setError('请输入 # 加六位十六进制颜色，例如 #6750a4。');
                }}
              />
            </label>
          </div>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
