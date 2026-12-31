# cAIssa UI Taste File (unslop-ui)

## Bans

- Em dashes (`—`) in UI copy (use plain punctuation or separate phrases)
- Monospace + ALL CAPS + `tracking-wider` on prose section headings (U29)
- Multiple filled primary buttons competing on the same view (U31)
- Nested card borders (box inside bordered box inside bordered card) (U28)
- Identical equal-weight KPI stat boxes when one metric drives action (U23)
- Botsplaining instructions ("Click X so Y translates Z") and leaked internal library names like `chess.js` in visible UI headings (U3, U4, U5, U26)
- `transition-all` on layout or progress animations (use named properties at 150ms) (U20)
- Rendering unbounded lists (>12 cards) without a "Show more" control (U35)

## Keep

- Monospace (`font-mono-num` / `tabular-nums`) for chess notation (`7...Nxe4`), engine evaluations (`+1.5`), clocks (`4:58`), search depths (`d14`), and percentages
- Circular vector `MoveQualityBadge` markers (`!!`, `!`, `★`, `?!`, `?`, `✕`, `??`)
- The `cAIssa` wordmark accent highlight on `AI`
- Real Chessground cburnett SVG piece sprites in both the main board and `MiniBoardPreview`
- All WCAG 2.1 AA contrast tokens (`>= 4.5:1`) and ARIA attributes across the 4 themes
