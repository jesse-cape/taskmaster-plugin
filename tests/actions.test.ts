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
	const inserted = run(tryShiftEnter, ['- [ ] Buy milk'], { line: 0, ch: 14 }, SPACES);
	assert.deepEqual(inserted?.lines, ['- [ ] Buy milk', '  - ']);
	assert.deepEqual(inserted?.cursor, { line: 1, ch: '  - '.length });
});

test('shift-enter on a nested bullet adds another sibling bullet', () => {
	const lines = ['- [ ] Buy milk', '\t- pack a bag'];
	const result = run(tryShiftEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 });
	assert.deepEqual(result?.lines, ['- [ ] Buy milk', '\t- pack a bag', '\t- ']);
	assert.equal(result?.cursor.line, 2);
});

test('enter on a nested bullet starts the next task after the whole block', () => {
	const lines = ['- [ ] Buy milk', '\t- pack a bag', '\t- /desc oat and whole'];
	const result = run(tryEnter, lines, { line: 1, ch: 4 });
	assert.deepEqual(result?.lines, [
		'- [ ] Buy milk',
		'\t- pack a bag',
		'\t- /desc oat and whole',
		'- [ ] ',
	]);
	assert.deepEqual(result?.cursor, { line: 3, ch: '- [ ] '.length });
});

test('enter on a description command keeps its text and starts the next task', () => {
	const lines = ['- [ ] Buy milk', '\t- /d oat and whole'];
	const result = run(tryEnter, lines, { line: 1, ch: 6 });
	assert.equal(result?.lines[1], '\t- /d oat and whole');
	assert.equal(result?.lines[2], '- [ ] ');
});

test('enter at the end of a task skips every nested line', () => {
	const lines = ['- [ ] Buy milk', '\t- /desc oat', '\t- /channel shop', '- [ ] Eggs'];
	const result = run(tryEnter, lines, { line: 0, ch: lines[0]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Buy milk',
		'\t- /desc oat',
		'\t- /channel shop',
		'- [ ] ',
		'- [ ] Eggs',
	]);
	assert.equal(result?.cursor.line, 3);
});

test('enter on a nested task uses that task indentation', () => {
	const lines = ['- [ ] Parent', '\t- [ ] Child', '\t\t- /c kids'];
	const result = run(tryEnter, lines, { line: 2, ch: lines[2]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Parent',
		'\t- [ ] Child',
		'\t\t- /c kids',
		'\t- [ ] ',
	]);
});

test('enter in the middle of a task title is left to the editor', () => {
	const lines = ['- [ ] Buy milk', '\t- /desc oat'];
	assert.equal(run(tryEnter, lines, { line: 0, ch: 6 }), null);
});

test('enter on a task with no nested lines is left to the editor', () => {
	assert.equal(run(tryEnter, ['- [ ] Buy milk'], { line: 0, ch: 14 }), null);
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
	const lines = ['- [ ] Buy milk', '\t- pack a bag', '\t- /desc oat'];
	const indented = run((state, ctx) => tryIndent(state, ctx, 1), lines, { line: 2, ch: 4 });
	assert.deepEqual(indented?.lines, [
		'\t- [ ] Buy milk',
		'\t\t- pack a bag',
		'\t\t- /desc oat',
	]);

	const outdented = run(
		(state, ctx) => tryIndent(state, ctx, -1),
		indented?.lines ?? [],
		{ line: 2, ch: 5 },
	);
	assert.deepEqual(outdented?.lines, lines);
});

test('shift-tab at the root does not detach nested lines', () => {
	const lines = ['- [ ] Buy milk', '\t- /desc oat'];
	const result = run((state, ctx) => tryIndent(state, ctx, -1), lines, { line: 1, ch: 3 });
	assert.deepEqual(result?.lines, lines);
	assert.deepEqual(result?.cursor, { line: 1, ch: 3 });
});

test('tab on a plain task is left to the editor', () => {
	assert.equal(
		run((state, ctx) => tryIndent(state, ctx, 1), ['- [ ] Buy milk'], { line: 0, ch: 4 }),
		null,
	);
});

test('backspace in a description marker joins its detail onto the task', () => {
	const lines = ['- [ ] Buy milk', '\t- /desc oat milk'];
	const result = run(tryBackspace, lines, { line: 1, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['- [ ] Buy milk oat milk']);
	assert.equal(result?.cursor.ch, '- [ ] Buy milk oat milk'.length);
});

test('backspace in a channel marker removes the line', () => {
	const lines = ['- [ ] Buy milk', '\t- /c groceries'];
	const result = run(tryBackspace, lines, { line: 1, ch: '\t- '.length });
	assert.deepEqual(result?.lines, ['- [ ] Buy milk']);
	assert.equal(result?.cursor.line, 0);
});

test('backspace inside a command is left to the editor', () => {
	const lines = ['- [ ] Buy milk', '\t- /desc oat'];
	assert.equal(run(tryBackspace, lines, { line: 1, ch: 10 }), null);
});

test('mod-enter on a nested line toggles the task', () => {
	const lines = ['- [x] Buy milk', '\t- /channel shop'];
	const result = run(tryToggleCheckbox, lines, { line: 1, ch: 4 });
	assert.equal(result?.lines[0], '- [ ] Buy milk');
	assert.equal(result?.cursor.line, 1);

	const checked = run(tryToggleCheckbox, result?.lines ?? [], { line: 1, ch: 4 });
	assert.equal(checked?.lines[0], '- [x] Buy milk');
});

test('mod-enter on the task line is left to the editor', () => {
	assert.equal(
		run(tryToggleCheckbox, ['- [ ] Buy milk', '\t- /desc oat'], { line: 0, ch: 4 }),
		null,
	);
});

test('numbered and starred tasks keep their marker on the next task', () => {
	const numbered = run(tryEnter, ['1. [ ] First', '   - /desc note'], {
		line: 1,
		ch: '   - /desc note'.length,
	});
	assert.equal(numbered?.lines[2], '2. [ ] ');

	const starred = run(tryEnter, ['* [x] Done', '\t- /d note'], { line: 1, ch: 4 });
	assert.equal(starred?.lines[2], '* [ ] ');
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
	const created = run(tryAddDescription, ['- [ ] Buy milk', '\t- pack a bag'], { line: 0, ch: 4 });
	assert.deepEqual(created?.lines, ['- [ ] Buy milk', '\t- pack a bag', '\t- /desc ']);
	assert.equal(created?.cursor.line, 2);

	const focused = run(tryAddDescription, created?.lines ?? [], { line: 0, ch: 2 });
	assert.deepEqual(focused?.lines, created?.lines);
	assert.equal(focused?.cursor.line, 2);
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
