import type { ElectronReport } from "../run/use-lab";

export function Idle({ dropError, onChoose }: { dropError: string | null; onChoose: () => void }) {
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

export function Scanning() {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div className="spinner" />
			<div className="text-[15px]">Reading the project</div>
		</div>
	);
}

export function Building({ logs, onCancel }: { logs: string[]; onCancel: () => void }) {
	return (
		<div className="w-full h-full flex flex-col">
			<div className="flex-1 overflow-auto font-mono text-[12px] text-[var(--ink-2)] leading-relaxed">
				{logs.slice(-8).map((line, i) => (
					<div key={i}>{line}</div>
				))}
			</div>
			<div className="border-t border-[var(--hairline)] pt-3 mt-3 flex items-center justify-between text-[13px] text-[var(--ink-2)]">
				<span>Building</span>
				<button className="textbtn" type="button" onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}

export function Done({ outPath, warning, hasBridge }: { outPath: string | null; warning: string | null; hasBridge: boolean }) {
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

export function Failed({ onRetry }: { onRetry: () => void }) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div className="text-[17px] font-semibold">That did not build.</div>
			<button className="textbtn" type="button" onClick={onRetry}>Try again</button>
		</div>
	);
}

export function Unsupported({ report }: { report: ElectronReport | null }) {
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
