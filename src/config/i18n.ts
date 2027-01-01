import type { AIProviderId, MoveQuality } from '../types/chess';

export type Language = 'en' | 'es';

const LANG_STORAGE_KEY = 'caissa:language:v1';

/**
 * Pure helper to determine initial language from a list of BCP-47 locales.
 * Uses Spanish when the user's primary preferred language is Spanish; defaults to English.
 */
export function detectLanguageFromList(locales: readonly string[]): Language {
  for (const loc of locales) {
    const normalized = loc.trim().toLowerCase();
    if (!normalized) continue;
    if (normalized === 'es' || normalized.startsWith('es-')) return 'es';
    // First recognized non-Spanish primary preference falls back to English default
    return 'en';
  }
  return 'en';
}

export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  const list =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator.language
        ? [navigator.language]
        : [];
  return detectLanguageFromList(list);
}

export function loadSavedLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === 'en' || stored === 'es') return stored;
  } catch {
    // ignore
  }
  return detectBrowserLanguage();
}

export function saveLanguage(lang: Language): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export function applyLanguageToDocument(lang: Language): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title =
    lang === 'es'
      ? 'cAIssa · Análisis y Coach de Ajedrez'
      : 'cAIssa · Chess Analysis & AI Coach';
}

export interface TranslationDict {
  header: {
    lichessLink: string;
    switchThemeTitle: string;
    analyze: string;
    stockfish: string;
    analyzeTitle: string;
    toggleArrows: string;
    muteSounds: string;
    enableSounds: string;
    aiSettingsTitle: string;
    switchLanguageTitle: string;
    menuTitle: string;
    importBtn: string;
    notebookTitle: string;
  };
  popover: {
    themeSection: string;
    languageSection: string;
    engineSection: string;
    localEngineToggle: string;
    arrowsLabel: string;
    arrowsOff: string;
    multiPvLabel: string;
    depthLabel: string;
    boardSection: string;
    badgesToggle: string;
    coordinatesToggle: string;
    soundsToggle: string;
    soundPackLabel: string;
    soundPackOptions: Record<'lisp' | 'piano' | 'sfx' | 'wood', string>;
    soundVolumeLabel: string;
    highlightStyleLabel: string;
    highlightStyleOptions: Record<'tint' | 'ring' | 'corners', string>;
    readingSection: string;
    textSizeLabel: string;
    textSizeOptions: Record<'normal' | 'large' | 'xlarge', string>;
    fontLabel: string;
    fontOptions: Record<'editorial' | 'sans', string>;
    reduceMotionToggle: string;
    openAiSettings: string;
  };
  board: {
    evalTitle: string;
    whatIfTag: string;
    pvTag: string;
    calculating: string;
    askCaissa: string;
    backToGame: string;
    firstMove: string;
    prevMove: string;
    nextMove: string;
    lastMove: string;
    keyMoment: string;
    keyMomentTitle: string;
    flipBoard: string;
  };
  review: {
    tabReview: string;
    tabMoves: string;
    tabEngine: string;
    engineOffHint: string;
    engineDepthLabel: (depth: number) => string;
    bestBeforeLabel: string;
    previewBetterTitle: string;
    startPositionPrompt: string;
    winLoss: (loss: string) => string;
    bestLabel: string;
    explain: string;
    reExplain: string;
    retryMistakeBtn: string;
    retryMistakeTitle: string;
    statusStockfish: string;
    statusStreaming: string;
    stop: string;
    clickMoveHint: string;
    connectKeyTitle: string;
    connectKeyDesc: string;
    configureBtn: string;
    emptyCoachHint: (elo: number) => string;
    quickQuestions: [string, string, string];
    askPlaceholder: string;
    send: string;
    noLinesYet: string;
    verifiedFactsTitle: string;
    phaseLabel: string;
    materialLabel: string;
    materialShort: (white: number, black: number) => string;
    hangingLabel: string;
    none: string;
    refutationLabel: string;
    whatIfQuestion: (san: string) => string;
    copyPromptTitle: string;
    copyPromptBtn: string;
    copiedPromptBtn: string;
    statusToolRunning: (moves: string) => string;
    stepLabel: (index: number) => string;
    betterPlanHeading: string;
    previewLineBtn: string;
    hintLabel: string;
    showHintBtn: string;
    revealSolutionBtn: string;
    showAnnotationsBtn: string;
    clearAnnotationsBtn: string;
    walkthroughBanner: string;
    saveToNotebookBtn: string;
    savedToNotebookBtn: string;
    expandLinesTitle: string;
    collapseLinesTitle: string;
    stepPrevTitle: string;
    stepNextTitle: string;
    replayStepTitle: string;
    clearChatTitle: string;
    retryReplyTitle: string;
    jumpToMoveBtn: (label: string) => string;
    quickModelTitle: string;
    quickModelAllSettings: string;
    thinkingStockfish: string;
    thinkingWriting: string;
  };
  notebook: {
    title: string;
    subtitle: string;
    storageFs: (dir: string) => string;
    storageBrowser: string;
    loggedCount: (n: number) => string;
    dueCount: (n: number) => string;
    drillDueBtn: (n: number) => string;
    drillAllBtn: (n: number) => string;
    importGameMistakesBtn: string;
    importingMistakes: string;
    noMistakesInGame: string;
    patternsHeading: string;
    allPatternsBtn: string;
    emptyTitle: string;
    emptyDesc: string;
    betterLabel: string;
    practiceBtn: string;
    deleteTitle: string;
    solvedBadge: (solved: number, attempts: number) => string;
    dueBadge: string;
    drillTag: (idx: number, total: number) => string;
    drillPrompt: (moveLabel: string) => string;
    drillPlayingAs: (side: 'white' | 'black') => string;
    drillChecking: string;
    drillRepeatedBlunder: (san: string) => string;
    drillWrong: (playedSan: string, evalText?: string) => string;
    drillGoodAlt: (playedSan: string, bestSan: string) => string;
    drillSolved: (bestSan: string) => string;
    drillRevealed: (bestSan: string) => string;
    drillHintBtn: string;
    drillRevealBtn: string;
    drillNextBtn: string;
    drillFinishBtn: string;
    drillExitBtn: string;
    drillReturnAnalysis: string;
    drillPlayedInGame: string;
  };
  qualities: Record<MoveQuality, { label: string; shortLabel: string }>;
  phases: Record<'opening' | 'middlegame' | 'endgame', string>;
  importModal: {
    title: string;
    tabUser: string;
    tabUrl: string;
    tabPgn: string;
    userPlaceholder: string;
    searchBtn: string;
    noGamesFound: string;
    urlPlaceholder: string;
    loadGameBtn: string;
    pgnPlaceholder: string;
    loadPgnBtn: string;
    samplesHeading: string;
    sampleClubTitle: string;
    sampleClubDesc: string;
    sampleOperaTitle: string;
    sampleOperaDesc: string;
  };
  settingsModal: {
    title: string;
    subtitle: string;
    providerLabel: string;
    apiKeyLabel: string;
    optional: string;
    modelLabel: string;
    baseUrlLabel: string;
    eloLabel: string;
    languageLabel: string;
    privacyNotice: string;
    cancel: string;
    save: string;
    localCliLabel: string;
    localCliChecking: string;
    localCliUnavailable: string;
    localCliInstalled: string;
    localCliMissing: string;
    localCliInstallHint: string;
    localCliLoginHint: string;
    localCliModelOptional: string;
    effortLabel: string;
    effortNames: Record<'low' | 'medium' | 'high' | 'xhigh', string>;
    providerHints: Record<AIProviderId, { hint: string; keyPlaceholder: string }>;
  };
  errors: {
    missingKey: (providerName: string) => string;
    missingModel: string;
    invalidLichessUrl: string;
    gameNotFound: (id: string) => string;
    lichessHttpError: (status: number) => string;
    emptyUsername: string;
    userNotFound: (user: string) => string;
    invalidPgn: string;
    stockfishAnalysisError: string;
    coachError: string;
    followUpError: string;
  };
}

export const TRANSLATIONS: Record<Language, TranslationDict> = {
  en: {
    header: {
      lichessLink: 'Lichess',
      switchThemeTitle: 'Switch visual theme',
      analyze: 'Analyze game',
      stockfish: 'Re-analyze',
      analyzeTitle: 'Analyze full game locally with Stockfish 19',
      toggleArrows: 'Show/hide arrows',
      muteSounds: 'Mute sounds',
      enableSounds: 'Enable sounds',
      aiSettingsTitle: 'AI Settings (API Key)',
      switchLanguageTitle: 'Switch interface & Coach language',
      menuTitle: 'Board & engine settings',
      importBtn: 'Import',
      notebookTitle: 'Mistake notebook & practice drills',
    },
    popover: {
      themeSection: 'Theme',
      languageSection: 'Language',
      engineSection: 'Stockfish 19 (Local)',
      localEngineToggle: 'Live analysis',
      arrowsLabel: 'Best move arrows',
      arrowsOff: 'Off',
      multiPvLabel: 'Multiple lines',
      depthLabel: 'Search depth',
      boardSection: 'Board',
      badgesToggle: 'Move quality badges',
      coordinatesToggle: 'Coordinates',
      soundsToggle: 'Move sounds',
      soundPackLabel: 'Sound pack',
      soundPackOptions: { lisp: 'Lisp', piano: 'Piano', sfx: 'Classic SFX', wood: 'Wood' },
      soundVolumeLabel: 'Sound volume',
      highlightStyleLabel: 'Square highlights',
      highlightStyleOptions: { tint: 'Soft tint', ring: 'Ring', corners: 'Corners' },
      readingSection: 'Reading & Accessibility',
      textSizeLabel: 'Text size',
      textSizeOptions: { normal: 'Normal', large: 'Large', xlarge: 'Extra' },
      fontLabel: 'Coach font',
      fontOptions: { editorial: 'Editorial', sans: 'Clean Sans' },
      reduceMotionToggle: 'Reduce animations',
      openAiSettings: 'AI Provider & API Key…',
    },
    board: {
      evalTitle: 'Stockfish evaluation',
      whatIfTag: 'What if…',
      pvTag: 'Engine line',
      calculating: 'calculating…',
      askCaissa: 'Ask cAIssa',
      backToGame: 'Back',
      firstMove: 'Start',
      prevMove: 'Previous (←)',
      nextMove: 'Next (→)',
      lastMove: 'End',
      keyMoment: 'Key moment',
      keyMomentTitle: 'Jump to next mistake, blunder, or key moment',
      flipBoard: 'Flip board (F)',
    },
    review: {
      tabReview: 'Coach',
      tabMoves: 'Moves',
      tabEngine: 'Facts',
      engineOffHint: 'Local Stockfish is paused. Toggle the switch above to evaluate.',
      engineDepthLabel: (d) => `depth ${d}`,
      bestBeforeLabel: 'Better was',
      previewBetterTitle: 'Preview what you could have played instead',
      startPositionPrompt: 'Starting position. Step forward to begin the review.',
      winLoss: (loss) => `Δ −${loss}% win`,
      bestLabel: 'Best:',
      explain: 'Explain',
      reExplain: 'Re-explain',
      retryMistakeBtn: 'Retry',
      retryMistakeTitle: 'Retry this mistake on the board without spoilers',
      statusStockfish: 'Stockfish…',
      statusStreaming: 'Writing…',
      stop: 'Stop',
      clickMoveHint: 'Preview this move on the board',
      connectKeyTitle: 'Connect an AI provider',
      connectKeyDesc:
        'Stockfish 19 runs locally for free. Add Gemini, OpenAI, Claude, OpenRouter, or Ollama for coaching explanations.',
      configureBtn: 'Configure',
      emptyCoachHint: (elo) =>
        `Ready for ~${elo} ELO coaching. Use Explain above or ask a specific question below.`,
      quickQuestions: [
        'What was the plan here?',
        'Why is the engine move better?',
        'Explain it simpler',
      ],
      askPlaceholder: 'Ask about this position…',
      send: 'Send',
      noLinesYet: 'Select a move to inspect engine lines.',
      verifiedFactsTitle: 'Position facts',
      phaseLabel: 'Phase',
      materialLabel: 'Material balance',
      materialShort: (w, b) => `W ${w} / B ${b}`,
      hangingLabel: 'Hanging pieces',
      none: 'None',
      refutationLabel: 'Refutation',
      whatIfQuestion: (san) => `What happens if I play ${san} in this position?`,
      copyPromptTitle: 'Copy Stockfish-verified prompt to paste into ChatGPT / Claude / Gemini web',
      copyPromptBtn: 'Copy prompt',
      copiedPromptBtn: 'Copied!',
      statusToolRunning: (label) => `Checking ${label}…`,
      stepLabel: (idx) => `Step ${idx + 1}`,
      betterPlanHeading: 'Better plan',
      previewLineBtn: 'Show on board',
      hintLabel: 'Hint',
      showHintBtn: 'Try hint first',
      revealSolutionBtn: 'Show full breakdown',
      showAnnotationsBtn: 'Show on board',
      clearAnnotationsBtn: 'Reset board',
      walkthroughBanner: 'Coach step',
      saveToNotebookBtn: 'Save to notebook',
      savedToNotebookBtn: 'Saved in notebook',
      expandLinesTitle: 'Show all engine lines',
      collapseLinesTitle: 'Show top line only',
      stepPrevTitle: 'Previous step (←)',
      stepNextTitle: 'Next step (→)',
      replayStepTitle: 'Replay sequence',
      clearChatTitle: 'Clear chat for this move',
      retryReplyTitle: 'Regenerate this reply',
      jumpToMoveBtn: (label) => `Go to ${label}`,
      quickModelTitle: 'Switch AI model or effort',
      quickModelAllSettings: 'Provider & API Key settings…',
      thinkingStockfish: 'Analyzing lines with Stockfish 19…',
      thinkingWriting: 'Drafting coaching explanation…',
    },
    notebook: {
      title: 'Mistake Notebook',
      subtitle: 'Saved blunders, recurring patterns, and spaced drills.',
      storageFs: (dir) => dir,
      storageBrowser: 'Browser storage',
      loggedCount: (n) => `${n} logged`,
      dueCount: (n) => `${n} due`,
      drillDueBtn: (n) => `Drill due (${n})`,
      drillAllBtn: (n) => `Practice all (${n})`,
      importGameMistakesBtn: 'Import game mistakes',
      importingMistakes: 'Scanning with Stockfish…',
      noMistakesInGame: 'No blunders, mistakes, or misses found in this game.',
      patternsHeading: 'Recurring patterns',
      allPatternsBtn: 'All',
      emptyTitle: 'No mistakes saved yet',
      emptyDesc:
        'Save a mistake during review, import mistakes from the current game, or scan your last 15–25 games.',
      betterLabel: 'Better:',
      practiceBtn: 'Practice',
      deleteTitle: 'Remove from notebook',
      solvedBadge: (s, a) => `${s}/${a} solved`,
      dueBadge: 'Due',
      drillTag: (idx, total) => `Drill ${idx + 1}/${total}`,
      drillPrompt: (moveLabel) => `Find a better move than ${moveLabel}`,
      drillPlayingAs: (side) => (side === 'white' ? 'White to move' : 'Black to move'),
      drillChecking: 'Checking move with Stockfish…',
      drillRepeatedBlunder: (san) => `You played ${san} in the game. Try a different idea.`,
      drillWrong: (san, evalText) =>
        evalText ? `${san} still loses ground (${evalText}). Try again.` : `${san} is not strong enough. Try again.`,
      drillGoodAlt: (played, best) => `Sound move! ${played} avoids the blunder (engine #1: ${best}).`,
      drillSolved: (best) => `Spot on! ${best} fixes the mistake.`,
      drillRevealed: (best) => `Solution: ${best}`,
      drillHintBtn: 'Show hint',
      drillRevealBtn: 'Show solution',
      drillNextBtn: 'Next mistake',
      drillFinishBtn: 'Finish drill',
      drillExitBtn: 'Exit drill',
      drillReturnAnalysis: 'Back to game analysis',
      drillPlayedInGame: 'In the game you played',
    },
    qualities: {
      book: { label: 'Book', shortLabel: 'Book' },
      brilliant: { label: 'Brilliant', shortLabel: 'Brilliant' },
      great: { label: 'Great', shortLabel: 'Great' },
      best: { label: 'Best', shortLabel: 'Best' },
      excellent: { label: 'Excellent', shortLabel: 'Excellent' },
      good: { label: 'Good', shortLabel: 'Good' },
      inaccuracy: { label: 'Inaccuracy', shortLabel: 'Inaccuracy' },
      mistake: { label: 'Mistake', shortLabel: 'Mistake' },
      miss: { label: 'Miss', shortLabel: 'Miss' },
      blunder: { label: 'Blunder', shortLabel: 'Blunder' },
    },
    phases: {
      opening: 'Opening',
      middlegame: 'Middlegame',
      endgame: 'Endgame',
    },
    importModal: {
      title: 'Import game',
      tabUser: 'Lichess user',
      tabUrl: 'Lichess URL',
      tabPgn: 'PGN',
      userPlaceholder: 'Lichess username (e.g. DrNykterstein)',
      searchBtn: 'Search',
      noGamesFound: 'No recent public games found for this user.',
      urlPlaceholder: 'https://lichess.org/abcdefgh',
      loadGameBtn: 'Load game',
      pgnPlaceholder: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...',
      loadPgnBtn: 'Load PGN',
      samplesHeading: 'Sample games',
      sampleClubTitle: 'Club Italian (~1200 ELO)',
      sampleClubDesc: 'Instructive mistakes & tactics',
      sampleOperaTitle: 'The Opera Game (Morphy)',
      sampleOperaDesc: 'Classic sacrifices & king attack',
    },
    settingsModal: {
      title: 'AI Settings',
      subtitle: 'Connect any provider with your own API Key (BYOK).',
      providerLabel: 'Provider',
      apiKeyLabel: 'API Key',
      optional: '(optional)',
      modelLabel: 'Model',
      baseUrlLabel: 'Base URL',
      eloLabel: 'Target level (ELO)',
      languageLabel: 'Language',
      privacyNotice:
        'Your API Key is stored only in your browser’s localStorage and sent directly to your chosen provider.',
      cancel: 'Cancel',
      save: 'Save',
      localCliLabel: 'Official subscription CLI (runs on this server)',
      localCliChecking: 'Checking installed CLIs…',
      localCliUnavailable:
        'Local CLI bridge is only available when running cAIssa with `npm run dev` or `npm run preview`.',
      localCliInstalled: 'Installed',
      localCliMissing: 'Not installed',
      localCliInstallHint: 'Install & log in on the host running cAIssa:',
      localCliLoginHint: 'Make sure you signed in once on the host:',
      localCliModelOptional: 'Model',
      effortLabel: 'Reasoning effort',
      effortNames: { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' },
      providerHints: {
        'local-cli': {
          hint: 'Uses your Antigravity (agy), Claude Pro, ChatGPT Plus/Pro, or Google/Gemini subscription via its official CLI. No API key needed.',
          keyPlaceholder: '(no API key needed)',
        },
        openai: {
          hint: 'Fast and affordable with gpt-4o-mini / gpt-4.1-mini.',
          keyPlaceholder: 'sk-...',
        },
        gemini: {
          hint: 'Great quality/cost ratio (free tier available in Google AI Studio).',
          keyPlaceholder: 'AIza...',
        },
        anthropic: {
          hint: 'Very clear, pedagogical chess explanations.',
          keyPlaceholder: 'sk-ant-...',
        },
        openrouter: {
          hint: 'One API Key for dozens of models.',
          keyPlaceholder: 'sk-or-v1-...',
        },
        ollama: {
          hint: '100% private & free locally. Set OLLAMA_ORIGINS="*" if browser CORS is blocked.',
          keyPlaceholder: '(no API key needed)',
        },
        custom: {
          hint: 'Any OpenAI-compatible /chat/completions endpoint (Groq, DeepSeek, LM Studio…).',
          keyPlaceholder: 'Provider API Key...',
        },
      },
    },
    errors: {
      missingKey: (name) => `Configure your ${name} API Key first in AI Settings.`,
      missingModel: 'Enter a model name to use.',
      invalidLichessUrl: 'Could not recognize a valid Lichess game URL or ID (e.g. lichess.org/abc12345).',
      gameNotFound: (id) => `Game "${id}" was not found on Lichess (or is private).`,
      lichessHttpError: (status) => `Lichess API error (HTTP ${status}).`,
      emptyUsername: 'Enter a Lichess username.',
      userNotFound: (user) => `User "${user}" not found on Lichess.`,
      invalidPgn: 'Could not parse PGN. Check that the move format is valid.',
      stockfishAnalysisError: 'Error running local Stockfish analysis.',
      coachError: 'Error contacting AI Coach.',
      followUpError: 'Error answering follow-up question.',
    },
  },
  es: {
    header: {
      lichessLink: 'Lichess',
      switchThemeTitle: 'Cambiar tema visual',
      analyze: 'Analizar partida',
      stockfish: 'Re-analizar',
      analyzeTitle: 'Analizar toda la partida con Stockfish 19 en local',
      toggleArrows: 'Mostrar/ocultar flechas',
      muteSounds: 'Silenciar sonidos',
      enableSounds: 'Activar sonidos',
      aiSettingsTitle: 'Ajustes IA (API Key)',
      switchLanguageTitle: 'Cambiar idioma de interfaz y Coach',
      menuTitle: 'Ajustes de tablero y motor',
      importBtn: 'Importar',
      notebookTitle: 'Cuaderno de errores y práctica',
    },
    popover: {
      themeSection: 'Tema',
      languageSection: 'Idioma',
      engineSection: 'Stockfish 19 (Local)',
      localEngineToggle: 'Análisis en vivo',
      arrowsLabel: 'Flechas en tablero',
      arrowsOff: 'No',
      multiPvLabel: 'Líneas múltiples',
      depthLabel: 'Profundidad',
      boardSection: 'Tablero',
      badgesToggle: 'Insignias de jugada',
      coordinatesToggle: 'Coordenadas',
      soundsToggle: 'Sonidos',
      soundPackLabel: 'Pack de sonido',
      soundPackOptions: { lisp: 'Lisp', piano: 'Piano', sfx: 'SFX clásico', wood: 'Madera' },
      soundVolumeLabel: 'Volumen',
      highlightStyleLabel: 'Resaltado de casillas',
      highlightStyleOptions: { tint: 'Suave', ring: 'Anillo', corners: 'Esquinas' },
      readingSection: 'Lectura y accesibilidad',
      textSizeLabel: 'Tamaño de texto',
      textSizeOptions: { normal: 'Normal', large: 'Grande', xlarge: 'Extra' },
      fontLabel: 'Fuente del Coach',
      fontOptions: { editorial: 'Editorial', sans: 'Sans limpia' },
      reduceMotionToggle: 'Reducir animaciones',
      openAiSettings: 'Proveedor IA y API Key…',
    },
    board: {
      evalTitle: 'Evaluación Stockfish',
      whatIfTag: '¿Y si…?',
      pvTag: 'Variante Stockfish',
      calculating: 'calculando…',
      askCaissa: 'Preguntar a cAIssa',
      backToGame: 'Volver',
      firstMove: 'Inicio',
      prevMove: 'Anterior (←)',
      nextMove: 'Siguiente (→)',
      lastMove: 'Final',
      keyMoment: 'Momento clave',
      keyMomentTitle: 'Saltar al siguiente error, blunder o momento clave',
      flipBoard: 'Girar tablero (F)',
    },
    review: {
      tabReview: 'Coach',
      tabMoves: 'Jugadas',
      tabEngine: 'Datos',
      engineOffHint: 'Stockfish local está en pausa. Activa el interruptor superior para evaluar.',
      engineDepthLabel: (d) => `prof. ${d}`,
      bestBeforeLabel: 'Mejor era',
      previewBetterTitle: 'Ver en el tablero qué podrías haber jugado',
      startPositionPrompt: 'Posición inicial. Avanza una jugada para empezar la revisión.',
      winLoss: (loss) => `Δ −${loss}% win`,
      bestLabel: 'Mejor:',
      explain: 'Explicar',
      reExplain: 'Re-explicar',
      retryMistakeBtn: 'Reintentar',
      retryMistakeTitle: 'Reintentar esta jugada en el tablero sin spoilers',
      statusStockfish: 'Stockfish…',
      statusStreaming: 'Escribiendo…',
      stop: 'Detener',
      clickMoveHint: 'Ver esta jugada en el tablero',
      connectKeyTitle: 'Conecta un proveedor de IA',
      connectKeyDesc:
        'Stockfish 19 ya corre en local gratis. Añade Gemini, OpenAI, Claude, OpenRouter u Ollama para explicaciones.',
      configureBtn: 'Configurar',
      emptyCoachHint: (elo) =>
        `Nivel configurado: ~${elo} ELO. Pulsa Explicar arriba o pregunta abajo.`,
      quickQuestions: [
        '¿Cuál era el plan aquí?',
        '¿Por qué la del motor es mejor?',
        'Más sencillo',
      ],
      askPlaceholder: 'Pregunta sobre esta posición…',
      send: 'Enviar',
      noLinesYet: 'Selecciona una jugada para ver las líneas del motor.',
      verifiedFactsTitle: 'Datos de la posición',
      phaseLabel: 'Fase',
      materialLabel: 'Balance material',
      materialShort: (w, b) => `B ${w} / N ${b}`,
      hangingLabel: 'Piezas colgadas',
      none: 'Ninguna',
      refutationLabel: 'Refutación',
      whatIfQuestion: (san) => `¿Qué pasa si en esta posición juego ${san}?`,
      copyPromptTitle: 'Copiar prompt verificado con Stockfish para pegar en ChatGPT / Claude / Gemini web',
      copyPromptBtn: 'Copiar prompt',
      copiedPromptBtn: '¡Copiado!',
      statusToolRunning: (label) => `Consultando ${label}…`,
      stepLabel: (idx) => `Paso ${idx + 1}`,
      betterPlanHeading: 'Mejor plan',
      previewLineBtn: 'Ver en tablero',
      hintLabel: 'Pista',
      showHintBtn: 'Ver pista primero',
      revealSolutionBtn: 'Ver explicación completa',
      showAnnotationsBtn: 'Ver en tablero',
      clearAnnotationsBtn: 'Restaurar tablero',
      walkthroughBanner: 'Paso del Coach',
      saveToNotebookBtn: 'Guardar en cuaderno',
      savedToNotebookBtn: 'Guardado en cuaderno',
      expandLinesTitle: 'Ver todas las líneas del motor',
      collapseLinesTitle: 'Ver solo la línea principal',
      stepPrevTitle: 'Paso anterior (←)',
      stepNextTitle: 'Paso siguiente (→)',
      replayStepTitle: 'Repetir secuencia',
      clearChatTitle: 'Limpiar conversación de esta jugada',
      retryReplyTitle: 'Regenerar esta respuesta',
      jumpToMoveBtn: (label) => `Ir a ${label}`,
      quickModelTitle: 'Cambiar modelo o esfuerzo de IA',
      quickModelAllSettings: 'Ajustes de proveedor y API Key…',
      thinkingStockfish: 'Calculando líneas con Stockfish 19…',
      thinkingWriting: 'Preparando explicación…',
    },
    notebook: {
      title: 'Cuaderno de errores',
      subtitle: 'Errores guardados, patrones repetidos y práctica espaciada.',
      storageFs: (dir) => dir,
      storageBrowser: 'Almacenamiento local',
      loggedCount: (n) => `${n} guardados`,
      dueCount: (n) => `${n} pendientes`,
      drillDueBtn: (n) => `Practicar pendientes (${n})`,
      drillAllBtn: (n) => `Practicar todos (${n})`,
      importGameMistakesBtn: 'Importar errores de esta partida',
      importingMistakes: 'Analizando con Stockfish…',
      noMistakesInGame: 'No se encontraron blunders, errores ni oportunidades perdidas en esta partida.',
      patternsHeading: 'Patrones recurrentes',
      allPatternsBtn: 'Todos',
      emptyTitle: 'Todavía no hay errores guardados',
      emptyDesc:
        'Guarda un error al revisar una partida, importa los de la partida actual o escanea tus últimas 15–25 partidas.',
      betterLabel: 'Mejor:',
      practiceBtn: 'Practicar',
      deleteTitle: 'Eliminar del cuaderno',
      solvedBadge: (s, a) => `${s}/${a} resueltos`,
      dueBadge: 'Pendiente',
      drillTag: (idx, total) => `Práctica ${idx + 1}/${total}`,
      drillPrompt: (moveLabel) => `Encuentra una jugada mejor que ${moveLabel}`,
      drillPlayingAs: (side) => (side === 'white' ? 'Juegan blancas' : 'Juegan negras'),
      drillChecking: 'Comprobando jugada con Stockfish…',
      drillRepeatedBlunder: (san) => `Jugaste ${san} en la partida. Prueba otra idea.`,
      drillWrong: (san, evalText) =>
        evalText ? `${san} sigue perdiendo ventaja (${evalText}). Inténtalo de nuevo.` : `${san} no basta aquí. Inténtalo de nuevo.`,
      drillGoodAlt: (played, best) => `¡Buena jugada! ${played} evita el error (motor #1: ${best}).`,
      drillSolved: (best) => `¡Exacto! ${best} corrige el error.`,
      drillRevealed: (best) => `Solución: ${best}`,
      drillHintBtn: 'Ver pista',
      drillRevealBtn: 'Ver solución',
      drillNextBtn: 'Siguiente error',
      drillFinishBtn: 'Terminar práctica',
      drillExitBtn: 'Salir',
      drillReturnAnalysis: 'Volver al análisis de la partida',
      drillPlayedInGame: 'En la partida jugaste',
    },
    qualities: {
      book: { label: 'Libro', shortLabel: 'Libro' },
      brilliant: { label: 'Brillante', shortLabel: 'Brillante' },
      great: { label: 'Genial', shortLabel: 'Genial' },
      best: { label: 'Mejor', shortLabel: 'Mejor' },
      excellent: { label: 'Excelente', shortLabel: 'Excelente' },
      good: { label: 'Buena', shortLabel: 'Buena' },
      inaccuracy: { label: 'Imprecisión', shortLabel: 'Imprecisión' },
      mistake: { label: 'Error', shortLabel: 'Error' },
      miss: { label: 'Oportunidad perdida', shortLabel: 'Perdida' },
      blunder: { label: 'Blunder', shortLabel: 'Blunder' },
    },
    phases: {
      opening: 'Apertura',
      middlegame: 'Medio juego',
      endgame: 'Final',
    },
    importModal: {
      title: 'Importar partida',
      tabUser: 'Usuario Lichess',
      tabUrl: 'URL Lichess',
      tabPgn: 'PGN',
      userPlaceholder: 'Usuario de Lichess (ej. DrNykterstein)',
      searchBtn: 'Buscar',
      noGamesFound: 'No se encontraron partidas públicas recientes para este usuario.',
      urlPlaceholder: 'https://lichess.org/abcdefgh',
      loadGameBtn: 'Cargar partida',
      pgnPlaceholder: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...',
      loadPgnBtn: 'Cargar PGN',
      samplesHeading: 'Partidas de ejemplo',
      sampleClubTitle: 'Italiana de club (~1200 ELO)',
      sampleClubDesc: 'Errores típicos y táctica',
      sampleOperaTitle: 'La Ópera (Morphy)',
      sampleOperaDesc: 'Sacrificios y ataque al rey',
    },
    settingsModal: {
      title: 'Ajustes de IA',
      subtitle: 'Conecta cualquier proveedor con tu propia API Key.',
      providerLabel: 'Proveedor',
      apiKeyLabel: 'API Key',
      optional: '(opcional)',
      modelLabel: 'Modelo',
      baseUrlLabel: 'Base URL',
      eloLabel: 'Nivel objetivo (ELO)',
      languageLabel: 'Idioma',
      privacyNotice:
        'Tu API Key se guarda únicamente en el localStorage de tu navegador y viaja directo al proveedor elegido.',
      cancel: 'Cancelar',
      save: 'Guardar',
      localCliLabel: 'CLI oficial de tu suscripción (corre en este servidor)',
      localCliChecking: 'Detectando CLIs instaladas…',
      localCliUnavailable:
        'El puente Local CLI solo está disponible ejecutando cAIssa con `npm run dev` o `npm run preview`.',
      localCliInstalled: 'Instalada',
      localCliMissing: 'No instalada',
      localCliInstallHint: 'Instala e inicia sesión en el servidor donde corre cAIssa:',
      localCliLoginHint: 'Asegúrate de haber iniciado sesión una vez en el servidor:',
      localCliModelOptional: 'Modelo',
      effortLabel: 'Esfuerzo de razonamiento',
      effortNames: { low: 'Bajo', medium: 'Medio', high: 'Alto', xhigh: 'Extra' },
      providerHints: {
        'local-cli': {
          hint: 'Usa tu suscripción de Antigravity (agy), Claude Pro, ChatGPT Plus/Pro o Google/Gemini mediante su CLI oficial. Sin API Key.',
          keyPlaceholder: '(no hace falta API Key)',
        },
        openai: {
          hint: 'Rápido y barato con gpt-4o-mini / gpt-4.1-mini.',
          keyPlaceholder: 'sk-...',
        },
        gemini: {
          hint: 'Excelente relación calidad/precio (tiene tier gratuito en AI Studio).',
          keyPlaceholder: 'AIza...',
        },
        anthropic: {
          hint: 'Explicaciones muy pedagógicas y claras.',
          keyPlaceholder: 'sk-ant-...',
        },
        openrouter: {
          hint: 'Una sola API Key para decenas de modelos.',
          keyPlaceholder: 'sk-or-v1-...',
        },
        ollama: {
          hint: '100% privado y gratis en tu PC. Configura OLLAMA_ORIGINS="*" si pide CORS.',
          keyPlaceholder: '(no hace falta API Key)',
        },
        custom: {
          hint: 'Cualquier endpoint compatible con /chat/completions (Groq, DeepSeek, LM Studio…).',
          keyPlaceholder: 'API Key del proveedor...',
        },
      },
    },
    errors: {
      missingKey: (name) => `Configura primero tu API Key de ${name} en Ajustes IA.`,
      missingModel: 'Indica el nombre del modelo a utilizar.',
      invalidLichessUrl: 'No se reconoció un enlace o ID válido de Lichess (ej. lichess.org/abc12345).',
      gameNotFound: (id) => `Partida "${id}" no encontrada en Lichess (o es privada).`,
      lichessHttpError: (status) => `Error al consultar Lichess (HTTP ${status}).`,
      emptyUsername: 'Introduce un nombre de usuario de Lichess.',
      userNotFound: (user) => `Usuario "${user}" no encontrado en Lichess.`,
      invalidPgn: 'No se pudo parsear el PGN. Revisa que el formato de jugadas sea válido.',
      stockfishAnalysisError: 'Error ejecutando análisis local de Stockfish.',
      coachError: 'Error consultando al Coach IA.',
      followUpError: 'Error respondiendo la pregunta.',
    },
  },
};
