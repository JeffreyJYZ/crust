import { GlassActionButton } from "@vendor/liquid-glass/glass-action-button";
import { GlassCard } from "@vendor/liquid-glass/glass-card";
import { DevHarness } from "./dev/harness";
import { useLab } from "./run/use-lab";
import { Building, Done, Failed, Idle, Scanning, Unsupported } from "./ui/views";

export function App() {
	const lab = useLab();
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
				<div
					id="drop-zone"
					data-state={lab.state}
					data-drag-over={lab.dragOver ? "true" : "false"}
					data-logs={lab.logs.length}
					data-last-log={lab.logs.at(-1) ?? ""}
					className={`relative w-[520px] h-[260px] ${lab.dragOver ? "ring-2 ring-[var(--accent)]" : ""}`}
					onDragOver={(event) => {
						event.preventDefault();
						lab.setDragOver(true);
					}}
					onDragLeave={() => lab.setDragOver(false)}
					onDrop={lab.onDrop}
				>
					<GlassCard live tint={0.85} className="w-[520px] h-[260px] p-6 relative">
						{lab.state === "idle" && <Idle dropError={lab.dropError} onChoose={lab.chooseFolder} />}
						{lab.state === "scanning" && <Scanning />}
						{lab.state === "building" && <Building logs={lab.logs} onCancel={lab.cancel} />}
						{lab.state === "done" && (
							<Done outPath={lab.outPath} warning={lab.warning} hasBridge={lab.hasBridge} />
						)}
						{lab.state === "failed" && <Failed onRetry={lab.retry} />}
						{lab.state === "unsupported" && <Unsupported report={lab.electronReport} />}
						{lab.state === "idle" && (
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
						disabled={!lab.projectPicked}
						onAction={() => Promise.resolve()}
					>
						Build app
					</GlassActionButton>
				</div>
				<p className="mono text-[11px] text-[var(--ink-2)] text-center mt-6">
					macOS builds here · Windows CI · Linux CI
				</p>
			</div>
			<DevHarness onRun={lab.runFromPath} />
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
