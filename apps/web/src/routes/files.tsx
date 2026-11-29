import { createFileRoute } from "@tanstack/react-router";
import { fileSearch } from "../files/search";
import { refreshOnEntry } from "../route-context";
export const Route = createFileRoute("/files")({
	validateSearch: fileSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter"
			? refreshOnEntry(context.queryClient, [["files"]])
			: undefined,
});
