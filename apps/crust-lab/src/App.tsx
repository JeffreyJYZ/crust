import { useEffect, useRef, useState } from "react";
import { GlassCard } from "@vendor/liquid-glass/glass-card";
import { GlassActionButton } from "@vendor/liquid-glass/glass-action-button";
import { readDrop } from "./drop/walk";
import type { FsDirEntryLike } from "./drop/types";
import { detectProject } from "./drop/detect";
import { runStatic } from "./pipeline/static";
import { runElectron } from "./pipeline/electron";
import { cancelRun } from "./pipeline/cancel";
import { createFsPort, createShellPort } from "./pipeline/ports";

type State = "idle" | "scanning" | "building" | "done" | "failed" | "unsupported";

export function App() {
	const [state, setState] = useState<State>("idle");
	const [dragOver, setDragOver] = useState(false);
	const [dropError, setDropError] = useState<string | null>(null);
	const [logs, setLogs] = useState<string[]>([]);
	const [outPath, setOutPath] = useState<string | null>(null);
	const [warning, setWarning] = useState<string | null>(null);
	const [electronReport, setElectronReport] = useState<{ counts: Record<string, number>; findings: { file: string; line: number; reason: string }[] } | null>(null);
	const [cancelled, setCancelled] = useState(false);
	const [hasBridge, setHasBridge] = useState<boolean>(false);
	const [projectPicked, setProjectPicked] = useState<boolean>(false);
	const shellRef = useRef(createShellPort());
	const fsRef = useRef(createFsPort());
	const unsubRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		const crust = (window as unknown as { crust?: { listen: (e: string, fn: (p: { line?: string }) => void) => () => void } }).crust;
		if (!crust?.listen) {
			setHasBridge(false);
			return;
		}
		setHasBridge(true);
		const off = crust.listen("shell-output", (p) => {
			if (p?.line) setLogs((prev) => [...prev.slice(-199), p.line as string]);
		});
		unsubRef.current = off;
		return () => { off(); unsubRef.current = null; };
	}, []);

	useEffect(() => {
		if (!import.meta.env.DEV) return;
		const params = new URLSearchParams(window.location.search);
		const s = params.get("state");
		if (s === "idle" || s === "scanning" || s === "building" || s === "done" || s === "failed" || s === "unsupported") {
			setState(s as State);
			if (s === "building") setLogs(["crust init .work/app", "bun install", "crust build"]);
			if (s === "done") setOutPath("/Users/jyz/dev/crust/apps/crust-lab/.out/hello-static");
		}
	}, []);

	async function runFiles(files: { relPath: string; bytes: Uint8Array }[], pkgText?: string) {
		const paths = files.map((f) => f.relPath);
		const detection = detectProject(paths, pkgText);
		if (detection.kind === "electron") {
			setState("scanning");
			try {
				const r = await runElectron({ work: ".work", files: files as any, ports: { fs: fsRef.current, shell: shellRef.current } });
				setElectronReport(r);
				setState("unsupported");
			} catch {
				setState("failed");
			}
			return;
		}
		if (detection.kind !== "static") {
			setState("unsupported");
			return;
		}
		setState("scanning");
		setLogs([]);
		setWarning(null);
		setState("building");
		setCancelled(false);
		try {
			const r = await runStatic({
				work: ".work",
				out: ".out",
				files: files as any,
				packageJsonText: pkgText,
				ports: { fs: fsRef.current, shell: shellRef.current },
				onStep: (s) => { if (s.detail.includes("no window")) setWarning("Built, but the app has no window."); },
			});
			setOutPath(r.outPath);
			setState("done");
		} catch (e) {
			if (cancelled) setState("idle");
			else setState("failed");
		}
	}

	async function onDrop(e: React.DragEvent) {
		e.preventDefault();
		setDragOver(false);
		const entry = (e.dataTransfer.items?.[0] as any)?.webkitGetAsEntry?.();
		if (!entry || entry.isFile) {
			setDropError("Drop a folder, not a file");
			return;
		}
		setDropError(null);
		const result = await readDrop(entry as FsDirEntryLike);
		const pkg = result.files.find((f) => f.relPath === "package.json");
		const pkgText = pkg ? new TextDecoder().decode(pkg.bytes) : undefined;
		await runFiles(result.files, pkgText);
	}

	async function chooseFolder() {
		const crust = (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<any> } }).crust;
		if (!crust?.invoke) {
			setDropError("This build has no bridge — open it inside Crust.");
			return;
		}
		const res = await crust.invoke("dialog", "openPanel", { directory: true });
		const paths = (res as { paths?: string[] } | undefined)?.paths ?? [];
		if (paths.length === 0) return;
		// path-based source is not materialised here; run with empty files against the chosen root
		await runFiles([], undefined);
	}

	async function cancel() {
		setCancelled(true);
		const id = (shellRef.current as unknown as { lastId?: string }).lastId;
		if (id) await cancelRun(shellRef.current, id);
		setState("idle");
	}

	return (
		<div className="relative min-h-screen flex items-center justify-center px-6 py-10">
			<div aria-hidden className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
				<span className="mesh mesh-a" />
				<span className="mesh mesh-b" />
				<span className="mesh mesh-c" />
			</div>
			<div className="relative z-[1] w-full max-w-[520px] flex flex-col">
				<header className="flex items-center justify-between mb-8">
					<span className="text-[13px] font-semibold">Crust Lab</span>
					<span className="mono text-[11px] text-[var(--ink-2)]">0.1.0</span>
				</header>
				<h1 className="text-[28px] font-semibold tracking-[-0.02em] mb-2">
					Turn a project into an app.
				</h1>
				<p className="text-[15px] text-[var(--ink-2)] mb-6">
					Drop a folder. Crust wraps it, builds it, and puts the binary in one place.
				</p>
				<div className="relative w-[520px] h-[260px]">
					<GlassCard
						live
						tint={0.85}
						className={`w-[520px] h-[260px] p-6 relative ${dragOver ? "ring-2 ring-[var(--accent)]" : ""}`}
						onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
						onDragLeave={() => setDragOver(false)}
						onDrop={onDrop}
					>
						{state === "idle" && <Idle dropError={dropError} onChoose={chooseFolder} />}
						{state === "scanning" && <Scanning />}
						{state === "building" && <Building logs={logs} onCancel={cancel} />}
						{state === "done" && <Done outPath={outPath} warning={warning} hasBridge={hasBridge} />}
						{state === "failed" && <Failed onRetry={() => setState("idle")} />}
						{state === "unsupported" && <Unsupported report={electronReport} />}
						{state === "idle" && (
							<div className="absolute inset-[14px] rounded-[14px] border border-dashed border-[var(--hairline)] pointer-events-none" />
						)}
					</GlassCard>
				</div>
				<div className="flex justify-center mt-4">
					<GlassActionButton
						size="lg"
						material="tinted"
						className="bg-neutral-900 text-white"
						pendingLabel="Building"
						successLabel="Built"
						disabled={!projectPicked}
						onAction={() => Promise.resolve()}
					>
						Build app
					</GlassActionButton>
				</div>
				<p className="mono text-[11px] text-[var(--ink-2)] text-center mt-6">
					macOS builds here · Windows CI · Linux CI
				</p>
			</div>
			<style>{`
				.mesh { position: absolute; border-radius: 50%; filter: blur(100px); animation: drift 24s ease-in-out infinite; }
				.mesh-a { width: 60vw; height: 60vh; left: 8%; top: 6%; background: rgba(10,132,255,0.20); }
				.mesh-b { width: 50vw; height: 50vh; right: 4%; top: 20%; background: rgba(255,179,122,0.14); }
				.mesh-c { width: 45vw; height: 45vh; left: 40%; bottom: 4%; background: rgba(139,92,246,0.09); }
				@keyframes drift { 0% { transform: translate(0, 0); } 50% { transform: translate(24px, -18px); } 100% { transform: translate(0, 0); } }
				@media (prefers-reduced-motion: reduce) { .mesh { animation: none; } }
				.spinner { width: 18px; height: 18px; border: 2px solid var(--hairline); border-top-color: var(--accent); border-radius: 50%; animation: spin 0.8s linear infinite; }
				@keyframes spin { to { transform: rotate(360deg); } }
				@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
				.textbtn { background: none; border: none; color: var(--accent); font-size: 13px; cursor: pointer; padding: 0; }
			`}</style>
		</div>
	);
}

function Idle({ dropError, onChoose }: { dropError: string | null; onChoose: () => void }) {
	return (
		<div className="flex flex-col items-center gap-2 text-center">
			<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="var(--ink-2)" strokeWidth="1.5">
				<rect x="6" y="6" width="20" height="20" rx="4" strokeDasharray="3 3" />
				<path d="M16 11v10M11 16h10" />
			</svg>
			<div className="text-[17px] font-semibold">Drop a project folder</div>
			<div className="text-[13px] text-[var(--ink-2)]">Electron app or plain HTML, CSS and JS</div>
			{dropError && <div className="text-[13px] text-red-500">{dropError}</div>}
			<button className="textbtn" type="button" onClick={onChoose}>Choose folder…</button>
		</div>
	);
}

function Scanning() {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div className="spinner" />
			<div className="text-[15px]">Reading the project</div>
		</div>
	);
}

function Building({ logs, onCancel }: { logs: string[]; onCancel: () => void }) {
	return (
		<div className="w-full h-full flex flex-col">
			<div className="flex-1 overflow-auto font-mono text-[12px] text-[var(--ink-2)] leading-relaxed">
				{logs.slice(-8).map((l, i) => (
					<div key={i}>{l}</div>
				))}
			</div>
			<div className="border-t border-[var(--hairline)] pt-3 mt-3 flex items-center justify-between text-[13px] text-[var(--ink-2)]">
				<span>Building</span>
				<button className="textbtn" type="button" onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}

function Done({ outPath, warning, hasBridge }: { outPath: string | null; warning: string | null; hasBridge: boolean }) {
	const crust = hasBridge ? (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<void> } }).crust : undefined;
	const appName = outPath ? outPath.split("/").pop() ?? "" : "";
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="var(--accent)" strokeWidth="2">
				<path d="M6 14l5 5 11-11" />
			</svg>
			<div className="text-[17px] font-semibold">Built</div>
			{appName && <div className="text-[13px] text-[var(--ink-2)]">{appName}</div>}
			{warning && <div className="text-[13px] text-[var(--ink-2)]">{warning}</div>}
			<div className="mono text-[12px] text-[var(--ink-2)] w-full overflow-hidden text-ellipsis whitespace-nowrap" style={{ direction: "rtl", textAlign: "left", unicodeBidi: "plaintext" }}>{outPath}</div>
			<button className="textbtn" type="button" onClick={() => crust?.invoke("opener", "revealItem", { path: outPath })}>
				Show in Finder
			</button>
		</div>
	);
}

function Failed({ onRetry }: { onRetry: () => void }) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div className="text-[17px] font-semibold">That did not build.</div>
			<button className="textbtn" type="button" onClick={onRetry}>Try again</button>
		</div>
	);
}

function Unsupported({ report }: { report: { counts: Record<string, number>; findings: { file: string; line: number; reason: string }[] } | null }) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div className="text-[17px] font-semibold">Electron apps are reported, not built.</div>
			<div className="text-[13px] text-[var(--ink-2)]">Crust does not package Electron; the migration has to be done by hand.</div>
			{report && (
				<div className="mono text-[11px] text-[var(--ink-2)]">
					{Object.entries(report.counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}
					{report.findings.slice(0, 8).map((f, i) => (
						<div key={i}>{f.file}:{f.line} {f.reason}</div>
					))}
				</div>
			)}
		</div>
	);
}