export type ThemeId = 'editorial' | 'linear' | 'warm' | 'swiss';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  shortName: string;
  inspiration: string;
  isDark: boolean;
  swatchBg: string;
  swatchAccent: string;
  boardLight: string;
  boardDark: string;
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  editorial: {
    id: 'editorial',
    name: 'Editorial',
    shortName: 'Editorial',
    inspiration: 'NYT Games · Stripe Press',
    isDark: false,
    swatchBg: '#F6F3EC',
    swatchAccent: '#1C1917',
    boardLight: '#EEEED2',
    boardDark: '#769656',
  },
  linear: {
    id: 'linear',
    name: 'Precision Dark',
    shortName: 'Linear',
    inspiration: 'Linear · Raycast',
    isDark: true,
    swatchBg: '#0D0E10',
    swatchAccent: '#F4F4F5',
    boardLight: '#C8C5BE',
    boardDark: '#6A7380',
  },
  warm: {
    id: 'warm',
    name: 'Warm Studio',
    shortName: 'Studio',
    inspiration: 'Chess.com · Lichess',
    isDark: true,
    swatchBg: '#211F1C',
    swatchAccent: '#81B64C',
    boardLight: '#E8D5B7',
    boardDark: '#A87C56',
  },
  swiss: {
    id: 'swiss',
    name: 'Swiss Grid',
    shortName: 'Swiss',
    inspiration: 'Teenage Eng. · Braun',
    isDark: false,
    swatchBg: '#EAE7E0',
    swatchAccent: '#E85D04',
    boardLight: '#E5E2DA',
    boardDark: '#8C8982',
  },
};

export const THEME_ORDER: ThemeId[] = ['editorial', 'linear', 'warm', 'swiss'];

const THEME_STORAGE_KEY = 'caissa:theme:v1';

export function loadSavedTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && raw in THEMES) return raw as ThemeId;
  } catch {
    // ignore
  }
  return 'editorial';
}

export function saveTheme(theme: ThemeId): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

export function applyThemeToDocument(theme: ThemeId): void {
  document.documentElement.dataset.theme = theme;
}
