export type DateOrder = 'mdy' | 'dmy';

let current: DateOrder = 'mdy';

export function dateOrder(): DateOrder {
	return current;
}

/** Stores the order used by newly opened editors. Returns true when it changed. */
export function setDateOrder(next: DateOrder): boolean {
	if (current === next) return false;
	current = next;
	return true;
}

export function isDateOrder(value: unknown): value is DateOrder {
	return value === 'mdy' || value === 'dmy';
}
