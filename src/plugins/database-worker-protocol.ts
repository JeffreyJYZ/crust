/**
 * The wire between `crust:database` and its worker. Only work that calls `bun:sqlite` crosses it:
 * name resolution and statement checks stay in the plugin, so they see the same filesystem and
 * the same test mocks as the bridge that admitted the invoke.
 */
import type { CrustErrorCode } from "../bridge/errors";
import type { SqlFailure } from "./database-types.ts";

export type DatabaseCommand =
	| { readonly command: "open"; readonly file: string; readonly readOnly: boolean }
	| { readonly command: "close"; readonly handle: string }
	| {
			readonly command: "exec" | "query" | "get";
			readonly handle: string;
			readonly sql: string;
			readonly bound: unknown[];
	  };

export type DatabaseRequest = DatabaseCommand & { readonly id: number };

export type DatabaseReply =
	| { readonly id: number; readonly kind: "result"; readonly value: unknown }
	| { readonly id: number; readonly kind: "failure"; readonly failure: SqlFailure }
	| {
			readonly id: number;
			readonly kind: "error";
			readonly code: CrustErrorCode;
			readonly message: string;
	  };
