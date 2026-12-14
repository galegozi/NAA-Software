import { expect, test } from '@playwright/test';

/**
 * End-to-end: a full Ce-141 / U analysis with a hand-entered fission factor.
 * Verifies the correction is applied on the Review step and the worked
 * breakdown renders. Timings match between the two materials so every physics
 * ratio is 1; k is then just the net-count ratio:
 *   k(Ce) = 1250/1000 = 1.25,  k(U) = 4800/800 = 6  →  C_U^U = 6·5 = 30 ppm
 *   corrected(Ce) = 1.25·(4 + 0.08·5) − 0.08·30 = 5.5 − 2.4 = 3.1 ppm
 *   uncorrected(Ce) = 1.25·4 = 5.0 ppm
 */
test('fission-interference correction is applied and shown on Review', async ({ page }) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();

	// --- Step 1: two isotopes -------------------------------------------------
	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(0).fill('Cerium');
	await page.getByLabel('Isotope', { exact: true }).nth(0).fill('Ce-141');
	await page.getByLabel('Energy (in KeV)').nth(0).fill('145');
	await page.getByLabel('Half Life', { exact: true }).nth(0).fill('3000');

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(1).fill('Uranium');
	await page.getByLabel('Isotope', { exact: true }).nth(1).fill('U-239');
	await page.getByLabel('Energy (in KeV)').nth(1).fill('74');
	await page.getByLabel('Half Life', { exact: true }).nth(1).fill('1500');

	// Fission factor on cerium: f = 0.08 ± 0.008, parent U-235. Ce-141 isn't
	// lanthanum, so it's labelled the standard (flat-factor) correction.
	await expect(page.getByText('Possible fission interference').first()).toBeVisible();
	await expect(page.getByText('Standard correction — flat factor').first()).toBeVisible();
	await page.locator('select').filter({ hasText: 'U-235' }).first().selectOption('U-235');
	await page.getByLabel('Correction factor').fill('0.08');
	await page.getByLabel('Uncertainty', { exact: true }).fill('0.008');
	await page.getByRole('button', { name: 'Apply factor' }).click();
	await expect(page.getByText('(custom)').first()).toBeVisible();

	// Reviewed — the warning settles to a compact row (auto-dismissed).
	await expect(page.getByText('Possible fission interference')).toHaveCount(0);

	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// --- Step 2: one reference material -------------------------------------
	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	await fillMaterial(page, { netl: 'REF-A', sample: 'Standard A' });
	// Counts: Ce ref net = 1000, U ref net = 800
	await setCounts(page, 0, 1000);
	await setCounts(page, 1, 800);
	// Known concentrations: Ce 4 ppm, U 5 ppm
	await page.getByLabel('Known Concentration').nth(0).fill('4');
	await page.getByLabel('Known Concentration').nth(1).fill('5');
	for (const select of await page.getByLabel('Reference Material Concentration Units').all()) {
		await select.selectOption('ppm');
	}
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// --- Step 3: one unknown ---------------------------------------------------
	await page.getByRole('button', { name: 'Add unknown material' }).click();
	await fillMaterial(page, { netl: 'UNK-1', sample: 'Unknown 1' });
	// Ce unknown net = 1250 (k = 1.25); U unknown net = 4800 (k = 6, C_U^U = 6·5 = 30)
	await setCounts(page, 0, 1250);
	await setCounts(page, 1, 4800);
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// --- Step 4: Review ------------------------------------------------------
	await expect(page.getByRole('heading', { name: 'Step 4: Review' })).toBeVisible();
	await expect(
		page.getByText('Fission-interference corrections applied to 1 result')
	).toBeVisible();
	await expect(
		page.getByRole('heading', { name: 'Fission interference corrections' })
	).toBeVisible();

	const breakdown = page.locator('table', {
		has: page.getByRole('columnheader', { name: 'Corrected' })
	});
	const breakdownRow = breakdown.getByRole('row').filter({ hasText: 'Cerium' });
	await expect(breakdownRow).toContainText('30'); // C_fissile^U
	await expect(breakdownRow).toContainText('3.1'); // corrected
	await expect(breakdownRow).toContainText('±'); // corrected uncertainty rendered

	// Main table cell shows the corrected value with the † marker and a ± uncertainty.
	await expect(page.getByRole('cell', { name: /^3\.1† ± / })).toBeVisible();

	// Uncorrected value still available in the collapsed table.
	await expect(page.getByText('Uncorrected concentrations')).toBeVisible();

	expect(pageErrors).toEqual([]);
});

/**
 * Uranium is NOT analysed: the factor picker is offered anyway (no gate), and
 * its concentration is typed in directly on the reference material and the
 * unknown instead — same worked example as the analysed-uranium test.
 *   k(Ce) = 1250/1000 = 1.25,  corrected = 1.25·(4 + 0.08·5) − 0.08·30 = 3.1 ppm
 */
test('fission correction applies from hand-typed uranium concentrations when uranium is not analysed', async ({
	page
}) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').fill('Cerium');
	await page.getByLabel('Isotope', { exact: true }).fill('Ce-141');
	await page.getByLabel('Energy (in KeV)').fill('145');
	await page.getByLabel('Half Life', { exact: true }).fill('3000');

	// The factor picker is offered even though uranium isn't analysed — not a
	// blocking gate, just a note that its concentration will need to be typed
	// in on the reference material and unknowns instead.
	await expect(page.getByText('Possible fission interference').first()).toBeVisible();
	await expect(page.getByText("isn't one of your analysed isotopes").first()).toBeVisible();
	await page.locator('select').filter({ hasText: 'U-235' }).first().selectOption('U-235');
	await page.getByLabel('Correction factor').fill('0.08');
	await page.getByLabel('Uncertainty', { exact: true }).fill('0.008');
	await page.getByRole('button', { name: 'Apply factor' }).click();
	await expect(page.getByText('(custom)').first()).toBeVisible();

	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Step 2: reference material. The "Uranium concentration" prompt is visible
	// right away — it doesn't wait for a computed Ce result first.
	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	await expect(page.getByLabel(/Uranium in this reference material/)).toBeVisible();
	await fillMaterial(page, { netl: 'REF-A', sample: 'Standard A' });
	await setCounts(page, 0, 1000);
	await page.getByLabel('Known Concentration').fill('4');
	await page.getByLabel('Reference Material Concentration Units').selectOption('ppm');
	await page.getByLabel(/Uranium in this reference material/).fill('5');
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Step 3: the unknown. Same immediate visibility.
	await page.getByRole('button', { name: 'Add unknown material' }).click();
	await expect(page.getByText(/Uranium concentration/).first()).toBeVisible();
	await fillMaterial(page, { netl: 'UNK-1', sample: 'Unknown 1' });
	await setCounts(page, 0, 1250);
	await page.getByLabel(/Uranium in this unknown/).fill('30');

	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Review: the correction applies from the typed-in concentrations, exactly
	// like the analysed-uranium worked example.
	await expect(page.getByRole('heading', { name: 'Step 4: Review' })).toBeVisible();
	await expect(page.getByText(/concentration needed/i)).toHaveCount(0);
	await expect(
		page.getByText('Fission-interference corrections applied to 1 result')
	).toBeVisible();
	await expect(page.getByRole('cell', { name: /^3\.1† ± / })).toBeVisible();

	expect(pageErrors).toEqual([]);
});

/**
 * La-140 needs the Ba-140 → La-140 in-growth: the Review step blocks the
 * correction (red error) until the Ba-140 half-life is supplied, then applies it.
 */
test('La-140 correction is blocked until the Ba-140 half-life is given', async ({ page }) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();

	// La-140 (idx 0) + Uranium (idx 1).
	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(0).fill('Lanthanum');
	await page.getByLabel('Isotope', { exact: true }).nth(0).fill('La-140');
	await page.getByLabel('Energy (in KeV)').nth(0).fill('1596');
	await page.getByLabel('Half Life', { exact: true }).nth(0).fill('1.678');
	await page.getByLabel('Half Life Unit').nth(0).selectOption('days');

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(1).fill('Uranium');
	await page.getByLabel('Isotope', { exact: true }).nth(1).fill('U-239');
	await page.getByLabel('Energy (in KeV)').nth(1).fill('74');
	await page.getByLabel('Half Life', { exact: true }).nth(1).fill('1500');

	// La-140 is the "special" correction — labelled as such, distinct from a
	// flat factor, and (with no Ba-140 isotope or catalog entry) not yet resolved.
	await expect(page.getByText('Special correction — Ba-140 in-growth').first()).toBeVisible();
	await expect(page.getByText(/Not found in your isotopes or the catalog/).first()).toBeVisible();

	// The special correction IS the factor: the constant A = 0.00233 is applied
	// on its own — no factor field to fill in.
	const lanthanumPanel = page.locator('#fission-correction-0');
	await expect(lanthanumPanel.getByLabel('Correction factor')).toHaveCount(0);
	await expect(lanthanumPanel.getByText(/constant 0\.00233 ± 0\.00012/)).toBeVisible();

	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Standard.
	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	await fillMaterial(page, { netl: 'REF-A', sample: 'Standard A' });
	await setCounts(page, 0, 1000);
	await setCounts(page, 1, 800);
	await page.getByLabel('Known Concentration').nth(0).fill('4');
	await page.getByLabel('Known Concentration').nth(1).fill('5');
	for (const select of await page.getByLabel('Reference Material Concentration Units').all()) {
		await select.selectOption('ppm');
	}
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Unknown.
	await page.getByRole('button', { name: 'Add unknown material' }).click();
	await fillMaterial(page, { netl: 'UNK-1', sample: 'Unknown 1' });
	await setCounts(page, 0, 1250);
	await setCounts(page, 1, 4800);
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Review: blocked on the Ba-140 half-life.
	await expect(page.getByRole('heading', { name: 'Step 4: Review' })).toBeVisible();
	await expect(page.getByText(/Ba-140 half-life required/i)).toBeVisible();
	await expect(page.getByText(/Fission-interference corrections applied/)).toHaveCount(0);

	// Supply it — the correction is then applied.
	await page.getByLabel('Ba-140 half-life').fill('12.75');
	await expect(page.getByText(/Ba-140 half-life required/i)).toHaveCount(0);
	await expect(
		page.getByText('Fission-interference corrections applied to 1 result')
	).toBeVisible();

	expect(pageErrors).toEqual([]);
});

/**
 * The Ba-140 half-life pre-fills automatically once Ba-140 is one of the
 * analysed isotopes — no manual entry needed, and no Review-step block.
 */
test('Ba-140 half-life pre-fills from an analysed Ba-140 isotope', async ({ page }) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(0).fill('Lanthanum');
	await page.getByLabel('Isotope', { exact: true }).nth(0).fill('La-140');
	await page.getByLabel('Energy (in KeV)').nth(0).fill('1596');
	await page.getByLabel('Half Life', { exact: true }).nth(0).fill('1.678');
	await page.getByLabel('Half Life Unit').nth(0).selectOption('days');

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(1).fill('Uranium');
	await page.getByLabel('Isotope', { exact: true }).nth(1).fill('U-239');
	await page.getByLabel('Energy (in KeV)').nth(1).fill('74');
	await page.getByLabel('Half Life', { exact: true }).nth(1).fill('1500');

	// Not yet resolved — no Ba-140 isotope or catalog entry.
	await expect(page.getByText(/Not found in your isotopes or the catalog/).first()).toBeVisible();
	await expect(page.getByLabel('Half-life', { exact: true })).toHaveValue('');

	// Add Ba-140 with its real half-life — the field pre-fills automatically.
	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').nth(2).fill('Barium');
	await page.getByLabel('Isotope', { exact: true }).nth(2).fill('Ba-140');
	await page.getByLabel('Energy (in KeV)').nth(2).fill('537');
	await page.getByLabel('Half Life', { exact: true }).nth(2).fill('12.75');
	await page.getByLabel('Half Life Unit').nth(2).selectOption('days');

	// With the half-life resolved the special correction is complete on its own
	// (no factor to type) and settles straight to "reviewed". Scoped to the
	// La-140 panel — Ba-140 is itself a known fission product and gets its own.
	const lanthanumPanel = page.locator('#fission-correction-0');
	await expect(lanthanumPanel.getByRole('button', { name: 'Change' })).toBeVisible();
	await expect(lanthanumPanel.getByText('Special correction — Ba-140 in-growth')).toBeVisible();

	// Reopening it shows the half-life pre-filled from the Ba-140 isotope.
	await lanthanumPanel.getByRole('button', { name: 'Change' }).click();
	await expect(lanthanumPanel.getByLabel('Half-life', { exact: true })).toHaveValue('12.75');
	// String matching (not regex) — Playwright normalizes whitespace across the
	// line-wraps in the source template; a regex would not.
	await expect(lanthanumPanel.getByText('Pre-filled below with 12.75 days')).toBeVisible();
	await expect(lanthanumPanel.getByText('from your Ba-140 isotope')).toBeVisible();
	await expect(page.getByText(/Not found in your isotopes or the catalog/)).toHaveCount(0);
	await lanthanumPanel.getByRole('button', { name: 'Cancel' }).click();

	// No manual entry needed downstream: the Review step never blocks.
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();
	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	await fillMaterial(page, { netl: 'REF-A', sample: 'Standard A' });
	await setCounts(page, 0, 1000);
	await setCounts(page, 1, 800);
	await setCounts(page, 2, 500);
	await page.getByLabel('Known Concentration').nth(0).fill('4');
	await page.getByLabel('Known Concentration').nth(1).fill('5');
	await page.getByLabel('Known Concentration').nth(2).fill('1');
	for (const select of await page.getByLabel('Reference Material Concentration Units').all()) {
		await select.selectOption('ppm');
	}
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	await page.getByRole('button', { name: 'Add unknown material' }).click();
	await fillMaterial(page, { netl: 'UNK-1', sample: 'Unknown 1' });
	await setCounts(page, 0, 1250);
	await setCounts(page, 1, 4800);
	await setCounts(page, 2, 600);
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	await expect(page.getByRole('heading', { name: 'Step 4: Review' })).toBeVisible();
	await expect(page.getByText(/Ba-140 half-life required/i)).toHaveCount(0);
	await expect(
		page.getByText('Fission-interference corrections applied to 1 result')
	).toBeVisible();

	expect(pageErrors).toEqual([]);
});

/**
 * La-140 (special correction) with uranium NOT analysed: the Ba-140 half-life
 * and the uranium concentration are both hand-typed (half-life on the isotope
 * panel, uranium concentration on the reference material and unknown) — the
 * same "type it in" path as any other isotope, feeding the same standard
 * equation with the per-sample f_S / f_U factors.
 */
test('La-140 correction applies from hand-typed uranium concentrations when uranium is not analysed', async ({
	page
}) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(e.message));

	await page.goto('/');
	await page.getByRole('button', { name: 'Get Started' }).click();
	await page.getByRole('button', { name: 'Next: Select Isotopes' }).first().click();

	await page.getByRole('button', { name: 'Add custom isotope' }).click();
	await page.getByLabel('Element Name').fill('Lanthanum');
	await page.getByLabel('Isotope', { exact: true }).fill('La-140');
	await page.getByLabel('Energy (in KeV)').fill('1596');
	await page.getByLabel('Half Life', { exact: true }).fill('1.678');
	await page.getByLabel('Half Life Unit').selectOption('days');

	// Special is the default and needs no factor typed in.
	// Not reviewed yet (Ba-140 half-life still missing) — the panel stays open.
	await expect(page.getByRole('button', { name: 'Change' })).toHaveCount(0);
	await page.getByLabel('Half-life', { exact: true }).fill('12.75');

	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// The uranium prompt is offered right on the reference material, same as
	// for any other target isotope.
	await page.getByRole('button', { name: '+ Add custom reference material' }).click();
	await expect(page.getByLabel(/Uranium in this reference material/)).toBeVisible();
	await fillMaterial(page, { netl: 'REF-A', sample: 'Standard A' });
	await setCounts(page, 0, 1000);
	await page.getByLabel('Known Concentration').fill('4');
	await page.getByLabel('Reference Material Concentration Units').selectOption('ppm');
	await page.getByLabel(/Uranium in this reference material/).fill('5');
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	await page.getByRole('button', { name: 'Add unknown material' }).click();
	await expect(page.getByText(/Uranium concentration/).first()).toBeVisible();
	await fillMaterial(page, { netl: 'UNK-1', sample: 'Unknown 1' });
	await setCounts(page, 0, 1250);
	await page.getByLabel(/Uranium in this unknown/).fill('30');
	await page
		.getByRole('button', { name: /^Next:/ })
		.first()
		.click();

	// Review: applied, using the special (per-sample) factor with the
	// hand-typed concentrations — not scaled wrong (the concentrations must
	// read back as 5 and 30, not some unit-conversion artefact).
	await expect(page.getByRole('heading', { name: 'Step 4: Review' })).toBeVisible();
	await expect(page.getByText(/Ba-140 half-life required/i)).toHaveCount(0);
	await expect(page.getByText(/concentration needed/i)).toHaveCount(0);
	await expect(
		page.getByText('Fission-interference corrections applied to 1 result')
	).toBeVisible();

	const breakdown = page.locator('table', {
		has: page.getByRole('columnheader', { name: 'Corrected' })
	});
	const breakdownRow = breakdown.getByRole('row').filter({ hasText: 'Lanthanum' });
	await expect(breakdownRow).toContainText('Special correction — Ba-140 in-growth');
	await expect(breakdownRow).toContainText('5'); // C_fissile^S
	await expect(breakdownRow).toContainText('30'); // C_fissile^U
	await expect(breakdownRow).not.toContainText('5000000');
	await expect(breakdownRow).not.toContainText('30000000');

	expect(pageErrors).toEqual([]);
});

async function fillMaterial(
	page: import('@playwright/test').Page,
	{ netl, sample }: { netl: string; sample: string }
) {
	await page.getByLabel('NETL Code').last().fill(netl);
	await page.getByLabel('Sample Name').last().fill(sample);
	await page.getByLabel('Mass (in grams, g)').last().fill('1');
	await page.getByLabel('Reactor Power (kW)').last().fill('1');
	await page.getByLabel('Irradiation time (in seconds, s)').last().fill('3600');
	await page.getByLabel('Decay Time (in seconds, s)').last().fill('600');
	await page.getByLabel('Live Time (in seconds, s)').last().fill('300');
	await page.getByLabel('Real Time (in seconds, s)').last().fill('300');
	await page.getByLabel('Fluence (in neutrons/cm²)').last().fill('1e13');
}

async function setCounts(page: import('@playwright/test').Page, isotopeIdx: number, net: number) {
	await page
		.getByLabel('Gross Counts', { exact: true })
		.nth(isotopeIdx)
		.fill(String(net + 100));
	await page.getByLabel('Net Counts', { exact: true }).nth(isotopeIdx).fill(String(net));
	await page.getByLabel('Uncertainty (in counts)', { exact: true }).nth(isotopeIdx).fill('10');
}
