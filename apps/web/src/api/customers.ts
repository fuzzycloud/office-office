import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	CustomerSchema,
	type OfficeService,
	SaveCustomerRequestSchema,
} from "../gen/office/v1/office_pb";
import type { Customer } from "./types";

export function createCustomersApi(client: Client<typeof OfficeService>) {
	async function saveCustomer(customer: Customer, options?: CallOptions) {
		return client.saveCustomer(
			create(SaveCustomerRequestSchema, {
				customer: create(CustomerSchema, customer),
			}),
			options,
		);
	}
	return { saveCustomer };
}
