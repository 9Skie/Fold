<p align="center">
  <img src="public/fold.svg" alt="" width="80">
</p>

<h1 align="center">Fold</h1>

<p align="center">
  I don’t want to pay a monthly subscription for a to-do list. So AI wrote one for me.
</p>

<p align="center"><a href="README.zh-CN.md">中文</a></p>

Fold keeps your tasks on your computer, offline, without an account. The same list opens in three views:

- [Kanban](#kanban)
- [Gantt](#gantt)
- [Radial](#radial)

## Kanban

Drag tasks between columns, or drop one on another to make it a subtask. The fill behind each task shows its progress.

![Kanban: dragging tasks between columns, nesting one, setting a priority, checking one off, and writing a note](docs/images/kanban.gif)

## Gantt

Drag across days to schedule a task, and link the ones that depend on each other. Tasks without a date wait at the bottom.

![Gantt: adding a task over three days, moving and stretching a bar, linking two tasks, and scheduling one from the tray](docs/images/gantt.gif)

## Radial

See the whole project from the center out: columns, then tasks, then subtasks. Higher priority makes a slice wider. Double-click a slice to focus on it.

![Radial: adding a subtask to a slice, moving one inside another, and focusing on the script](docs/images/radial.gif)

## Install

| | Requires | Install |
| --- | --- | --- |
| **Mac** | Apple silicon, macOS 13 or later | Open the DMG and drag Fold into Applications. |
| **Windows** (experimental) | x64 | Run the EXE and follow the installer. |

> [!NOTE]
> The Mac app hasn’t been notarized by Apple. The Windows installer is unsigned and hasn’t been tested on Windows. You may see a security warning when you first open Fold.

For everything else, see the [user guide](docs/guide.md) or [build Fold from source](docs/development.md).

## License

[MIT](LICENSE)
