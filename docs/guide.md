# Using Fold

[Overview](../README.md) · [Keyboard shortcuts](#keyboard-shortcuts) · [Storage and recovery](#storage-and-recovery)

Start with **Settings → Walkthrough** for a narrated tour. Click a chapter under the video to jump to it. Space pauses playback, the left and right arrows move five seconds, and Esc closes the player. The video uses Mac shortcuts. On Windows use Ctrl wherever you see ⌘.

## Capture and organize

1. Add a task in **Inbox**. It can stay there indefinitely, with or without a date.
2. Click **+** beside Lists and give the list a name. Fold creates a permanent **Unsorted** column. You can rename or reorder that column and it will still receive incoming tasks.
3. Right-click the Inbox task and choose a list. The task moves to that list’s Unsorted column. You can also drag a task onto a list in the sidebar from Inbox, Kanban, Gantt, or Radial. Dropping it keeps your current view open.
4. Open the destination list to sort the task further. Double-click a list or column name to rename it. Hover to find the delete button for a list or an ordinary column.

New tasks go to the top of a column. Subtasks go to the bottom of their parent. Press Esc to cancel a drag. The sidebar counts unfinished tasks, including subtasks. Hover over a list name to see its progress.

Pull an edge to resize the sidebar, the task panel, or the names in Gantt. Double-click the edge to reset it.

## Three views of the same list

Switch views at the top right of the window. A change in one view shows up in the others.

### Kanban

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/kanban-dark.png">
  <img src="images/kanban-light.png" alt="Kanban board for a short film with Unsorted, Script, Shoot, and Edit columns">
</picture>

Click **Add task**, type a title, and press Enter. Drag a task between two others to reorder it or onto another task to make it a subtask. The fill behind the title shows progress.

Each card displays up to five levels, counting its top task. Click the subtask count under the fifth level to open a deeper branch in the same card. Adding a subtask there or dropping a task onto that row opens the branch automatically.

Use the back arrow to return to the previous group of levels. Click a parent name to jump to it, or **…** to see the parents in between. Each card navigates independently. Navigating keeps the task hierarchy and Undo history intact.

### Gantt

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/gantt-dark.png">
  <img src="images/gantt-light.png" alt="Gantt chart showing filming dates, dependencies, and the unscheduled tray">
</picture>

- **Schedule a task.** Click a day or drag across several days in a column’s Add task row. Type the title in the new bar. Typing on the left adds a task for today.
- **Change dates.** Drag a bar to move it or drag either end to resize it. Dates cover whole days, including the end date.
- **Add a dependency.** Drag the dot at the end of a bar onto a later task. The later task waits for the first. Hover over the line and click its X to remove the dependency.
- **Move a task.** Drag its name to change its parent, column, or order. Dragging its bar changes its schedule.

A task and its subtasks appear on the timeline as soon as any of them has a date. Click or drag in an empty row to give it dates. Other tasks appear in **Unscheduled**. Drag one to a day to schedule it at the top of its column, or onto the names to place it elsewhere. The button at the right of the tray hides or shows it.

Gray means upcoming, green means active, yellow means waiting on a prerequisite, and red means overdue.

### Radial

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/radial-dark.png">
  <img src="images/radial-light.png" alt="The same film as rings of columns, tasks, and subtasks">
</picture>

The center is the list. The next ring holds its columns, followed by tasks and subtasks. A higher priority makes a task’s slice wider. A yellow, orange, or red rim indicates low, medium, or high priority.

- Click the center or a slice to open its details. The controls on the arc add a sibling or a child, or delete an item.
- Double-click a slice to make it the center. Double-click the center to return to the whole project. Click the small map at the top left to jump to a branch.
- The wheel shows three full levels at a time. The thin rings hint at the adjacent levels. Use the arrows to move one level at a time.
- Drag a task onto a task or column to put it inside, or alongside a slice to place it beside that one. A white marker shows where it will land. Hold the task still over a thin ring to move deeper or back toward the center.

## Today, Calendar, and search

**Today** shows open tasks whose start date has arrived, including overdue work. In **Calendar**, click a day or drag across several days and type a title to create a dated Inbox task. The colors match Gantt.

Right-click a task in Today or Calendar to find it in its list or Inbox. Fold opens the relevant branch and highlights the task. Press Enter to open its details. Returning to the list later restores your previous view.

Search matches list names, task titles, and note text. In **Settings** you can hide Today or Calendar and choose a light, dark, or system theme.

## Task details and completion

Click a task to edit its title, progress, dates, priority, dependencies, subtasks, and notes. The top of the panel shows its location. Notes support Markdown and math. Paste or drop images and files directly into a note.

Progress and completion are separate. A task at 100% stays visible until you check it off. A parent or column shows the average of its open tasks, and a list shows the average of its columns. Finished tasks and Unsorted don’t count.

**Completed** holds finished tasks. Emptying Completed moves them to **Trash**, where you can restore them. **Empty Trash permanently removes the deleted items** and the local snapshots that contain them.

## Work with several tasks

Use ⌘-click on Mac or Ctrl-click on Windows to select individual task titles. Shift-click selects a range. The action bar appears at the bottom. Select all includes offscreen Gantt rows when the task view has focus. When typing, it selects the text instead. Esc clears the selection.

- Drag a selected task by its name or slice to move the group. Drag selected bars or calendar events to keep the spacing between their dates.
- Use the action bar to complete, reopen, reschedule, move, duplicate, or delete tasks. **Date** gives each task the same start date while preserving its length. Right-click a selected Kanban task to change priority for the group.
- Moving, duplicating, or deleting a parent includes each descendant once, even if you also selected its children. One Undo reverses the entire operation.

**Duplicate** is also available in the task panel and the Kanban context menu. Copies start open, with independent subtasks, notes, and attachments. Dependencies inside the copied group point to the new copies. Links to other active tasks stay in place. Items in Trash stay out of the copy.

## Keyboard shortcuts

Open **Settings → Keyboard shortcuts** to search for an action and compare its current binding with the default. Click a shortcut and press the new keys. Esc cancels recording. Use the reset arrow beside a changed shortcut or **Reset all**. Restoring a library keeps your local shortcut settings.

| Action | macOS | Windows |
| --- | --- | --- |
| New task / new list | ⌘N / ⇧⌘N | Ctrl+N / Ctrl+Shift+N |
| Search | ⌘K or ⌘F | Ctrl+K or Ctrl+F |
| Duplicate / select all | ⌘D / ⌘A | Ctrl+D / Ctrl+A |
| Kanban / Gantt / Radial | ⌘1 / ⌘2 / ⌘3 | Ctrl+1 / Ctrl+2 / Ctrl+3 |
| Undo / redo | ⌘Z / ⇧⌘Z | Ctrl+Z / Ctrl+Shift+Z |
| Settings | ⌘, | Ctrl+, |

Use the arrow keys to move between tasks, Enter to open one, and Space to check it off. In Kanban and Gantt, Tab indents a task and Shift+Tab moves it out one level. In Radial, Enter adds beside a slice, Tab adds inside it, Backspace deletes it, and + or − changes the visible level.

## Storage and recovery

| Platform | Default library directory |
| --- | --- |
| macOS | `~/Library/Application Support/Fold/Library` |
| Windows | `%APPDATA%\Fold\Library` |

### Back up or move to another computer

Choose **Settings → Export a copy…** or **File → Export a Copy…**. Fold creates a dated folder with `Fold.json`, Markdown files in `Notes`, and copies of the files in `Attachments`. The export includes Completed and Trash. Keep the folder together. Treat it as private.

To restore, choose **Settings → Restore backup…** or **File → Restore Backup…**. Pick a local snapshot or choose `Fold.json` from the exported folder. Fold checks the tasks and attachments before you confirm.

**Restoring replaces the whole library and clears Undo.** Fold saves a snapshot of the current readable library first. Export a separate copy if you want an independent backup.

### Local snapshots

Fold keeps up to 24 previous versions in `Backups`, typically one per hour as you work. These snapshots share the local attachments. Emptying Trash removes local snapshots that still contain the deleted items. A damaged snapshot stops the operation so you can retry. Exports stored elsewhere are independent.

### After an unexpected exit

A background worker writes changes to `Fold.session.sqlite` after a short pause, or about once a second during continuous editing. A clean quit writes a complete `Fold.json` and removes the session. On restart after an interruption, Fold uses the latest committed session. Edits still waiting to save can be lost.

Leave the session, its journal files, and `Fold.json` together. If Fold cannot open the library, the recovery screen offers restore and preserves unreadable originals in a separate `Recovery-` folder during recovery.
