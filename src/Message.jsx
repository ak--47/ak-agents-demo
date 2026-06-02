import React, { useState } from 'react';
import Markdown from './Markdown.jsx';

export default function Message({ msg }) {
	switch (msg.kind) {
		case 'user':         return <UserMsg text={msg.text} />;
		case 'text':         return <AssistantText text={msg.text} partial={msg.partial} />;
		case 'thinking':     return <Thinking text={msg.text} />;
		case 'tool_call':    return <ToolCall {...msg} />;
		case 'tool_result':  return <ToolResult {...msg} />;
		case 'done':         return <Done usage={msg.usage} />;
		case 'error':        return <ErrorMsg text={msg.text} />;
		case 'system':       return <SystemMsg text={msg.text} />;
		default:             return <SystemMsg text={`unknown event: ${JSON.stringify(msg)}`} />;
	}
}

function UserMsg({ text }) {
	return (
		<div className="msg msg-user">
			<div className="prefix">▶</div>
			<div className="body">{text}</div>
		</div>
	);
}

function AssistantText({ text, partial }) {
	return (
		<div className="msg msg-assistant">
			<div className="prefix">◆</div>
			<div className="body">
				<Markdown>{text}</Markdown>
				{partial && <span className="cursor">▍</span>}
			</div>
		</div>
	);
}

function Thinking({ text }) {
	const [open, setOpen] = useState(false);
	return (
		<div className="msg msg-thinking">
			<div className="prefix">…</div>
			<div className="body">
				<button className="collapse" onClick={() => setOpen(o => !o)}>
					{open ? '▼' : '▶'} thinking
				</button>
				{open && <pre className="thinking-text">{text}</pre>}
			</div>
		</div>
	);
}

function ToolCall({ tool_name, args, tool_call_id }) {
	const [open, setOpen] = useState(false);
	const summary = summarizeArgs(tool_name, args);
	return (
		<div className="msg msg-tool-call">
			<div className="prefix">⚙</div>
			<div className="body">
				<button className="collapse" onClick={() => setOpen(o => !o)}>
					{open ? '▼' : '▶'} <strong>{tool_name}</strong>
					{summary && <span className="tool-summary"> {summary}</span>}
					<span className="tool-id">{tool_call_id?.slice(-6)}</span>
				</button>
				{open && <pre className="tool-args">{JSON.stringify(args, null, 2)}</pre>}
			</div>
		</div>
	);
}

function ToolResult({ tool_name, result, tool_call_id, is_error }) {
	const [open, setOpen] = useState(Boolean(is_error));
	const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
	const cls = is_error ? 'msg-tool-result-error' : 'msg-tool-result';
	const lines = (text || '').split('\n').length;
	return (
		<div className={`msg ${cls}`}>
			<div className="prefix">{is_error ? '✗' : '↩'}</div>
			<div className="body">
				<button className="collapse" onClick={() => setOpen(o => !o)}>
					{open ? '▼' : '▶'} <strong>{tool_name}</strong>
					<span className="tool-summary"> {is_error ? 'error' : `${lines} line${lines === 1 ? '' : 's'}`}</span>
					<span className="tool-id">{tool_call_id?.slice(-6)}</span>
				</button>
				{open && <pre className="tool-output">{text}</pre>}
			</div>
		</div>
	);
}

function Done({ usage }) {
	if (!usage) return null;
	const cost = usage.total_cost_usd != null ? `$${usage.total_cost_usd.toFixed(4)}` : '?';
	const turns = usage.num_turns ?? '?';
	const dur = usage.duration_ms != null ? `${(usage.duration_ms / 1000).toFixed(1)}s` : '?';
	const u = usage.usage || {};
	const tokens = `in ${u.input_tokens ?? 0} · out ${u.output_tokens ?? 0} · cache_read ${u.cache_read_input_tokens ?? 0} · cache_creation ${u.cache_creation_input_tokens ?? 0}`;
	return (
		<div className="msg msg-done">
			<span className="done-stat">{cost}</span>
			<span className="done-stat">{turns} turn{turns === 1 ? '' : 's'}</span>
			<span className="done-stat">{dur}</span>
			<span className="done-tokens">{tokens}</span>
		</div>
	);
}

function ErrorMsg({ text }) {
	return (
		<div className="msg msg-error">
			<div className="prefix">!</div>
			<div className="body"><pre>{text}</pre></div>
		</div>
	);
}

function SystemMsg({ text }) {
	return <div className="msg msg-system">{text}</div>;
}

function summarizeArgs(toolName, args) {
	if (!args || typeof args !== 'object') return '';
	switch (toolName) {
		case 'Bash':       return args.command?.slice(0, 80);
		case 'Read':       return args.file_path;
		case 'Edit':
		case 'Write':      return args.file_path;
		case 'Glob':       return args.pattern;
		case 'Grep':       return args.pattern + (args.path ? ` in ${args.path}` : '');
		case 'WebFetch':   return args.url;
		case 'TodoWrite':  return `${args.todos?.length || 0} todos`;
		default: {
			const first = Object.values(args)[0];
			return typeof first === 'string' ? first.slice(0, 60) : '';
		}
	}
}
