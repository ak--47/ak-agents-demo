import React, { useEffect, useRef, useState } from 'react';
import Message from './Message.jsx';
import FilesPanel from './FilesPanel.jsx';
import { getApiConfig } from './lib/config.js';

export default function SessionView({ session, onEnd }) {
	const [messages, setMessages] = useState([]);
	const [ready, setReady] = useState(false);
	const [busy, setBusy] = useState(false);
	const [readyInfo, setReadyInfo] = useState(null);
	const [input, setInput] = useState('');
	const [connState, setConnState] = useState('connecting'); // connecting | connected | disconnected
	const [filesRefreshKey, setFilesRefreshKey] = useState(0);
	const [awaitingFirstToken, setAwaitingFirstToken] = useState(false);
	const scrollRef = useRef(null);
	// Only ak-local-agent (self-hosted, scale-to-zero) pays a real cold start.
	// claude / google / vertex are managed + warm, so suppress the hint for them.
	const coldStartBackend = getApiConfig().backendId === 'local';

	useEffect(() => {
		const offs = [];
		offs.push(session.on('connected', () => setConnState('connected')));
		offs.push(session.on('disconnected', ({ reason }) => {
			setConnState('disconnected');
			append({ kind: 'system', text: `disconnected: ${reason} — sticky-session grace is ~5 min; click Reconnect to resume` });
		}));
		offs.push(session.on('ready', info => {
			setReady(true);
			setReadyInfo(info);
			if (info?.resumed) append({ kind: 'system', text: `resumed (workspace + history preserved)` });
		}));
		offs.push(session.on('text', ({ text, partial }) => { setAwaitingFirstToken(false); append({ kind: 'text', text, partial }); }));
		offs.push(session.on('thinking', ({ text }) => { setAwaitingFirstToken(false); append({ kind: 'thinking', text }); }));
		offs.push(session.on('tool_call', call => { setAwaitingFirstToken(false); append({ kind: 'tool_call', ...call }); }));
		offs.push(session.on('tool_result', res => {
			append({ kind: 'tool_result', ...res });
			// Likely the agent touched the FS; refresh file panel.
			setFilesRefreshKey(k => k + 1);
		}));
		offs.push(session.on('done', ({ usage }) => {
			append({ kind: 'done', usage });
			setBusy(false);
			setAwaitingFirstToken(false);
			setFilesRefreshKey(k => k + 1);
		}));
		offs.push(session.on('cleared', () => { setMessages([]); }));
		offs.push(session.on('error', ({ error }) => { append({ kind: 'error', text: error }); setBusy(false); setAwaitingFirstToken(false); }));

		// Listeners attached → safe to open the WS now.
		session.connect();
		return () => offs.forEach(off => off?.());
	}, [session]);

	useEffect(() => {
		// Auto-scroll if user is near the bottom (within 200px).
		const el = scrollRef.current;
		if (!el) return;
		const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 200;
		if (nearBottom) el.scrollTop = el.scrollHeight;
	}, [messages]);

	function append(msg) {
		setMessages(prev => [...prev, { ...msg, ts: Date.now() }]);
	}

	function send() {
		const text = input.trim();
		if (!text || !ready || busy) return;
		append({ kind: 'user', text });
		try {
			session.send(text);
			setBusy(true);
			setAwaitingFirstToken(true);
			setInput('');
		} catch (err) {
			append({ kind: 'error', text: err.message });
		}
	}

	function reconnect() {
		setConnState('connecting');
		session.connect(); // sticky resume — within 5min grace, server replays session_ready { resumed: true }
	}

	function onKeyDown(e) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}

	return (
		<div className="session">
			<div className="session-meta">
				<div className="meta-row">
					<span className="meta-key">sid</span>
					<code className="meta-val">{session.sid.slice(0, 8)}…</code>
					<span className="meta-key">model</span>
					<code className="meta-val">{session.model}</code>
					{readyInfo?.mode && <span className="mode-badge">{readyInfo.mode === 'chat' ? '💬 chat' : '🛠️ code'}</span>}
					{readyInfo?.repo_cloned && <span className="badge ok">repo cloned</span>}
					{readyInfo?.resumed && <span className="badge ok">resumed</span>}
					{connState === 'disconnected' && (
						<>
							<span className="badge bad">disconnected</span>
							<button className="btn-ghost btn-tiny" onClick={reconnect}>Reconnect</button>
						</>
					)}
					{connState === 'connecting' && <span className="badge">connecting…</span>}
				</div>
				{readyInfo && (
					<div className="meta-row tiny">
						<span>{readyInfo.bundled_skills?.length || 0} bundled · </span>
						<span>{readyInfo.user_scoped_skills?.length || 0} user · </span>
						<span>{readyInfo.handshake_skills?.length || 0} handshake skills</span>
						<span> · {readyInfo.commands?.length || 0} commands</span>
					</div>
				)}
			</div>

			<div className="session-body">
				<div ref={scrollRef} className="messages">
					{messages.length === 0 && ready && (
						<div className="empty">
							<div>Session ready. Try a prompt.</div>
							<div className="hint">e.g. "list files in the current directory and summarize the project"</div>
						</div>
					)}
					{messages.length === 0 && !ready && (
						<div className="empty"><div className="spinner" /><div>Initializing agent…</div></div>
					)}
					{messages.map((m, i) => <Message key={i} msg={m} />)}
					{busy && <div className="thinking-indicator"><span /><span /><span /></div>}
					{busy && awaitingFirstToken && coldStartBackend && (
						<div className="hint cold-start-hint">
							Waiting for the model… ak-local-agent is self-hosted and scales to zero, so
							it loads a 35B model from storage on the first message — this can take
							several minutes (up to ~10 min). Subsequent turns are fast.
						</div>
					)}
				</div>

				<FilesPanel session={session} refreshKey={filesRefreshKey} ready={ready} />
			</div>

			<div className="composer">
				<textarea
					rows={3}
					value={input}
					onChange={e => setInput(e.target.value)}
					onKeyDown={onKeyDown}
					placeholder={
						connState === 'disconnected' ? 'Disconnected — click Reconnect to resume within grace.' :
						ready ? 'Type a message — Enter to send, Shift+Enter for newline' : 'Waiting for session_ready…'
					}
					disabled={!ready || busy || connState !== 'connected'}
				/>
				<div className="composer-actions">
					<button className="btn-primary" onClick={send} disabled={!ready || busy || !input.trim()}>
						Send
					</button>
					<button className="btn-ghost" onClick={() => session.stop()} disabled={!busy}>
						Stop
					</button>
					<button className="btn-ghost" onClick={() => session.clear()} disabled={busy}>
						Clear conversation
					</button>
				</div>
			</div>
		</div>
	);
}
