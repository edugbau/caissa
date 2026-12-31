# cAIssa Roadmap

This roadmap tracks completed milestones and planned phases for **cAIssa** (Stockfish 19 WASM + Maia-3 human ELO lens + BYOK / Local CLI AI Coach).

---

## Completed

### v0.1 — Core Review Studio & Local Coaching
- Local Stockfish 19 NNUE WASM worker (`1.8 MB`, single-threaded, works over plain HTTP)
- Deterministic board fact extraction (`chess.js`: material balance, hanging pieces, game phase, PV material deltas)
- Streaming structured AI Coach cards with progressive 60 fps reveal, animated multi-ply walkthroughs, interactive EN/ES notation hover, rounded L-shaped knight arrows, and `evaluate_moves` Stockfish tool loop
- Local CLI subscription bridge (`agy`, `claude`, `codex`, `gemini`) + BYOK API providers (Gemini, OpenAI, Anthropic, OpenRouter, Ollama, custom OpenAI-compatible)
- Isolated local **Mistake Notebook** (`~/.caissa/notebook/`) with spaced-repetition **Board Drills** (`1d -> 3d -> 7d -> 14d`)
- Four WCAG 2.1 AA verified themes (`Editorial`, `Precision Dark`, `Warm Studio`, `Swiss Grid`) + English/Spanish UI

### v0.2 — Audit 1 Hardening + Quick Wins
- Full server/LAN security hardening (loopback default, CSRF/Origin/Host/Content-Type guards, bounded JSON bodies, CLI concurrency cap, safe env allowlist, atomic notebook writes, CSP)
- Direct **Chess.com** & **Lichess** username import, standalone **FEN** loader, and annotated **PGN export** (`[%eval]`, `[%clk]`)
- Live clocks on board + `time_trouble` / rushed-move detection + Opening/Middlegame/Endgame phase accuracy, ACPL, critical moments, and 1-click **AI Game Report**
- Interactive `EvalGraph` hover tooltip, 4-piece promotion picker, `E` / `Space` / `Shift+Space` shortcuts, and session persistence

### Phase 1 — Fast Engine Foundation & AGPL-3.0
- Switched license to **GNU AGPL-3.0** (matching Stockfish 19 GPLv3 and unlocking Maia-3 cleanly)
- Persistent **IndexedDB** evaluation cache (`caissa-eval-cache-v1`, transposition-safe normalized FEN keys)
- **2-pass Stockfish full-game analysis** (fast sweep `depth <= 10, multipv 1` + deep MultiPV refinement on critical swings and sacrifices)
- Offline **CC0 ECO opening book** (`A00–E99`, accurate `bookPlies` and auto-filled ECO/opening names)
- **Retry Mistake** (`Reintentar`) button directly in the Coach header + **0 px layout-shift static PV strip**

### Phase 2 — Maia-3 Human ELO Lens + Fast Multi-Game Scanner
- **Lazy Maia-3 Human ELO Lens (`onnxruntime-web/wasm`)**: pinned Hugging Face revision of `maia3-5m.fp16.onnx` (~10.8 MB, downloaded on demand and cached in browser Cache API), strict-CSP safe SIMD WASM inference, empirical Chess.com ↔ Lichess ELO offset, human-findability verdicts & practical alternatives surfaced in the UI and AI Coach context, with deterministic heuristic fallback when off or offline.
- **Fast Multi-Game Scanner (Last 15–25 Games → Mistake Notebook)**: batch-fetches recent Lichess or Chess.com games, runs an isolated parallel Stockfish worker pool (+ IndexedDB cache and server eval reuse), aggregates phase impact, recurring opening leaks, and increment-aware clock habits, and populates `~/.caissa/notebook/` with human-prioritized mistakes in one click.

### Phase 3 — Daily Flow & Reading Polish
- **Global Chess Notation Selector (`KQRBN` / `RDTAC` / Figurines `♚♛♜♝♞`)**: switches piece notation globally across the move verdict header, live Stockfish MultiPV lines, Coach cards & prose, Moves list, Critical moments, Facts refutation, Board overlay banners, Drills, and Notebook cards — with full figurine support in interactive hover (`8.♝xb4`, `♞f3`).
- **One-Click «Latest Game» & Post-Game Auto-Watch**: compact header control to configure your Lichess or Chess.com handle, pull your most recently finished game in one click (automatically flipping to your color and launching 2-pass Stockfish analysis when needed), pre-fill the Notebook scanner handle, and optionally auto-watch every 25s while the tab is visible (auto-loading when idle or showing a non-intrusive «New game» pill when busy in a Drill or Coach session).

### Phase 4 — Active Learning & Deep Analysis
- **Multi-Move Tactical Drills (2–3 ply puzzles) + «No-Hint» Mode**: verifies multi-ply Stockfish PVs by playing the opponent's forced reply after each player move, and adds a mixed **No-Hint drill** interleaving saved mistakes with quiet/defensive positions so the student must decide whether a tactic exists at all.
- **Multi-Move What-If Variation Line + Candidate Move Comparator**: dragging consecutive pieces in What-If builds an interactive multi-move variation strip in the board header, and **Compare** lets the Coach contrast any two candidate moves (*«Why is A better than B?»*) backed by Stockfish PVs.
- **Advanced Tactical/Positional `boardFacts.ts` + Syzygy 7-Piece Tablebase**: deterministic detectors for forks, absolute/relative pins, discovered attacks/checks, back-rank weakness, passed/isolated/doubled pawns, and king safety, plus exact `WIN/DRAW/LOSS` endgame verdicts (DTZ/DTM) via Lichess Syzygy API when `<= 7` pieces remain.
- **Socratic Coach Mode + Full CLI Streaming Parity + Chess.com URL Import**: toggleable Socratic questioning mode in the composer & settings, real-time NDJSON streaming for `claude` (`--output-format stream-json --include-partial-messages`) and `codex` (`exec --json`), and direct **Chess.com game URL** import (PubAPI + TCN callback fallback).

---

## Planned Phases

### Phase 5 — Longitudinal Analytics, Export & Offline Studio
9. **Notebook Analytics Dashboard + Weekly AI Study Plan + Printable PDF / Markdown Report Export** styled like an annotated chess book.
10. **«Play From Here» vs. Calibrated Stockfish (`UCI_LimitStrength` + `UCI_Elo`)** to practice converting winning positions or defending mistakes at your target ELO.
11. **100 % Offline PWA + Board Studio (independent piece sets & board editor) + Shareable PNG Cards** for `!!` / `??` moments.

---

## Creative Backlog

See [docs/CREATIVE_IDEAS.md](docs/CREATIVE_IDEAS.md) for the curated creative product and pedagogy proposals (Human Trap & Above-Your-ELO Radar, Maia-3 ELO Ladder, Clock vs. Cliff, Notebook Déjà Vu, Practical Expectation in Compare, Spoiler-Free Post-Game Autopsy, ELO Nemesis Sparring, Playing-Style X-Ray, Calculation-Fog Visualization Drills, and Engine vs. Human Master margin notes).
