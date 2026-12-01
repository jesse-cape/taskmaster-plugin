import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { applyListCommand, commandValue, LIST_COMMANDS, type ListCommand } from './list-commands';
import { applyToView, contextForView, readView } from './editing';
import { syncFoldChoice } from './fold-sync';
import { parseTodoHeader, todoCommandTerm } from './task-block';
import { todoListAt } from './todo-list';
import { eachVisibleLine, linesThroughViewport } from './visible-lines';

class CommandsBarWidget extends WidgetType {
	constructor(
		private readonly headerLine: number,
		private readonly values: string,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return (
			other instanceof CommandsBarWidget &&
			other.headerLine === this.headerLine &&
			other.values === this.values
		);
	}

	toDOM(view: EditorView): HTMLElement {
		const root = createSpan({ cls: 'taskmaster-commands' });
		const doc = view.state.doc;
		if (this.headerLine < 0 || this.headerLine >= doc.lines) return root;
		const commands = parseTodoHeader(doc.line(this.headerLine + 1).text)?.commands ?? {};
		for (const command of LIST_COMMANDS) {
			root.append(renderCommand(command, commandValue(commands, command), view, this.headerLine));
		}
		return root;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

/** The commands bar replaces any saved command text on the `/todo` line. */
export function buildCommandsBarDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		const list = todoListAt(lines, line.index, tabSize);
		if (!list || line.index !== list.headerLine || line.from < lastAdded) return;
		const term = todoCommandTerm(lines[line.index] ?? '');
		if (!term) return;
		const from = line.from + term.to;
		const values = commandValuesKey(parseTodoHeader(lines[line.index] ?? '')?.commands ?? {});
		const bar = new CommandsBarWidget(line.index, values);
		if (from < line.to) builder.add(from, line.to, Decoration.replace({ widget: bar }));
		else builder.add(line.to, line.to, Decoration.widget({ widget: bar, side: 1 }));
		lastAdded = line.to;
	});

	return builder.finish();
}

function renderCommand(
	command: ListCommand,
	value: string,
	view: EditorView,
	headerLine: number,
): HTMLElement {
	if (command.kind === 'toggle') return renderToggle(command, value, view, headerLine);
	return renderDropdown(command, value, view, headerLine);
}

function renderDropdown(
	command: Extract<ListCommand, { kind: 'dropdown' }>,
	value: string,
	view: EditorView,
	headerLine: number,
): HTMLElement {
	const wrap = createSpan({ cls: 'taskmaster-command' });
	wrap.append(createSpan({ cls: 'taskmaster-command-label', text: command.label }));
	const current = command.options.find((option) => option.value === value) ?? command.options[0];
	const button = createEl('button', {
		cls: 'taskmaster-command-value',
		text: current?.label ?? value,
		attr: { type: 'button' },
	});
	const menu = createSpan({ cls: 'taskmaster-command-menu' });
	for (const option of command.options) {
		const item = createEl('button', {
			cls: 'taskmaster-command-option',
			text: option.label,
			attr: { type: 'button' },
		});
		if (option.value === value) item.classList.add('is-selected');
		item.addEventListener('mousedown', (event) => {
			event.preventDefault();
			event.stopPropagation();
			pickCommand(view, headerLine, command.id, option.value);
		});
		menu.append(item);
	}
	button.addEventListener('mousedown', (event) => {
		event.preventDefault();
		event.stopPropagation();
		menu.classList.toggle('is-open');
	});
	wrap.append(button, menu);
	return wrap;
}

function renderToggle(
	command: Extract<ListCommand, { kind: 'toggle' }>,
	value: string,
	view: EditorView,
	headerLine: number,
): HTMLElement {
	const pressed = value === 'on';
	const button = createEl('button', {
		cls: pressed ? 'taskmaster-command-toggle is-on' : 'taskmaster-command-toggle',
		text: command.label,
		attr: { type: 'button', 'aria-pressed': pressed ? 'true' : 'false' },
	});
	button.addEventListener('mousedown', (event) => {
		event.preventDefault();
		event.stopPropagation();
		pickCommand(view, headerLine, command.id, pressed ? 'off' : 'on');
	});
	return button;
}

function pickCommand(view: EditorView, headerLine: number, commandId: string, value: string): void {
	const state = readView(view);
	const next = applyListCommand(state, headerLine, commandId, value, contextForView(view));
	if (next) applyToView(view, state.lines, next);
	if (commandId === 'fold') syncFoldChoice(view, headerLine, value);
}

function commandValuesKey(commands: Readonly<Record<string, string>>): string {
	return LIST_COMMANDS.map((command) => `${command.id}=${commandValue(commands, command)}`).join(';');
}
