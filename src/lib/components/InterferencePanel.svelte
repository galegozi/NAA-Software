<script lang="ts">
	// Step 1 panel for spectral interferences corrected by adaptive subtraction.
	//
	// Each interference links two isotope rows: the "dirty" peak (an isotope's
	// peak that another isotope also emits into) and the "clean" peak (the
	// interfering isotope's interference-free line), plus R, the interfering
	// isotope's clean:dirty count ratio. Its contribution to the dirty peak,
	// clean-peak counts / R, is subtracted in every material.
	//
	// Links follow rows. When a linked row is edited into a different peak, or
	// deleted, a prominent warning says exactly what changed; the user decides
	// what is correct.
	import type {
		BaseMaterialInfo,
		Interference,
		InterferenceRowSnapshot,
		IsotopeInfo
	} from '$lib/types.js';
	import InterferenceRatioWarnings from '$lib/components/InterferenceRatioWarnings.svelte';
	import {
		confirmInterferenceRows,
		findInterferenceRowChanges,
		snapshotRow,
		type InterferenceRole,
		type RemovedInterference
	} from '$lib/NAAMath/interferenceMath.js';

	let {
		isotopeInfo = [] as IsotopeInfo[],
		interferences = $bindable([] as Interference[]),
		removedInterferences = $bindable([] as RemovedInterference[]),
		materials = { reference: [], unknown: [] } as {
			reference: BaseMaterialInfo[];
			unknown: BaseMaterialInfo[];
		}
	} = $props();

	const roleName: Record<InterferenceRole, string> = {
		dirty: 'dirty peak',
		clean: 'clean peak'
	};

	function describeSnapshot(row: InterferenceRowSnapshot | undefined | null): string {
		if (!row) return 'a row that no longer exists';
		const name = row.isotopeName.trim() || row.elementName.trim() || 'unnamed isotope';
		return Number.isFinite(row.energy) ? `${name} @ ${row.energy} keV` : name;
	}

	function rowLabel(index: number): string {
		return `Row ${index + 1}: ${describeSnapshot(snapshotRow(isotopeInfo[index]))}`;
	}

	function describeLink(i: Interference): string {
		const dirty = i.targetRow ?? snapshotRow(isotopeInfo[i.targetIndex]);
		const clean = i.interfererRow ?? snapshotRow(isotopeInfo[i.interfererIndex]);
		return `${describeSnapshot(dirty)} corrected with ${describeSnapshot(clean)}`;
	}

	const rowChanges = $derived(findInterferenceRowChanges(interferences, isotopeInfo));
	const changedIds = $derived(new Set(rowChanges.map((c) => c.interferenceId)));
	const attentionCount = $derived(changedIds.size + removedInterferences.length);

	/** Why an interference is not being applied yet, or '' when it is. */
	function incompleteReason(i: Interference): string {
		if (i.targetIndex < 0 || i.interfererIndex < 0) return 'pick both rows';
		if (!isotopeInfo[i.targetIndex] || !isotopeInfo[i.interfererIndex])
			return 'a picked row no longer exists';
		if (i.targetIndex === i.interfererIndex) return 'the two rows must be different';
		if (!Number.isFinite(i.ratio) || i.ratio <= 0) return 'enter R greater than 0';
		return '';
	}

	/** True when an earlier interference already links the same two rows. */
	function isDuplicate(i: Interference, position: number): boolean {
		return interferences
			.slice(0, position)
			.some((o) => o.targetIndex === i.targetIndex && o.interfererIndex === i.interfererIndex);
	}

	function newId(): string {
		return typeof crypto !== 'undefined' && 'randomUUID' in crypto
			? crypto.randomUUID()
			: `int-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	}

	function add() {
		interferences = [
			...interferences,
			{ id: newId(), targetIndex: -1, interfererIndex: -1, ratio: Number.NaN }
		];
	}

	function update(id: string, patch: (i: Interference) => Interference) {
		interferences = interferences.map((i) => (i.id === id ? patch(i) : i));
	}

	function remove(id: string) {
		interferences = interferences.filter((i) => i.id !== id);
	}

	/** Picking a row is the user saying "this row" — remember what it is now. */
	function pickRow(id: string, role: InterferenceRole, value: string) {
		const index = value === '' ? -1 : Number(value);
		update(id, (i) =>
			role === 'dirty'
				? { ...i, targetIndex: index, targetRow: snapshotRow(isotopeInfo[index]) }
				: { ...i, interfererIndex: index, interfererRow: snapshotRow(isotopeInfo[index]) }
		);
	}

	function parseNumber(value: string): number {
		return value.trim() === '' ? Number.NaN : Number(value);
	}

	function setRatio(id: string, value: string) {
		update(id, (i) => ({ ...i, ratio: parseNumber(value) }));
	}

	function setRatioUncertainty(id: string, value: string) {
		const sigma = parseNumber(value);
		update(id, (i) => {
			const next = { ...i };
			if (Number.isFinite(sigma) && sigma > 0) next.ratioUncertainty = sigma;
			else delete next.ratioUncertainty;
			return next;
		});
	}

	function numberValue(value: number | undefined): string {
		return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
	}

	function confirmRows(id: string) {
		update(id, (i) => confirmInterferenceRows(i, isotopeInfo));
	}

	function dismissRemoved(index: number) {
		removedInterferences = removedInterferences.filter((_, i) => i !== index);
	}
</script>

<section
	id="interferences"
	class="mt-8 scroll-mt-24 space-y-3 rounded border border-surface-300-700 p-3"
	data-testid="interference-panel"
>
	<h3 class="text-xl font-bold">Interferences (adaptive subtraction)</h3>
	<p class="text-sm">
		When another isotope (the <em>interferer</em>) emits into the peak you measure (the
		<em>dirty</em> peak), pick one of the interferer's interference-free lines (its
		<em>clean</em> peak) and its clean:dirty count ratio <strong>R</strong>. Both must be rows
		above, so their counts are entered for every material. In every reference and unknown,
		<strong>clean-peak counts ÷ R</strong> is subtracted from the dirty peak. R is greater than 1 when
		the interferer's clean line is the stronger one.
	</p>

	{#if attentionCount > 0}
		<div
			class="space-y-3 rounded border-2 border-error-500 preset-tonal-error p-4"
			role="alert"
			data-testid="interference-attention"
		>
			<p class="text-lg font-bold">
				⚠ {attentionCount}
				{attentionCount === 1 ? 'interference needs' : 'interferences need'} your attention
			</p>
			<p class="text-sm">
				Interferences follow isotope rows. A row was changed or deleted after you set the
				interference up, so it may now correct the wrong peak. Check each one and fix it, confirm
				it, or remove it.
			</p>
			<ul class="space-y-3">
				{#each interferences.filter((i) => changedIds.has(i.id)) as interference (interference.id)}
					<li class="space-y-1 rounded border border-error-500 p-2">
						<p class="font-semibold">{describeLink(interference)}</p>
						<ul class="list-disc pl-5 text-sm">
							{#each rowChanges.filter((c) => c.interferenceId === interference.id) as change (change.role)}
								<li>
									Row {change.rowIndex + 1} ({roleName[change.role]}) was
									<strong>{describeSnapshot(change.before)}</strong>, now
									<strong>{describeSnapshot(change.after)}</strong>.
								</li>
							{/each}
						</ul>
						<div class="flex flex-wrap gap-2">
							<button
								type="button"
								class="btn preset-filled-error-500"
								onclick={() => confirmRows(interference.id)}
								disabled={interference.targetIndex < 0 ||
									interference.interfererIndex < 0 ||
									!isotopeInfo[interference.targetIndex] ||
									!isotopeInfo[interference.interfererIndex]}
							>
								These rows are correct
							</button>
							<button
								type="button"
								class="btn preset-tonal-surface"
								onclick={() => remove(interference.id)}
							>
								Remove interference
							</button>
							<span class="self-center text-sm">or re-pick the rows below.</span>
						</div>
					</li>
				{/each}
				{#each removedInterferences as removed, index (removed.interference.id)}
					<li class="space-y-1 rounded border border-error-500 p-2">
						<p class="font-semibold">Removed: {describeLink(removed.interference)}</p>
						<p class="text-sm">
							Its {roleName[removed.deletedRole]} row was deleted, so it can no longer be applied. Add
							it again below if it still applies.
						</p>
						<button
							type="button"
							class="btn preset-tonal-surface"
							onclick={() => dismissRemoved(index)}
						>
							Dismiss
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<InterferenceRatioWarnings bind:interferences {isotopeInfo} {materials} />

	{#if interferences.length === 0}
		<p class="text-sm text-surface-600-400">No interferences.</p>
	{:else}
		<ul class="space-y-3">
			{#each interferences as interference, n (interference.id)}
				{@const reason = incompleteReason(interference)}
				<li
					class="space-y-2 rounded border p-3 {changedIds.has(interference.id)
						? 'border-2 border-error-500'
						: 'border-surface-300-700'}"
					data-testid="interference-row"
				>
					<div class="grid gap-3 md:grid-cols-4 md:items-end">
						<label class="label md:col-span-2">
							<span class="label-text text-sm">Dirty peak (interfered)</span>
							<select
								class="select"
								aria-label="Dirty peak for interference {n + 1}"
								value={interference.targetIndex >= 0 ? String(interference.targetIndex) : ''}
								onchange={(e) => pickRow(interference.id, 'dirty', e.currentTarget.value)}
							>
								<option value="">Pick a row…</option>
								{#each [...isotopeInfo.keys()] as index (index)}
									<option value={String(index)}>{rowLabel(index)}</option>
								{/each}
							</select>
						</label>
						<label class="label md:col-span-2">
							<span class="label-text text-sm">Clean peak of the interferer</span>
							<select
								class="select"
								aria-label="Clean peak for interference {n + 1}"
								value={interference.interfererIndex >= 0
									? String(interference.interfererIndex)
									: ''}
								onchange={(e) => pickRow(interference.id, 'clean', e.currentTarget.value)}
							>
								<option value="">Pick a row…</option>
								{#each [...isotopeInfo.keys()] as index (index)}
									<option value={String(index)}>{rowLabel(index)}</option>
								{/each}
							</select>
						</label>
						<label class="label">
							<span class="label-text text-sm">R (clean:dirty)</span>
							<input
								class="input"
								type="number"
								min="0"
								step="any"
								aria-label="Ratio R for interference {n + 1}"
								value={numberValue(interference.ratio)}
								oninput={(e) => setRatio(interference.id, e.currentTarget.value)}
							/>
						</label>
						<label class="label">
							<span class="label-text text-sm">± σ of R (optional)</span>
							<input
								class="input"
								type="number"
								min="0"
								step="any"
								aria-label="Ratio uncertainty for interference {n + 1}"
								value={numberValue(interference.ratioUncertainty)}
								oninput={(e) => setRatioUncertainty(interference.id, e.currentTarget.value)}
							/>
						</label>
						<button
							type="button"
							class="btn preset-tonal-surface md:justify-self-start"
							onclick={() => remove(interference.id)}
						>
							Remove
						</button>
					</div>
					{#if reason}
						<p class="text-sm text-warning-700-300">Not applied yet: {reason}.</p>
					{:else if isDuplicate(interference, n)}
						<p class="text-sm text-warning-700-300">
							⚠ Same rows as an interference above, so it will be subtracted twice. Remove one
							unless that is intended.
						</p>
					{:else}
						<p class="text-sm text-surface-600-400">
							Subtracts (row {interference.interfererIndex + 1} counts ÷ {interference.ratio}) from
							row {interference.targetIndex + 1} in every material.
						</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<button type="button" class="btn preset-tonal-primary" onclick={add}>+ Add interference</button>
</section>
