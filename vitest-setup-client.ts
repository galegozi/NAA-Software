// Setup for the `client` (browser) Vitest project.
//
// In the real app, SvelteKit's client bootstrap sets `globalThis.__sveltekit_dev.env`
// before any component loads, and `$env/dynamic/public` reads it (in dev/serve mode,
// which is what Vitest runs in). Component tests mount components without that
// bootstrap, so provide the empty public env the app would otherwise see — every
// `PUBLIC_*` override then falls back to its default.
const sveltekitGlobal = globalThis as typeof globalThis & {
	__sveltekit_dev?: { env?: Record<string, string> };
};
sveltekitGlobal.__sveltekit_dev ??= {};
sveltekitGlobal.__sveltekit_dev.env ??= {};
