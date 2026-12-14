import { describe, expect, it } from 'vitest';
import type { IsotopeInfo, ReferenceMaterial, UnknownMaterial } from '$lib/types.js';
import { getAll as getEverything } from '../NAAMath/everythingMath.ts';
import { buildWorkedCalculation, fmt } from './calculationBreakdown.js';
import { roundResult, roundToMatch } from './naaUtils.js';
import { computeFissionResults } from './fissionResults.js';
import { parseMathText } from './mathText.js';

const isotope: IsotopeInfo = {
	elementName: 'Lanthanum',
	isotopeName: 'La-140',
	energy: 1596.2,
	halfLife: 1.678,
	linkedReference: 0,
	unit: 'days'
};

function material(overrides: Partial<ReferenceMaterial> = {}): ReferenceMaterial {
	return {
		NETL_code: 'X',
		sampleName: 'X',
		mass: 0.2,
		reactorPower: 1000,
		irradiationTime: 3600,
		irradiationEnd: '',
		measurementStartTime: '',
		decayTime: 86400,
		liveTime: 3000,
		realTime: 3100,
		fluence: 1,
		counts: [
			{
				grossCounts: 12000,
				netCounts: 10000,
				uncertainty: 120,
				grossCountsPositionalCorrectionFactor: 1,
				netCountsPositionalCorrectionFactor: 1,
				uncertaintyPositionalCorrectionFactor: 1
			}
		],
		irradiationType: 'total',
		dtType: 'simple',
		concentrationUnits: ['ppm'],
		knownConcentration: [30],
		knownUncertainty: [0.6],
		...overrides
	};
}

const reference = material();
const unknown: UnknownMaterial = material({
	mass: 0.25,
	decayTime: 2 * 86400,
	counts: [
		{
			grossCounts: 9000,
			netCounts: 7000,
			uncertainty: 110,
			grossCountsPositionalCorrectionFactor: 1,
			netCountsPositionalCorrectionFactor: 1,
			uncertaintyPositionalCorrectionFactor: 1
		}
	]
});

const input = {
	isotope,
	isotopeIndex: 0,
	isotopeLabel: 'La-140',
	proxyLabel: null,
	reference,
	referenceLabel: 'REF',
	unknown,
	unknownLabel: 'UNK'
};

describe('buildWorkedCalculation', () => {
	it('reports exactly what the results table shows', () => {
		const calc = buildWorkedCalculation(input);
		const comp = getEverything(reference, unknown, isotope, 0);
		expect(calc.reported.value).toBe(roundResult(comp.unknownConcentration));
		expect(calc.reported.uncertainty).toBe(
			roundToMatch(comp.unknownConcentrationUncertaintyAbsolute, comp.unknownConcentration)
		);
		expect(calc.reported.unitLabel).toBe('µg/g');
		expect(calc.reported.fissionCorrected).toBe(false);
		expect(calc.sections.map((s) => s.id)).toEqual([
			'nuclear',
			'counts',
			'timing',
			'deadtime',
			'comparison',
			'concentration',
			'detection'
		]);
	});

	it('shows uncertainty shares that sum to 1', () => {
		const calc = buildWorkedCalculation(input);
		const shares = calc.sections.find((s) => s.id === 'concentration')!.shares!;
		expect(shares.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 10);
	});

	it('uses the fission-corrected value and breaks down its uncertainty (La-140)', () => {
		const comp = getEverything(reference, unknown, isotope, 0);
		const uranium = { ...comp, unknownConcentration: 5, unknownConcentrationUncertainty: 20 };
		const results = computeFissionResults({
			candidates: [
				{
					index: 0,
					choice: {
						isotopeKey: 'la|140|',
						factor: 0.00233,
						uncertainty: 0.00012,
						mode: 'table',
						fissileNuclide: 'U-235'
					}
				}
			],
			isotopeInfo: [isotope, { ...isotope, elementName: 'Uranium', isotopeName: 'U-238' }],
			references: [
				{ ...reference, knownConcentration: [30, 2], concentrationUnits: ['ppm', 'ppm'] }
			],
			unknowns: [unknown],
			everythingComp: [[comp], [uranium]],
			linkedReferenceIndex: () => 0,
			manualFissile: [],
			bariumDecayConstant: Math.LN2 / (12.75 * 86400)
		});
		const fission = results.get('0:0')!;
		expect(fission.applied).toBe(true);
		expect(fission.relFissile).toBeCloseTo(0.2);
		expect(fission.relFactor).toBeCloseTo(0.00012 / 0.00233);
		expect(fission.fissileUnknownSource).toBe('analysed');
		expect(fission.lanthanumInputs?.halfIrradiationStandard).toBe(1800);

		const calc = buildWorkedCalculation({ ...input, fission });
		expect(calc.reported.fissionCorrected).toBe(true);
		expect(calc.reported.value).toBe(roundResult(fission.corrected));
		const section = calc.sections.find((s) => s.id === 'fission')!;
		expect(section.title).toMatch(/La-140 special/);
		expect(section.shares!.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 10);
	});
});

describe('fmt', () => {
	it('formats plain and scientific numbers', () => {
		expect(fmt(0)).toBe('0');
		expect(fmt(1.5)).toBe('1.5');
		expect(fmt(-2)).toBe('−2');
		expect(fmt(0.000123456)).toBe('1.23456 × 10^{−4}');
		expect(fmt(NaN)).toBe('—');
	});
});

describe('parseMathText', () => {
	it('parses nested sub/superscripts', () => {
		expect(parseMathText('e^{−λ t_{irr}}')).toEqual([
			{ kind: 'text', text: 'e' },
			{
				kind: 'sup',
				children: [
					{ kind: 'text', text: '−λ t' },
					{ kind: 'sub', children: [{ kind: 'text', text: 'irr' }] }
				]
			}
		]);
	});
});
