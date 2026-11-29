import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import ActionIcon from "./ActionIcon";
import {
	getFilePreviewBlob,
	listFiles,
	uploadFile,
	type Workspace,
} from "./api";
import { FileImage, isGalleryImage } from "./FileImages";
import FileWorkspace from "./files/Workspace";

const errorMessage = (error: unknown) =>
	error instanceof Error
		? error.message
		: "The file request failed. Please try again.";
export default function Files({ workspace }: { workspace: Workspace }) {
	return <FileWorkspace workspace={workspace} />;
}

export function ProfileUpload({
	memberId,
	currentFileId,
	targetMemberId,
	staged = false,
	disabled = false,
	onBusyChange,
	onUploaded,
	onRemove,
}: {
	memberId: string;
	currentFileId?: string;
	targetMemberId?: string;
	staged?: boolean;
	disabled?: boolean;
	onBusyChange?: (busy: boolean) => void;
	onUploaded: (id: string) => Promise<void>;
	onRemove?: () => Promise<void>;
}) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [inputKey, setInputKey] = useState(0);
	const fieldId = useId();
	const [choosing, setChoosing] = useState(false);
	const [search, setSearch] = useState("");
	const preparedPictures = useRef(new Map<string, string>());
	const inFlight = useRef(false);
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: ["files", "profile-picker", memberId],
		queryFn: () => listFiles(""),
		retry: false,
	});
	const pictures = (query.data?.files || []).filter(
		(item) =>
			isGalleryImage(item) &&
			item.name.toLowerCase().includes(search.toLowerCase()),
	);
	async function choosePicture(item: (typeof pictures)[number]) {
		const ownProfile =
			item.module === "profile" &&
			item.recordId === (targetMemberId || memberId);
		let id = item.id;
		if (!ownProfile) {
			const cacheKey = `${targetMemberId || memberId}:${item.id}`;
			const preparedId = preparedPictures.current.get(cacheKey);
			if (preparedId) id = preparedId;
			else {
				const blob = await getFilePreviewBlob(item.id, "thumbnail");
				if (blob.type !== "image/png" || blob.size > 2 * 1024 * 1024)
					throw new Error(
						"This image could not be prepared as a profile picture.",
					);
				id = await uploadFile(
					new File(
						[blob],
						`${Array.from(item.name.replace(/\.[^.]+$/, ""))
							.slice(0, 60)
							.join("")}-profile.png`,
						{
							type: "image/png",
						},
					),
					"profile",
					targetMemberId || "",
				);
				preparedPictures.current.set(cacheKey, id);
				await queryClient.invalidateQueries({ queryKey: ["files"] });
			}
		}
		await onUploaded(id);
		setChoosing(false);
	}
	async function perform(action: () => Promise<void>, message: string) {
		if (disabled || inFlight.current) return;
		inFlight.current = true;
		setBusy(true);
		onBusyChange?.(true);
		setError("");
		setNotice("");
		try {
			await action();
			setNotice(message);
		} catch (error) {
			setError(errorMessage(error));
		} finally {
			inFlight.current = false;
			setBusy(false);
			onBusyChange?.(false);
			setInputKey((key) => key + 1);
		}
	}
	return (
		<div className="mt-4 grid gap-2">
			{query.data?.storageConfigured && (
				<>
					<label htmlFor={`${fieldId}-picture`} className="font-medium">
						Upload profile picture
					</label>
					<input
						key={inputKey}
						id={`${fieldId}-picture`}
						className="file-input file-input-bordered w-full"
						type="file"
						accept="image/png,image/jpeg,image/webp"
						disabled={busy || disabled}
						onChange={(event) => {
							const file = event.target.files?.[0];
							if (!file) return;
							void perform(
								async () => {
									if (file.size > 2 * 1024 * 1024)
										throw new Error(
											"Profile pictures must be 2 MiB or smaller.",
										);
									const id = await uploadFile(
										file,
										"profile",
										targetMemberId || "",
									);
									await queryClient.invalidateQueries({ queryKey: ["files"] });
									await onUploaded(id);
								},
								staged
									? "Picture selected. Save changes to apply it."
									: "Profile picture saved.",
							);
						}}
					/>
					<p className="text-xs text-base-content/60">
						PNG, JPEG or WebP, up to 2 MiB. Stored privately for your office.
					</p>
				</>
			)}
			<button
				type="button"
				className="btn btn-outline btn-sm w-fit"
				disabled={busy || disabled}
				aria-expanded={choosing}
				onClick={() => setChoosing((value) => !value)}
			>
				<ActionIcon name="image" />
				Choose existing picture
			</button>
			{choosing && (
				<section
					className="grid gap-3 rounded-box border border-base-300 p-3"
					aria-label="Profile picture gallery"
				>
					<p className="text-sm text-base-content/60">
						Choose an image from your gallery. A profile-sized copy is saved
						when needed; the original stays unchanged.
					</p>
					<label className="grid gap-1 text-sm">
						<span>Search profile images</span>
						<input
							className="input input-bordered w-full"
							type="search"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							placeholder="Search by filename"
						/>
					</label>
					{query.isPending ? (
						<p role="status">Loading pictures…</p>
					) : query.error ? (
						<div>
							<p role="alert" className="text-sm text-error">
								{query.error.message}
							</p>
							<button
								type="button"
								className="btn btn-ghost btn-sm"
								onClick={() => void query.refetch()}
							>
								Retry pictures
							</button>
						</div>
					) : pictures.length ? (
						<ul className="grid grid-cols-2 gap-3">
							{pictures.map((item) => (
								<li key={item.id} className="min-w-0">
									<div className="overflow-hidden rounded-box">
										<FileImage key={item.id} id={item.id} name={item.name} />
									</div>
									<p className="mt-1 truncate text-xs" title={item.name}>
										{item.name}
									</p>
									{currentFileId === item.id ? (
										<p className="mt-2 text-sm font-medium">Current picture</p>
									) : (
										<button
											type="button"
											className="btn btn-outline btn-sm mt-2 w-full"
											disabled={busy || disabled}
											aria-label={`Use ${item.name}`}
											onClick={() =>
												void perform(
													() => choosePicture(item),
													staged
														? "Picture selected. Save changes to apply it."
														: "Profile picture saved.",
												)
											}
										>
											<ActionIcon name="check" />
											Use picture
										</button>
									)}
								</li>
							))}
						</ul>
					) : (
						<p className="text-sm text-base-content/60">
							{search
								? "No matching images. Try another filename."
								: "No gallery images yet. Upload a profile picture or add an image in Files."}
						</p>
					)}
				</section>
			)}
			{onRemove && (
				<button
					type="button"
					className="btn btn-ghost btn-sm w-fit"
					disabled={busy || disabled}
					onClick={() =>
						void perform(
							onRemove,
							staged
								? "Picture removal selected. Save changes to apply it."
								: "Profile picture removed.",
						)
					}
				>
					<ActionIcon name="close" />
					Remove uploaded picture
				</button>
			)}
			{busy && (
				<p role="status" className="text-sm text-base-content/60">
					Saving picture…
				</p>
			)}
			{error && (
				<p role="alert" className="text-sm text-error">
					{error}
				</p>
			)}
			{notice && (
				<p role="status" className="text-sm text-success">
					{notice}
				</p>
			)}
		</div>
	);
}
