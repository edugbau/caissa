import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { AnalyzedMove, Score } from '../types/chess';
import { formatPvWithNumbers } from '../engine/stockfish';

export type VerifiedLineId =
  | 'L_REF'
  | 'L_BEST'
  | 'L_ALT'
  | 'L_TOOL_1'
  | 'L_TOOL_2'
  | 'L_TOOL_3';
export type AnnotationColor = 'green' | 'red' | 'yellow' | 'blue';

export interface VerifiedLineData {
  id: VerifiedLineId;
  startFen: string;
  pvUci: string[];
  pvSan: string[];
  score: Score;
  /** Optional human-readable tag when created by an on-demand Stockfish tool */
  label?: string;
}

export type VerifiedLineBundle = Partial<Record<VerifiedLineId, VerifiedLineData>>;

export interface BoardAnnotationArrow {
  from: string;
  to: string;
  color: AnnotationColor;
}

export interface BoardAnnotationSquare {
  square: string;
  color: AnnotationColor;
}

export interface CoachStep {
  lineId: VerifiedLineId;
  fromPly: number;
  toPly: number;
  caption: string;
  arrows: BoardAnnotationArrow[];
  squares: BoardAnnotationSquare[];
}

export interface JumpPlyLink {
  ply: number;
  label: string;
}

export interface StructuredCoachResponse {
  headline: string;
  tags: string[];
  steps: CoachStep[];
  betterPlan?: {
    lineId: 'L_BEST' | 'L_ALT' | 'L_TOOL_1' | 'L_TOOL_2' | 'L_TOOL_3';
    caption: string;
  };
  hint?: string;
  jumpPlies?: JumpPlyLink[];
  followUps: string[];
  arrows: BoardAnnotationArrow[];
  squares: BoardAnnotationSquare[];
  reply?: string;
}

export interface EvaluateLineRequest {
  from: 'before' | 'after';
  moves: string[];
  label?: string;
}

export interface EvaluateMovesToolCall {
  tool: 'evaluate_moves';
  from: 'before' | 'after';
  moves: string[];
}

export interface EvaluateLinesToolCall {
  tool: 'evaluate_lines';
  lines: EvaluateLineRequest[];
}

export interface InspectGameToolCall {
  tool: 'inspect_game';
  focus: 'summary' | 'critical' | 'ply';
  ply?: number;
}

export interface SearchNotebookToolCall {
  tool: 'search_notebook';
  query?: string;
  tag?: string;
}

export type CoachToolCall =
  | EvaluateMovesToolCall
  | EvaluateLinesToolCall
  | InspectGameToolCall
  | SearchNotebookToolCall;

export type ParsedCoachOutput =
  | { kind: 'structured'; data: StructuredCoachResponse }
  | { kind: 'tool_call'; call: CoachToolCall }
  | { kind: 'text'; text: string };

export interface PartialStructuredCoach {
  headline?: string;
  reply?: string;
  tags: string[];
  steps: CoachStep[];
  betterPlan?: StructuredCoachResponse['betterPlan'];
  activeField?: 'headline' | 'reply' | 'step' | 'betterPlan' | 'other';
  /** Index inside `steps` whose caption is actively streaming */
  streamingStepIndex?: number;
}

export type PartialCoachStreamOutput =
  | { kind: 'tool_pending' }
  | { kind: 'partial'; data: PartialStructuredCoach }
  | { kind: 'empty' };

const SQUARE_RE = /^[a-h][1-8]$/;
const VALID_COLORS = new Set<AnnotationColor>(['green', 'red', 'yellow', 'blue']);
const VALID_LINE_IDS = new Set<VerifiedLineId>([
  'L_REF',
  'L_BEST',
  'L_ALT',
  'L_TOOL_1',
  'L_TOOL_2',
  'L_TOOL_3',
]);
const VALID_BETTER_PLAN_IDS = new Set<
  'L_BEST' | 'L_ALT' | 'L_TOOL_1' | 'L_TOOL_2' | 'L_TOOL_3'
>(['L_BEST', 'L_ALT', 'L_TOOL_1', 'L_TOOL_2', 'L_TOOL_3']);

/**
 * Build the verified Stockfish line bundle for a move so the LLM can only
 * reference engine-calculated moves by line ID and ply indices.
 */
export function buildVerifiedLineBundle(move: AnalyzedMove): VerifiedLineBundle {
  const bundle: VerifiedLineBundle = {};

  if (move.refutationLine && move.refutationLine.pvUci.length > 0) {
    bundle.L_REF = {
      id: 'L_REF',
      startFen: move.fenAfter,
      pvUci: move.refutationLine.pvUci.slice(0, 8),
      pvSan: move.refutationLine.pvSan.slice(0, 8),
      score: move.refutationLine.score,
    };
  }

  const best = move.topLinesBefore[0];
  if (best && best.pvUci.length > 0) {
    bundle.L_BEST = {
      id: 'L_BEST',
      startFen: move.fenBefore,
      pvUci: best.pvUci.slice(0, 8),
      pvSan: best.pvSan.slice(0, 8),
      score: best.score,
    };
  }

  const alt = move.topLinesBefore[1];
  if (alt && alt.pvUci.length > 0) {
    bundle.L_ALT = {
      id: 'L_ALT',
      startFen: move.fenBefore,
      pvUci: alt.pvUci.slice(0, 8),
      pvSan: alt.pvSan.slice(0, 8),
      score: alt.score,
    };
  }

  return bundle;
}

/**
 * Format the verified lines with explicit 0-based ply indices for the LLM prompt.
 */
export function formatVerifiedLinesForPrompt(bundle: VerifiedLineBundle): string {
  const lines: string[] = [];
  for (const id of [
    'L_REF',
    'L_BEST',
    'L_ALT',
    'L_TOOL_1',
    'L_TOOL_2',
    'L_TOOL_3',
  ] as const) {
    const entry = bundle[id];
    if (!entry || entry.pvSan.length === 0) continue;
    const indexed = entry.pvSan.map((san, idx) => `[${idx}]${san}`).join(' ');
    const role =
      id === 'L_REF'
        ? 'Refutation/reply AFTER the played move'
        : id === 'L_BEST'
          ? 'Best Stockfish line BEFORE the played move'
          : id === 'L_ALT'
            ? '2nd best Stockfish line BEFORE the played move'
            : entry.label
              ? `Tool-verified Stockfish line (${entry.label})`
              : 'Tool-verified Stockfish line';
    lines.push(`${id} (${role}): ${indexed}`);
  }
  return lines.join('\n');
}

function normalizeColor(raw: unknown, fallback: AnnotationColor): AnnotationColor {
  if (typeof raw === 'string' && VALID_COLORS.has(raw.toLowerCase() as AnnotationColor)) {
    return raw.toLowerCase() as AnnotationColor;
  }
  return fallback;
}

function parseArrows(raw: unknown): BoardAnnotationArrow[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardAnnotationArrow[] = [];
  for (const item of raw.slice(0, 6)) {
    if (Array.isArray(item) && item.length >= 2) {
      const from = String(item[0] ?? '').trim().toLowerCase();
      const to = String(item[1] ?? '').trim().toLowerCase();
      if (SQUARE_RE.test(from) && SQUARE_RE.test(to) && from !== to) {
        out.push({ from, to, color: normalizeColor(item[2], 'green') });
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const from = String(obj.from ?? '').trim().toLowerCase();
      const to = String(obj.to ?? '').trim().toLowerCase();
      if (SQUARE_RE.test(from) && SQUARE_RE.test(to) && from !== to) {
        out.push({ from, to, color: normalizeColor(obj.color, 'green') });
      }
    }
  }
  return out;
}

function parseSquares(raw: unknown): BoardAnnotationSquare[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardAnnotationSquare[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 6)) {
    let square = '';
    let color: AnnotationColor = 'yellow';
    if (Array.isArray(item) && item.length >= 1) {
      square = String(item[0] ?? '').trim().toLowerCase();
      color = normalizeColor(item[1], 'yellow');
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      square = String(obj.square ?? '').trim().toLowerCase();
      color = normalizeColor(obj.color, 'yellow');
    }
    if (SQUARE_RE.test(square) && !seen.has(square)) {
      seen.add(square);
      out.push({ square, color });
    }
  }
  return out;
}

/**
 * Extract the first balanced JSON object from raw LLM output (handles ```json fences
 * or brief preambles emitted by local CLIs).
 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip ```json ... ``` wrapper if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const start = candidate.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const slice = candidate.slice(start, i + 1);
        try {
          const parsed = JSON.parse(slice);
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Parse and validate an LLM response into either a Stockfish tool call,
 * a verified structured coach card, or a graceful plain-text fallback.
 */
export function parseCoachOutput(
  raw: string,
  bundle: VerifiedLineBundle
): ParsedCoachOutput {
  const obj = extractJsonObject(raw);
  if (!obj) {
    return { kind: 'text', text: raw.trim() };
  }

  // 1. Check for flexible Coach tool calls
  if (obj.tool === 'evaluate_moves' && Array.isArray(obj.moves)) {
    const moves = obj.moves
      .map((m) => String(m ?? '').trim())
      .filter((m) => m.length >= 2 && m.length <= 8)
      .slice(0, 6);
    if (moves.length > 0) {
      return {
        kind: 'tool_call',
        call: {
          tool: 'evaluate_moves',
          from: obj.from === 'before' ? 'before' : 'after',
          moves,
        },
      };
    }
  }

  if (obj.tool === 'evaluate_lines' && Array.isArray(obj.lines)) {
    const parsedLines: EvaluateLineRequest[] = [];
    for (const rawLine of obj.lines.slice(0, 3)) {
      if (!rawLine || typeof rawLine !== 'object') continue;
      const item = rawLine as Record<string, unknown>;
      if (!Array.isArray(item.moves)) continue;
      const moves = item.moves
        .map((m) => String(m ?? '').trim())
        .filter((m) => m.length >= 2 && m.length <= 8)
        .slice(0, 6);
      if (moves.length === 0) continue;
      const label =
        typeof item.label === 'string' && item.label.trim().length > 0
          ? item.label.trim().slice(0, 48)
          : undefined;
      parsedLines.push({
        from: item.from === 'before' ? 'before' : 'after',
        moves,
        label,
      });
    }
    if (parsedLines.length > 0) {
      return {
        kind: 'tool_call',
        call: {
          tool: 'evaluate_lines',
          lines: parsedLines,
        },
      };
    }
  }

  if (obj.tool === 'inspect_game') {
    const rawFocus = typeof obj.focus === 'string' ? obj.focus.trim().toLowerCase() : 'summary';
    const focus: InspectGameToolCall['focus'] =
      rawFocus === 'critical' || rawFocus === 'ply' ? rawFocus : 'summary';
    const ply =
      typeof obj.ply === 'number' && Number.isFinite(obj.ply) && obj.ply >= 1
        ? Math.round(obj.ply)
        : undefined;
    return {
      kind: 'tool_call',
      call: {
        tool: 'inspect_game',
        focus: ply !== undefined ? 'ply' : focus,
        ply,
      },
    };
  }

  if (obj.tool === 'search_notebook') {
    const query =
      typeof obj.query === 'string' && obj.query.trim().length > 0
        ? obj.query.trim().slice(0, 80)
        : undefined;
    const tag =
      typeof obj.tag === 'string' && obj.tag.trim().length > 0
        ? obj.tag.trim().slice(0, 48)
        : undefined;
    return {
      kind: 'tool_call',
      call: {
        tool: 'search_notebook',
        query,
        tag,
      },
    };
  }

  // 2. Validate structured response fields
  const headline = typeof obj.headline === 'string' ? obj.headline.trim() : '';
  const reply = typeof obj.reply === 'string' ? obj.reply.trim() : '';
  if (!headline && !reply) {
    return { kind: 'text', text: raw.trim() };
  }

  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => String(t ?? '').trim())
        .filter((t) => t.length > 0 && t.length <= 36)
        .slice(0, 4)
    : [];

  const steps: CoachStep[] = [];
  let primaryNonToolLineId: VerifiedLineId | null = null;
  if (Array.isArray(obj.steps)) {
    for (const rawStep of obj.steps.slice(0, 4)) {
      if (!rawStep || typeof rawStep !== 'object') continue;
      const s = rawStep as Record<string, unknown>;
      const lineId = String(s.lineId ?? '').trim() as VerifiedLineId;
      if (!VALID_LINE_IDS.has(lineId)) continue;
      const line = bundle[lineId];
      if (!line || line.pvUci.length === 0) continue;

      const isToolLine = lineId.startsWith('L_TOOL_');
      // For built-in game lines (L_REF/L_BEST/L_ALT), never mix timelines inside one walkthrough
      // (betterPlan handles L_BEST). For on-demand tool lines (L_TOOL_1..3), allow comparing
      // multiple requested lines side by side as separate steps.
      if (!isToolLine) {
        if (primaryNonToolLineId === null) {
          primaryNonToolLineId = lineId;
        } else if (lineId !== primaryNonToolLineId) {
          continue;
        }
      }

      const maxIdx = line.pvUci.length - 1;
      const rawFrom = typeof s.fromPly === 'number' && Number.isFinite(s.fromPly) ? s.fromPly : 0;
      const rawTo = typeof s.toPly === 'number' && Number.isFinite(s.toPly) ? s.toPly : rawFrom;
      const fromPly = Math.max(0, Math.min(maxIdx, Math.round(rawFrom)));
      const toPly = Math.max(fromPly, Math.min(maxIdx, Math.round(rawTo)));
      const caption = typeof s.caption === 'string' ? s.caption.trim() : '';
      if (!caption) continue;

      // Ensure chronological progression when staying on the same line
      const prevStep = steps[steps.length - 1];
      if (prevStep && prevStep.lineId === lineId && toPly <= prevStep.toPly) continue;

      steps.push({
        lineId,
        fromPly,
        toPly,
        caption,
        arrows: parseArrows(s.arrows),
        squares: parseSquares(s.squares),
      });
    }
  }

  let betterPlan: StructuredCoachResponse['betterPlan'];
  if (obj.betterPlan && typeof obj.betterPlan === 'object') {
    const bp = obj.betterPlan as Record<string, unknown>;
    const rawBpId = String(bp.lineId ?? 'L_BEST').trim() as NonNullable<
      StructuredCoachResponse['betterPlan']
    >['lineId'];
    const bpLineId = VALID_BETTER_PLAN_IDS.has(rawBpId) ? rawBpId : 'L_BEST';
    const caption = typeof bp.caption === 'string' ? bp.caption.trim() : '';
    if (caption && bundle[bpLineId]) {
      betterPlan = { lineId: bpLineId, caption };
    }
  }

  // If betterPlan already shows L_BEST and the model only put L_BEST in steps despite L_REF existing,
  // avoid duplicating betterPlan as a redundant 1-step walkthrough.
  const filteredSteps =
    betterPlan &&
    primaryNonToolLineId === betterPlan.lineId &&
    steps.length === 1 &&
    steps[0].lineId === betterPlan.lineId &&
    steps[0].toPly === 0
      ? []
      : steps;

  const hint =
    typeof obj.hint === 'string' && obj.hint.trim().length > 0 ? obj.hint.trim() : undefined;

  const jumpPlies: JumpPlyLink[] = [];
  if (Array.isArray(obj.jumpPlies)) {
    const seenPlies = new Set<number>();
    for (const rawJump of obj.jumpPlies.slice(0, 4)) {
      if (!rawJump || typeof rawJump !== 'object') continue;
      const jp = rawJump as Record<string, unknown>;
      const ply =
        typeof jp.ply === 'number' && Number.isFinite(jp.ply) ? Math.round(jp.ply) : 0;
      const label = typeof jp.label === 'string' ? jp.label.trim().slice(0, 40) : '';
      if (ply >= 1 && label && !seenPlies.has(ply)) {
        seenPlies.add(ply);
        jumpPlies.push({ ply, label });
      }
    }
  }

  const followUps = Array.isArray(obj.followUps)
    ? obj.followUps
        .map((q) => String(q ?? '').trim())
        .filter((q) => q.length > 0 && q.length <= 120)
        .slice(0, 3)
    : [];

  return {
    kind: 'structured',
    data: {
      headline,
      tags,
      steps: filteredSteps,
      betterPlan,
      hint,
      jumpPlies: jumpPlies.length > 0 ? jumpPlies : undefined,
      followUps,
      arrows: parseArrows(obj.arrows),
      squares: parseSquares(obj.squares),
      reply: reply || undefined,
    },
  };
}

/**
 * Extract an in-progress or completed JSON string field value from a partial JSON stream.
 */
function extractPartialJsonStringField(
  src: string,
  fieldName: string
): { value: string; complete: boolean } | null {
  const keyRe = new RegExp(`"${fieldName}"\\s*:\\s*"`);
  const match = keyRe.exec(src);
  if (!match) return null;

  let i = match.index + match[0].length;
  let out = '';
  let escaped = false;
  while (i < src.length) {
    const ch = src[i];
    if (escaped) {
      if (ch === 'n') out += '\n';
      else if (ch === 't') out += '\t';
      else if (ch === 'r') out += '\r';
      else if (ch === 'u') {
        const hex = src.slice(i + 1, i + 5);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else {
          // Incomplete \uXXXX sequence at stream tail — stop cleanly before emitting garbage
          return { value: out, complete: false };
        }
      } else out += ch;
      escaped = false;
      i++;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      i++;
      continue;
    }
    if (ch === '"') {
      return { value: out, complete: true };
    }
    out += ch;
    i++;
  }
  return { value: out, complete: false };
}

/**
 * Progressive streaming parser for incomplete Coach JSON.
 * Lets the UI stream formatted headline, reply, tags, and completed steps live
 * while tokens arrive without ever flashing raw JSON syntax.
 */
export function parsePartialCoachOutput(
  raw: string,
  bundle: VerifiedLineBundle
): PartialCoachStreamOutput {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };

  const cleaned = trimmed.replace(/^```(?:json)?\s*/i, '');
  const braceIdx = cleaned.indexOf('{');
  if (braceIdx === -1) return { kind: 'empty' };
  const body = cleaned.slice(braceIdx);

  // Hide tool call JSON immediately so the Stockfish tool spinner stays clean
  if (/"tool"\s*:/.test(body)) {
    return { kind: 'tool_pending' };
  }

  // If the full JSON already completed, use the full validated parser
  const full = parseCoachOutput(raw, bundle);
  if (full.kind === 'tool_call') return { kind: 'tool_pending' };
  if (full.kind === 'structured') {
    return {
      kind: 'partial',
      data: {
        headline: full.data.headline || undefined,
        reply: full.data.reply,
        tags: full.data.tags,
        steps: full.data.steps,
        betterPlan: full.data.betterPlan,
      },
    };
  }

  const headlineField = extractPartialJsonStringField(body, 'headline');
  const replyField = extractPartialJsonStringField(body, 'reply');

  // Extract completed tags array if closed
  let tags: string[] = [];
  const tagsMatch = body.match(/"tags"\s*:\s*(\[[\s\S]*?\])/);
  if (tagsMatch) {
    try {
      const arr = JSON.parse(tagsMatch[1]) as unknown;
      if (Array.isArray(arr)) {
        tags = arr.map((t) => String(t ?? '').trim()).filter((t) => t.length > 0).slice(0, 4);
      }
    } catch {
      // still streaming tags
    }
  }

  // Extract completed AND currently-streaming step objects inside "steps": [ ...
  const steps: CoachStep[] = [];
  let streamingStepIndex: number | undefined;
  const stepsStart = body.search(/"steps"\s*:\s*\[/);
  if (stepsStart !== -1) {
    const arrStart = body.indexOf('[', stepsStart);
    let depth = 0;
    let inStr = false;
    let esc = false;
    let objStart = -1;
    let primaryLineId: VerifiedLineId | null = null;
    let arrayClosed = false;

    for (let i = arrStart + 1; i < body.length; i++) {
      const ch = body[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && objStart !== -1) {
          try {
            const s = JSON.parse(body.slice(objStart, i + 1)) as Record<string, unknown>;
            const lineId = String(s.lineId ?? '').trim() as VerifiedLineId;
            if (VALID_LINE_IDS.has(lineId) && bundle[lineId]?.pvUci.length) {
              const isToolLine = lineId.startsWith('L_TOOL_');
              if (!isToolLine && primaryLineId === null) primaryLineId = lineId;
              if (isToolLine || lineId === primaryLineId) {
                const maxIdx = bundle[lineId]!.pvUci.length - 1;
                const fromPly = Math.max(0, Math.min(maxIdx, Math.round(Number(s.fromPly) || 0)));
                const toPly = Math.max(
                  fromPly,
                  Math.min(maxIdx, Math.round(Number(s.toPly ?? fromPly) || fromPly))
                );
                const caption = typeof s.caption === 'string' ? s.caption.trim() : '';
                if (caption) {
                  steps.push({
                    lineId,
                    fromPly,
                    toPly,
                    caption,
                    arrows: parseArrows(s.arrows),
                    squares: parseSquares(s.squares),
                  });
                }
              }
            }
          } catch {
            // ignore incomplete step
          }
          objStart = -1;
        }
      } else if (ch === ']' && depth === 0) {
        arrayClosed = true;
        break;
      }
    }

    // If a step object is still open and streaming its caption, extract it live!
    if (!arrayClosed && objStart !== -1) {
      const partialObj = body.slice(objStart);
      const lineIdField = extractPartialJsonStringField(partialObj, 'lineId');
      const fromMatch = partialObj.match(/"fromPly"\s*:\s*(\d+)/);
      const toMatch = partialObj.match(/"toPly"\s*:\s*(\d+)/);
      const captionField = extractPartialJsonStringField(partialObj, 'caption');
      const lineId = (lineIdField?.value.trim() ?? '') as VerifiedLineId;

      if (
        lineIdField?.complete &&
        VALID_LINE_IDS.has(lineId) &&
        bundle[lineId]?.pvUci.length &&
        (lineId.startsWith('L_TOOL_') || primaryLineId === null || primaryLineId === lineId) &&
        captionField &&
        captionField.value.length > 0
      ) {
        const maxIdx = bundle[lineId]!.pvUci.length - 1;
        const fromPly = Math.max(0, Math.min(maxIdx, fromMatch ? parseInt(fromMatch[1], 10) : 0));
        const toPly = Math.max(
          fromPly,
          Math.min(maxIdx, toMatch ? parseInt(toMatch[1], 10) : fromPly)
        );
        steps.push({
          lineId,
          fromPly,
          toPly,
          caption: captionField.value,
          arrows: [],
          squares: [],
        });
        if (!captionField.complete) {
          streamingStepIndex = steps.length - 1;
        }
      }
    }
  }

  // Extract completed OR actively-streaming betterPlan object
  let betterPlan: StructuredCoachResponse['betterPlan'];
  let betterPlanStreaming = false;
  const bpStart = body.search(/"betterPlan"\s*:\s*\{/);
  if (bpStart !== -1) {
    const bpSlice = body.slice(bpStart);
    const bpClosedMatch = bpSlice.match(/"betterPlan"\s*:\s*(\{[\s\S]*?\})/);
    if (bpClosedMatch) {
      try {
        const bp = JSON.parse(bpClosedMatch[1]) as Record<string, unknown>;
        const rawBpId = String(bp.lineId ?? 'L_BEST').trim() as NonNullable<
          StructuredCoachResponse['betterPlan']
        >['lineId'];
        const lineId = VALID_BETTER_PLAN_IDS.has(rawBpId) ? rawBpId : 'L_BEST';
        const caption = typeof bp.caption === 'string' ? bp.caption.trim() : '';
        if (caption && bundle[lineId]) {
          betterPlan = { lineId, caption };
        }
      } catch {
        // fall through to partial extraction
      }
    }
    if (!betterPlan) {
      const lineIdField = extractPartialJsonStringField(bpSlice, 'lineId');
      const captionField = extractPartialJsonStringField(bpSlice, 'caption');
      const rawBpId = (lineIdField?.value.trim() || 'L_BEST') as NonNullable<
        StructuredCoachResponse['betterPlan']
      >['lineId'];
      const lineId = VALID_BETTER_PLAN_IDS.has(rawBpId) ? rawBpId : 'L_BEST';
      if (captionField && captionField.value.length > 0 && bundle[lineId]) {
        betterPlan = { lineId, caption: captionField.value };
        betterPlanStreaming = !captionField.complete;
      }
    }
  }

  if (!headlineField && !replyField && tags.length === 0 && steps.length === 0 && !betterPlan) {
    return { kind: 'empty' };
  }

  const activeField: PartialStructuredCoach['activeField'] =
    betterPlanStreaming
      ? 'betterPlan'
      : streamingStepIndex !== undefined
        ? 'step'
        : replyField && !replyField.complete
          ? 'reply'
          : headlineField && !headlineField.complete
            ? 'headline'
            : 'other';

  return {
    kind: 'partial',
    data: {
      headline: headlineField?.value,
      reply: replyField?.value,
      tags,
      steps,
      betterPlan,
      activeField,
      streamingStepIndex,
    },
  };
}

export interface ResolvedStepBoardState {
  fen: string;
  lastFrom: string;
  lastTo: string;
  movesLabel: string;
  score: Score;
  shapes: DrawShape[];
}

export interface ResolvedStepFrame {
  plyIndex: number;
  label: string;
  san: string;
  fen: string;
  from: string;
  to: string;
  sound: 'move' | 'capture' | 'castle' | 'check';
}

export interface ResolvedStepSequence {
  preStepFen: string;
  frames: ResolvedStepFrame[];
  movesLabel: string;
  score: Score;
  shapes: DrawShape[];
}

export function annotationsToDrawShapes(
  arrows: BoardAnnotationArrow[],
  squares: BoardAnnotationSquare[]
): DrawShape[] {
  const shapes: DrawShape[] = [];
  for (const sq of squares) {
    shapes.push({
      orig: sq.square as Key,
      brush: sq.color,
    });
  }
  for (const ar of arrows) {
    shapes.push({
      orig: ar.from as Key,
      dest: ar.to as Key,
      brush: ar.color,
      modifiers: { lineWidth: 10 },
    });
  }
  return shapes;
}

/**
 * Replay a CoachStep into per-ply frames so the board can smoothly animate
 * multi-move sequences one move at a time and allow clicking any ply in the step.
 */
export function resolveStepSequence(
  step: CoachStep,
  bundle: VerifiedLineBundle
): ResolvedStepSequence | null {
  const line = bundle[step.lineId];
  if (!line || line.pvUci.length === 0) return null;

  try {
    const chess = new Chess(line.startFen);
    const endPly = Math.min(step.toPly, line.pvUci.length - 1);
    const startPly = Math.max(0, Math.min(step.fromPly, endPly));

    // Advance to the position immediately before this step begins
    for (let i = 0; i < startPly; i++) {
      const uci = line.pvUci[i];
      if (!uci || uci.length < 4) return null;
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!m) return null;
    }

    const preStepFen = chess.fen();
    const parts = preStepFen.split(' ');
    let side: 'w' | 'b' = parts[1] === 'b' ? 'b' : 'w';
    let moveNum = parseInt(parts[5] || '1', 10) || 1;

    const frames: ResolvedStepFrame[] = [];
    for (let i = startPly; i <= endPly; i++) {
      const uci = line.pvUci[i];
      if (!uci || uci.length < 4) break;
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!move) break;

      let label: string;
      if (side === 'w') {
        label = `${moveNum}.${move.san}`;
        side = 'b';
      } else {
        label = i === startPly ? `${moveNum}...${move.san}` : move.san;
        side = 'w';
        moveNum++;
      }

      const sound: ResolvedStepFrame['sound'] = chess.inCheck()
        ? 'check'
        : move.isKingsideCastle() || move.isQueensideCastle()
          ? 'castle'
          : move.captured
            ? 'capture'
            : 'move';

      frames.push({
        plyIndex: i,
        label,
        san: move.san,
        fen: chess.fen(),
        from: move.from,
        to: move.to,
        sound,
      });
    }

    if (frames.length === 0) return null;

    return {
      preStepFen,
      frames,
      movesLabel: frames.map((f) => f.label).join(' '),
      score: line.score,
      shapes: annotationsToDrawShapes(step.arrows, step.squares),
    };
  } catch {
    return null;
  }
}

/**
 * Replay a CoachStep deterministically using chess.js from its verified Stockfish line.
 */
export function resolveStepBoardState(
  step: CoachStep,
  bundle: VerifiedLineBundle
): ResolvedStepBoardState | null {
  const seq = resolveStepSequence(step, bundle);
  if (!seq || seq.frames.length === 0) return null;
  const last = seq.frames[seq.frames.length - 1];
  return {
    fen: last.fen,
    lastFrom: last.from,
    lastTo: last.to,
    movesLabel: seq.movesLabel,
    score: seq.score,
    shapes: seq.shapes,
  };
}

export function formatStepMovesLabel(step: CoachStep, bundle: VerifiedLineBundle): string {
  const line = bundle[step.lineId];
  if (!line || line.pvSan.length === 0) return '';
  try {
    const c = new Chess(line.startFen);
    for (let i = 0; i < step.fromPly; i++) {
      const u = line.pvUci[i];
      if (!u || u.length < 4) break;
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.length > 4 ? u[4] : undefined });
    }
    return formatPvWithNumbers(
      c.fen(),
      line.pvSan.slice(step.fromPly, step.toPly + 1),
      step.toPly - step.fromPly + 1
    );
  } catch {
    return line.pvSan.slice(step.fromPly, step.toPly + 1).join(' ');
  }
}
