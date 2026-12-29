import { describe, expect, it } from 'vitest';
import {
	isEmptyQueriesStatus,
	visibleStatusHistory,
	type StatusHistoryEntry
} from './statusHistory';

describe('statusHistory filter (7.3)', () => {
	it('filters only empty queries_generated entries and never mutates input', () => {
		const raw: StatusHistoryEntry[] = [
			{ action: 'queries_generated', queries: [], done: false },
			{ action: 'queries_generated', queries: ['  ', ''], done: false },
			{ action: 'queries_generated', queries: ['неустойка'], done: true },
			{ action: 'web_search_queries_generated', queries: [], done: true },
			{ action: 'sources_retrieved', description: '', done: true }
		];
		raw.push({ action: 'queries_generated', queries: null, description: '…' });
		const snap = JSON.stringify(raw);
		const out = visibleStatusHistory(raw);
		expect(out).toHaveLength(3);
		expect(out.map((e) => e.action)).toEqual([
			'queries_generated',
			'web_search_queries_generated',
			'sources_retrieved'
		]);
		expect(JSON.stringify(raw)).toBe(snap);
		expect(isEmptyQueriesStatus({ action: 'queries_generated' })).toBe(false);
	});

	it('returns empty for sole empty entry and preserves hidden terminal state', () => {
		expect(
			visibleStatusHistory([
				{ action: 'sources_retrieved', hidden: true },
				{ action: 'queries_generated', queries: null, done: true }
			])
		).toEqual([]);
		expect(
			visibleStatusHistory([{ action: 'queries_generated', queries: [], done: true }])
		).toEqual([]);
		expect(
			visibleStatusHistory([
				{ action: 'sources_retrieved', done: true },
				{ action: 'queries_generated', queries: [], done: true, hidden: true }
			])
		).toEqual([]);
	});

	it('completes previous pending item when terminal empty queries_generated is done', () => {
		const out = visibleStatusHistory([
			{ action: 'sources_retrieved', done: false },
			{ action: 'queries_generated', queries: [], done: true }
		]);
		expect(out).toEqual([{ action: 'sources_retrieved', done: true }]);
	});
});
