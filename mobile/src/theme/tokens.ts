export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceSecondary: string;
  bar: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  accentText: string;
  success: string;
  danger: string;
  sheetBackdrop: string;
  glassFill: string;
  glassFillStrong: string;
  glassBorder: string;
  glassPillFill: string;
  wallpaperColors: [string, string, string];
  blurTint: 'light' | 'dark';
}

export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: '#f3f5f9',
  surface: '#ffffff',
  surfaceSecondary: '#eef2f7',
  bar: '#ffffff',
  text: '#0f172a',
  muted: '#526074',
  border: 'rgba(15, 23, 42, 0.12)',
  accent: '#0066ff',
  accentText: '#ffffff',
  success: '#059669',
  danger: '#dc2626',
  sheetBackdrop: 'rgba(15, 23, 42, 0.42)',
  glassFill: 'rgba(255, 255, 255, 0.58)',
  glassFillStrong: 'rgba(255, 255, 255, 0.84)',
  glassBorder: 'rgba(255, 255, 255, 0.78)',
  glassPillFill: 'rgba(255, 255, 255, 0.50)',
  wallpaperColors: ['#dceafe', '#f4f7fd', '#dbeee9'],
  blurTint: 'light',
};

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: '#0c0f15',
  surface: '#151a24',
  surfaceSecondary: '#1d2432',
  bar: '#121721',
  text: '#f3f6fc',
  muted: '#9aa7bd',
  border: 'rgba(255, 255, 255, 0.12)',
  accent: '#3b82f6',
  accentText: '#ffffff',
  success: '#34d399',
  danger: '#f87171',
  sheetBackdrop: 'rgba(0, 0, 0, 0.65)',
  glassFill: 'rgba(24, 31, 46, 0.50)',
  glassFillStrong: 'rgba(19, 25, 38, 0.86)',
  glassBorder: 'rgba(255, 255, 255, 0.22)',
  glassPillFill: 'rgba(255, 255, 255, 0.09)',
  wallpaperColors: ['#091326', '#10192e', '#0a191c'],
  blurTint: 'dark',
};
