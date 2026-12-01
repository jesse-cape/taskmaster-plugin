# Taskmaster

Tasks for this plugin live in a todo list. Type `/todo` on its own line and press **Enter** to open the list and insert the first task. The editor draws a rounded rectangle around the list so the tasks inside it stay visually together.

```markdown
/todo
- [ ] Buy milk
  - pack a bag
  - /desc oat and whole
  - /channel groceries
  - /due tomorrow
- [ ] 
```

The top of the list has a commands bar. **SORT BY** is a dropdown. **NONE** orders tasks by their order number, smallest first. **DUE** orders them by due date, oldest first, and tasks without a due date follow. Tasks with the same due date use the order number. The list keeps its written order until you pick one. Each task has an order number, and that line stays hidden until you put the cursor on it. Drag the grip in front of a task to move it. The list's order numbers are then rewritten from the top as 1, 2, 3, and so on, and **SORT BY** changes to **NONE**.

**FOLD** is the other dropdown. **NONE** is the default: each task stays as you left it. **EXPAND** opens every task in the list, including a task the editor had folded on its own. **COLLAPSE** closes every task that has nested lines. A triangle on a task, or the fold arrow beside it, opens or closes that task alone, and **FOLD** returns to **NONE**. Choosing **EXPAND** or **COLLAPSE** again applies that choice even when it is already selected. The order line and the due-date source line stay hidden until the cursor is on them.

**Shift+Enter** on a task, or on a list item under it, inserts a plain bullet nested under that task. Type a command at the start of the bullet:

- `/desc` or `/d` sets the description. Text after the command is the detail: `/desc oat and whole`.
- `/channel` or `/c` sets the channel: `/channel groceries`.
- `/due` or `/date` sets the due date: `/due tomorrow`, `/date 1/6/26`, `/due April 2026`.

You can add as many nested bullets as you want. Slash commands are what associate a line with the task. Plain bullets stay notes, and **Enter** still starts the next task after all of them.

## Due date

The due date is drawn on the right of the task line. The `/due` or `/date` line stays in the note, and it is hidden until you move the cursor onto it or click the date. The first date under the task is the one that is shown. Text that is not a date stays visible.

**Settings → Taskmaster → Date format** switches numeric dates and the rendered date between **MM/DD/YYYY** and **DD/MM/YYYY**. A month and year with no day, such as `April 2026`, is the 1st. `this Friday` is the Friday of this week. `next Monday` is the coming Monday, or a week later when today is already Monday.

The date background is muted light green when the date is in the future, muted light yellow when it is today, and muted light red when it is in the past.

## Data tags

A `/todo`, description, or channel line shows a data tag in place of the slash command. The tag reads **TODO**, **DESC**, or **CHAN**, on a rounded background. Move the cursor onto that line and the slash command comes back so you can edit it.

**TODO** uses a light grey background and dark grey text. **DESC** uses a faded grey-blue background and light blue text. **CHAN** uses a faded grey-orange background and light orange text. Change the DESC and CHAN colors under **Settings → Taskmaster**.

**Enter** on the task, or on any line nested under it, inserts the next task at that task's indentation, after the nested lines. Enter in the middle of a task title still splits the title. A task outside a `/todo` list is left to Obsidian.

**Tab** and **Shift+Tab** move the task and its nested lines together. **Cmd/Ctrl+Enter** on a nested line toggles the task checkbox. The command **Add description** inserts a `/desc` bullet.

## Development

- Node.js 18 or newer
- `npm install`
- `npm run dev` to compile while you edit
- `npm test` to run the editor behavior tests
- `npm run build` for a production `main.js`

Reload Obsidian after a build and enable **Taskmaster** in **Settings → Community plugins**. The plugin folder name and the manifest id are both `taskmaster-plugin`.
