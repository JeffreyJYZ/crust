/**
 * The app-level services: a panel, a banner, a status item, the launch hook, the log ring, the
 * update manifest, the single-instance lock, the URL the OS opened, and the language catalogue.
 * None of them own a window; each either needs an adapter or needs nothing at all.
 *
 * Re-exports only, so `index.ts` stays a map of the plugin surface rather than the surface itself.
 */

export type { StoredCrash } from "@/runtime-crash-write";
export { type AutostartAdapter, autostartPlugin, createAutostartPlugin } from "./autostart";
export {
	type ClearCrashesResult,
	type ConfigureCrashArgs,
	type ConfigureCrashResult,
	type CrashArmResult,
	type CrashGuardState,
	type CrashNative,
	type CrashReporterOptions,
	crashReporterPlugin,
	createCrashReporterPlugin,
	type InstallResult,
	type LastCrashResult,
	type ListCrashesArgs,
	type ListCrashesResult,
	type ReportCrashArgs,
	type ReportCrashResult,
	type UninstallResult,
} from "./crash-reporter";
export {
	createDeepLink,
	type DeepLink,
	type DeepLinkOptions,
	type DeepLinkPlugin,
	type DeepLinkTarget,
	deepLink,
	parseDeepLink,
} from "./deep-link";
export {
	type CancelPanelResult,
	createDialogPlugin,
	type DialogNative,
	dialogPlugin,
	type OpenPanelOptions,
	type OpenPanelResult,
	type SavePanelOptions,
	type SavePanelResult,
} from "./dialog";
export {
	createI18nPlugin,
	type I18nAdapter,
	type I18nOptions,
	type I18nPlugin,
	i18nPlugin,
	type LocaleResult,
	type MessageCatalogue,
	type MessageTable,
	type TranslateVars,
	type TranslationResult,
} from "./i18n";
export {
	createKeychainPlugin,
	KEYCHAIN_COMMANDS,
	type KeychainAdapter,
	type KeychainDeleteResult,
	type KeychainFailure,
	type KeychainGetResult,
	type KeychainKeyArgs,
	type KeychainListResult,
	type KeychainSetArgs,
	type KeychainSetResult,
	keychainPlugin,
} from "./keychain";
export {
	createLoggingPlugin,
	isLogLevel,
	type LoggingAdapter,
	type LogLevel,
	loggingPlugin,
	RING_SIZE,
} from "./logging";
export {
	createNotificationPlugin,
	type NotificationNative,
	type NotificationPermission,
	type NotifyOptions,
	type NotifyResult,
	notificationPlugin,
} from "./notification";
export { createPerfPlugin, type OverlayArgs, type OverlayResult, PERF_REQUIRES } from "./perf";
export {
	type AcquireResult,
	type ActivateArgs,
	type ActivatePost,
	type ActivateResult,
	createSingleInstancePlugin,
	type ReleaseResult,
	type SingleInstanceAdapter,
	type SingleInstanceArgs,
	type SingleInstanceOptions,
	singleInstancePlugin,
} from "./single-instance";
export {
	createTrayPlugin,
	type TrayNative,
	type TrayOptions,
	type TrayResult,
	trayPlugin,
} from "./tray";
export {
	createUpdaterPlugin,
	decodeBase64,
	ED25519_PUBKEY_BYTES,
	ED25519_SIGNATURE_BYTES,
	isEd25519Pubkey,
	isSignature,
	nodeUpdaterAdapter,
	parseManifest,
	readSignatureArgs,
	type SignatureArgs,
	signatureMismatch,
	type UpdateManifest,
	type UpdaterAdapter,
	type UpdaterError,
	type UpdaterErrorCode,
	type UpdaterFailure,
	type UpdaterOptions,
	updaterPlugin,
	verifyEd25519,
} from "./updater";
