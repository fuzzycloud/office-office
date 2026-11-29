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
		const response = await client.saveCustomer(
			create(SaveCustomerRequestSchema, {
				customer: create(CustomerSchema, customer),
			}),
			options,
		);
		if (!response.customer?.id)
			throw new Error("The customer response is missing its saved customer.");
		if (customer.id && response.customer.id !== customer.id)
			throw new Error("The customer response returned a different customer.");
		return { ...response, customer: response.customer };
	}
	return { saveCustomer };
}
