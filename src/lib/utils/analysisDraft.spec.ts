import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	DRAFT_KEY,
	clearDraft,
	loadDraft,
	saveDraft,
	type AnalysisDraft
} from './analysisDraft.js';

class MemStorage {
	#map = new Map<string, string>();
	getItem(key: string): string | null {
		return this.#map.has(key) ? (this.#map.get(key) as string) : null;
	}
	setItem(key: string, value: string): void {
		this.#map.set(key, String(value));
	}
	removeItem(key: string): void {
		this.#map.delete(key);
	}
}

function makeDraft(overrides: Partial<AnalysisDraft> = {}): AnalysisDraft {
	return {
		version: 3,
		step: 2,
		title: 'Test run',
		isotopeInfo: [
			{
				elementName: 'Gold',
				isotopeName: 'Au-198',
				energy: 411.8,
				halfLife: 2.7,
				linkedReference: 0,
				unit: 'days'
			}
		],
		materials: { reference: [], unknown: [] },
		referenceIsotopeSelections: [['isotope:0']],
		isotopeReferenceMap: [0],
		referenceCatalogItemIds: [null],
		expandedIsotopes: [0],
		expandedReferences: [],
		expandedUnknowns: [],
		localIsotopeLinks: [],
		interferences: [],
		...overrides
	};
}

describe('analysisDraft', () => {
	beforeEach(() => {
		vi.stubGlobal('window', {
			localStorage: new MemStorage(),
			sessionStorage: new MemStorage()
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('round-trips a draft through save and load', () => {
		const draft = makeDraft();
		saveDraft(draft);
		expect(loadDraft()).toEqual(draft);
	});

	it('round-trips recorded isotope relationships', () => {
		const measured = {
			elementName: 'Neptunium',
			isotopeName: 'Np-239',
			energy: 277.6,
			halfLife: 2.36,
			linkedReference: 0,
			unit: 'days'
		};
		const target = { ...measured, elementName: 'Uranium', isotopeName: 'U-238', id: 'u238' };
		const draft = makeDraft({
			localIsotopeLinks: [{ id: 'r1', notes: 'via n,gamma', published: false, measured, target }]
		});
		saveDraft(draft);
		expect(loadDraft()?.localIsotopeLinks).toEqual(draft.localIsotopeLinks);
	});

	it('round-trips interferences', () => {
		const draft = makeDraft({
			interferences: [
				{
					id: 'i1',
					targetIndex: 0,
					interfererIndex: 1,
					ratio: 2,
					ratioUncertainty: 0.1,
					targetRow: { elementName: 'Cobalt', isotopeName: 'Co-60', energy: 1332.5 },
					interfererRow: { elementName: 'Europium', isotopeName: 'Eu-152', energy: 1408 }
				},
				{ id: 'i2', targetIndex: 1, interfererIndex: 0, ratio: 0.5 }
			]
		});
		saveDraft(draft);
		expect(loadDraft()?.interferences).toEqual(draft.interferences);
	});

	it('loads a v3 draft saved before interferences existed with an empty list', () => {
		const { interferences: _omitted, ...older } = makeDraft();
		void _omitted;
		window.localStorage.setItem(DRAFT_KEY, JSON.stringify(older));
		expect(loadDraft()?.interferences).toEqual([]);
	});

	it('keeps a half-filled interference (ratio not entered yet) and drops malformed ones', () => {
		window.localStorage.setItem(
			DRAFT_KEY,
			JSON.stringify({
				...makeDraft(),
				interferences: [
					{ id: 'ok', targetIndex: 0, interfererIndex: 1, ratio: null },
					{ id: 'bad', targetIndex: 'x', interfererIndex: 1, ratio: 2 },
					'junk'
				]
			})
		);
		const loaded = loadDraft()?.interferences ?? [];
		expect(loaded.map((i) => i.id)).toEqual(['ok']);
		expect(loaded[0].ratio).toBeNaN();
	});

	it('clearDraft removes the stored draft', () => {
		saveDraft(makeDraft());
		clearDraft();
		expect(loadDraft()).toBeNull();
	});

	it('ignores a draft written by an older version', () => {
		window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...makeDraft(), version: 1 }));
		expect(loadDraft()).toBeNull();
	});

	it('returns null when nothing is stored', () => {
		expect(loadDraft()).toBeNull();
	});
});
