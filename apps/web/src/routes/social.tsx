import { createFileRoute } from "@tanstack/react-router";
import { refreshOnEntry } from "../route-context";
import { socialSearch } from "../social/search";
export const Route = createFileRoute("/social")({
	validateSearch: socialSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter" ? refreshOnEntry(context.queryClient, []) : undefined,
});
