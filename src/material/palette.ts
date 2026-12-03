import { argbFromHex, Hct, hexFromArgb, SchemeTonalSpot } from '@material/material-color-utilities';

export const defaultThemeColor = '#3f5f90';
export const colorPattern = /^#[0-9a-f]{6}$/i;
export const colorRoles = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'secondary',
  'onSecondary',
  'secondaryContainer',
  'onSecondaryContainer',
  'tertiary',
  'onTertiary',
  'tertiaryContainer',
  'onTertiaryContainer',
  'surface',
  'onSurface',
  'onSurfaceVariant',
  'surfaceDim',
  'surfaceBright',
  'surfaceContainerLowest',
  'surfaceContainerLow',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'outline',
  'outlineVariant',
  'error',
  'onError',
  'errorContainer',
  'onErrorContainer',
  'inverseSurface',
  'inverseOnSurface',
  'inversePrimary',
  'scrim',
] as const;
export type ColorRole = (typeof colorRoles)[number];
export type PaletteColors = Record<'light' | 'dark', Record<ColorRole, string>>;
export type SystemPalette = {
  source: 'android' | 'accent' | 'unavailable';
  seed?: string;
  light?: Partial<Record<ColorRole, string>>;
  dark?: Partial<Record<ColorRole, string>>;
};
export type ColorSettings = { colorSource?: 'default' | 'custom' | 'system'; themeColor?: string };

const generated = new Map<string, PaletteColors>();
/** Google's contrast-aware roles, shared by the generator and live appearance. */
export function createPalette(seed = defaultThemeColor): PaletteColors {
  const valid = colorPattern.test(seed) ? seed.toLowerCase() : defaultThemeColor;
  const cached = generated.get(valid);
  if (cached) return cached;
  const source = Hct.fromInt(argbFromHex(valid));
  const colors = Object.fromEntries(
    ['light', 'dark'].map((mode) => {
      const scheme = new SchemeTonalSpot(source, mode === 'dark', 0);
      return [
        mode,
        Object.fromEntries(colorRoles.map((role) => [role, hexFromArgb(scheme[role])])),
      ];
    }),
  ) as PaletteColors;
  if (generated.size >= 32) generated.clear();
  generated.set(valid, colors);
  return colors;
}

export function resolvePalette(settings: ColorSettings, system?: SystemPalette): PaletteColors {
  if (settings.colorSource === 'custom') return createPalette(settings.themeColor);
  if (settings.colorSource !== 'system' || !system?.seed || !colorPattern.test(system.seed))
    return createPalette();
  const fallback = createPalette(system.seed);
  return Object.fromEntries(
    ['light', 'dark'].map((mode) => [
      mode,
      Object.fromEntries(
        colorRoles.map((role) => {
          const native = system[mode as 'light' | 'dark']?.[role];
          return [
            role,
            native && colorPattern.test(native) ? native : fallback[mode as 'light' | 'dark'][role],
          ];
        }),
      ),
    ]),
  ) as PaletteColors;
}

export const colorVariable = (role: string) =>
  `--md-sys-color-${role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
