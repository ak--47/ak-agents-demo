/**
 * Renders a markdown string into our dark-themed UI.
 *
 *   <Markdown>{assistantText}</Markdown>
 *
 * Stack: react-markdown (parser) + remark-gfm (tables, strikethrough,
 * task lists, autolinks) + rehype-highlight (highlight.js fenced-code
 * highlighting). Theme CSS is imported in styles.css so it ships with
 * the rest of the app.
 *
 * We pass an empty `urlTransform` so links aren't rewritten — the SDK
 * sometimes emits relative paths the user wants visible verbatim.
 */

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';

const COMPONENTS = {
	a: ({ href, children, ...rest }) => (
		<a href={href} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>
	),
	// react-markdown v10 dropped the `inline` prop. Fenced code blocks get a
	// `language-X` className (and `hljs language-X` after rehype-highlight);
	// inline backtick code has no className. So className presence == block.
	code: ({ className, children, ...rest }) => {
		if (className) return <code className={className} {...rest}>{children}</code>;
		return <code className="md-inline-code" {...rest}>{children}</code>;
	}
};

export default function Markdown({ children }) {
	if (typeof children !== 'string') return children;
	return (
		<div className="md">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				rehypePlugins={[[rehypeHighlight, { detect: true, ignoreMissing: true }]]}
				components={COMPONENTS}
			>
				{children}
			</ReactMarkdown>
		</div>
	);
}
