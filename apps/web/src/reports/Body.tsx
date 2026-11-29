import type { ReactNode } from "react";
import "./reports.css";

/** Allow only ordinary HTTP(S) links without embedded credentials. */
export function safeReportUrl(raw: string) {
	try {
		const url = new URL(raw);
		return (url.protocol === "http:" || url.protocol === "https:") &&
			!url.username &&
			!url.password
			? url.href
			: null;
	} catch {
		return null;
	}
}

function inline(text: string): ReactNode[] {
	const nodes: ReactNode[] = [];
	const pattern = /\[([^\]]+)\]\(([^\s)]+)\)/g;
	let cursor = 0;
	for (const match of text.matchAll(pattern)) {
		const index = match.index ?? 0;
		if (index > cursor) nodes.push(text.slice(cursor, index));
		const href = safeReportUrl(match[2]);
		nodes.push(
			href ? (
				<a key={`link-${index}`} href={href} target="_blank" rel="noreferrer">
					{match[1]}
				</a>
			) : (
				match[0]
			),
		);
		cursor = index + match[0].length;
	}
	if (cursor < text.length) nodes.push(text.slice(cursor));
	return nodes;
}

/** Safe, deliberately small Markdown subset for report reading. */
export default function ReportBody({ body }: { body: string }) {
	const blocks: ReactNode[] = [];
	const lines = body.split(/\r?\n/);
	let paragraph: string[] = [];
	let bullets: string[] = [];
	const flushParagraph = () => {
		if (paragraph.length) {
			blocks.push(
				<p key={`p-${blocks.length}`}>{inline(paragraph.join(" "))}</p>,
			);
			paragraph = [];
		}
	};
	const flushBullets = () => {
		if (bullets.length) {
			blocks.push(
				<ul key={`ul-${blocks.length}`}>
					{bullets.map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: Parsed bullet text has no persistent state or record identity.
						<li key={index}>{inline(item)}</li>
					))}
				</ul>,
			);
			bullets = [];
		}
	};
	for (const line of lines) {
		const heading = /^(#{1,3})\s+(.+)$/.exec(line);
		const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
		if (heading) {
			flushParagraph();
			flushBullets();
			const Tag = `h${heading[1].length + 1}` as "h2" | "h3" | "h4";
			blocks.push(<Tag key={`h-${blocks.length}`}>{inline(heading[2])}</Tag>);
		} else if (bullet) {
			flushParagraph();
			bullets.push(bullet[1]);
		} else if (!line.trim()) {
			flushParagraph();
			flushBullets();
		} else {
			flushBullets();
			paragraph.push(line);
		}
	}
	flushParagraph();
	flushBullets();
	return (
		<div className="report-prose">{blocks.length ? blocks : <p>{body}</p>}</div>
	);
}
