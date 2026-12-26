# Design iteration

How to change what the page shows, where it shows it, and how it looks —
without touching anything else (issue #165). The page is three strictly
separated layers, and each kind of change lives in exactly one of them:

| Layer | Lives in | Owns |
| --- | --- | --- |
| Information | `frontend/src/lib/*.ts` data modules and the panel API (`lib/panels.ts`) | Domain payloads, captured rows, adapters |
| Components | `frontend/src/lib/components/` | Generic presentation with **no domain knowledge** |
| Feed | `frontend/src/page.ts` | The one ordered manifest of sections and blocks |

A **block** binds a generic component to an information source through a
small adapter (payload in, props out). Domain labels — a game, a vendor, a
host — appear only in adapters and in the binding modules under
`frontend/src/lib/blocks/`; they never appear in a component, and tests pin
that.

## Move a block

Edit the ordered sections in `frontend/src/page.ts`. Move a block by
changing its position in the section's array. Section numbers follow array
order. Keep section IDs stable so shared links still work, including
`#commits` inside Ongoing Work. Update the order checks in
`frontend/tests/sections.test.mjs` and `frontend/tests/panels-ui.test.mjs`
with the manifest.

## Add an information source

1. **Data + adapter** — put the data (or the panel parsing) in a module
   under `frontend/src/lib/`, and beside it a pure adapter that returns one
   of the props shapes in `frontend/src/lib/blocks.ts` (`LedgerLogProps`,
   `StreamProps`, `ChronicleProps`, `TickerProps`, `MediaGalleryProps`).
   Unit tests run the adapters directly in Node.js.
2. **Binding** — add a module under `frontend/src/lib/blocks/` that calls
   `staticBlock(...)` (build-time data), `panelBlock(...)` (a live panel id
   plus the adapter), `panelsBlock(...)` (SEVERAL panel ids plus an adapter
   that receives their envelopes in that order — the Ongoing Work stream
   reads two, and so does the contribution calendar), or
   `runtimeBlock(...)` (build-time props plus a one-shot runtime read). This
   is the one place the component, the data and the domain name meet.
3. **Mount** — add the block to a section in `frontend/src/page.ts`.

If no existing component fits, that is the moment to extend `blocks.ts`
with a new props contract and add one more generic component — never to
teach an existing component a domain.

## Change how it looks

`frontend/src/styles.css` is the hand-tuning surface — the file says so at
the top. Palettes (the night every visit opens on, and the day), layout, type,
card/feed/panel dimensions are all custom properties there; components
consume tokens and state no
values of their own. Change the token, and every consumer moves at once. A
per-instance tweak is a local token override at the call site, never a
second rule.

## Keep the calendar stable when switching layers

The Trackers section displays token usage and contributions on the same
calendar. This replaces the separate windows from issue #268 (issue #287).
`frontend/src/lib/chronicle.ts` uses the same dates and week
count for each layer. The window ends today in UTC or on the latest
reported date if it is later. Days beyond a source's coverage stay on the
grid as unmeasured days.

Keep the graph and calendar dimensions fixed when the selected layer
changes. Sizing each layer to its own history would shift the layout and
place the same date in different columns. The rendering tests compare
calendar geometry across different lengths of history. A separate test
checks that a stalled feed leaves the trailing days unmeasured.

## The dev loop

The repository `Makefile` wraps the loop: `make run` serves the full app
locally, `make dev` adds Vite hot reload; README's "Local development"
section documents both. The full pre-push battery stays canonical in
AGENTS.md ("Quality gates — exact commands and patterns"), and rendering
changes also run the browser-lane matrix listed there.
