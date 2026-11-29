# Taskmaster

Markdown task lists where a description bullet stays part of the task above it.

```markdown
- [ ] Buy milk
  - Description: oat and whole
- [ ] 
```

The description is the next line when it is a bullet, indented under the task, and its text is **Description** or starts with `Description:` / `Description` followed by the details. Change that word in **Settings → Taskmaster**.

While the cursor is on that description, list editing still acts on the task:

- **Enter** inserts the next task at the same indentation as the task, after the description.
- **Tab** and **Shift+Tab** indent or outdent the task and its description together.
- **Backspace** at the description marker joins the line back into the task.
- **Cmd/Ctrl+Enter** toggles the task checkbox.

**Shift+Enter** on a task inserts the description bullet. The command **Add description** does the same thing.

Enter at the end of a task that already has a description also jumps past that description and starts the next task, so the two lines are not split apart.

## Development

- Node.js 18 or newer
- `npm install`
- `npm run dev` to compile while you edit
- `npm test` to run the editor behavior tests
- `npm run build` for a production `main.js`

Reload Obsidian after a build and enable **Taskmaster** in **Settings → Community plugins**. The plugin folder name and the manifest id are both `taskmaster-plugin`.
