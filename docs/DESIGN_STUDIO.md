# Design Studio contract (authoritative, PC simulator only)

> [Home](../Home.md) · [README](../README.md) · [Contract](CONTRACT.md) · [Changelog](CHANGELOG.md)

Owner: the main agent. Agents implement against this; report gaps instead of working around them.

The Design Studio turns the PC simulator's browser preview into a small visual design tool around the
**real running dashboard**. Nothing in it is built for, installed on or launched on the tablet.

## 1. Architecture

```
 /__studio/  (studio page, dev-only bundle in dist/studio/, served ONLY by the simulator)
 ┌──────────────┬────────────────────────────────────────┬──────────────────┐
 │ Layers       │  canvas: <iframe src="/"> 1280x800      │ Inspector        │
 │ Themes       │  (the real dashboard, scaled to fit)    │ (schema-driven)  │
 │ Designs      │  + overlay: outlines, labels, handles   │ Prototypes       │
 └──────────────┴────────────────────────────────────────┴──────────────────┘
        │  postMessage (shared/src/design/bridge.ts, same origin only)  ▲
        ▼                                                                │
 dashboard/src/design/runtime.ts (inside the iframe): applies a validated design as ONE <style>
 element + <html data-ds-*> attributes, reports component rectangles, reports picks in Design Mode.
        │
 simulator HTTP (tests/sim/simServer.ts via companionServer `devRoutes`):
   GET  /__studio/...                 studio static files from dist/studio/
   GET  /__studio/api/designs         saved designs (.sim-data/design-studio.json)
   PUT  /__studio/api/designs         validated save (atomic write)
   POST /__studio/api/fixture         switch the in-memory demo file (break-ui datasets)
   GET  /__studio/api/pair-code       a fresh one-time pairing code, so the framed app pairs itself
```

- **Design configuration layer**: `shared/src/design/` (done, main agent). Tokens (`tokens.ts`),
  component registry and property schemas (`components.ts`), prototype variants (`variants.ts`),
  starting themes (`themes.ts`), the validated config (`config.ts`), CSS generation (`css.ts`) and the
  bridge messages (`bridge.ts`). The registry includes the tool ribbon (`ribbon`, `.ribbon`, a bar with
  the same blurred material as the top bar) and its buttons (`ribbon-btn`, `.rib-btn`). Import it as `../../shared/src/design` (never via `shared/src/index.ts`,
  so the extension bundle stays unchanged). Never copy it.
- **Tablet preview page**: `dashboard/studio/tablet.html` (second entry of the studio build) frames the
  app at the Galaxy Tab A9+ app area (landscape only, swipe gestures: 1280 x 776, always fit). `inStudioFrame()` ignores this page, so
  the framed app applies the built-in tablet theme and never starts the studio runtime.
- **No uncontrolled DOM manipulation.** The runtime writes exactly: one `<style id="tc-design">`
  (text = `designToCss(design)`), the attributes from `designAttributes()` on `<html>`, and during a
  drag one inline style on one element for a `PREVIEW_TOKENS` token (cleared on `preview-end`).
  No other DOM writes; no `innerHTML`; no `eval`; no inline event handlers.
- **No per-tweak source edits.** Every visual change is data in a `DesignConfig`.
- **Security.** The extension stays authoritative: the studio and runtime never send code, editor
  commands or shell commands, and add no WebSocket messages. Bridge messages are accepted only when
  `event.origin === location.origin` and `event.source` is the expected window, then parsed with
  `parseStudioToFrame` / `parseFrameToStudio`. The real extension never sets `devRoutes`, so
  `/__studio/` does not exist on the tablet's server. The runtime is inert unless the dashboard is
  framed by a same-origin parent whose path starts with `/__studio/`.

## 2. Ownership (this feature)

| Path | Owner |
| --- | --- |
| `shared/src/design/**`, `docs/**`, root `package.json`, `.claude/launch.json` | main agent |
| `extension/src/server/companionServer.ts` (`devRoutes` option only) | extension-engineer |
| `dashboard/src/**` (tokenised CSS, variants CSS, nav icons, runtime, App wiring) | dashboard-engineer (A) |
| `dashboard/studio/**`, `dashboard/vite.studio.config.ts` → builds `dist/studio/` | dashboard-engineer (B) |
| `tests/**` (sim routes, fixtures, soak, unit + server tests) | qa-security-engineer |

Scripts (root `package.json`, main agent): `build:studio` = `vite build --config dashboard/vite.studio.config.ts`;
`typecheck` also runs `tsc -p dashboard/studio/tsconfig.json --noEmit`.

## 3. Companion server hook (`extension/src/server/companionServer.ts`)

Additive, optional:

```ts
export interface DevRouteContext {
  pathname: string;
  /** True when the request's Origin is an allowed origin (same rule as POST /api/pair). */
  originOk: boolean;
  /** Same headers as every other response (CSP, nosniff, no-referrer, no-store). */
  reply(status: number, type: string, body: string | Buffer, extra?: http.OutgoingHttpHeaders): void;
}
// ServerOptions:
/** PC simulator only: handles /__studio and /__studio/*. Never set by the extension. */
devRoutes?: (req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext) => Promise<boolean>;
```

In `onHttp`: after the Host check and before the method checks, if `devRoutes` is set and the path is
`/__studio` or starts with `/__studio/`, await it; if it returns `true` the request is done, otherwise
fall through unchanged. Without `devRoutes` behaviour is byte-for-byte unchanged (404 / 405 as today).

## 4. Simulator routes (`tests/sim/simServer.ts`)

- `GET /__studio` → 302 to `/__studio/`. `GET /__studio/` and `/__studio/<file>` → files from
  `dist/studio/` only (resolve + realpath, reject traversal, known MIME types, 404 otherwise). If
  `dist/studio/index.html` is missing: 503 text "Run npm run build:studio".
- `GET /__studio/api/designs` → 200 `DesignStore` from `SIM_DESIGN_FILE` (default
  `<root>/.sim-data/design-studio.json`); 404 `{error:'none'}` when no file yet (the studio then
  uses `defaultStore()`). A file that fails `validateDesignStore` → 200 `defaultStore()` plus header
  `X-Design-Recovered: 1`, and the bad file is kept as `design-studio.json.bad`.
- `PUT /__studio/api/designs` → requires `originOk`, `Content-Type: application/json`, body
  ≤ `DESIGN_LIMITS.storeBytes` (else 413), `parseDesignStore` ok (else 400 `{issues}`). Writes
  atomically (temp file + rename) and returns 200 `{ok:true, savedAt}`. Cross-origin → 403.
- `POST /__studio/api/fixture` → requires `originOk`, JSON `{name}` with `name` in
  `demo | worst-case | long-file | one-line | empty`. Replaces the in-memory document with
  `tests/sim/fixtures/<name>.py` (or the original `SIM_FILE` for `demo`), bumps the version, clears
  undo, and broadcasts `context` + a full paint. Returns 200 `{ok:true, file}`. Never writes the file.
- `GET /__studio/api/pair-code` → only when the simulator passes `pairCode` (it calls
  `server.createPairingCode()`); requires `Sec-Fetch-Site: same-origin` and, if an Origin is sent,
  `originOk` (else 403, and no code is made). Returns 200 `{code}`. The studio fetches it on load and
  loads the iframe at `/#pair=<code>`, so the app pairs itself even after a simulator restart (paired
  devices live in memory) or when the link's code has expired. Simulator only: the real extension
  never registers it.
- Any other method on these paths → 405. Every response goes through `ctx.reply`.
- Fixtures follow emilkowalski/skills `break-ui`: plausible worst cases, not random junk:
  `worst-case.py` (a 160-character line, a non-Latin identifier, emoji in a string, 8 levels of
  nesting, tabs in a string, a very long comment), `long-file.py` (about 1,500 realistic lines),
  `one-line.py`, `empty.py` (0 bytes). Within course limits (no classes, lambdas, comprehensions...).

## 5. Dashboard (A): tokens, variants, runtime

### 5.1 Tokenised CSS (zero visual change at baseline)
`styles.css` must read every token's `cssVar` with the baseline as its fallback, replacing only
literal values that equal the baseline, so the original looks pixel-identical. Required uses:

- colours as today; bars (`.topbar`, `.tabs`, `.drawer`) use `background: var(--bar-bg, var(--surface))`.
- `body`: `font: var(--font-size, 15px)/var(--line-height, 1.4) var(--font)`, `letter-spacing: var(--tracking, 0em)`.
- `.card-title`, `.pair-card h1`: `font-size: var(--title-size, 17px)` (pair h1 keeps 22px: use
  `calc(var(--title-size, 17px) + 5px)`), `letter-spacing: var(--title-tracking, 0em)`.
- weights of 600 → `var(--weight-strong, 600)`.
- radii: 8px → `--radius-sm`, 10px → `--radius-md`, 12px → `--radius-lg`, 999px → `--radius-pill`.
- spacing literals equal to 4/8/12/16px in paddings and gaps → `--space-1..4` where it reads naturally.
- every `1px solid var(--border)` → `var(--border-width, 1px) solid var(--border)`.
- `.card { box-shadow: var(--card-shadow, none) }`, `.topbar, .tabs { box-shadow: var(--bar-shadow, none) }`,
  `.drawer { box-shadow: var(--drawer-shadow, none) }`.
- `.main { grid-template-columns: minmax(0, var(--split-code, 6fr)) minmax(0, var(--split-controls, 4fr)) }`,
  `.drawer` sheet: the medium detent is `max(closed + 140px, var(--drawer-max, 30vh))` (2026-12-05 sheet), `.topbar { min-height: var(--topbar-h, 52px) }`.
- Press feedback (skills: emil-design-eng, mobile-native): `.btn, .tab, .pick, .seg, .key, .chip-x`
  get `transition: transform var(--dur, 150ms) var(--ease, ease)` (plus their existing properties,
  never `all`) and `:active:not(:disabled) { transform: scale(var(--press-scale, 1)) }`. Baseline 1
  = no movement. Keep the existing `filter: brightness(.92)` on `.btn:active`.
- `.toggle .knob` transitions use `var(--dur, 150ms) var(--ease, ease)`.
- `html { -webkit-tap-highlight-color: transparent }`; controls `user-select: none` (not body text);
  any new `:hover` rule lives inside `@media (hover: hover) and (pointer: fine)`.
- Code-viewer colours, sizes and fonts are NOT touched (they mirror VS Code).

### 5.2 Variants (`dashboard/src/design/variants.css`, imported by `main.tsx`)
Rules keyed by `html[data-ds-<group>="<variant>"]` for every non-original variant in `VARIANT_GROUPS`.
Each variant is the real working UI, uses only tokens (no new hard-coded colours except
`#ffffff`/`#000000` alphas for glass edges), keeps every touch target ≥ `var(--target)` (min 44px)
and has no animation on switch (switching is a 100+/session action).

- `nav`: `sidebar` = `.right` becomes a row: `.tabs` a vertical list (about 150px, labels left-aligned,
  selected item filled with a tint of `--accent`) beside the panels. `rail` = `.tabs` a narrow
  floating vertical pill (icon + small label only on the active item) at the left edge of `.right`,
  on the bar material (`--bar-bg`, `--material-blur`), `--radius-pill` ends, `--shadow-md`.
  `toolbar` = `.tabs` moves to the bottom of `.right` as a compact bar (icon above a small label),
  separated by a hairline. Tabs get inline SVG icons (`aria-hidden`, 20px, stroke 1.75,
  currentColor): Structures = braces, Statements = lines, Edit = pencil, Run = play. Icons are
  hidden in `tabs`; labels hidden visually only where the variant says so (keep `aria-label`).
- `buttons`: `native` = no borders, `.btn` fill `color-mix(in srgb, var(--accent) 16%, transparent)`
  with `--accent` text, `.btn.primary` solid accent, `.btn.danger` tinted `--err`, radius
  `--radius-md`; `minimal` = `.btn` transparent with no border and `--accent` text, only `.btn.primary`
  filled, `.btn.danger` text `--err`; `translucent` = `.btn` background `#ffffff14`, border
  `#ffffff1f` with a brighter top edge (`box-shadow: inset 0 1px 0 #ffffff26`), backdrop blur
  `var(--material-blur)`, primary = accent at 85% alpha via `color-mix`.
- `topbar`: `floating` = `.topbar` inset 8px from the edges with `--radius-lg`, bar material,
  `--shadow-md`, no bottom border; `minimal` = transparent, no border, smaller (`min-height: 44px`).
- `cards`: `grouped` = no border, `--radius-lg`, surface fill, title as an uppercase small caption in
  `--muted` with +0.04em tracking; `elevated` = no border, `box-shadow: var(--shadow-md)` falling back
  to `0 1px 2px #0000004d, 0 4px 12px #00000040` when `--shadow-md` is `none`.
- `html[data-ds-code-side="right"] .left { order: 2; border-right: 0; border-left: var(--border-width, 1px) solid var(--border) }`
  (and the grid columns swap: `.main { grid-template-columns: minmax(0, var(--split-controls, 4fr)) minmax(0, var(--split-code, 6fr)) }`).
- `@media (prefers-reduced-transparency: reduce)` removes backdrop blur from variants.

### 5.2a Built-in tablet look (2026-12-05)
`dashboard/vite.config.ts` compiles `newDesign(..., DEFAULT_THEME_ID)` (iPadOS) with `designToCss` and
`designAttributes` into the virtual module `virtual:tc-default-design` (a CSS string and the `<html>`
attributes only). Outside the studio frame, `main.tsx` adds it as `<style id="tc-design">`, sets the
attributes and `data-tc-scheme="dark"` (styles.css: dark code and syntax colours in both schemes).
Inside the studio frame it is skipped, so the runtime alone decides and *Original* is still the
baseline CSS. Saved studio designs never reach the tablet.

### 5.3 Runtime (`dashboard/src/design/runtime.ts`, plus a tiny React hook)
- `activateIfStudioFrame()`: active only when `window.parent !== window`, the parent is same origin
  and `window.parent.location.pathname` starts with `/__studio/` (wrap in try/catch: cross-origin →
  inert). In production it does nothing and adds no listeners.
- On activation: listen to `message` (checks above), post `ready`. On `apply`: replace the
  `<style id="tc-design">` text with `designToCss(design)`, set `designAttributes(effectiveDesign(design))`
  on `<html>` (remove stale `data-ds-*`), publish `layout.tabOrder` to React. On `mode`: Design Mode
  on/off. On `preview`: write the one inline style (`layout.split` → `.main` gridTemplateColumns in
  `fr` honouring code side; `layout.drawer-max` → inline `height` on `.drawer[data-detent="medium"]` using the medium formula (with `data-dragging`, so the sheet follows 1:1); `layout.topbar-h` →
  `.topbar` minHeight) — never a CSS variable on a parent during a drag (skill: animation-performance).
  On `preview-end`: clear it. On `show-tab`: ask the App to switch tab.
- Layout reports: after apply, on resize (ResizeObserver on `.app` and `.main`), on scroll inside
  `.panel`/`.code` (passive), on tab change and on DOM mutation of `#root` (childList+subtree,
  attributes `class`/`hidden`) — throttled to one `layout` message per animation frame. For each
  registry component: `count` = matches of its selector that are rendered (non-zero size), `rects`
  (viewport CSS px, rounded) for up to `BRIDGE_MAX_RECTS`. Include the active `tab`.
- Design Mode on: capture-phase `pointerdown`, `click`, `pointerup`, `keydown` listeners on
  `window`. Clicks never reach the app (preventDefault + stopPropagation); `pointermove` posts
  `hover` (only on change) with the registry id of the nearest element: walk up from the target,
  for each element take the FIRST registry entry whose selector it matches. `click` posts `pick`
  (`additive` = shift). Keys: Ctrl/Cmd+Z → `undo`, Ctrl+Shift+Z / Ctrl+Y → `redo`, Esc → `escape`,
  Shift+Enter → `parent`, `d` (no modifier, not in an input) → `toggle-mode`; these keys are
  forwarded even when Design Mode is off, except while typing in an input/textarea.
  `cursor: default` on `html` while on. Off: remove all capture listeners; the app behaves exactly as before.
- App: renders tabs in `layout.tabOrder`; tells the runtime the active tab; obeys `show-tab`.

## 6. Studio (B): `dashboard/studio/`

React 19 + TypeScript, its own Vite config (`root: dashboard/studio`, `base: './'`, outDir
`../../dist/studio`, `emptyOutDir: true`) and `tsconfig.json`. Opens at
`http://127.0.0.1:<port>/__studio/#pair=<code>`; the iframe loads `/#pair=<code>` with a fresh code from
`GET /__studio/api/pair-code` (falling back to the link's code, or `/`). No new npm packages (skill `pick-ui-library` names Leva for control panels; it is not
installed and the contract forbids new installs without the user's OK, so controls are hand-built on
the schemas). Studio chrome has its own fixed neutral dark look (it is a tool, not the design).

**Layout**: top toolbar; left panel (tabs Layers | Theme | Designs, 264px); centre canvas; right
panel (tabs Inspect | Prototypes, 312px). Canvas = device frame 1280×800 (Galaxy Tab A9+
landscape), scaled to fit with a zoom menu (Fit, 50%, 75%, 100%); overlay drawn by the studio above
the iframe at the same scale.

**Toolbar**: Design Mode switch (label "Design Mode", key `D`), Undo, Redo, design switcher,
save status ("Saved 14:03" / "Saving…" / "Not saved: reason"), Export, Import, data segmented control
(Demo · Worst case · Long file · One line · Empty → `POST /__studio/api/fixture`), "Open app only"
link (`/`).

**Selection (Design Mode on)**: hover outline (1px), selected outline (2px) on every instance of
the component, name + `W × H` label on the first instance, Shift-click multi-select, Esc clears,
Shift+Enter selects the parent, Enter the first child, Layers tree mirrors the registry hierarchy with
instance counts (0 = dimmed "not on screen"), an eye toggle for `hideable` components, clicking a
layer selects it. Selection outlines and labels appear instantly (no animation: 100+/day action).

**Inspector**: shows only the selected component's `props`, grouped Appearance / Typography /
Layout / Interaction, plus a state switcher (Default / Hover / Pressed / Selected — only the
component's `states`). Controls by `ValueSpec.kind`: colour (swatch, hex, alpha, token menu),
fill (solid | gradient: angle, 2–4 stops), length/number (slider + number box, step, bounds; drag
commits once on release), enum (segmented), shadow (layers: x, y, blur, spread, colour, inset;
max 3), font (select of `FONT_LABELS`), easing (select of `EASING_LABELS`; no ease-in exists),
duration (slider, warning above `UI_DURATION_WARN_MS`). Pressed has a Scale control
(`PRESS_SCALE_SPEC`). Interaction group: transition duration + easing. Each row shows where the
value comes from (Original / Theme / This design) and a per-row reset. Text colour rows show the
contrast ratio against the relevant background (`contrastRatio`), red below 4.5. Buttons: "Reset
component", and for multi-select edits apply to every selected component that has the property.
Values are validated with `checkValue` before they enter the design.

**Theme panel**: theme cards (iPadOS first, then Liquid Glass, Minimal Dark, Professional, Custom,
Original) with swatches; choosing one sets `design.theme` (an undoable step; own overrides stay).
Token editor grouped by `TOKEN_GROUP_LABELS`, same controls, showing baseline/theme/own source.
Contrast checks: text/bg, muted/surface, accent-text/accent, accent/surface with AA pass/fail.

**Designs panel**: list; New (from a theme), Duplicate, Rename, Delete (confirm; never the last),
Switch, "Reset design" (clears own overrides, keeps theme), "Restore original" (theme `original`,
everything cleared). Export = download `tablet-companion-designs.json` (the whole store) or the
active design only; Import = file picker → `parseDesignStore`, or a single design via
`validateDesign`; id clashes get `-2`, `-3`…; show issues if invalid.

**Direct manipulation** (Design Mode on; skills: gestures, apple-design): handles from the registry
`resize` list — split edge (`layout.split`, horizontal), drawer top edge (`layout.drawer-max`,
vertical), top bar bottom edge (`layout.topbar-h`). Pointer Events + `setPointerCapture`, respect
the grab offset, 1:1 tracking by writing the handle's transform and sending `preview` messages
(never React state per move), rubber-band past the bounds
(`(o*d*0.55)/(d+0.55*|o|)`), on release project with `v/1000*0.998/(1-0.998)` and snap to the
nearest snap point when within 12px (split 0.5, 0.6, 0.667; drawer 20/30/40vh; top bar 44/52/64px),
clamp to bounds, commit ONE undo step, then `preview-end`. Hit areas ≥ 44px (invisible padding),
`touch-action: none` on handles only. Code side: a "Swap sides" handle on the selected Workspace (or
drag the control panel's grab chip across the midline) toggles `layout.codeSide`. Tab order: drag to
reorder in the Layers panel under Navigation (also up/down buttons) → `layout.tabOrder`. Visibility:
eye toggle. Nothing else can be dragged, so structure cannot break.

**Prototypes panel** (skill: prototype): one row per `VARIANT_GROUPS` group; opening a group selects
its component and shows the skill's picker over the canvas (markup + CSS from its PICKER.md,
verbatim, `data-position="top"` because the app has a bottom bar; no replay button: the variants are
static), keys `1–N`, `←`/`→` (ignored while typing), choice in the URL (`?proto=<group>&v=<n>`),
variant swap instant. Previewing does not change the saved design; "Use this variant" commits it as
one undo step. A table under the picker: Variant · Axis · When it wins · Cost (from `VARIANT_GROUPS`).

**History & persistence**: undo/redo per design (snapshots, 100 deep), every committed change is
one step (a slider drag or canvas drag = one step on release; typing commits on Enter/blur). Keys:
Ctrl/Cmd+Z, Ctrl+Shift+Z, Ctrl+Y (also forwarded from the iframe). Autosave: `PUT` 500 ms after
the last committed change, plus the store is loaded on start (404 → `defaultStore()`, which starts in
the iPadOS direction). The design is re-sent to the iframe (`apply`) on every change and on every
`ready` (the iframe reloads after pairing).

**Craft rules for studio chrome** (skills: emil-design-eng, animate, animation-performance,
mobile-native): press feedback `scale(0.97)` 160ms `cubic-bezier(0.23, 1, 0.32, 1)` on studio
buttons; hover styles only inside `@media (hover: hover) and (pointer: fine)`; no `transition: all`;
no animation on selection, panel switches, variant swaps or keyboard actions; animate only
`transform`/`opacity` (the picker highlight's `width` is the skill's documented exception);
overlay positions written to element styles from refs in one rAF; `prefers-reduced-motion` respected;
`font-variant-numeric: tabular-nums` on numbers; controls `user-select: none`; inputs ≥ 16px font
on coarse pointers.

## 7. Tests and done (all on the PC)

- QA: `tests/unit/design.test.ts` (grammar, injection attempts, store limits, deterministic scoped
  CSS, theme contrast ≥ 7:1 text/bg and ≥ 4.5:1 accent-text/accent and muted/surface, bridge
  parsing), `tests/server/devRoutes.test.ts` (hook semantics; unchanged behaviour without it),
  simulator route tests, and `simSoak` design rounds (save/load round-trip, invalid → 400,
  cross-origin → 403, oversize → 413, fixture switch, persistence across a simulator restart) next to
  the existing edit/run rounds.
- Main agent: `npm run typecheck`, `npx vitest run` ×3, `npm run sim:soak -- 50`, then a manual
  walk-through in the `tablet-sim` preview at `/__studio/` covering the user's definition of done.
