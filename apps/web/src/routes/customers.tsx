import { createFileRoute } from "@tanstack/react-router";
import { customerSearch } from "../customers/search";
import { refreshOnEntry } from "../route-context";
export const Route = createFileRoute("/customers")({
	validateSearch: customerSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter" ? refreshOnEntry(context.queryClient, []) : undefined,
});
