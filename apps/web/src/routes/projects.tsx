import { createFileRoute } from "@tanstack/react-router";
import { projectSearch } from "../projects/search";
import { refreshOnEntry } from "../route-context";
export const Route = createFileRoute("/projects")({
	validateSearch: projectSearch,
	beforeLoad: ({ context, cause }) =>
		cause === "enter"
			? refreshOnEntry(context.queryClient, [
					["task-discussion"],
					["task-reports"],
					["report"],
					["project-discussion"],
				])
			: undefined,
});
