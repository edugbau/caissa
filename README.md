<div align="center">

# cAIssa

Chess game review with local Stockfish 19 (WASM) and an AI coach connected to your own API key or CLI subscription.

![Stockfish 19 WASM](https://img.shields.io/badge/Engine-Stockfish_19_NNUE_(WASM)-1f5c3a?style=flat-square)
![WCAG 2.1 AA](https://img.shields.io/badge/Accessibility-WCAG_2.1_AA-2563a6?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-87_Passing-166534?style=flat-square)
![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-524f48?style=flat-square)

<br />

<img src="docs/assets/theme-editorial.png" alt="cAIssa editorial workspace with Stockfish 19 and AI Coach" width="100%" />

</div>

## Why this exists

Chess.com's Game Review gives clear move ratings and plain-language explanations, but it sits behind a paywall and caps how many games you can review. Lichess lets you analyze every game for free with Stockfish, but seeing `-2.4` on the eval bar doesn't tell you why a move failed or what plan the engine had in mind.

cAIssa splits calculation from explanation. Stockfish 19 runs locally in your browser through a 1.8 MB single-threaded WASM worker (no COOP/COEP headers required, so it works over plain HTTP on a home network). Before any model is called, cAIssa extracts the concrete facts of the position: material balance, hanging pieces, tactical motifs (forks, pins, discovered attacks, back-rank threats), pawn structure, king safety, game phase, Win% drop, and the material outcome of Stockfish's best line and refutation. When 7 or fewer pieces remain, it pulls exact `WIN/DRAW/LOSS` verdicts from the Lichess Syzygy tablebase. The LLM translates those verified facts for your ELO (`800` to `2200+`) instead of guessing tactics from a raw FEN.

## Interactive coaching in action

### Live streaming coach, notation hover, and animated board steps

Click **Explain** and cAIssa streams the structured coaching card live as tokens arrive (native NDJSON streaming for `agy`, `claude`, and `codex`, plus SSE for API providers) with a smooth 60 fps reveal. Hovering any move (`Bxf7+`, `8.Bxb4`, `8.Axb4`, or figurines like `8.♝xb4`) or square (`f7`, `b4`) inside the explanation pulses that square on the board and draws a preview arrow whenever the move is legal in the visible position. Clicking **Step 1**, **Step 2**, **Step 3**, or **Better plan** animates the sequence move by move (`480 ms` per ply) with rounded L-shaped knight arrows, straight arrows, and square highlights while keeping the board fixed vertically.

<p align="center">
  <img src="docs/assets/demo-end-to-end.gif" alt="Real cAIssa recording: live streaming AI Coach explanation, hover preview arrow and pulsing square, and multi-step board animation" width="100%" />
</p>

### Move-by-move review and live Stockfish 19 analysis

Step through any game with keyboard arrows or the move list to watch the evaluation bar, advantage graph, vector move quality badges (`Brilliant !!`, `Great !`, `Best ★`, `Mistake ?`, `Blunder ??`), Stockfish 19 MultiPV lines, and knight L-arrows stay in sync.

<p align="center">
  <img src="docs/assets/demo-game-review.gif" alt="Real cAIssa recording: stepping through moves in the Italian Game with live Stockfish 19 MultiPV, move quality badges, and evaluation graph" width="100%" />
</p>

You can switch models, reasoning effort, or **Socratic** coaching mode right from the chat composer, compare two candidate moves side by side, or ask follow-up questions about any position. If Stockfish hasn't evaluated the move you ask about, the coach calls `evaluate_moves` locally before answering.

## What you can do with it

- **Import from anywhere:** Pull games by Lichess or Chess.com username, paste a direct Lichess or Chess.com game URL (`/game/live/...`, `/game/daily/...`, `/analysis/game/live/...`), paste any PGN or standalone FEN, or use the **Latest** header button with optional 25s post-game **Auto-Watch** to load and analyze your newest game as soon as it ends.
- **Fast local engine and facts:** Run 2-pass Stockfish 19 analysis with a persistent IndexedDB evaluation cache, offline CC0 ECO opening book detection, live clocks and time-trouble tracking, Opening/Middlegame/Endgame accuracy, ACPL, clickable critical moments, 1-click AI Game Reports, annotated PGN export (`[%eval]`, `[%clk]`), and 7-piece Syzygy tablebase verdicts. The **Facts** tab lists deterministic tactical motifs (forks, pins, discovered attacks, back-rank weakness) and pawn structure with hoverable squares.
- **Explore and test ideas:** Drag consecutive pieces on the board (including a 4-piece promotion picker) to build a multi-move **What if** line you can step through with `←`/`→` and send to the coach. Open **Compare** in the chat bar to ask why one candidate move beats another, flip on **Socratic** mode so cAIssa asks guiding questions before giving away the refutation, or hit **Retry** on any mistake or blunder to replay the position spoiler-free.
- **Mistake Notebook, Multi-Game Scanner, and Drills:** Open the **Notebook** tab to review saved mistakes stored locally in `~/.caissa/notebook/` (plain Markdown with YAML frontmatter plus an auto-updated `patterns.md`, isolated from personal vaults), or batch-scan your last 15–25 Lichess or Chess.com games in parallel to find phase leaks, recurring opening errors, and clock habits. Practice due positions with spaced-repetition **Board Drills** (`1d → 3d → 7d → 14d`) supporting 2–3 move tactical sequences and a mixed **No-Hint** mode that mixes blunders with quiet and defensive positions.
- **Optional Human ELO Lens (Maia-3):** Turn on Maia-3 in settings (`maia3-5m.fp16.onnx`, ~11 MB downloaded on demand and cached locally via SIMD WASM) to see what percentage of players at your rating find the best move vs. engine-only subtleties and practical human alternatives, both in the UI and inside the coach prompt.
- **Readable and configurable:** Tune Stockfish MultiPV lines (`1–5`), best-move arrows (`0–5`), and search depth (`d10–d20`) from the Lichess-style header. Switch English/Spanish (auto-detected from browser locale, defaulting to English), choose global piece notation (`KQRBN`, Spanish `RDTAC`, or solid figurines `♚♛♜♝♞`), pick target square highlights (`Soft tint`, `Ring`, `Corners`), scale coach text (`Normal`, `Large`, `Extra`), switch `Editorial` serif or `Clean Sans`, and toggle reduced motion.

## Themes

Four themes are built into the settings popover. Every theme and all 10 move quality badges are checked in CI against WCAG 2.1 AA contrast (`>= 4.5:1`).

| Editorial (NYT Games, Stripe Press) | Precision Dark (Linear, Raycast) |
| :---: | :---: |
| ![Editorial theme](docs/assets/theme-editorial.png) | ![Precision Dark theme](docs/assets/theme-linear.png) |
| Warm Studio (Chess.com, Lichess) | Swiss Grid (Teenage Engineering, Braun) |
| ![Warm Studio theme](docs/assets/theme-warm.png) | ![Swiss Grid theme](docs/assets/theme-swiss.png) |

## Running it locally

Requires Node.js 20 or newer (tested on Node 22).

```bash
git clone https://github.com/edugbau/caissa.git
cd caissa
npm install
npm run dev
```

The `postinstall` script copies `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` from `node_modules/stockfish` into `public/stockfish/`.

Open `http://localhost:5173` on the host, or the printed `Network` URL (`http://<your-lan-ip>:5173`) from another device on the same LAN (tablet, phone, or laptop). In dev mode Vite listens on `0.0.0.0` while restricting `/api/local-cli/*`, `/api/notebook/*`, and `/api/chesscom/*` to private LAN / loopback same-origin requests (public IPs and cross-site requests are always rejected). For strict loopback-only mode, run `npm run dev:local`.

## Connecting an AI model

### 1. Local CLI bridge (use an existing subscription without an API key)

When running locally with `npm run dev` or `npm run preview`, pick **Local CLI (Sub)** in **AI Settings** (or switch models from the chat composer once configured). cAIssa detects installed official CLIs on the host and streams their output live (`agy`, `claude`, and `codex` via NDJSON streaming, plus `gemini`). For Antigravity (`agy`), it reads `agy models` live and splits model family and reasoning effort into separate selectors so you cannot pick an invalid combination.

| Subscription | CLI | One-time setup on the host |
| --- | --- | --- |
| Google Antigravity | `agy` | `agy login` |
| Claude Pro / Max | `claude` | `npm i -g @anthropic-ai/claude-code && claude login` |
| ChatGPT Plus / Pro | `codex` | `npm i -g @openai/codex && codex login` |
| Google / Gemini | `gemini` | `npm i -g @google/gemini-cli && gemini` |

### 2. Bring your own API key (BYOK)

Keys stay in your browser's `localStorage` and go straight to the provider you choose:

- **Google Gemini:** `gemini-2.5-flash` (free tier in Google AI Studio), `gemini-2.5-pro`, `gemini-2.0-flash`
- **OpenAI:** `gpt-4o-mini`, `gpt-4.1-mini`, `gpt-4.1`, `gpt-4o`, `o4-mini`
- **Anthropic:** `claude-3-5-haiku-latest`, `claude-sonnet-4-20250514`, `claude-3-7-sonnet-latest`
- **OpenRouter:** `google/gemini-2.5-flash`, `openai/gpt-4o-mini`, `anthropic/claude-3.5-haiku`, `deepseek/deepseek-chat`
- **Ollama (local, offline):** `qwen2.5:14b`, `llama3.1:8b`, `gemma3:12b`, `mistral` (no key needed)
- **Custom OpenAI-compatible:** Groq, DeepSeek, LM Studio, Together, or any `/chat/completions` endpoint

### 3. No API key or CLI

Click **Copy prompt** on any move. cAIssa finishes Stockfish analysis on that position and copies the verified context prompt to your clipboard so you can paste it into ChatGPT, Claude, or Gemini in another tab.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `←` / `→` | Previous / Next move (or step inside a Coach walkthrough or multi-move What-If line) |
| `Space` / `Shift+Space` | Next / Previous key moment (`Enter` / `Space` advances to the next Drill after solving) |
| `E` | Explain current move with cAIssa |
| `Home` / `↑` | Start position |
| `End` / `↓` | Final move |
| `F` | Flip board (works in Review and Drills) |
| `Esc` | Exit active Coach walkthrough, What-If exploration, promotion picker, or popover |

## Tests

```bash
npm run typecheck   # TypeScript strict check across src/, server/, and tests/
npm test            # 87 Vitest tests organized by domain under tests/ (engine/, ai/, board/, config/, notebook/, server/)
npm run build       # Production Vite bundle
```

## Further reading

- [Roadmap](ROADMAP.md): completed milestones and upcoming phases
- [Creative Ideas](docs/CREATIVE_IDEAS.md): post-Phase 4 pedagogy and product proposals combining Stockfish, Maia-3, and the AI Coach
- [Architecture](docs/ARCHITECTURE.md): engine pipeline, progressive JSON streaming, multi-move step playback, local CLI bridge, and mistake notebook
- [Contributing](CONTRIBUTING.md): project layout, adding themes or providers, and PR checks
- [License](LICENSE): GNU AGPL-3.0
