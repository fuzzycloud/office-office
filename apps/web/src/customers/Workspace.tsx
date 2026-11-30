import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useRef } from "react";
import ActionIcon from "../ActionIcon";
import type { Customer, Workspace } from "../api";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Empty, Notice } from "../ui/feedback";
import type { CustomerSearch } from "./search";
import "./customers.css";

export default function CustomerWorkspace({
	workspace,
	canEdit,
	onAdd,
	onEdit,
}: {
	workspace: Workspace;
	canEdit: boolean;
	onAdd: () => void;
	onEdit: (customer: Customer) => void;
}) {
	const search = useSearch({ from: "/customers" });
	const navigate = useNavigate({ from: "/customers" });
	const rows = useRef(new Map<string, HTMLButtonElement>());
	const searchInput = useRef<HTMLInputElement>(null);
	const patch = (value: Partial<CustomerSearch>, replace = false) =>
		navigate({
			search: (previous) => ({ ...previous, ...value }),
			replace,
			resetScroll: false,
		});
	const requested = search.sourceKind === "customer";
	const selected = requested
		? workspace.customers.find((customer) => customer.id === search.sourceId)
		: undefined;
	const query = (search.q ?? "").trim().toLocaleLowerCase();
	const filtered = workspace.customers.filter(
		(customer) =>
			(!query ||
				`${customer.name} ${customer.company} ${customer.email} ${customer.notes}`
					.toLocaleLowerCase()
					.includes(query)) &&
			(!search.status || customer.status === search.status) &&
			(!search.owner ||
				(search.owner === "unassigned"
					? !customer.ownerId
					: customer.ownerId === search.owner)),
	);
	const associatedProjects = selected
		? workspace.projects.filter((project) => project.customerId === selected.id)
		: [];
	const ownerName = (ownerId: string) =>
		workspace.members.find((member) => member.id === ownerId)?.name ||
		(ownerId ? "Assigned teammate" : "Unassigned");
	const editorDenied = Boolean(search.create || search.edit) && !canEdit;
	const editorNotice = editorDenied ? (
		<Notice>
			Your role cannot create or edit customers.{" "}
			<Button
				className="btn-sm"
				onClick={() => void patch({ create: undefined, edit: undefined }, true)}
			>
				Dismiss editor request
			</Button>
		</Notice>
	) : null;
	async function close() {
		const id = selected?.id;
		await patch({
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
			edit: undefined,
		});
		requestAnimationFrame(() => {
			const row = id ? rows.current.get(id) : undefined;
			(row?.isConnected ? row : searchInput.current)?.focus({
				preventScroll: true,
			});
		});
	}
	const filteredView = Boolean(search.q || search.status || search.owner);
	return (
		<div className="customer-workspace">
			<p className="customer-intro">
				Contacts, customer context and the projects connected to them.
			</p>
			{!selected && editorNotice}
			<fieldset className="customer-toolbar" aria-label="Filter customers">
				<Field label="Search customers">
					{(control) => (
						<input
							{...control}
							ref={searchInput}
							type="search"
							className="input input-bordered w-full"
							placeholder="Name, company, email or notes"
							value={search.q ?? ""}
							maxLength={200}
							onChange={(event) =>
								void patch({ q: event.target.value || undefined }, true)
							}
						/>
					)}
				</Field>
				<Field label="Customer status">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.status ?? ""}
							onChange={(event) =>
								void patch(
									{
										status:
											event.target.value === "lead" ||
											event.target.value === "active" ||
											event.target.value === "inactive"
												? event.target.value
												: undefined,
									},
									true,
								)
							}
						>
							<option value="">All statuses</option>
							<option value="lead">Lead</option>
							<option value="active">Active</option>
							<option value="inactive">Inactive</option>
						</select>
					)}
				</Field>
				<Field label="Customer owner">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.owner ?? ""}
							onChange={(event) =>
								void patch({ owner: event.target.value || undefined }, true)
							}
						>
							<option value="">All owners</option>
							<option value="unassigned">Unassigned</option>
							{search.owner &&
								search.owner !== "unassigned" &&
								!workspace.members.some(
									(member) => member.id === search.owner,
								) && <option value={search.owner}>Unavailable owner</option>}
							{workspace.members.map((member) => (
								<option key={member.id} value={member.id}>
									{member.name}
								</option>
							))}
						</select>
					)}
				</Field>
				{filteredView && (
					<Button
						className="btn-ghost btn-sm"
						onClick={() =>
							void patch(
								{ q: undefined, status: undefined, owner: undefined },
								true,
							)
						}
					>
						Clear filters
					</Button>
				)}
			</fieldset>
			{requested && !selected && (
				<Notice>
					<div>
						<p className="font-semibold">Customer unavailable</p>
						<p>
							This customer link could not be found in the records you can
							access.
						</p>
					</div>
					<Button className="btn-ghost btn-sm" onClick={() => void close()}>
						Clear customer link
					</Button>
				</Notice>
			)}
			<div
				className={`customer-layout ${selected ? "customer-layout-selected" : ""}`}
			>
				<section className="customer-list-section" aria-label="Customer list">
					<p className="customer-count">
						{filtered.length} of {workspace.customers.length}{" "}
						{workspace.customers.length === 1 ? "customer" : "customers"}
					</p>
					{filtered.length ? (
						<div className="customer-list">
							{filtered.map((customer) => (
								<article
									id={`source-customer-${customer.id}`}
									key={customer.id}
									className={`customer-row ${selected?.id === customer.id ? "is-selected" : ""}`}
								>
									<div className="customer-row-main">
										<div className="customer-identity office-summary">
											<button
												type="button"
												ref={(node) => {
													if (node) rows.current.set(customer.id, node);
													else rows.current.delete(customer.id);
												}}
												className="customer-open office-summary-action"
												aria-label={`Open customer: ${customer.company || customer.name}`}
												aria-expanded={selected?.id === customer.id}
												onClick={() =>
													void patch({
														sourceKind: "customer",
														sourceId: customer.id,
														revision: undefined,
													})
												}
											>
												<strong>{customer.company || customer.name}</strong>
											</button>
											{customer.company && (
												<span className="customer-contact">
													{customer.name}
												</span>
											)}
										</div>
										<span
											className={`badge badge-outline ${customer.status === "active" ? "badge-success" : ""}`}
										>
											{customer.status}
										</span>
									</div>
									<div className="customer-row-meta">
										<span>{customer.email || "No email recorded"}</span>
										<span>{ownerName(customer.ownerId)}</span>
									</div>
									<div className="customer-row-footer">
										{customer.notes && <p>{customer.notes}</p>}
										{canEdit && (
											<Button
												className="btn-ghost btn-sm"
												onClick={() => onEdit(customer)}
											>
												<ActionIcon name="edit" />
												Edit details
											</Button>
										)}
									</div>
								</article>
							))}
						</div>
					) : (
						<Empty
							title={
								workspace.customers.length
									? "No matching customers"
									: "No customers yet"
							}
							body={
								workspace.customers.length
									? "Try another search or clear the filters."
									: "Add a customer to keep contact details and useful context with your work."
							}
							action={
								canEdit && !workspace.customers.length
									? "Add a customer"
									: undefined
							}
							onClick={onAdd}
						/>
					)}
				</section>
				{selected && (
					<ContextPanel
						label={selected.company || selected.name}
						deferMode={
							canEdit &&
							(search.create === "customer" || search.edit === "customer")
						}
						onClose={() => void close()}
					>
						<article
							aria-label={selected.company || selected.name}
							className="customer-detail"
						>
							<header className="customer-detail-header">
								<div>
									<p className="customer-eyebrow">Customer</p>
									<h2>{selected.company || selected.name}</h2>
								</div>
								<Button
									className="btn-ghost btn-square btn-sm"
									aria-label="Close customer details"
									onClick={() => void close()}
								>
									<ActionIcon name="close" />
								</Button>
							</header>
							{editorNotice}
							<dl className="customer-record-fields">
								<div>
									<dt>Contact name</dt>
									<dd>{selected.name}</dd>
								</div>
								<div>
									<dt>Company</dt>
									<dd>{selected.company || "No company recorded"}</dd>
								</div>
								<div>
									<dt>Email</dt>
									<dd>{selected.email || "No email recorded"}</dd>
								</div>
								<div>
									<dt>Status</dt>
									<dd>{selected.status}</dd>
								</div>
								<div>
									<dt>Owner</dt>
									<dd>{ownerName(selected.ownerId)}</dd>
								</div>
							</dl>
							<section aria-label="Customer notes">
								<h3>Notes</h3>
								<p className="customer-notes">
									{selected.notes || "No notes yet."}
								</p>
							</section>
							<section aria-label="Customer projects">
								<h3>Associated projects</h3>
								{workspace.permissions.includes("projects:read") ? (
									associatedProjects.length ? (
										<ul className="customer-projects">
											{associatedProjects.map((project) => (
												<li key={project.id}>
													<Link
														to="/projects"
														search={{
															projectId: project.id,
															sourceKind: "project",
															sourceId: project.id,
														}}
													>
														{project.name}
													</Link>
													<span>{project.status.replaceAll("_", " ")}</span>
												</li>
											))}
										</ul>
									) : (
										<p className="customer-muted">
											No projects are associated with this customer.
										</p>
									)
								) : (
									<p className="customer-muted">
										Your role does not include project access.
									</p>
								)}
							</section>
							{canEdit && (
								<Button
									className="btn-outline btn-sm"
									onClick={() => onEdit(selected)}
								>
									<ActionIcon name="edit" />
									Edit details
								</Button>
							)}
						</article>
					</ContextPanel>
				)}
			</div>
		</div>
	);
}
