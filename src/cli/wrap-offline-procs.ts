/**
 * The helpers the offline proof needs: which pid an argv pattern names, which port that pid listens
 * on, the compiled binary path, and the page the bundle carries.
 *
 * Kept apart from `wrap-offline.test.ts` so that file stays under the 200-line cap. The process
 * reads spawn `pgrep` and `lsof` directly rather than through the e2e harness: a module under `src/`
 * may not import `scripts/` (`build/shipped-imports.test.ts` enforces it).
 */

import { spawnSync } from "node:child_process";
import { get as httpGet } from "node:http";
import { join } from "node:path";

/** Run one read-only command and return its stdout, or nothing when it fails. */
function stdoutOf(argv: readonly string[]): string {
	const [command, ...args] = argv;
	if (command === undefined) return "";
	const run = spawnSync(command, args, { encoding: "utf8" });
	return run.status === 0 ? run.stdout : "";
}

/** The compiled binary a `crust build` of the scaffold writes, under `dist/<app.name>.app`. */
export function binaryFor(app: string, name = "offline"): string {
	return join(app, "dist", `${name}.app`, "Contents", "MacOS", "crust-app");
}

/** A page with one same-origin script, one stylesheet, and one cross-origin image. */
export function pageHtml(marker: string): string {
	return (
		`<!doctype html><html><head><title>${marker}</title>` +
		`<link rel="stylesheet" href="/page.css">` +
		`</head><body><script src="/page.js"></script>` +
		`<img src="https://elsewhere.invalid/x.png"></body></html>`
	);
}

/** The pid whose argv matches `pattern`, or undefined. */
export async function pidMatching(pattern: string): Promise<number | undefined> {
	for (const line of stdoutOf(["pgrep", "-f", pattern]).split("\n")) {
		const pid = Number.parseInt(line.trim(), 10);
		if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) return pid;
	}
	return undefined;
}

/**
 * Every pid whose argv is the compiled binary or starts with it, the app and its crash guard.
 *
 * `listenPorts` reduces this to ports, which loses the pid a launch-activation check needs.
 */
export function pidsForBinary(binary: string): number[] {
	const pids: number[] = [];
	for (const line of stdoutOf(["pgrep", "-f", binary]).split("\n")) {
		const pid = Number.parseInt(line.trim(), 10);
		if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
		const args = stdoutOf(["ps", "-p", String(pid), "-o", "args="]).trim();
		if (args !== binary && !args.startsWith(binary + " ")) continue;
		pids.push(pid);
	}
	return pids;
}

/** Every pid whose argv contains `needle`, excluding this process. */
export function pidsWithArg(needle: string): number[] {
	const pids: number[] = [];
	for (const line of stdoutOf(["pgrep", "-f", needle]).split("\n")) {
		const pid = Number.parseInt(line.trim(), 10);
		if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
		const args = stdoutOf(["ps", "-p", String(pid), "-o", "args="]).trim();
		if (!args.includes(needle)) continue;
		pids.push(pid);
	}
	return pids;
}

/** The TCP port a pid is listening on, or undefined. */
export async function listenPort(pid: number): Promise<number | undefined> {
	const flags = ["lsof", "-nP", "-p", String(pid), "-iTCP", "-sTCP:LISTEN", "-Fn"];
	for (const line of stdoutOf(flags).split("\n")) {
		const match = /^n.*:(\d+)$/.exec(line.trim());
		if (match) return Number(match[1]);
	}
	return undefined;
}

/**
 * Every TCP listen port across the processes whose argv matches `pattern`.
 *
 * The compiled app re-runs itself as the crash guard, so `pgrep -f` names both; the guard holds no
 * HTTP listener, so the caller tries each port until one answers as the bridge.
 */
export function listenPorts(pattern: string): number[] {
	const ports = new Set<number>();
	for (const pid of pidsForBinary(pattern)) {
		const flags = ["lsof", "-a", "-nP", "-p", String(pid), "-iTCP", "-sTCP:LISTEN", "-Fn"];
		for (const entry of stdoutOf(flags).split("\n")) {
			const match = /^n.*:(\d+)$/.exec(entry.trim());
			if (match) ports.add(Number(match[1]));
		}
	}
	return [...ports];
}

/**
 * One GET against the app's own origin, via `node:http` host and port.
 *
 * `node:http` takes host and port separately, so no URL string is parsed. `localhost` is forced to
 * IPv4 because it may otherwise resolve to IPv6 while the bridge listens on the IPv4 loopback.
 */
export function get(port: number, path: string): Promise<{ status: number; text: string }> {
	return new Promise((resolve, reject) => {
		const request = httpGet({ host: "localhost", family: 4, port, path }, (response) => {
			let body = "";
			response.setEncoding("utf8");
			response.on("data", (chunk: string) => {
				body += chunk;
			});
			response.on("end", () => resolve({ status: response.statusCode ?? 0, text: body }));
		});
		request.on("error", reject);
		request.setTimeout(1000, () => request.destroy(new Error("timeout")));
	});
}
