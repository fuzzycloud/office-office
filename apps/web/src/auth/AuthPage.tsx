import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button, Field } from "../ui/controls";
import { Notice } from "../ui/feedback";
import {
	type AuthDraft,
	type AuthIssue,
	type AuthSubmission,
	buildAuthSubmission,
	validateAuthDraft,
} from "./validation";
import "./auth.css";

export type AuthPageProps = {
	mode: "setup" | "login";
	demoMode: boolean;
	persistentStorage: boolean;
	busy: boolean;
	error?: string;
	onSubmit: (value: AuthSubmission) => void;
};

export default function AuthPage(props: AuthPageProps) {
	return <AuthForm key={props.mode} {...props} />;
}

function AuthForm({
	mode,
	demoMode,
	persistentStorage,
	busy,
	error,
	onSubmit,
}: AuthPageProps) {
	const [draft, setDraft] = useState<AuthDraft>({
		name: "",
		workspaceName: "My office",
		email: "",
		password: "",
		confirm: "",
		loadDemoData: demoMode,
	});
	const [issue, setIssue] = useState<AuthIssue>();
	const [submissionError, setSubmissionError] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const inFlight = useRef(false);
	const form = useRef<HTMLFormElement>(null);
	const titleId = useId(),
		sampleId = useId();
	const locked = busy || submitting;
	useEffect(() => {
		if (!busy) {
			inFlight.current = false;
			setSubmitting(false);
		}
	}, [busy]);
	function update<K extends keyof AuthDraft>(field: K, value: AuthDraft[K]) {
		if (locked || inFlight.current) return;
		setDraft((current) => ({ ...current, [field]: value }));
		setIssue(undefined);
		setSubmissionError("");
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy || inFlight.current) return;
		const invalid = validateAuthDraft(mode, draft);
		setIssue(invalid);
		if (invalid) {
			const control = form.current?.elements.namedItem(invalid.field);
			if (control instanceof HTMLElement) control.focus();
			return;
		}
		inFlight.current = true;
		setSubmitting(true);
		setSubmissionError("");
		try {
			onSubmit(buildAuthSubmission(mode, draft));
		} catch (cause) {
			inFlight.current = false;
			setSubmitting(false);
			setSubmissionError(
				cause instanceof Error ? cause.message : "Could not submit. Try again.",
			);
		}
	}
	function field(
		name: Exclude<keyof AuthDraft, "loadDemoData">,
		label: string,
		type = "text",
	) {
		return (
			<Field
				label={label}
				error={issue?.field === name ? issue.message : undefined}
				hint={
					name === "password" && mode === "setup"
						? "Use 12–128 UTF-8 bytes. Spaces are kept exactly."
						: undefined
				}
			>
				{(control) => (
					<input
						{...control}
						name={name}
						type={type}
						className="input input-bordered w-full"
						value={draft[name]}
						autoComplete={
							name === "email"
								? "email"
								: name === "password" || name === "confirm"
									? mode === "login"
										? "current-password"
										: "new-password"
									: name === "workspaceName"
										? "organization"
										: "name"
						}
						onChange={(event) => update(name, event.target.value)}
					/>
				)}
			</Field>
		);
	}
	return (
		<main className="office-auth">
			<section className="office-auth-panel" aria-labelledby={titleId}>
				<header className="office-auth-header">
					<div className="office-auth-brand">
						<span aria-hidden="true" className="office-auth-mark">
							oo
						</span>
						<span>Office Office</span>
					</div>
					<h1 id={titleId}>
						{mode === "setup" ? "Create your office" : "Sign in"}
					</h1>
					<p>
						{mode === "setup"
							? "Set up your workspace and administrator account."
							: "Use your workspace account to continue."}
					</p>
				</header>
				{!persistentStorage && (
					<Notice tone="warning">
						This temporary workspace resets when the server restarts.
					</Notice>
				)}
				{(error || submissionError) && (
					<Notice>{error || submissionError}</Notice>
				)}
				<form
					ref={form}
					onSubmit={submit}
					noValidate
					aria-label={mode === "setup" ? "Create workspace" : "Sign in"}
				>
					<fieldset disabled={locked} className="office-auth-fields">
						{mode === "setup" && (
							<>
								{field("name", "Your name")}
								{field("workspaceName", "Workspace name")}
							</>
						)}
						{field("email", "Email address", "email")}
						{field("password", "Password", "password")}
						{mode === "setup" && (
							<>
								{field("confirm", "Confirm password", "password")}
								<div className="office-auth-samples">
									<input
										id={sampleId}
										name="loadDemoData"
										type="checkbox"
										className="checkbox checkbox-primary"
										checked={draft.loadDemoData}
										aria-describedby={`${sampleId}-help`}
										onChange={(event) =>
											update("loadDemoData", event.target.checked)
										}
									/>
									<div>
										<label htmlFor={sampleId}>
											Start with sample office data
										</label>
										<p id={`${sampleId}-help`}>
											Creates labelled sample records to explore. No invitations
											or posts are sent.
										</p>
									</div>
								</div>
							</>
						)}
						<Button type="submit" className="btn-primary w-full" busy={locked}>
							{mode === "setup" ? "Create workspace" : "Sign in"}
						</Button>
					</fieldset>
				</form>
				<p className="office-auth-footer">
					Your account is managed by this workspace.
				</p>
			</section>
		</main>
	);
}
