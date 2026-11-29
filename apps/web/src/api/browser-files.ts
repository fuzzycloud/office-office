import {
	invalidateSession,
	isCookieSession,
	key,
	requireCurrentSession,
	requireProtectedSessionReady,
	sessionExpiredMessage,
	sessionIdentity,
} from "./browser";

async function fileRequest(path: string, init?: RequestInit) {
	requireProtectedSessionReady();
	const headers = new Headers(init?.headers);
	const token = sessionStorage.getItem(key)?.trim();
	const identity = sessionIdentity();
	if (token && !isCookieSession(token))
		headers.set("Authorization", `Bearer ${token}`);
	headers.set("X-Office-CSRF", "1");
	const response = await fetch(path, {
		...init,
		headers,
		credentials: "same-origin",
	});
	requireCurrentSession(identity);
	if (response.status === 401) {
		invalidateSession(token);
		throw new Error(sessionExpiredMessage);
	}
	if (!response.ok) {
		const detail = (await response.text()).slice(0, 300).trim();
		requireCurrentSession(identity);
		throw new Error(
			`File request failed (${response.status}).${detail ? ` ${detail}` : ""}`,
		);
	}
	return { response, identity };
}
export async function uploadFile(file: File, module: string, recordId = "") {
	const query = new URLSearchParams({
		module,
		record_id: recordId,
		name: file.name,
	});
	const { response, identity } = await fileRequest(`/api/files?${query}`, {
		method: "POST",
		headers: { "Content-Type": file.type || "application/octet-stream" },
		body: file,
	});
	const result = (await response.json()) as { file?: { id?: string } };
	requireCurrentSession(identity);
	if (!result.file?.id)
		throw new Error("The upload response is missing its file.");
	return result.file.id;
}
export async function getFileBlob(id: string) {
	const { response, identity } = await fileRequest(
		`/api/files/${encodeURIComponent(id)}/content`,
	);
	const blob = await response.blob();
	requireCurrentSession(identity);
	return blob;
}
export async function getFilePreviewBlob(
	id: string,
	size: "thumbnail" | "full",
) {
	const { response, identity } = await fileRequest(
		`/api/files/${encodeURIComponent(id)}/preview?size=${size}`,
	);
	const blob = await response.blob();
	requireCurrentSession(identity);
	return blob;
}
export async function downloadFile(id: string, name: string) {
	const blob = await getFileBlob(id);
	const url = URL.createObjectURL(blob);
	try {
		const link = document.createElement("a");
		link.href = url;
		link.download = name;
		link.click();
	} finally {
		window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}
