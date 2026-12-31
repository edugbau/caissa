import type { AnalyzedMove, EngineLine, GameData, Side } from '../types/chess';
import { TRANSLATIONS, type Language } from '../config/i18n';
import type { MistakeEntry } from '../notebook/types';
import { buildMistakeEntryFromMove } from '../notebook/notebookStore';
import { classifyMove, computeSideAccuracy } from './classification';
import { detectLikelySacrifice, extractBoardFacts, type GamePhase } from './boardFacts';
import { fetchChessComUserGames } from './chesscom';
import { getCachedEngineLines, setCachedEngineLines } from './evalCache';
import { computeTimeSpentForMove } from './gameSummary';
import { lichessJsonToGameData, parsePgnToGameData } from './lichess';
import { predictMaia3Position } from './maia3';
import {
  adjustEloForMaia3,
  evaluateHumanFindability,
  type HumanLensAssessment,
  type MaiaPrediction,
} from './maia3Codec';
import { detectOpeningFromMoves } from './openingBook';
import { StockfishPool } from './stockfishPool';

export type ScanPlatform = 'lichess' | 'chesscom';

export interface ScannedGameItem {
  game: GameData;
  userSide: Side;
  userRating?: number;
}

export interface DetectedBatchMistake {
  game: GameData;
  move: AnalyzedMove;
  userSide: Side;
  phase: GamePhase;
  openingName: string;
  isTimeTrouble: boolean;
  isRushed: boolean;
  humanLens: HumanLensAssessment;
  priorityScore: number;
  entry: MistakeEntry;
}

export type SignalStrength = 'confirmed' | 'suggestive' | 'low';

export interface PhaseLeakStat {
  phase: GamePhase;
  mistakeCount: number;
  gamesAffected: number;
  winLossPerGame: number;
  signal: SignalStrength;
}

export interface OpeningLeakStat {
  opening: string;
  mistakeCount: number;
  gamesAffected: number;
  winLossPerGame: number;
  signal: SignalStrength;
}

export interface ClockHabitStat {
  timeTroubleMistakes: number;
  rushedMistakes: number;
  clockWinLossPerGame: number;
}

export interface BatchScanReport {
  username: string;
  platform: ScanPlatform;
  gamesScanned: number;
  totalUserMoves: number;
  avgAccuracy: number | null;
  totalMistakes: number;
  findableMistakes: number;
  stretchMistakes: number;
  engineOnlyMistakes: number;
  usedMaia3: boolean;
  phaseBreakdown: PhaseLeakStat[];
  openingLeaks: OpeningLeakStat[];
  clockHabits: ClockHabitStat;
  topMistakes: DetectedBatchMistake[];
  topEntries: MistakeEntry[];
}

export interface BatchScanProgress {
  stage: 'fetching' | 'maia-loading' | 'scanning' | 'done';
  completedGames: number;
  totalGames: number;
  currentGameTitle: string;
  mistakesFound: number;
}

type PoolLike = {
  analyzePosition: (
    fen: string,
    options?: { depth?: number; multipv?: number; signal?: AbortSignal }
  ) => Promise<EngineLine[]>;
};

type MaiaPredictorFn = (
  fen: string,
  eloSelf: number,
  eloOppo?: number,
  signal?: AbortSignal
) => Promise<MaiaPrediction>;

/**
 * Fetch the user's latest `count` (10..25) standard games from Lichess or Chess.com
 * with moves, clocks, openings, and (on Lichess) any pre-computed server evaluations.
 */
export async function fetchRecentGamesForBatchScan(
  platform: ScanPlatform,
  username: string,
  count: number,
  lang: Language = 'en',
  signal?: AbortSignal
): Promise<ScannedGameItem[]> {
  const cleanUser = username.trim().replace(/^@/, '');
  const clampedCount = Math.max(5, Math.min(25, Math.round(count)));

  if (!cleanUser) {
    throw new Error(
      platform === 'chesscom'
        ? lang === 'es'
          ? 'Introduce un usuario de Chess.com.'
          : 'Enter a Chess.com username.'
        : TRANSLATIONS[lang].errors.emptyUsername
    );
  }

  const lowerUser = cleanUser.toLowerCase();
  const fetchLimit = Math.min(30, clampedCount + 5);
  const items: ScannedGameItem[] = [];

  if (platform === 'lichess') {
    const errT = TRANSLATIONS[lang].errors;
    const res = await fetch(
      `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?max=${fetchLimit}&evals=true&clocks=true&opening=true&pgnInJson=true&perfType=blitz,rapid,classical,bullet`,
      {
        headers: { Accept: 'application/x-ndjson' },
        signal,
      }
    );

    if (res.status === 404) throw new Error(errT.userNotFound(cleanUser));
    if (!res.ok) throw new Error(errT.lichessHttpError(res.status));

    const text = await res.text();
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (items.length >= clampedCount) break;
      try {
        const raw = JSON.parse(line);
        const game = lichessJsonToGameData(raw);
        if (game.moves.length < 10) continue;
        const isWhite = game.white.name.toLowerCase() === lowerUser;
        const isBlack = game.black.name.toLowerCase() === lowerUser;
        if (!isWhite && !isBlack) continue;
        const userSide: Side = isBlack ? 'b' : 'w';
        const userRating =
          userSide === 'w' ? game.white.rating : game.black.rating;
        items.push({ game, userSide, userRating });
      } catch {
        // skip malformed game entry
      }
    }
  } else {
    const summaries = await fetchChessComUserGames(cleanUser, fetchLimit, lang, signal);
    for (const s of summaries) {
      if (items.length >= clampedCount) break;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!s.pgn) continue;
      try {
        const parsed = parsePgnToGameData(s.pgn, 'pgn', lang);
        if (parsed.moves.length < 10) continue;
        const game: GameData = {
          ...parsed,
          id: `cc-${s.id}`,
          url: s.url,
          speed: s.speed,
          createdAt: s.createdAt,
          opening: parsed.opening ?? s.opening,
        };
        const isWhite =
          game.white.name.toLowerCase() === lowerUser ||
          s.white.name.toLowerCase() === lowerUser;
        const isBlack =
          game.black.name.toLowerCase() === lowerUser ||
          s.black.name.toLowerCase() === lowerUser;
        if (!isWhite && !isBlack) continue;
        const userSide: Side = isBlack ? 'b' : 'w';
        const userRating =
          userSide === 'w' ? game.white.rating : game.black.rating;
        items.push({ game, userSide, userRating });
      } catch {
        // skip unparseable game
      }
    }
  }

  return items;
}

async function analyzeCachedWithPool(
  pool: PoolLike,
  fen: string,
  depth: number,
  multipv: number,
  signal?: AbortSignal,
  useCache = true
): Promise<EngineLine[]> {
  if (useCache) {
    const hit = await getCachedEngineLines(fen, depth, multipv);
    if (hit) return hit;
  }
  const lines = await pool.analyzePosition(fen, { depth, multipv, signal });
  if (useCache && lines.length > 0) {
    await setCachedEngineLines(fen, depth, multipv, lines);
  }
  return lines;
}

function enrichBatchEntry(
  game: GameData,
  move: AnalyzedMove,
  humanLens: HumanLensAssessment,
  isTimeTrouble: boolean,
  isRushed: boolean,
  lang: Language
): MistakeEntry | null {
  const base = buildMistakeEntryFromMove(game, move);
  if (!base) return null;

  const extraTags = new Set(base.tags);
  if (isTimeTrouble) extraTags.add(lang === 'es' ? 'Apuro de tiempo' : 'Time trouble');
  if (isRushed) extraTags.add(lang === 'es' ? 'Jugada precipitada' : 'Rushed move');
  if (humanLens.source === 'maia3') {
    if (humanLens.verdict === 'findable') {
      extraTags.add(lang === 'es' ? 'A tu alcance' : 'Human-findable');
    } else if (humanLens.verdict === 'engine_only') {
      extraTags.add(lang === 'es' ? 'Sutileza motor' : 'Engine subtlety');
    }
  }

  const moveLabel = `${move.moveNumber}${move.color === 'w' ? '.' : '...'}${move.san}`;
  const headline =
    humanLens.source === 'maia3' && humanLens.bestMoveHumanProb !== null
      ? lang === 'es'
        ? `${moveLabel} (−${(move.winProbLoss ?? 0).toFixed(0)}% win) · ${Math.round(humanLens.bestMoveHumanProb * 100)}% en ${humanLens.targetElo} ELO ve ${base.bestMoveSan}`
        : `${moveLabel} (−${(move.winProbLoss ?? 0).toFixed(0)}% win) · ${Math.round(humanLens.bestMoveHumanProb * 100)}% at ${humanLens.targetElo} ELO find ${base.bestMoveSan}`
      : lang === 'es'
        ? `${moveLabel} cedió ventaja; ${base.bestMoveSan} era más fuerte.`
        : base.headline;

  return {
    ...base,
    headline,
    tags: [...extraTags].slice(0, 4),
    betterPlanCaption: humanLens.practicalAlternative
      ? lang === 'es'
        ? `Alternativa práctica: ${humanLens.practicalAlternative.san}`
        : `Practical alternative: ${humanLens.practicalAlternative.san}`
      : base.betterPlanCaption,
  };
}

/**
 * Pure statistical aggregation of scanned games & detected mistakes into a
 * prioritized diagnostic report (phase leaks, opening leaks, clock habits,
 * and human-weighted top mistakes for the Notebook).
 */
export function aggregateBatchScanReport(params: {
  username: string;
  platform: ScanPlatform;
  scannedGames: Array<{ game: GameData; userSide: Side }>;
  mistakes: DetectedBatchMistake[];
  usedMaia3: boolean;
}): BatchScanReport {
  const { username, platform, scannedGames, mistakes, usedMaia3 } = params;
  const gamesScanned = scannedGames.length;

  let totalUserMoves = 0;
  const accuracies: number[] = [];
  for (const { game, userSide } of scannedGames) {
    totalUserMoves += game.moves.filter((m) => m.color === userSide).length;
    const acc = computeSideAccuracy(game.moves, userSide);
    if (acc !== null) accuracies.push(acc);
  }

  const avgAccuracy =
    accuracies.length > 0
      ? Number((accuracies.reduce((a, b) => a + b, 0) / accuracies.length).toFixed(1))
      : null;

  let findableMistakes = 0;
  let stretchMistakes = 0;
  let engineOnlyMistakes = 0;
  for (const m of mistakes) {
    if (m.humanLens.verdict === 'findable') findableMistakes++;
    else if (m.humanLens.verdict === 'stretch') stretchMistakes++;
    else engineOnlyMistakes++;
  }

  // Phase breakdown with minimum-sample signal tags (>=3 games confirmed, 2 suggestive)
  const phases: GamePhase[] = ['opening', 'middlegame', 'endgame'];
  const phaseBreakdown: PhaseLeakStat[] = phases
    .map((phase) => {
      const items = mistakes.filter((m) => m.phase === phase);
      const gameIds = new Set(items.map((m) => m.game.id));
      const totalLoss = items.reduce((sum, m) => sum + (m.move.winProbLoss ?? 0), 0);
      const gamesAffected = gameIds.size;
      const signal: SignalStrength =
        gamesAffected >= 3 ? 'confirmed' : gamesAffected >= 2 ? 'suggestive' : 'low';
      return {
        phase,
        mistakeCount: items.length,
        gamesAffected,
        winLossPerGame:
          gamesScanned > 0 ? Number((totalLoss / gamesScanned).toFixed(1)) : 0,
        signal,
      };
    })
    .sort((a, b) => b.winLossPerGame - a.winLossPerGame);

  // Opening leaks (opening or early middlegame <= move 15, >= 2 games in the same opening)
  const byOpening = new Map<string, { mistakes: DetectedBatchMistake[]; gameIds: Set<string> }>();
  for (const m of mistakes) {
    if (m.move.moveNumber > 15) continue;
    const key = m.openingName || 'Unknown Opening';
    const existing = byOpening.get(key) ?? { mistakes: [], gameIds: new Set<string>() };
    existing.mistakes.push(m);
    existing.gameIds.add(m.game.id);
    byOpening.set(key, existing);
  }

  const openingLeaks: OpeningLeakStat[] = [...byOpening.entries()]
    .map(([opening, bucket]) => {
      const totalLoss = bucket.mistakes.reduce(
        (sum, m) => sum + (m.move.winProbLoss ?? 0),
        0
      );
      const gamesAffected = bucket.gameIds.size;
      const signal: SignalStrength =
        gamesAffected >= 3 ? 'confirmed' : gamesAffected >= 2 ? 'suggestive' : 'low';
      return {
        opening,
        mistakeCount: bucket.mistakes.length,
        gamesAffected,
        winLossPerGame:
          gamesScanned > 0 ? Number((totalLoss / gamesScanned).toFixed(1)) : 0,
        signal,
      };
    })
    .filter((o) => o.gamesAffected >= 2)
    .sort((a, b) => b.winLossPerGame - a.winLossPerGame)
    .slice(0, 5);

  // Clock habits
  let timeTroubleMistakes = 0;
  let rushedMistakes = 0;
  let clockLossTotal = 0;
  for (const m of mistakes) {
    if (m.isTimeTrouble) timeTroubleMistakes++;
    if (m.isRushed) rushedMistakes++;
    if (m.isTimeTrouble || m.isRushed) {
      clockLossTotal += m.move.winProbLoss ?? 0;
    }
  }

  const clockHabits: ClockHabitStat = {
    timeTroubleMistakes,
    rushedMistakes,
    clockWinLossPerGame:
      gamesScanned > 0 ? Number((clockLossTotal / gamesScanned).toFixed(1)) : 0,
  };

  // Deduplicate by entry id & rank top mistakes by human-weighted priority score
  const seenIds = new Set<string>();
  const topMistakes = [...mistakes]
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .filter((m) => {
      if (seenIds.has(m.entry.id)) return false;
      seenIds.add(m.entry.id);
      return true;
    })
    .slice(0, 15);

  return {
    username,
    platform,
    gamesScanned,
    totalUserMoves,
    avgAccuracy,
    totalMistakes: mistakes.length,
    findableMistakes,
    stretchMistakes,
    engineOnlyMistakes,
    usedMaia3,
    phaseBreakdown,
    openingLeaks,
    clockHabits,
    topMistakes,
    topEntries: topMistakes.map((m) => m.entry),
  };
}

/**
 * Scan a batch of recent games using a parallel Stockfish worker pool (+ IndexedDB cache)
 * and optional lazy Maia-3 human-ELO scoring on detected mistakes.
 */
export async function scanRecentGames(options: {
  platform: ScanPlatform;
  username: string;
  games?: ScannedGameItem[];
  count?: number;
  targetElo: number;
  useMaia3?: boolean;
  lang?: Language;
  signal?: AbortSignal;
  onProgress?: (progress: BatchScanProgress) => void;
  pool?: PoolLike;
  maiaPredictor?: MaiaPredictorFn;
  useCache?: boolean;
}): Promise<BatchScanReport> {
  const {
    platform,
    username,
    count = 15,
    targetElo,
    useMaia3 = false,
    lang = 'en',
    signal,
    onProgress,
    maiaPredictor = predictMaia3Position,
    useCache = true,
  } = options;

  onProgress?.({
    stage: 'fetching',
    completedGames: 0,
    totalGames: count,
    currentGameTitle: username,
    mistakesFound: 0,
  });

  const fetchedGames =
    options.games ??
    (await fetchRecentGamesForBatchScan(platform, username, count, lang, signal));

  if (fetchedGames.length === 0) {
    throw new Error(
      lang === 'es'
        ? 'No se encontraron partidas estándar recientes con suficientes jugadas para este usuario.'
        : 'No recent standard games with enough moves were found for this user.'
    );
  }

  let maiaReady = false;
  if (useMaia3) {
    onProgress?.({
      stage: 'maia-loading',
      completedGames: 0,
      totalGames: fetchedGames.length,
      currentGameTitle: 'Maia-3 (5M FP16)',
      mistakesFound: 0,
    });
    try {
      // Warm up Maia-3 once before scanning; if offline or unavailable, gracefully fall back
      const probeFen = fetchedGames[0].game.initialFen;
      await maiaPredictor(probeFen, adjustEloForMaia3(targetElo, platform), undefined, signal);
      maiaReady = true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      maiaReady = false;
    }
  }

  const ownedPool = options.pool ? null : new StockfishPool();
  const pool: PoolLike = options.pool ?? ownedPool!;

  const analyzedGames: Array<{ game: GameData; userSide: Side }> = [];
  const detectedMistakes: DetectedBatchMistake[] = [];

  try {
    for (let gIdx = 0; gIdx < fetchedGames.length; gIdx++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const item = fetchedGames[gIdx];
      const { game, userSide, userRating } = item;
      const gameLabel = game.opening?.name || `${game.white.name} vs ${game.black.name}`;

      onProgress?.({
        stage: 'scanning',
        completedGames: gIdx,
        totalGames: fetchedGames.length,
        currentGameTitle: gameLabel,
        mistakesFound: detectedMistakes.length,
      });

      try {
        const localBook = detectOpeningFromMoves(
          game.moves.map((m) => m.san),
          game.initialFen
        );
        const bookPlies = localBook?.bookPlies ?? 0;

        const hasServerEvals = game.moves.every((m) => m.evalAfter !== null);
        let workingMoves = [...game.moves];

        if (!hasServerEvals) {
          // Determine exact FEN positions needed to score every non-book user move
          const posIndicesNeeded = new Set<number>();
          for (let i = 0; i < workingMoves.length; i++) {
            if (workingMoves[i].color !== userSide) continue;
            if (bookPlies > 0 && i < bookPlies) continue;
            posIndicesNeeded.add(i); // fenBefore
            posIndicesNeeded.add(i + 1); // fenAfter
          }

          const evalsByPos = new Map<number, EngineLine[]>();
          const sortedIndices = [...posIndicesNeeded].sort((a, b) => a - b);

          // Pass 1: parallel fast sweep (depth 8, multipv 1) across worker pool
          await Promise.all(
            sortedIndices.map(async (posIdx) => {
              const fen = posIdx === 0 ? game.initialFen : workingMoves[posIdx - 1].fenAfter;
              const lines = await analyzeCachedWithPool(pool, fen, 8, 1, signal, useCache);
              evalsByPos.set(posIdx, lines);
            })
          );

          workingMoves = workingMoves.map((m, idx) => {
            const before = evalsByPos.get(idx);
            const after = evalsByPos.get(idx + 1);
            if (!before?.length || !after?.length) return m;
            const evalBefore = before[0].score;
            const evalAfter = after[0].score;
            const bestMoveUci = before[0].pvUci[0] ?? m.bestMoveUci;
            const bestMoveSan = before[0].pvSan[0] ?? m.bestMoveSan;
            const classified = classifyMove({
              color: m.color,
              uci: m.uci,
              evalBefore,
              evalAfter,
              bestMoveUci,
              isBook: bookPlies > 0 && idx < bookPlies,
              isSacrifice: detectLikelySacrifice(m.fenBefore, m.uci, m.color),
            });
            return {
              ...m,
              evalBefore,
              evalAfter,
              winProbBefore: classified.winProbBefore,
              winProbAfter: classified.winProbAfter,
              winProbLoss: classified.winProbLoss,
              quality: classified.quality,
              bestMoveUci,
              bestMoveSan,
              topLinesBefore: before,
              refutationLine: after[0] ?? null,
            };
          });
        }

        // Pass 2: refine only the user's real Mistakes / Misses / Blunders (depth 11, multipv 2)
        const userMistakeIndices: number[] = [];
        for (let i = 0; i < workingMoves.length; i++) {
          const m = workingMoves[i];
          if (m.color !== userSide) continue;
          if (
            (m.quality && ['mistake', 'miss', 'blunder'].includes(m.quality)) ||
            (m.winProbLoss !== null && m.winProbLoss >= 10)
          ) {
            userMistakeIndices.push(i);
          }
        }

        // Cap refinements per game to the 5 biggest swings to stay lightning fast
        userMistakeIndices.sort(
          (a, b) => (workingMoves[b].winProbLoss ?? 0) - (workingMoves[a].winProbLoss ?? 0)
        );
        const topIndicesForGame = userMistakeIndices.slice(0, 5);

        const refinedGame: GameData = { ...game, moves: workingMoves };

        for (const idx of topIndicesForGame) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          let move = workingMoves[idx];
          const needsDeepBefore =
            move.topLinesBefore.length < 2 || !move.bestMoveUci || !move.bestMoveSan;

          if (needsDeepBefore) {
            if (hasServerEvals) {
              // Preserve Lichess's deep server evalBefore/evalAfter; use Pass 2 strictly to enrich MultiPV lines & bestMoveSan
              const beforeLines = await analyzeCachedWithPool(
                pool,
                move.fenBefore,
                11,
                2,
                signal,
                useCache
              );
              if (beforeLines.length > 0) {
                move = {
                  ...move,
                  bestMoveUci: move.bestMoveUci ?? beforeLines[0].pvUci[0] ?? null,
                  bestMoveSan: move.bestMoveSan ?? beforeLines[0].pvSan[0] ?? null,
                  topLinesBefore: beforeLines,
                };
                workingMoves[idx] = move;
              }
            } else {
              // Refine BOTH fenBefore (d11, 2 PV) and fenAfter (d11, 1 PV) consistently to avoid depth-mismatch artifacts
              const [beforeLines, afterLines] = await Promise.all([
                analyzeCachedWithPool(pool, move.fenBefore, 11, 2, signal, useCache),
                analyzeCachedWithPool(pool, move.fenAfter, 11, 1, signal, useCache),
              ]);
              if (beforeLines.length > 0 && afterLines.length > 0) {
                const evalBefore = beforeLines[0].score;
                const evalAfter = afterLines[0].score;
                const bestMoveUci = beforeLines[0].pvUci[0] ?? move.bestMoveUci;
                const bestMoveSan = beforeLines[0].pvSan[0] ?? move.bestMoveSan;
                const classified = classifyMove({
                  color: move.color,
                  uci: move.uci,
                  evalBefore,
                  evalAfter,
                  bestMoveUci,
                  secondBestEval: beforeLines[1]?.score ?? null,
                  isBook: bookPlies > 0 && idx < bookPlies,
                  isSacrifice: detectLikelySacrifice(move.fenBefore, move.uci, move.color),
                });
                move = {
                  ...move,
                  evalBefore,
                  evalAfter,
                  winProbBefore: classified.winProbBefore,
                  winProbAfter: classified.winProbAfter,
                  winProbLoss: classified.winProbLoss,
                  quality: classified.quality,
                  bestMoveUci,
                  bestMoveSan,
                  topLinesBefore: beforeLines,
                  refutationLine: afterLines[0] ?? move.refutationLine,
                };
                workingMoves[idx] = move;
              }
            }
          }

          // Re-check after deeper refinement — skip if it turned out not to be a mistake
          if (
            !move.quality ||
            !['mistake', 'miss', 'blunder'].includes(move.quality) ||
            !move.bestMoveUci ||
            move.bestMoveUci === move.uci
          ) {
            continue;
          }

          const effectiveElo = userRating ?? targetElo;
          let maiaPred: MaiaPrediction | null = null;
          if (maiaReady) {
            try {
              const maiaElo = adjustEloForMaia3(effectiveElo, platform);
              maiaPred = await maiaPredictor(move.fenBefore, maiaElo, maiaElo, signal);
            } catch (err) {
              if (err instanceof DOMException && err.name === 'AbortError') throw err;
            }
          }

          const humanLens = evaluateHumanFindability({
            fenBefore: move.fenBefore,
            moverSide: move.color,
            playedUci: move.uci,
            bestMoveUci: move.bestMoveUci,
            bestMoveSan: move.bestMoveSan,
            topLinesBefore: move.topLinesBefore,
            targetElo: effectiveElo,
            platform,
            maiaPrediction: maiaPred,
          });

          const facts = extractBoardFacts(move);
          const timeInfo = computeTimeSpentForMove(refinedGame, move);
          const entry = enrichBatchEntry(
            refinedGame,
            move,
            humanLens,
            timeInfo.isTimeTrouble,
            timeInfo.isRushed,
            lang
          );
          if (!entry) continue;

          const findabilityWeight =
            humanLens.verdict === 'findable'
              ? 1.35
              : humanLens.verdict === 'stretch'
                ? 1.0
                : 0.45;
          const priorityScore = (move.winProbLoss ?? 10) * findabilityWeight;

          detectedMistakes.push({
            game: refinedGame,
            move,
            userSide,
            phase: facts.phase,
            openingName:
              refinedGame.opening?.name ||
              localBook?.name ||
              (lang === 'es' ? 'Apertura desconocida' : 'Unknown Opening'),
            isTimeTrouble: timeInfo.isTimeTrouble,
            isRushed: timeInfo.isRushed,
            humanLens,
            priorityScore,
            entry,
          });
        }

        analyzedGames.push({ game: { ...game, moves: workingMoves }, userSide });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        // Isolate per-game failures so a single malformed game never aborts the batch
      }
    }
  } finally {
    ownedPool?.terminateAll();
  }

  onProgress?.({
    stage: 'done',
    completedGames: fetchedGames.length,
    totalGames: fetchedGames.length,
    currentGameTitle: '',
    mistakesFound: detectedMistakes.length,
  });

  return aggregateBatchScanReport({
    username,
    platform,
    scannedGames: analyzedGames,
    mistakes: detectedMistakes,
    usedMaia3: maiaReady,
  });
}
