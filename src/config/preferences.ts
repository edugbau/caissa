import type { NotationStyle } from '../engine/notation';
import type { SoundPackId } from './sounds';

export type TextScaleOption = 'normal' | 'large' | 'xlarge';
export type CoachFontOption = 'editorial' | 'sans';
export type HighlightStyleOption = 'tint' | 'ring' | 'corners';
export type CoachModeOption = 'direct' | 'socratic';

export interface AnalysisPreferences {
  engineEnabled: boolean;
  /** Number of MultiPV lines Stockfish calculates (1..5) */
  multiPv: number;
  /** Number of best-move arrows drawn on the board (0..5) */
  arrowCount: number;
  /** Local Stockfish search depth (10..20) */
  engineDepth: number;
  /** Lazy-loaded Maia-3 ONNX neural network for human ELO move probabilities */
  maia3Enabled: boolean;
  /** Direct explanation vs Socratic guided questioning */
  coachMode: CoachModeOption;
  showCoordinates: boolean;
  showQualityBadges: boolean;
  soundEnabled: boolean;
  /** Open-source sound pack ('lisp' | 'piano' | 'sfx' | 'wood') */
  soundPack: SoundPackId;
  /** Master chess sound volume percentage (0..100) */
  soundVolume: number;
  /** Board highlight style for coach target squares */
  highlightStyle: HighlightStyleOption;
  /** Accessibility reading scale for Coach & chat text */
  textScale: TextScaleOption;
  /** Coach reading font: theme editorial serif vs clean sans-serif */
  coachFont: CoachFontOption;
  /** Chess notation display style across move list, live PV, drills, and notebook */
  notationStyle: NotationStyle;
  /** Disable step playback animations & pulsing indicators */
  reduceMotion: boolean;
}

const PREFS_STORAGE_KEY = 'caissa:analysis-prefs:v1';

function detectSystemReduceMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const DEFAULT_ANALYSIS_PREFS: AnalysisPreferences = {
  engineEnabled: true,
  multiPv: 3,
  arrowCount: 2,
  engineDepth: 14,
  maia3Enabled: false,
  coachMode: 'direct',
  showCoordinates: true,
  showQualityBadges: true,
  soundEnabled: true,
  soundPack: 'lisp',
  soundVolume: 50,
  highlightStyle: 'tint',
  textScale: 'normal',
  coachFont: 'editorial',
  notationStyle: 'san-en',
  reduceMotion: false,
};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function loadAnalysisPrefs(): AnalysisPreferences {
  const sysReduceMotion = detectSystemReduceMotion();
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ANALYSIS_PREFS, reduceMotion: sysReduceMotion };
    const parsed = JSON.parse(raw) as Partial<AnalysisPreferences>;
    const textScale: TextScaleOption =
      parsed.textScale === 'large' || parsed.textScale === 'xlarge' ? parsed.textScale : 'normal';
    const coachFont: CoachFontOption = parsed.coachFont === 'sans' ? 'sans' : 'editorial';
    const notationStyle: NotationStyle =
      parsed.notationStyle === 'san-es' || parsed.notationStyle === 'figurine'
        ? parsed.notationStyle
        : 'san-en';
    const highlightStyle: HighlightStyleOption =
      parsed.highlightStyle === 'ring' || parsed.highlightStyle === 'corners'
        ? parsed.highlightStyle
        : 'tint';
    const coachMode: CoachModeOption = parsed.coachMode === 'socratic' ? 'socratic' : 'direct';
    const soundPack: SoundPackId =
      parsed.soundPack === 'piano' ||
      parsed.soundPack === 'sfx' ||
      parsed.soundPack === 'wood'
        ? parsed.soundPack
        : 'lisp';
    return {
      engineEnabled:
        typeof parsed.engineEnabled === 'boolean'
          ? parsed.engineEnabled
          : DEFAULT_ANALYSIS_PREFS.engineEnabled,
      multiPv: clampInt(parsed.multiPv, 1, 5, DEFAULT_ANALYSIS_PREFS.multiPv),
      arrowCount: clampInt(parsed.arrowCount, 0, 5, DEFAULT_ANALYSIS_PREFS.arrowCount),
      engineDepth: clampInt(parsed.engineDepth, 10, 20, DEFAULT_ANALYSIS_PREFS.engineDepth),
      maia3Enabled:
        typeof parsed.maia3Enabled === 'boolean'
          ? parsed.maia3Enabled
          : DEFAULT_ANALYSIS_PREFS.maia3Enabled,
      coachMode,
      showCoordinates:
        typeof parsed.showCoordinates === 'boolean'
          ? parsed.showCoordinates
          : DEFAULT_ANALYSIS_PREFS.showCoordinates,
      showQualityBadges:
        typeof parsed.showQualityBadges === 'boolean'
          ? parsed.showQualityBadges
          : DEFAULT_ANALYSIS_PREFS.showQualityBadges,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_ANALYSIS_PREFS.soundEnabled,
      soundPack,
      soundVolume: clampInt(parsed.soundVolume, 0, 100, DEFAULT_ANALYSIS_PREFS.soundVolume),
      highlightStyle,
      textScale,
      coachFont,
      notationStyle,
      reduceMotion:
        typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : sysReduceMotion,
    };
  } catch {
    return { ...DEFAULT_ANALYSIS_PREFS, reduceMotion: sysReduceMotion };
  }
}

export function saveAnalysisPrefs(prefs: AnalysisPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function applyReadingPrefsToDocument(prefs: AnalysisPreferences): void {
  if (typeof document === 'undefined') return;
  const scaleMap: Record<TextScaleOption, string> = {
    normal: '1',
    large: '1.12',
    xlarge: '1.24',
  };
  const root = document.documentElement;
  root.style.setProperty('--coach-scale', scaleMap[prefs.textScale]);
  root.dataset.coachFont = prefs.coachFont;
  root.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
}
