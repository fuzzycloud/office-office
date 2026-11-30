import { createHash, randomUUID } from "node:crypto";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { test as base } from "./fixtures";

type StoredObject = { bytes: Buffer; contentType: string };

export type S3Fixture = {
	url: string;
	environment: Record<string, string>;
	requests: Array<{
		method: string;
		path: string;
		status: number;
		contentType?: string;
		byteLength?: number;
		sha256?: string;
	}>;
	objects: Map<string, StoredObject>;
	close(): Promise<void>;
};

const bucket = "office-office-e2e";

export async function createS3Fixture(): Promise<S3Fixture> {
	const prefix = `office-office/e2e/${randomUUID()}`;
	const objects = new Map<string, StoredObject>();
	const requests: S3Fixture["requests"] = [];
	const server = createServer((request, response) => {
		void handle(request, response).catch(() => {
			if (!response.headersSent) response.writeHead(500);
			response.end();
		});
	});
	server.on("clientError", (_error, socket) =>
		socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"),
	);
	server.listen(0, "127.0.0.1");
	await new Promise<void>((resolve, reject) => {
		server.once("listening", resolve);
		server.once("error", reject);
	});
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("S3 fixture did not bind");
	const url = `http://127.0.0.1:${address.port}`;

	async function handle(request: IncomingMessage, response: ServerResponse) {
		const method = request.method || "";
		const urlPath = new URL(request.url || "/", url).pathname;
		let objectKey = "";
		try {
			const raw = urlPath.startsWith("/") ? urlPath.slice(1) : urlPath;
			const decoded = decodeURIComponent(raw);
			const bucketPrefix = `${bucket}/`;
			if (decoded.startsWith(bucketPrefix))
				objectKey = decoded.slice(bucketPrefix.length);
		} catch {
			// Invalid path encodings receive the same generic miss as unknown objects.
		}
		const allowedKey = objectKey.startsWith(`${prefix}/`);
		const capture = (
			status: number,
			values: Partial<S3Fixture["requests"][number]> = {},
		) => {
			requests.push({ method, path: urlPath, status, ...values });
		};
		const signed =
			request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ") &&
			!!request.headers["x-amz-date"] &&
			!!request.headers["x-amz-content-sha256"];
		if (!signed || !allowedKey || !["PUT", "GET"].includes(method)) {
			capture(404);
			response.writeHead(404, { "Content-Type": "application/xml" });
			response.end(
				"<Error><Code>NoSuchKey</Code><Message>Not found</Message></Error>",
			);
			return;
		}
		if (method === "PUT") {
			const chunks: Buffer[] = [];
			let length = 0;
			for await (const chunk of request) {
				const bytes = Buffer.from(chunk);
				length += bytes.length;
				if (length > 10 * 1024 * 1024) {
					capture(413, { byteLength: length });
					response.writeHead(413);
					response.end();
					return;
				}
				chunks.push(bytes);
			}
			const bytes = Buffer.concat(chunks);
			const contentType =
				request.headers["content-type"] || "application/octet-stream";
			objects.set(objectKey, { bytes, contentType });
			capture(200, {
				contentType,
				byteLength: bytes.length,
				sha256: createHash("sha256").update(bytes).digest("hex"),
			});
			const etag = createHash("md5").update(bytes).digest("hex");
			response.writeHead(200, { ETag: `"${etag}"` });
			response.end();
			return;
		}
		const object = objects.get(objectKey);
		if (!object) {
			capture(404);
			response.writeHead(404, { "Content-Type": "application/xml" });
			response.end(
				"<Error><Code>NoSuchKey</Code><Message>Not found</Message></Error>",
			);
			return;
		}
		capture(200, {
			contentType: object.contentType,
			byteLength: object.bytes.length,
			sha256: createHash("sha256").update(object.bytes).digest("hex"),
		});
		response.writeHead(200, {
			"Content-Length": String(object.bytes.length),
			"Content-Type": object.contentType,
			ETag: `"${createHash("md5").update(object.bytes).digest("hex")}"`,
		});
		response.end(object.bytes);
	}

	return {
		url,
		environment: {
			OFFICE_FILES_BUCKET: bucket,
			OFFICE_FILES_PREFIX: prefix,
			AWS_REGION: "us-east-1",
			AWS_ENDPOINT_URL_S3: url,
			AWS_ACCESS_KEY_ID: "office-e2e-access-key",
			AWS_SECRET_ACCESS_KEY: "office-e2e-secret-key",
		},
		requests,
		objects,
		async close() {
			server.closeAllConnections();
			await new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			);
			objects.clear();
		},
	};
}

export const storageTest = base.extend<{
	s3: S3Fixture;
	serverEnvironment: Record<string, string>;
}>({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright requires fixture destructuring.
	s3: async ({}, use) => {
		const fixture = await createS3Fixture();
		try {
			await use(fixture);
		} finally {
			await fixture.close();
		}
	},
	serverEnvironment: async ({ s3 }, use) => {
		await use(s3.environment);
	},
});

export { expect } from "./fixtures";
