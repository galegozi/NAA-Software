<script lang="ts">
	// "Is R the right way round?" — shown for every interference whose
	// subtraction leaves a dirty peak with ≤ 0 counts (a computed concentration
	// ≤ 0) in some material. Offers to invert R, or to keep it as entered; the
	// user decides.
	import type { BaseMaterialInfo, Interference, IsotopeInfo } from '$lib/types.js';
	import {
		findRatioWarnings,
		invertRatio,
		snapshotRow,
		type RatioWarning
	} from '$lib/NAAMath/interferenceMath.js';

	let {
		interferences = $bindable([] as Interference[]),
		isotopeInfo = [] as IsotopeInfo[],
		materials = { reference: [], unknown: [] } as {
			reference: BaseMaterialInfo[];
			unknown: BaseMaterialInfo[];
		}
	} = $props();

	function label(kind: 'Reference' | 'Unknown', m: BaseMaterialInfo, index: number): string {
		return `${kind} ${m.NETL_code || m.sampleName || index + 1}`;
	}

	const warnings = $derived(
		findRatioWarnings(interferences, [
			...materials.reference.map((m, i) => ({ label: label('Reference', m, i), material: m })),
			...materials.unknown.map((m, i) => ({ label: label('Unknown', m, i), material: m }))
		])
	);
	const open = $derived(warnings.filter((w) => !w.accepted));
	const accepted = $derived(warnings.filter((w) => w.accepted));

	function byId(id: string): Interference | undefined {
		return interferences.find((i) => i.id === id);
	}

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

	function update(id: string, patch: (i: Interference) => Interference) {
		interferences = interferences.map((i) => (i.id === id ? patch(i) : i));
	}

	function invert(warning: RatioWarning) {
		update(warning.interferenceId, (i) => {
			const next = invertRatio(i);
			delete next.acceptedRatio;
			return next;
		});
	}

	function keep(warning: RatioWarning) {
		update(warning.interferenceId, (i) => ({ ...i, acceptedRatio: i.ratio }));
	}

	function reopen(warning: RatioWarning) {
		update(warning.interferenceId, (i) => {
			const next = { ...i };
			delete next.acceptedRatio;
			return next;
		});
	}
</script>

{#each open as warning (warning.interferenceId)}
	{@const interference = byId(warning.interferenceId)}
	{#if interference}
		<div
			class="space-y-2 rounded border-2 border-error-500 preset-tonal-error p-4"
			role="alert"
			data-testid="ratio-warning"
		>
			<p class="text-lg font-bold">⚠ Is R the right way round?</p>
			<p class="text-sm">
				<strong>{rowName(interference.targetIndex)}</strong> corrected with
				<strong>{rowName(interference.interfererIndex)}</strong>, R = {fmt(interference.ratio)}.
				Subtracting leaves zero or negative counts, so the computed concentration is ≤ 0, in:
			</p>
			<ul class="list-disc pl-5 text-sm">
				{#each warning.materials as m (m.materialLabel)}
					<li>
						{m.materialLabel}: {fmt(m.dirtyNetCounts)} − {fmt(m.subtractedCounts)} =
						<strong>{fmt(m.correctedNetCounts)}</strong> counts
						<span class="opacity-80">(with 1/R: {fmt(m.correctedIfInverted)})</span>
					</li>
				{/each}
			</ul>
			<p class="text-sm">
				R is <em>clean:dirty</em>: the interferer's clean-peak counts ÷ its counts under the dirty
				peak. It is greater than 1 when the interferer's clean line is the stronger one.
			</p>
			{#if !warning.inversionFixes}
				<p class="text-sm font-semibold">
					Inverting R would not fix this either. Check that the right rows are picked and that the
					counts are entered correctly.
				</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<button type="button" class="btn preset-filled-error-500" onclick={() => invert(warning)}>
					Invert ratio (use 1/R = {fmt(1 / interference.ratio)})
				</button>
				<button type="button" class="btn preset-tonal-surface" onclick={() => keep(warning)}>
					R = {fmt(interference.ratio)} is correct, keep it
				</button>
			</div>
		</div>
	{/if}
{/each}

{#each accepted as warning (warning.interferenceId)}
	{@const interference = byId(warning.interferenceId)}
	{#if interference}
		<p class="text-sm text-warning-700-300" data-testid="ratio-warning-accepted">
			You kept R = {fmt(interference.ratio)} for {rowName(interference.targetIndex)}; counts are ≤ 0
			in {warning.materials.map((m) => m.materialLabel).join(', ')}.
			<button type="button" class="underline" onclick={() => reopen(warning)}>Review again</button>
		</p>
	{/if}
{/each}
