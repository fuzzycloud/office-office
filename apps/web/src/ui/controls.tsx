import { type ComponentProps, type ReactNode, useId } from "react";

export function Button({
	busy = false,
	disabled,
	type = "button",
	className = "",
	children,
	...props
}: ComponentProps<"button"> & { busy?: boolean }) {
	return (
		<button
			{...props}
			type={type}
			disabled={busy || disabled}
			aria-busy={busy || undefined}
			className={`btn ${className}`}
		>
			{busy && (
				<span
					aria-hidden="true"
					className="loading loading-spinner loading-sm"
				/>
			)}
			{children}
		</button>
	);
}

type FieldControl = {
	id: string;
	"aria-invalid"?: true;
	"aria-describedby"?: string;
};

/** The render function puts the label and error relationship on the actual input. */
export function Field({
	id: suppliedId,
	label,
	hint,
	error,
	className = "",
	children,
}: {
	id?: string;
	label: ReactNode;
	hint?: ReactNode;
	error?: string;
	className?: string;
	children: (control: FieldControl) => ReactNode;
}) {
	const generatedId = useId();
	const id = suppliedId ?? generatedId;
	const description = [hint && `${id}-hint`, error && `${id}-error`]
		.filter(Boolean)
		.join(" ");
	return (
		<div
			className={`office-field form-control grid min-w-0 gap-1 ${className}`}
		>
			<label className="label-text font-medium" htmlFor={id}>
				{label}
			</label>
			{children({
				id,
				"aria-invalid": error ? true : undefined,
				"aria-describedby": description || undefined,
			})}
			{hint && (
				<p id={`${id}-hint`} className="text-sm text-base-content/65">
					{hint}
				</p>
			)}
			{error && (
				<p id={`${id}-error`} role="alert" className="text-sm text-error">
					{error}
				</p>
			)}
		</div>
	);
}
