import type { Report } from "../api";
import "./reports.css";

export type ReportGroupBy = "topic" | "period";

export type ReportListProps = {
	reports: Report[];
	selectedId?: string;
	offset: number;
	total: number;
	nextOffset: number;
	groupBy?: ReportGroupBy;
	onOpen: (report: Report) => void;
	onPage: (offset: number) => void;
	busy?: boolean;
};

const PAGE_SIZE = 20;

function timestamp(value: bigint) {
	if (!value) return "Not saved yet";
	const date = new Date(Number(value) * 1000);
	return Number.isNaN(date.getTime())
		? "Time unavailable"
		: new Intl.DateTimeFormat(undefined, {
				dateStyle: "medium",
				timeStyle: "short",
			}).format(date);
}

function title(report: Report) {
	return report.title || report.topic || "Untitled report";
}

function kindLabel(kind: string) {
	if (kind === "competitor_review") return "Competitor review";
	if (kind === "research") return "Research";
	return kind;
}

function groupLabel(report: Report, groupBy: ReportGroupBy) {
	const value = groupBy === "topic" ? report.topic : report.period;
	const trimmed = value.trim();
	return trimmed || (groupBy === "topic" ? "No topic" : "No reporting period");
}

function groupKey(label: string) {
	return label.trim().toLowerCase();
}

function ReportListItem({
	report,
	selected,
	busy,
	onOpen,
}: {
	report: Report;
	selected: boolean;
	busy: boolean;
	onOpen: (report: Report) => void;
}) {
	return (
		<li className="reports-list-row">
			<div
				className={`report-list-item office-summary${selected ? " is-selected" : ""}`}
			>
				<span className="reports-list-top">
					<span className="reports-kind">{kindLabel(report.kind)}</span>
					<span
						className={`reports-status${report.status === "published" ? " is-published" : ""}`}
					>
						{report.status}
					</span>
				</span>
				<button
					type="button"
					className="reports-title office-summary-action text-left"
					aria-label={`Open report: ${title(report)}`}
					data-report-id={report.id}
					aria-current={selected ? "true" : undefined}
					disabled={busy}
					onClick={() => onOpen(report)}
				>
					{title(report)}
				</button>
				{report.summary && (
					<span className="reports-summary">{report.summary}</span>
				)}
				<span className="reports-metadata">
					<span>{report.topic.trim() || "No topic"}</span>
					<span>{report.period.trim() || "No reporting period"}</span>
					<span>Revision {report.revision}</span>
				</span>
				<small className="reports-updated">
					Updated {timestamp(report.updatedAt)}
				</small>
			</div>
		</li>
	);
}

export default function ReportList({
	reports,
	selectedId,
	offset,
	total,
	nextOffset,
	groupBy,
	onOpen,
	onPage,
	busy = false,
}: ReportListProps) {
	const range =
		total === 0
			? "0 reports"
			: reports.length
				? `${offset + 1}–${Math.min(offset + reports.length, total)} of ${total}`
				: `0 of ${total} reports`;
	const previousOffset = Math.max(0, offset - PAGE_SIZE);
	const groups = groupBy
		? Array.from(
				reports.reduce((result, report) => {
					const label = groupLabel(report, groupBy);
					const key = groupKey(report[groupBy]);
					const existing = result.get(key);
					if (existing) existing.reports.push(report);
					else result.set(key, { key, label, reports: [report] });
					return result;
				}, new Map<
					string,
					{ key: string; label: string; reports: Report[] }
				>()),
			).map(([, group]) => group)
		: undefined;

	function rows(items: Report[]) {
		return items.map((report) => (
			<ReportListItem
				key={report.id}
				report={report}
				selected={report.id === selectedId}
				busy={busy}
				onOpen={onOpen}
			/>
		));
	}

	return (
		<div className="reports-list-panel">
			{groups ? (
				<ul className="reports-list reports-grouped-list" aria-label="Reports">
					{groups.map((group) => (
						<li className="reports-list-group" key={group.key}>
							<h3>{group.label}</h3>
							<ul className="reports-list reports-group-items">
								{rows(group.reports)}
							</ul>
						</li>
					))}
				</ul>
			) : (
				<ul className="reports-list" aria-label="Reports">
					{rows(reports)}
				</ul>
			)}
			<nav className="reports-pagination" aria-label="Report pages">
				<button
					type="button"
					className="btn btn-ghost btn-sm"
					disabled={offset === 0 || busy}
					onClick={() => onPage(previousOffset)}
				>
					Previous
				</button>
				<span aria-live="polite">{range}</span>
				<button
					type="button"
					className="btn btn-ghost btn-sm"
					disabled={!nextOffset || busy}
					onClick={() => onPage(nextOffset)}
				>
					Next
				</button>
			</nav>
		</div>
	);
}
