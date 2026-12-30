import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { ThemeMode, VisualStyle } from '../types';
import { DARK_PALETTE, LIGHT_PALETTE, ThemePalette } from './tokens';

const STORAGE_THEME_KEY = 'anhbaochi.themeMode';
const STORAGE_STYLE_KEY = 'anhbaochi.visualStyle';

interface ThemeContextValue {
  themeMode: ThemeMode;
  visualStyle: VisualStyle;
  resolvedMode: 'light' | 'dark';
  isGlass: boolean;
  palette: ThemePalette;
  setThemeMode: (mode: ThemeMode) => void;
  setVisualStyle: (style: VisualStyle) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');
  const [visualStyle, setVisualStyleState] = useState<VisualStyle>('glass');

  useEffect(() => {
    (async () => {
      try {
        const [savedMode, savedStyle] = await Promise.all([
          AsyncStorage.getItem(STORAGE_THEME_KEY),
          AsyncStorage.getItem(STORAGE_STYLE_KEY),
        ]);
        if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') {
          setThemeModeState(savedMode);
        }
        if (savedStyle === 'glass' || savedStyle === 'standard') {
          setVisualStyleState(savedStyle);
        }
      } catch {
        // Ignore storage read failure; keep defaults
      }
    })();
  }, []);

  const setThemeMode = (mode: ThemeMode) => {
    setThemeModeState(mode);
    AsyncStorage.setItem(STORAGE_THEME_KEY, mode).catch(() => {});
  };

  const setVisualStyle = (style: VisualStyle) => {
    setVisualStyleState(style);
    AsyncStorage.setItem(STORAGE_STYLE_KEY, style).catch(() => {});
  };

  const resolvedMode: 'light' | 'dark' =
    themeMode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : themeMode;

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeMode,
      visualStyle,
      resolvedMode,
      isGlass: visualStyle === 'glass',
      palette: resolvedMode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE,
      setThemeMode,
      setVisualStyle,
    }),
    [themeMode, visualStyle, resolvedMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used within ThemeProvider');
  }
  return ctx;
}
