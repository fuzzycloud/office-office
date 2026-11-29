import {
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import "./context-panel.css";

function containFocus(event: KeyboardEvent<HTMLDialogElement>) {
	if (event.key !== "Tab" || event.defaultPrevented) return;
	const controls = Array.from(
		event.currentTarget.querySelectorAll<HTMLElement>(
			"button,input,select,textarea,a[href],[tabindex]",
		),
	).filter(
		(node) =>
			node.tabIndex >= 0 &&
			!node.matches(":disabled") &&
			node.getClientRects().length,
	);
	const first = controls[0],
		last = controls.at(-1);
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
}

/** Keep one content tree while switching between a desktop pane and a mobile modal. */
export function ContextPanel({
	label,
	busy = false,
	deferMode = false,
	onClose,
	children,
}: {
	label: string;
	busy?: boolean;
	deferMode?: boolean;
	onClose: () => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const [compact, setCompact] = useState(
		() => window.matchMedia("(max-width: 1099px)").matches,
	);
	const [mode, setMode] = useState(compact);
	const [anotherModal, setAnotherModal] = useState(false);
	useEffect(() => {
		const update = () =>
			setAnotherModal(
				Array.from(document.querySelectorAll("dialog:modal")).some(
					(node) => node !== ref.current,
				),
			);
		const observer = new MutationObserver(update);
		observer.observe(document.body, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["open"],
		});
		update();
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		const media = window.matchMedia("(max-width: 1099px)");
		const update = () => setCompact(media.matches);
		media.addEventListener("change", update);
		return () => media.removeEventListener("change", update);
	}, []);
	useEffect(() => {
		const node = ref.current,
			opener = document.activeElement;
		return () => {
			node?.close();
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	}, []);
	useEffect(() => {
		const node = ref.current;
		if (!node || deferMode || anotherModal) return;
		if (
			Array.from(document.querySelectorAll("dialog:modal")).some(
				(modal) => modal !== node,
			)
		)
			return;
		if (node.open && node.matches(":modal") === compact) return;
		const focused = document.activeElement;
		setMode(compact);
		node.close();
		if (compact) node.showModal();
		else node.show();
		if (focused instanceof HTMLElement && node.contains(focused))
			focused.focus();
	}, [compact, deferMode, anotherModal]);
	return (
		<dialog
			ref={ref}
			tabIndex={-1}
			aria-label={label}
			aria-modal={mode}
			aria-busy={busy || undefined}
			className={mode ? "modal office-context-dialog" : "office-context-panel"}
			onKeyDown={(event) => {
				if (mode) containFocus(event);
				if (
					!mode &&
					event.key === "Escape" &&
					!event.defaultPrevented &&
					!document.querySelector("dialog:modal")
				) {
					event.preventDefault();
					if (!busy) onClose();
				}
			}}
			onCancel={(event) => {
				event.preventDefault();
				if (!busy) onClose();
			}}
			onClick={(event) => {
				if (mode && event.target === event.currentTarget && !busy) onClose();
			}}
		>
			<div
				className={
					mode ? "modal-box office-context-content" : "office-context-content"
				}
			>
				{children}
			</div>
		</dialog>
	);
}
