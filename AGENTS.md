# Taskmaster

Obsidian community plugin. A `/todo` line opens a todo list. The tasks in that list can hold any number of nested list items. A slash command on a nested bullet associates that line with the task above it.

Manifest id is `taskmaster-plugin`. Do not change it. Version is `0.1.0` and has not been published to the community catalog. `minAppVersion` is `1.13.0` because the settings tab uses the declarative settings API.

User-facing usage is in `README.md`. This file is the behavior contract for code changes.

## Repository

This folder is the git root. `origin` is `https://github.com/jesse-cape/taskmaster-plugin` and the default branch is `master`. The remote `sample` is `https://github.com/obsidianmd/obsidian-sample-plugin`. It is the template this plugin started from, not this project's history.

The plugin is unpublished. `versions.json` already maps `0.1.0` to `1.13.0`. `.github/workflows/release.yml` opens a draft release. A catalog release is a non-draft tag of the exact version, with no leading `v`, and separate attachments of `manifest.json`, `main.js`, and `styles.css`, then a pull request to `obsidianmd/obsidian-releases`. Do not tag, release, or open that pull request unless asked.

## Current requirements

```markdown
/todo sort:none
- [ ] Buy milk
  - pack a bag
  - /desc oat and whole
  - /channel groceries
  - /due tomorrow
  - /order 1
- [ ] 
```

### Todo list

A todo list line is optional indent plus `/todo`, optionally followed by command values such as `sort:none` or `sort:due`. Matching is case-insensitive, and `/todos` is not a list. The list holds every following task whose indent is at least the `/todo` line's indent, including blank lines between those tasks. A non-task line, a fence, or another `/todo` line ends it. Tasks outside a list are ordinary markdown: every key below is left to Obsidian.

The editor draws one rounded rectangle around the header and the lines inside the list. The header line draws a data tag, `TODO`, in place of `/todo`, and a commands bar after it. The saved command text, such as `sort:due`, is replaced by that bar.

### Commands bar

The bar is a row of commands. A command is either a dropdown or a toggle. Only dropdowns are in use so far. The menu is custom, not a native select, so choosing the option that is already selected still applies it. Choosing a command rewrites the list. The choice is stored on the `/todo` line.

**SORT BY** is a dropdown.

| Option | Order |
| --- | --- |
| NONE | Order number, smallest first. This is the default shown before a choice is stored. Until the user picks an option, the written order stays as it is. |
| DUE | Due date, oldest first. A task with no due date comes after the dated tasks. The same due date uses the order number, smallest first. |

A blank line between tasks stays with the task above it when the list is reordered.

**FOLD** is a dropdown. Until a choice is stored, the bar shows **NONE** and each task keeps its own collapsed state. **EXPAND** and **COLLAPSE** are stored as `fold:expand` or `fold:collapse`. **NONE** removes that token.

| Option | Result |
| --- | --- |
| NONE | Leave every task as it is. This is the default, and the value after a manual fold. |
| EXPAND | Show the nested lines of every top-level task. |
| COLLAPSE | Hide the nested lines of every top-level task that has any. The task line stays. A nested checkbox and its own notes hide with that task. |

Each collapsed task stores one nested `- /collapsed` line. That line is not a data tag. A triangle on the task line, or the editor's fold arrow, opens or closes that task. Doing so sets **FOLD** back to **NONE**. A task whose only nested line is `/order` has no triangle and is left unchanged by **COLLAPSE**. A leftover `/created` line counts the same way.

A blank line between tasks stays visible. A nested `/todo` list follows its own FOLD choice. The hidden lines use the same collapse as a due-date source line, and the list border closes on the last visible line.

The `/collapsed` marker and Obsidian's own fold are separate. The marker hides nested lines with `.taskmaster-due-collapsed`. The editor fold is CodeMirror state and is not saved in the note, so a note that looks open on disk can still be folded in the editor. **EXPAND** removes the markers and unfolds every fold inside each top-level task, including a fold that starts on the first nested line rather than on the task line. **COLLAPSE** inserts the markers and folds those tasks in the editor. Choosing **EXPAND** or **COLLAPSE** again, when that value is already stored and the note text does not change, still applies the editor folds. Unfolding uses the exact folded range. A click on the fold gutter is a manual fold: it writes or removes `/collapsed` and sets **FOLD** back to **NONE**.

Do not restore a header-only `expand:none` or `expand:all` hider. A leftover `expand:` token on the header is preserved and ignored. `src/editor/fold-sync.ts` is the only place that reads and writes those editor folds. It dispatches outside the view-plugin update, and it marks its own transactions so they are not read back as a manual fold.

### Order

Every task in a list has a numeric order. The source is a nested `/order` line whose text is an integer, `/order 1`. That line collapses until the cursor or selection touches it. It is not a data tag. An `/order` line under a nested checkbox belongs to that checkbox, and it is not the parent task's order.

Enter that creates a task also inserts `/order` with the next integer after the highest order in that list, or `1` when no task has one, and leaves the cursor on the new task. Enter at the end of a task whose only nested line is `/order` stays with Obsidian. Tab and Shift+Tab still move that line with the task. Backspace in the `/order` marker deletes the line and does not append the number.

A task that has no order receives one when a sort runs. The new numbers keep those tasks in their current order relative to each other and to tasks that already have a number. When no unused integer fits before the next number, the new task shares that number, and the task that was already higher in the list stays higher. When **SORT BY** is already **NONE** or **DUE**, Enter that creates a task sorts the list again. The new task's order is the highest, so **NONE** places it last.

A nested `/todo` line ends the task block above it and starts its own list. It is not sorted into the list above it.

**Enter** at the end of a `/todo` line whose list has no tasks yet inserts `{header indent}- [ ] ` and an `/order 1` line under it, with the cursor at the end of the task. The end of the header includes the cursor sitting on the `/todo` word while the commands bar hides the saved values. Enter in the middle of `/todo`, or on a `/todo` line that already has tasks, is left to Obsidian.

A leftover `/created` line is not an order. It stays hidden until the cursor touches it, and sorting or dragging the list deletes it.

### Drag

A grip on each top-level task line drags that task. The nested lines move with it, and a blank line under the task stays with it. The drop stays inside the same list. The top half of a task line inserts the dragged task before it. The bottom half, or any nested line, inserts it after that task. The header inserts it before the first task. Dropping a task on its current place does nothing.

After a move, every top-level task in that list is numbered `/order 1`, `/order 2`, `/order 3`, and so on from the top. **SORT BY** is stored as **NONE**. Other header commands stay. A nested checkbox is not its own drag target.

### Task line

A task line matches:

- optional indent
- marker `-`, `*`, `+`, or a number with `.` or `)` (`1.`, `2)`)
- a checkbox `[ ]`, `[x]`, or `[X]`
- optional title text

### Nested block

Every following non-blank line that is indented deeper than the task belongs to that task. Column width matters (`tabSize` expands tabs). A blank line or a line at the same or shallower indent ends the block. A nested checkbox is its own task: keys on that line use the nested task, not the parent.

A nested bullet (`-`, `*`, or `+`, and not itself a checkbox) may start with a slash command. The command word is the whole word after `/`. Matching is case-insensitive. Longer names win over shorter ones, so `/desc` is not read as `/d`.

| Command | Also | Associates the bullet as |
| --- | --- | --- |
| `/desc` | `/d` | Description. Text after the command is the detail (`/desc oat`, `/d: oat`). |
| `/channel` | `/c` | Channel. Text after the command is the channel name. |
| `/due` | `/date` | Due date. Text after the command is the date (`/due tomorrow`, `/date 1/6/26`). |
| `/order` | | Order. Text after the command is an integer. Enter and a drag write this; it is not typed by hand. |
| `/created` | | Leftover created time. It is hidden, it is not an order, and a sort or a drag deletes it. |
| `/collapsed` | | Collapse marker. **FOLD** and the task triangle write this. It has no detail text. |

`/describe`, `/done`, `/dates`, `/duel`, `/create`, `/ordered`, and `/collapse` are ordinary notes, not commands. A bullet at the same indent as the task is not nested under it. Several description or channel lines are allowed. The channel is only the markdown line; there is no channel list or picker yet.

The first `/due` or `/date` line in the block whose text is entirely one date is the task's due date. A later due line is left as written. A body that is not a date stays visible and is not the due date. A nested checkbox owns the due line under it, not the parent task.

Plain nested bullets are notes. They still travel with the task for Enter and indent, because they sit in the block.

### Data tags

In the editor, a description, channel, or `/todo` line draws a data tag in place of the slash command. The tag text is `DESC` for either description alias, `CHAN` for either channel alias, and `TODO` for the list header. The replacement covers the slash and command word. On a description or channel line it also covers a following colon and one trailing space or tab, and the detail text stays visible. The tag is a rounded rectangle.

While the cursor or selection touches that line, remove the tag and show the slash command again.

Default colors. DESC and CHAN are overridable in **Settings → Taskmaster**. TODO is fixed.

| Tag | Background | Text |
| --- | --- | --- |
| DESC | `#4A5968` faded grey-blue | `#D4EBFF` light blue |
| CHAN | `#6B5648` faded grey-orange | `#FFD2AE` light orange |
| TODO | `#E4E7ED` light grey | `#3E4654` dark grey |

Settings keys are `descBackground`, `descText`, `chanBackground`, and `chanText`. Each value is a `#RRGGBB` color. Apply them as CSS variables on the window document so open editors update immediately. Clear those variables on unload.

### Due date

The rendered date is right-aligned on the task line. It replaces the `/due` or `/date` line: that line is collapsed to nothing until the cursor or selection touches it, and then the slash command is shown again. Clicking the rendered date moves the cursor to the end of the source line. A due date outside a `/todo` list is not rendered.

The chip text is a zero-padded `MM/DD/YYYY` or `DD/MM/YYYY` with a four-digit year, not the text the user typed. **Settings → Taskmaster** has a **Date format** dropdown. The key is `dateFormat`, and the values are `mdy` (default, `MM/DD/YYYY`) and `dmy` (`DD/MM/YYYY`). The same order parses numeric dates and formats the chip. Changing it updates open editors. `12/24/2026` is 24 December in both orders, because 24 is not a month.

Parsing uses `chrono-node`, which is bundled. The whole trimmed body must be the date, so `tomorrow please` does not count. A month and year with no day, such as `April 2026`, is the 1st of that month. `this Friday` is the Friday of the current week, including today when today is Friday. `next Monday` is the Monday of the following week when today is Monday, and the coming Monday otherwise. Compare calendar days in the local timezone: future is muted light green (`#D5E8D4` / `#2F4F38`), today is muted light yellow (`#F6E7B4` / `#5C4A1F`), and past is muted light red (`#F3D0CE` / `#6B3330`). Those colors are fixed.

Fenced code blocks are not tasks. The editor keymap also skips read-only editors, IME composition, an open autocomplete menu, a non-empty selection, multiple cursors, and syntax nodes for fenced code, indented code, inline code, and frontmatter. When Vim state is exposed and insert mode is off, keys are left to Vim.

### Editing

Return control to Obsidian (`null` from the pure editors) whenever a case below does not match. These keys apply only inside a `/todo` list. Do not replace Obsidian's normal list continuation for a task that has no nested lines.

| Input | When | Result |
| --- | --- | --- |
| Shift+Enter | On a task, or on any line in its block | Insert a plain bullet `- ` after the current line's subtree. On the task line, indent it one editor indent level deeper. On a nested bullet, use that bullet's indent. Cursor goes after the marker so the user can type `/desc` or ordinary text. |
| Enter | On any nested line in the block | Insert the next task after the whole block, at the owning task's indent. Same marker. Checkbox unchecked, with a trailing space. An `/order` line follows it. Cursor at the end of the new task line. Numbered markers increment by one (`1.` becomes `2.`). Later items are not renumbered. |
| Enter | At the end of a non-empty task that has nested lines other than `/order`, `/created`, or `/collapsed` | Same as Enter on a nested line. Do not insert the new task between the title and its notes. |
| Enter | Middle of the task title, empty task title, a task with no nested lines, or a task whose only nested lines are `/order`, `/created`, or `/collapsed` | Leave it to Obsidian. |
| Tab / Shift+Tab | The task has nested lines and the cursor is anywhere in the block | Indent or outdent the task and every nested line by one editor indent unit. Shift+Tab on a task already at column 0 does nothing and must not outdent the nested lines alone. |
| Tab / Shift+Tab | Task has no nested lines | Leave it to Obsidian. |
| Backspace | Cursor is in a slash-command marker (at or before the command text) and that line has no deeper children | Delete that line. For a description, append its detail text to the task title. For a channel, a due date, an order, a created time, or a collapse marker, do not append the text. Deleting a collapse marker clears a bulk **FOLD** choice. Cursor ends on the task line. |
| Backspace | Inside the command text, on a plain note, or the command line has deeper children | Leave it to Obsidian. |
| Mod+Enter | On any nested line | Toggle the task checkbox between `[ ]` and `[x]`. Cursor stays put. |
| Mod+Enter | On the task line | Leave it to Obsidian. |

Command id `add-description`, name **Add description**. It inserts `{task indent}{indent unit}- /desc ` after the block, or moves the cursor to the end of the first description line. The id is stable.

Command words are fixed. The settings tab changes data-tag colors and the due-date format.

New tasks copy the owning task's indent and marker. They do not copy a nested bullet's indent.

## Source map

Editor behavior is pure and tested without Obsidian. CodeMirror only reads the view, calls those functions, and applies the result.

```
src/main.ts                 lifecycle, keymap, commands, settings
src/settings.ts             data-tag colors, the date format, and the settings tab
src/commands.ts             add-description
src/editor/task-block.ts    parse a task, nested lines, slash commands, and the replaced term
src/editor/todo-list.ts     the /todo container and the task blocks it owns
src/editor/todo-border.ts   rounded rectangle around a todo list
src/editor/visible-lines.ts lines from the start of the note through the viewport
src/editor/actions.ts       Enter, Shift+Enter, Tab, Backspace, toggle
src/editor/text.ts          indent width and line splices
src/editor/editing.ts       apply a pure edit to an Obsidian editor or CodeMirror
src/editor/data-tag.ts      DESC, CHAN, and TODO widgets
src/editor/date-order.ts    the saved month-first or day-first order
src/editor/date-order-field.ts  that order inside an open editor
src/editor/due-date.ts      parse, format, and place a due date
src/editor/due-decorations.ts  the right-aligned date and the collapsed source line
src/editor/order.ts         the order number, and removal of a leftover created time
src/editor/list-commands.ts dropdown and toggle commands on a list
src/editor/sort-list.ts     reorder a list by order number or due date
src/editor/drag-list.ts     move one task and renumber the list
src/editor/drag-decorations.ts  the grip and the insertion line
src/editor/fold.ts          collapse a task, and apply FOLD to a list
src/editor/fold-decorations.ts  the triangle that folds one task
src/editor/fold-sync.ts     keep the editor fold arrows in step with FOLD
src/editor/commands-bar.ts  the commands bar on the /todo header
src/editor/extension.ts     keymap, data tags, due date, fold, drag, commands bar, and the list border
tests/actions.test.ts       behavior contract; run with npm test
```

`styles.css` paints `.taskmaster-data-tag-description` and `.taskmaster-data-tag-channel` from the CSS variables in `settings.ts`. The tag is the only colored part of its line. `.taskmaster-todo-list` draws the list border on `.cm-line`. `.taskmaster-due-date` paints the due-date chip, and `.taskmaster-due-collapsed` hides a due source line, an order line, a leftover created line, or the nested lines of a collapsed task. When a hidden line is the last line of the list, the bottom border moves to the last visible line. `.taskmaster-commands` paints the commands bar. `.taskmaster-fold` paints the triangle on a task line. `.taskmaster-drag` paints the grip. `.taskmaster-drop-before` and `.taskmaster-drop-after` paint the insertion line.

When a key is handled, the CodeMirror selection is a position in the document after the change. Keep `changedLines` and the cursor offset in sync; `tests/actions.test.ts` checks that the splice reproduces the new lines.

## Out of scope until a new requirement says otherwise

- Renaming the following numbered tasks after Enter
- A channel directory, picker, or validation of channel names
- Recognizing the old plain-text `Description` label. Only slash commands associate a line.
- Priorities, filters, or a task query view
- Network calls, telemetry, or syncing vault text anywhere

## Tooling

- Node.js 18 or newer. Package manager is npm. Bundler is esbuild (`esbuild.config.mjs`).
- `npm install`
- `npm run dev` watches and rebuilds `main.js`.
- `npm run build` typechecks and writes a production `main.js`.
- `npm test` runs the editor behavior tests.
- `npm run lint` uses `eslint-plugin-obsidianmd`. A GitHub Action lints pushes and pull requests.

CodeMirror packages are devDependencies and externalized. Do not bundle `obsidian` or `@codemirror/*` into `main.js`. `chrono-node` is a dependency and is bundled; do not add it to the esbuild external list.

Do not commit `node_modules/`, `main.js`, or sourcemaps. Release artifacts that must sit in the plugin folder are `main.js`, `manifest.json`, and `styles.css`.

This checkout already lives at `<vault>/.obsidian/plugins/taskmaster-plugin`. Rebuild, reload Obsidian, and enable **Taskmaster** under **Settings → Community plugins**.

## Manifest, commands, and settings

- `manifest.json` needs `id`, `name`, `version` (`x.y.z`), `minAppVersion`, `description`, and `isDesktopOnly`.
- Keep `minAppVersion` accurate. It is `1.13.0`.
- The settings tab is declarative (`getSettingDefinitions`). Color changes persist with `saveData` and update the data-tag CSS variables. The date format persists the same way and is pushed into open editors.
- On release, bump `manifest.json` and add the same version to `versions.json` mapped to the minimum app version. Tag the GitHub release with the exact version and no leading `v`. Attach `manifest.json`, `main.js`, and `styles.css` separately.
- Add commands with `this.addCommand`. Do not rename a released command id.
- Keep `main.ts` to lifecycle only. Put feature logic in the modules above.
- Sentence case for settings and command names. In docs, **bold** means a literal UI label, and arrows mean navigation: **Settings → Community plugins**.

## Safety

- Local and offline only. No network, telemetry, remote code, or auto-update.
- Read and write only the note the user is editing. Do not access files outside the vault.
- Register cleanup with `this.register*` helpers. The keymap is registered with `registerEditorExtension`, which Obsidian removes on unload.
- `isDesktopOnly` is `false`. Do not add Node or Electron APIs.

## Checks before finishing an editor change

- `npm test` covers the behavior table above. Extend `tests/actions.test.ts` when the contract changes.
- `npm run lint` and `npm run build`.
- A key handler that does not match the table must return false so Obsidian still handles normal lists.
