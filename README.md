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

Chess.com's Game Review gives clear move ratings and plain-language explanations, but it sits behind a paywall and caps how many games you can review. Lichess lets you analyze every game for free with Stockfish, but seeing `-2.4` on the eval bar doesn't explain why a move failed or what plan the engine had in mind.

cAIssa separates calculation from explanation. Stockfish 19 runs locally in your browser via a 1.8 MB single-threaded WASM worker (no COOP/COEP headers required, so it works over plain HTTP on a home network). Before any model is called, `chess.js` extracts the concrete facts of the position: material count, undefended pieces, game phase, Win% drop, and the material outcome of Stockfish's best line and refutation. The LLM translates that verified calculation into an explanation for your ELO (`800` to `2200+`), instead of guessing tactics from a raw FEN.

## Interactive coaching in action

### Live streaming Coach, notation hover, and animated board steps

Click **Explain** and cAIssa streams the structured coaching card live as tokens arrive (`--output-format stream-json` for `agy` and SSE for API providers) with a smooth 60 fps character reveal. Hovering any move (`Bxf7+`, `8.Bxb4`) or square (`f7`, `b4`) inside the explanation pulses that square on the board — and draws a preview arrow whenever the move is legal in the visible position. Clicking **Step 1**, **Step 2**, **Step 3**, or **Better plan** animates the sequence move by move (`480 ms` per ply) with rounded L-shaped knight arrows, theme-harmonized straight arrows, target square highlights, and live Stockfish updates while keeping the board fixed vertically.

<p align="center">
  <img src="docs/assets/demo-end-to-end.gif" alt="Real cAIssa recording: live streaming AI Coach explanation, hover preview arrow and pulsing square, and multi-step board animation" width="100%" />
</p>

### Move-by-move game review & live Stockfish 19 analysis

Step through any Lichess game or PGN with keyboard arrows or the move list to watch the evaluation bar, advantage graph, vector move quality badges (`Brilliant !!`, `Great !`, `Best ★`, `Mistake ?`, `Blunder ??`), Stockfish 19 MultiPV lines, and rounded knight L-arrows update live in sync.

<p align="center">
  <img src="docs/assets/demo-game-review.gif" alt="Real cAIssa recording: stepping through moves in the Italian Game with live Stockfish 19 MultiPV, move quality badges, and evaluation graph" width="100%" />
</p>

You can also switch models or reasoning effort directly from the chat composer, save mistakes to your local notebook, or ask follow-up questions about any move. If Stockfish hasn't evaluated the move you ask about, the coach runs Stockfish on it via `evaluate_moves` before answering.

## What you can do with it

- Enter any **Lichess or Chess.com username or direct game URL** (no login needed) or paste any **PGN or FEN** from Chess.com, Lichess, or over-the-board games — or use the 1-click **Latest** header control with optional **Post-Game Auto-Watch (25s)** to pull and auto-analyze your latest finished game as soon as it ends — with **2-pass local Stockfish 19 analysis**, persistent **IndexedDB eval caching**, offline **CC0 ECO opening book** detection, **Syzygy 7-piece endgame tablebase** verdicts (`WIN/DRAW/LOSS` + DTZ/DTM), deterministic **tactical & positional motif detectors** (forks, pins, discovered attacks, back-rank risk, pawn structure, king safety), overall + **Opening / Middlegame / Endgame phase accuracy**, ACPL, clickable **critical moments**, a 1-click **AI Game Report**, live **clocks & time-trouble detection**, interactive advantage graph tooltips, **Copy FEN / Export annotated PGN**, and vector move quality badges (`Brilliant !!`, `Great !`, `Best ★`, `Excellent ✓`, `Good`, `Book`, `Inaccuracy ?!`, `Mistake ?`, `Miss ✕`, `Blunder ??`).
- Drag consecutive pieces on the board (with an interactive 4-piece promotion picker on the 1st/8th rank) to build a **multi-move "What if" variation line** you can step back and forth through, use **Compare** in the Coach bar (*"Why is A better than B?"*) to contrast any two candidate moves with Stockfish, toggle **Socratic Coach mode** so cAIssa guides you with questions before giving away the answer, or click **Retry** on any Mistake, Miss, or Blunder to replay that position spoiler-free until you find a sound move verified by Stockfish.
- Save blunders and mistakes to your local **Mistake Notebook** (`~/.caissa/notebook/`, stored as plain Markdown with YAML frontmatter plus an auto-updated `patterns.md`, isolated from personal vaults), or use the built-in **Multi-Game Scanner** to batch-scan your last **15–25 Lichess or Chess.com games** in parallel (with IndexedDB caching) and automatically surface recurring phase weaknesses, opening leaks, and clock habits. cAIssa summarizes your recurring mistake patterns back to the coach and runs spoiler-free **multi-move Board Drills** (2–3 ply sequences) plus a mixed **No-Hint drill** (combining mistakes with quiet/defensive positions) with spaced intervals (`1d → 3d → 7d → 14d`).
- Opt into the **Human ELO Lens (Maia-3)** in settings (`maia3-5m.fp16.onnx`, lazy-downloaded ~11 MB and cached locally via strict-CSP SIMD WASM) to see what percentage of players at your ELO find the best move vs. engine-only subtleties and practical human alternatives — surfaced both in the review header/Facts tab and directly inside the AI Coach context.
- Use the Lichess-style live analysis header to toggle Stockfish on or off, expand or collapse MultiPV lines (`1–5`), hover any line to preview its arrow, and tune arrow count (`0–5`), line count (`1–5`), and search depth (`d10–d20`).
- Customize readability and visuals from the settings popover: switch between English and Spanish (auto-detected from your browser locale, defaulting to English), choose global chess notation (**`KQRBN`**, Spanish **`RDTAC`**, or **Figurines `♔♕♖♗♘`**) across PV lines, move lists, Coach prose, Drills, and Notebook cards, pick your target square highlight style (`Soft tint`, `Ring`, or `Corners`), scale Coach text (`Normal`, `Large`, `Extra`), choose between `Editorial` serif and `Clean Sans` reading fonts, and toggle reduced animations.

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

Open `http://127.0.0.1:5173`. By default Vite binds to loopback (`127.0.0.1`) and locks `/api/local-cli/*` and `/api/notebook/*` to local same-origin requests so your host CLIs and notebook are never exposed to other devices on your network. To opt in on a trusted LAN (for example from a tablet on the same Wi-Fi), start with `CAISSA_HOST=0.0.0.0 CAISSA_ALLOW_LAN_API=1 npm run dev`.

## Connecting an AI model

### 1. Local CLI bridge (use an existing subscription without an API key)

When running locally with `npm run dev` or `npm run preview`, pick **Local CLI (Sub)** in **AI Settings** (or switch models directly from the chat composer once configured). cAIssa detects which official CLIs are installed on the host and streams their output to the coach panel. For Antigravity (`agy`), it queries `agy models` live and splits model family and reasoning effort into separate controls so you cannot pick an invalid combination.

| Subscription | CLI | One-time setup on the host |
| --- | --- | --- |
| Google Antigravity | `agy` | `agy login` |
| Claude Pro / Max | `claude` | `npm i -g @anthropic-ai/claude-code && claude login` |
| ChatGPT Plus / Pro | `codex` | `npm i -g @openai/codex && codex login` |
| Google / Gemini | `gemini` | `npm i -g @google/gemini-cli && gemini` |

### 2. Bring your own API key (BYOK)

Keys stay in your browser's `localStorage` and go straight to the provider you choose:

- **Google Gemini:** `gemini-2.5-flash` (free tier available in Google AI Studio), `gemini-2.5-pro`, `gemini-2.0-flash`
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
| `←` / `→` | Previous / Next move (or Previous / Next step during a Coach walkthrough) |
| `Space` / `Shift+Space` | Next / Previous key moment |
| `E` | Explain current move with cAIssa |
| `Home` / `↑` | Start position |
| `End` / `↓` | Final move |
| `F` | Flip board |
| `Esc` | Exit active Coach walkthrough or close settings popover |

## Tests

```bash
npm run typecheck   # TypeScript strict check across src/, server/, and tests/
npm test            # 87 Vitest tests organized by domain under tests/ (engine/, ai/, board/, config/, notebook/, server/)
npm run build       # Production Vite bundle
```

## Further reading

- [Roadmap](ROADMAP.md): completed milestones and upcoming phases
- [Architecture](docs/ARCHITECTURE.md): engine pipeline, progressive JSON streaming, multi-move step playback, local CLI bridge, and mistake notebook
- [Contributing](CONTRIBUTING.md): project layout, adding themes or providers, and PR checks
- [License](LICENSE): GNU AGPL-3.0
