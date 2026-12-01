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
	TODO_TAG_LABEL,
	todoCommandTerm,
} from '../src/editor/task-block';
import { moveTodoTask, resolveDrop, taskDropChanges } from '../src/editor/drag-list';
import { dueMarkup, dueStatus, formatDueDate, parseDueDate } from '../src/editor/due-date';
import { collapsedChildLines, foldControls, matchTaskFolds, toggleTaskFold } from '../src/editor/fold';
import { applyListCommand } from '../src/editor/list-commands';
import { todoListAt } from '../src/editor/todo-list';
import {
	changedLines,
	cursorOffset,
	offsetToCursor,
	type Cursor,
	type DocumentState,
} from '../src/editor/text';

const NOW = new Date('2026-12-01T16:24:00.000Z');

const TAB: EditorContext = { indentUnit: '\t', tabSize: 4, now: NOW, dateOrder: 'mdy' };
const SPACES: EditorContext = { indentUnit: '  ', tabSize: 2, now: NOW, dateOrder: 'mdy' };

function orderLine(order = 1, indent = '\t'): string {
	return `${indent}- /order ${order}`;
}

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
		orderLine(),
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
		orderLine(),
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
		orderLine(1, '\t\t'),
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

test('enter on a task whose only nested line is its order is left to the editor', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /order 1'];
	assert.equal(run(tryEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 }), null);
});

test('backspace in an order marker removes the line without appending the number', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /order 1'];
	const result = run(tryBackspace, lines, { line: 2, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['/todo', '- [ ] Buy milk']);
});

test('backspace in a due date marker removes the line without appending the date', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /due tomorrow'];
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
	assert.equal(numbered?.lines[4], orderLine());

	const starred = run(tryEnter, ['/todo', '* [x] Done', '\t- /d note'], { line: 2, ch: 4 });
	assert.equal(starred?.lines[3], '* [ ] ');
	assert.equal(starred?.lines[4], orderLine());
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
	assert.equal(TODO_TAG_LABEL, 'TODO');
	assert.deepEqual(todoCommandTerm('/todo'), { from: 0, to: 5 });
	assert.deepEqual(todoCommandTerm('\t/TODO'), { from: 1, to: 6 });
	assert.equal(todoCommandTerm('/todos'), null);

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
	assert.equal(parseSlashCommand('/due tomorrow')?.kind, 'due');
	assert.equal(parseSlashCommand('/date 1/6/26')?.kind, 'due');
	assert.equal(parseSlashCommand('/DATE April 2026')?.body, 'April 2026');
	assert.equal(parseSlashCommand('/describe'), null);
	assert.equal(parseSlashCommand('/done'), null);
	assert.equal(parseSlashCommand('/dates'), null);
	assert.equal(parseSlashCommand('/duel'), null);
	assert.equal(parseSlashCommand('/order 2')?.kind, 'order');
	assert.equal(parseSlashCommand('/order 2')?.body, '2');
	assert.equal(parseSlashCommand('/ordered'), null);
	assert.equal(parseSlashCommand('/created 2026-12-01T16:24:00.000Z')?.kind, 'created');
	assert.equal(parseSlashCommand('/collapsed')?.kind, 'collapsed');
	assert.equal(parseSlashCommand('/create'), null);
	assert.equal(parseSlashCommand('/collapse'), null);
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
	assert.deepEqual(created?.lines, ['/todo', '- [ ] ', orderLine()]);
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
		orderLine(),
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

const TODAY = new Date(2026, 11, 1, 12);

test('due dates parse numeric dates in either order and written dates', () => {
	const mdy = (body: string) => formatDueDate(mustDate(body, 'mdy'), 'mdy');
	const dmy = (body: string) => formatDueDate(mustDate(body, 'dmy'), 'dmy');

	assert.equal(mdy('12/24/2026'), '12/24/2026');
	assert.equal(mdy('1/6/26'), '01/06/2026');
	assert.equal(dmy('1/6/26'), '01/06/2026');
	assert.equal(dmy('6/1/26'), '06/01/2026');
	assert.equal(dmy('12/24/2026'), '24/12/2026');
	assert.equal(mdy('April 2026'), '04/01/2026');
	assert.equal(mdy('tomorrow'), '12/02/2026');
	assert.equal(mdy('this friday'), '12/04/2026');
	assert.equal(mdy('next monday'), '12/07/2026');
	assert.equal(parseDueDate('not a date', 'mdy', TODAY), null);
	assert.equal(parseDueDate('tomorrow please', 'mdy', TODAY), null);
	assert.equal(dueStatus(mustDate('tomorrow', 'mdy'), TODAY), 'future');
	assert.equal(dueStatus(mustDate('today', 'mdy'), TODAY), 'today');
	assert.equal(dueStatus(mustDate('12/24/2025', 'mdy'), TODAY), 'past');
});

test('the first parseable due date is shown, and that line collapses until edited', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /due tomorrow', '\t- /desc oat'];
	const shown = dueMarkup(lines, 4, 'mdy', TODAY, new Set());
	assert.equal(shown.placed.length, 1);
	assert.equal(shown.placed[0]?.taskLine, 1);
	assert.equal(shown.placed[0]?.sourceLine, 2);
	assert.equal(shown.placed[0]?.label, '12/02/2026');
	assert.equal(shown.placed[0]?.status, 'future');
	assert.equal(shown.collapsed.has(2), true);

	const editing = dueMarkup(lines, 4, 'mdy', TODAY, new Set([2]));
	assert.equal(editing.collapsed.has(2), false);

	const unparsed = dueMarkup(['/todo', '- [ ] Buy milk', '\t- /due nope'], 4, 'mdy', TODAY, new Set());
	assert.equal(unparsed.placed.length, 0);
	assert.equal(unparsed.collapsed.size, 0);

	const first = dueMarkup(
		['/todo', '- [ ] Buy milk', '\t- /date 1/6/26', '\t- /due tomorrow'],
		4,
		'mdy',
		TODAY,
		new Set(),
	);
	assert.equal(first.placed.length, 1);
	assert.equal(first.placed[0]?.label, '01/06/2026');
	assert.equal(first.collapsed.has(2), true);
	assert.equal(first.collapsed.has(3), false);

	const nested = dueMarkup(
		['/todo', '- [ ] Parent', '\t- [ ] Child', '\t\t- /due tomorrow'],
		4,
		'mdy',
		TODAY,
		new Set(),
	);
	assert.equal(nested.placed[0]?.taskLine, 2);

	assert.equal(
		dueMarkup(['- [ ] Buy milk', '\t- /due tomorrow'], 4, 'mdy', TODAY, new Set()).placed.length,
		0,
	);
});

function mustDate(body: string, order: 'mdy' | 'dmy'): Date {
	const date = parseDueDate(body, order, TODAY);
	assert.ok(date);
	return date;
}

test('sort by none orders tasks by order and numbers tasks that have none', () => {
	const fresh = sort(['/todo', '- [ ] A', '- [ ] B']);
	assert.equal(fresh?.lines[0], '/todo sort:none');
	assert.equal(fresh?.lines[1], '- [ ] A');
	assert.equal(fresh?.lines[2], orderLine(1));
	assert.equal(fresh?.lines[3], '- [ ] B');
	assert.equal(fresh?.lines[4], orderLine(2));
	assert.equal(sort(fresh?.lines ?? [], 'none'), null);

	const ordered = sort([
		'/todo',
		'- [ ] Later',
		'\t- /order 3',
		'- [ ] Sooner',
		'\t- /order 1',
	]);
	assert.deepEqual(ordered?.lines, [
		'/todo sort:none',
		'- [ ] Sooner',
		'\t- /order 1',
		'- [ ] Later',
		'\t- /order 3',
	]);
	assert.equal(ordered?.cursor.line, 3);

	const gap = sort(['/todo', '- [ ] A', '\t- /order 1', '- [ ] B', '- [ ] C', '\t- /order 2']);
	assert.equal(gap?.lines[1], '- [ ] A');
	assert.equal(gap?.lines[2], orderLine(1));
	assert.equal(gap?.lines[3], '- [ ] B');
	assert.equal(gap?.lines[4], orderLine(2));
	assert.equal(gap?.lines[5], '- [ ] C');
	assert.equal(gap?.lines[6], '\t- /order 2');
});

test('sort by due date puts the earliest date first and undated tasks last', () => {
	const result = sort([
		'/todo',
		'- [ ] Later',
		'\t- /due April 10 2026',
		'\t- /order 3',
		'- [ ] Same',
		'\t- /due April 10 2026',
		'\t- /order 1',
		'- [ ] Sooner',
		'\t- /due April 2 2026',
		'\t- /order 2',
		'- [ ] Undated',
		'\t- /order 4',
	], 'due');
	assert.deepEqual(
		result?.lines.filter((line) => line.startsWith('- ')),
		['- [ ] Sooner', '- [ ] Same', '- [ ] Later', '- [ ] Undated'],
	);
	assert.equal(result?.lines[0], '/todo sort:due');
});

test('a nested task keeps its own order', () => {
	const result = sort([
		'/todo',
		'- [ ] Parent',
		'\t- /order 2',
		'\t- [ ] Child',
		'\t\t- /order 0',
		'- [ ] Other',
		'\t- /order 1',
	]);
	assert.equal(result?.lines[1], '- [ ] Other');
	assert.equal(result?.lines[3], '- [ ] Parent');
	assert.equal(result?.lines.includes('\t\t- /order 0'), true);
});

test('a blank line stays with the task above it when the list is sorted', () => {
	const result = sort([
		'/todo',
		'- [ ] B',
		'\t- /order 2',
		'',
		'- [ ] A',
		'\t- /order 1',
	]);
	assert.deepEqual(result?.lines, [
		'/todo sort:none',
		'- [ ] A',
		'\t- /order 1',
		'- [ ] B',
		'\t- /order 2',
		'',
	]);
});

test('enter in a sorted list puts the new task last by order', () => {
	const result = run(
		tryEnter,
		[
			'/todo sort:none',
			'- [ ] A',
			'\t- /order 1',
			'\t- note',
			'- [ ] B',
			'\t- /order 2',
		],
		{ line: 3, ch: 4 },
	);
	assert.deepEqual(result?.lines, [
		'/todo sort:none',
		'- [ ] A',
		'\t- /order 1',
		'\t- note',
		'- [ ] B',
		'\t- /order 2',
		'- [ ] ',
		orderLine(3),
	]);
	assert.equal(result?.cursor.line, 6);
});

test('sorting removes a leftover created line', () => {
	const result = sort(
		['/todo', '- [ ] A', '\t- /created 2026-12-01T00:00:01.000Z', '\t- note'],
		'none',
		{ line: 2, ch: 4 },
	);
	assert.deepEqual(result?.lines, ['/todo sort:none', '- [ ] A', orderLine(1), '\t- note']);
	assert.deepEqual(result?.cursor, { line: 1, ch: '- [ ] A'.length });
});

test('a collapsed task hides its nested lines and keeps the task line', () => {
	const lines = [
		'/todo',
		'- [ ] A',
		'\t- /collapsed',
		'\t- note',
		'\t- [ ] Child',
		'\t\t- /desc kid',
		'',
		'- [ ] B',
		'\t- /due tomorrow',
	];
	const hidden = collapsedChildLines(lines, 4);
	assert.equal(hidden.has(1), false);
	assert.equal(hidden.has(2), true);
	assert.equal(hidden.has(3), true);
	assert.equal(hidden.has(4), true);
	assert.equal(hidden.has(5), true);
	assert.equal(hidden.has(6), false);
	assert.equal(hidden.has(7), false);
	assert.equal(hidden.has(8), false);
	assert.equal(collapsedChildLines(['/todo fold:collapse', '- [ ] A', '\t- note'], 4).size, 0);
});

test('fold collapse closes top-level tasks and leaves a sort choice in place', () => {
	const collapsed = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'collapse', ctx),
		[
			'/todo sort:due',
			'- [ ] A',
			'\t- note',
			'- [ ] B',
			'\t- /order 1',
		],
		{ line: 2, ch: 4 },
	);
	assert.deepEqual(collapsed?.lines, [
		'/todo fold:collapse sort:due',
		'- [ ] A',
		'\t- /collapsed',
		'\t- note',
		'- [ ] B',
		'\t- /order 1',
	]);
	assert.equal(collapsed?.cursor.line, 1);
	assert.deepEqual(foldControls(collapsed?.lines ?? [], 4), [{ line: 1, collapsed: true }]);

	const expanded = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'expand', ctx),
		collapsed?.lines ?? [],
		{ line: 0, ch: 0 },
	);
	assert.deepEqual(expanded?.lines, [
		'/todo fold:expand sort:due',
		'- [ ] A',
		'\t- note',
		'- [ ] B',
		'\t- /order 1',
	]);
});

test('fold none clears the bulk choice and leaves each task as it is', () => {
	const result = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'none', ctx),
		['/todo fold:collapse sort:due', '- [ ] A', '\t- /collapsed', '\t- note'],
		{ line: 0, ch: 0 },
	);
	assert.deepEqual(result?.lines, ['/todo sort:due', '- [ ] A', '\t- /collapsed', '\t- note']);
	assert.equal(collapsedChildLines(result?.lines ?? [], 4).has(3), true);
});

test('opening one folded task clears collapse and leaves the others closed', () => {
	const lines = [
		'/todo fold:collapse',
		'- [ ] A',
		'\t- /collapsed',
		'\t- note',
		'- [ ] B',
		'\t- /collapsed',
		'\t- other',
	];
	const opened = run(
		(state, ctx) => matchTaskFolds(state, new Set([4]), ctx),
		lines,
		{ line: 1, ch: 0 },
	);
	assert.deepEqual(opened?.lines, [
		'/todo',
		'- [ ] A',
		'\t- note',
		'- [ ] B',
		'\t- /collapsed',
		'\t- other',
	]);
	assert.equal(collapsedChildLines(opened?.lines ?? [], 4).has(2), false);
	assert.equal(collapsedChildLines(opened?.lines ?? [], 4).has(5), true);
});

test('expand from none opens every collapsed task', () => {
	const expanded = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'expand', ctx),
		['/todo expand:all sort:none', '- [ ] A', '\t- /collapsed', '\t- note', '- [ ] B', '\t- /collapsed', '\t- other'],
		{ line: 0, ch: 0 },
	);
	assert.deepEqual(expanded?.lines, [
		'/todo expand:all fold:expand sort:none',
		'- [ ] A',
		'\t- note',
		'- [ ] B',
		'\t- other',
	]);
	assert.equal(collapsedChildLines(expanded?.lines ?? [], 4).size, 0);
});

test('folding one task returns a bulk fold choice to none', () => {
	const opened = run(
		(state, ctx) => toggleTaskFold(state, 1, ctx),
		['/todo fold:collapse', '- [ ] A', '\t- /collapsed', '\t- note', '- [ ] B', '\t- /collapsed', '\t- other'],
		{ line: 1, ch: 0 },
	);
	assert.deepEqual(opened?.lines, ['/todo', '- [ ] A', '\t- note', '- [ ] B', '\t- /collapsed', '\t- other']);

	const closed = run(
		(state, ctx) => toggleTaskFold(state, 1, ctx),
		['/todo fold:expand', '- [ ] A', '\t- note'],
		{ line: 1, ch: 0 },
	);
	assert.deepEqual(closed?.lines, ['/todo', '- [ ] A', '\t- /collapsed', '\t- note']);
	assert.equal(collapsedChildLines(closed?.lines ?? [], 4).has(3), true);
});

test('backspace in a collapse marker removes it and clears a bulk fold choice', () => {
	const lines = ['/todo fold:collapse', '- [ ] Buy milk', '\t- /collapsed', '\t- note'];
	const result = run(tryBackspace, lines, { line: 2, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['/todo', '- [ ] Buy milk', '\t- note']);
	assert.equal(result?.cursor.line, 1);
});

test('enter on a task whose only nested lines are order and collapsed is left to the editor', () => {
	const lines = ['/todo', '- [ ] Buy milk', '\t- /collapsed', '\t- /order 1'];
	assert.equal(run(tryEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 }), null);
});

test('a nested todo list uses its own fold choice', () => {
	const lines = ['/todo', '- [ ] A', '\t- note', '\t/todo', '\t- [ ] B', '\t\t- kid'];
	const outer = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'collapse', ctx),
		lines,
		{ line: 0, ch: 0 },
	);
	assert.equal(outer?.lines[1], '- [ ] A');
	assert.equal(outer?.lines[2], '\t- /collapsed');
	assert.equal(outer?.lines.includes('\t\t- /collapsed'), false);
	assert.equal(todoListAt(outer?.lines ?? [], 5, 4)?.headerLine, 4);

	const nested = ['/todo', '- [ ] A', '\t/todo fold:collapse', '\t- [ ] B', '\t\t- /collapsed', '\t\t- kid'];
	const nestedHidden = collapsedChildLines(nested, 4);
	assert.equal(nestedHidden.has(3), false);
	assert.equal(nestedHidden.has(5), true);
});

test('a sort value on the header still opens a todo list', () => {
	assert.equal(todoListAt(['/todo sort:due', '- [ ] A'], 1, 4)?.tasks.length, 1);
	assert.equal(todoListAt(['/todo sort', '- [ ] A'], 1, 4), null);
});

test('collapse leaves a task whose only nested line is its order', () => {
	const result = run(
		(state, ctx) => applyListCommand(state, 0, 'fold', 'collapse', ctx),
		['/todo', '- [ ] A', '\t- /order 1'],
		{ line: 1, ch: 0 },
	);
	assert.deepEqual(result?.lines, ['/todo fold:collapse', '- [ ] A', '\t- /order 1']);
	assert.deepEqual(foldControls(result?.lines ?? [], 4), []);
});

test('dragging a task rewrites every order from the top and sets sort to none', () => {
	const lines = [
		'/todo fold:collapse sort:due',
		'- [ ] A',
		'\t- /order 1',
		'\t- note',
		'- [ ] B',
		'\t- /order 2',
		'',
		'- [ ] C',
		'\t- /order 4',
		'\t- [ ] Child',
		'\t\t- /order 9',
	];
	const result = run((state, ctx) => moveTodoTask(state, 7, 1, ctx), lines, { line: 10, ch: 4 });
	assert.deepEqual(result?.lines, [
		'/todo fold:collapse sort:none',
		'- [ ] C',
		'\t- /order 1',
		'\t- [ ] Child',
		'\t\t- /order 9',
		'- [ ] A',
		'\t- /order 2',
		'\t- note',
		'- [ ] B',
		'\t- /order 3',
		'',
	]);
	assert.deepEqual(result?.cursor, { line: 4, ch: 4 });
});

test('dropping a task on its current place does nothing', () => {
	const lines = ['/todo', '- [ ] A', '\t- /order 1', '- [ ] B', '\t- /order 4'];
	assert.equal(run((state, ctx) => moveTodoTask(state, 1, 3, ctx), lines, { line: 1, ch: 0 }), null);
	assert.equal(taskDropChanges(lines, 4, 1, 3), false);
	assert.equal(run((state, ctx) => moveTodoTask(state, 3, null, ctx), lines, { line: 1, ch: 0 }), null);
});

test('a drag does not leave its own list', () => {
	const lines = ['/todo', '- [ ] A', '\t- /order 1', '/todo', '- [ ] B', '\t- /order 1'];
	assert.equal(run((state, ctx) => moveTodoTask(state, 1, 4, ctx), lines, { line: 1, ch: 0 }), null);
	assert.equal(resolveDrop(lines, 4, 1, 4, 'before'), null);
});

test('the top of a task inserts before it and the rest inserts after it', () => {
	const lines = [
		'/todo',
		'- [ ] A',
		'\t- /order 1',
		'\t- note',
		'- [ ] B',
		'\t- /order 2',
		'',
		'- [ ] C',
		'\t- /order 4',
	];
	assert.deepEqual(resolveDrop(lines, 4, 7, 1, 'before'), { headerLine: 0, beforeLine: 1 });
	assert.deepEqual(resolveDrop(lines, 4, 7, 1, 'after'), { headerLine: 0, beforeLine: 4 });
	assert.deepEqual(resolveDrop(lines, 4, 7, 3, 'before'), { headerLine: 0, beforeLine: 4 });
	assert.deepEqual(resolveDrop(lines, 4, 7, 0, 'after'), { headerLine: 0, beforeLine: 1 });
	assert.deepEqual(resolveDrop(lines, 4, 1, 8, 'before'), { headerLine: 0, beforeLine: null });
	assert.equal(taskDropChanges(lines, 4, 7, 1), true);
});

function sort(
	lines: string[],
	mode: 'none' | 'due' = 'none',
	cursor: Cursor = { line: 1, ch: 0 },
): DocumentState | null {
	return run((state, ctx) => applyListCommand(state, 0, 'sort', mode, ctx), lines, cursor);
}
