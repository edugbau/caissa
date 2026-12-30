export interface AnalysisPreferences {
  engineEnabled: boolean;
  /** Number of MultiPV lines Stockfish calculates (1..5) */
  multiPv: number;
  /** Number of best-move arrows drawn on the board (0..5) */
  arrowCount: number;
  /** Local Stockfish search depth (10..20) */
  engineDepth: number;
  showCoordinates: boolean;
  showQualityBadges: boolean;
  soundEnabled: boolean;
}

const PREFS_STORAGE_KEY = 'caissa:analysis-prefs:v1';

export const DEFAULT_ANALYSIS_PREFS: AnalysisPreferences = {
  engineEnabled: true,
  multiPv: 3,
  arrowCount: 2,
  engineDepth: 14,
  showCoordinates: true,
  showQualityBadges: true,
  soundEnabled: true,
};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function loadAnalysisPrefs(): AnalysisPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_ANALYSIS_PREFS;
    const parsed = JSON.parse(raw) as Partial<AnalysisPreferences>;
    return {
      engineEnabled:
        typeof parsed.engineEnabled === 'boolean'
          ? parsed.engineEnabled
          : DEFAULT_ANALYSIS_PREFS.engineEnabled,
      multiPv: clampInt(parsed.multiPv, 1, 5, DEFAULT_ANALYSIS_PREFS.multiPv),
      arrowCount: clampInt(parsed.arrowCount, 0, 5, DEFAULT_ANALYSIS_PREFS.arrowCount),
      engineDepth: clampInt(parsed.engineDepth, 10, 20, DEFAULT_ANALYSIS_PREFS.engineDepth),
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
    };
  } catch {
    return DEFAULT_ANALYSIS_PREFS;
  }
}

export function saveAnalysisPrefs(prefs: AnalysisPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}
