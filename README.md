<div align="center">

# Orbit

**A Windows desktop widget for the next thing on your list.**

[**Download Orbit.exe for Windows x64**](https://github.com/04Priyanshuuuu/Orbit/releases/latest/download/Orbit.exe) · [Release notes](https://github.com/04Priyanshuuuu/Orbit/releases/latest) · [Keyboard shortcuts](#keyboard-shortcuts)

Portable · Offline · Four built-in themes

<img src="docs/theme-previews/minimalist.png" alt="Orbit in Minimalist mode with a dashed progress ring, handwritten Daily list and five tasks" width="685">

</div>

Orbit shows your Daily progress in a small circle on the desktop. Open it to check off tasks, start a focus session or look back at your streak. Prefer seeing what to do next? Press **Ctrl + Shift + C** to rotate through unfinished tasks one at a time.

## Get started

1. [Download Orbit.exe](https://github.com/04Priyanshuuuu/Orbit/releases/latest/download/Orbit.exe) and run it on 64-bit Windows. No installer, Node.js, account or separate font download is needed.
2. Look for the orb on your desktop. Press **Win + D** if another window covers it. Click the orb to open your list.
3. Right-click the orb to choose **Keep as Widget**, **Always on Top** or **Settings**. Drag the orb to move it and resize the task panel from its edges.

To launch the widget after sign-in, keep the EXE in a permanent folder and enable **Settings → Start widget automatically with Windows**. Turn it off to remove Orbit's startup entry. If you move the EXE, launch it once from its new location. Upgrading from 0.3.0? Exit the old version and open the new one once to repair the startup path. Remove any shortcut you manually added to `shell:startup` to avoid a second launch.

The portable build stores your tasks and preferences in your Windows user profile under `%APPDATA%\Orbit`. Moving the executable alone does not move your data.

## Choose your theme

Open **Settings → Themes**. The **Minimalist** preview above uses the bundled Amatic SC font, a dashed ring and a transparent panel. The transparent themes show your own wallpaper through the gaps.

| Classic Glass | Colorful | Desktop Blend |
| :---: | :---: | :---: |
| ![Classic Glass with translucent task cards](docs/theme-previews/glass.png) | ![Colorful with distinct colors for lists and tasks](docs/theme-previews/colorful.png) | ![Desktop Blend with white text and transparent rows](docs/theme-previews/blend.png) |
| Soft glass panels | A color for each list and task | White text and icons |

## A day with Orbit

- **Plan** — Add tasks to Daily or separate lists, set times and recurring schedules, and drag tasks and lists into order. Undo a deletion with **Ctrl + Z**.
- **Focus** — Switch the panel to a focus timer, countdown or stopwatch. Adjust the orb and task strip rotation intervals independently.
- **Review** — Open the calendar to see completed days. The main window shows daily, weekly and monthly progress, individual task streaks and your best Daily streak.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl + Alt + Space | Hide or show the widget |
| Ctrl + Shift + Space | Switch between desktop and always-on-top modes |
| Ctrl + Shift + C | Switch between orb and task strip |
| Ctrl + Shift + Z | Increase orb size |
| Ctrl + Shift + X | Decrease orb size |
| Ctrl + Z | Undo a deletion inside Orbit |

## Build from source

Use Windows x64 with Node.js 22 and npm.

```sh
git clone https://github.com/04Priyanshuuuu/Orbit.git
cd Orbit
npm ci
npm run dev
```

Run `npm run build` to type-check and bundle the app. Run `npm run dist:win` to create the portable executable at `dist/Orbit.exe`.

Orbit uses Electron, React, TypeScript and electron-vite. Koffi connects the desktop widget to Windows APIs. [Amatic SC](https://github.com/google/fonts/tree/main/ofl/amaticsc) is distributed under the SIL Open Font License.

---

Made by [Zero](https://github.com/04Priyanshuuuu)
