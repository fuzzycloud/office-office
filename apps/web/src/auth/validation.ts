export type AuthDraft = {
	name: string;
	workspaceName: string;
	email: string;
	password: string;
	confirm: string;
	loadDemoData: boolean;
};
export type AuthIssue = { field: keyof AuthDraft; message: string };
export type AuthSubmission = {
	name?: string;
	workspaceName?: string;
	email: string;
	password: string;
	loadDemoData?: boolean;
};
const bytes = (value: string) => new TextEncoder().encode(value).length;

/** Match the service's accepted fields; secrets are never trimmed or normalized. */
export function validateAuthDraft(
	mode: "setup" | "login",
	draft: AuthDraft,
): AuthIssue | undefined {
	if (mode === "setup") {
		for (const field of ["name", "workspaceName"] as const) {
			if (!draft[field].trim() || bytes(draft[field]) > 120)
				return {
					field,
					message: `${field === "name" ? "Your name" : "Workspace name"} is required and must be 120 UTF-8 bytes or fewer.`,
				};
		}
	}
	const email = draft.email.trim();
	if (
		bytes(email) > 254 ||
		!email.includes("@") ||
		email.startsWith("@") ||
		email.endsWith("@")
	)
		return {
			field: "email",
			message:
				"Enter an email address with a name and domain, up to 254 UTF-8 bytes.",
		};
	const length = bytes(draft.password);
	if (length > 128 || length < (mode === "setup" ? 12 : 1))
		return {
			field: "password",
			message:
				mode === "setup"
					? "Use a password between 12 and 128 UTF-8 bytes."
					: "Enter your password, up to 128 UTF-8 bytes.",
		};
	if (mode === "setup" && draft.password !== draft.confirm)
		return { field: "confirm", message: "Passwords do not match." };
	return undefined;
}

export function buildAuthSubmission(
	mode: "setup" | "login",
	draft: AuthDraft,
): AuthSubmission {
	const credentials = { email: draft.email.trim(), password: draft.password };
	return mode === "setup"
		? {
				name: draft.name.trim(),
				workspaceName: draft.workspaceName.trim(),
				...credentials,
				loadDemoData: draft.loadDemoData,
			}
		: credentials;
}
