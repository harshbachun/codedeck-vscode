---
tags: [tablet-companion, hub]
---

# CodeDeck (VS Code Tablet Companion): Home

Start here. A VS Code extension serves a touch dashboard to an Android app on the Galaxy Tab A9+, so
Python (ICDT1201Y) can be built, edited and run from the tablet. Every project note links back here.

## Notes

| Note | What it covers |
| --- | --- |
| [README](README.md) | The main manual: build, launch, install, tests, wireless, performance, security |
| [Contract](docs/CONTRACT.md) | The authoritative protocol and module interfaces the code is built against |
| [Changelog](docs/CHANGELOG.md) | The one project history: what changed and when, with test results |
| [Design Studio](docs/DESIGN_STUDIO.md) | How the PC-only visual design tool around the simulator is built |
| [Android app](android/README.md) | Building and installing the tablet app |
| [Extension readme](extension/README.md) | The short description shipped inside the VS Code extension package |

## Quick links into the README

- [Build](<README.md#Build>) and [Release install](<README.md#Release install (0.1.1)>)
- [Wireless (no cable)](<README.md#Wireless (no cable)>): reconnecting the tablet after a restart
- [Tests](<README.md#Tests>) and [Status](<README.md#Status (2026-12-03)>)
- [Performance](<README.md#Performance (2026-12-04)>)
- [Security model and limits](<README.md#Security model and limits (read this)>): read before using it on any network
- [Not in this prototype](<README.md#Not in this prototype>)

## Everyday commands

Reconnect the tablet without a cable (use the IP address and port shown under Settings > Developer
options > Wireless debugging on the tablet):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\connect-tablet.ps1 -Address <IP:port>
```

Build, test and package:

```powershell
npm run build; npm test; npm run package
```

## Where things are

| Folder | Contents |
| --- | --- |
| `shared/src/` | Protocol, code generators, insertion rules (used by both sides) |
| `extension/` | VS Code extension: server, pairing, editor bridge, Python runner |
| `dashboard/` | React dashboard (built into `extension/media/dashboard/`) |
| `android/` | The Android WebView app |
| `tests/` | Unit, server, runner, integration, soak and performance tests |
| `scripts/` | VSIX packager and the wireless reconnect script |
| `sample-workspace/` | Python files for trying it out |
| `.claude/agents/` | Role files for the three project subagents (extension, dashboard, QA/security). Obsidian hides dot-folders, so open them from VS Code. |

Hidden from Obsidian on purpose (Settings > Files and links > Excluded files): `node_modules/`
(downloaded libraries, each with its own README and CHANGELOG), `dist/`, `extension/dist/`,
`extension/media/`, `android/build/` and `sample-workspace/.tablet-companion/`.
