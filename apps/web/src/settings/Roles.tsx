import { useQuery } from "@tanstack/react-query";
import { listRoles } from "../api";
import { Button } from "../ui/controls";
import { Loading, Notice } from "../ui/feedback";
import "./roles.css";

export default function Roles() {
	const roles = useQuery({
		queryKey: ["roles"],
		queryFn: () => listRoles(),
		retry: false,
	});

	return (
		<div className="roles-page">
			<p className="roles-intro">
				Roles are fixed presets. Humans and AI users share these permissions,
				and AI keys use their member role.
			</p>

			{roles.isPending && !roles.data && (
				<div className="roles-loading">
					<Loading label="Loading roles" />
				</div>
			)}

			{roles.isError && !roles.data && (
				<Notice>
					<div className="roles-error-content">
						<p>Could not load roles: {roles.error.message}</p>
						<Button className="btn-sm" onClick={() => void roles.refetch()}>
							Retry roles
						</Button>
					</div>
				</Notice>
			)}

			{roles.isError && roles.data && (
				<Notice tone="warning">
					<div className="roles-error-content">
						<p>
							Could not refresh roles: {roles.error.message} Showing the last
							loaded permissions.
						</p>
						<Button className="btn-sm" onClick={() => void roles.refetch()}>
							Retry roles
						</Button>
					</div>
				</Notice>
			)}

			{roles.data && roles.data.roles.length === 0 && (
				<Notice tone="info">No role presets are available.</Notice>
			)}

			{roles.data && roles.data.roles.length > 0 && (
				<section
					className="roles-table-scroll"
					aria-label="Role permissions"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need focus here to scroll offscreen table columns.
					tabIndex={0}
				>
					<table className="roles-table">
						<caption>Permissions assigned to each fixed role</caption>
						<thead>
							<tr>
								<th scope="col">Role</th>
								<th scope="col">Description</th>
								<th scope="col">Permissions</th>
							</tr>
						</thead>
						<tbody>
							{roles.data.roles.map((role) => (
								<tr key={role.id}>
									<th scope="row">{role.name}</th>
									<td>{role.description}</td>
									<td>
										<ul className="roles-permissions">
											{role.permissions.map((permission) => (
												<li key={permission}>{permission}</li>
											))}
										</ul>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</section>
			)}
		</div>
	);
}
