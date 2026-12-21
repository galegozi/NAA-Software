import { describe, expect, it } from 'vitest';

import type { CountData, Interference, IsotopeInfo, UnknownMaterial } from '$lib/types.js';
import {
	applyInterferences,
	correctCounts,
	getCorrectedCountsByTarget,
	invertRatio,
	confirmInterferenceRows,
	findInterferenceRowChanges,
	findRatioWarnings,
	getInterferenceBreakdown,
	parseInterferences,
	isUsableInterference,
	remapInterferencesAfterRemoval
} from './interferenceMath.ts';

function counts(net: number, sigma: number, background = 100): CountData {
	return {
		grossCounts: net + background,
		netCounts: net,
		uncertainty: sigma,
		grossCountsPositionalCorrectionFactor: 1,
		netCountsPositionalCorrectionFactor: 1,
		uncertaintyPositionalCorrectionFactor: 1
	};
}

function material(rows: CountData[]): UnknownMaterial {
	return {
		NETL_code: 'UNK-1',
		sampleName: 'Unknown',
		mass: 1,
		reactorPower: 1,
		irradiationTime: 60,
		irradiationEnd: '2026-01-01T00:00:00.000Z',
		measurementStartTime: '2026-01-01T00:10:00.000Z',
		decayTime: 600,
		liveTime: 30,
		realTime: 30,
		fluence: 1,
		counts: rows,
		irradiationType: 'total',
		dtType: undefined
	};
}

// Worked example. Row 0: isotope A's dirty peak, 1000 ± 40 net counts.
// Row 1: interfering isotope B's clean peak, 600 ± 30 net counts.
// B's clean:dirty ratio R = 2.0 ± 0.1, so B put 600 / 2 = 300 counts under
// A's peak and A's true counts are 1000 − 300 = 700.
// σ² = 40² + (30/2)² + (600·0.1/2²)² = 1600 + 225 + 225 = 2050 → σ ≈ 45.28.
const interference: Interference = {
	id: 'i1',
	targetIndex: 0,
	interfererIndex: 1,
	ratio: 2,
	ratioUncertainty: 0.1
};

describe('correctCounts', () => {
	it('subtracts clean / R and propagates uncertainty (worked example)', () => {
		const result = correctCounts(counts(1000, 40), [
			{ clean: counts(600, 30), ratio: 2, ratioUncertainty: 0.1 }
		]);
		expect(result.subtractedCounts).toBe(300);
		expect(result.netCounts).toBe(700);
		expect(result.uncertainty).toBeCloseTo(Math.sqrt(2050), 10);
	});

	it('keeps background (gross − net) unchanged', () => {
		const result = correctCounts(counts(1000, 40, 250), [{ clean: counts(600, 30), ratio: 2 }]);
		expect(result.grossCounts - result.netCounts).toBe(250);
	});

	it('treats a missing ratio uncertainty as exact', () => {
		const result = correctCounts(counts(1000, 40), [{ clean: counts(600, 30), ratio: 2 }]);
		expect(result.uncertainty).toBeCloseTo(Math.sqrt(1600 + 225), 10);
	});

	it('goes negative when the ratio is entered upside down', () => {
		// 1/R = 0.5 → 600 / 0.5 = 1200 subtracted from 1000.
		const result = correctCounts(counts(1000, 40), [{ clean: counts(600, 30), ratio: 0.5 }]);
		expect(result.netCounts).toBe(-200);
	});

	it('sums several interferences on one peak', () => {
		const result = correctCounts(counts(1000, 0), [
			{ clean: counts(600, 0), ratio: 2 },
			{ clean: counts(100, 0), ratio: 1 }
		]);
		expect(result.netCounts).toBe(600);
	});
});

describe('isUsableInterference', () => {
	it('rejects self-links and non-positive ratios', () => {
		expect(isUsableInterference(interference)).toBe(true);
		expect(isUsableInterference({ ...interference, interfererIndex: 0 })).toBe(false);
		expect(isUsableInterference({ ...interference, ratio: 0 })).toBe(false);
		expect(isUsableInterference({ ...interference, ratio: Number.NaN })).toBe(false);
	});
});

describe('applyInterferences', () => {
	it('replaces only the dirty row and leaves the input untouched', () => {
		const original = material([counts(1000, 40), counts(600, 30), counts(50, 5)]);
		const corrected = applyInterferences(original, [interference]);
		expect(corrected.counts[0].netCounts).toBe(700);
		expect(corrected.counts[1]).toBe(original.counts[1]);
		expect(corrected.counts[2]).toBe(original.counts[2]);
		expect(original.counts[0].netCounts).toBe(1000);
	});

	it('reads clean peaks uncorrected, so order does not matter', () => {
		const m = material([counts(1000, 0), counts(600, 0), counts(200, 0)]);
		const chain: Interference[] = [
			{ id: 'a', targetIndex: 0, interfererIndex: 1, ratio: 2 },
			{ id: 'b', targetIndex: 1, interfererIndex: 2, ratio: 1 }
		];
		const forward = getCorrectedCountsByTarget(m, chain);
		const reverse = getCorrectedCountsByTarget(m, [...chain].reverse());
		expect(forward.get(0)?.netCounts).toBe(700);
		expect(reverse.get(0)?.netCounts).toBe(700);
	});

	it('ignores unusable interferences and rows the material lacks', () => {
		const m = material([counts(1000, 40)]);
		expect(applyInterferences(m, [interference])).toBe(m);
	});
});

describe('invertRatio', () => {
	it('flips R and propagates its uncertainty', () => {
		const flipped = invertRatio(interference);
		expect(flipped.ratio).toBe(0.5);
		expect(flipped.ratioUncertainty).toBeCloseTo(0.025, 12);
	});
});

describe('remapInterferencesAfterRemoval', () => {
	it('reports links to the deleted row and shifts later rows down', () => {
		const usesRemoved: Interference = { id: 'r', targetIndex: 0, interfererIndex: 2, ratio: 2 };
		const list: Interference[] = [
			usesRemoved,
			{ id: 'after', targetIndex: 3, interfererIndex: 4, ratio: 2 },
			{ id: 'before', targetIndex: 0, interfererIndex: 1, ratio: 2 }
		];
		const { kept, removed } = remapInterferencesAfterRemoval(list, 2);
		expect(kept).toEqual([
			{ id: 'after', targetIndex: 2, interfererIndex: 3, ratio: 2 },
			{ id: 'before', targetIndex: 0, interfererIndex: 1, ratio: 2 }
		]);
		expect(removed).toEqual([{ interference: usesRemoved, deletedRole: 'clean' }]);
	});
});

function iso(elementName: string, isotopeName: string, energy: number, halfLife = 1): IsotopeInfo {
	return { elementName, isotopeName, energy, halfLife, linkedReference: 0, unit: 'days' };
}

describe('row change detection', () => {
	const rows = [iso('Cobalt', 'Co-60', 1332.5), iso('Europium', 'Eu-152', 1408)];
	const confirmed = confirmInterferenceRows(
		{ id: 'i1', targetIndex: 0, interfererIndex: 1, ratio: 2 },
		rows
	);

	it('is quiet while the rows match what was confirmed', () => {
		expect(findInterferenceRowChanges([confirmed], rows)).toEqual([]);
	});

	it('ignores half-life edits', () => {
		const edited = [iso('Cobalt', 'Co-60', 1332.5, 99), rows[1]];
		expect(findInterferenceRowChanges([confirmed], edited)).toEqual([]);
	});

	it('flags a row edited into a different peak, with before and after', () => {
		const edited = [iso('Cesium', 'Cs-137', 661.7), rows[1]];
		expect(findInterferenceRowChanges([confirmed], edited)).toEqual([
			{
				interferenceId: 'i1',
				role: 'dirty',
				rowIndex: 0,
				before: { elementName: 'Cobalt', isotopeName: 'Co-60', energy: 1332.5 },
				after: { elementName: 'Cesium', isotopeName: 'Cs-137', energy: 661.7 }
			}
		]);
	});

	it('flags an energy-only change on the clean row', () => {
		const edited = [rows[0], iso('Europium', 'Eu-152', 1112)];
		const changes = findInterferenceRowChanges([confirmed], edited);
		expect(changes.map((c) => [c.role, c.after?.energy])).toEqual([['clean', 1112]]);
	});

	it('flags a row that no longer exists', () => {
		const changes = findInterferenceRowChanges([confirmed], [rows[0]]);
		expect(changes.map((c) => [c.role, c.after])).toEqual([['clean', null]]);
	});

	it('clears once the user confirms the rows as they are now', () => {
		const edited = [iso('Cesium', 'Cs-137', 661.7), rows[1]];
		const reconfirmed = confirmInterferenceRows(confirmed, edited);
		expect(findInterferenceRowChanges([reconfirmed], edited)).toEqual([]);
	});
});

describe('findRatioWarnings', () => {
	const sample = (label: string, dirty: number, clean: number) => ({
		label,
		material: material([counts(dirty, 0), counts(clean, 0)])
	});
	const upsideDown: Interference = { id: 'i1', targetIndex: 0, interfererIndex: 1, ratio: 0.5 };

	it('is quiet when every material keeps positive counts', () => {
		expect(findRatioWarnings([interference], [sample('Unknown A', 1000, 600)])).toEqual([]);
	});

	it('flags an upside-down R and shows that inverting fixes it', () => {
		// R = 0.5: 600 / 0.5 = 1200 subtracted from 1000 → −200; with 1/R = 2 → 700.
		const [warning] = findRatioWarnings([upsideDown], [sample('Unknown A', 1000, 600)]);
		expect(warning.interferenceId).toBe('i1');
		expect(warning.accepted).toBe(false);
		expect(warning.inversionFixes).toBe(true);
		expect(warning.materials).toEqual([
			{
				materialLabel: 'Unknown A',
				dirtyNetCounts: 1000,
				subtractedCounts: 1200,
				correctedNetCounts: -200,
				correctedIfInverted: 700
			}
		]);
	});

	it('flags exactly zero, and only the materials that go ≤ 0', () => {
		const [warning] = findRatioWarnings(
			[{ ...interference, ratio: 1 }],
			[sample('Ref', 600, 600), sample('Unknown A', 1000, 600)]
		);
		expect(warning.materials.map((m) => m.materialLabel)).toEqual(['Ref']);
	});

	it('says when inverting would not help (the rows or counts are likely wrong)', () => {
		// Clean peak far bigger than the dirty one: 5000 / 2 and 5000 / 0.5 both exceed 1000.
		const [warning] = findRatioWarnings([interference], [sample('Unknown A', 1000, 5000)]);
		expect(warning.inversionFixes).toBe(false);
	});

	it('skips materials whose dirty peak has no counts entered yet', () => {
		expect(findRatioWarnings([upsideDown], [sample('Empty', 0, 600)])).toEqual([]);
	});

	it('stays marked accepted only while R equals the accepted value', () => {
		const accepted = { ...upsideDown, acceptedRatio: 0.5 };
		expect(findRatioWarnings([accepted], [sample('U', 1000, 600)])[0].accepted).toBe(true);
		const changed = { ...accepted, ratio: 0.4 };
		expect(findRatioWarnings([changed], [sample('U', 1000, 600)])[0].accepted).toBe(false);
	});

	it('round-trips acceptedRatio through parsing', () => {
		expect(parseInterferences([{ ...upsideDown, acceptedRatio: 0.5 }])[0].acceptedRatio).toBe(0.5);
	});
});

describe('getInterferenceBreakdown', () => {
	it('lists raw, subtracted and corrected counts per material, matching applyInterferences', () => {
		const m = material([counts(1000, 40), counts(600, 30)]);
		const [row] = getInterferenceBreakdown([interference], [{ label: 'Unknown A', material: m }]);
		expect(row.materialLabel).toBe('Unknown A');
		expect(row.targetIndex).toBe(0);
		expect(row.rawNetCounts).toBe(1000);
		expect(row.contributions).toEqual([
			{
				interferenceId: 'i1',
				interfererIndex: 1,
				cleanNetCounts: 600,
				ratio: 2,
				subtractedCounts: 300
			}
		]);
		expect(row.corrected.netCounts).toBe(applyInterferences(m, [interference]).counts[0].netCounts);
		expect(row.corrected.uncertainty).toBeCloseTo(Math.sqrt(2050), 10);
	});

	it('leaves out half-filled interferences', () => {
		const m = material([counts(1000, 40), counts(600, 30)]);
		expect(
			getInterferenceBreakdown(
				[{ ...interference, ratio: Number.NaN }],
				[{ label: 'U', material: m }]
			)
		).toEqual([]);
	});
});
