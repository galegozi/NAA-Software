// Spectral interference correction by adaptive subtraction.
//
// An isotope's peak (the "dirty" peak) can contain counts from another isotope
// emitting at nearly the same energy. If that interfering isotope has a second,
// interference-free line (the "clean" peak), its contribution to the dirty peak
// is predicted from the clean peak and subtracted:
//
//   corrected net = dirty net − clean net / R
//
// where R is the interfering isotope's clean:dirty count ratio (R > 1 when its
// clean line is the stronger one). Both peaks come from the same spectrum, so
// live time, decay and dead time are shared and the subtraction is done on raw
// net counts, before any other correction.
//
// The subtracted counts are taken off gross counts too, so the background
// (gross − net) and therefore the detection limit are unchanged: interfering
// counts are signal from another isotope, not background.

import type {
	BaseMaterialInfo,
	CountData,
	Interference,
	InterferenceRowSnapshot,
	IsotopeInfo
} from '../types.js';

export interface CorrectedCounts {
	/** Net counts after subtraction (may be ≤ 0 when the ratio is wrong). */
	netCounts: number;
	/** Gross counts after subtraction (background is preserved). */
	grossCounts: number;
	/** Absolute 1σ uncertainty of the corrected net counts. */
	uncertainty: number;
	/** Counts removed from the dirty peak. */
	subtractedCounts: number;
}

function finite(value: number | undefined, fallback = 0): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** An interference is usable when it links two different rows with a ratio > 0. */
export function isUsableInterference(interference: Interference): boolean {
	const { targetIndex, interfererIndex, ratio } = interference;
	return (
		Number.isInteger(targetIndex) &&
		Number.isInteger(interfererIndex) &&
		targetIndex >= 0 &&
		interfererIndex >= 0 &&
		targetIndex !== interfererIndex &&
		Number.isFinite(ratio) &&
		ratio > 0
	);
}

/**
 * Subtract one or more interfering contributions from a dirty peak.
 *
 * Uncertainties add in quadrature: the dirty peak's own uncertainty, each clean
 * peak's uncertainty scaled by 1/R, and each ratio's uncertainty
 * (contribution C/R has σ = C·σR/R²).
 */
export function correctCounts(
	dirty: CountData,
	contributions: { clean: CountData; ratio: number; ratioUncertainty?: number }[]
): CorrectedCounts {
	let subtracted = 0;
	let variance = finite(dirty.uncertainty) ** 2;

	for (const { clean, ratio, ratioUncertainty } of contributions) {
		const cleanNet = finite(clean.netCounts);
		const cleanSigma = finite(clean.uncertainty);
		const ratioSigma = finite(ratioUncertainty);
		subtracted += cleanNet / ratio;
		variance += (cleanSigma / ratio) ** 2 + ((cleanNet * ratioSigma) / ratio ** 2) ** 2;
	}

	return {
		netCounts: finite(dirty.netCounts) - subtracted,
		grossCounts: finite(dirty.grossCounts) - subtracted,
		uncertainty: Math.sqrt(variance),
		subtractedCounts: subtracted
	};
}

/**
 * Corrected counts for every interfered row of one material, keyed by target
 * row index. Clean peaks are always read uncorrected, so the result does not
 * depend on the order interferences were added.
 */
export function getCorrectedCountsByTarget(
	material: BaseMaterialInfo,
	interferences: Interference[]
): Map<number, CorrectedCounts> {
	const byTarget = new Map<number, Interference[]>();
	for (const interference of interferences) {
		if (!isUsableInterference(interference)) continue;
		const { targetIndex, interfererIndex } = interference;
		if (!material.counts?.[targetIndex] || !material.counts?.[interfererIndex]) continue;
		const list = byTarget.get(targetIndex) ?? [];
		list.push(interference);
		byTarget.set(targetIndex, list);
	}

	const result = new Map<number, CorrectedCounts>();
	for (const [targetIndex, list] of byTarget) {
		result.set(
			targetIndex,
			correctCounts(
				material.counts[targetIndex],
				list.map((i) => ({
					clean: material.counts[i.interfererIndex],
					ratio: i.ratio,
					ratioUncertainty: i.ratioUncertainty
				}))
			)
		);
	}
	return result;
}

/**
 * A copy of the material with interfered peaks replaced by their corrected
 * counts, ready for the unchanged downstream math. The input is not modified.
 */
export function applyInterferences<T extends BaseMaterialInfo>(
	material: T,
	interferences: Interference[]
): T {
	const corrected = getCorrectedCountsByTarget(material, interferences);
	if (corrected.size === 0) return material;
	return {
		...material,
		counts: material.counts.map((count, index) => {
			const c = corrected.get(index);
			return c
				? {
						...count,
						netCounts: c.netCounts,
						grossCounts: c.grossCounts,
						uncertainty: c.uncertainty
					}
				: count;
		})
	};
}

/** The ratio flipped (1/R) with its uncertainty propagated (σ/R²). */
export function invertRatio(interference: Interference): Interference {
	const { ratio } = interference;
	const sigma = finite(interference.ratioUncertainty);
	return {
		...interference,
		ratio: 1 / ratio,
		ratioUncertainty: sigma ? sigma / ratio ** 2 : interference.ratioUncertainty
	};
}

/** Why an interference was removed when an isotope row was deleted. */
export interface RemovedInterference {
	interference: Interference;
	/** Which of its rows was deleted. */
	deletedRole: InterferenceRole;
}

export type InterferenceRole = 'dirty' | 'clean';

/**
 * Keep interferences pointing at the right rows after isotope row
 * `removedIndex` is deleted: higher row indices shift down by one, and entries
 * that used the removed row can no longer apply, so they are returned in
 * `removed` for the page to report rather than dropped silently.
 */
export function remapInterferencesAfterRemoval(
	interferences: Interference[],
	removedIndex: number
): { kept: Interference[]; removed: RemovedInterference[] } {
	const shift = (index: number) => (index > removedIndex ? index - 1 : index);
	const kept: Interference[] = [];
	const removed: RemovedInterference[] = [];
	for (const i of interferences) {
		if (i.targetIndex === removedIndex || i.interfererIndex === removedIndex) {
			removed.push({
				interference: i,
				deletedRole: i.targetIndex === removedIndex ? 'dirty' : 'clean'
			});
			continue;
		}
		kept.push({
			...i,
			targetIndex: shift(i.targetIndex),
			interfererIndex: shift(i.interfererIndex)
		});
	}
	return { kept, removed };
}

/** What a row is now, for remembering on an interference. */
export function snapshotRow(isotope: IsotopeInfo | undefined): InterferenceRowSnapshot | undefined {
	if (!isotope) return undefined;
	return {
		elementName: isotope.elementName ?? '',
		isotopeName: isotope.isotopeName ?? '',
		energy: isotope.energy
	};
}

function sameRow(a: InterferenceRowSnapshot, b: InterferenceRowSnapshot): boolean {
	return (
		a.elementName.trim() === b.elementName.trim() &&
		a.isotopeName.trim() === b.isotopeName.trim() &&
		a.energy === b.energy
	);
}

/** A linked row that no longer matches what the user confirmed. */
export interface InterferenceRowChange {
	interferenceId: string;
	role: InterferenceRole;
	rowIndex: number;
	before: InterferenceRowSnapshot;
	/** `null` when the row index no longer exists. */
	after: InterferenceRowSnapshot | null;
}

/**
 * Every interference row whose isotope or energy differs from what was
 * confirmed. Half-life edits are ignored: they do not change which peak a row
 * is. Rows with no remembered snapshot cannot be compared and are skipped.
 */
export function findInterferenceRowChanges(
	interferences: Interference[],
	isotopeInfo: IsotopeInfo[]
): InterferenceRowChange[] {
	const changes: InterferenceRowChange[] = [];
	for (const i of interferences) {
		const rows: [InterferenceRole, number, InterferenceRowSnapshot | undefined][] = [
			['dirty', i.targetIndex, i.targetRow],
			['clean', i.interfererIndex, i.interfererRow]
		];
		for (const [role, rowIndex, before] of rows) {
			if (!before) continue;
			const after = snapshotRow(isotopeInfo[rowIndex]) ?? null;
			if (!after || !sameRow(before, after)) {
				changes.push({ interferenceId: i.id, role, rowIndex, before, after });
			}
		}
	}
	return changes;
}

/**
 * The user has checked the link and it is right as it stands: remember the
 * rows as they are now, which clears the warning.
 */
export function confirmInterferenceRows(
	interference: Interference,
	isotopeInfo: IsotopeInfo[]
): Interference {
	return {
		...interference,
		targetRow: snapshotRow(isotopeInfo[interference.targetIndex]),
		interfererRow: snapshotRow(isotopeInfo[interference.interfererIndex])
	};
}

/**
 * Normalise an unknown (e.g. persisted) value into a list of interferences.
 * Malformed entries are dropped; a ratio that is not a number becomes NaN so an
 * incomplete row the user is still filling in survives a reload.
 */
export function parseInterferences(value: unknown): Interference[] {
	if (!Array.isArray(value)) return [];
	const result: Interference[] = [];
	for (const raw of value) {
		if (!raw || typeof raw !== 'object') continue;
		const r = raw as Record<string, unknown>;
		if (typeof r.id !== 'string') continue;
		if (!Number.isInteger(r.targetIndex) || !Number.isInteger(r.interfererIndex)) continue;
		const ratio = typeof r.ratio === 'number' ? r.ratio : Number.NaN;
		const entry: Interference = {
			id: r.id,
			targetIndex: r.targetIndex as number,
			interfererIndex: r.interfererIndex as number,
			ratio
		};
		if (typeof r.ratioUncertainty === 'number' && Number.isFinite(r.ratioUncertainty)) {
			entry.ratioUncertainty = r.ratioUncertainty;
		}
		if (typeof r.acceptedRatio === 'number' && Number.isFinite(r.acceptedRatio)) {
			entry.acceptedRatio = r.acceptedRatio;
		}
		const targetRow = parseSnapshot(r.targetRow);
		if (targetRow) entry.targetRow = targetRow;
		const interfererRow = parseSnapshot(r.interfererRow);
		if (interfererRow) entry.interfererRow = interfererRow;
		result.push(entry);
	}
	return result;
}

function parseSnapshot(value: unknown): InterferenceRowSnapshot | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const v = value as Record<string, unknown>;
	if (typeof v.elementName !== 'string' || typeof v.isotopeName !== 'string') return undefined;
	if (typeof v.energy !== 'number') return undefined;
	return { elementName: v.elementName, isotopeName: v.isotopeName, energy: v.energy };
}

/** One material in which an interference leaves the dirty peak with ≤ 0 counts. */
export interface SuspiciousCorrection {
	materialLabel: string;
	/** Dirty-peak net counts as entered. */
	dirtyNetCounts: number;
	/** Counts this interference subtracts with R as entered. */
	subtractedCounts: number;
	/** Dirty-peak net counts after every interference on it is applied. */
	correctedNetCounts: number;
	/** The same, if this interference's R were inverted (1/R). */
	correctedIfInverted: number;
}

export interface RatioWarning {
	interferenceId: string;
	/** The user has confirmed the current R despite the warning. */
	accepted: boolean;
	materials: SuspiciousCorrection[];
	/** Inverting R would leave every listed material with counts > 0. */
	inversionFixes: boolean;
}

/**
 * Interferences whose subtraction leaves a dirty peak with zero or negative
 * net counts — i.e. a computed concentration ≤ 0 — in at least one material.
 * The usual cause is R entered upside down (dirty:clean instead of
 * clean:dirty). Materials whose dirty peak has no counts entered yet (≤ 0) are
 * skipped: there is nothing to judge.
 */
export function findRatioWarnings(
	interferences: Interference[],
	materials: { label: string; material: BaseMaterialInfo }[]
): RatioWarning[] {
	const warnings: RatioWarning[] = [];
	for (const interference of interferences) {
		if (!isUsableInterference(interference)) continue;
		const inverted = interferences.map((i) => (i.id === interference.id ? invertRatio(i) : i));
		const suspicious: SuspiciousCorrection[] = [];
		for (const { label, material } of materials) {
			const dirty = material.counts?.[interference.targetIndex];
			const clean = material.counts?.[interference.interfererIndex];
			if (!dirty || !clean || !(finite(dirty.netCounts) > 0)) continue;
			const corrected = getCorrectedCountsByTarget(material, interferences).get(
				interference.targetIndex
			);
			if (!corrected || corrected.netCounts > 0) continue;
			const ifInverted = getCorrectedCountsByTarget(material, inverted).get(
				interference.targetIndex
			);
			suspicious.push({
				materialLabel: label,
				dirtyNetCounts: finite(dirty.netCounts),
				subtractedCounts: finite(clean.netCounts) / interference.ratio,
				correctedNetCounts: corrected.netCounts,
				correctedIfInverted: ifInverted?.netCounts ?? Number.NaN
			});
		}
		if (suspicious.length === 0) continue;
		warnings.push({
			interferenceId: interference.id,
			accepted: interference.acceptedRatio === interference.ratio,
			materials: suspicious,
			inversionFixes: suspicious.every((m) => m.correctedIfInverted > 0)
		});
	}
	return warnings;
}

/** One interference's share of a dirty peak in one material. */
export interface BreakdownContribution {
	interferenceId: string;
	interfererIndex: number;
	cleanNetCounts: number;
	ratio: number;
	subtractedCounts: number;
}

/** How one dirty peak in one material was corrected, for display. */
export interface BreakdownRow {
	materialLabel: string;
	targetIndex: number;
	rawNetCounts: number;
	rawUncertainty: number;
	contributions: BreakdownContribution[];
	corrected: CorrectedCounts;
}

/**
 * Every applied correction, per dirty peak and material, in the order the
 * materials are given. Uses the same rules as {@link applyInterferences}, so
 * the table always matches what the results were computed from.
 */
export function getInterferenceBreakdown(
	interferences: Interference[],
	materials: { label: string; material: BaseMaterialInfo }[]
): BreakdownRow[] {
	const rows: BreakdownRow[] = [];
	for (const { label, material } of materials) {
		const corrected = getCorrectedCountsByTarget(material, interferences);
		for (const [targetIndex, result] of [...corrected].sort((a, b) => a[0] - b[0])) {
			const dirty = material.counts[targetIndex];
			rows.push({
				materialLabel: label,
				targetIndex,
				rawNetCounts: finite(dirty.netCounts),
				rawUncertainty: finite(dirty.uncertainty),
				contributions: interferences
					.filter(
						(i) =>
							isUsableInterference(i) &&
							i.targetIndex === targetIndex &&
							!!material.counts[i.interfererIndex]
					)
					.map((i) => {
						const cleanNet = finite(material.counts[i.interfererIndex].netCounts);
						return {
							interferenceId: i.id,
							interfererIndex: i.interfererIndex,
							cleanNetCounts: cleanNet,
							ratio: i.ratio,
							subtractedCounts: cleanNet / i.ratio
						};
					}),
				corrected: result
			});
		}
	}
	return rows;
}
