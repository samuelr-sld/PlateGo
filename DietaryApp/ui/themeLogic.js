// Pure theme mode helpers (zero React Native imports so unit tests can import directly under Node).
export const THEME_STORAGE_KEY = 'platego.theme';
export const THEME_MODES = ['system', 'light', 'dark'];

export const normalizeThemeMode = (raw) => (THEME_MODES.includes(raw) ? raw : 'system');

export const resolveColorScheme = (mode, systemScheme) => {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemScheme === 'dark' ? 'dark' : 'light';
};
