# Creative Product & Pedagogy Ideas

Backlog of original ideas collected from our post-Phase 4 creative audit. Each idea builds directly on cAIssa's existing browser stack (Stockfish 19 WASM, Maia-3 `600–2600` ELO model, deterministic tactical/positional detectors, `~/.caissa/notebook/`, and the structured AI Coach) while keeping the UI calm and uncluttered.

---

## 1. Quick Wins

### 1.1 Human Trap & Above-Your-ELO Radar
- **What the player sees:** Maia-3 already checks whether the best move was findable. Flipping the same calculation highlights two extra moments: **Human traps** (you played a natural move that ~45% of your ELO falls for, yet Stockfish refutes it for `-15%` win) and **Above your ELO** (you found the top move even though `<8%` of peers spot it).
- **Stack fit:** Zero extra model calls. `playedMoveHumanProb`, `bestMoveHumanProb`, and `maiaPrediction.moves[0]` already live in `src/engine/maia3Codec.ts`. Pass the flag into `buildCoachContextText` so the Coach explains why the trap looks tempting before refuting it.
- **UI restraint:** One quiet line inside the existing Maia-3 readout in `ReviewPanel.tsx`, with no extra cards or celebration badges.

### 1.2 Maia-3 ELO Ladder ("At what rating do players find this?")
- **What the player sees:** Seeing "8% at 1400 ELO" leaves an open question: is this an 1800 idea worth drilling now, or a 2500 subtlety? Showing four rating steps (`1200`, `1600`, `2000`, `2400`) tells you immediately where the move becomes standard.
- **Stack fit:** `predictMaia3Position(fen, elo, elo)` in `src/engine/maia3.ts` runs in milliseconds on WASM SIMD and caches by 50-ELO buckets. Four cached steps take under 40 ms and help the Coach calibrate how strict to be.
- **UI restraint:** A single inline monospace strip inside the Facts tab (`1200: 4% · 1600: 14% · 2000: 39% · 2400: 62%`) with the player's own band highlighted.

### 1.3 Clock vs. Cliff Diagnosis (Wasted Time vs. Rushed Only-Moves)
- **What the player sees:** Instead of only flagging low-clock blunders, cross time spent with actual position sharpness. Flag the 1–2 moves where you moved in `<4s` on an only-move (large `PV1 − PV2` gap) or burned `>90s` on a flat position where three moves evaluate identically.
- **Stack fit:** Pure math over `computeTimeSpentForMove` (`src/engine/gameSummary.ts`), `topLinesBefore[0]` vs `topLinesBefore[1]`, and optional Maia-3 move entropy. Feed the top 1–2 moments straight into `generateGameReport`.
- **UI restraint:** No new chart. At most 1–2 subtle clock markers on the existing `EvalGraph` plus one concrete sentence in the AI Game Report.

### 1.4 Notebook Déjà Vu During Live Review
- **What the player sees:** When you review a mistake (especially right after Auto-Watch pulls your latest game), cAIssa checks `~/.caissa/notebook/` for a prior mistake sharing the same opening family or tactical motif (`src/engine/tacticalMotifs.ts`) and opens with: *"This resembles your `18...Na5` against X 9 days ago."*
- **Stack fit:** `App.tsx` already holds `notebook.entries` and `extractBoardFacts` already extracts `phase`, `tacticalMotifs`, and `opening`. A lightweight deterministic scorer picks at most one matching entry and injects it into `explainMoveStructured`.
- **UI restraint:** A single quiet footnote inside the Coach card (`Earlier example: Mar 14 · 18...Na5 ↗`) that opens or previews the past position on click.

---

## 2. Signature Bets

### 2.1 Practical Expectation in the Candidate Comparator (Stockfish × Opponent Maia-3)
- **What the player sees:** Objective eval treats a `+0.4` line requiring three narrow moves as better than a `+0.1` move that sets a real human problem. Inside **Compare**, show how an opponent at your ELO actually responds: *"A is `+0.4` objectively, but against B, 58% of 1500 opponents play the natural recapture that drops the exchange."*
- **Stack fit:** Uniquely enabled by local Stockfish + local Maia-3. For candidates A and B, take the top 3 Maia-3 opponent replies, score them with cached Stockfish, compute expected human Win%, and hand both objective and practical numbers to `compareCandidateMovesStructured`.
- **UI restraint:** Keep the main eval bar pure Stockfish. Surface practical expectation only inside **Compare** and an optional `Objective / Practical` toggle in the Facts tab.

### 2.2 Spoiler-Free Post-Game Autopsy (State Your Plan Before Seeing the Bar)
- **What the player sees:** Looking at the eval bar first makes every mistake feel obvious in hindsight. Right after a game finishes, cAIssa hides the bar and walks you through the 3 sharpest turning points asking: *"What move did you consider, and what threat worried you?"* After you play a move or type your thought, the Coach checks your imagined threat with Stockfish (`evaluate_moves`) and separates phantom fears from missed tactics.
- **Stack fit:** Reuses the spoiler-free board state from `DrillSession`, critical-moment selection from 2-pass analysis, `evaluate_moves`, and the Socratic-to-Direct coach transition.
- **UI restraint:** Same 2-column layout with the eval bar muted until you submit. Capped at 3 stops (`1/3`, `2/3`, `3/3`) so it takes under 4 minutes.

### 2.3 Sparring Against Your ELO Nemesis Inside Notebook Drills
- **What the player sees:** Standard puzzle trainers always answer with Stockfish's best defense, which club opponents rarely find. A toggle in `DrillPanel.tsx` lets you replay your saved positions against Maia-3 calibrated to your opponents' ELO while Stockfish silently verifies your moves and catches missed refutations.
- **Stack fit:** `maia3.ts` generates human replies locally in ~15 ms with zero network calls; Stockfish validates multiple winning continuations so good practical moves are accepted.
- **UI restraint:** No bot avatars or fake personas. One compact segmented toggle in `DrillPanel.tsx` (`Exact line` / `1500 opponent`).

### 2.4 Playing-Style X-Ray in the Multi-Game Scanner
- **What the player sees:** Beyond phase accuracy and opening leaks, the 15–25 game scanner reports: (1) **Blind-spot motif counts** (forks, pins, discovered attacks, and back-rank tactics missed or allowed), (2) **Intuition vs. calculation split** (unusual hope-chess moves vs. natural Maia-3 moves that needed 2 more plies of calculation), and (3) **Conversion rate** from `+3` positions. A short summary writes to `~/.caissa/notebook/patterns.md`.
- **Stack fit:** `batchScanner.ts` already runs `StockfishPool`, `predictMaia3Position`, and `extractBoardFacts` across the batch. Aggregate the motif and conversion counters in `aggregateBatchScanReport`.
- **UI restraint:** Follow `.unslop-ui/taste.md` strictly: one dominant takeaway at the top, three hairline-separated horizontal bars, and one primary CTA (`Drill my biggest leak (6 positions)`).

---

## 3. Bold Pedagogy Experiments

### 3.1 Calculation-Fog Visualization Drills
- **What the player sees:** In multi-move Notebook drills (`stepTotal > 1`), an optional **Visualization** toggle keeps the pieces frozen after you choose move 1. Only the opponent's forced reply appears in notation (`14...♛xf2+`), and you click your follow-up move directly on the unmoved board. On submit, cAIssa animates the full sequence (`480 ms/ply`) and highlights any "ghost piece" square that broke your mental board.
- **Stack fit:** Built directly on `bestLineUci` / `bestLineSan`, global notation formatting, the ply animator in `App.tsx`, and `coachShapes` square rings.
- **UI restraint:** One quiet toggle in the `DrillPanel` header when `stepTotal > 1`, with no timers or flashy effects.

### 3.2 Two Voices in the Margin: Engine vs. Human Master
- **What the player sees:** On rare, genuinely ambiguous positions where Stockfish's `#1` line diverges sharply from what 2200–2400 human players prefer, cAIssa surfaces a margin note contrasting **Concrete engine line (Stockfish)** against **Practical human plan (Maia 2200)** with playable buttons for both and guidance on which suits your time control.
- **Stack fit:** Triggers only when `topHumanMove` at master ELO differs from `bestMoveUci` with real tension. Stockfish evaluates `L_HUMAN` locally, `boardFacts.ts` compares structure and king safety, and `aiCoach.ts` renders both verified lines cleanly.
- **UI restraint:** Never shown on obvious blunders. Appears only as a quiet contextual pill (`Engine vs. human split`) that expands into a single hairline-bordered editorial note.
