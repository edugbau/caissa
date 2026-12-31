<div align="center">

# cAIssa

Chess game review with local Stockfish 19 (WASM) and an AI coach connected to your own API key or CLI subscription.

![Stockfish 19 WASM](https://img.shields.io/badge/Engine-Stockfish_19_NNUE_(WASM)-1f5c3a?style=flat-square)
![WCAG 2.1 AA](https://img.shields.io/badge/Accessibility-WCAG_2.1_AA-2563a6?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-42_Passing-166534?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-524f48?style=flat-square)

<br />

![cAIssa editorial theme preview](docs/assets/theme-editorial.svg)

</div>

## Why this exists

Chess.com's Game Review gives clear move ratings and plain-language explanations, but it sits behind a paywall and caps how many games you can review. Lichess lets you analyze every game for free with Stockfish, but seeing `-2.4` on the eval bar doesn't explain why a move failed or what plan the engine had in mind.

cAIssa splits calculation from explanation. Stockfish 19 runs locally in your browser via a 1.8 MB single-threaded WASM worker (no COOP/COEP headers required, so it works over plain HTTP on a home network). Before any model is called, `chess.js` extracts the concrete facts of the position: material count, undefended pieces, game phase, Win% drop, and the material outcome of Stockfish's best line and refutation. The LLM only translates that verified calculation into an explanation for your ELO (`800` to `2200+`), rather than trying to calculate tactics from a raw FEN.

## What you can do with it

- Enter any Lichess username (no login needed) to load your recent games, jump straight to mistakes and blunders with **Key moment**, and ask for an interactive coaching breakdown.
- Click through structured step-by-step walkthroughs linked directly to Stockfish's calculated lines, toggle spoiler-free hints, highlight target squares and tactical arrows on the board, and ask follow-ups — if you ask about a move Stockfish hasn't evaluated yet, the coach runs Stockfish on it first via `evaluate_moves` before answering.
- Save blunders and mistakes to your local **Mistake Notebook** (`~/.caissa/notebook/`, stored as plain Markdown + YAML frontmatter + `patterns.md`, isolated from personal vaults). cAIssa tracks your recurring patterns, feeds a brief summary back to the coach, and lets you drill due mistakes directly on the board with spaced intervals and no engine spoilers.
- Drag any piece on the board to test an alternative move you considered during the game. Stockfish evaluates the branch immediately, and **Ask cAIssa** explains whether the idea works or how the opponent refutes it.
- Paste any PGN (from Chess.com, Lichess, or over-the-board games) to run full local Stockfish analysis with accuracy percentages, an advantage graph, and move badges (`!!`, `!`, `★`, `✓`, `?!`, `?`, `✕`, `??`).
- Use the Lichess-style live analysis header to toggle Stockfish on or off, inspect `1–5` clickable MultiPV lines, hover a line to preview its arrow, and adjust arrow count (`0–5`), line count (`1–5`), and depth (`d10–d20`) from the settings popover.
- Play through moves with synthesized Web Audio wood sounds (distinct audio for moves, captures, castling, checks, blunders, and brilliant moves) and switch between English and Spanish (auto-detected from your browser locale, defaulting to English).

## Themes

Four themes are built into the settings popover. Every theme has its own board palette, typography, and contrast ratios tested against WCAG 2.1 AA (`>= 4.5:1`).

| Editorial (NYT Games, Stripe Press) | Precision Dark (Linear, Raycast) |
| :---: | :---: |
| ![Editorial theme](docs/assets/theme-editorial.svg) | ![Precision Dark theme](docs/assets/theme-linear.svg) |
| Warm Studio (Chess.com, Lichess) | Swiss Grid (Teenage Engineering, Braun) |
| ![Warm Studio theme](docs/assets/theme-warm.svg) | ![Swiss Grid theme](docs/assets/theme-swiss.svg) |

## Running it locally

Requires Node.js 20 or newer (tested on Node 22).

```bash
git clone https://github.com/edugbau/caissa.git
cd caissa
npm install
npm run dev
```

The `postinstall` script copies `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` from `node_modules/stockfish` into `public/stockfish/`.

Open `http://localhost:5173`. Vite listens on `0.0.0.0` by default, so you can also open `http://<your-lan-ip>:5173` from a phone or tablet on the same network.

## Connecting an AI model

### 1. Local CLI bridge (use an existing subscription without an API key)

When running locally with `npm run dev` or `npm run preview`, pick **Local CLI (Sub)** in **AI Settings**. cAIssa detects which official CLIs are installed on the host and streams their output directly to the coach panel. For Antigravity (`agy`), it also queries `agy models` live and splits model family and reasoning effort into separate controls so you cannot pick an invalid combination.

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
| `←` / `→` | Previous / Next move |
| `Home` / `↑` | Start position |
| `End` / `↓` | Final move |
| `F` | Flip board |
| `Esc` | Close settings popover |

## Tests

```bash
npm run typecheck   # TypeScript strict check across src/, server/, and tests/
npm test            # 42 Vitest tests (engine, structured JSON coach & tool loop, local notebook, mocked providers, mock CLIs, WCAG 2.1 AA)
npm run build       # Production Vite bundle
```

## Further reading

- [Architecture](docs/ARCHITECTURE.md): engine pipeline, fact extraction, Local CLI bridge security, and performance details
- [Contributing](CONTRIBUTING.md): project layout, adding themes or providers, and PR checks
- [License](LICENSE): MIT
