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

---

## Planned Phases

### Phase 3 — Daily Flow & Reading Polish
3. **Global Chess Notation Selector (`KQRBN` / `RDTAC` / Figurines `♔♕♖♗♘`)** across the move list, live PV lines, and Coach cards.
4. **One-Click «Latest Game» & Post-Game Auto-Watch** in the header to immediately pull and analyze your most recently finished Lichess or Chess.com game.

### Phase 4 — Active Learning & Deep Analysis
5. **Multi-Move Tactical Drills (2–3 ply puzzles) + «No-Hint» Mode** (mixing tactical, defensive, and quiet positions so you don't know in advance whether a tactic exists).
6. **Multi-Move What-If Variation Tree + Candidate Move Comparator** (*«Why is A better than B?»*) with full line history and direct Coach comparison between two candidate plans.
7. **Advanced Tactical/Positional `boardFacts.ts` + Syzygy 7-Piece Tablebase**: deterministic detectors for forks, pins, discovered attacks, back-rank mates, passed/isolated/doubled pawns, king safety, plus exact `WIN/DRAW/LOSS` endgame verdicts via Lichess Syzygy API when `<= 7` pieces remain.
8. **Socratic Coach Mode + Full CLI Streaming Parity** (`claude` `--output-format stream-json --include-partial-messages` and `codex`).

### Phase 5 — Longitudinal Analytics, Export & Offline Studio
9. **Notebook Analytics Dashboard + Weekly AI Study Plan + Printable PDF / Markdown Report Export** styled like an annotated chess book.
10. **«Play From Here» vs. Calibrated Stockfish (`UCI_LimitStrength` + `UCI_Elo`)** to practice converting winning positions or defending mistakes at your target ELO.
11. **100 % Offline PWA + Board Studio (independent piece sets & board editor) + Shareable PNG Cards** for `!!` / `??` moments.
