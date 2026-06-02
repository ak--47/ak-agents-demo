/**
 * Thin client over the shared ak-agent public API (ak-claude-code /
 * ak-google-agent / ak-local-agent — byte-identical contract). The target
 * service + X-Auth secret come from the runtime config (the UI switcher).
 *
 *   const session = await Session.create(config);
 *   session.on('text', text => ...);
 *   session.on('tool_call', call => ...);
 *   ...
 *   session.send('build me a thing');
 *   session.stop();
 *   session.clear();
 *   session.disconnect();   // ends WS but keeps server-side session in 5min grace
 *   session.connect();      // re-attach within grace → session_ready { resumed: true }
 *   session.close();        // disconnect + give up; server tears down after grace
 *
 * Internally: POST /sessions → JWT → Socket.IO connect → session_init →
 * forward all server-to-client events out via the EventEmitter-like API.
 *
 * File transfer:
 *   await session.uploadFile(file, 'docs/spec.pdf');
 *   const tree = await session.listFiles();
 *   const blob = await session.downloadFile('output/report.pdf');
 *   await session.deleteFile('tmp.log');
 */

import { io as socketIO } from 'socket.io-client';
import { resolveApi } from './config.js';

// Backend + secret are resolved at call time from the runtime config (the UI
// switcher), so the same build talks to any of the three sibling services.

// `backendArg` (when given) is the EXPLICIT target URL to probe — callers pass it
// so the result tracks the dropdown's live selection, not the persisted config in
// localStorage (which lags a just-changed selection and would return the previous
// backend's model vocabulary, e.g. gemini ids while "local" is selected).
export async function fetchSupportedModels(backendArg) {
	const backend = (backendArg || resolveApi().backend || '').replace(/\/$/, '');
	if (!backend) return [];
	try {
		const r = await fetch(`${backend}/docs`);
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		const j = await r.json();
		return j.supported_models || [];
	} catch {
		return [];
	}
}

export async function backendReachable() {
	const { backend } = resolveApi();
	if (!backend) return false;
	// Retry a couple times — a scale-from-zero instance can drop the very first
	// probe while it boots, and we don't want a transient blip to read as "down".
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const r = await fetch(`${backend}/health`, { method: 'GET' });
			if (r.ok) return true;
		} catch { /* not up yet */ }
		if (attempt < 2) await new Promise(res => setTimeout(res, 1500));
	}
	return false;
}

/**
 * Wrap a Socket.IO session in a small EventEmitter-like object that React
 * can subscribe to without leaking transport details.
 */
export class Session {
	static async create(config) {
		const { backend, xAuth } = resolveApi();
		if (!backend) throw new Error('No backend selected — pick a service in the config panel.');
		const r = await fetch(`${backend}/sessions`, {
			method: 'POST',
			// include credentials so the browser STORES the Cloud Run session-
			// affinity cookie (GAESA); subsequent WS + file/skill calls send it
			// back and land on the same instance that holds the session state.
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'X-Auth-Header': xAuth
			},
			body: JSON.stringify(config)
		});
		const body = await r.json();
		if (!r.ok) {
			const err = new Error(body.error || `Handshake failed (HTTP ${r.status})`);
			err.run_id = body.run_id;
			err.status = r.status;
			throw err;
		}
		// Pin the backend the session was created against — file/skill HTTP ops
		// must hit the same service (and instance, via affinity cookie).
		return new Session(body, backend);
	}

	constructor(handshake, backend) {
		this.handshake = handshake;
		this.backend = (backend || resolveApi().backend || '').replace(/\/$/, '');
		this.sid = handshake.sid;
		this.session_token = handshake.session_token;
		this.ws_url = handshake.ws_url;
		this.model = handshake.model;
		this.expires_at = handshake.expires_at;
		this.listeners = new Map();
		this.socket = null;
		this.ready = false;
		this.lastReadyInfo = null;
	}

	on(event, fn) {
		if (!this.listeners.has(event)) this.listeners.set(event, new Set());
		this.listeners.get(event).add(fn);
		return () => this.listeners.get(event)?.delete(fn);
	}

	#emit(event, payload) {
		const fns = this.listeners.get(event);
		if (fns) for (const fn of fns) fn(payload);
	}

	connect() {
		if (this.socket && this.socket.connected) return;
		// Tear down any prior socket cleanly so listeners don't leak.
		if (this.socket) { try { this.socket.removeAllListeners(); } catch { /* ignore */ } }

		this.socket = socketIO(this.ws_url, {
			auth: { token: this.session_token },
			reconnection: false,            // we control reconnects via the sticky-session resume protocol
			transports: ['websocket'],
			withCredentials: true           // send the GAESA affinity cookie so the WS lands on the session's instance
		});

		// Forward every public event we care about. Names mirror lib/docs.js EVENTS.
		const passthrough = [
			'session_ready', 'session_text', 'session_thinking',
			'session_tool_call', 'session_tool_result',
			'session_done', 'session_error', 'session_cleared',
			'session_permission_request'
		];
		for (const ev of passthrough) {
			this.socket.on(ev, payload => this.#emit(ev.replace(/^session_/, ''), payload));
		}

		this.socket.on('connect', () => {
			this.#emit('connected', { socket_id: this.socket.id });
			this.socket.emit('session_init');
		});
		this.socket.on('connect_error', err => this.#emit('error', { error: err.message }));
		this.socket.on('disconnect', reason => {
			this.ready = false;
			this.#emit('disconnected', { reason });
		});

		this.socket.on('session_ready', (info) => {
			this.ready = true;
			this.lastReadyInfo = info;
		});
	}

	send(message) {
		if (!this.socket || !this.ready) throw new Error('Not ready');
		this.socket.emit('session_message', { message });
	}

	stop() { this.socket?.emit('session_stop'); }

	clear() { this.socket?.emit('session_clear'); }

	/** Drop the WS without telling the server to give up — sticky-session grace keeps state alive. */
	disconnect() {
		this.socket?.disconnect();
		this.ready = false;
	}

	/** Final teardown — disconnect + drop references. Server still holds the session for grace; the next session_init wins it back if you reuse the same JWT. */
	close() {
		this.disconnect();
		this.socket = null;
	}

	// ─── File transfer (HTTP) ─────────────────────────────────────────

	async listFiles(subpath) {
		const url = subpath
			? `${this.backend}/sessions/${this.sid}/files?path=${encodeURIComponent(subpath)}`
			: `${this.backend}/sessions/${this.sid}/files`;
		const r = await fetch(url, { credentials: 'include', headers: { Authorization: `Bearer ${this.session_token}` } });
		const body = await r.json();
		if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
		return body;
	}

	async uploadFile(file, targetPath) {
		const fd = new FormData();
		fd.append('file', file);
		if (targetPath) fd.append('path', targetPath);
		const r = await fetch(`${this.backend}/sessions/${this.sid}/files`, {
			method: 'POST',
			credentials: 'include',
			headers: { Authorization: `Bearer ${this.session_token}` },
			body: fd
		});
		const body = await r.json();
		if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
		return body;
	}

	async downloadFile(relPath) {
		const r = await fetch(`${this.backend}/sessions/${this.sid}/files/${relPath.split('/').map(encodeURIComponent).join('/')}`, {
			credentials: 'include',
			headers: { Authorization: `Bearer ${this.session_token}` }
		});
		if (!r.ok) {
			const body = await r.json().catch(() => ({}));
			throw new Error(body.error || `HTTP ${r.status}`);
		}
		return await r.blob();
	}

	async deleteFile(relPath) {
		const r = await fetch(`${this.backend}/sessions/${this.sid}/files/${relPath.split('/').map(encodeURIComponent).join('/')}`, {
			method: 'DELETE',
			credentials: 'include',
			headers: { Authorization: `Bearer ${this.session_token}` }
		});
		const body = await r.json();
		if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
		return body;
	}
}

// ─── Skills upload (live, mid-session) ──────────────────────────────

export async function uploadSkill(session_token, sid, { name, content, scope = 'session' }) {
	const { backend } = resolveApi();
	const r = await fetch(`${backend}/sessions/${sid}/skills`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'Authorization': `Bearer ${session_token}`
		},
		body: JSON.stringify({ name, content, scope })
	});
	const body = await r.json();
	if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
	return body;
}

export async function listSkills(session_token, sid) {
	const { backend } = resolveApi();
	const r = await fetch(`${backend}/sessions/${sid}/skills`, {
		credentials: 'include',
		headers: { 'Authorization': `Bearer ${session_token}` }
	});
	const body = await r.json();
	if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
	return body;
}
