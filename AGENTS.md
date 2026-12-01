# Taskmaster

Obsidian community plugin. A `/todo` line opens a todo list. The tasks in that list can hold any number of nested list items. A slash command on a nested bullet associates that line with the task above it.

Manifest id is `taskmaster-plugin`. Do not change it. Version is `0.1.0` and has not been published to the community catalog. `minAppVersion` is `1.13.0` because the settings tab uses the declarative settings API.

User-facing usage is in `README.md`. This file is the behavior contract for code changes.

## Current requirements

```markdown
/todo
- [ ] Buy milk
  - pack a bag
  - /desc oat and whole
  - /channel groceries
- [ ] 
```

### Todo list

A todo list line is optional indent plus `/todo` and nothing else. Matching is case-insensitive, and `/todos` is not a list. The list holds every following task whose indent is at least the `/todo` line's indent, including blank lines between those tasks. A non-task line, a fence, or another `/todo` line ends it. Tasks outside a list are ordinary markdown: every key below is left to Obsidian.

The editor draws one rounded rectangle around the header and the lines inside the list. The `/todo` text stays visible. That header is where sorting controls will go. Do not add them until a task has sort fields, and do not invent those fields.

A nested `/todo` line ends the task block above it and starts its own list.

**Enter** at the end of a `/todo` line whose list has no tasks yet inserts `{header indent}- [ ] ` on the next line, with the cursor at the end. Enter in the middle of `/todo`, or on a `/todo` line that already has tasks, is left to Obsidian.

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

`/describe` and `/done` are ordinary notes, not commands. A bullet at the same indent as the task is not nested under it. Several description or channel lines are allowed. The channel is only the markdown line; there is no channel list or picker yet.

Plain nested bullets are notes. They still travel with the task for Enter and indent, because they sit in the block.

### Data tags

In the editor, a description or channel line draws a data tag in place of the slash command. The tag text is `DESC` for either description alias and `CHAN` for either channel alias. The replacement covers the slash and command word, a following colon, and one trailing space or tab. The detail text stays visible. The tag is a rounded rectangle.

While the cursor or selection touches that line, remove the tag and show the slash command again.

Default colors, overridable in **Settings → Taskmaster**:

| Tag | Background | Text |
| --- | --- | --- |
| DESC | `#4A5968` faded grey-blue | `#D4EBFF` light blue |
| CHAN | `#6B5648` faded grey-orange | `#FFD2AE` light orange |

Settings keys are `descBackground`, `descText`, `chanBackground`, and `chanText`. Each value is a `#RRGGBB` color. Apply them as CSS variables on the window document so open editors update immediately. Clear those variables on unload.

Fenced code blocks are not tasks. The editor keymap also skips read-only editors, IME composition, an open autocomplete menu, a non-empty selection, multiple cursors, and syntax nodes for fenced code, indented code, inline code, and frontmatter. When Vim state is exposed and insert mode is off, keys are left to Vim.

### Editing

Return control to Obsidian (`null` from the pure editors) whenever a case below does not match. These keys apply only inside a `/todo` list. Do not replace Obsidian's normal list continuation for a task that has no nested lines.

| Input | When | Result |
| --- | --- | --- |
| Shift+Enter | On a task, or on any line in its block | Insert a plain bullet `- ` after the current line's subtree. On the task line, indent it one editor indent level deeper. On a nested bullet, use that bullet's indent. Cursor goes after the marker so the user can type `/desc` or ordinary text. |
| Enter | On any nested line in the block | Insert the next task after the whole block, at the owning task's indent. Same marker. Checkbox unchecked, with a trailing space. Cursor at the end of the new line. Numbered markers increment by one (`1.` becomes `2.`). Later items are not renumbered. |
| Enter | At the end of a non-empty task that has nested lines | Same as Enter on a nested line. Do not insert the new task between the title and its notes. |
| Enter | Middle of the task title, empty task title, or a task with no nested lines | Leave it to Obsidian. |
| Tab / Shift+Tab | The task has nested lines and the cursor is anywhere in the block | Indent or outdent the task and every nested line by one editor indent unit. Shift+Tab on a task already at column 0 does nothing and must not outdent the nested lines alone. |
| Tab / Shift+Tab | Task has no nested lines | Leave it to Obsidian. |
| Backspace | Cursor is in a slash-command marker (at or before the command text) and that line has no deeper children | Delete that line. For a description, append its detail text to the task title. For a channel, do not append the channel name. Cursor ends on the task line. |
| Backspace | Inside the command text, on a plain note, or the command line has deeper children | Leave it to Obsidian. |
| Mod+Enter | On any nested line | Toggle the task checkbox between `[ ]` and `[x]`. Cursor stays put. |
| Mod+Enter | On the task line | Leave it to Obsidian. |

Command id `add-description`, name **Add description**. It inserts `{task indent}{indent unit}- /desc ` after the block, or moves the cursor to the end of the first description line. The id is stable.

Command words are fixed. The settings tab changes data-tag colors only.

New tasks copy the owning task's indent and marker. They do not copy a nested bullet's indent.

## Source map

Editor behavior is pure and tested without Obsidian. CodeMirror only reads the view, calls those functions, and applies the result.

```
src/main.ts                 lifecycle, keymap, commands, settings
src/settings.ts             data-tag colors and the settings tab
src/commands.ts             add-description
src/editor/task-block.ts    parse a task, nested lines, slash commands, and the replaced term
src/editor/todo-list.ts     the /todo container and the task blocks it owns
src/editor/todo-border.ts   rounded rectangle around a todo list
src/editor/visible-lines.ts lines from the start of the note through the viewport
src/editor/actions.ts       Enter, Shift+Enter, Tab, Backspace, toggle
src/editor/text.ts          indent width and line splices
src/editor/editing.ts       apply a pure edit to an Obsidian editor or CodeMirror
src/editor/data-tag.ts      DESC and CHAN widgets
src/editor/extension.ts     keymap, data-tag decorations, and the list border
tests/actions.test.ts       behavior contract; run with npm test
```

`styles.css` paints `.taskmaster-data-tag-description` and `.taskmaster-data-tag-channel` from the CSS variables in `settings.ts`. The tag is the only colored part of its line. `.taskmaster-todo-list` draws the list border on `.cm-line`.

When a key is handled, the CodeMirror selection is a position in the document after the change. Keep `changedLines` and the cursor offset in sync; `tests/actions.test.ts` checks that the splice reproduces the new lines.

## Out of scope until a new requirement says otherwise

- Renaming the following numbered tasks after Enter
- A channel directory, picker, or validation of channel names
- Recognizing the old plain-text `Description` label. Only slash commands associate a line.
- Sorting a `/todo` list, or any sort field on a task. The header is reserved for that control.
- Dates, priorities, filters, or a task query view
- Network calls, telemetry, or syncing vault text anywhere

## Tooling

- Node.js 18 or newer. Package manager is npm. Bundler is esbuild (`esbuild.config.mjs`).
- `npm install`
- `npm run dev` watches and rebuilds `main.js`.
- `npm run build` typechecks and writes a production `main.js`.
- `npm test` runs the editor behavior tests.
- `npm run lint` uses `eslint-plugin-obsidianmd`. A GitHub Action lints pushes and pull requests.

CodeMirror packages are devDependencies and externalized. Do not bundle `obsidian` or `@codemirror/*` into `main.js`.

Do not commit `node_modules/`, `main.js`, or sourcemaps. Release artifacts that must sit in the plugin folder are `main.js`, `manifest.json`, and `styles.css`.

This checkout already lives at `<vault>/.obsidian/plugins/taskmaster-plugin`. Rebuild, reload Obsidian, and enable **Taskmaster** under **Settings → Community plugins**.

## Manifest, commands, and settings

- `manifest.json` needs `id`, `name`, `version` (`x.y.z`), `minAppVersion`, `description`, and `isDesktopOnly`.
- Keep `minAppVersion` accurate. It is `1.13.0`.
- The settings tab is declarative (`getSettingDefinitions`). Color changes persist with `saveData` and update the data-tag CSS variables.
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
