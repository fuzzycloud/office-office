export const validAvatarUrl = (value: string) => {
	if (!value) return true;
	if (
		new TextEncoder().encode(value).length > 2048 ||
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in untrusted URLs.
		/[\s\\\u0000-\u001f\u007f]/.test(value)
	)
		return false;
	try {
		const url = new URL(value);
		return (
			url.protocol === "https:" &&
			!!url.hostname &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
};
