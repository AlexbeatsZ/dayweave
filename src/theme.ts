import {
  colorRoles,
  colorVariable,
  resolvePalette,
  type ColorSettings,
  type SystemPalette,
} from './material/palette';

export type ThemePreference = 'light' | 'dark' | 'system';
const key = 'dayweave.appearance';
const paletteKey = 'dayweave.palette';
let current: ColorSettings & { theme: ThemePreference } = { theme: 'system' };
let nativePalette: SystemPalette | undefined;
let paletteRequest = 0;
export function resolveTheme(theme: ThemePreference, systemDark: boolean) {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}
export async function refreshSystemPalette() {
  const request = ++paletteRequest;
  let result: SystemPalette = { source: 'unavailable' };
  try {
    result = (await window.clearlist?.systemPalette?.()) ?? result;
  } catch {
    /* Default remains usable. */
  }
  if (request !== paletteRequest) return;
  nativePalette = result;
  applyTheme(current.theme, current);
  window.dispatchEvent(new Event('dayweave:palette-resolved'));
}
export function systemPaletteStatus() {
  return nativePalette?.source ?? 'unavailable';
}
export function applyTheme(theme: ThemePreference, settings: ColorSettings = {}) {
  current = { ...settings, theme };
  const resolved = resolveTheme(theme, matchMedia('(prefers-color-scheme: dark)').matches);
  const colors = resolvePalette(settings, nativePalette);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  for (const role of colorRoles)
    document.documentElement.style.setProperty(colorVariable(role), colors[resolved][role]);
  const surface = colors[resolved].surface;
  document.documentElement.style.backgroundColor = surface;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', surface);
  try {
    localStorage.setItem(key, theme);
    localStorage.setItem(
      paletteKey,
      JSON.stringify({
        colors,
        colorSource: settings.colorSource,
        themeColor: settings.themeColor,
      }),
    );
  } catch {
    /* Appearance cache is optional. */
  }
  void window.clearlist?.setTheme?.(theme, surface).catch(() => {});
}
export function initializeTheme() {
  let theme: ThemePreference = 'system';
  let settings: ColorSettings = {};
  try {
    const value = localStorage.getItem(key);
    if (value === 'light' || value === 'dark') theme = value;
    const cache = JSON.parse(localStorage.getItem(paletteKey) || 'null');
    if (cache) {
      settings = { colorSource: cache.colorSource, themeColor: cache.themeColor };
      if (settings.colorSource === 'system')
        nativePalette = {
          source: 'unavailable',
          seed: cache.colors?.light?.primary,
          light: cache.colors?.light,
          dark: cache.colors?.dark,
        };
    }
  } catch {
    /* Optional cache. */
  }
  applyTheme(theme, settings);
}
