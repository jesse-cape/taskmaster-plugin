import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	tryAddDescription,
	tryBackspace,
	tryEnter,
	tryIndent,
	tryShiftEnter,
	tryToggleCheckbox,
	type EditorContext,
} from '../src/editor/actions';
import {
	commandTermAt,
	DATA_TAG_LABEL,
	parseSlashCommand,
	taskBlockAt,
} from '../src/editor/task-block';
import { todoListAt } from '../src/editor/todo-list';
import {
	changedLines,
	cursorOffset,
	offsetToCursor,
	type Cursor,
	type DocumentState,
} from '../src/editor/text';

const TAB: EditorContext = { indentUnit: '\t', tabSize: 4 };
const SPACES: EditorContext = { indentUnit: '  ', tabSize: 2 };

function run(
	edit: (state: DocumentState, ctx: EditorContext) => DocumentState | null,
	lines: string[],
	cursor: Cursor,
	ctx: EditorContext = TAB,
): DocumentState | null {
	const result = edit({ lines, cursor }, ctx);
	if (!result) return null;

	const splice = changedLines(lines, result.lines);
	if (splice) {
		const text = lines.join('\n');
		const next = text.slice(0, splice.from) + splice.insert + text.slice(splice.to);
		assert.equal(next, result.lines.join('\n'));
		assert.equal(cursorOffset(lines, offsetToCursor(lines, splice.from)), splice.from);
		assert.equal(cursorOffset(lines, offsetToCursor(lines, splice.to)), splice.to);
	} else {
		assert.deepEqual(result.lines, lines);
	}

	const cursorLine = result.lines[result.cursor.line] ?? '';
	assert.ok(result.cursor.ch >= 0 && result.cursor.ch <= cursorLine.length);
	return result;
}

test('shift-enter inserts a generic nested bullet', () => {
	const inserted = run(tryShiftEnter, ['/todo', '- [ ] Buy milk'], { line: 1, ch: 14 }, SPACES);
	assert.deepEqual(inserted?.lines, ['/todo', '- [ ] Buy milk', '  - ']);
	assert.deepEqual(inserted?.cursor, { line: 2, ch: '  - '.length });
});

test('shift-enter on a nested bullet adds another sibling bullet', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- pack a bag'];
	const result = run(tryShiftEnter, lines, { line: 2, ch: lines[2]?.length ?? 0 });
	assert.deepEqual(result?.lines, ['/todo', '- [ ] Buy milk', '\t- pack a bag', '\t- ']);
	assert.equal(result?.cursor.line, 3);
});

test('enter on a nested bullet starts the next task after the whole block', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- pack a bag', '\t- /desc oat and whole'];
	const result = run(tryEnter, lines, { line: 2, ch: 4 });
	assert.deepEqual(result?.lines, [
		'/todo',
		'- [ ] Buy milk',
		'\t- pack a bag',
		'\t- /desc oat and whole',
		'- [ ] ',
	]);
	assert.deepEqual(result?.cursor, { line: 4, ch: '- [ ] '.length });
});

test('enter on a description command keeps its text and starts the next task', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /d oat and whole'];
	const result = run(tryEnter, lines, { line: 2, ch: 6 });
	assert.equal(result?.lines[2], '\t- /d oat and whole');
	assert.equal(result?.lines[3], '- [ ] ');
});

test('enter at the end of a task skips every nested line', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /desc oat', '\t- /channel shop', '- [ ] Eggs'];
	const result = run(tryEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'/todo',
		'- [ ] Buy milk',
		'\t- /desc oat',
		'\t- /channel shop',
		'- [ ] ',
		'- [ ] Eggs',
	]);
	assert.equal(result?.cursor.line, 4);
});

test('enter on a nested task uses that task indentation', () => {
	const lines = ['/todo', '- [ ] Parent', '\t- [ ] Child', '\t\t- /c kids'];
	const result = run(tryEnter, lines, { line: 3, ch: lines[3]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'/todo',
		'- [ ] Parent',
		'\t- [ ] Child',
		'\t\t- /c kids',
		'\t- [ ] ',
	]);
});

test('enter in the middle of a task title is left to the editor', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /desc oat'];
	assert.equal(run(tryEnter, lines, { line: 1, ch: 6 }), null);
});

test('enter on a task with no nested lines is left to the editor', () => {
	assert.equal(run(tryEnter, ['/todo', '- [ ] Buy milk'], { line: 1, ch: 14 }), null);
});

test('a same-indent bullet is not part of the task', () => {
	const lines = ['- [ ] Buy milk', '- /desc oat'];
	assert.equal(taskBlockAt(lines, 1, 4), null);
	assert.equal(run(tryEnter, lines, { line: 1, ch: 4 }), null);
});

test('enter inside a fenced code block is left to the editor', () => {
	const lines = ['```', '- [ ] Buy milk', '\t- /desc oat', '```'];
	assert.equal(run(tryEnter, lines, { line: 2, ch: 4 }), null);
	assert.equal(taskBlockAt(lines, 2, 4), null);
});

test('tab and shift-tab move the task and its nested lines together', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- pack a bag', '\t- /desc oat'];
	const indented = run((state, ctx) => tryIndent(state, ctx, 1), lines, { line: 3, ch: 4 });
	assert.deepEqual(indented?.lines, [
		'/todo',
		'\t- [ ] Buy milk',
		'\t\t- pack a bag',
		'\t\t- /desc oat',
	]);

	const outdented = run(
		(state, ctx) => tryIndent(state, ctx, -1),
		indented?.lines ?? [],
		{ line: 3, ch: 5 },
	);
	assert.deepEqual(outdented?.lines, lines);
});

test('shift-tab at the root does not detach nested lines', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /desc oat'];
	const result = run((state, ctx) => tryIndent(state, ctx, -1), lines, { line: 2, ch: 3 });
	assert.deepEqual(result?.lines, lines);
	assert.deepEqual(result?.cursor, { line: 2, ch: 3 });
});

test('tab on a plain task is left to the editor', () => {
	assert.equal(
		run((state, ctx) => tryIndent(state, ctx, 1), ['/todo', '- [ ] Buy milk'], { line: 1, ch: 4 }),
		null,
	);
});

test('backspace in a description marker joins its detail onto the task', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /desc oat milk'];
	const result = run(tryBackspace, lines, { line: 2, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['/todo', '- [ ] Buy milk oat milk']);
	assert.equal(result?.cursor.ch, '- [ ] Buy milk oat milk'.length);
});

test('backspace in a channel marker removes the line', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /c groceries'];
	const result = run(tryBackspace, lines, { line: 2, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['/todo', '- [ ] Buy milk']);
	assert.equal(result?.cursor.line, 1);
});

test('backspace inside a command is left to the editor', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /desc oat'];
	assert.equal(run(tryBackspace, lines, { line: 2, ch: 10 }), null);
});

test('mod-enter on a nested line toggles the task', () => {
	const lines = ['/todo', '- [x] Buy milk', '\t- /channel shop'];
	const result = run(tryToggleCheckbox, lines, { line: 2, ch: 4 });
	assert.equal(result?.lines[1], '- [ ] Buy milk');
	assert.equal(result?.cursor.line, 2);

	const checked = run(tryToggleCheckbox, result?.lines ?? [], { line: 2, ch: 4 });
	assert.equal(checked?.lines[1], '- [x] Buy milk');
});

test('mod-enter on the task line is left to the editor', () => {
	assert.equal(
		run(tryToggleCheckbox, ['/todo', '- [ ] Buy milk', '\t- /desc oat'], { line: 1, ch: 4 }),
		null,
	);
});

test('numbered and starred tasks keep their marker on the next task', () => {
	const numbered = run(tryEnter, ['/todo', '1. [ ] First', '   - /desc note'], {
		line: 2,
		ch: '   - /desc note'.length,
	});
	assert.equal(numbered?.lines[3], '2. [ ] ');

	const starred = run(tryEnter, ['/todo', '* [x] Done', '\t- /d note'], { line: 2, ch: 4 });
	assert.equal(starred?.lines[3], '* [ ] ');
});

test('a data tag replaces the slash command, its colon, and one separator', () => {
	const lines = [
		'- [ ] Buy milk',
		'\t- /desc oat',
		'\t- /d: whole',
		'\t- /channel shop',
		'\t- /C name',
		'\t- pack a bag',
	];
	assert.equal(DATA_TAG_LABEL.description, 'DESC');
	assert.equal(DATA_TAG_LABEL.channel, 'CHAN');

	const description = commandTermAt(lines, 1, 4);
	assert.deepEqual(description, { kind: 'description', from: 3, to: 9 });
	assert.equal(lines[1]?.slice(description?.from, description?.to), '/desc ');

	const short = commandTermAt(lines, 2, 4);
	assert.deepEqual(short, { kind: 'description', from: 3, to: 7 });
	assert.equal(lines[2]?.slice(short?.from, short?.to), '/d: ');

	const channel = commandTermAt(lines, 3, 4);
	assert.deepEqual(channel, { kind: 'channel', from: 3, to: 12 });
	assert.equal(lines[3]?.slice(channel?.from, channel?.to), '/channel ');

	const shortChannel = commandTermAt(lines, 4, 4);
	assert.equal(shortChannel?.kind, 'channel');
	assert.equal(lines[4]?.slice(shortChannel?.from, shortChannel?.to), '/C ');

	assert.equal(commandTermAt(lines, 0, 4), null);
	assert.equal(commandTermAt(lines, 5, 4), null);
	assert.equal(commandTermAt(['- /desc oat'], 0, 4), null);
});

test('slash commands match the short and long names only as whole words', () => {
	assert.equal(parseSlashCommand('/desc oat')?.kind, 'description');
	assert.equal(parseSlashCommand('/d')?.kind, 'description');
	assert.equal(parseSlashCommand('/desc oat')?.body, 'oat');
	assert.equal(parseSlashCommand('/channel groceries')?.kind, 'channel');
	assert.equal(parseSlashCommand('/c groceries')?.body, 'groceries');
	assert.equal(parseSlashCommand('/describe'), null);
	assert.equal(parseSlashCommand('/done'), null);
	assert.equal(parseSlashCommand('pack a bag'), null);
});

test('add description inserts a /desc bullet, or focuses an existing one', () => {
	const created = run(tryAddDescription, ['/todo', '- [ ] Buy milk', '\t- pack a bag'], {
		line: 1,
		ch: 4,
	});
	assert.deepEqual(created?.lines, ['/todo', '- [ ] Buy milk', '\t- pack a bag', '\t- /desc ']);
	assert.equal(created?.cursor.line, 3);

	const focused = run(tryAddDescription, created?.lines ?? [], { line: 1, ch: 2 });
	assert.deepEqual(focused?.lines, created?.lines);
	assert.equal(focused?.cursor.line, 3);
});

test('enter at the end of an empty /todo inserts the first task', () => {
	const created = run(tryEnter, ['/todo'], { line: 0, ch: '/todo'.length });
	assert.deepEqual(created?.lines, ['/todo', '- [ ] ']);
	assert.deepEqual(created?.cursor, { line: 1, ch: '- [ ] '.length });

	const indented = run(tryEnter, ['\t/TODO'], { line: 0, ch: '\t/TODO'.length });
	assert.equal(indented?.lines[1], '\t- [ ] ');
});

test('enter on a /todo line that already has a task is left to the editor', () => {
	assert.equal(run(tryEnter, ['/todo', '- [ ] Buy milk'], { line: 0, ch: 5 }), null);
	assert.equal(run(tryEnter, ['/todo'], { line: 0, ch: 2 }), null);
});

test('a task outside a todo list is left to the editor', () => {
	assert.equal(run(tryEnter, ['- [ ] Buy milk', '\t- /desc oat'], { line: 1, ch: 4 }), null);
	assert.equal(run(tryShiftEnter, ['- [ ] Buy milk'], { line: 0, ch: 14 }, SPACES), null);
});

test('a todo list keeps later tasks and stops at other text', () => {
	const lines = ['/todo', '- [ ] A', '', '- [ ] B', '', 'Notes', '- [ ] C', '/todos', '- [ ] D'];
	const list = todoListAt(lines, 0, 4);
	assert.equal(list?.endLine, 3);
	assert.deepEqual(
		list?.tasks.map((block) => block.task.text),
		['A', 'B'],
	);
	assert.equal(todoListAt(lines, 2, 4)?.headerLine, 0);
	assert.equal(todoListAt(lines, 5, 4), null);
	assert.equal(todoListAt(lines, 6, 4), null);
	assert.equal(todoListAt(lines, 8, 4), null);
});

test('a second /todo starts its own list', () => {
	const lines = ['/todo', '- [ ] A', '/todo', '- [ ] B'];
	assert.equal(todoListAt(lines, 1, 4)?.endLine, 1);
	assert.equal(todoListAt(lines, 3, 4)?.headerLine, 2);
	assert.equal(todoListAt(lines, 3, 4)?.tasks[0]?.task.text, 'B');
});

test('an indented /todo inside a task starts its own list', () => {
	const lines = ['/todo', '- [ ] A', '\t/todo', '\t- [ ] B'];
	assert.equal(todoListAt(lines, 1, 4)?.endLine, 1);
	assert.equal(todoListAt(lines, 3, 4)?.headerLine, 2);
	assert.equal(todoListAt(lines, 3, 4)?.tasks[0]?.task.text, 'B');
});

test('enter stays inside the current todo list', () => {
	const lines = ['/todo', '- [ ] A', '\t- note', '/todo', '- [ ] B'];
	const result = run(tryEnter, lines, { line: 2, ch: 4 });
	assert.deepEqual(result?.lines, [
		'/todo',
		'- [ ] A',
		'\t- note',
		'- [ ] ',
		'/todo',
		'- [ ] B',
	]);
});

test('line splices cover insert, append, and delete', () => {
	const insert = changedLines(['A', 'B'], ['A', 'C', 'B']);
	assert.ok(insert);
	assert.equal('A\nB'.slice(0, insert.from) + insert.insert + 'A\nB'.slice(insert.to), 'A\nC\nB');

	const append = changedLines(['A'], ['A', 'C']);
	assert.ok(append);
	assert.equal('A'.slice(0, append.from) + append.insert + 'A'.slice(append.to), 'A\nC');

	const remove = changedLines(['A', 'X'], ['A']);
	assert.ok(remove);
	assert.equal('A\nX'.slice(0, remove.from) + remove.insert + 'A\nX'.slice(remove.to), 'A');

	const replace = changedLines(['A', 'X', 'B'], ['A', 'Y', 'B']);
	assert.ok(replace);
	assert.equal(
		'A\nX\nB'.slice(0, replace.from) + replace.insert + 'A\nX\nB'.slice(replace.to),
		'A\nY\nB',
	);
});
