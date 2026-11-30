import {
	autoUpdate,
	FloatingFocusManager,
	FloatingPortal,
	flip,
	offset,
	shift,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useListNavigation,
	useRole,
} from "@floating-ui/react";
import { type ReactNode, useRef, useState } from "react";

export type MenuItem = {
	id: string;
	label: ReactNode;
	onSelect: () => void;
	disabled?: boolean;
};

export function Menu({
	label,
	triggerLabel = label,
	trigger,
	items,
	triggerClassName = "btn btn-ghost",
}: {
	label: string;
	triggerLabel?: string;
	trigger: ReactNode;
	items: readonly MenuItem[];
	triggerClassName?: string;
}) {
	const [open, setOpen] = useState(false);
	const [activeIndex, setActiveIndex] = useState<number | null>(null);
	const listRef = useRef<Array<HTMLButtonElement | null>>([]);
	const { refs, floatingStyles, context } = useFloating({
		open,
		onOpenChange(nextOpen) {
			setOpen(nextOpen);
			if (!nextOpen) setActiveIndex(null);
		},
		placement: "bottom-end",
		strategy: "fixed",
		middleware: [offset(6), flip(), shift({ padding: 8 })],
		whileElementsMounted: autoUpdate,
	});
	const click = useClick(context);
	const dismiss = useDismiss(context);
	const role = useRole(context, { role: "menu" });
	const navigation = useListNavigation(context, {
		listRef,
		activeIndex,
		onNavigate: setActiveIndex,
		disabledIndices: items.flatMap((item, index) =>
			item.disabled ? [index] : [],
		),
		loop: true,
		openOnArrowKeyDown: true,
		focusItemOnOpen: true,
	});
	const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions(
		[click, dismiss, role, navigation],
	);
	return (
		<>
			<button
				ref={refs.setReference}
				type="button"
				className={triggerClassName}
				aria-label={triggerLabel}
				{...getReferenceProps()}
			>
				{trigger}
			</button>
			{open && (
				<FloatingPortal>
					<FloatingFocusManager
						context={context}
						initialFocus={-1}
						modal={false}
						returnFocus
					>
						<div
							ref={refs.setFloating}
							style={floatingStyles}
							className="office-menu z-50 min-w-44 rounded-box border border-base-300 bg-base-100 p-1 shadow-lg"
							{...getFloatingProps({
								// Keep the popup name independent of the identity-bearing trigger.
								"aria-labelledby": undefined,
							})}
							role="menu"
							aria-label={label}
						>
							{items.map((item, index) => (
								<button
									key={item.id}
									ref={(node) => {
										listRef.current[index] = node;
									}}
									type="button"
									role="menuitem"
									disabled={item.disabled}
									tabIndex={activeIndex === index ? 0 : -1}
									className="btn btn-ghost btn-sm w-full justify-start font-normal"
									{...getItemProps({
										onClick() {
											setOpen(false);
											setActiveIndex(null);
											item.onSelect();
										},
									})}
								>
									{item.label}
								</button>
							))}
						</div>
					</FloatingFocusManager>
				</FloatingPortal>
			)}
		</>
	);
}

export default Menu;
