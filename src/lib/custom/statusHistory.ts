// ai-dvokat: hide empty queries_generated entries from visible chat status history without mutating stored messages.
export interface StatusHistoryEntry {
	done?: boolean;
	hidden?: boolean;
	action?: string;
	description?: string;
	urls?: string[];
	query?: string;
	queries?: string[] | null;
}

export function isEmptyQueriesStatus(item: StatusHistoryEntry | null | undefined): boolean {
	return (
		item?.action === 'queries_generated' &&
		(item.queries === null ||
			(Array.isArray(item.queries) &&
				!item.queries.some((q) => typeof q === 'string' && q.trim().length > 0)))
	);
}

export function visibleStatusHistory<T extends StatusHistoryEntry>(
	entries: T[] | null | undefined
): T[] {
	if (!entries?.length) return [];
	const lastRaw = entries.at(-1);
	if (lastRaw?.hidden) return [];
	const out = entries.filter((item) => !isEmptyQueriesStatus(item));
	if (!out.length || out.at(-1)?.hidden) return [];
	if (isEmptyQueriesStatus(lastRaw) && lastRaw?.done && out.at(-1)?.done === false) {
		return [...out.slice(0, -1), { ...out.at(-1)!, done: true }];
	}
	return out;
}
