# cAIssa Architecture

cAIssa separates **chess calculation** from **pedagogical explanation** so LLMs never guess tactics or hallucinate board states.

## High-Level Pipeline

```mermaid
flowchart LR
    A["Lichess API / PGN"] --> B["Game Parser & Win% Classifier"]
    B --> C["Stockfish 19 NNUE (WASM Web Worker)"]
    C --> D["Synced Live MultiPV & Board Arrows"]
    C --> E["Deterministic Fact Extractor (chess.js)"]
    E --> F["Verified Coach Context"]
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
- **`boardFacts.ts` (Anti-Hallucination Layer)**: Before invoking any LLM, `chess.js` deterministically computes:
  - Game phase (`opening`, `middlegame`, `endgame`)
  - Exact material balance before/after the move
  - Net material outcome at the end of Stockfish's best-move PV vs. Stockfish's refutation PV
  - Undefended / hanging pieces using `chess.attackers()`
  - Capture, check, checkmate, castling, and sacrifice flags
- **`lichess.ts`**: Imports public games directly from Lichess (`GET /game/export/{id}`, `GET /api/games/user/{username}` NDJSON) with existing server evals when available, plus full standard PGN parsing (Lichess, Chess.com, etc.).

## 2. AI Coaching, Structured Actions & Local Bridges (`src/ai/`, `src/notebook/`, `server/`)

- **`coachSchema.ts` & `aiCoach.ts`**: Provider-agnostic streaming layer supporting OpenAI-compatible SSE endpoints (OpenAI, Gemini OpenAI endpoint, OpenRouter, Ollama, Groq/DeepSeek/LM Studio), Anthropic Messages SSE (`anthropic-dangerous-direct-browser-access`), and the Local CLI SSE endpoint.
  - Requests a compact JSON coaching card (`headline`, `tags`, `steps`, `betterPlan`, `hint`, `arrows`, `squares`, `followUps`) where every replayable step references verified Stockfish line IDs (`L_REF`, `L_BEST`, `L_ALT`) and 0-based ply indices — preventing hallucinated variations.
  - Supports a bounded 1-step `evaluate_moves` tool loop during follow-up Q&A: if the student asks about an unanalyzed candidate move, `chess.js` validates legality, local Stockfish 19 evaluates the branch, and the model receives the verified score and continuation before returning its final JSON card.
  - Explanations are cached in `localStorage` keyed by `(v2, gameId, ply, provider, model, elo, language)`.
- **`modelCatalog.ts`**: Stores verified concrete model IDs and decomposes effort-variant models (such as Antigravity's `Gemini Helium (Low/Medium/High/XHigh)`) into `(Model Family, Effort)` pairs so users can never submit invalid combinations.
- **`server/localCliPlugin.ts`**: A Vite dev/preview middleware plugin exposing:
  - `GET /api/local-cli/status` — detects installed CLIs (`agy`, `claude`, `codex`, `gemini`) and dynamically queries `agy models` (cached 5 min, refreshable via `?refresh=1`).
  - `POST /api/local-cli/chat` — spawns the chosen official CLI with `shell: false` (preventing shell injection), isolated in `os.tmpdir()` (so CLIs never touch project files), streaming stdout chunks over SSE and killing child processes on client disconnect.
- **`server/notebookPlugin.ts` & `src/notebook/`**: Local Mistake & Pattern Notebook stored exclusively in `~/.caissa/notebook/` (or `CAISSA_NOTEBOOK_DIR`, with transparent `localStorage` fallback when static-hosted):
  - Persists `index.json`, individual Markdown notes with YAML frontmatter in `mistakes/*.md`, and an auto-regenerated `patterns.md` summary table.
  - Aggregates recurring tactical/positional pattern tags into a compact memory block injected into Coach prompts when relevant, and powers spoiler-free interactive Board Drills with spaced-review intervals (`1d → 3d → 7d → 14d`).

## 3. UI, Performance & Accessibility (`src/components/`, `src/config/`)

- **Board & Arrow Synchronization (`ChessBoardPanel.tsx`)**: Live Stockfish always analyzes `displayFen` (the exact position currently visible on the board). Every arrow is validated against `chess.js` for the current side to move and settled after `depth >= 8` + ~`320ms` to avoid shallow-depth flicker. Position updates (`api.set`) and arrow updates (`api.setAutoShapes`) run in separate effects so arrows never interrupt piece animations.
- **ASMR Wooden Sound Engine (`sounds.ts`)**: Physical-modeling synthesis via Web Audio API combining filtered pink noise (felt/wood contact), walnut cavity resonance, wood-on-wood capture clacks, two-step castling thocks, and subtle marimba check/brilliant harmonics with organic ±5% micro-variation.
- **WCAG 2.1 AA Compliance (`index.css`, `tests/accessibility.test.ts`)**: All 4 themes (*Editorial*, *Precision Dark*, *Warm Studio*, *Swiss Grid*) and all 10 move quality badges are mathematically verified in CI to maintain **≥ 4.5:1** contrast, paired with visible `:focus-visible` outlines and full ARIA dialog/tablist/switch/meter semantics.
