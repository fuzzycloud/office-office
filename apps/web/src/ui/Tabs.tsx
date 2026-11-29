import { type KeyboardEvent, type ReactNode, useRef } from "react";

export type TabItem<T extends string> = {
	value: T;
	label: ReactNode;
	disabled?: boolean;
};

export function Tabs<T extends string>({
	id,
	label,
	value,
	onValueChange,
	items,
	className = "",
}: {
	id: string;
	label: string;
	value: T;
	onValueChange: (value: T) => void;
	items: readonly TabItem<T>[];
	className?: string;
}) {
	const buttons = useRef(new Map<T, HTMLButtonElement>());
	const enabled = items.filter((item) => !item.disabled);
	const tabStop =
		enabled.find((item) => item.value === value)?.value ?? enabled[0]?.value;
	function navigate(event: KeyboardEvent<HTMLButtonElement>, current: T) {
		if (
			!enabled.length ||
			!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
		)
			return;
		event.preventDefault();
		const currentIndex = enabled.findIndex((item) => item.value === current);
		const nextIndex =
			event.key === "Home"
				? 0
				: event.key === "End"
					? enabled.length - 1
					: (currentIndex +
							(event.key === "ArrowRight" ? 1 : -1) +
							enabled.length) %
						enabled.length;
		const next = enabled[nextIndex].value;
		onValueChange(next);
		buttons.current.get(next)?.focus();
	}
	return (
		<div
			role="tablist"
			aria-label={label}
			className={`office-tabs tabs tabs-border w-fit ${className}`}
		>
			{items.map((item) => (
				<button
					key={item.value}
					ref={(node) => {
						if (node) buttons.current.set(item.value, node);
						else buttons.current.delete(item.value);
					}}
					type="button"
					role="tab"
					id={`${id}-${item.value}-tab`}
					data-view={item.value}
					aria-controls={`${id}-panel`}
					aria-selected={value === item.value}
					disabled={item.disabled}
					tabIndex={tabStop === item.value ? 0 : -1}
					className={`tab ${value === item.value ? "tab-active" : ""}`}
					onClick={() => onValueChange(item.value)}
					onKeyDown={(event) => navigate(event, item.value)}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}

export function TabPanel({
	id,
	value,
	children,
	className,
}: {
	id: string;
	value: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section
			id={`${id}-panel`}
			role="tabpanel"
			aria-labelledby={`${id}-${value}-tab`}
			className={className}
		>
			{children}
		</section>
	);
}

export default Tabs;
