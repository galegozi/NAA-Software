import { expect, test } from '@playwright/test';

/**
 * The "Analysis details" page: its power level seeds each new material's
 * reactor power, and a disagreeing value raises a warning that can be fixed
 * with one click.
 */
test('analysis power level auto-fills materials and warns on disagreement', async ({ page }) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await expect(page.getByRole('heading', { name: 'Analysis Details' })).toBeVisible();

	await page.getByLabel('Experiment title').fill('Soil batch 12');
	await page.getByLabel('Description').fill('Routine soil survey.\nSecond line.');
	await page.getByLabel('Reactor power level (kW)').fill('950');
	await page.getByLabel('Detector', { exact: true }).fill('HPGe-2');
	const position = page.getByLabel('Detector position');
	await position.fill('ABCDEFGHIJKLMNOP');
	await expect(position).toHaveValue('ABCDEFGHIJ');
	await position.fill('P3');

	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();
	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').fill('Gold');
	await page.getByLabel('Isotope', { exact: true }).fill('Au-198');
	await page.getByLabel('Energy (in KeV)').fill('411');
	await page.getByLabel('Half Life', { exact: true }).fill('2.7');
	await page.getByRole('button', { name: 'Next: Build Library' }).first().click();

	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	const power = page.getByLabel('Reactor Power (kW)');
	await expect(power).toHaveValue('950');
	await expect(page.getByText('Reactor power levels disagree')).toHaveCount(0);

	await power.fill('900');
	await expect(page.getByText('Differs from the analysis power level (950 kW)')).toBeVisible();
	await expect(page.getByText('Reactor power levels disagree')).toBeVisible();

	await page.getByRole('button', { name: 'Use 950 kW for everything' }).click();
	await expect(power).toHaveValue('950');
	await expect(page.getByText('Reactor power levels disagree')).toHaveCount(0);

	// The details survive a reload (autosaved draft).
	await page.reload();
	await page.getByRole('button', { name: 'Back: Select Isotopes' }).first().click();
	await page.getByRole('button', { name: 'Back: Analysis Details' }).first().click();
	await expect(page.getByLabel('Experiment title')).toHaveValue('Soil batch 12');
	await expect(page.getByLabel('Detector position')).toHaveValue('P3');
	await expect(page.getByLabel('Reactor power level (kW)')).toHaveValue('950');

	expect(pageErrors).toEqual([]);
});
