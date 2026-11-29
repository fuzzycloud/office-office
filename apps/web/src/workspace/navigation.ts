import type { ActionIconName } from "../ActionIcon";

export const sections = [
	{
		id: "overview",
		path: "/",
		label: "Home",
		title: "Your office, at a glance",
		icon: "dashboard",
	},
	{
		id: "notifications",
		path: "/notifications",
		label: "Notifications",
		title: "Notifications",
		icon: "bell",
	},
	{
		id: "projects",
		path: "/projects",
		label: "Projects",
		title: "Projects",
		icon: "folderKanban",
	},
	{
		id: "customers",
		path: "/customers",
		label: "Customers",
		title: "Customers",
		icon: "contact",
	},
	{ id: "team", path: "/team", label: "Team", title: "Team", icon: "users" },
	{
		id: "reports",
		path: "/reports",
		label: "Reports",
		title: "Reports",
		icon: "chart",
	},
	{
		id: "files",
		path: "/files",
		label: "Files",
		title: "Files",
		icon: "files",
	},
	{
		id: "social",
		path: "/social",
		label: "Social queue",
		title: "Social queue",
		icon: "calendarClock",
	},
	{
		id: "settings",
		path: "/settings",
		label: "Settings",
		title: "Settings",
		icon: "settings",
	},
	{
		id: "roles",
		path: "/roles",
		label: "Roles & permissions",
		title: "Roles & permissions",
		icon: "shield",
	},
] as const satisfies readonly {
	id: string;
	path: string;
	label: string;
	title: string;
	icon: ActionIconName;
}[];

export type Section = (typeof sections)[number];
export type SectionId = Section["id"];
export const pagePaths = Object.fromEntries(
	sections.map((section) => [section.id, section.path]),
) as Record<SectionId, Section["path"]>;
export const pathPages = Object.fromEntries(
	sections.map((section) => [section.path, section.id]),
) as Record<string, SectionId>;
export const sectionTitles = Object.fromEntries(
	sections.map((section) => [section.id, section.title]),
) as Record<SectionId, string>;
