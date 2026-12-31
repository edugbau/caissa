# Contributing to cAIssa

Thanks for your interest in contributing to **cAIssa**!

## Local Development

```bash
git clone https://github.com/edugbau/caissa.git
cd caissa
npm install
npm run dev
```

`npm install` automatically runs the `postinstall` script to copy `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` into `public/stockfish/` (ignored by git).

## Project Layout

```text
caissa/
├── server/                 # Vite middlewares (Local CLI bridge + ~/.caissa/notebook filesystem plugin)
├── src/
│   ├── engine/             # Stockfish 19 WASM worker, Win% classifier, board facts, Lichess API
│   ├── ai/                 # Structured JSON coach, progressive streaming parser, tool loop, model catalogs
│   ├── notebook/           # Mistake notebook client store, pattern analytics, personalized coach memory
│   ├── config/             # Themes, i18n (EN/ES), reading/board preferences, localStorage, ASMR Web Audio
│   ├── components/
│   │   ├── board/          # Chessground panel, BoardAnnotationsOverlay, MoveQualityBadge, EvalBar, EvalGraph
│   │   ├── review/         # ReviewPanel, CaissaAvatar, QuickModelPicker, DrillPanel
│   │   └── modals/         # SettingsPopover, NotebookModal, ImportModal, AISettingsModal
│   └── types/              # Shared TypeScript interfaces
├── tests/                  # Vitest unit, mock-provider, CLI bridge, notebook & WCAG AA tests
└── docs/                   # Architecture guide, animated demos & theme preview assets
```

## Verification Checklist Before Opening a PR

Run all checks locally:

```bash
npm run typecheck
npm test
npm run build
```

### Adding a New Theme
1. Add the theme metadata in `src/config/themes.ts`.
2. Define its `[data-theme="..."]` CSS tokens in `src/index.css`.
3. Add the theme ID to `tests/config/accessibility.test.ts` so every text/surface/accent/badge pair is automatically verified against **WCAG 2.1 AA (≥ 4.5:1)**.

### Adding an AI Provider or Model
1. Add verified model IDs in `src/ai/modelCatalog.ts` (never guessed shorthand names).
2. Add provider presets in `src/config/storage.ts` and localized hints in `src/config/i18n.ts`.
3. Add a mocked-fetch test in `tests/ai/providers.test.ts` covering headers, streaming chunks, and error handling.
