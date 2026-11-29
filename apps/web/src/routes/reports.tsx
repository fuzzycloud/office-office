import { createFileRoute } from "@tanstack/react-router";
import { refreshOnEntry } from "../route-context";
import { reportSearch } from "../reports/search";
export const Route = createFileRoute("/reports")({
	validateSearch: reportSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter"
			? refreshOnEntry(context.queryClient, [
					["reports"],
					["report"],
					["report-reviews"],
					["report-review-context"],
				])
			: undefined,
});
