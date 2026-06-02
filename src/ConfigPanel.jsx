import React, { useEffect, useState } from 'react';
import { fetchSupportedModels } from './lib/client.js';
import { BACKENDS, getApiConfig, setApiConfig } from './lib/config.js';

const PERMISSION_MODES = ['bypassPermissions', 'default', 'acceptEdits', 'plan', 'dontAsk'];

export default function ConfigPanel({ initial, onStart, backendReachable, onApiChange }) {
	// ── API target (which service + shared secret) ──────────────────────
	const initApi = getApiConfig();
	const [backendId, setBackendId] = useState(initApi.backendId);
	const [customUrl, setCustomUrl] = useState(initApi.customUrl || '');
	const [xAuth, setXAuth] = useState(initApi.xAuth || '');

	// ── Session config ──────────────────────────────────────────────────
	const [github_pat, setPat] = useState(initial.github_pat || '');
	const [user_id, setUserId] = useState(initial.user_id || '');
	const [repo_url, setRepoUrl] = useState(initial.repo_url || '');
	const [branch, setBranch] = useState(initial.branch || '');
	const [model, setModel] = useState(initial.model || '');
	const [system_prompt, setSystemPrompt] = useState(initial.system_prompt || '');
	const [append_system_prompt, setAppendSystemPrompt] = useState(initial.append_system_prompt || '');
	const [permission_mode, setPermissionMode] = useState(initial.permission_mode || 'bypassPermissions');
	const [max_turns, setMaxTurns] = useState(initial.max_turns || 50);
	const [auto_snapshot, setAutoSnapshot] = useState(initial.auto_snapshot || '');
	const [mode, setMode] = useState(initial.mode === 'chat' ? 'chat' : 'code');

	// Chat mode is a plain chatbot: no tools/skills/agents/repo. The coding-only
	// fields below are no-ops server-side in chat mode, so we disable them to make
	// the demo's behavior obvious.
	const isChat = mode === 'chat';

	const [models, setModels] = useState([]);

	// Persist API changes immediately, then re-probe reachability + models.
	function patchApi(patch) {
		const next = setApiConfig(patch);
		if ('backendId' in patch) setBackendId(next.backendId);
		if ('customUrl' in patch) setCustomUrl(next.customUrl);
		if ('xAuth' in patch) setXAuth(next.xAuth);
		onApiChange?.();
	}

	// Re-fetch the selected service's supported_models whenever the target
	// changes. Default the model to the first one if the current pick isn't
	// offered by this service (so switching claude→local picks a valid model).
	useEffect(() => {
		let live = true;
		// Resolve the target from LIVE state (not persisted config) so the model
		// list tracks the current dropdown pick, not a lagging localStorage value.
		const target = backendId === 'custom' ? customUrl : (BACKENDS.find(b => b.id === backendId)?.url || '');
		setModels([]); // clear stale list while the new target's models load
		fetchSupportedModels(target).then(list => {
			if (!live) return;
			setModels(list);
			setModel(prev => (prev && list.includes(prev) ? prev : (list[0] || '')));
		}).catch(() => { if (live) setModels([]); });
		return () => { live = false; };
	}, [backendId, customUrl]);

	const customSelected = backendId === 'custom';
	const targetUrl = customSelected ? customUrl : (BACKENDS.find(b => b.id === backendId)?.url || '');
	const canStart = user_id.trim() && xAuth.trim() && targetUrl.trim() && backendReachable !== false;

	function submit(e) {
		e.preventDefault();
		const cfg = {
			user_id: user_id.trim(),
			mode,
			max_turns: Number(max_turns) || 50
		};
		// Only send a model the target actually supports — otherwise let the
		// server pick its default. Guards a stale model persisted in localStorage
		// from a backend whose vocabulary has since changed (qwen2.5 -> qwen3.6),
		// or a not-yet-resolved supported_models fetch.
		if (model && models.includes(model)) cfg.model = model;
		// Coding-harness-only fields are skipped in chat mode (the server ignores
		// them anyway — chat clones no repo, runs no tools, takes no permissions).
		if (!isChat) {
			cfg.permission_mode = permission_mode;
			if (github_pat.trim()) cfg.github_pat = github_pat.trim();
			if (repo_url.trim()) cfg.repo_url = repo_url.trim();
			if (branch.trim()) cfg.branch = branch.trim();
			if (auto_snapshot.trim()) cfg.auto_snapshot = auto_snapshot.trim();
		}
		if (system_prompt.trim()) cfg.system_prompt = system_prompt.trim();
		else if (append_system_prompt.trim()) cfg.append_system_prompt = append_system_prompt.trim();
		onStart(cfg);
	}

	return (
		<form className="config-panel" onSubmit={submit}>
			<h2>New session</h2>
			<p className="hint">
				Pick a backend service, paste the shared <code>X-Auth-Header</code> secret,
				then start. All three services share the same API — switching here is the
				only change. Fields are saved in localStorage so you don't have to retype.
			</p>

			{/* ── Backend target ── */}
			<fieldset className="api-target">
				<legend>Backend</legend>
				<div className="row">
					<label className={customSelected ? '' : 'grow'}>
						<span>Service</span>
						<select value={backendId} onChange={e => patchApi({ backendId: e.target.value })}>
							{BACKENDS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
						</select>
					</label>
					{customSelected && (
						<label className="grow">
							<span>Custom base URL</span>
							<input value={customUrl} onChange={e => patchApi({ customUrl: e.target.value })}
								placeholder="https://my-service.run.app" autoComplete="off" />
						</label>
					)}
				</div>
				<label className="grow">
					<span>X-Auth-Header <em>required</em> — shared secret (matches the server's <code>X_AUTH_HEADER</code>)</span>
					<input type="password" value={xAuth} onChange={e => patchApi({ xAuth: e.target.value })}
						placeholder="paste the shared secret" autoComplete="off" />
				</label>
				<p className="hint">
					Target: <code>{targetUrl || '— pick a service —'}</code>
					{backendReachable === true && <span className="badge ok"> reachable</span>}
					{backendReachable === false && <span className="badge bad"> unreachable</span>}
				</p>
			</fieldset>

			<div className="row">
				<label className="grow">
					<span>Mode <em>required</em> — chat (plain chatbot) or code (full coding harness)</span>
					<div className="seg">
						<button type="button" className={!isChat ? 'seg-btn active' : 'seg-btn'}
							onClick={() => setMode('code')} aria-pressed={!isChat}>🛠️ code</button>
						<button type="button" className={isChat ? 'seg-btn active' : 'seg-btn'}
							onClick={() => setMode('chat')} aria-pressed={isChat}>💬 chat</button>
					</div>
				</label>
			</div>
			<p className="hint">
				{isChat
					? 'Chat mode: a plain chatbot — no tools, no skills/agents, no repo clone. Same streaming + persistence. Backs Slack/support bots.'
					: 'Code mode (default): the full coding harness — Read/Write/Edit/Bash/Glob/Grep tools, skills, agents, optional repo clone.'}
			</p>

			<div className="row">
				<label className="grow">
					<span>User ID <em>required</em> — your identity for this session</span>
					<input value={user_id} onChange={e => setUserId(e.target.value)}
						placeholder="ak@example.com" autoComplete="off" />
				</label>
			</div>

			<div className="row">
				<label className="grow">
					<span>GitHub PAT <em>optional</em> — needed for private repos / push / PRs</span>
					<input type="password" value={github_pat} onChange={e => setPat(e.target.value)} disabled={isChat}
						placeholder="ghp_… (leave blank for no GitHub auth)" autoComplete="off" />
				</label>
			</div>

			<div className="row">
				<label className="grow">
					<span>Repo URL <em>optional</em> — clones into the workspace at session start</span>
					<input value={repo_url} onChange={e => setRepoUrl(e.target.value)} disabled={isChat}
						placeholder="https://github.com/owner/repo" autoComplete="off" />
				</label>
				<label>
					<span>Branch</span>
					<input value={branch} onChange={e => setBranch(e.target.value)} disabled={isChat}
						placeholder="main" autoComplete="off" />
				</label>
			</div>

			<div className="row">
				<label>
					<span>Model</span>
					<select value={model} onChange={e => setModel(e.target.value)}>
						{models.length === 0 && <option value="">— loading… —</option>}
						{models.map(m => <option key={m} value={m}>{m}</option>)}
					</select>
				</label>
				<label>
					<span>Permission mode</span>
					<select value={permission_mode} onChange={e => setPermissionMode(e.target.value)} disabled={isChat}>
						{PERMISSION_MODES.map(m => <option key={m} value={m}>{m}</option>)}
					</select>
				</label>
				<label>
					<span>Max turns</span>
					<input type="number" min="1" max="200" value={max_turns}
						onChange={e => setMaxTurns(e.target.value)} />
				</label>
			</div>

			<label>
				<span>Append system prompt <em>optional</em></span>
				<textarea rows={2} value={append_system_prompt}
					onChange={e => setAppendSystemPrompt(e.target.value)}
					placeholder="Always run tests before committing." />
			</label>

			<label>
				<span>Auto-snapshot <em>optional</em> — label to rsync workspace + ~/.claude to GCS after disconnect</span>
				<input value={auto_snapshot} onChange={e => setAutoSnapshot(e.target.value)} disabled={isChat}
					placeholder='e.g. "experiment-1" — leave blank to disable' autoComplete="off" />
			</label>

			<details>
				<summary>Advanced — replace the entire system prompt (loses harness defaults)</summary>
				<label>
					<span>System prompt (overrides preset)</span>
					<textarea rows={4} value={system_prompt}
						onChange={e => setSystemPrompt(e.target.value)}
						placeholder="You are…" />
				</label>
			</details>

			<div className="actions">
				<button type="submit" className="btn-primary" disabled={!canStart}>
					Start session
				</button>
				{backendReachable === false && (
					<span className="hint warn">Selected backend not reachable — check the URL / that the service is up.</span>
				)}
				{!xAuth.trim() && (
					<span className="hint warn">Enter the X-Auth-Header secret to enable Start.</span>
				)}
			</div>
		</form>
	);
}
