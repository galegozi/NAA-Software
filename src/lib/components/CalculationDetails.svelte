<script lang="ts">
	/**
	 * Review-step "Calculation details" panel: every input (with where it came
	 * from), the full worked calculation for any one result, and the raw data.
	 * Replaces the old JSON-dump debug section.
	 */
	import type { IsotopeInfo, ReferenceMaterial, UnknownMaterial } from '$lib/types.js';
	import type { FissionResult } from '$lib/utils/fissionResults.js';
	import {
		buildWorkedCalculation,
		concentrationUnitLabel,
		deadTimeModelLabel,
		fmt
	} from '$lib/utils/calculationBreakdown.js';
	import { getAll as isoGA } from '../NAAMath/isotopeMath.ts';
	import MathText from './MathText.svelte';

	export type FissionInputSummary = {
		isotopeIndex: number;
		method: string;
		factor: string;
		source: string;
		parent: string;
	};

	interface Props {
		/** Isotopes as entered (what results are reported for). */
		isotopes: IsotopeInfo[];
		/** Isotopes with any proxy nuclear data substituted — what the math uses. */
		mathIsotopes: IsotopeInfo[];
		isotopeLabels: string[];
		/** Per isotope: where it came from (catalog / typed in). */
		isotopeSources: string[];
		/** Per isotope: label of the isotope it is measured through, if any. */
		proxyLabels: (string | null)[];
		references: ReferenceMaterial[];
		referenceSources: string[];
		unknowns: UnknownMaterial[];
		/** Per isotope: the reference material index its result is compared against. */
		linkedReference: number[];
		/** `measured[isotope][unknown]` — whether that result exists. */
		measured: boolean[][];
		fissionResults: Map<string, FissionResult>;
		fissionInputs: FissionInputSummary[];
		/** Ba-140 half-life and where it came from, when the La-140 correction uses it. */
		bariumSource?: string;
		/** Analysis-level details (title, description, power level, detector). */
		analysis: {
			title: string;
			description: string;
			powerLevel: number | null;
			detector: string;
			detectorPosition: string;
		};
		/** Everything, for the "raw data" view. */
		rawData: Record<string, unknown>;
	}

	let {
		isotopes,
		mathIsotopes,
		isotopeLabels,
		isotopeSources,
		proxyLabels,
		references,
		referenceSources,
		unknowns,
		linkedReference,
		measured,
		fissionResults,
		fissionInputs,
		bariumSource,
		analysis,
		rawData
	}: Props = $props();

	const sampleLabel = (m: { NETL_code?: string; sampleName?: string }, fallback: string) =>
		m.NETL_code?.trim() || m.sampleName?.trim() || fallback;
	let referenceLabels = $derived(references.map((r, i) => sampleLabel(r, `Reference ${i + 1}`)));
	let unknownLabels = $derived(unknowns.map((u, i) => sampleLabel(u, `Unknown ${i + 1}`)));

	// ---- Worked-calculation selection --------------------------------------
	let selectedUnknown = $state(0);
	let selectedIsotope = $state(0);

	let availableIsotopes = $derived(
		isotopes.map((_, i) => i).filter((i) => measured[i]?.[selectedUnknown])
	);
	// Keep the selection valid as the analysis changes.
	$effect(() => {
		if (selectedUnknown >= unknowns.length) selectedUnknown = 0;
	});
	$effect(() => {
		if (!availableIsotopes.includes(selectedIsotope) && availableIsotopes.length > 0) {
			selectedIsotope = availableIsotopes[0];
		}
	});

	let worked = $derived.by(() => {
		const i = selectedIsotope;
		const u = selectedUnknown;
		if (!measured[i]?.[u] || !mathIsotopes[i] || !unknowns[u]) return null;
		const r = linkedReference[i] ?? 0;
		const reference = references[r];
		if (!reference) return null;
		try {
			return {
				referenceIndex: r,
				calc: buildWorkedCalculation({
					isotope: mathIsotopes[i],
					isotopeIndex: i,
					isotopeLabel: isotopeLabels[i],
					proxyLabel: proxyLabels[i],
					reference,
					referenceLabel: referenceLabels[r],
					unknown: unknowns[u],
					unknownLabel: unknownLabels[u],
					fission: fissionResults.get(`${i}:${u}`),
					bariumSource
				})
			};
		} catch (error) {
			return { referenceIndex: r, error: String(error) };
		}
	});

	// ---- Inputs overview ------------------------------------------------------
	type Column = {
		role: 'Reference' | 'Unknown';
		label: string;
		m: ReferenceMaterial | UnknownMaterial;
		source: string;
	};
	let columns = $derived<Column[]>([
		...references.map((m, i) => ({
			role: 'Reference' as const,
			label: referenceLabels[i],
			m,
			source: referenceSources[i] ?? ''
		})),
		...unknowns.map((m, i) => ({
			role: 'Unknown' as const,
			label: unknownLabels[i],
			m,
			source: 'Typed in by hand'
		}))
	]);

	const materialRows: { label: string; value: (m: Column['m']) => string }[] = [
		{ label: 'Sample name', value: (m) => m.sampleName || '—' },
		{ label: 'Mass (g)', value: (m) => fmt(m.mass) },
		{ label: 'Reactor power (kW)', value: (m) => fmt(m.reactorPower) },
		{ label: 'Irradiation time (s)', value: (m) => fmt(m.irradiationTime) },
		{ label: 'Irradiation end', value: (m) => m.irradiationEnd || '—' },
		{ label: 'Counting start', value: (m) => m.measurementStartTime || '—' },
		{ label: 'Decay time (s)', value: (m) => fmt(m.decayTime) },
		{ label: 'Live time (s)', value: (m) => fmt(m.liveTime) },
		{ label: 'Real time (s)', value: (m) => fmt(m.realTime) },
		{ label: 'Fluence (n/cm²)', value: (m) => fmt(m.fluence) },
		{ label: 'Irradiation type', value: (m) => m.irradiationType ?? '—' },
		{ label: 'Dead-time model', value: (m) => deadTimeModelLabel(m.dtType) },
		{
			label: 'Counting mode',
			value: (m) => (m.countingMode === 'compton' ? 'Compton-suppressed' : 'Normal')
		}
	];

	function countsCell(m: Column['m'], i: number): string {
		const c = m.counts?.[i];
		if (!c || (!c.netCounts && !c.grossCounts)) return '—';
		return `${fmt(c.netCounts)} ± ${fmt(c.uncertainty)}`;
	}
	function grossCell(m: Column['m'], i: number): string {
		const c = m.counts?.[i];
		return c && c.grossCounts ? fmt(c.grossCounts) : '—';
	}
	function positionalCell(m: Column['m'], i: number): string | null {
		const c = m.counts?.[i];
		if (!c) return null;
		const factors = [
			c.grossCountsPositionalCorrectionFactor,
			c.netCountsPositionalCorrectionFactor,
			c.uncertaintyPositionalCorrectionFactor
		].map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 1));
		return factors.every((v) => v === 1) ? null : factors.map((v) => fmt(v)).join(' / ');
	}
	let anyPositional = $derived(
		isotopes.some((_, i) => columns.some((col) => positionalCell(col.m, i) !== null))
	);

	function halfLifeSeconds(iso: IsotopeInfo): string {
		try {
			return fmt(isoGA(iso).halfLifeSeconds);
		} catch {
			return '—';
		}
	}
	function decayConstant(iso: IsotopeInfo): string {
		try {
			return fmt(isoGA(iso).decayConstant);
		} catch {
			return '—';
		}
	}

	let copied = $state(false);
	async function copyRaw() {
		await navigator.clipboard.writeText(JSON.stringify(rawData, null, 2));
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	const th = 'border border-surface-300-700 px-3 py-1.5 text-left align-bottom font-semibold';
	const td = 'border border-surface-300-700 px-3 py-1.5 align-top';
	const num =
		'border border-surface-300-700 px-3 py-1.5 text-right align-top tabular-nums whitespace-nowrap';
</script>

<details class="calc-details mt-4 rounded-lg border border-surface-300-700">
	<summary
		class="cursor-pointer rounded-lg px-4 py-3 text-lg font-semibold hover:bg-surface-500/10"
	>
		Calculation details
		<span class="block text-sm font-normal text-surface-600-400">
			Every input, the full worked calculation for any result, and the raw data.
		</span>
	</summary>

	<div class="space-y-4 px-4 pb-4">
		<!-- ================================================================ -->
		<details open class="rounded border border-surface-300-700 p-3">
			<summary class="cursor-pointer text-lg font-bold">1. Worked calculation</summary>
			<p class="mt-2 text-sm">
				Choose a result to see how it was calculated, step by step: the formula, the same formula
				with your numbers in it, and the answer. The final value matches the results table above.
			</p>

			{#if unknowns.length === 0 || references.length === 0}
				<p class="mt-2 text-sm italic">
					Add at least one reference and one unknown to see a calculation.
				</p>
			{:else}
				<div class="mt-3 flex flex-wrap gap-4">
					<label class="label w-auto">
						<span class="text-sm font-semibold">Unknown sample</span>
						<select class="select" bind:value={selectedUnknown}>
							{#each unknownLabels as label, u (u)}
								<option value={u}>{label}</option>
							{/each}
						</select>
					</label>
					<label class="label w-auto">
						<span class="text-sm font-semibold">Isotope</span>
						<select class="select" bind:value={selectedIsotope}>
							{#each availableIsotopes as i (i)}
								<option value={i}
									>{isotopeLabels[i]}{fissionResults.get(`${i}:${selectedUnknown}`)?.applied
										? ' (fission-corrected)'
										: ''}</option
								>
							{/each}
						</select>
					</label>
				</div>

				{#if availableIsotopes.length === 0}
					<p class="mt-3 text-sm italic">No isotopes were measured for this unknown.</p>
				{:else if worked && 'error' in worked}
					<p class="mt-3 text-sm text-error-500">
						This result could not be calculated: {worked.error}
					</p>
				{:else if worked}
					{@const calc = worked.calc}
					<p class="mt-3 text-sm">
						<strong>{isotopeLabels[selectedIsotope]}</strong> in
						<strong>{unknownLabels[selectedUnknown]}</strong>, compared against reference
						<strong>{referenceLabels[worked.referenceIndex]}</strong>. Subscript <em>R</em> =
						reference,
						<em>U</em> = unknown.
					</p>

					<ol class="mt-3 space-y-5">
						{#each calc.sections as section, s (section.id)}
							<li>
								<h4 class="text-base font-bold">{s + 1}. {section.title}</h4>
								<p class="mb-2 text-sm text-surface-700-300">{section.intro}</p>
								{#if section.rows.length > 0}
									<div class="overflow-x-auto">
										<table class="w-full border-collapse text-sm">
											<thead class="bg-surface-500/10">
												<tr>
													<th class={th}>Quantity</th>
													<th class={th}>Formula</th>
													<th class={th}>With your numbers</th>
													<th class="{th} text-right">Result</th>
												</tr>
											</thead>
											<tbody>
												{#each section.rows as row, r (r)}
													<tr class={row.emphasis ? 'bg-primary-500/10 font-semibold' : ''}>
														<td class={td}>
															{row.quantity}
															{#if row.note}
																<span class="block text-xs font-normal text-surface-600-400"
																	>{row.note}</span
																>
															{/if}
														</td>
														<td class="{td} font-serif italic"><MathText text={row.formula} /></td>
														<td class="{td} font-mono text-xs"
															><MathText text={row.substituted} /></td
														>
														<td class={num}><MathText text={row.result} /></td>
													</tr>
												{/each}
											</tbody>
										</table>
									</div>
								{/if}
								{#if section.shares}
									<div class="mt-2 space-y-1 text-sm">
										<p class="font-semibold">Where the uncertainty comes from</p>
										{#each section.shares as share (share.label)}
											<div class="grid grid-cols-[14rem_1fr_7rem] items-center gap-2">
												<span><MathText text={share.label} /></span>
												<span class="h-3 rounded bg-surface-500/15">
													<span
														class="block h-3 rounded bg-primary-500"
														style="width: {Math.max(0, Math.min(1, share.share)) * 100}%"
													></span>
												</span>
												<span class="text-right tabular-nums"
													>{share.value} · {Math.round(share.share * 100)}%</span
												>
											</div>
										{/each}
									</div>
								{/if}
								{#if section.footnotes}
									{#each section.footnotes as note, n (n)}
										<p class="mt-2 text-xs text-surface-700-300">{note}</p>
									{/each}
								{/if}
							</li>
						{/each}
					</ol>

					<div class="mt-5 rounded border-2 border-primary-500 p-3 text-center">
						<span class="text-sm">Reported result</span>
						<span class="block text-xl font-bold">
							{calc.reported.value} ± {calc.reported.uncertainty}
							{calc.reported.unitLabel}{#if calc.reported.fissionCorrected}<sup>†</sup>{/if}
						</span>
						{#if calc.reported.fissionCorrected}
							<span class="text-xs">† fission-interference corrected</span>
						{/if}
					</div>
				{/if}
			{/if}
		</details>

		<!-- ================================================================ -->
		<details class="rounded border border-surface-300-700 p-3">
			<summary class="cursor-pointer text-lg font-bold">2. All inputs</summary>
			<p class="mt-2 text-sm">
				Every value that went into the calculation, whether you typed it, loaded it from a Maestro
				file, or it came from the shared catalog.
			</p>

			<h4 class="mt-4 mb-1 font-bold">Analysis</h4>
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
				<dt class="font-semibold">Title</dt>
				<dd>{analysis.title || '—'}</dd>
				<dt class="font-semibold">Description</dt>
				<dd class="whitespace-pre-line">{analysis.description || '—'}</dd>
				<dt class="font-semibold">Reactor power level</dt>
				<dd>{analysis.powerLevel !== null ? `${fmt(analysis.powerLevel)} kW` : '—'}</dd>
				<dt class="font-semibold">Detector</dt>
				<dd>{analysis.detector || '—'}</dd>
				<dt class="font-semibold">Detector position</dt>
				<dd>{analysis.detectorPosition || '—'}</dd>
			</dl>

			<h4 class="mt-5 mb-1 font-bold">Isotopes</h4>
			<div class="overflow-x-auto">
				<table class="w-full border-collapse text-sm">
					<thead class="bg-surface-500/10">
						<tr>
							<th class={th}>Isotope</th>
							<th class="{th} text-right">γ energy (keV)</th>
							<th class="{th} text-right">Half-life</th>
							<th class="{th} text-right">T<sub>½</sub> (s)</th>
							<th class="{th} text-right">λ (s<sup>−1</sup>)</th>
							<th class={th}>Compared against</th>
							<th class={th}>Source</th>
						</tr>
					</thead>
					<tbody>
						{#each isotopes as iso, i (i)}
							<tr>
								<td class={td}>
									{isotopeLabels[i]}
									{#if proxyLabels[i]}
										<span class="block text-xs text-surface-600-400"
											>measured through {proxyLabels[i]} (its half-life is used)</span
										>
									{/if}
								</td>
								<td class={num}>{fmt(iso.energy)}</td>
								<td class={num}>{fmt(iso.halfLife)} {iso.unit}</td>
								<td class={num}><MathText text={halfLifeSeconds(mathIsotopes[i] ?? iso)} /></td>
								<td class={num}><MathText text={decayConstant(mathIsotopes[i] ?? iso)} /></td>
								<td class={td}>{referenceLabels[linkedReference[i] ?? 0] ?? '—'}</td>
								<td class={td}>{isotopeSources[i]}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<h4 class="mt-5 mb-1 font-bold">Samples</h4>
			<div class="overflow-x-auto">
				<table class="w-full border-collapse text-sm">
					<thead class="bg-surface-500/10">
						<tr>
							<th class={th}></th>
							{#each columns as col, c (c)}
								<th class={th}>
									<span class="block text-xs font-normal text-surface-600-400">{col.role}</span>
									{col.label}
								</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						<tr>
							<td class="{td} font-semibold">Source</td>
							{#each columns as col, c (c)}
								<td class={td}>{col.source}</td>
							{/each}
						</tr>
						{#each materialRows as row (row.label)}
							<tr>
								<td class="{td} font-semibold whitespace-nowrap">{row.label}</td>
								{#each columns as col, c (c)}
									<td class={num}><MathText text={row.value(col.m)} /></td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<h4 class="mt-5 mb-1 font-bold">Peak counts (net ± uncertainty, gross)</h4>
			<div class="overflow-x-auto">
				<table class="w-full border-collapse text-sm">
					<thead class="bg-surface-500/10">
						<tr>
							<th class={th}>Isotope</th>
							{#each columns as col, c (c)}
								<th class={th}>
									<span class="block text-xs font-normal text-surface-600-400">{col.role}</span>
									{col.label}
								</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each isotopeLabels as isotopeLabel, i (i)}
							<tr>
								<td class="{td} font-semibold">{isotopeLabel}</td>
								{#each columns as col, c (c)}
									{@const pos = positionalCell(col.m, i)}
									<td class={num}>
										<MathText text={countsCell(col.m, i)} />
										<span class="block text-xs text-surface-600-400"
											>gross <MathText text={grossCell(col.m, i)} /></span
										>
										{#if pos}
											<span class="block text-xs text-warning-700-300">positional {pos}</span>
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if anyPositional}
				<p class="mt-1 text-xs">
					Positional correction factors are shown as gross / net / uncertainty.
				</p>
			{/if}

			<h4 class="mt-5 mb-1 font-bold">Certified concentrations in the reference materials</h4>
			<div class="overflow-x-auto">
				<table class="w-full border-collapse text-sm">
					<thead class="bg-surface-500/10">
						<tr>
							<th class={th}>Isotope</th>
							{#each referenceLabels as referenceLabel, r (r)}
								<th class={th}>{referenceLabel}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each isotopeLabels as isotopeLabel, i (i)}
							<tr>
								<td class="{td} font-semibold">{isotopeLabel}</td>
								{#each references as ref, r (r)}
									{@const value = ref.knownConcentration?.[i]}
									<td class="{num} {linkedReference[i] === r ? 'font-semibold' : ''}">
										{#if typeof value === 'number' && value > 0}
											<MathText text={fmt(value)} /> ± <MathText
												text={fmt(ref.knownUncertainty?.[i] ?? 0)}
											/>
											{concentrationUnitLabel(ref.concentrationUnits?.[i])}
										{:else}
											—
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="mt-1 text-xs">Bold = the reference each isotope is actually compared against.</p>

			{#if fissionInputs.length > 0}
				<h4 class="mt-5 mb-1 font-bold">Fission-interference choices (Step 1)</h4>
				<div class="overflow-x-auto">
					<table class="w-full border-collapse text-sm">
						<thead class="bg-surface-500/10">
							<tr>
								<th class={th}>Isotope</th>
								<th class={th}>Method</th>
								<th class={th}>Fissile parent</th>
								<th class="{th} text-right">Factor ± uncertainty</th>
								<th class={th}>Source</th>
							</tr>
						</thead>
						<tbody>
							{#each fissionInputs as entry (entry.isotopeIndex)}
								<tr>
									<td class={td}>{isotopeLabels[entry.isotopeIndex]}</td>
									<td class={td}>{entry.method}</td>
									<td class={td}>{entry.parent}</td>
									<td class={num}><MathText text={entry.factor} /></td>
									<td class={td}>{entry.source}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if bariumSource}
					<p class="mt-1 text-sm">Ba-140 half-life (La-140 special correction): {bariumSource}.</p>
				{/if}
			{/if}
		</details>

		<!-- ================================================================ -->
		<details class="rounded border border-surface-300-700 p-3">
			<summary class="cursor-pointer text-lg font-bold">3. Raw data (for troubleshooting)</summary>
			<p class="mt-2 text-sm">
				The complete data behind this analysis in machine-readable form. Useful when reporting a
				problem — copy it and paste it into your message.
			</p>
			<button type="button" class="mt-2 btn preset-tonal" onclick={copyRaw}>
				{copied ? 'Copied ✓' : 'Copy raw data'}
			</button>
			<pre
				class="mt-2 max-h-96 overflow-auto rounded bg-surface-500/10 p-3 text-xs">{JSON.stringify(
					rawData,
					null,
					2
				)}</pre>
		</details>
	</div>
</details>
