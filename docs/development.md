# Developing Orbit on Windows

[Project overview](../README.md) · [User guide](guide.md) · [Release notes](../CHANGELOG.md)

Use Windows x64, Node.js 22 and npm. Run `npm ci` from the repository root to install the locked dependencies. Run `npm run dev` to start electron-vite. Exit other Orbit instances first so they release global shortcuts.

## Code map

| Path | Responsibility |
| --- | --- |
| [Main process](../src/main/index.ts) | Windows, IPC, local persistence, shortcut registration and alarm queue |
| [Native widget](../src/main/nativeWidget.ts) | Windows integration through Koffi |
| [Alarm rules](../src/main/alarms.ts) | Local-time matching and duplicate suppression |
| [Preload](../src/preload/index.ts) | Bridge between React and Electron |
| [Schedule](../src/renderer/src/components/Schedule.tsx) | Shared time controls, date picker, validation and task labels |
| [Alarm UI](../src/renderer/src/components/Alarm.tsx) | Audio preview, import, playback and reminder display |
| [Calendar](../src/renderer/src/components/StreakCalendar.tsx) | Month navigation and daily task previews |
| [Streaks](../src/renderer/src/streaks.ts) | Local dates, Daily history and streak calculations |

## Checks

```powershell
npm run build
node tests/recurrence.cjs
node tests/streaks.cjs
.\node_modules\.bin\electron.cmd tests/alarms.cjs
.\node_modules\.bin\electron.cmd tests/store.cjs
```

Build first so Electron tests load the current output. The alarm test uses a temporary profile, simulated time and muted playback. It checks scheduling, keyboard input, date ranges, calendar previews, alarm dismissal and custom sound playback. The Store test simulates packaged behavior. Verify speaker output, sign-in startup and installation separately on Windows.

## Package the app

| Command | Output |
| --- | --- |
| `npm run build` | Type-checked main, preload and renderer bundles in `out/` |
| `npm run dist:win` | Portable Windows executable in `dist/` |
| `npm run dist:store` | Store-only x64 package at `release/store-1.0.1/Orbit.appx` |

The Store script overrides the package version with `1.0.1`, producing manifest version `1.0.1.0`. The portable build uses the version in [package.json](../package.json). For a future Store update, increase the Store version and change its output directory together. Preserve the existing Partner Center identity for updates to Orbit. Forks need their own publisher and product identity.

The Store build is unsigned for Partner Center submission. Use the [Microsoft Store listing](https://apps.microsoft.com/detail/9NK6NS91PXPF) for installation. Keep generated packages, local profiles and personal audio out of Git.
