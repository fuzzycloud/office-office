import { createFileRoute } from "@tanstack/react-router";
import { attentionSearch } from "../notifications/search";
import { refreshOnEntry } from "../route-context";
export const Route = createFileRoute("/notifications")({
	validateSearch: attentionSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter"
			? refreshOnEntry(context.queryClient, [["notifications"], ["activity"]])
			: undefined,
});
