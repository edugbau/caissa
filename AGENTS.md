# AGENTS.md — Repository Rules for cAIssa

Follow these rules whenever modifying **cAIssa**:

## 1. Visual Verification Is Mandatory for UI Changes
- **Every change to the UI, layout, board, arrows, badges, themes, or animations MUST be visually verified in a real browser against the running app (`npm run dev`) before considering the task done.**
- Inspect rendered screenshots directly: verify alignment, board coordinates, arrows (including knight L-arrows and flipped orientation), square highlights, move quality badges, contrast, and responsive spacing.
- Never assume SVG geometry, CSS positioning, or Chessground layers look right based on code or unit tests alone.

## 2. README & Documentation Media Must Come From the Real App
- **Never create hand-coded or simulated SVG/HTML mockups to represent the app in `README.md` or `docs/`.**
- Every screenshot and animation embedded in `README.md` MUST be captured directly from the real running cAIssa application (real PNG screenshots and real animated `.gif` recordings so they render and animate natively on GitHub).
- Whenever UI visuals change meaningfully, re-capture the affected real screenshots / GIFs so `README.md` always matches the actual product.

## 3. Quality, Accessibility & Safety Gates
- Before committing, always run:
  ```bash
  npm run typecheck
  npm test
  npm run build
  ```
- Maintain **WCAG 2.1 AA (`>= 4.5:1`)** contrast across all 4 themes (`editorial`, `linear`, `warm`, `swiss`) and all 10 move quality badges (enforced by `tests/config/accessibility.test.ts`).
- Keep the local Mistake Notebook strictly isolated in `~/.caissa/notebook/` (or `CAISSA_NOTEBOOK_DIR`); never read or modify a user's personal Obsidian vault.
- Never bypass CLI authentication or spawn CLIs with `shell: true`.
- Keep git commits atomic using Conventional Commits.

## 4. Branch, Pull Request & Live Port Preview Workflow
- **Every change MUST be developed on a dedicated feature branch** (using a separate git worktree when `main` is actively served on port `5173`).
- Validate every branch before opening a PR: `npm run typecheck`, `npm test`, `npm run build`, real-browser visual check (Rule 1), and UI anti-slop rules in `.unslop-ui/taste.md`.
- Push the branch, **open a Pull Request against `main`** (`gh pr create`), and **start the updated app on a new port** (e.g., `5177`) so the user can inspect and compare changes side-by-side against `main`.
- **Only merge the PR into `main` after the user validates the preview.** Once merged, stop the preview server, remove the temporary worktree, and delete the merged branch.
