<div align="center">

# ♞ c**AI**ssa

**Stockfish 19 calculates. AI explains.**  
*A Lichess-inspired chess game review studio powered by local Stockfish 19 NNUE (WASM) and your own AI provider or subscription CLI — zero engine limits, zero hallucinated tactics.*

![Stockfish 19 WASM](https://img.shields.io/badge/Engine-Stockfish_19_NNUE_(WASM)-1f5c3a?style=flat-square)
![WCAG 2.1 AA](https://img.shields.io/badge/Accessibility-WCAG_2.1_AA_Verified-2563a6?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-32_Passing-166534?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-524f48?style=flat-square)

<br />

![cAIssa — Editorial Theme Preview](docs/assets/theme-editorial.svg)

</div>

---

## Why cAIssa?

Chess.com's Game Review gives friendly move quality badges and human coach explanations, but gates analysis behind paywalls and doesn't let you freely review games on demand. Lichess lets you analyze every game for free with Stockfish, but leaves beginners wondering *why* `-2.4` is bad or *what plan* makes the engine's move better.

**cAIssa combines the best of both worlds:**

1. **Stockfish 19 NNUE runs locally in your browser** (1.8 MB single-threaded WASM Web Worker — unlimited, free, works over plain HTTP on your LAN).
2. **`chess.js` extracts verified board facts** (material balance, hanging/undefended pieces, refutation lines, net material outcome of each PV, game phase, Win% delta).
3. **Your LLM only explains the verified calculation** at your target ELO (`800` – `2200+`) — never inventing tactics or misreading FENs.

---

## Use Cases

- **Post-game Lichess blunder review:** Type your Lichess username (no login required), pick any recent game in one click, jump directly between mistakes/blunders with **Key moment**, and understand *why* each tactic works.
- **Interactive «What if…?» exploration:** Drag any piece on the board to try an idea you considered during the game. Stockfish evaluates your alternative on the spot, and one click on **Ask cAIssa** explains why your idea succeeds or gets refuted.
- **Coach with your existing AI subscription (no API key):** Connect **Antigravity (`agy`)**, **Claude Code**, **OpenAI Codex**, or **Gemini CLI** via cAIssa's local Vite CLI bridge, or click **Copy prompt** to paste a Stockfish-verified prompt straight into ChatGPT / Claude / Gemini web.
- **Review Chess.com or OTB games for free:** Paste any standard PGN, run full local Stockfish analysis in your browser, and get accuracy percentages, advantage graph, and move badges (`!!`, `!`, `★`, `✓`, `?!`, `?`, `✕`, `??`).
- **100% private offline coaching:** Point cAIssa at a local **Ollama** instance (`qwen2.5:14b`, `llama3.1:8b`, `gemma3:12b`) so neither your games nor your prompts ever leave your machine.

---

## 4 Built-in WCAG 2.1 AA Themes

Switch instantly from the Lichess-style settings popover — every theme includes its own board palette, typography, and mathematically verified **≥ 4.5:1** contrast ratios.

| **Editorial** *(NYT Games · Stripe Press)* | **Precision Dark** *(Linear · Raycast)* |
| :---: | :---: |
| ![Editorial theme](docs/assets/theme-editorial.svg) | ![Precision Dark theme](docs/assets/theme-linear.svg) |
| **Warm Studio** *(Chess.com · Lichess)* | **Swiss Grid** *(Teenage Eng. · Braun)* |
| ![Warm Studio theme](docs/assets/theme-warm.svg) | ![Swiss Grid theme](docs/assets/theme-swiss.svg) |

---

## Key Features

- **Lichess-inspired Live Analysis Panel:** Stockfish 19 ON/OFF pill switch, live score & depth, `1–5` clickable MultiPV lines (hover to preview arrows, click any move to step into the variation), and interactive advantage sparkline.
- **Synced Engine Arrows with Settle Delay:** Arrows always match the exact position on the board (validated via `chess.js`), with configurable `0–5` arrow count, `1–5` MultiPV lines, and `d10–d20` depth sliders.
- **ASMR Wooden Chess Audio:** Synthesized Web Audio walnut *thocks*, wood-on-wood capture clacks, two-piece castling cadence, subtle marimba check/brilliant chimes, and organic pitch variation.
- **Auto-detected Localization (`EN` / `ES`):** Defaults to English and switches automatically to Spanish when the browser's primary locale is Spanish (overridable anytime in settings).
- **Split Model + Reasoning Effort Selector:** Live model discovery from `agy models` grouped into `(Model Family, Effort)` controls so invalid combinations can never be selected.

---

## Quick Start

### Prerequisites
- Node.js `>= 20` (tested on Node 22)

### Run Locally

```bash
git clone https://github.com/edugbau/caissa.git
cd caissa
npm install
npm run dev
```

`npm install` automatically runs `postinstall` to copy `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` into `public/stockfish/`.

Open `http://localhost:5173` — or from any phone/tablet on your local network using `http://<your-lan-ip>:5173` (Vite binds to `0.0.0.0` out of the box, and single-threaded WASM works over plain HTTP).

---

## Connecting an AI Provider

### Option A: Use Your Existing AI Subscription (Local CLI Bridge — No API Key)

When running cAIssa locally (`npm run dev` or `npm run preview`), select **Local CLI (Sub)** in **AI Settings**:

| Subscription | Official CLI | Setup on host |
| --- | --- | --- |
| **Google Antigravity** | `agy` | `agy login` *(auto-discovers live models & effort levels)* |
| **Claude Pro / Max** | `claude` | `npm i -g @anthropic-ai/claude-code && claude login` |
| **ChatGPT Plus / Pro** | `codex` | `npm i -g @openai/codex && codex login` |
| **Google / Gemini** | `gemini` | `npm i -g @google/gemini-cli && gemini` |

### Option B: Bring Your Own API Key (BYOK)

API keys are stored **only in your browser's `localStorage`** and sent directly to your chosen provider:

- **Google Gemini** (`gemini-2.5-flash` — generous free tier in Google AI Studio)
- **OpenAI** (`gpt-4o-mini`, `gpt-4.1-mini`, `gpt-4o`, `o4-mini`)
- **Anthropic** (`claude-3-5-haiku-latest`, `claude-sonnet-4-20250514`)
- **OpenRouter** (one key for dozens of models)
- **Ollama (Local)** (`http://localhost:11434/v1`, no key needed)
- **Custom OpenAI-compatible** (Groq, DeepSeek, LM Studio, Together, etc.)

### Option C: Zero Setup (Copy Verified Prompt)

Click **Copy prompt** on any move to run local Stockfish enrichment and copy a hallucination-resistant coaching prompt to your clipboard for pasting into any web chat.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `←` / `→` | Previous / Next move |
| `Home` / `↑` | Jump to start position |
| `End` / `↓` | Jump to final move |
| `F` | Flip board orientation |
| `Esc` | Close active popover |

---

## Testing & Verification

```bash
npm run typecheck   # Strict TypeScript check (src/, server/, tests/)
npm test            # 32 Vitest tests (engine, mock providers, mock CLI executables, WCAG 2.1 AA)
npm run build       # Production Vite bundle
```

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) — Engine pipeline, anti-hallucination fact extractor, Local CLI bridge security model, and performance architecture.
- [Contributing Guide](CONTRIBUTING.md) — Folder layout, adding themes/providers, and PR checklist.
- [License](LICENSE) — MIT.
