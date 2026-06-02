import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Workspace files browser with drag-and-drop upload.
 *
 * Calls into Session.{listFiles,uploadFile,downloadFile,deleteFile}. Refreshes
 * automatically when `refreshKey` changes (parent bumps it after each
 * session_done so generated artifacts show up).
 */
export default function FilesPanel({ session, refreshKey, ready }) {
	const [tree, setTree] = useState([]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const [dropOver, setDropOver] = useState(false);
	const [open, setOpen] = useState(true);
	const fileInputRef = useRef(null);

	const refresh = useCallback(async () => {
		setError(null);
		try {
			const r = await session.listFiles();
			setTree(r.tree || []);
		} catch (err) {
			// Before the agent finishes provisioning (session_init), the workspace
			// dir doesn't exist yet and the server returns "workspace not on this
			// instance" — benign, just show empty. Only surface real errors.
			if (/not on this instance|workspace/i.test(err.message || '')) {
				setTree([]);
			} else {
				setError(err.message);
			}
		}
	}, [session]);

	// Auto-refresh only once the session is ready (workspace provisioned). Listing
	// before that always 404s on a cold connect. Manual refresh / post-upload
	// refresh still work because they fire after the user interacts.
	useEffect(() => { if (ready) refresh(); }, [refresh, refreshKey, ready]);

	async function handleUpload(files) {
		if (!files || !files.length) return;
		setBusy(true); setError(null);
		try {
			for (const file of files) {
				await session.uploadFile(file, `uploads/${file.name}`);
			}
			await refresh();
		} catch (err) {
			setError(err.message);
		} finally {
			setBusy(false);
		}
	}

	async function handleDownload(rel) {
		try {
			const blob = await session.downloadFile(rel);
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = rel.split('/').pop();
			document.body.appendChild(a);
			a.click();
			a.remove();
			URL.revokeObjectURL(url);
		} catch (err) {
			setError(err.message);
		}
	}

	async function handleDelete(rel) {
		if (!confirm(`Delete ${rel}?`)) return;
		try {
			await session.deleteFile(rel);
			await refresh();
		} catch (err) {
			setError(err.message);
		}
	}

	function onDragOver(e) { e.preventDefault(); setDropOver(true); }
	function onDragLeave() { setDropOver(false); }
	async function onDrop(e) {
		e.preventDefault();
		setDropOver(false);
		await handleUpload(Array.from(e.dataTransfer.files || []));
	}

	const fileCount = tree.filter(t => !t.is_dir).length;
	const totalSize = tree.filter(t => !t.is_dir).reduce((a, b) => a + (b.size || 0), 0);

	return (
		<div className={`files-panel ${open ? 'open' : 'closed'}`}>
			<div className="files-header" onClick={() => setOpen(o => !o)}>
				<span>{open ? '▼' : '▶'}</span>
				<strong>Workspace</strong>
				<span className="files-count">
					{fileCount} file{fileCount === 1 ? '' : 's'} · {formatBytes(totalSize)}
				</span>
				<button
					className="btn-ghost btn-tiny"
					onClick={(e) => { e.stopPropagation(); refresh(); }}
					disabled={busy}
				>↻</button>
				<button
					className="btn-ghost btn-tiny"
					onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
					disabled={busy}
				>+ Upload</button>
				<input
					ref={fileInputRef}
					type="file"
					multiple
					style={{ display: 'none' }}
					onChange={(e) => handleUpload(Array.from(e.target.files || []))}
				/>
			</div>

			{open && (
				<div
					className={`files-body ${dropOver ? 'drop-over' : ''}`}
					onDragOver={onDragOver}
					onDragLeave={onDragLeave}
					onDrop={onDrop}
				>
					{error && <div className="files-error">{error}</div>}
					{busy && <div className="files-busy"><span className="spinner" /> uploading…</div>}
					{!busy && tree.length === 0 && (
						<div className="files-empty">
							Empty workspace. Drag a file here or click <strong>+ Upload</strong>.
						</div>
					)}
					{tree.length > 0 && (
						<ul className="files-tree">
							{tree.map((entry) => (
								<li key={entry.path} className={entry.is_dir ? 'is-dir' : 'is-file'}>
									<span className="ftype">{entry.is_dir ? '📁' : entry.is_symlink ? '🔗' : '📄'}</span>
									<span className="fpath">{entry.path}</span>
									{!entry.is_dir && (
										<>
											<span className="fsize">{formatBytes(entry.size)}</span>
											<button className="btn-ghost btn-tiny" onClick={() => handleDownload(entry.path)}>↓</button>
											<button className="btn-ghost btn-tiny" onClick={() => handleDelete(entry.path)}>✕</button>
										</>
									)}
								</li>
							))}
						</ul>
					)}
				</div>
			)}
		</div>
	);
}

function formatBytes(n) {
	if (n == null || isNaN(n)) return '—';
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
	return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
