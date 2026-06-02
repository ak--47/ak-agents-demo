import React, { useEffect, useState } from 'react';
import ConfigPanel from './ConfigPanel.jsx';
import SessionView from './SessionView.jsx';
import { Session, backendReachable } from './lib/client.js';
import { BACKENDS, getApiConfig } from './lib/config.js';

const STORAGE_KEY = 'akcc-demo-config-v1';

function currentBackendLabel() {
	const { backendId } = getApiConfig();
	return BACKENDS.find(b => b.id === backendId)?.label?.split(' ')[0] || 'ak-agent';
}

export default function App() {
	const [phase, setPhase] = useState('config');   // 'config' | 'connecting' | 'active' | 'error'
	const [session, setSession] = useState(null);
	const [error, setError] = useState(null);
	const [reachable, setReachable] = useState(null);
	const [brand, setBrand] = useState(currentBackendLabel());

	function recheck() {
		setBrand(currentBackendLabel());
		setReachable(null);
		backendReachable().then(setReachable);
	}

	useEffect(() => { backendReachable().then(setReachable); }, []);

	function loadStoredConfig() {
		try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
	}
	function persistConfig(cfg) {
		try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
	}

	async function handleStart(config) {
		persistConfig(config);
		setError(null);
		setPhase('connecting');
		try {
			// Create the Session but do NOT call .connect() here — SessionView
			// subscribes to events in its useEffect and then calls .connect(),
			// which avoids a race where session_ready fires before the listener
			// is attached.
			const s = await Session.create(config);
			setSession(s);
			setPhase('active');
		} catch (err) {
			setError(`${err.message}${err.run_id ? ` (run_id=${err.run_id})` : ''}`);
			setPhase('error');
		}
	}

	function endSession() {
		session?.close();
		setSession(null);
		setPhase('config');
		setError(null);
	}

	return (
		<div className="app">
			<header className="topbar">
				<div className="brand">
					<span className="brand-mark">◆</span>
					<span className="brand-name">{brand}</span>
					<span className="brand-tag">demo</span>
				</div>
				<div className="topbar-right">
					{reachable === false && <span className="badge bad">backend unreachable</span>}
					{reachable === true && <span className="badge ok">backend ready</span>}
					{phase === 'active' && (
						<button className="btn-ghost" onClick={endSession}>End session</button>
					)}
				</div>
			</header>

			{phase === 'config' && (
				<ConfigPanel
					initial={loadStoredConfig()}
					onStart={handleStart}
					backendReachable={reachable}
					onApiChange={recheck}
				/>
			)}

			{phase === 'connecting' && (
				<div className="centered">
					<div className="card">
						<div className="spinner" />
						<div>Provisioning session…</div>
						<div className="hint">handshake → JWT → WS connect → session_init</div>
					</div>
				</div>
			)}

			{phase === 'error' && (
				<div className="centered">
					<div className="card error">
						<h3>Something went wrong</h3>
						<pre className="error-text">{error}</pre>
						<button className="btn-primary" onClick={() => setPhase('config')}>
							Back to config
						</button>
					</div>
				</div>
			)}

			{phase === 'active' && session && (
				<SessionView session={session} onEnd={endSession} />
			)}
		</div>
	);
}
