import { describe, expect, it } from 'vitest';
import {
	applyPowerLevel,
	findPowerLevelDisagreement,
	parseAnalysisDetails
} from './analysisDetails.js';

describe('applyPowerLevel', () => {
	it('fills blank materials and ones still on the previous analysis value', () => {
		const materials = [{ reactorPower: 0 }, { reactorPower: 500 }, { reactorPower: 950 }];
		expect(applyPowerLevel(materials, 500, 1000)).toEqual([
			{ reactorPower: 1000 },
			{ reactorPower: 1000 },
			{ reactorPower: 950 }
		]);
	});

	it('returns the same array when nothing changes, or the power is cleared', () => {
		const materials = [{ reactorPower: 1000 }];
		expect(applyPowerLevel(materials, null, 1000)).toBe(materials);
		expect(applyPowerLevel(materials, 1000, null)).toBe(materials);
	});
});

describe('findPowerLevelDisagreement', () => {
	it('is null when every entered value agrees, ignoring blanks', () => {
		expect(
			findPowerLevelDisagreement(1000, [
				{ label: 'A', power: 1000 },
				{ label: 'B', power: 0 },
				{ label: 'C', power: undefined }
			])
		).toBeNull();
		expect(findPowerLevelDisagreement(null, [{ label: 'A', power: 1000 }])).toBeNull();
	});

	it('lists the distinct values and who uses them', () => {
		expect(
			findPowerLevelDisagreement(1000, [
				{ label: 'REF', power: 1000 },
				{ label: 'UNK', power: 950 }
			])
		).toEqual({
			values: [
				{ power: 1000, sources: ['Analysis details', 'REF'] },
				{ power: 950, sources: ['UNK'] }
			]
		});
	});

	it('detects disagreement between materials when no analysis value is set', () => {
		expect(
			findPowerLevelDisagreement(null, [
				{ label: 'REF', power: 1000 },
				{ label: 'UNK', power: 950 }
			])
		).not.toBeNull();
	});
});

describe('parseAnalysisDetails', () => {
	it('defaults missing fields and caps the detector position', () => {
		expect(parseAnalysisDetails(undefined)).toEqual({
			description: '',
			powerLevel: null,
			detector: '',
			detectorPosition: ''
		});
		expect(
			parseAnalysisDetails({ powerLevel: 0, detectorPosition: '12345678901234' }).detectorPosition
		).toBe('1234567890');
		expect(parseAnalysisDetails({ powerLevel: 0 }).powerLevel).toBeNull();
	});
});
