import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/controls";
import { Dialog } from "../ui/Dialog";

export type CommandItem = {
	id: string;
	label: string;
	onSelect: () => void;
	keywords?: string;
};

/** Searches only the navigation and actions provided by the current workspace. */
export function CommandMenu({
	items,
	onClose,
}: {
	items: readonly CommandItem[];
	onClose: () => void;
}) {
	const id = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const activeRef = useRef<HTMLButtonElement>(null);
	const [query, setQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(0);
	const search = query.trim().toLocaleLowerCase();
	const matches = items.filter((item) =>
		`${item.label} ${item.keywords ?? ""}`.toLocaleLowerCase().includes(search),
	);
	const selectedIndex = Math.min(activeIndex, Math.max(matches.length - 1, 0));
	const activeId = matches.length ? `${id}-option-${selectedIndex}` : undefined;
	useEffect(() => {
		inputRef.current?.focus();
	}, []);
	useEffect(() => {
		activeRef.current?.scrollIntoView({ block: "nearest" });
	});
	function select(item: CommandItem) {
		onClose();
		item.onSelect();
	}
	function navigate(event: KeyboardEvent<HTMLInputElement>) {
		if (event.nativeEvent.isComposing) return;
		if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(event.key))
			return;
		event.preventDefault();
		if (!matches.length) return;
		if (event.key === "Enter") {
			select(matches[selectedIndex]);
			return;
		}
		setActiveIndex(
			event.key === "Home"
				? 0
				: event.key === "End"
					? matches.length - 1
					: (selectedIndex +
							(event.key === "ArrowDown" ? 1 : -1) +
							matches.length) %
						matches.length,
		);
	}
	return (
		<Dialog labelledBy={`${id}-title`} onClose={onClose}>
			<div className="modal-box office-command-menu w-full max-w-xl p-4">
				<div className="mb-3 flex items-center justify-between gap-3">
					<h2 id={`${id}-title`} className="text-lg font-semibold">
						Workspace commands
					</h2>
					<Button className="btn-ghost btn-sm" onClick={onClose}>
						Close
					</Button>
				</div>
				<label
					htmlFor={`${id}-search`}
					className="mb-1 block text-sm font-semibold"
				>
					Search commands
				</label>
				<input
					ref={inputRef}
					id={`${id}-search`}
					className="input input-bordered w-full"
					role="combobox"
					aria-expanded="true"
					aria-autocomplete="list"
					aria-haspopup="listbox"
					aria-controls={`${id}-list`}
					aria-activedescendant={activeId}
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
						setActiveIndex(0);
					}}
					onKeyDown={navigate}
				/>
				<div
					id={`${id}-list`}
					role="listbox"
					aria-label="Workspace commands"
					className="mt-3 max-h-80 overflow-y-auto"
				>
					{matches.map((item, index) => (
						<button
							key={item.id}
							ref={index === selectedIndex ? activeRef : undefined}
							id={`${id}-option-${index}`}
							type="button"
							role="option"
							aria-selected={index === selectedIndex}
							tabIndex={-1}
							className={`office-command-option btn btn-ghost w-full justify-start font-normal ${index === selectedIndex ? "bg-base-200" : ""}`}
							onPointerMove={() => setActiveIndex(index)}
							onPointerDown={(event) => event.preventDefault()}
							onClick={() => select(item)}
						>
							{item.label}
						</button>
					))}
				</div>
				{!matches.length && (
					<p role="status" className="py-4 text-sm text-base-content/65">
						No matching commands
					</p>
				)}
			</div>
		</Dialog>
	);
}

export default CommandMenu;
