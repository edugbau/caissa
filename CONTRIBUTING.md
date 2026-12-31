# Contributing to cAIssa

Thanks for your interest in contributing to **cAIssa**!

## Local Development

```bash
git clone https://github.com/edugbau/caissa.git
cd caissa
npm install
npm run dev
```

- Requires **Node.js 20+** (CI runs **Node 22**, matching `.nvmrc`).
- `npm install` runs `postinstall` to copy `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` into `public/stockfish/` (ignored by git), and `prepare` configures `.githooks/` (`commit-msg` Conventional Commits check + `pre-push` `main` guard & typecheck).

## Branch, Commit & PR Workflow

- Always work on a dedicated feature branch (never push directly to `main`; `main` is protected by GitHub Rulesets).
- Keep commits atomic and follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`). PR titles are validated automatically in CI.
- Open a Pull Request against `main` and ensure the `verify` CI check passes before merging.

## Project Layout

```text
caissa/
├── server/                 # Vite middlewares (Local CLI bridge, ~/.caissa/notebook plugin, Chess.com URL proxy)
├── src/
│   ├── engine/             # Stockfish 19 WASM worker, Maia-3 ONNX/WebGPU, Syzygy, opening book, motifs,
│   │                       #   Win% classifier, board facts, Lichess & Chess.com importers, multi-game scanner
│   ├── ai/                 # Structured JSON coach, progressive streaming parser, Socratic & compare prompts,
│   │                       #   tool loop, notation hover, verified model catalogs
│   ├── notebook/           # Mistake notebook client store, spaced-repetition & No-Hint drills, pattern memory
│   ├── config/             # Themes, i18n (EN/ES), notation & reading prefs, localStorage, ASMR Web Audio
│   ├── components/
│   │   ├── board/          # Chessground panel, BoardAnnotationsOverlay, MoveQualityBadge, EvalBar, EvalGraph
│   │   ├── header/         # LatestGamePopover (1-click latest game & auto-watch)
│   │   ├── notebook/       # Full-tab NotebookView (Analytics, Mistakes, Drills, Multi-Game Scanner, Export)
│   │   ├── review/         # ReviewPanel, CaissaAvatar, QuickModelPicker, DrillPanel
│   │   └── modals/         # SettingsPopover, ImportModal, AISettingsModal, ModalDialog
│   └── types/              # Shared TypeScript interfaces
├── tests/                  # Domain-mirrored Vitest suite (ai/, board/, config/, engine/, notebook/, server/)
└── docs/                   # Architecture guide, creative ideas backlog, real-app GIF demos & theme previews
```

## Verification Checklist Before Opening a PR

Run all checks locally:

```bash
npm run typecheck
npm test
npm run build
```

For any UI, board, arrow, badge, theme, or animation change, visually verify the running app in a real browser (`npm run dev`).

### Adding a New Theme
1. Add the theme metadata in `src/config/themes.ts`.
2. Define its `[data-theme="..."]` CSS tokens in `src/index.css`.
3. Add the theme ID to `tests/config/accessibility.test.ts` so every text/surface/accent/badge pair is automatically verified against **WCAG 2.1 AA (≥ 4.5:1)**.

### Adding an AI Provider or Model
1. Add verified model IDs in `src/ai/modelCatalog.ts` (never guessed shorthand names).
2. Add provider presets in `src/config/storage.ts` and localized hints in `src/config/i18n.ts`.
3. Add a mocked-fetch test in `tests/ai/providers.test.ts` covering headers, streaming chunks, and error handling.
