import { type ReactNode, useEffect, useRef } from "react";

/** Mount to open; unmount to close. Native modal semantics keep the page inert. */
export function Dialog({
	labelledBy,
	busy = false,
	onClose,
	children,
	className = "",
}: {
	labelledBy: string;
	busy?: boolean;
	onClose: () => void;
	children: ReactNode;
	className?: string;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current;
		const opener = document.activeElement;
		dialog?.showModal();
		return () => {
			dialog?.close();
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	}, []);
	return (
		<dialog
			ref={ref}
			className={`modal office-dialog ${className}`}
			aria-labelledby={labelledBy}
			aria-busy={busy || undefined}
			onKeyDown={(event) => {
				if (event.key !== "Tab") return;
				const controls = Array.from(
					event.currentTarget.querySelectorAll<HTMLElement>(
						"button, input, select, textarea, a[href], [tabindex]",
					),
				).filter(
					(node) =>
						node.tabIndex >= 0 &&
						!node.matches(":disabled") &&
						node.getClientRects().length,
				);
				const first = controls[0];
				const last = controls.at(-1);
				if (!first) {
					event.preventDefault();
					return;
				}
				if (
					event.shiftKey &&
					(document.activeElement === first ||
						document.activeElement === event.currentTarget)
				) {
					event.preventDefault();
					last?.focus();
				} else if (!event.shiftKey && document.activeElement === last) {
					event.preventDefault();
					first.focus();
				}
			}}
			onCancel={(event) => {
				event.preventDefault();
				if (!busy) onClose();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget && !busy) onClose();
			}}
		>
			{children}
		</dialog>
	);
}
