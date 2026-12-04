/**
 * Worked, step-by-step calculation for one result (one isotope in one unknown),
 * for the Review step's "Calculation details" panel.
 *
 * Every number shown here comes from the same NAAMath functions that produce
 * the results table — this module only lays them out with the formula and the
 * substituted values, so the panel can never drift from the real result.
 *
 * Formula / value strings use a tiny markup understood by `MathText.svelte`:
 * `_{…}` is a subscript and `^{…}` a superscript (both may nest).
 */
import type { IsotopeInfo, ReferenceMaterial, UnknownMaterial } from '$lib/types.js';
import type { FissionResult } from './fissionResults.js';
import { getAll as isoGA } from '../NAAMath/isotopeMath.ts';
import { getAll as matGA } from '../NAAMath/MaterialMath.ts';
import { getAll as matIsoGA } from '../NAAMath/MaterialIsotopeMath.ts';
import { getAll as MMGA } from '../NAAMath/MultiMaterialMath.ts';
import { getAll as everythingGA } from '../NAAMath/everythingMath.ts';
import { roundResult, roundToMatch } from './naaUtils.js';

export type CalcRow = {
	/** Plain-language name of the quantity. */
	quantity: string;
	/** The general formula, e.g. `λ = ln 2 / T_{½}`. */
	formula: string;
	/** The formula with this analysis's numbers substituted in. */
	substituted: string;
	/** The value (with unit), as markup. */
	result: string;
	/** Optional one-line explanation shown under the quantity. */
	note?: string;
	/** Highlight as a key result of its section. */
	emphasis?: boolean;
};

export type CalcSection = {
	id: string;
	title: string;
	intro: string;
	rows: CalcRow[];
	/** Extra notes rendered under the table (plain text). */
	footnotes?: string[];
	/** Optional bar breakdown of how much each term contributes (shares sum to 1). */
	shares?: { label: string; share: number; value: string }[];
};

export type WorkedCalculation = {
	sections: CalcSection[];
	/** The value reported in the results table, exactly as shown there. */
	reported: {
		value: number;
		uncertainty: number;
		unitLabel: string;
		fissionCorrected: boolean;
	};
};

export type WorkedCalculationInput = {
	/** Nuclear data actually used in the math (proxy-substituted, if any). */
	isotope: IsotopeInfo;
	isotopeIndex: number;
	isotopeLabel: string;
	/** Label of the isotope whose nuclear data stands in, when measured by proxy. */
	proxyLabel: string | null;
	reference: ReferenceMaterial;
	referenceLabel: string;
	unknown: UnknownMaterial;
	unknownLabel: string;
	/** Fission-interference result for this (isotope, unknown), if a correction was chosen. */
	fission?: FissionResult;
	/** Plain-language source of the Ba-140 half-life (La-140 special correction only). */
	bariumSource?: string;
};

// ---------------------------------------------------------------------------
// Number formatting

const SUPERSCRIPT_MINUS = '−';

/**
 * Human-friendly number: 6 significant figures, scientific notation (as
 * `× 10^{n}` markup) outside 0.001 – 1,000,000. Trailing zeros trimmed.
 */
export function fmt(value: number | null | undefined, digits = 6): string {
	if (value === null || value === undefined || Number.isNaN(value)) {
		return '—';
	}
	if (!Number.isFinite(value)) {
		return value > 0 ? '∞' : `${SUPERSCRIPT_MINUS}∞`;
	}
	if (value === 0) {
		return '0';
	}
	const abs = Math.abs(value);
	const sign = value < 0 ? SUPERSCRIPT_MINUS : '';
	if (abs >= 1e-3 && abs < 1e6) {
		return sign + trimZeros(abs.toPrecision(digits));
	}
	const [mantissa, exponent] = abs.toExponential(digits - 1).split('e');
	const exp = Number(exponent);
	return `${sign}${trimZeros(mantissa)} × 10^{${exp < 0 ? SUPERSCRIPT_MINUS : ''}${Math.abs(exp)}}`;
}

function trimZeros(text: string): string {
	return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Percentage with 3 significant figures. */
export function pct(value: number): string {
	return Number.isFinite(value) ? `${fmt(value, 3)} %` : '—';
}

/** Wrap a negative formatted number in parentheses so substitutions read correctly. */
function paren(text: string): string {
	return text.startsWith(SUPERSCRIPT_MINUS) ? `(${text})` : text;
}

export function concentrationUnitLabel(unit: string | undefined): string {
	return unit === 'ppm' ? 'µg/g' : unit === 'percentage' ? '%' : (unit ?? '');
}

export const DEAD_TIME_MODEL_LABELS: Record<string, string> = {
	short: 'Short-lived (decay during dead time)',
	simple: 'Simple (decay during counting)',
	mixed: 'Mixed (deprecated)',
	none: 'None — raw net counts used'
};

export function deadTimeModelLabel(dtType: string | undefined): string {
	return DEAD_TIME_MODEL_LABELS[dtType ?? 'none'] ?? String(dtType);
}

function factorOr1(value: number | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 1;
}

// ---------------------------------------------------------------------------

type Side = {
	key: 'R' | 'U';
	label: string;
	material: ReferenceMaterial | UnknownMaterial;
};

/** Build the worked calculation. Pure — safe to call from a `$derived`. */
export function buildWorkedCalculation(input: WorkedCalculationInput): WorkedCalculation {
	const { isotope, isotopeIndex: i, reference, unknown, fission } = input;
	const iso = isoGA(isotope);
	const λ = iso.decayConstant;
	const sides: Side[] = [
		{ key: 'R', label: `reference (${input.referenceLabel})`, material: reference },
		{ key: 'U', label: `unknown (${input.unknownLabel})`, material: unknown }
	];
	const mat = { R: matGA(reference), U: matGA(unknown) };
	const matIso = { R: matIsoGA(reference, isotope, i), U: matIsoGA(unknown, isotope, i) };
	const multi = MMGA(reference, unknown);
	const everything = everythingGA(reference, unknown, isotope, i);
	const unit = reference.concentrationUnits?.[i];
	const unitLabel = concentrationUnitLabel(unit);
	const sections: CalcSection[] = [];

	// 1. Nuclear data ---------------------------------------------------------
	sections.push({
		id: 'nuclear',
		title: 'Nuclear data',
		intro: input.proxyLabel
			? `This result is reported for ${input.isotopeLabel}, but it is measured through ${input.proxyLabel}, so that isotope's half-life is used below.`
			: `Half-life of ${input.isotopeLabel}, converted to seconds, and its decay constant.`,
		rows: [
			{
				quantity: 'Half-life in seconds',
				formula: 'T_{½}',
				substituted:
					isotope.unit === 'seconds'
						? `${fmt(isotope.halfLife)} s`
						: `${fmt(isotope.halfLife)} ${isotope.unit} → seconds`,
				result: `${fmt(iso.halfLifeSeconds)} s`
			},
			{
				quantity: 'Decay constant',
				formula: 'λ = ln 2 / T_{½}',
				substituted: `0.693147 / ${fmt(iso.halfLifeSeconds)} s`,
				result: `${fmt(λ)} s^{${SUPERSCRIPT_MINUS}1}`,
				emphasis: true
			}
		]
	});

	// 2. Counts ---------------------------------------------------------------
	const countRows: CalcRow[] = [];
	for (const side of sides) {
		const c = side.material.counts?.[i];
		const net = c?.netCounts ?? 0;
		const pNet = factorOr1(c?.netCountsPositionalCorrectionFactor);
		const pUnc = factorOr1(c?.uncertaintyPositionalCorrectionFactor);
		const m = side.material;
		countRows.push(
			{
				quantity: `Net counts used — ${side.label}`,
				formula: `N_{${side.key}} = N_{net} × P_{net}`,
				substituted: `${fmt(net)} × ${fmt(pNet)}`,
				result: `${fmt(net * pNet)} counts`,
				note: pNet === 1 ? 'P = positional correction factor (1 = none).' : undefined
			},
			{
				quantity: `Dead time — ${side.label}`,
				formula: 't_{dead} = t_{real} − t_{live}',
				substituted: `${fmt(m.realTime)} s − ${fmt(m.liveTime)} s`,
				result: `${fmt(mat[side.key].deadTime)} s (${pct(mat[side.key].deadTimeFraction * 100)} of real time)`
			},
			{
				quantity: `Counting uncertainty — ${side.label}`,
				formula: `σ_{${side.key}} = (σ_{counts} × P_{σ}) / N_{${side.key}} × 100`,
				substituted: `(${fmt(c?.uncertainty ?? 0)} × ${fmt(pUnc)}) / ${fmt(net * pNet)} × 100`,
				result: pct(mat[side.key].countUncertaintyPercent[i])
			}
		);
	}
	sections.push({
		id: 'counts',
		title: 'Counts and counting time',
		intro:
			'The peak counts for this gamma line in each sample, and how long the detector was busy.',
		rows: countRows
	});

	// 3. Activation and decay -------------------------------------------------
	const timingRows: CalcRow[] = [];
	for (const side of sides) {
		const m = side.material;
		timingRows.push({
			quantity: `Saturation factor — ${side.label}`,
			formula: `S_{${side.key}} = 1 − e^{−λ · t_{irr}}`,
			substituted: `1 − e^{−${fmt(λ)} × ${fmt(m.irradiationTime)}}`,
			result: fmt(matIso[side.key].saturationFactor),
			note: 'Fraction of the maximum (saturation) activity reached during irradiation.'
		});
	}
	for (const side of sides) {
		const m = side.material;
		timingRows.push({
			quantity: `Decay factor — ${side.label}`,
			formula: `D_{${side.key}} = e^{−λ · t_{decay}}`,
			substituted: `e^{−${fmt(λ)} × ${fmt(m.decayTime)}}`,
			result: fmt(matIso[side.key].decayCorrectionFactor),
			note: 'Fraction of the activity left between end of irradiation and start of counting.'
		});
	}
	sections.push({
		id: 'timing',
		title: 'Irradiation and decay',
		intro:
			'How much activity built up during irradiation, and how much decayed before counting started.',
		rows: timingRows
	});

	// 4. Dead-time / counting-decay correction --------------------------------
	const dtRows: CalcRow[] = [];
	for (const side of sides) {
		dtRows.push(
			deadTimeRow(side, λ, mat[side.key].deadTime, matIso[side.key].funcDeadTimeCorrection, i)
		);
	}
	sections.push({
		id: 'deadtime',
		title: 'Corrected counts',
		intro:
			'The net counts are corrected for decay during counting and dead time, using the model chosen for each sample.',
		rows: dtRows
	});

	// 5. Comparison -----------------------------------------------------------
	const knownConc = reference.knownConcentration?.[i] ?? 0;
	sections.push({
		id: 'comparison',
		title: 'Comparing the unknown to the reference',
		intro:
			'Each correction is a ratio between the reference and the unknown. Their product, k, converts the reference’s certified concentration into the unknown’s.',
		rows: [
			{
				quantity: 'Count ratio',
				formula: 'A_{U} / A_{R}',
				substituted: `${fmt(matIso.U.funcDeadTimeCorrection)} / ${fmt(matIso.R.funcDeadTimeCorrection)}`,
				result: fmt(everything.deadTimeCorrectionRatio)
			},
			{
				quantity: 'Saturation ratio',
				formula: 'S_{R} / S_{U}',
				substituted: `${fmt(matIso.R.saturationFactor)} / ${fmt(matIso.U.saturationFactor)}`,
				result: fmt(everything.saturationFactorRatio)
			},
			{
				quantity: 'Decay ratio',
				formula: 'D_{R} / D_{U}',
				substituted: `${fmt(matIso.R.decayCorrectionFactor)} / ${fmt(matIso.U.decayCorrectionFactor)}`,
				result: fmt(everything.decayCorrectionFactorRatio)
			},
			{
				quantity: 'Mass ratio',
				formula: 'm_{R} / m_{U}',
				substituted: `${fmt(reference.mass)} g / ${fmt(unknown.mass)} g`,
				result: fmt(multi.massCorrection)
			},
			{
				quantity: 'Fluence ratio',
				formula: 'Φ_{R} / Φ_{U}',
				substituted: `${fmt(reference.fluence)} / ${fmt(unknown.fluence)}`,
				result: fmt(multi.fluenceCorrection)
			},
			{
				quantity: 'Combined correction factor',
				formula:
					'k = (A_{U}/A_{R}) · (S_{R}/S_{U}) · (D_{R}/D_{U}) · (m_{R}/m_{U}) · (Φ_{R}/Φ_{U})',
				substituted: [
					everything.deadTimeCorrectionRatio,
					everything.saturationFactorRatio,
					everything.decayCorrectionFactorRatio,
					multi.massCorrection,
					multi.fluenceCorrection
				]
					.map((v) => paren(fmt(v)))
					.join(' × '),
				result: fmt(everything.combinedCorrectionFactor),
				emphasis: true
			}
		]
	});

	// 6. Concentration + uncertainty -----------------------------------------
	const knownUnc = reference.knownUncertainty?.[i] ?? 0;
	const certPct = knownConc > 0 ? (knownUnc / knownConc) * 100 : 0;
	const refPct = finiteOr0(mat.R.countUncertaintyPercent[i]);
	const unkPct = finiteOr0(mat.U.countUncertaintyPercent[i]);
	const variance = refPct ** 2 + unkPct ** 2 + certPct ** 2;
	sections.push({
		id: 'concentration',
		title: 'Concentration and uncertainty',
		intro: `The unknown’s concentration is k times the reference’s certified value. The uncertainty combines three independent percentage uncertainties in quadrature.`,
		rows: [
			{
				quantity: 'Concentration in the unknown',
				formula: 'C_{U} = k × C_{R}',
				substituted: `${fmt(everything.combinedCorrectionFactor)} × ${fmt(knownConc)} ${unitLabel}`,
				result: `${fmt(everything.unknownConcentration)} ${unitLabel}`,
				emphasis: true
			},
			{
				quantity: 'Certified-value uncertainty',
				formula: 'σ_{cert} = σ_{C_{R}} / C_{R} × 100',
				substituted: `${fmt(knownUnc)} / ${fmt(knownConc)} × 100`,
				result: pct(certPct)
			},
			{
				quantity: 'Total relative uncertainty',
				formula: 'σ = √(σ_{R}^{2} + σ_{U}^{2} + σ_{cert}^{2})',
				substituted: `√(${fmt(refPct, 4)}^{2} + ${fmt(unkPct, 4)}^{2} + ${fmt(certPct, 4)}^{2})`,
				result: pct(everything.unknownConcentrationUncertainty)
			},
			{
				quantity: 'Absolute uncertainty',
				formula: 'σ_{abs} = σ / 100 × C_{U}',
				substituted: `${fmt(everything.unknownConcentrationUncertainty, 4)} / 100 × ${fmt(everything.unknownConcentration)}`,
				result: `± ${fmt(everything.unknownConcentrationUncertaintyAbsolute)} ${unitLabel}`,
				emphasis: true
			}
		],
		shares:
			variance > 0
				? [
						{
							label: 'Reference counting (σ_{R})',
							share: refPct ** 2 / variance,
							value: pct(refPct)
						},
						{
							label: 'Unknown counting (σ_{U})',
							share: unkPct ** 2 / variance,
							value: pct(unkPct)
						},
						{
							label: 'Certified value (σ_{cert})',
							share: certPct ** 2 / variance,
							value: pct(certPct)
						}
					]
				: undefined,
		footnotes: [
			'The bars show each term’s share of the total variance (its square divided by the sum of squares) — the biggest bar is what limits your precision.'
		]
	});

	// 7. Detection limit ------------------------------------------------------
	const cu = unknown.counts?.[i];
	const gross = cu?.grossCounts ?? 0;
	const pGross = factorOr1(cu?.grossCountsPositionalCorrectionFactor);
	const net = cu?.netCounts ?? 0;
	const pNet = factorOr1(cu?.netCountsPositionalCorrectionFactor);
	const background = mat.U.backgroundCounts[i];
	const ld = mat.U.detectionLimit[i];
	sections.push({
		id: 'detection',
		title: 'Detection limit (unknown)',
		intro:
			'Currie’s detection limit from the background under the peak, scaled to a concentration.',
		rows: [
			{
				quantity: 'Background counts',
				formula: 'B = G × P_{gross} − N_{net} × P_{net}',
				substituted: `${fmt(gross)} × ${fmt(pGross)} − ${fmt(net)} × ${fmt(pNet)}`,
				result: `${fmt(background)} counts`
			},
			{
				quantity: 'Detection limit in counts',
				formula: 'L_{D} = 2.71 + 4.65 √B',
				substituted: `2.71 + 4.65 × √${fmt(background)}`,
				result: `${fmt(ld)} counts`
			},
			{
				quantity: 'Detection limit as concentration',
				formula: 'C_{DL} = C_{U} × L_{D} / N_{U}',
				substituted: `${fmt(everything.unknownConcentration)} × ${fmt(ld)} / ${fmt(net * pNet)}`,
				result: `${fmt(everything.concentrationDetectionLimit)} ${unitLabel}`,
				emphasis: true
			}
		]
	});

	// 8. Fission interference -------------------------------------------------
	const fissionApplied = Boolean(fission?.applied);
	if (fission) {
		sections.push(fissionSection(fission, input.bariumSource));
	}

	const value = fissionApplied ? fission!.corrected : everything.unknownConcentration;
	const uncertainty = fissionApplied
		? fission!.correctedUncertaintyAbsolute
		: everything.unknownConcentrationUncertaintyAbsolute;
	return {
		sections,
		reported: {
			value: roundResult(value),
			uncertainty: roundToMatch(uncertainty, value),
			unitLabel,
			fissionCorrected: fissionApplied
		}
	};
}

function finiteOr0(value: number | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function deadTimeRow(
	side: Side,
	λ: number,
	deadTime: number,
	corrected: number,
	i: number
): CalcRow {
	const m = side.material;
	const c = m.counts?.[i];
	const N = (c?.netCounts ?? 0) * factorOr1(c?.netCountsPositionalCorrectionFactor);
	const A = `A_{${side.key}}`;
	const base = { quantity: `Corrected counts — ${side.label}`, result: fmt(corrected) };
	switch (m.dtType) {
		case 'simple':
			return {
				...base,
				note: `Model: ${deadTimeModelLabel(m.dtType)}.`,
				formula: `${A} = N / (1 − e^{−λ · t_{live}})`,
				substituted: `${fmt(N)} / (1 − e^{−${fmt(λ)} × ${fmt(m.liveTime)}})`
			};
		case 'short':
			return {
				...base,
				note:
					deadTime === 0
						? `Model: ${deadTimeModelLabel(m.dtType)}. Dead time is 0, so this model gives 0.`
						: `Model: ${deadTimeModelLabel(m.dtType)}.`,
				formula: `${A} = (e^{λ · t_{dead}} − 1) · (N / t_{dead}) / (1 − e^{−λ · t_{live}})`,
				substituted: `(e^{${fmt(λ)} × ${fmt(deadTime)}} − 1) × (${fmt(N)} / ${fmt(deadTime)}) / (1 − e^{−${fmt(λ)} × ${fmt(m.liveTime)}})`
			};
		case 'mixed':
			return {
				...base,
				note: `Model: ${deadTimeModelLabel(m.dtType)}.`,
				formula: `${A} = N · λ · (t_{real} / t_{live}) / (1 − e^{−λ · t_{real}})`,
				substituted: `${fmt(N)} × ${fmt(λ)} × (${fmt(m.realTime)} / ${fmt(m.liveTime)}) / (1 − e^{−${fmt(λ)} × ${fmt(m.realTime)}})`
			};
		default:
			return {
				...base,
				note: 'No dead-time model chosen, so the net counts are used as-is.',
				formula: `${A} = N`,
				substituted: fmt(N)
			};
	}
}

function fissionSection(r: FissionResult, bariumSource: string | undefined): CalcSection {
	const u = concentrationUnitLabel(r.unit);
	const parent = r.fissileElementLabel;
	const intro = `Fission of ${parent} also produces this isotope, inflating the counts in both the reference (S) and the unknown (U). This removes that contribution.`;
	if (!r.applied) {
		return {
			id: 'fission',
			title: 'Fission-interference correction — not applied',
			intro,
			rows: [],
			footnotes: [r.note || 'The correction could not be calculated.']
		};
	}

	const rows: CalcRow[] = [];
	const la = r.lanthanumInputs;
	if (r.isLanthanum && la) {
		rows.push(
			{
				quantity: 'Ba-140 decay constant',
				formula: 'λ_{Ba} = ln 2 / T_{½}(Ba-140)',
				substituted: `ln 2 / ${fmt(Math.LN2 / la.lambdaBa)} s`,
				result: `${fmt(la.lambdaBa)} s^{−1}`,
				note: bariumSource ? `Half-life from: ${bariumSource}.` : undefined
			},
			{
				quantity: 'La-140 decay constant',
				formula: 'λ_{La} = ln 2 / T_{½}(La-140)',
				substituted: `ln 2 / ${fmt(Math.LN2 / la.lambdaLa)} s`,
				result: `${fmt(la.lambdaLa)} s^{−1}`
			}
		);
		for (const [key, m, t, f] of [
			['S', la.halfIrradiationStandard, la.decayTimeStandard, r.fStandard],
			['U', la.halfIrradiationUnknown, la.decayTimeUnknown, r.f]
		] as const) {
			rows.push({
				quantity: `Fission factor for the ${key === 'S' ? 'reference' : 'unknown'}`,
				formula: `f_{${key}} = A · [e^{−λ_{Ba} m} − e^{−λ_{La} m}] · e^{λ_{La} t}`,
				substituted: `${fmt(r.baseFactor)} × [e^{−${fmt(la.lambdaBa)} × ${fmt(m)}} − e^{−${fmt(la.lambdaLa)} × ${fmt(m)}}] × e^{${fmt(la.lambdaLa)} × ${fmt(t)}}`,
				result: fmt(f),
				note: `m = half the irradiation time (${fmt(m)} s), t = decay time (${fmt(t)} s).`
			});
		}
	} else {
		rows.push({
			quantity: 'Fission factor',
			formula: 'f_{S} = f_{U} = f',
			substituted: fmt(r.baseFactor),
			result: fmt(r.baseFactor),
			note: 'A flat factor: the same for the reference and the unknown.'
		});
	}

	const contribution = r.corrected - r.uncorrected;
	rows.push(
		{
			quantity: 'Uncorrected concentration',
			formula: 'k × C_{target}^{S}',
			substituted: `${fmt(r.k)} × ${fmt(r.cTargetStandard)} ${u}`,
			result: `${fmt(r.uncorrected)} ${u}`
		},
		{
			quantity: 'Corrected concentration',
			formula: `C_{target}^{U} = k · (C_{target}^{S} + f_{S} · C_{${r.fissileSymbol}}^{S}) − f_{U} · C_{${r.fissileSymbol}}^{U}`,
			substituted: `${fmt(r.k)} × (${fmt(r.cTargetStandard)} + ${fmt(r.fStandard)} × ${fmt(r.cFissileStandard)}) − ${fmt(r.f)} × ${fmt(r.cFissileUnknown)}`,
			result: `${fmt(r.corrected)} ${u}`,
			emphasis: true
		},
		{
			quantity: 'Fission contribution removed',
			formula: 'corrected − uncorrected',
			substituted: `${fmt(r.corrected)} − ${fmt(r.uncorrected)}`,
			result: `${fmt(contribution)} ${u} (${pct((contribution / r.uncorrected) * 100)})`
		}
	);

	const relT = r.relTarget * 100;
	const relF = r.relFissile * 100;
	const relA = r.relFactor * 100;
	rows.push(
		{
			quantity: 'Uncertainty of the uncorrected result',
			formula: 'σ_{target}',
			substituted: 'from “Concentration and uncertainty” above',
			result: pct(relT)
		},
		{
			quantity: `Uncertainty of ${parent} in the unknown`,
			formula: `σ_{${r.fissileSymbol}}`,
			substituted:
				r.fissileUnknownSource === 'analysed'
					? `from your analysed ${parent} result`
					: r.fissileUnknownSource === 'manual'
						? 'from the uncertainty you typed in'
						: '—',
			result: pct(relF)
		},
		{
			quantity: 'Uncertainty of the fission factor',
			formula: 'σ_{f} = σ_{A} / A × 100',
			substituted:
				r.baseFactorUncertainty > 0
					? `${fmt(r.baseFactorUncertainty)} / ${fmt(r.baseFactor)} × 100`
					: 'no uncertainty given',
			result: pct(relA)
		},
		{
			quantity: 'Total relative uncertainty',
			formula: `σ = √(σ_{target}^{2} + σ_{${r.fissileSymbol}}^{2} + σ_{f}^{2})`,
			substituted: `√(${fmt(relT, 4)}^{2} + ${fmt(relF, 4)}^{2} + ${fmt(relA, 4)}^{2})`,
			result: pct(r.correctedUncertaintyPercent)
		},
		{
			quantity: 'Absolute uncertainty',
			formula: 'σ_{abs} = σ / 100 × |C_{target}^{U}|',
			substituted: `${fmt(r.correctedUncertaintyPercent, 4)} / 100 × ${fmt(Math.abs(r.corrected))}`,
			result: `± ${fmt(r.correctedUncertaintyAbsolute)} ${u}`,
			emphasis: true
		}
	);

	const variance = relT ** 2 + relF ** 2 + relA ** 2;
	const footnotes = [
		`${parent} in the reference: ${sourceText(r.fissileStandardSource, 'standard')}. ${parent} in the unknown: ${sourceText(r.fissileUnknownSource, 'unknown')}.`,
		'How the corrected uncertainty is combined: each of the three percentages is applied to the whole corrected value. So the percentage uncertainty of the ' +
			`${parent} result and of the fission factor are carried in full, even when the fission contribution is only a small part of the result.`
	];
	if (r.isLanthanum) {
		footnotes.push(
			'For La-140, the fission factor’s percentage uncertainty is the one entered for the constant A. The Ba-140 and La-140 half-lives are treated as exact.'
		);
	}
	return {
		id: 'fission',
		title: r.isLanthanum
			? 'Fission-interference correction (La-140 special: Ba-140 in-growth)'
			: 'Fission-interference correction',
		intro,
		rows,
		footnotes,
		shares:
			variance > 0
				? [
						{
							label: 'Uncorrected result (σ_{target})',
							share: relT ** 2 / variance,
							value: pct(relT)
						},
						{
							label: `${parent} in the unknown (σ_{${r.fissileSymbol}})`,
							share: relF ** 2 / variance,
							value: pct(relF)
						},
						{ label: 'Fission factor (σ_{f})', share: relA ** 2 / variance, value: pct(relA) }
					]
				: undefined
	};
}

function sourceText(source: string | null, side: 'standard' | 'unknown'): string {
	switch (source) {
		case 'reference':
			return 'the reference material’s certified value';
		case 'analysed':
			return 'your analysed result for this unknown';
		case 'manual':
			return side === 'standard' ? 'typed in by hand' : 'typed in by hand for this unknown';
		default:
			return 'not available';
	}
}
