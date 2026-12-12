---
tags: [tablet-companion, changelog]
---

# Changelog

The single history of this project, newest first. Back to [Home](../Home.md). Details live in the
[README](../README.md); the protocol is in the [Contract](CONTRACT.md).

## 2026-12-12 (v0.1.2)

- **Tap the file name to switch files.** The code card's file name is now a button with a chevron. It opens a list of the files open in VS Code's tabs, and tapping one shows it in VS Code and on the tablet. Each 56 px row shows a file icon, the name, its folder and an unsaved dot, with a check on the current file. A tap outside closes the list without moving the cursor in the code underneath. A keyboard works too (arrows, Home, End, Enter, Escape). With one file open, the list says to open more in VS Code.
- **The list opens over the file name** (after Animate UI's Base UI Select, built in-house with no new dependencies, `dashboard/src/FileSwitcher.tsx`):
  - The list's top edge sits on the top edge of the file-name button, covering the name, and the list opens downwards. Its file icons line up with the button's icon (within 0.3 px in the preview, for every file).
  - When the room below is too short, the list ends 12 px above the bottom edge, its rows scroll and the current file is scrolled into view. It only moves up when not even 200 px fit below (`placeOverTrigger` in `fileSwitch.ts`).
  - It only fades (100 ms in, 220 ms out), and the rows come in 33 ms apart out of an 8 px slide and a 4 px blur.
  - The new check draws itself while the old one erases, and the list holds 250 ms before closing.
  - The file name on the button swaps once the list has faded to about 30 % (the old name rises out, the new one rises in), so the change is seen.
  - Reopening mid-close carries on from where it is. Reduced motion only fades.
- **Touch feedback is a press scale, not a highlight.** A pressed row or the file-name button scales to 0.97 (100 ms down, 160 ms back) and a scroll cancels it. The gliding highlight (spring stiffness 500, damping 40) only appears for an attached keyboard (arrows, Home, End, Enter, Escape).
- **Protocol:** `context.files` and a `files` message carry the open tabs (`{uri, name, relativePath, isDirty}`). `editor.open {uri}` shows a tab that is already open; any other file gets NOT_OPEN, and the tablet can never open a file by itself. The simulator has six files open (the sample workspace plus the fixtures), each with its own text, cursor and undo history.
- **Checks:**
  - Typecheck clean.
  - Vitest 671/671 (placement maths: on the trigger's top, long lists, the bottom edge).
  - VS Code integration tests 72/72, including 5 new ones: listing tabs and unsaved state, switching, NOT_OPEN opening nothing, closing background and active tabs, and saving.
  - In the A9+ preview: 24/24 scripted switches landed on the right file, the list's top sat on the button's top for every file, 5/5 reopens mid-close, and unsaved edits kept across switches. A real tap shows no highlight, a press scales the row to 0.97, and the keyboard still highlights.
  - On the Galaxy Tab A9+ with the installed extension: the list showed the six real open files, its top on the file name, with a check on the active file.
- **Android app:** rebuilt as 0.1.2 (version code 3) with no code changes, so the release has a matching APK. It is signed with the same key as 0.1.1 and installs over it.

## 2026-12-10 (v0.1.1)

- **The output sheet moves with `transform`, not `height`.** It now lies over the bottom of the screen and slides; the code and tab panels resize underneath it once per move instead of on every frame (animation-performance).
- **Ctrl+J and the arrow keys on the grab handle open and close the sheet instantly**, with no animation (emil-design-eng: never animate keyboard actions). Taps and drags still animate.
- **Closing is faster than opening:** 350 ms to close, 500 ms to open, same iOS sheet curve.
- Reversing or grabbing a moving sheet still starts from where it is on screen (checked in the A9+ preview).
- **Run and Stop share one width**, and the "Insert at line N" button keeps one width for any line number, so nothing beside them shifts.
- **Tablet preview (PC only) always starts on the pairing screen, and any 6-digit code connects** (demo pairing: the `?demo-pair` flag on the preview's iframe; works only on a loopback host, and the server still rejects wrong codes). The real app and the plain simulator URL are unchanged.
- **Tabs moved to their own ribbon under the top bar**, styled like Animate UI's Base UI Tabs (animate-ui.com, built in-house with no new dependencies): a 36 px muted track, four equal tabs, and an outlined highlight that slides on Animate UI's spring (stiffness 300, damping 30; `dashboard/src/spring.ts` turns it into a CSS `linear()` curve). The new panel fades in from a 4 px blur and 12 px over 300 ms. Arrow keys, Home and End switch tabs instantly. Touch areas stay 44 px tall. The old underlined tab bar in the control panel is gone. The design studio's sidebar, rail and toolbar navigation variants were built for the old position and still need redoing.
- **Tab ribbon, Apple design review** (apple-design skill): a tab brightens the moment it is pressed; a new tap mid-slide keeps the highlight's speed instead of stopping dead; the spring keeps Animate UI's speed but no longer overshoots on a tap (damping ratio 1, `appleSpring` in `spring.ts`); the track grows with the system text size (no overflow at 200%); reduced motion cross-fades the highlight; "increase contrast" gives the selected tab a solid edge; theme frosted-glass now applies to the ribbon bar, not the small track. Vitest 648/648 three times, soak 50/50.
- **Code viewer is now a code block** (after Animate UI's Code component, built in-house, no animation): a rounded, bordered card inset in its pane, with a header showing a file icon and the file name (left) and two buttons (right): **Wrap** (wraps long lines at exactly the columns that fit; the caret, selection and indent guides follow onto wrapped rows via `dashboard/src/codeWrap.ts`; the choice is remembered) and **Copy** (copies the file text shown; a check appears for 3 s; uses a fallback on the tablet's plain-http page). Code colours, font and background are unchanged. Checked in the A9+ preview: caret exact on every wrapped line at four text sizes. Vitest 659/659 three times, soak 50/50.
- **Tablet sizing pass** (emilkowalski/skills: mobile-native, apple-design, fix-layout-shift, break-ui): every touch target is now at least 44 px (tab ribbon tabs were 43 px tall to touch; Wrap and Copy were 30 px wide, now 44 x 44 in a 44 px code header); the smallest text is 13 px (source notes, field hints and the preview target were 12 px); buttons beside a field no longer shrink and clip their label ("Insert" on the Statements tab at 200% text). Audited in the A9+ preview on all four tabs at 100%, 130% and 200% system text: no target under 44 px, no text under 13 px, no clipped label, no overflowing bar. Vitest 659/659 three times, soak 50/50.
- **Code block is one uniform surface**: no outline around the card, and the header (file name, Wrap, Copy) sits on the same background as the code with no divider line.
- **Top bar slimmed down** to the app name and the connection pill. The workspace, file path and language chip are gone (the file name is in the code card's header, which now also carries the unsaved-changes dot; a non-Python file still gets its banner), and the run state shows only beside the Run button. The design studio's "Workspace and file" component went with them.
- **Paint test reads `def`'s colour from the installed theme**: VS Code's Dec 2026 update recoloured Dark 2026's keywords (#569CD6 to #FF7B72); the code view already followed it, the test had the old colour typed in.
- **Pairing screen redesigned around a one-time code field** (Bencho's One-time code, MIT, `dashboard/src/OneTimeCode.tsx`, CSS in `styles.css` with Bencho's tokens mapped on the component's root to `--surface-2`, `--text` and `--font`; new dependency `lucide-react` for its check icon). No Pair button: the sixth digit pairs straight away (`verify` prop added to the component: a full row asks the real pairing check instead of the demo `answer` knob). Everything on the pairing screen sits in one #171717 card (16 px corners) on the black page. Right code: the cells fuse into a green check and "Connected" (`--ok`, the Connected dot's colour; `okText` prop added), held 1.1 s, then the app. Wrong code: shake, digits drain, field clears and refocuses, reason shown below. `client.pair()` now resolves true or false.
- **The Android app finds VS Code by itself at launch**: it briefly shows "Looking for VS Code..." while it asks, all at once, the last laptop address, every address that has worked before (kept, newest first, up to 6), the laptop's Windows hotspot address 192.168.137.1 and 127.0.0.1 (adb reverse). The first that answers the health check opens straight onto the pairing-code page (or the app, if still paired). Only if none answers does the address screen appear, saying VS Code wasn't found. Tested on the Galaxy Tab A9+: a restart while paired opens the app; a restart after Unpair opens the pairing-code page.
- **Android start screen restyled to match** (the native "Laptop address / Connect / Scan QR code" screen the app shows on launch, after Back, or when the laptop can't be reached; it is drawn by the APK, so dashboard updates never reached it): black page, one #171717 card titled "Connect to VS Code", filled #2C2C2E field, #0A84FF Connect button, flat Scan QR code button. The in-app dialogs and the QR scanner page use the same colours. Built and installed on the Galaxy Tab A9+.
- **Tablet status and navigation bars match the app**: `dashboard/src/systemBars.ts` reads the colour painted 1 px in from the top and bottom edges (see-through layers blended over what is beneath) and reports changes to the Android app's new `TabletBars.setColors` bridge (`#RRGGBB` only, ignored from a replaced WebView), which paints the inset strips itself (Android 15 is edge to edge and ignores the old bar-colour calls) and picks dark or light icons. The tablet preview's status bar follows the same report. Java compile-checked only; not built or installed (tablet builds paused).
- New pure helper `planSheetMove` in `dashboard/src/sheet.ts` with 5 unit tests. Checks: typecheck clean, Vitest 637/637 three times, soak 50/50. Not yet tried on the tablet.

## 2026-12-06 (v0.1.0: first public release as CodeDeck)

- **Published** to https://github.com/harshbachun/codedeck-vscode as **CodeDeck**, first release v0.1.0.
  The extension, its commands and the Android app keep the *Tablet Companion* labels and the package
  name `local.dev.tabletcompanion` in this version, so the installed app updates in place.
- README: CodeDeck name, Features, Architecture, Android build requirements, clone-based setup, prebuilt
  release files and the APK signing note; the 2026-12-03 status row no longer contradicts the later
  tablet checks.
- `.gitignore` now also leaves out `dist/`, the copied `android/assets/jsQR.js`, the simulator state
  (`.sim-data/`), the Obsidian vault settings (`.obsidian/`), local Claude settings, logs, caches, keystores
  and `.env` files. The MIT licence is also at the repository root (same text as `extension/LICENSE`).
- No personal paths in the published files: `android/build.ps1` finds the SDK under `%LOCALAPPDATA%`, the
  VS Code test runner looks for Code.exe there too (same folders as before on this PC), the subagent role
  files say "the repository root", and the wireless example uses `<IP:port>`.
- No code or behaviour changes.

## 2026-12-05 (Apple HIG for iPadOS: keyboard, text size, touch targets)

Three gaps found when comparing the app with Apple's *Designing for iPadOS* page.
- **Keyboard shortcuts** for an attached keyboard (`dashboard/src/shortcuts.ts`), VS Code keys where
  there is one: Save Ctrl+S, Undo Ctrl+Z, Redo Ctrl+Shift+Z or Ctrl+Y, Outdent Ctrl+[, Indent Ctrl+],
  Next field Ctrl+., Delete line Ctrl+Shift+K, Run F5, Stop Shift+F5, show/hide output Ctrl+J. Cmd works as
  Ctrl. In a text box, the box keeps its own Undo, brackets and so on; Save, Run, Stop and Ctrl+J still
  work. Save, Delete line, Run, Stop and Ctrl+J fire once when held. Buttons show the key in their tooltip
  and `aria-keyshortcuts`. New `tests/unit/shortcuts.test.ts` (17 tests).
- **System text size.** The Android app sets the web view's text zoom from the tablet's font size
  (Settings > Display > Font size and style), 85-200%, and updates it straight away when it changes
  (`MainActivity.systemTextZoom`, `onConfigurationChanged`). The code rows now use a line height relative to
  the font, so lines no longer overlap at large sizes; at 100% they are the same 19 px as before.
  **Needs a new APK** (you build and install it); the web part ships with the VSIX.
- **Touch targets.** Generator chips and segmented buttons are at least 48 px wide (the "If" chip was 38).
  The output sheet's grabber is a 44 px tall tap target (was 22); its visible pill has not moved. The
  bar's buttons sit above the grabber, so in a narrow split screen a tap on Run is still Run.
- **Checked:** typecheck clean; Vitest 632/632 three times; `sim:soak -- 50` all passed. In the A9+ preview,
  every shortcut was pressed and did its job (Indent then Undo restored the line; Delete line, Undo, Redo;
  F5 ran, Shift+F5 stopped; Ctrl+J opened and closed the sheet), and nothing under 44 px is left. Text at
  150% and 200% was simulated by scaling every font size: no overlapping lines, bars wrap instead of
  clipping. **Not tested on the tablet:** the real text zoom, and a hardware keyboard on the A9+.

## 2026-12-05 (tablet preview is the default preview)

- **The browser preview always opens in the tablet frame.** `tablet-sim-alt` now builds the app and the
  studio, and the pane opens port 47713, which redirects to `/__studio/tablet.html` on 47712 with the same
  host name, so the pairing stays on one origin (`tests/sim/previewRedirect.ts`, loopback names only).
- **Matches your tablet:** landscape only, always fit, Samsung swipe gestures (no navigation bar), so the
  app area is 1280 x 776 (1280 x 800 minus the 24 px status bar). The orientation and zoom buttons are gone.
- **Checked:** restarting the preview opened the frame directly, paired itself and showed Connected with
  the app at 1280 x 776. New `tests/unit/previewRedirect.test.ts`.

## 2026-12-05 (tablet-sized preview; A9+ performance)

**A preview at the tablet's real size.** `/__studio/tablet.html` shows the app in a Galaxy Tab A9+ frame
at the size the Android app gives it: 1280 x 800 CSS px minus the status bar (24) and navigation bar
(48) = 1280 x 728 landscape, 800 x 1208 portrait, with Landscape/Portrait and Fit/100% buttons. Bar
heights are One UI defaults (not measured on the tablet) and can be changed with `?status=&nav=`.
- The app used to treat any frame under `/__studio/` as the Design Studio; it now ignores the tablet
  page, so the preview shows the real tablet theme.

**Performance for the A9+ (Snapdragon 695, Adreno 619, 90 Hz = 11.1 ms a frame).**
- Measured in the preview with the 1,500-line file: a sheet-drag frame 0.4 ms, a scroll step under 0.2 ms,
  a tab switch 0.6-2.1 ms. Even at about 4x slower on the A9+ these fit the frame budget.
- The GPU cost was the 20 px backdrop blur on four bars that never have content behind them. The
  built-in iPadOS theme now uses the identical solid colour (#18181a, what the 85% bar over black showed)
  and no blur. Other studio themes keep their blur.
- **Checked:** no element has a backdrop filter in the preview; bars are rgb(24, 24, 26); the studio
  still runs its own design runtime. New `tests/unit/tabletPerf.test.ts`; 613 / 613 tests x3; soak
  50 / 50. Not tried on the tablet.

## 2026-12-05 (simulator preview pairs itself)

**The browser preview no longer gets stuck on "Pair with VS Code".** The preview pane had reopened at
`localhost` instead of `127.0.0.1`; the browser keeps pairing per address, so it was unpaired, and the
codes change every 100 s.
- **Now:** when the dashboard is unpaired and the page is on this PC's own address, it asks the
  simulator for a fresh code (the same-origin `/__studio/api/pair-code` route the Design Studio uses) and
  pairs. At most 3 tries per page load, reset once connected, so it cannot loop. Choosing Forget in the
  app still leaves it unpaired until the page is reloaded.
- **Not affected:** the tablet (it uses the PC's Wi-Fi address, so it never asks) and the real extension
  (it has no such route: 404, now covered in `tests/server/devRoutes.test.ts`).
- **Checked:** with no saved pairing it connected by itself; after stopping and restarting the simulator
  it connected again by itself. New `tests/unit/simPair.test.ts`; 611 / 611 tests x3; soak 50 / 50.

## 2026-12-05 (tool ribbon)

**A tool ribbon under the top bar.** The editing tools were only on the Edit tab, so using one meant
leaving Structures or Statements. Now they sit in one row under the top bar, on every tab.
- **Order:** Save | Undo, Redo | Outdent, Indent, Next field ... Delete line. Groups are split by thin
  lines; Delete line is red and set apart at the far end. It has no confirm because Undo brings it back.
- **Icons:** filled icons supplied by the user for all seven buttons, drawn in the accent blue
  (#0a84ff); Delete line's bin is red. Save, Undo, Redo and Delete line are always icon-only (44 px
  squares, name read out by screen readers); Outdent, Indent and Next field keep a label when wide.
- **Feedback:** the press tint and scale on touch-down; a short result ("Indent: done." or the error)
  appears in the ribbon. Save shows a dot while the file has unsaved changes.
- **Sizes:** 44 px buttons; Outdent/Indent/Next field labels in landscape, icons only when the ribbon is narrower than 900 px
  (portrait). Buttons are dimmed, not hidden, while reconnecting, so nothing jumps.
- **Code:** `dashboard/src/Ribbon.tsx` (new); `useEditCommand` and `EDIT_BUTTONS` moved to
  `dashboard/src/edit.ts` so the ribbon and the Edit tab share them; ribbon styles in `styles.css`; the
  large output sheet leaves room for the ribbon. The Design Studio lists it as Tool ribbon and Ribbon
  button, with the top bar's blurred material.
- **Checked (PC simulator only):** every button changed the code as expected at 1280 x 800, and Save
  cleared the dot; at 800 x 1280 all seven are 44 x 44 icons with no overflow; the large sheet stops
  below the ribbon; no console errors. Typecheck clean; 606 / 606 tests x3 (new
  `tests/unit/editButtons.test.ts`); soak 50 / 50. Not tried on the tablet.

## 2026-12-05 (editor colours in the simulator; sheet corners)

**The simulator's code colours now match VS Code.** It used VS Code's grammar and theme but
not Pylance's *semantic* colours, which VS Code paints on top. That is why the browser preview
looked different from VS Code.
- **What the simulator does now:** it names every word in the code the way Pylance does: builtins
  such as `print`/`input` (functions) and `int`/`range` (classes), your own functions and classes,
  parameters inside their function, variables, imported modules, attributes and methods, keyword
  arguments, `self` and decorators (`tests/sim/semantic.ts`).
- **How it colours them:** with VS Code's own rules and the installed Pylance's scope map. The rule
  code is shared with the extension: `CORE_SEMANTIC_SCOPES` and `styleFromThemeValue` moved from
  `painter.ts` to the pure `paintCore.ts`.
- **Result:** the demo file now shows the colours measured on the real tablet: `int` #4EC9B0,
  `input` and function names #D2A8FF, parameters #FFA657, `def` #569CD6, variables #C9D1D9.
- **Not covered:** this does not infer types like Pylance does. A name whose kind depends on
  inference can differ from VS Code.

**Rounded output sheet.** The sheet's top corners are rounded (the theme's large radius, 16 px on
iPadOS), and it lies over the content like an iPad sheet. The code continues behind the corners
and shows through the glass. The code view, panels and the sticky Insert row keep clear of the
16 px overlap.

**Soak fix:** the soak now waits for the paint of the current document version, not for 60 ms of
quiet. The long-file fixture now takes slightly longer to paint, which made the old wait flaky
(about 1 run in 2).

Checked:
- 7 new classifier tests; 603 unit tests × 3 runs; typecheck clean;
- soak: 4 × 20 rounds, then 50 rounds, with no failures;
- browser preview: the colours above match, the sheet's corners are 16 px, the content runs 16 px
  behind the sheet, and the Insert row stays above it.

## 2026-12-05 (output sheet)

**The output drawer is now an iPad-style sheet.** It has three heights: closed (the Run bar only),
medium (the theme's drawer height, 30% of the screen by default) and large (leaves the top bar and a
few code lines). It opens by itself to medium when a program starts. Built by hand, without a new
library, following emilkowalski/skills `gestures` and `apple-design`:
- **Grabbing it:** drag the grabber or any empty part of the Run bar. Buttons in the bar still just
  tap.
- **While dragging:** the sheet follows the finger exactly, written straight to the page, with no
  animation and no redraw of the app on each move.
- **At the ends:** a closed sheet gives at most 16 px when pushed down. A large sheet stretches at
  most 96 px past its height, and resists more the further it goes.
- **Letting go:** it uses Apple's fling projection (0.99 deceleration), then settles at the nearest
  height on the iOS sheet curve (`cubic-bezier(0.32, 0.72, 0, 1)`, 500 ms). A quick flick wins over
  distance.
- **Catching it:** touching a moving sheet stops it where it is on screen.
- **Taps and keys:** tap the grabber to open or close it. With a keyboard, the up and down arrows
  step between heights.
- **When closed:** the output is hidden from screen readers and can't be focused once the sheet has
  finished closing.
- **Studio:** the Design Studio's drawer handle now sets the medium height and follows the drag 1:1.

Checked in the PC simulator (1280×800 and 800×1280):
- slow drags land on the nearest height, and flicks carry on in their direction;
- resistance at both ends, catching mid-move, taps and fast repeated keys all work;
- buttons in the bar don't start a drag;
- a real mouse drag works, and the sheet opens by itself on Run;
- the studio preview follows the drag and goes back when it ends;
- no console errors;
- 8 new unit tests (`tests/unit/sheet.test.ts`), 596 tests × 3 runs, typecheck clean.

Not checked: the smoothness and timing of the settle animation. The preview window drew too few
frames to judge it, and it needs a finger on the real tablet.

## 2026-12-05 (touch and iPad feel)

**The tablet app now looks and behaves like a native iPad app.** Checked against emilkowalski/skills
(`mobile-native`, `gestures`, `apple-design`, `ui-cheatsheet`):
- **iPad look on the tablet:** the iPadOS theme from the Design Studio is now the app's built-in look,
  compiled at build time. It includes system colours in dark mode, grouped cards, tinted buttons,
  translucent blurred bars, and a 0.97 press scale over 160 ms ease-out. The code and output colours
  stay dark even when the tablet is in light mode.
- **Press feedback:** tabs, chips, segments, keys and the switch now show a highlight the moment
  they are touched, not only buttons.
- **No page zoom:** text boxes are 16 px, so focusing one never zooms the page.
- **No tap delay:** tabs, code lines, text boxes and chips skip the double-tap-zoom wait.
- **Scrolling:** panels, code and output bounce on their own but never drag the app behind them.
- **Safe areas:** the layout runs edge to edge, with content padded away from the system bars.
  The keyboard resizes the layout instead of covering it.
- **Chrome text:** a long press on the top bar, tab bar or a card title no longer selects text.
  Code and output can still be selected.
- **Steady numbers:** the countdown, line numbers and exit codes no longer jiggle when they change.
- **Unpair:** the button asks in place (Unpair / Cancel) instead of a browser pop-up.
- **Touch targets:** the parameter boxes grew to 44 px.

Checked on the PC simulator at 1280×800 and 800×1280 (Galaxy Tab size):
- every touch rule was applied, and no visible control was under 44 px;
- insert, run with input (exit 0) and unpair → cancel all work;
- no console errors;
- the Design Studio still controls its own preview;
- typecheck clean; 588 unit tests × 3 runs.

Needs the real tablet, which is paused: how presses, scrolling bounce, safe areas and the keyboard
feel under a finger. Desktop emulation cannot show these.

## 2026-12-05 (later)

**Design Studio (PC simulator only).** `npm run studio` opens `/__studio/`: the real dashboard at
tablet size inside a small visual design tool. It includes:
- **Design Mode:** click to select, with outlines, sizes, hierarchy and multi-select.
- **Inspector:** schema-driven controls for appearance, typography, layout and interaction.
- **Drag handles:** the code/controls split, the drawer height and the top bar height.
- **Layout:** swap sides, reorder tabs, hide optional parts.
- **Global tokens and themes:** iPadOS (the starting direction), Liquid Glass, Minimal Dark,
  Professional, Custom and Original, with contrast checks.
- **Prototype comparison:** four groups with 3-4 genuinely different variants each.
- **History and files:** undo/redo, autosave that survives restarts, and design export/import.
- **Test files:** worst-case, long, one-line and empty files for the simulated editor.

Design decisions follow emilkowalski/skills:
- `emil-design-eng`, `apple-design`, `animate` and `animation-performance`: the easings (no ease-in),
  press scale, sub-300 ms motion, 1:1 drags with rubber-banding and snapping, and no React state per
  pointer move.
- `prototype`: the picker.
- `break-ui`: the test files.
- `mobile-native`: tap highlight, user-select and hover gating.

Built by the project subagents against [the contract](DESIGN_STUDIO.md):
- **Main agent:** the shared design layer in `shared/src/design/`.
- **extension-engineer:** an optional `devRoutes` server hook, used only by the simulator.
- **dashboard-engineer:** tokenised CSS, the variants, the in-frame runtime and the studio page.
- **qa-security-engineer:** the simulator routes, the test files and the tests.

Security: designs are strict data checked against a grammar, so they can't inject CSS. The bridge
checks origin and source. Saves need an allowed Origin and are limited to 512 KB. The tablet's
server and bundle never activate any of it (the built-in iPadOS look added afterwards is compiled CSS, not a saved design).

The original dashboard is unchanged at its baseline. Two theme accents were darkened for 4.5:1
text contrast.

Checked:
- typecheck clean;
- 585 unit tests × 3 runs (243 new design tests, plus server, route and test-file tests);
- 50 soak rounds with design save/load, test-file switches and a restart check (design save p95 7 ms);
- a manual browser walk-through: select, edit, undo/redo, drag, theme, prototypes, save, restart and
  recover, and Run with Design Mode off.

Fix (same day): the studio did not connect after the simulator restarted, because paired devices
live in memory and the printed codes expire. The studio now asks the simulator for a fresh code
(`GET /__studio/api/pair-code`, same-origin page fetches only) and pairs the app itself. Checked: 3
new route tests (588 total), and in the browser it showed Connected before and after a restart with no
code typed.

Not done:
- swapping sides by dragging across the middle (a button does it);
- testing on a touch device (not allowed while tablet work is paused).

## 2026-12-05

**PC simulator; tablet builds paused.** From now on every change is tried on the PC first:
`npm run sim` serves the real dashboard and server with a simulated VS Code editor (the file is held in
memory; VS Code's grammar, Dark 2026 and JetBrains Mono), previewed in a browser at tablet size;
`npm run sim:soak -- N` drives it like a tablet and checks text and colours after every step
([README](<../README.md#PC simulator (try changes without the tablet)>)).
Found by the simulator and fixed: Python 3.13+ could colour tracebacks, which showed as boxes and
`[35m` codes in the Output panel; the runner now sets `PYTHON_COLORS=0` and `NO_COLOR=1`.
Checked: typecheck clean; 273 unit tests x 3 runs; 50 soak rounds (1,300 requests, edit p95 under
1 ms, run with input about 250 ms); manual insert, undo, redo and run in the browser preview.

## 2026-12-04

**Pair by QR code.** New VS Code command *Tablet Companion: Show Pairing QR Code* (also a "Show QR
code" button on the pairing message and in the status-bar menu) opens a panel with a QR code holding
`http://<laptop>:47615/#pair=<code>&hosts=<other addresses>,127.0.0.1:47615`. The tablet app has a new
**Scan QR code** button: it asks for the camera, decodes with jsQR (Apache-2.0, bundled as an app
asset; the scanner page is served by the app itself and never touches the network), accepts only
loopback/private addresses and a plain code, checks every listed address (`/api/health`) and opens the
first that answers with `#pair=<code>`, so it connects and pairs in one step. The code is the same
2-minute, single-use pairing code. Checked: 272 unit tests incl. link → QR image → jsQR round trip;
APK built and installed on the tablet. Not yet checked: a real camera scan.

**Tablet shows the editor exactly as VS Code does.** The extension now colours the open file with
VS Code's own engine (vscode-textmate + Oniguruma), the installed Python grammar and the active
theme (Dark 2026), then layers Pylance's semantic colours and bracket-pair colours on top, and sends
the finished colours to the tablet (new `paint` message; only changed lines are re-sent). The tablet
also follows VS Code's scrolling (`view` message), shows the selection, a caret, the current-line
highlight and indent guides, and uses the editor font (Courier New is skipped on Android) at VS Code's font size and line height
(compact rows, 14 px / 19 px by default).

**Editor font follows VS Code onto the tablet.** VS Code's editor font is now JetBrains Mono. Android
has no copy, so the extension finds the installed files of `editor.fontFamily` on the laptop
(`extension/src/editor/fonts.ts`) and serves only those, at `/fonts/<n>/<file>`; the dashboard loads
them with `@font-face`. Ligatures stay off unless `editor.fontLigatures` is on, as in VS Code.
Checked on the tablet: both JetBrains Mono files served (200), other paths 404, and the glyphs changed
(53% of the pixels in "total" differ, with JetBrains Mono's taller lowercase).
Checked: 266 unit tests (incl. real grammar + Dark 2026), 66 VS Code integration tests, and tablet
pixels matching VS Code (`int` #4EC9B0, `input` #D2A8FF, parameters #FFA657, `def` #569CD6).

**Project moved** from `Documents\Projects` to `Documents\Obsidian\VS Code Tablet Companion`, beside
the other projects. Typecheck, build and all 255 tests pass in the new place. Obsidian set up as a
vault for it: library and build folders excluded, this changelog and [Home](../Home.md) added.

**Performance** (details: [README, Performance](<../README.md#Performance (2026-12-04)>))
- Dashboard: updates reach the screen at most once per frame; program output no longer redraws the
  code view and control tabs; unchanged code lines are not redrawn; off-screen lines are skipped;
  the output limit also shortens one long run of output.
- Extension: program output is sent in batches (about one message per 16 ms, order kept); dashboard
  files are cached, gzipped and cacheable by the tablet.
- Result on the tablet: a 1,000-line print burst went from 21.6 s to under 0.7 s.
- Tests: Vitest 153 runs x 255 tests in 20 minutes, VS Code integration 2 x 66, 15-minute server soak
  and 200-run Python soak with no leaks, real run of `lab_week5.py` from the tablet.

**Wireless connection** (details: [README, Wireless](<../README.md#Wireless (no cable)>))
- Laptop paired with the tablet through Android Wireless debugging (encrypted, no firewall change).
- `scripts/connect-tablet.ps1` reconnects and forwards port 47615; the app keeps `127.0.0.1:47615`.

**30-minute test pass and fixes**
- Tablet app: status-bar and gesture-bar overlap fixed, keyboard insets, autofill off, Back handling,
  launch crash fixed.
- Dashboard: Insert button always visible, Insert Line as its own chip, no keyboard pop-up after
  Insert, clipped tabs and stray remove buttons fixed.
- Server: the replay cache is kept per connection.

**Android app** ([Android app](../android/README.md)): plain Java WebView, built without Gradle,
installed on the tablet over USB.

**VS Code colours**: the code view uses the active VS Code theme and Pylance's colour mapping.

**Fixes from the first integration run**: save on an untitled file returns `UNTITLED` instead of
hanging behind a Save As dialog; tests use `\n` line endings; test cleanup tolerates a locked folder.
VS Code integration tests: 66/66.

## 2026-12-03

**First prototype built** by the three project subagents against the [Contract](CONTRACT.md):
extension (HTTP + WebSocket server, pairing, editor bridge, Python runner), React dashboard, shared
protocol and generators. Vitest 248/248.
