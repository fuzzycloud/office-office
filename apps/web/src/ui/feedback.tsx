import type { ReactNode } from "react";
import ActionIcon from "../ActionIcon";
import { Button } from "./controls";

/** Errors stay visible with the draft; successful receipts use polite announcements. */
export function Notice({
	children,
	tone = "error",
	className = "",
}: {
	children: ReactNode;
	tone?: "error" | "success" | "info" | "warning";
	className?: string;
}) {
	const tones = {
		error: "alert-error",
		success: "alert-success",
		info: "alert-info",
		warning: "alert-warning",
	};
	return (
		<div
			role={tone === "error" ? "alert" : "status"}
			className={`alert ${tones[tone]} ${className}`}
		>
			{children}
		</div>
	);
}

export function Loading({
	label,
	className = "",
}: {
	label: string;
	className?: string;
}) {
	return (
		<div
			role="status"
			aria-label={label}
			className={`office-loading grid gap-3 ${className}`}
		>
			<span className="sr-only">{label}</span>
			<div aria-hidden="true" className="grid gap-3">
				<div className="skeleton h-4 w-40" />
				<div className="skeleton h-4 w-64 max-w-full" />
				<div className="skeleton h-4 w-48 max-w-full" />
			</div>
		</div>
	);
}

export function Empty({
	title,
	body,
	action,
	onClick,
}: {
	title: string;
	body: string;
	action?: string;
	onClick?: () => void;
}) {
	return (
		<div className="office-empty rounded-box border border-dashed border-base-300 bg-base-200/50 p-7 text-center">
			<div className="mx-auto grid size-10 place-items-center rounded-full bg-base-200 text-lg">
				<ActionIcon name="empty" />
			</div>
			<h3 className="mt-3 font-semibold">{title}</h3>
			<p className="mx-auto mt-1 max-w-md text-sm text-base-content/60">
				{body}
			</p>
			{action && (
				<Button className="btn-primary btn-sm mt-4" onClick={onClick}>
					{action}
				</Button>
			)}
		</div>
	);
}

/** Explicitly dismissible, never auto-hides an error or a one-time secret. */
export function Toast({
	children,
	onDismiss,
}: {
	children: ReactNode;
	onDismiss: () => void;
}) {
	return (
		<div className="office-toast">
			<Notice tone="success">
				<span>{children}</span>
				<Button
					className="btn-ghost btn-sm btn-circle"
					aria-label="Dismiss notification"
					onClick={onDismiss}
				>
					<ActionIcon name="close" />
				</Button>
			</Notice>
		</div>
	);
}
