# Taskmaster

Obsidian community plugin. Markdown task lists where the description bullet under a task stays part of that task.

Manifest id is `taskmaster-plugin`. Do not change it. Version is `0.1.0` and has not been published to the community catalog.

User-facing usage is in `README.md`. This file is the behavior contract for code changes.

## Current requirements

A task item is a markdown task line plus, optionally, the description line directly under it.

```markdown
- [ ] Buy milk
  - Description: oat and whole
- [ ] 
```

### Task line

A task line matches:

- optional indent
- marker `-`, `*`, `+`, or a number with `.` or `)` (`1.`, `2)`)
- a checkbox `[ ]`, `[x]`, or `[X]`
- optional title text

### Description line

The description is part of the task only when all of these are true:

- It is the immediate next line. A blank line breaks the attachment.
- It is a bullet (`-`, `*`, or `+`), not another checkbox.
- Its indent is strictly deeper than the task, compared by column width (`tabSize` expands tabs).
- Its text is exactly the description label, or the label followed by `:`, a space, or a tab, then optional detail text. `Descriptional` does not match. The default label is `Description`.

Lines after the description that are non-blank and still indented deeper than the task belong to the same block. Enter and indent operate on that whole block so nested lines are not left behind.

Fenced code blocks are not tasks. The editor keymap also skips read-only editors, IME composition, an open autocomplete menu, a non-empty selection, multiple cursors, and syntax nodes for fenced code, indented code, inline code, and frontmatter. When Vim state is exposed and insert mode is off, keys are left to Vim.

### Editing

Return control to Obsidian (`null` from the pure editors) whenever a case below does not match. Do not replace Obsidian's normal list continuation for a task that has no description.

| Input | When | Result |
| --- | --- | --- |
| Enter | On the description line | Insert the next task after the block, at the task indent. Same marker. Checkbox unchecked, with a trailing space. Cursor at the end of the new line. Numbered markers increment by one (`1.` becomes `2.`). Later items are not renumbered. |
| Enter | At the end of a non-empty task that already has a description | Same as Enter on the description. Do not insert a line between the task and its description. |
| Enter | Middle of the task title, empty task title, or a task with no description | Leave it to Obsidian. |
| Shift+Enter | On a task line | Insert `{task indent}{indent unit}- {label}` under the task and place the cursor at the end. If a description already exists, move the cursor to the end of it. |
| Shift+Enter | On the description line | Leave it to Obsidian. |
| Tab / Shift+Tab | Cursor on the task line or its description, and a description exists | Indent or outdent the task, the description, and deeper block lines by one editor indent unit. Shift+Tab on a task already at column 0 does nothing and must not outdent the description alone. |
| Tab / Shift+Tab | Task has no description | Leave it to Obsidian. |
| Backspace | Cursor is in the description marker (at or before the label) and the block has no deeper lines | Delete the description line. If it has detail text, append that text to the task title. Cursor ends on the task line. |
| Backspace | Inside the description text, or the block has deeper lines | Leave it to Obsidian. |
| Mod+Enter | On the description | Toggle the task checkbox between `[ ]` and `[x]`. Cursor stays put. |
| Mod+Enter | On the task line | Leave it to Obsidian. |

Command id `add-description`, name **Add description**. It inserts a description under the current task, or moves the cursor to the existing one. The id is stable.

Setting `descriptionLabel` (default `Description`) is the label above. Blank or multi-line values fall back to the default at edit time. Settings live in plugin data via `loadData` / `saveData`.

New tasks copy the previous task's indent and marker. They do not copy the description bullet's indent.

## Source map

Editor behavior is pure and tested without Obsidian. CodeMirror only reads the view, calls those functions, and applies the result.

```
src/main.ts                 lifecycle, settings, keymap, commands
src/settings.ts             descriptionLabel and the settings tab
src/commands.ts             add-description
src/editor/task-block.ts    parse a task, its description, and the block end
src/editor/actions.ts       Enter, Shift+Enter, Tab, Backspace, toggle
src/editor/text.ts          indent width and line splices
src/editor/editing.ts       apply a pure edit to an Obsidian editor or CodeMirror
src/editor/extension.ts     keymap and description-line decoration
tests/actions.test.ts       behavior contract; run with npm test
```

`styles.css` only mutes lines with the class `taskmaster-description`.

When a key is handled, the CodeMirror selection is a position in the document after the change. Keep `changedLines` and the cursor offset in sync; `tests/actions.test.ts` checks that the splice reproduces the new lines.

## Out of scope until a new requirement says otherwise

- Renaming the following numbered tasks after Enter
- More than one description line on a task
- A description bullet at the same indent as the task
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
- Keep `minAppVersion` accurate. The settings search API used in `getSettingDefinitions` is 1.13.0; `display()` remains so older 1.4+ installs still render the tab. `minAppVersion` is `1.4.0`.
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
