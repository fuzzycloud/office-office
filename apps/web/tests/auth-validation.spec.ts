import { expect, test } from "@playwright/test";
import {
	type AuthDraft,
	buildAuthSubmission,
	validateAuthDraft,
} from "../src/auth/validation";

function draft(changes: Partial<AuthDraft> = {}): AuthDraft {
	return {
		name: "Sample administrator",
		workspaceName: "Sample office",
		email: "admin@example.test",
		password: "sample-password-123",
		confirm: "sample-password-123",
		loadDemoData: false,
		...changes,
	};
}

test("setup requires named fields with the actual server UTF-8 byte limits", () => {
	expect(validateAuthDraft("setup", draft())).toBeUndefined();
	expect(validateAuthDraft("setup", draft({ name: "  " }))?.field).toBe("name");
	expect(
		validateAuthDraft("setup", draft({ name: "界".repeat(41) }))?.field,
	).toBe("name");
	expect(
		validateAuthDraft("setup", draft({ name: "界".repeat(40) })),
	).toBeUndefined();
	expect(validateAuthDraft("setup", draft({ workspaceName: " " }))?.field).toBe(
		"workspaceName",
	);
	expect(
		validateAuthDraft("setup", draft({ workspaceName: "x".repeat(121) }))
			?.field,
	).toBe("workspaceName");
});

test("setup password policy uses 12–128 bytes and exact confirmation without trimming secrets", () => {
	for (const password of [
		"x".repeat(12),
		"界".repeat(4),
		"🔐".repeat(32),
		" x".repeat(6),
	]) {
		expect(
			validateAuthDraft("setup", draft({ password, confirm: password })),
		).toBeUndefined();
	}
	for (const password of [
		"x".repeat(11),
		"界".repeat(3),
		"x".repeat(129),
		"🔐".repeat(33),
	]) {
		expect(
			validateAuthDraft("setup", draft({ password, confirm: password }))?.field,
		).toBe("password");
	}
	expect(
		validateAuthDraft("setup", draft({ confirm: "sample-password-123 " }))
			?.field,
	).toBe("confirm");
});

test("login accepts existing short or whitespace-bearing passwords and ignores setup-only fields", () => {
	for (const password of ["x", "  saved password  ", " ".repeat(12)]) {
		const value = draft({
			name: "",
			workspaceName: "",
			password,
			confirm: "different",
		});
		expect(validateAuthDraft("login", value)).toBeUndefined();
		expect(buildAuthSubmission("login", value).password).toBe(password);
	}
	expect(validateAuthDraft("login", draft({ password: "" }))?.field).toBe(
		"password",
	);
	expect(
		validateAuthDraft("login", draft({ password: "x".repeat(129) }))?.field,
	).toBe("password");
});

test("email validation preserves the server's accepted address shapes and bounded UTF-8 length", () => {
	for (const email of ["a@b", " Admin@Example.test ", `${"x".repeat(250)}@b`]) {
		expect(validateAuthDraft("login", draft({ email }))).toBeUndefined();
	}
	for (const email of [
		"",
		"no-at",
		"@example.test",
		"admin@",
		`${"界".repeat(85)}@b`,
	]) {
		expect(validateAuthDraft("login", draft({ email }))?.field).toBe("email");
	}
});

test("auth submissions include only the selected mode's fields and never confirmation", () => {
	const value = draft({
		name: " Sample administrator ",
		workspaceName: " Sample office ",
		email: " Admin@Example.test ",
		password: "  sample-password-123  ",
		confirm: "  sample-password-123  ",
		loadDemoData: true,
	});
	expect(buildAuthSubmission("setup", value)).toEqual({
		name: "Sample administrator",
		workspaceName: "Sample office",
		email: "Admin@Example.test",
		password: value.password,
		loadDemoData: true,
	});
	expect(buildAuthSubmission("login", value)).toEqual({
		email: "Admin@Example.test",
		password: value.password,
	});
	expect(buildAuthSubmission("setup", draft()).loadDemoData).toBe(false);
});
