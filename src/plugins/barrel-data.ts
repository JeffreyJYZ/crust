/**
 * The plugins that read and write something on disk: the scoped filesystem, the key-value
 * store, the sealed store, and the spawn surface that runs a program against them.
 *
 * Re-exports only, so `index.ts` stays a map of the plugin surface rather than the surface itself.
 */

export {
	createDatabasePlugin,
	DATABASE_SUFFIX,
	type DatabaseCommands,
	type DatabasePathOptions,
	databaseFile,
	databasePlugin,
	databaseRoot,
	ensureDatabaseFile,
} from "./database";
export type {
	CloseResult as DatabaseCloseResult,
	ExecResult as DatabaseExecResult,
	GetResult as DatabaseGetResult,
	OpenArgs as DatabaseOpenArgs,
	OpenResult as DatabaseOpenResult,
	QueryResult as DatabaseQueryResult,
	SqlArgs,
	SqlFailure,
	SqlOutcome,
	SqlRow,
} from "./database-types";
export { createDownloadsPlugin, downloadsPlugin } from "./downloads";
export type {
	DownloadEntry,
	DownloadList,
	DownloadStatus,
	DownloadsAdapter,
	DownloadsCommands,
	DownloadsOptions,
} from "./downloads-types";
export {
	createFsPlugin,
	type FsScopeOptions,
	fsPlugin,
	type ReadTextFileArgs,
	type WriteTextFileArgs,
	type WriteTextFileResult,
} from "./fs";
export {
	createShellPlugin,
	SHELL_OUTPUT_LINES,
	type ShellCommands,
	type ShellOptions,
	type SpawnOutcome,
} from "./shell";
export { createStorePlugin, defaultStoreRoot, type StoreAdapter, storePlugin } from "./store";
export {
	type CloseResult,
	createStrongholdPlugin,
	type GetResult,
	KDF_ITERATIONS,
	KDF_NAME,
	type KeysResult,
	type OpenArgs,
	type OpenResult,
	SALT_BYTES,
	type Sealed,
	type SetArgs,
	type SetResult,
	STORE_FILE,
	STORE_VERSION,
	type StrongholdEntry,
	type StrongholdErrorCode,
	type StrongholdFailure,
	type StrongholdFile,
	type StrongholdOptions,
	strongholdPlugin,
} from "./stronghold";
