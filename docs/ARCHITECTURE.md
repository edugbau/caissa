# cAIssa Architecture

cAIssa separates **chess calculation** from **pedagogical explanation** so LLMs never guess tactics or hallucinate board states.

## High-Level Pipeline

```mermaid
flowchart LR
    A["Lichess / Chess.com / PGN"] --> B["Game Parser, Opening Book & Win% Classifier"]
    B --> C["Stockfish 19 NNUE + Maia-3 + Syzygy"]
    C --> D["Synced Live MultiPV & Board Arrows"]
    C --> E["Deterministic Fact & Motif Extractor (chess.js)"]
    E --> F["Verified Coach Context + Mistake Memory"]
    F --> G{"AI Transport"}
    G -->|BYOK Browser Direct| H["Gemini / OpenAI / Anthropic / OpenRouter / Ollama"]
    G -->|Local CLI Bridge| I["Vite Middleware (/api/local-cli) → agy / claude / codex / gemini"]
    G -->|No Key Mode| J["Copy Verified Prompt to Clipboard"]
```

## 1. Calculation Layer (`src/engine/`)

- **`stockfish.ts`**: Manages a single-threaded Stockfish 19 NNUE WASM Web Worker (`stockfish-19-lite-single.wasm`, ~1.8 MB — requires no COOP/COEP headers, so it works over plain HTTP on LAN as well as HTTPS).
  - Serializes UCI searches with clean `AbortSignal` cancellation (`stop`).
  - Uses an allocation-light raw UCI parser on incoming `info` lines and throttles UI updates to `100ms` (converting `UCI → SAN` only when emitting), keeping board animations at 60 fps.
  - Normalizes all engine scores (`cp` and `mate`) to **White's perspective** (`+` = White ahead, `-` = Black ahead).
- **`classification.ts`**: Implements Lichess's official logistic Win Probability formula:
  $$\text{Win\%} = 50 + 50 \cdot \left(\frac{2}{1 + e^{-0.00368208 \cdot cp}} - 1\right)$$
  Move quality (`Book`, `Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Miss`, `Blunder`) is derived from `ΔWin%` lost by the moving side, plus MultiPV gap & sacrifice heuristics.
- **`boardFacts.ts` & `tacticalMotifs.ts` (Anti-Hallucination Layer)**: Before invoking any LLM, `chess.js` deterministically computes:
  - Game phase (`opening`, `middlegame`, `endgame`) and clock diagnostics (`time_trouble`, `fast_critical`, `lost_with_time_left`)
  - Exact material balance before/after the move and net material outcome of Stockfish's best-move PV vs. refutation PV
  - Tactical & positional motifs (forks, pins, skewers, discovered attacks, hanging pieces, weak back rank, passed pawns, king exposure)
  - Capture, check, checkmate, castling, and sacrifice flags
- **`maia3.ts` & `syzygy.ts`**: Optional human-move probability calibration (**Maia-3** via ONNX Runtime WebGPU/WASM with Elo-ladder reachability) and 7-piece **Syzygy** endgame tablebase lookups.
- **`lichess.ts`, `chesscom.ts`, `openingBook.ts` & `multiGameScanner.ts`**: Imports games by username, direct game URL (via `server/chessComProxyPlugin.ts` with PubAPI + TCN decoder for Chess.com), or PGN, tags `bookPlies` against the local CC0 opening dataset, and scans batches of recent games directly into the Mistake Notebook.

## 2. AI Coaching, Structured Actions & Local Bridges (`src/ai/`, `src/notebook/`, `server/`)

- **`coachSchema.ts` & `aiCoach.ts`**: Provider-agnostic streaming layer supporting OpenAI-compatible SSE endpoints (OpenAI, Gemini OpenAI endpoint, OpenRouter, Ollama, Groq/DeepSeek/LM Studio), Anthropic Messages SSE (`anthropic-dangerous-direct-browser-access`), and the Local CLI SSE endpoint.
  - Requests a compact JSON coaching card (`headline`, `tags`, `steps`, `betterPlan`, `hint`, `arrows`, `squares`, `followUps`) where every replayable step references verified Stockfish line IDs (`L_REF`, `L_BEST`, `L_ALT`) and 0-based ply indices on a single chronological timeline — preventing hallucinated variations or timeline jumps.
  - Each Coach message freezes its own immutable `lineBundle` snapshot (and stores it in cache), so subsequent background Stockfish searches can never mutate an existing explanation's steps.
  - `parsePartialCoachOutput` parses incomplete streaming JSON progressively so headlines, follow-up replies, tags, and completed steps render live with a cursor without ever exposing raw JSON syntax or tool-call payloads.
  - `resolveStepSequence` expands multi-move steps into per-ply frames (`preStepFen`, per-move FEN, notation, and ASMR sound) for smooth `480 ms`/ply board playback (or instant final-frame display when `reduceMotion` is enabled).
  - Supports a bounded 1-step `evaluate_moves` tool loop during follow-up Q&A: if the student asks about an unanalyzed candidate move, `chess.js` validates legality, local Stockfish 19 evaluates the branch, and the model receives the verified score and continuation before returning its final JSON card.
  - Explanations are cached in `localStorage` keyed by `(v2, gameId, ply, provider, model, elo, language)`.
- **`modelCatalog.ts`**: Stores verified concrete model IDs and decomposes effort-variant models (such as Antigravity's `Gemini Helium (Low/Medium/High/XHigh)`) into `(Model Family, Effort)` pairs so users can never submit invalid combinations.
- **`server/localCliPlugin.ts`**: A Vite dev/preview middleware plugin exposing:
  - `GET /api/local-cli/status` — detects installed CLIs (`agy`, `claude`, `codex`, `gemini`) and dynamically queries `agy models` (cached 5 min, refreshable via `?refresh=1`).
  - `POST /api/local-cli/chat` — spawns the chosen official CLI with `shell: false` (preventing shell injection), isolated in `os.tmpdir()` (so CLIs never touch project files), streaming live `step_update.text_delta` NDJSON chunks from `agy --output-format stream-json` (and stdout chunks from other CLIs) over SSE and killing child processes on client disconnect.
- **`server/notebookPlugin.ts` & `src/notebook/`**: Local Mistake & Pattern Notebook stored exclusively in `~/.caissa/notebook/` (or `CAISSA_NOTEBOOK_DIR`, with transparent `localStorage` fallback when static-hosted):
  - Persists `index.json`, individual Markdown notes with YAML frontmatter in `mistakes/*.md`, and an auto-regenerated `patterns.md` summary table.
  - Aggregates recurring tactical/positional pattern tags into a compact memory block injected into Coach prompts when relevant, and powers spoiler-free interactive Board Drills with spaced-review intervals (`1d → 3d → 7d → 14d`).

## 3. UI, Performance & Accessibility (`src/components/`, `src/config/`)

- **Board, Custom SVG Arrows & Badges (`ChessBoardPanel.tsx`, `BoardAnnotationsOverlay.tsx`, `MoveQualityBadge.tsx`)**: Live Stockfish always analyzes `displayFen` (the exact position currently visible on the board). Every arrow is validated against `chess.js` for the current side to move and settled after `depth >= 8` + ~`320ms` to avoid shallow-depth flicker. Instead of Chessground's default flat arrows/circles, `BoardAnnotationsOverlay` renders theme-harmonized SVG arrows with subtle drop shadow, rounded L-shaped knight arrows, smart tip trimming around highlighted squares, and 3 selectable square highlight styles (`Soft tint`, `Ring`, `Corners`), while keeping Chessground's manual right-click drawing enabled. A fixed-height (`h-9`) top bar hosts player info, What-If previews, and interactive step frames with `0px` vertical board shift. All 10 move classifications (`Brilliant !!`, `Great !`, `Best ★`, `Excellent ✓`, `Good`, `Book`, `Inaccuracy ?!`, `Mistake ?`, `Miss ✕`, `Blunder ??`) render as crisp custom SVG badges.
- **Chat UX & Inline Model Switching (`ReviewPanel.tsx`, `CaissaAvatar.tsx`, `QuickModelPicker.tsx`, `DrillPanel.tsx`)**: Features a themed cAIssa knight avatar, inline chess-move highlighting inside prose, progressive streaming cards, an inline upward model/effort picker embedded inside the unified composer, and a dedicated spoiler-free `DrillPanel` during Mistake Notebook practice sessions.
- **ASMR Wooden Sound Engine (`sounds.ts`)**: Physical-modeling synthesis via Web Audio API combining filtered pink noise (felt/wood contact), walnut cavity resonance, wood-on-wood capture clacks, two-step castling thocks, and subtle marimba check/brilliant harmonics with organic ±5% micro-variation.
- **WCAG 2.1 AA & Reading Controls (`index.css`, `preferences.ts`, `tests/config/accessibility.test.ts`)**: All 4 themes (*Editorial*, *Precision Dark*, *Warm Studio*, *Swiss Grid*) and all 10 move quality badges are mathematically verified in CI to maintain **≥ 4.5:1** contrast, paired with customizable text scaling (`Normal` / `Large` / `Extra`), `Editorial` vs `Clean Sans` reading font switching, `reduceMotion` support (`prefers-reduced-motion` + manual toggle), visible `:focus-visible` outlines, and full ARIA semantics.
