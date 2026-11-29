import { createFileRoute } from "@tanstack/react-router";
import { refreshOnEntry } from "../route-context";
import { teamSearch } from "../team/search";
export const Route = createFileRoute("/team")({
	validateSearch: teamSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter" ? refreshOnEntry(context.queryClient, []) : undefined,
});
