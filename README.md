<p align="center">
  <img src="public/fold.svg" alt="" width="80">
</p>

<h1 align="center">Fold</h1>

<p align="center">
  I don’t want to pay a monthly subscription for a to-do list. So AI wrote one for me.
</p>

<p align="center">
  <a href="src/walkthrough.mp4"><img src="docs/images/demo.gif" alt="One film project in Fold: sorting tasks in Kanban, writing notes, scheduling in Gantt, and focusing in Radial"></a>
</p>

Fold keeps your tasks on your computer, offline, without an account. The same list opens in three views:

- [Kanban](#kanban)
- [Gantt](#gantt)
- [Radial](#radial)

## Kanban

Drag tasks between columns, or drop one on another to make it a subtask. The fill behind each task shows its progress.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/kanban-dark.png">
  <img src="docs/images/kanban-light.png" alt="Film tasks grouped into columns and nested by scene">
</picture>

## Gantt

Drag across days to schedule a task, and link the ones that depend on each other. Tasks without a date wait at the bottom.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/gantt-dark.png">
  <img src="docs/images/gantt-light.png" alt="A shooting schedule with dependencies between filming and editing">
</picture>

## Radial

See the whole project from the center out: columns, then tasks, then subtasks. Higher priority makes a slice wider. Double-click a slice to focus on it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/radial-dark.png">
  <img src="docs/images/radial-light.png" alt="A short film, with the script, shoot and edit arranged around the project">
</picture>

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
