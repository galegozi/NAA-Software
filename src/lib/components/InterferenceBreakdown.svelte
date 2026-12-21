<script lang="ts">
	// Review-step table showing exactly how each interfered peak was corrected in
	// each material: raw counts, what each interference subtracted (clean ÷ R),
	// and the corrected counts ± σ that the results were computed from.
	import type { BaseMaterialInfo, Interference, IsotopeInfo } from '$lib/types.js';
	import { getInterferenceBreakdown, snapshotRow } from '$lib/NAAMath/interferenceMath.js';

	let {
		interferences = [] as Interference[],
		isotopeInfo = [] as IsotopeInfo[],
		materials = { reference: [], unknown: [] } as {
			reference: BaseMaterialInfo[];
			unknown: BaseMaterialInfo[];
		}
	} = $props();

	function label(kind: 'Reference' | 'Unknown', m: BaseMaterialInfo, index: number): string {
		return `${kind} ${m.NETL_code || m.sampleName || index + 1}`;
	}

	const rows = $derived(
		getInterferenceBreakdown(interferences, [
			...materials.reference.map((m, i) => ({ label: label('Reference', m, i), material: m })),
			...materials.unknown.map((m, i) => ({ label: label('Unknown', m, i), material: m }))
		])
	);

	function rowName(index: number): string {
		const row = snapshotRow(isotopeInfo[index]);
		if (!row) return `row ${index + 1}`;
		const name = row.isotopeName.trim() || row.elementName.trim() || `row ${index + 1}`;
		return Number.isFinite(row.energy) ? `${name} @ ${row.energy} keV` : name;
	}

	function fmt(value: number): string {
		if (!Number.isFinite(value)) return '—';
		return Number(value.toPrecision(6)).toString();
	}

	const cell = 'border border-surface-300-700 px-3 py-1';
</script>

{#if rows.length > 0}
	<section class="space-y-2" data-testid="interference-breakdown">
		<h3 class="text-xl font-bold">Interference corrections</h3>
		<p class="text-sm">
			Net counts the results above were computed from. In each material, every interferer's
			clean-peak counts ÷ R is subtracted from the dirty peak; uncertainties add in quadrature. The
			counts you entered are unchanged.
		</p>
		<div class="overflow-x-auto">
			<table class="table-auto border-collapse border border-surface-300-700 text-sm">
				<thead>
					<tr>
						<th class={cell}>Dirty peak</th>
						<th class={cell}>Material</th>
						<th class={cell}>Entered net counts</th>
						<th class={cell}>Subtracted (clean ÷ R)</th>
						<th class={cell}>Corrected net counts</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as row (row.materialLabel + ':' + row.targetIndex)}
						<tr class={row.corrected.netCounts <= 0 ? 'preset-tonal-error' : ''}>
							<td class={cell}>{rowName(row.targetIndex)}</td>
							<td class={cell}>{row.materialLabel}</td>
							<td class={cell}>{fmt(row.rawNetCounts)} ± {fmt(row.rawUncertainty)}</td>
							<td class={cell}>
								{#each row.contributions as c (c.interferenceId)}
									<div>
										{rowName(c.interfererIndex)}: {fmt(c.cleanNetCounts)} ÷ {fmt(c.ratio)} =
										<strong>{fmt(c.subtractedCounts)}</strong>
									</div>
								{/each}
							</td>
							<td class={cell}>
								<strong>{fmt(row.corrected.netCounts)}</strong> ± {fmt(row.corrected.uncertainty)}
								{#if row.corrected.netCounts <= 0}<span> ⚠ ≤ 0</span>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}
