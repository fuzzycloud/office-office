import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import ActionIcon from "./ActionIcon";
import { getFilePreviewBlob } from "./api";
import type { FileRecord } from "./gen/office/v1/office_pb";

export const isGalleryImage = (file: FileRecord) =>
	["image/png", "image/jpeg", "image/webp"].includes(
		file.contentType.toLowerCase(),
	);

export function FileImage({
	id,
	name,
	size = "thumbnail",
}: {
	id: string;
	name: string;
	size?: "thumbnail" | "full";
}) {
	return (
		<FileImageContent key={`${id}-${size}`} id={id} name={name} size={size} />
	);
}

function FileImageContent({
	id,
	name,
	size,
}: {
	id: string;
	name: string;
	size: "thumbnail" | "full";
}) {
	const container = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(size === "full");
	const [source, setSource] = useState<{ blob: Blob; url: string }>();
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (size === "full") return;
		const element = container.current;
		if (!element) return;
		if (!("IntersectionObserver" in window)) {
			setVisible(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setVisible(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "250px" },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [size]);
	const query = useQuery({
		queryKey: ["file-preview", id, size],
		queryFn: () => getFilePreviewBlob(id, size),
		enabled: visible,
		retry: false,
		gcTime: 60_000,
		staleTime: 60_000,
	});
	useEffect(() => {
		setFailed(false);
		if (!query.data) {
			setSource(undefined);
			return;
		}
		const url = URL.createObjectURL(query.data);
		setSource({ blob: query.data, url });
		return () => URL.revokeObjectURL(url);
	}, [query.data]);
	return (
		<div
			ref={container}
			tabIndex={-1}
			className={`flex w-full items-center justify-center bg-base-200 ${size === "full" ? "min-h-52" : "aspect-square"}`}
		>
			{query.error || failed ? (
				<div className="grid justify-items-center gap-2 p-4 text-center text-sm">
					<span>Preview unavailable</span>
					<button
						type="button"
						className="btn btn-ghost btn-xs"
						onClick={(event) => {
							event.stopPropagation();
							// The retry button disappears on success; keep keyboard focus in the preview.
							container.current?.focus({ preventScroll: true });
							setFailed(false);
							void query.refetch();
						}}
					>
						<ActionIcon name="refresh" />
						Retry preview
					</button>
				</div>
			) : source && source.blob === query.data ? (
				<img
					src={source.url}
					alt={name}
					loading={size === "full" ? "eager" : "lazy"}
					className={
						size === "full"
							? "max-h-[65vh] w-full object-contain"
							: "h-full w-full object-cover"
					}
					onError={() => setFailed(true)}
				/>
			) : (
				<span role="status" className="text-sm text-base-content/60">
					{visible ? "Loading image…" : "Image"}
				</span>
			)}
		</div>
	);
}
