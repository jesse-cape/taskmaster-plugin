# Taskmaster

Markdown tasks can hold nested list items. A slash command on one of those items ties it to the task above.

```markdown
- [ ] Buy milk
  - pack a bag
  - /desc oat and whole
  - /channel groceries
- [ ] 
```

**Shift+Enter** on a task, or on a list item under it, inserts a plain bullet nested under that task. Type a command at the start of the bullet:

- `/desc` or `/d` sets the description. Text after the command is the detail: `/desc oat and whole`.
- `/channel` or `/c` sets the channel: `/channel groceries`.

You can add as many nested bullets as you want. Slash commands are what associate a line with the task. Plain bullets stay notes, and **Enter** still starts the next task after all of them.

## Data tags

A description or channel line shows a data tag in place of the slash command. The tag reads **DESC** or **CHAN**, on a rounded background, and the rest of the line stays as written. Move the cursor onto that line and the slash command comes back so you can edit it.

**DESC** uses a faded grey-blue background and light blue text. **CHAN** uses a faded grey-orange background and light orange text. Change either color under **Settings → Taskmaster**.

**Enter** on the task, or on any line nested under it, inserts the next task at that task's indentation, after the nested lines. Enter in the middle of a task title still splits the title.

**Tab** and **Shift+Tab** move the task and its nested lines together. **Cmd/Ctrl+Enter** on a nested line toggles the task checkbox. The command **Add description** inserts a `/desc` bullet.

## Development

- Node.js 18 or newer
- `npm install`
- `npm run dev` to compile while you edit
- `npm test` to run the editor behavior tests
- `npm run build` for a production `main.js`

Reload Obsidian after a build and enable **Taskmaster** in **Settings → Community plugins**. The plugin folder name and the manifest id are both `taskmaster-plugin`.
