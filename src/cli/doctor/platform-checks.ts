import {
	linkError,
	preflightErrors,
	dlopenProbe,
	type LibraryProbe,
} from "@/platform/linux/preflight.ts";
import type { WindowsRuntimeReport } from "@/platform/windows/preflight.ts";
import {
	missingEntryPoints,
	PREFLIGHT as WINDOWS_PREFLIGHT,
} from "@/platform/windows/preflight.ts";
import type { Check } from "./check.ts";

export interface PlatformChecksDeps {
	platform?: NodeJS.Platform;
	arch?: string;
	linuxProbe?: LibraryProbe;
	linuxShimPresent?: boolean;
	linuxCompileError?: string;
	linuxCompile?: () => void;
	windowsReport?: WindowsRuntimeReport;
	windowsResolver?: (module: string, symbol: string) => boolean;
}

export function platformCheck(
	platform: NodeJS.Platform = process.platform,
	arch: string = process.arch,
): Check {
	if (platform === "darwin") {
		if (arch !== "arm64" && arch !== "x64") {
			return {
				name: "platform",
				status: "fail",
				detail: `macOS x64 or arm64 only, this is ${arch}`,
			};
		}
		return { name: "platform", status: "ok", detail: `darwin ${arch}` };
	}
	if (platform === "linux") {
		if (arch !== "arm64" && arch !== "x64") {
			return {
				name: "platform",
				status: "fail",
				detail: `Linux x64 or arm64 only, this is ${arch}`,
			};
		}
		return { name: "platform", status: "ok", detail: `linux ${arch}` };
	}
	if (platform === "win32") {
		if (arch !== "arm64" && arch !== "x64") {
			return {
				name: "platform",
				status: "fail",
				detail: `Windows x64 or arm64 only, this is ${arch}`,
			};
		}
		return { name: "platform", status: "ok", detail: `windows ${arch}` };
	}
	return {
		name: "platform",
		status: "fail",
		detail: `unsupported platform, this is ${platform}`,
	};
}

export function linuxRuntimeChecks(deps: PlatformChecksDeps = {}): Check[] {
	const checks: Check[] = [];
	const probe = deps.linuxProbe ?? dlopenProbe;
	const errors = preflightErrors(probe);
	if (errors.length === 0) {
		checks.push({
			name: "gtk/webkit",
			status: "ok",
			detail: "libgtk-3.so.0 and libwebkit2gtk-4.1.so.0 loadable",
		});
	} else {
		for (const error of errors) {
			checks.push({ name: "gtk/webkit", status: "fail", detail: error });
		}
	}

	if (deps.linuxShimPresent === true) {
		checks.push({
			name: "libc",
			status: "note",
			detail: "prebuilt shim present, libc dev package not needed",
		});
		return checks;
	}

	if (deps.linuxCompileError !== undefined) {
		const translated = linkError(deps.linuxCompileError);
		checks.push({
			name: "libc",
			status: translated ? "fail" : "ok",
			detail: translated ?? "libc.so linker script present",
		});
	} else if (deps.linuxCompile) {
		try {
			deps.linuxCompile();
			checks.push({ name: "libc", status: "ok", detail: "libc.so linker script present" });
		} catch (error) {
			const text = error instanceof Error ? error.message : String(error);
			const translated = linkError(text);
			checks.push({ name: "libc", status: "fail", detail: translated ?? text });
		}
	} else if (deps.linuxShimPresent === false) {
		checks.push({
			name: "libc",
			status: "note",
			detail: "libc dev package not probed; prebuilt shim absent",
		});
	} else {
		checks.push({
			name: "libc",
			status: "note",
			detail: "libc dev package not probed; prebuilt shim presence unknown",
		});
	}
	return checks;
}

export function windowsRuntimeChecks(deps: PlatformChecksDeps = {}): Check[] {
	const checks: Check[] = [];
	const report = deps.windowsReport;
	if (!report) {
		checks.push({
			name: "webview2",
			status: "note",
			detail: "WebView2 runtime not probed; pass a report to check it",
		});
	} else {
		const absent: string[] = [];
		if (!report.loader) absent.push("WebView2Loader.dll");
		if (!report.coreVersion) absent.push("Microsoft.Web.WebView2.Core");
		if (absent.length > 0) {
			checks.push({
				name: "webview2",
				status: "fail",
				detail: `WebView2 runtime missing (${absent.join(" / ")}) on Windows build ${report.buildNumber}`,
			});
		} else {
			checks.push({
				name: "webview2",
				status: "ok",
				detail: `WebView2 runtime present (${report.coreVersion}) on Windows build ${report.buildNumber}`,
			});
		}
	}
	if (deps.windowsResolver) {
		const missing = missingEntryPoints(WINDOWS_PREFLIGHT, deps.windowsResolver);
		if (missing.length > 0) {
			checks.push({
				name: "win32",
				status: "fail",
				detail: `${missing.length} entry point(s) did not resolve: ${missing.join(", ")}`,
			});
		} else {
			checks.push({
				name: "win32",
				status: "ok",
				detail: "all Win32 and WebView2 entry points resolve",
			});
		}
	}
	return checks;
}
