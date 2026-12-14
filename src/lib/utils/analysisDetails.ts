/**
 * Analysis-level details entered on the "Analysis details" page (after the
 * welcome screen): a free-text description, the reactor power level, and the
 * detector used.
 *
 * The power level also seeds each reference / unknown material's "Reactor
 * Power" field, and any disagreement between the analysis value and a
 * material's value (or between materials) is surfaced as a warning — in one
 * analysis they are almost always the same, so a mismatch is usually a typo.
 */

export type AnalysisDetails = {
	/** Longer free-text description of the analysis. */
	description: string;
	/** Reactor power level (kW), or `null` when not entered. */
	powerLevel: number | null;
	/** Detector name. */
	detector: string;
	/** Detector position (short code, usually 2–3 characters). */
	detectorPosition: string;
};

export const DETECTOR_POSITION_MAX_LENGTH = 10;

export const DEFAULT_ANALYSIS_DETAILS: AnalysisDetails = {
	description: '',
	powerLevel: null,
	detector: '',
	detectorPosition: ''
};

/** Normalise an unknown (e.g. persisted) value into `AnalysisDetails`. */
export function parseAnalysisDetails(value: unknown): AnalysisDetails {
	const raw = (value && typeof value === 'object' ? value : {}) as Partial<AnalysisDetails>;
	return {
		description: typeof raw.description === 'string' ? raw.description : '',
		powerLevel: isPowerSet(raw.powerLevel) ? raw.powerLevel : null,
		detector: typeof raw.detector === 'string' ? raw.detector : '',
		detectorPosition:
			typeof raw.detectorPosition === 'string'
				? raw.detectorPosition.slice(0, DETECTOR_POSITION_MAX_LENGTH)
				: ''
	};
}

/**
 * Is this a real power level? Materials default to `0`, and no analysis runs
 * at 0 kW, so `0` (like blank / non-numeric) counts as "not entered".
 */
export function isPowerSet(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Apply a (possibly changed) analysis power level to materials. A material
 * takes the new value when its own power is not entered yet, or when it still
 * holds the previous analysis value (i.e. it was auto-filled and never changed
 * by hand). Materials with their own, different value are left alone — that
 * disagreement is reported by {@link findPowerLevelDisagreement} instead.
 *
 * Returns the same array (and objects) when nothing changes.
 */
export function applyPowerLevel<T extends { reactorPower: number }>(
	materials: T[],
	previous: number | null,
	next: number | null
): T[] {
	if (!isPowerSet(next)) {
		return materials;
	}
	let changed = false;
	const out = materials.map((material) => {
		const own = material.reactorPower;
		const follows = !isPowerSet(own) || (isPowerSet(previous) && own === previous);
		if (follows && own !== next) {
			changed = true;
			return { ...material, reactorPower: next };
		}
		return material;
	});
	return changed ? out : materials;
}

export type PowerLevelSource = { label: string; power: number | null | undefined };

export type PowerLevelDisagreement = {
	/** Each distinct power level, with who uses it (analysis first, then in order). */
	values: { power: number; sources: string[] }[];
};

/**
 * `null` when every entered power level agrees (or fewer than two are entered);
 * otherwise the distinct values and who uses each. Blank / 0 values are ignored.
 */
export function findPowerLevelDisagreement(
	analysisPower: number | null,
	materials: PowerLevelSource[]
): PowerLevelDisagreement | null {
	const values: PowerLevelDisagreement['values'] = [];
	const add = (power: unknown, label: string) => {
		if (!isPowerSet(power)) return;
		const existing = values.find((entry) => entry.power === power);
		if (existing) {
			existing.sources.push(label);
		} else {
			values.push({ power, sources: [label] });
		}
	};
	add(analysisPower, 'Analysis details');
	for (const material of materials) {
		add(material.power, material.label);
	}
	return values.length > 1 ? { values } : null;
}
