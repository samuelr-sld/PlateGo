// PlateGo design system (reference_ui.png green/dark-first glassmorphism + crisp light theme, persisted in AsyncStorage `platego.theme`).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_STORAGE_KEY, THEME_MODES, normalizeThemeMode, resolveColorScheme } from './themeLogic';

export { THEME_STORAGE_KEY, THEME_MODES, normalizeThemeMode, resolveColorScheme };

export const brand = {
  primary: '#22C55E',
  pressed: '#16A34A',
  light: '#4ADE80',
  soft: '#F0FDF4',
  deep: '#166534',
  onPrimary: '#000000', // Black text on green buttons for WCAG AAA contrast
};

export const neutral = {
  black: '#000000',
  950: '#0A0A0A',
  900: '#171717',
  800: '#262626',
  700: '#404040',
  600: '#525252',
  500: '#737373',
  400: '#A3A3A3',
  300: '#D4D4D4',
  200: '#E5E5E5',
  100: '#F4F4F5',
  50: '#FAFAFA',
  white: '#FFFFFF',
};

export const nutrition = {
  protein: '#EF4444',
  carbs: '#EAB308',
  fat: '#3B82F6',
  fiber: '#22A06B',
  sugar: '#EC4899',
  sodium: '#8B5CF6',
  calories: '#22C55E',
};

export const lightNutritionText = {
  protein: '#B91C1C',
  carbs: '#A16207',
  fat: '#1D4ED8',
  fiber: '#15803D',
  sugar: '#BE185D',
  sodium: '#6D28D9',
  calories: '#166534',
};

export const darkNutritionText = {
  protein: '#F87171',
  carbs: '#FACC15',
  fat: '#60A5FA',
  fiber: '#4ADE80',
  sugar: '#F472B6',
  sodium: '#A78BFA',
  calories: '#4ADE80',
};

export const plateSlices = ['#22C55E', '#3B82F6', '#EAB308', '#EF4444', '#8B5CF6', '#EC4899'];

export const lightStatus = {
  success: '#16A34A',
  successBg: '#DCFCE7',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  error: '#DC2626',
  errorBg: '#FEE2E2',
  info: '#2563EB',
  infoBg: '#DBEAFE',
};

export const darkStatus = {
  success: '#4ADE80',
  successBg: '#14532D',
  warning: '#FBBF24',
  warningBg: '#713F12',
  error: '#F87171',
  errorBg: '#7F1D1D',
  info: '#60A5FA',
  infoBg: '#1E3A8A',
};

export const lightTheme = {
  background: '#F7F7F8',
  surface: '#FFFFFF',
  elevated: '#FFFFFF',
  surfaceTranslucent: 'rgba(255,255,255,0.86)',
  text: '#171717',
  textSecondary: '#525252',
  textSubtle: '#404040',
  textMuted: '#595959',
  border: 'rgba(23,23,23,0.09)',
  borderDashed: 'rgba(23,23,23,0.18)',
  divider: 'rgba(23,23,23,0.08)',
  track: 'rgba(23,23,23,0.08)',
  primary: '#22C55E',
  primaryPressed: '#16A34A',
  onPrimary: '#000000',
  accentText: '#166534', // Green Deep on light surfaces
  accentSurface: '#F0FDF4',
  shadowColor: '#000000',
  glow: {
    hero: ['rgba(34,197,94,0.18)', 'rgba(240,253,244,0.65)', 'rgba(255,255,255,0)'],
    heroBloom: '#22C55E',
    heroBloomOpacity: 0.20,
    heroBorder: 'rgba(22,163,74,0.28)',
    ringCore: '#22C55E',
    ringHalo: 'rgba(34,197,94,0.22)',
    activeTab: 'rgba(34,197,94,0.16)',
    activeTabBorder: 'rgba(22,163,74,0.24)',
    ambient: '#22C55E',
    ambientOpacity: 0.06,
    shadow: '#16A34A',
  },
  glass: {
    intensity: 44,
    iosTint: 'systemUltraThinMaterialLight',
    iosCardTint: 'systemUltraThinMaterialLight',
    tint: 'light',
    surface: 'rgba(255,255,255,0.62)',
    androidSurface: 'rgba(255,255,255,0.82)',
    solidFallback: '#FFFFFF',
    border: 'rgba(15,23,42,0.09)',
    outerShadow: [
      { offsetX: 0, offsetY: 6, blurRadius: 20, spreadDistance: -2, color: 'rgba(0,0,0,0.10)' },
    ],
    insetShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.90)', inset: true },
      { offsetX: 0, offsetY: -0.5, blurRadius: 0, spreadDistance: 0, color: 'rgba(15,23,42,0.06)', inset: true },
    ],
    activePillShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.85)', inset: true },
    ],
    pillBg: 'rgba(255,255,255,0.72)',
  },
  liquid: {
    border: 'rgba(15,23,42,0.10)',
    track: 'rgba(15,23,42,0.06)',
    pillActive: '#FFFFFF',
    pillBorder: 'rgba(15,23,42,0.08)',
    cardInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.95)', inset: true },
    ],
    controlShadow: [
      { offsetX: 0, offsetY: 2, blurRadius: 8, spreadDistance: -2, color: 'rgba(0,0,0,0.08)' },
    ],
    controlInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.90)', inset: true },
      { offsetX: 0, offsetY: -0.5, blurRadius: 0, spreadDistance: 0, color: 'rgba(15,23,42,0.05)', inset: true },
    ],
    primaryInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.38)', inset: true },
      { offsetX: 0, offsetY: -1, blurRadius: 0, spreadDistance: 0, color: 'rgba(0,0,0,0.10)', inset: true },
    ],
    pillShadow: [
      { offsetX: 0, offsetY: 2, blurRadius: 6, spreadDistance: -1, color: 'rgba(0,0,0,0.10)' },
    ],
  },
  status: lightStatus,
  tone: {
    neutral: { fg: '#525252', bg: '#F4F4F5' },
    ok: { fg: '#16A34A', bg: '#DCFCE7' },
    info: { fg: '#2563EB', bg: '#DBEAFE' },
    warn: { fg: '#B45309', bg: '#FEF3C7' },
    danger: { fg: '#DC2626', bg: '#FEE2E2' },
    accent: { fg: '#166534', bg: '#F0FDF4' },
  },
  tabBar: {
    activePill: 'rgba(34,197,94,0.14)',
    activeIcon: '#166534',
    inactiveIcon: '#737373',
  },
  onboarding: {
    stepHues: ['#22C55E', '#10B981', '#3B82F6', '#EAB308', '#EF4444', '#8B5CF6', '#22C55E', '#14B8A6'],
    glowOpacity: 0.18,
  },
  nutrition,
  nutritionText: lightNutritionText,
};

export const darkTheme = {
  background: '#050505',
  surface: '#141414',
  elevated: '#1B1B1B',
  surfaceTranslucent: 'rgba(255,255,255,0.05)',
  text: '#FFFFFF',
  textSecondary: '#A3A3A3',
  textSubtle: '#D4D4D4',
  textMuted: '#8E8E8E',
  border: 'rgba(255,255,255,0.08)',
  borderDashed: 'rgba(255,255,255,0.14)',
  divider: 'rgba(255,255,255,0.08)',
  track: 'rgba(255,255,255,0.10)',
  primary: '#22C55E',
  primaryPressed: '#16A34A',
  onPrimary: '#000000',
  accentText: '#4ADE80',
  accentSurface: 'rgba(34,197,94,0.16)',
  shadowColor: '#000000',
  glow: {
    hero: ['rgba(34,197,94,0.26)', 'rgba(34,197,94,0.08)', 'rgba(20,20,20,0)'],
    heroBloom: '#22C55E',
    heroBloomOpacity: 0.34,
    heroBorder: 'rgba(74,222,128,0.32)',
    ringCore: '#4ADE80',
    ringHalo: 'rgba(74,222,128,0.28)',
    activeTab: 'rgba(34,197,94,0.22)',
    activeTabBorder: 'rgba(74,222,128,0.30)',
    ambient: '#22C55E',
    ambientOpacity: 0.11,
    shadow: '#22C55E',
  },
  glass: {
    intensity: 38,
    iosTint: 'systemUltraThinMaterialDark',
    iosCardTint: 'systemUltraThinMaterialDark',
    tint: 'dark',
    surface: 'rgba(20,22,21,0.46)',
    androidSurface: 'rgba(20,22,21,0.78)',
    solidFallback: '#1B1B1B',
    border: 'rgba(255,255,255,0.14)',
    outerShadow: [
      { offsetX: 0, offsetY: 8, blurRadius: 24, spreadDistance: -2, color: 'rgba(0,0,0,0.48)' },
    ],
    insetShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.22)', inset: true },
      { offsetX: 0, offsetY: -0.5, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.06)', inset: true },
    ],
    activePillShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.26)', inset: true },
    ],
    pillBg: 'rgba(255,255,255,0.08)',
  },
  liquid: {
    border: 'rgba(255,255,255,0.13)',
    track: 'rgba(255,255,255,0.05)',
    pillActive: 'rgba(255,255,255,0.12)',
    pillBorder: 'rgba(255,255,255,0.16)',
    cardInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.07)', inset: true },
    ],
    controlShadow: [
      { offsetX: 0, offsetY: 4, blurRadius: 12, spreadDistance: -2, color: 'rgba(0,0,0,0.34)' },
    ],
    controlInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.16)', inset: true },
      { offsetX: 0, offsetY: -0.5, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.04)', inset: true },
    ],
    primaryInset: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 'rgba(255,255,255,0.34)', inset: true },
      { offsetX: 0, offsetY: -1, blurRadius: 0, spreadDistance: 0, color: 'rgba(0,0,0,0.14)', inset: true },
    ],
    pillShadow: [
      { offsetX: 0, offsetY: 2, blurRadius: 8, spreadDistance: -1, color: 'rgba(0,0,0,0.35)' },
    ],
  },
  status: darkStatus,
  tone: {
    neutral: { fg: '#D4D4D4', bg: '#252525' },
    ok: { fg: '#4ADE80', bg: '#14532D' },
    info: { fg: '#60A5FA', bg: '#1E3A8A' },
    warn: { fg: '#FBBF24', bg: '#713F12' },
    danger: { fg: '#F87171', bg: '#7F1D1D' },
    accent: { fg: '#4ADE80', bg: '#052E16' },
  },
  tabBar: {
    activePill: 'rgba(34,197,94,0.18)',
    activeIcon: '#22C55E',
    inactiveIcon: '#7A7A7A',
  },
  onboarding: {
    stepHues: ['#22C55E', '#10B981', '#3B82F6', '#EAB308', '#EF4444', '#8B5CF6', '#22C55E', '#14B8A6'],
    glowOpacity: 0.30,
  },
  nutrition,
  nutritionText: darkNutritionText,
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 };
export const MIN_TOUCH = 48;

export const elevation = {
  none: { shadowOpacity: 0, elevation: 0 },
  card: { shadowColor: '#000000', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  raised: { shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  floatingDark: { shadowColor: '#000000', shadowOpacity: 0.55, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  floatingLight: { shadowColor: '#000000', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  heroGlow: { shadowOpacity: 0.24, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
};

export const motion = {
  enter: 340,
  exit: 220, // ~35% shorter than entrance
  move: 260,
  stagger: 60,
  ringFill: 650,
  barFill: 500,
  pressScale: 0.97,
  pressIn: 110,
  pressOut: 140,
  popoverStart: 0.95,
  pulse: 180,
  tabIcon: 200,
  tabIconExit: 160,
  tabPress: 150,
  tabNod: 220,
  spring: { damping: 16, stiffness: 260, mass: 0.8 },
  springBouncy: { damping: 12, stiffness: 220, mass: 0.7 },
};

// Sizes never drop below 12; numbers use tabular figures so totals do not jitter.
export const type = {
  hero: { fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -1.0 },
  display: { fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  section: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  number: { fontSize: 17, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
};

// Backwards-compatible static tokens for un-migrated screens until Phase 2 adopts useTheme().
export const color = {
  ...lightTheme,
  ink: lightTheme.text,
  inkMuted: lightTheme.textSubtle,
  inkFaint: lightTheme.textSecondary,
  emerald: lightTheme.accentText,
  emeraldPressed: brand.pressed,
  onEmerald: lightTheme.onPrimary,
  warn: lightTheme.tone.warn.fg,
  danger: lightTheme.status.error,
  info: lightTheme.status.info,
  ok: lightTheme.status.success,
  track: lightTheme.track,
};
export const tone = lightTheme.tone;
export const status = lightStatus;

const buildTheme = (mode, setMode, systemScheme) => {
  const scheme = resolveColorScheme(mode, systemScheme);
  const isDark = scheme === 'dark';
  const colors = isDark ? darkTheme : lightTheme;
  return {
    mode,
    setMode,
    scheme,
    isDark,
    colors,
    brand,
    neutral,
    nutrition,
    nutritionText: colors.nutritionText,
    plateSlices,
    status: colors.status,
    tone: colors.tone,
    glow: colors.glow,
    glass: colors.glass,
    liquid: colors.liquid,
    onboarding: colors.onboarding,
    space,
    radius,
    type,
    elevation,
    motion,
    MIN_TOUCH,
  };
};

const defaultValue = buildTheme('system', () => {}, 'light');
const ThemeContext = createContext(defaultValue);

export const ThemeProvider = ({ children, initialMode = 'system' }) => {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState(() => normalizeThemeMode(initialMode));

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (!cancelled && saved) setModeState(normalizeThemeMode(saved));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const setMode = useCallback((next) => {
    const normalized = normalizeThemeMode(next);
    setModeState(normalized);
    AsyncStorage.setItem(THEME_STORAGE_KEY, normalized).catch(() => {});
  }, []);

  const value = useMemo(() => buildTheme(mode, setMode, systemScheme), [mode, setMode, systemScheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
