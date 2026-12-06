# CodeDeck

A touch-first tablet companion for VS Code, bringing desktop coding controls and interactions to a
dedicated tablet interface.

> [Home](Home.md) · [Changelog](docs/CHANGELOG.md) · [Contract](docs/CONTRACT.md) · [Android app](android/README.md) · [Extension readme](extension/README.md)

CodeDeck is a prototype, developed under the working name *VS Code Tablet Companion*. In v0.1.0 the
VS Code extension, its commands (**Tablet Companion: ...**) and the Android app are still labelled
**Tablet Companion**; the Android package is `local.dev.tabletcompanion`.

A VS Code extension serves a touch dashboard to a tablet: a thin Android app for the Samsung Galaxy
Tab A9+, or any browser on the laptop. From the dashboard you build Python structures with forms,
insert single lines, move the cursor, edit, save, and run the active file with its input and output
on the tablet. The code generators are limited to ICDT1201Y Semester 1 topics with lecture evidence
(see `shared/src/generators.ts`).

## Features

- **Pairing:** a 6-digit code (2 minutes, single use) or a QR code the Android app scans; paired
  devices can be revoked from VS Code.
- **Live code view:** follows the active VS Code editor, in VS Code's own theme colours, font size and
  line height; tap a line to move the VS Code cursor there.
- **Structure builders with live preview:** function, if / if-else / if-elif-else, while, for-range,
  for-each, plus input, print and quick statements, inserted at the cursor with the right indentation.
- **Tool ribbon:** Save, Undo, Redo, Outdent, Indent, Next field and Delete line, one tap away, with
  44 px touch targets.
- **Run panel:** run and stop the active Python file; output and `input()` in a draggable output sheet.
- **Keyboard and accessibility:** shortcuts for an attached keyboard (Ctrl+S, Ctrl+Z, F5, ...), and
  the Android app follows the tablet's system text size.
- **For development:** a PC simulator with a Galaxy Tab A9+ frame, and a Design Studio for the
  dashboard's look (PC only).

## Architecture

```
Galaxy Tab A9+ (Android WebView app)  or  a browser
        |  HTTP + WebSocket, port 47615 (adb reverse over USB / wireless debugging, or the home LAN)
        v
VS Code extension (extension/)  -- the authority: pairing, validation, edits, Python runner
        |  VS Code API
        v
The open editor and the Python interpreter on the PC
```

- `shared/` holds the protocol, generators and validation used by both sides.
- `dashboard/` is the React + Vite touch UI; the extension serves its build.
- `android/` is a thin WebView app (no Gradle; built by `android/build.ps1`).

The browser never sends code or commands to run: it sends structured, validated requests, and the
extension (the authority) rebuilds the code, checks the target file, version and cursor, and edits
through the VS Code API.

## Layout

| Path | What |
| --- | --- |
| `shared/src/` | Protocol, generators, validation, insertion rules (used by both sides) |
| `extension/` | VS Code extension: HTTP + WebSocket server, pairing, editor bridge, Python runner |
| `dashboard/` | React + Vite dashboard; builds into `extension/media/dashboard/` |
| `tests/` | Vitest unit, server, runner tests; VS Code integration tests |
| `sample-workspace/` | Python files and settings for trying it in the Extension Development Host |
| `docs/CONTRACT.md` | The interface contract the three engineers built against |
| `.claude/agents/` | The three project subagents (extension, dashboard, QA/security) |

## Requirements

Windows 11, Node.js 20+ (tested with 24), VS Code 1.93+ with the Python extension, Python 3.

For the Android app: Android 11 or later on the tablet (built for the Galaxy Tab A9+), and on the PC
the Android SDK (build-tools 36.0.0, platform android-35, platform-tools for `adb`) and Android
Studio's bundled JDK, at the paths in `android/build.ps1`.

## Build

```powershell
git clone https://github.com/harshbachun/codedeck-vscode.git
cd codedeck-vscode
npm install
npm run build
```

## Launch the Extension Development Host

```powershell
cd codedeck-vscode
code --new-window --extensionDevelopmentPath="$PWD\extension" "$PWD\sample-workspace"
```

The sample workspace sets `tabletCompanion.autoStart`, so the server starts on its own and a
notification shows the URL and a 6-digit pairing code (valid 2 minutes, single use). In any other
workspace run **Tablet Companion: Start** from the Command Palette. The status bar item
(`Tablet: on`) opens a menu: show pairing code, stop, revoke all devices.

## Open the browser preview

Click **Open in browser** on the notification. It opens `http://127.0.0.1:47615/#pair=<code>`
and pairs automatically. Or open `http://127.0.0.1:47615/` and type the code shown by
**Tablet Companion: Show pairing code** (status bar menu). Open a `.py` file in the development
host window; the dashboard follows the active editor.

For a tablet-sized view in Chrome or Edge: DevTools, device toolbar, 1280 x 800.

Later, on the tablet (same home Wi-Fi): open `http://<laptop LAN IP>:47615/` in Chrome and enter a
pairing code. The first time, Windows Firewall may ask about Code.exe: allow **Private networks
only**. The notification lists the LAN URL.

## PC simulator (try changes without the tablet)

```powershell
npm run build:dashboard
npm run sim
```

Open the printed `http://127.0.0.1:47710/#pair=<code>` link (1280 x 800 is the tablet's size). It runs
the real server and dashboard against `sample-workspace/lab_week5.py` held in memory (the file on disk is
never changed), coloured with VS Code's Python grammar and the Dark 2026 theme, in VS Code's editor font.
Inserts, undo/redo, indent, delete line and Run (with typed input) all work. The code colours match VS Code:
the simulator names functions, classes, parameters, variables and modules the way Pylance does and
colours them with VS Code's rules (`tests/sim/semantic.ts`). It is a close copy, not Pylance itself:
it does not infer types. Not simulated: VS Code's own scrolling. A new pairing code is printed every 100 s.

**Tablet-sized preview:** the `tablet-sim-alt` preview always opens the app inside a Galaxy Tab A9+ frame
(`/__studio/tablet.html`, reached through a redirect on port 47713, since the preview pane can only open
a site's front page). It is landscape only, always scaled to fit, and uses Samsung swipe gestures (no
navigation bar): the screen is 1920 x 1200 px = 1280 x 800 CSS px, minus the 24 px status bar, so the
app gets **1280 x 776**. The 24 px is One UI's default, not measured on the tablet.

**The simulator pairs a browser on this PC by itself**, also after a simulator restart: open
`http://localhost:<port>/` or `http://127.0.0.1:<port>/` and it connects, with no code to type. It only
works on this PC's own address and only against the simulator (`dashboard/src/simPair.ts`); the tablet
and the real extension still need the 6-digit code.

The **tool ribbon** under the top bar has the editing tools one tap away from any tab: Save (a dot shows
unsaved changes) | Undo, Redo | Outdent, Indent, Next field ... Delete line (red, at the far end;
Undo brings the line back, so there is no confirm). Save, Undo, Redo and Delete line are icons only;
Outdent, Indent and Next field also show a label in landscape. In portrait all are 44 px icons. The Edit tab keeps the same buttons in a larger size.

`npm run sim:soak -- 50` starts its own simulator on port 47711 and drives it like a tablet for 50 rounds
(insert, edit, undo all, run with input), checking after every step that the text and colours the tablet
rebuilds match the simulator exactly. It now also saves and reloads designs, switches the test files, and
checks that a saved design survives a simulator restart.

## Design Studio (PC simulator only)

```powershell
npm run studio
```

This builds the dashboard and the studio, then starts the simulator. Open the printed
`http://127.0.0.1:47710/__studio/#pair=<code>` link (set `SIM_PORT` to use another port; the
`design-studio` preview config uses 47730). Plain `http://127.0.0.1:47710/__studio/` also works: the
studio fetches a fresh pairing code itself, so it connects even after the simulator restarts. The
real, working app runs in the middle at tablet size:

1. Click **Design Mode** (or press `D`), then click any part of the app, or a row in **Layers**.
   Shift-click selects more than one; `Esc` clears; `Shift+Enter` selects the parent.
2. Change it in **Inspect** (fill, text colour, borders, radius, shadow, blur, font, size, spacing,
   hover / pressed / selected states, transition). Only properties that part supports are shown.
3. Drag the blue handles on the canvas: the code/controls split, the output drawer's top edge, the
   top bar's bottom edge. **Swap sides** moves the code viewer; tabs reorder in **Layers**.
4. **Theme**: iPadOS (the starting direction), Liquid Glass, Minimal Dark, Professional, Custom,
   Original, plus every design token and live contrast checks.
5. **Prototypes**: open a group (Navigation, Buttons, Top bar, Cards) and flip variants with `1`-`4`
   or the arrow keys; **Use this variant** keeps one.
6. `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo. Designs save automatically to
   `.sim-data/design-studio.json` and come back after a restart. **Designs** has new, duplicate,
   rename, delete, reset, *Restore original*, export and import.
7. The **Data** buttons switch the simulated file (Demo, Worst case, Long file, One line, Empty).

With Design Mode off the app works exactly as before (insert, edit, run). The studio only exists in the
simulator: the extension never serves `/__studio/`, and a design never changes code or runs anything.
How it is built: [Design Studio contract](docs/DESIGN_STUDIO.md).

**The output sheet.** The output panel at the bottom is an iPad-style sheet with three heights:
closed (just the Run bar), medium and large. Drag the small grey bar (or any empty part of the Run
bar) up or down, or flick it; it settles at the nearest height in the direction you flicked. Tap the
grey bar, or **Show output** / **Hide output**, to open or close it. With a keyboard, focus the grey
bar and use the up and down arrow keys. It opens by itself when a program starts.

**The tablet's look.** The app on the tablet always uses the built-in **iPadOS** theme (dark, system
colours, grouped cards, tinted buttons, translucent bars, press feedback). It is compiled into the app
when it is built (`dashboard/vite.config.ts`). Designs you save in the studio stay on the PC and do not
change the tablet.

## Tests

```powershell
npm test               # unit, server-security and Python-runner tests (Vitest)
npm run typecheck
npm run build:extension; npm run test:vscode   # VS Code integration tests (see below)
```

`test:vscode` launches your installed `Code.exe` (or the path in `$env:VSCODE_EXE`) with a throwaway
`--user-data-dir` and `--extensions-dir`, so your own profile is not touched; it never downloads VS
Code. VS Code refuses to start a second instance while its own updater is pending ("Code is currently
being updated"): restart VS Code once to let the update finish, then run it.

## Status (2026-12-03)

| Check | Result |
| --- | --- |
| `npm run typecheck` (shared, extension, dashboard) | clean |
| `npm test` (Vitest: 142 unit, 79 server-security, 27 Python-runner) | 248 / 248 pass |
| `npm run test:vscode` (insertion, target locks, commands, run lifecycle) | 66 / 66 pass (real VS Code, isolated profile) |
| Live: browser at 1280 x 800 against a real Extension Development Host | pairing, code view, tap-to-move-cursor, Function Builder (incl. defaults, duplicate and ordering errors), While loop, Insert Line, Outdent, Save, Run with `input()`, Stop, one-step Undo of a multi-line insert, stale-version / cursor-moved / wrong-document / invalid-name refusals, stdin control-character refusal |
| Galaxy Tab A9+ | not tested on this date; manual checks on the tablet followed on 2026-12-04 (see *Release install*), and the v0.1.0 checks are in the release notes. Not a formal compatibility test. |

Every structure is inserted into a real VS Code editor by the integration suite (column 0, inside a
function, after a `:` line, tab-indented files), with one-step undo, target-lock refusals, Insert
Line, cursor moves, save (untitled files are refused with `UNTITLED` instead of opening a dialog) and
the run lifecycle. The suite runs with `files.eol` set to `\n`; with Windows' default `\r\n` the
inserted text is the same apart from line endings.

## Release install (0.1.0)

```powershell
npm run package    # builds everything and writes dist\tablet-companion-0.1.0.vsix
code --install-extension "$PWD\dist\tablet-companion-0.1.0.vsix" --force
powershell -ExecutionPolicy Bypass -File android\build.ps1   # android\build\tablet-companion-0.1.0.apk
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r android\build\tablet-companion-0.1.0.apk
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:47615 tcp:47615
```

**Prebuilt files.** The [v0.1.0 release](https://github.com/harshbachun/codedeck-vscode/releases/tag/v0.1.0)
has the VSIX and the APK; install them with the `code --install-extension` and `adb install -r` lines
above, pointing at the downloaded files. The APK is signed with the build PC's local Android debug key
(no store key yet), so Android only installs it over an app signed with the same key: if you built the
app on another PC before, uninstall that copy first (this deletes its pairing).

The Android app (`android/`) is a thin WebView around the dashboard. With USB or wireless debugging
connected, `adb reverse` makes `127.0.0.1:47615` on the tablet reach the laptop through the adb link
(not over Wi-Fi); the mapping is lost when the tablet disconnects, so run `adb reverse` again after
reconnecting. Without adb, enter the laptop's LAN address in the app (plain HTTP, see above).

### Wireless (no cable)

The app keeps the address `127.0.0.1:47615`; the link runs over the tablet's Wireless debugging,
which is encrypted (TLS) and needs no Windows Firewall change. Tablet and laptop must be on the same
network (home Wi-Fi, or the laptop's hotspot).

1. Once per laptop: on the tablet open Settings > Developer options > **Wireless debugging** (tap the
   words) > **Pair device with pairing code**, then on the laptop run
   `adb pair <IP:port in that box> <6-digit code>`.
2. Each time the tablet restarts, Wi-Fi drops or Wireless debugging is switched back on (its port
   changes), run with the **IP address and port** shown on the Wireless debugging screen:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\connect-tablet.ps1 -Address <IP:port>
   ```

   It connects, sets up `adb reverse`, prefers the wireless link over USB, and never touches other
   devices (it only accepts model SM-X216B).

Paired and checked on 2026-12-04 over the laptop hotspot: the app connected through the wireless
link with the USB forward removed (the cable was still plugged in).

Extra checks: `npm run test:soak` (server stress, `SOAK_MINUTES`) and `npm run test:soak:runner`
(`SOAK_RUNS`). On 2026-12-04: Vitest 20 runs x 248 pass, VS Code integration 3 runs x 66 pass,
14-minute server soak and 200-run runner soak with no leaks; full manual pass on the Galaxy Tab A9+.
After the performance work (same day, evening): Vitest 255 tests repeated for 20 minutes (153 runs, all clean),
VS Code integration 2 runs x 66 pass, 15-minute server soak (heap 8.0 -> 8.4 MB, 52,824 messages all
answered, no leaks), 200-run runner soak (heap flat, no orphan Python processes), and a real run of
`lab_week5.py` with input from the tablet over wireless adb.

## Performance (2026-12-04)

Measured with `node tests/perf/run.mjs`, a harness that serves the real dashboard with a 1,500-line
file, a print-loop burst (Run) and simulated typing in VS Code (tap a line). `PERF_BATCH=0` turns
server batching off; `PERF_STATIC=<dir>` serves an older dashboard build for comparison.

| Case | Before | After |
| --- | --- | --- |
| 1,000-line print burst, on the Galaxy Tab A9+ (over wireless adb) | 21.6 s | under 0.7 s (first screenshot) |
| 5,000-line print burst, laptop browser | 111 s | 0.02-0.04 s |
| Messages for 1,000 output chunks | 1,002 | 4 |
| Page blocked per character typed in VS Code (1,500-line file, laptop) | ~30 ms | ~9 ms |
| Layout after a one-line change (1,500 lines) | ~20 ms | under 1 ms |
| Dashboard JavaScript on each app launch | 268 KB, never cached | 84 KB gzip, cached until it changes |

What changed:
- Dashboard: state updates reach React at most once per frame (request results first, so nothing reads
  old state); program output no longer re-renders the code view and control tabs; unchanged code rows
  keep their highlighted tokens and a stable tap handler, so only edited rows re-render; off-screen
  rows are skipped by the browser (`content-visibility`); the output cap now also trims a single long chunk.
- Extension: run output is coalesced (about one message per 16 ms, flushed before start/exit, order
  kept); dashboard files are cached in memory and gzipped, and the hashed `assets/` files are cacheable.

### Galaxy Tab A9+ budget (2026-12-05)

The A9+ has a Snapdragon 695 (Adreno 619 GPU), 4-8 GB RAM and a 90 Hz screen: 11.1 ms per frame.
Measured in the tablet preview (then 1280 x 728; now 1280 x 776) with the 1,500-line test file on this laptop; the A9+ CPU is
roughly 4x slower, so the last column is an estimate, not a measurement on the tablet.

| Work per frame or tap | Laptop | A9+ estimate (x4) |
| --- | --- | --- |
| Output sheet drag, one frame | 0.4 ms (max 1.1) | ~2-4 ms |
| Code scroll step | under 0.2 ms | under 1 ms |
| Switching control tab | 0.6-2.1 ms | ~3-8 ms |

The main thread fits the budget. The GPU did not need to blur: the four bars (top bar, ribbon, tabs,
output sheet) had a 20 px backdrop blur, but nothing ever scrolls behind them, so it only blurred black.
The built-in theme now uses the identical solid colour (`#18181a`) and no blur, which saves four GPU
blur passes whenever a bar repaints (for example every frame of a sheet drag).

## Keyboard shortcuts and text size (2026-12-05)

With a keyboard attached to the tablet (Bluetooth or a book cover), these keys work in the app:

| Key | Does |
| --- | --- |
| Ctrl+S | Save |
| Ctrl+Z | Undo |
| Ctrl+Shift+Z or Ctrl+Y | Redo |
| Ctrl+[ / Ctrl+] | Outdent / Indent |
| Ctrl+. | Next field |
| Ctrl+Shift+K | Delete line |
| F5 / Shift+F5 | Run / Stop |
| Ctrl+J | Show or hide the output |

While you type in a text box (for example a function name), Ctrl+Z, the brackets and Ctrl+. act on that
box instead of the file. The list lives in `dashboard/src/shortcuts.ts`.

**Text size.** The Android app follows the tablet's *Settings > Display > Font size and style*
(85-200%), and changes straight away when you change it there. Only the text grows, as in Samsung's own
apps. This needs the APK built after 2026-12-05.

## Not in this prototype

Try/Except and recursive-function generators (agreed for a later phase), file handling, debugging
(breakpoints, stepping), HTTPS, multiple open files or a file picker, and offline/PWA install.

## Security model and limits (read this)

- Off until you start it; stops after 30 minutes with no device connected (`tabletCompanion.idleStopMinutes`).
- Listens only on `127.0.0.1` and private LAN IPv4 addresses (`tabletCompanion.allowLan: false`
  for loopback only). Host and Origin headers are checked (blocks DNS rebinding and other sites).
- Pairing: one-time 6-digit code, 2-minute expiry, locked after 5 wrong tries, exchanged for a
  random 256-bit device token. Only a SHA-256 hash is stored, in VS Code SecretStorage.
  **Tablet Companion: Revoke all devices** removes every token.
- Every message is size-limited, rate-limited, schema-checked and allowlisted. There is no shell
  and no arbitrary command execution. Run only executes the active, saved `.py` file inside the
  open, trusted workspace with a fixed argument list.
- **Plain HTTP, not HTTPS.** On the LAN, the pairing code, the device token and your code travel
  unencrypted. Anyone else on the same Wi-Fi who can capture traffic could take over the session.
  This is acceptable only on a trusted home network; do not use it on university or public Wi-Fi.
  HTTPS is the planned next hardening step.
- `tabletCompanion.dev.exposePairingCode` (used by the sample workspace for automated checks)
  writes the current pairing code to `sample-workspace/.tablet-companion/`. Leave it off elsewhere.
