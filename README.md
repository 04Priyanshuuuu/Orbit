<div align="center">

# Orbit

**Your tasks, timers and daily progress on the Windows desktop.**

[**Get Orbit on the Microsoft Store**](https://apps.microsoft.com/detail/9NK6NS91PXPF) · [What's new in 1.0.1](CHANGELOG.md) · [User guide](docs/guide.md) · [Privacy](PRIVACY.md)

Free · Windows 10/11 x64 · Works offline · No Orbit account required

<img src="docs/theme-previews/minimalist.png" width="685" alt="Orbit in Minimalist mode with a dashed progress ring and a handwritten Daily checklist">

</div>

Orbit turns your **Daily** list into a small progress ring. Click it to check off a task or start a focus timer. If you'd rather see the next task by name, press **Ctrl + Shift + C** to switch to a slim strip that cycles through unfinished tasks.

## Start here

1. [Install Orbit from the Microsoft Store](https://apps.microsoft.com/detail/9NK6NS91PXPF) and launch it. Press **Win + D** to see the desktop if the widget is behind another window.
2. Click the orb, type a task and press **Enter**. Drag the orb to move it or use the panel's resize handle to make more room.
3. Right-click the orb for **Keep as widget**, **Always on top**, **Settings**, **Hide** or **Exit**. In the Store edition, go to **Settings → Open Startup Apps** to choose whether Orbit starts at sign-in.

**Already using an older version?** Check for updates in Microsoft Store. The [portable GitHub releases](https://github.com/04Priyanshuuuu/Orbit/releases) have their own version history. Use the Store link above for the published **1.0.1.0** update.

## Try a scheduled task

Add **Review notes**, open the clock beside the task field and choose **8 am – 9 am**. Select **Weekdays**, enable the alarm, confirm and add the task. On the next scheduled weekday at 8 am, Orbit brings the task to the front. Click the orb or strip to silence it.

For a short project, choose a date range instead. A task scheduled for December 24–26 appears on all three dates in the calendar. Hover over a date to see its tasks and which ones you finished.

**Keep Orbit running for alarms.** Hide leaves reminders active. Exit closes the app. [Scheduling and alarm details](docs/guide.md#schedule-a-task)

## Make it yours

Open **Settings → Themes**. The Minimalist theme above includes Amatic SC. The transparent themes let your wallpaper show through.

| Classic Glass | Colorful | Desktop Blend |
| :---: | :---: | :---: |
| ![Translucent task cards](docs/theme-previews/glass.png) | ![Distinct colors for tasks and lists](docs/theme-previews/colorful.png) | ![White text and icons over the desktop](docs/theme-previews/blend.png) |
| Soft glass panels | A color for each task and list | White text and icons |

- **Lists** — Drag to reorder tasks and lists, double-click to edit, and undo accidental deletions.
- **Focus** — Switch between a focus session, countdown and stopwatch inside the task panel.
- **Alarms** — Preview three sounds, import your own audio and adjust volume and ring duration.
- **Analytics** — Review daily, weekly and monthly progress, individual task streaks and your best Daily streak.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl + Alt + Space | Hide or show Orbit. When pinned, toggle just the orb. |
| Ctrl + Shift + C | Switch between orb and Daily task strip |
| Ctrl + Shift + Space | Switch between desktop and always-on-top modes |
| Ctrl + Shift + Z / X | Increase / decrease orb size by 4 px |
| Ctrl + Z | Undo a task or list deletion outside a text field |

See **Shortcuts** in the dashboard for editing and navigation keys.

## Build from source

On Windows x64 with Node.js 22 and npm, run the following in a terminal.

```sh
git clone https://github.com/04Priyanshuuuu/Orbit.git
cd Orbit
npm ci
npm run dev
```

Orbit uses Electron, React, TypeScript and electron-vite. Koffi connects the widget to Windows APIs. The bundled [Amatic SC](https://github.com/google/fonts/tree/main/ofl/amaticsc) font uses the SIL Open Font License.

[Development and testing](docs/development.md) · [Report a bug](https://github.com/04Priyanshuuuu/Orbit/issues) · [Privacy policy](PRIVACY.md)

Made by [Zero](https://github.com/04Priyanshuuuu)
