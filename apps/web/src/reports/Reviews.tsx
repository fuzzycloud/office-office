import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
	decideReportReview,
	getReportReviewContext,
	listReportReviews,
	type Member,
	type Report,
	type ReportReview,
	requestReportReview,
} from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { useSourceAnchor } from "../SourceLink";
import { Button, Field } from "../ui/controls";
import { Loading, Notice } from "../ui/feedback";
import { reportSearch } from "./search";
import { textBytes } from "./validation";

export const reviewContextKey = (
	reportId: string,
	revision: number,
	member: Member,
	canEdit: boolean,
) =>
	[
		"report-review-context",
		reportId,
		revision,
		member.id,
		member.role,
		canEdit,
	] as const;

function useAlive() {
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	return alive;
}
const errorText = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The review request failed.";

function RevisionLink({
	reportId,
	revision,
}: {
	reportId: string;
	revision: number;
}) {
	return (
		<Link
			to="/reports"
			search={(previous) => ({
				...reportSearch(previous),
				sourceKind: "report",
				sourceId: reportId,
				revision,
				create: undefined,
				edit: undefined,
			})}
			resetScroll={false}
			className="link"
		>
			Open revision {revision}
		</Link>
	);
}

type ReviewProps = {
	report: Report;
	members: Member[];
	currentUser: Member;
	canEdit: boolean;
	bodyReady: boolean;
	readFailed: boolean;
};

function ReviewRequest({
	report,
	members,
	currentUser,
	canEdit,
	bodyReady,
	readFailed,
}: ReviewProps) {
	const cache = useQueryClient();
	const alive = useAlive();
	const [revision, setRevision] = useState(report.revision);
	const [reviewer, setReviewer] = useState("");
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [recorded, setRecorded] = useState<number>();
	const attempt = useRef<{ payload: string; id: string } | undefined>(
		undefined,
	);
	const inFlight = useRef(false);
	const context = useQuery({
		queryKey: reviewContextKey(report.id, revision, currentUser, canEdit),
		queryFn: () => getReportReviewContext(report.id, revision),
		retry: false,
	});
	const payload = JSON.stringify([report.id, revision, reviewer, note.trim()]);
	const retrying = attempt.current?.payload === payload;
	const hasDraft = Boolean(reviewer || note || attempt.current);
	useEffect(() => {
		if (!hasDraft && !busy) setRevision(report.revision);
	}, [hasDraft, busy, report.revision]);
	const eligible = new Set(context.data?.eligibleReviewerIds ?? []);
	const selectedEligible = eligible.has(reviewer);
	const maySubmit =
		canEdit &&
		bodyReady &&
		!!reviewer &&
		(retrying ||
			Boolean(
				!readFailed &&
					!context.isError &&
					context.data?.canRequestReview &&
					selectedEligible,
			));
	async function submit() {
		if (inFlight.current || !maySubmit) return;
		if (textBytes(note.trim()) > 2000) {
			setError(
				"Review note must be 2000 bytes or fewer. Your note is preserved.",
			);
			return;
		}
		if (!retrying) attempt.current = { payload, id: crypto.randomUUID() };
		const submitted = attempt.current;
		if (!submitted) return;
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		setError("");
		setRecorded(undefined);
		try {
			await requestReportReview(
				report.id,
				revision,
				[reviewer],
				submitted.id,
				note.trim(),
			);
			requireCurrentSession(identity);
			if (!alive.current || attempt.current !== submitted) return;
			setRecorded(revision);
			setReviewer("");
			setNote("");
			attempt.current = undefined;
			await Promise.allSettled([
				cache.invalidateQueries({ queryKey: ["report-reviews", report.id] }),
				cache.invalidateQueries({
					queryKey: ["report-review-context", report.id],
				}),
				cache.invalidateQueries({ queryKey: ["notifications"] }),
			]);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(
					`${errorText(cause)} Your note is preserved. Retrying keeps the original request identity.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	if (!canEdit && !hasDraft) return null;
	return (
		<section
			className="grid gap-3 border-t border-base-300 pt-4"
			aria-label="Request report review"
		>
			<h4 className="font-semibold">Request a review of revision {revision}</h4>
			{report.revision !== revision && (
				<Notice tone="warning">
					<div>
						Your draft still targets revision {revision}; the displayed report
						is revision {report.revision}. It will not be retargeted.{" "}
						<RevisionLink reportId={report.id} revision={revision} />{" "}
						<Button
							className="btn-sm"
							disabled={busy || !bodyReady}
							onClick={() => {
								setReviewer("");
								setNote("");
								attempt.current = undefined;
								setError("");
								setRevision(report.revision);
							}}
						>
							Discard draft and review revision {report.revision}
						</Button>
					</div>
				</Notice>
			)}
			{!canEdit && (
				<Notice tone="warning">
					Your role cannot request reviews. Your unsent draft remains visible.
				</Notice>
			)}
			{context.isPending && <Loading label="Loading review eligibility" />}
			{context.isError && (
				<Notice>
					{context.error.message}{" "}
					<Button
						className="btn-sm"
						disabled={context.isFetching}
						onClick={() => void context.refetch()}
					>
						Retry review eligibility
					</Button>
				</Notice>
			)}
			{context.data && !context.data.canRequestReview && (
				<Notice tone="info">{context.data.unavailableReason}</Notice>
			)}
			{context.data?.canRequestReview && !eligible.size && (
				<p className="text-sm text-base-content/65">
					No eligible reviewers are available for this revision.
				</p>
			)}
			{(context.data?.canRequestReview || hasDraft) && (
				<form
					className="grid gap-3"
					onSubmit={(event) => {
						event.preventDefault();
						void submit();
					}}
				>
					<Field label="Designated reviewer">
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								value={reviewer}
								disabled={
									busy ||
									!canEdit ||
									(!context.data?.canRequestReview && !retrying)
								}
								required
								onChange={(event) => {
									setReviewer(event.target.value);
									setRecorded(undefined);
								}}
							>
								<option value="">Choose reviewer</option>
								{reviewer && !selectedEligible && (
									<option value={reviewer}>
										{members.find((member) => member.id === reviewer)?.name ||
											"Selected reviewer"}{" "}
										— not currently eligible
									</option>
								)}
								{members
									.filter((member) => eligible.has(member.id))
									.map((member) => (
										<option key={member.id} value={member.id}>
											{member.name}
											{member.kind === "agent" ? " (AI)" : ""}
										</option>
									))}
							</select>
						)}
					</Field>
					<Field
						label="Review note"
						hint={`This draft belongs to revision ${revision}. Up to 2000 bytes.`}
					>
						{(control) => (
							<textarea
								{...control}
								className="textarea textarea-bordered w-full"
								value={note}
								readOnly={!canEdit}
								disabled={busy}
								maxLength={2000}
								onChange={(event) => {
									setNote(event.target.value);
									setRecorded(undefined);
								}}
							/>
						)}
					</Field>
					<Button
						type="submit"
						className="btn-primary justify-self-start"
						busy={busy}
						disabled={!maySubmit}
					>
						{retrying
							? "Retry original review request"
							: `Request review of revision ${revision}`}
					</Button>
				</form>
			)}
			{error && <Notice>{error}</Notice>}
			{recorded && (
				<Notice tone="success">
					Review request recorded for revision {recorded}.
				</Notice>
			)}
		</section>
	);
}

type DecisionIntent = {
	id: string;
	revision: number;
	reportRevision: number;
	status: string;
	note: string;
};

function ReviewCard({
	review,
	report,
	currentUser,
	members,
	canEdit,
	bodyReady,
	readFailed,
}: ReviewProps & { review: ReportReview }) {
	const cache = useQueryClient();
	const alive = useAlive();
	const [observed, setObserved] = useState(review);
	const [note, setNote] = useState("");
	const [attempt, setAttempt] = useState<DecisionIntent>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [recorded, setRecorded] = useState(false);
	const inFlight = useRef(false);
	const exact = bodyReady && review.reportRevision === report.revision;
	const changed = review.revision !== observed.revision;
	const mayCancel =
		currentUser.id === review.requesterId ||
		["admin", "manager"].includes(currentUser.role);
	const mayDecide =
		currentUser.id === review.reviewerId &&
		currentUser.id !== review.requesterId;
	const writable =
		canEdit && exact && !readFailed && review.status === "pending" && !changed;
	const mayRetry = canEdit && exact && attempt && attempt.note === note.trim();
	useEffect(() => {
		if (!note && !attempt && !busy) setObserved(review);
	}, [review, note, attempt, busy]);
	async function decide(status: string, retry?: DecisionIntent) {
		if (inFlight.current || !canEdit || !exact || (!retry && !writable)) return;
		if (status === "cancelled" ? !mayCancel : !mayDecide) return;
		if (textBytes(note.trim()) > 2000) {
			setError("Decision note must be 2000 bytes or fewer.");
			return;
		}
		const submitted = retry ?? {
			id: observed.id,
			revision: observed.revision,
			reportRevision: observed.reportRevision,
			status,
			note: note.trim(),
		};
		const identity = sessionIdentity();
		inFlight.current = true;
		setAttempt(submitted);
		setBusy(true);
		setError("");
		try {
			const result = await decideReportReview(
				submitted.id,
				submitted.revision,
				submitted.status,
				submitted.note,
			);
			requireCurrentSession(identity);
			if (!alive.current) return;
			if (
				result.review.reportId !== report.id ||
				result.review.reportRevision !== submitted.reportRevision
			)
				throw new Error("The decision returned a different report revision.");
			setObserved(result.review);
			setNote("");
			setAttempt(undefined);
			setRecorded(true);
			cache.setQueryData<Awaited<ReturnType<typeof listReportReviews>>>(
				[
					"report-reviews",
					report.id,
					currentUser.id,
					currentUser.role,
					canEdit,
				],
				(old) =>
					old
						? {
								...old,
								reviews: old.reviews.map((entry) =>
									entry.id === result.review.id ? result.review : entry,
								),
							}
						: old,
			);
			await Promise.allSettled([
				cache.invalidateQueries({ queryKey: ["report-reviews", report.id] }),
				cache.invalidateQueries({
					queryKey: ["report-review-context", report.id],
				}),
				cache.invalidateQueries({ queryKey: ["notifications"] }),
			]);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(`${errorText(cause)} Your note is preserved.`);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	return (
		<li
			id={`source-report_review-${review.id}`}
			className="rounded-box border border-base-300 p-4 grid gap-3"
		>
			<div className="flex flex-wrap items-center gap-2">
				<strong>
					{members.find((member) => member.id === review.reviewerId)?.name ||
						"Assigned reviewer"}
				</strong>
				<span className="badge badge-outline">
					{review.status.replaceAll("_", " ")}
				</span>
				<span className="text-sm">Revision {review.reportRevision}</span>
			</div>
			{review.note && (
				<p className="text-sm whitespace-pre-wrap">{review.note}</p>
			)}
			{bodyReady && !exact && (
				<p className="text-sm">
					This review concerns revision {review.reportRevision}, not the
					displayed revision.{" "}
					<RevisionLink reportId={report.id} revision={review.reportRevision} />
				</p>
			)}
			{changed && note && (
				<Notice tone="warning">
					This review changed. Your unsent note remains here and will not be
					applied to the newer state.
				</Notice>
			)}
			{(note ||
				attempt ||
				(review.status === "pending" &&
					exact &&
					canEdit &&
					(mayCancel || mayDecide))) && (
				<Field
					label="Decision note"
					hint={`For this review of revision ${review.reportRevision}. Up to 2000 bytes.`}
				>
					{(control) => (
						<textarea
							{...control}
							className="textarea textarea-bordered w-full"
							value={note}
							readOnly={!canEdit || !exact || (changed && !attempt)}
							disabled={busy}
							maxLength={2000}
							onChange={(event) => {
								setNote(event.target.value);
								setRecorded(false);
							}}
						/>
					)}
				</Field>
			)}
			{writable && (
				<div className="flex flex-wrap gap-2">
					{mayDecide && (
						<>
							<Button
								className="btn-success btn-sm"
								busy={busy}
								onClick={() => void decide("approved")}
							>
								Approve revision {review.reportRevision}
							</Button>
							<Button
								className="btn-outline btn-sm"
								disabled={busy}
								onClick={() => void decide("changes_requested")}
							>
								Request changes
							</Button>
						</>
					)}
					{mayCancel && (
						<Button
							className="btn-ghost btn-sm"
							disabled={busy}
							onClick={() => void decide("cancelled")}
						>
							Cancel review request
						</Button>
					)}
				</div>
			)}
			{mayRetry && (
				<Button
					className="btn-outline btn-sm justify-self-start"
					disabled={busy}
					onClick={() => void decide(attempt.status, attempt)}
				>
					Retry original decision
				</Button>
			)}
			{(note || attempt) && !busy && (
				<Button
					className="btn-ghost btn-sm justify-self-start"
					onClick={() => {
						setObserved(review);
						setNote("");
						setAttempt(undefined);
						setError("");
					}}
				>
					Discard note and reload review
				</Button>
			)}
			{!canEdit && (note || attempt) && (
				<Notice tone="warning">
					Your role cannot decide reviews. Your note remains visible.
				</Notice>
			)}
			{error && <Notice>{error}</Notice>}
			{recorded && (
				<Notice tone="success">
					Decision recorded for revision {review.reportRevision}.
				</Notice>
			)}
		</li>
	);
}

/** Review history remains visible; every mutation is bound to the displayed exact body. */
export default function ReportReviews(props: ReviewProps) {
	const { report, currentUser, canEdit } = props;
	const query = useQuery({
		queryKey: [
			"report-reviews",
			report.id,
			currentUser.id,
			currentUser.role,
			canEdit,
		],
		queryFn: () => listReportReviews(report.id),
		retry: false,
		placeholderData: (previous, previousQuery) =>
			previousQuery?.queryKey[1] === report.id &&
			previousQuery.queryKey[2] === currentUser.id
				? previous
				: undefined,
	});
	// A role-key read can fail after its placeholder is dropped. Keep the same
	// principal's confirmed cards mounted so their local notes survive that error.
	const scope = `${report.id}:${currentUser.id}`;
	const retained = useRef<{
		scope: string;
		data?: Awaited<ReturnType<typeof listReportReviews>>;
	}>({ scope });
	if (retained.current.scope !== scope) retained.current = { scope };
	if (query.data && !query.isPlaceholderData && !query.isError)
		retained.current.data = query.data;
	const history = query.data ?? retained.current.data;
	useSourceAnchor(history);
	return (
		<section
			className="grid gap-4 border-t border-base-300 pt-5 mt-5"
			aria-label="Report review"
		>
			<div>
				<h3 className="text-lg font-semibold">Review decisions</h3>
				<p className="text-sm text-base-content/65">
					Decisions apply only to the report revision shown. New editions do not
					inherit an approval.
				</p>
			</div>
			{!props.bodyReady && (
				<Notice tone="info">
					The selected report content is unavailable or loading. Your review
					drafts are kept; actions wait for that exact body.
				</Notice>
			)}
			{props.bodyReady && props.readFailed && (
				<Notice tone="warning">
					Refresh the report before starting a new review action. Your notes are
					kept.
				</Notice>
			)}
			{query.isError && (
				<Notice>
					{query.error.message} Decisions are unavailable until review history
					refreshes.{" "}
					<Button
						className="btn-sm"
						disabled={query.isFetching}
						onClick={() => void query.refetch()}
					>
						Retry reviews
					</Button>
				</Notice>
			)}
			{query.isPending && !history ? (
				<Loading label="Loading reviews" />
			) : history?.reviews.length ? (
				<ul className="grid gap-3">
					{history.reviews.map((review) => (
						<ReviewCard
							key={review.id}
							{...props}
							readFailed={
								props.readFailed ||
								query.isError ||
								query.isPending ||
								query.isPlaceholderData
							}
							review={review}
						/>
					))}
				</ul>
			) : !query.isError && history ? (
				<p className="text-sm text-base-content/65">
					No review requested for this report.
				</p>
			) : null}
			<ReviewRequest key={report.id} {...props} />
		</section>
	);
}
