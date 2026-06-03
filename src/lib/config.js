/**
 * Runtime API config for the demo — which backend to talk to + the shared
 * X-Auth-Header secret. Both are chosen in the UI and persisted to
 * localStorage, so the SAME static build switches between the four sibling
 * services (ak-claude-code / ak-google-agent / ak-local-agent / ak-vertex-agent)
 * without a rebuild and WITHOUT baking the secret into the bundle.
 *
 * The four services expose a byte-identical API; only the base URL and the
 * model vocabulary differ. The X-Auth-Header value is shared across all four.
 */

// Known prod services. `id` is the dropdown value; `url` is the base. `custom`
// lets you point at a local dev server or any other deployment at runtime.
export const BACKENDS = [
	{ id: 'claude', label: 'ak-claude-code (Claude)', url: 'https://ak-claude-code-lmozz6xkha-uc.a.run.app' },
	{ id: 'google', label: 'ak-google-agent (Gemini)', url: 'https://ak-google-agent-lmozz6xkha-uc.a.run.app' },
	{ id: 'local', label: 'ak-local-agent (Qwen / self-hosted)', url: 'https://ak-local-agent-lmozz6xkha-uc.a.run.app' },
	{ id: 'vertex', label: 'ak-vertex-agent (Qwen / Vertex MaaS)', url: 'https://ak-vertex-agent-lmozz6xkha-uc.a.run.app' },
	{ id: 'localhost', label: 'localhost:8080 (dev)', url: 'http://localhost:8080' },
	{ id: 'custom', label: 'Custom URL…', url: '' }
];

const STORAGE_KEY = 'akagent-demo-api-v1';

// Build-time fallbacks (optional): VITE_BACKEND_URL / VITE_X_AUTH_HEADER in
// demo/.env still seed the first run, but the UI fields always win.
const ENV_BACKEND = import.meta.env.VITE_BACKEND_URL || '';
const ENV_XAUTH = import.meta.env.VITE_X_AUTH_HEADER || '';

function defaults() {
	return {
		backendId: ENV_BACKEND ? 'custom' : 'local',
		customUrl: ENV_BACKEND || '',
		xAuth: ENV_XAUTH || ''
	};
}

/** Read the persisted API config (merged over defaults). */
export function getApiConfig() {
	let stored = {};
	try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { /* ignore */ }
	return { ...defaults(), ...stored };
}

/** Persist a partial update to the API config; returns the merged result. */
export function setApiConfig(patch) {
	const next = { ...getApiConfig(), ...patch };
	try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
	return next;
}

/** Resolve the current API config to a concrete { backend, xAuth }. */
export function resolveApi() {
	const cfg = getApiConfig();
	const entry = BACKENDS.find(b => b.id === cfg.backendId);
	const backend = (cfg.backendId === 'custom' ? cfg.customUrl : entry?.url) || '';
	return { backend: backend.replace(/\/$/, ''), xAuth: cfg.xAuth || '' };
}
