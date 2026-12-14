import { useCallback, useEffect, useRef, useState } from "react";
import { detectProject } from "../drop/detect";
import { readPathTree } from "../drop/from-path";
import type { DropFile, FsDirEntryLike } from "../drop/types";
import { readDrop } from "../drop/walk";
import { cancelRun } from "../pipeline/cancel";
import { runElectron } from "../pipeline/electron";
import { createFsPort, createShellPort, projectRoot } from "../pipeline/ports";
import { runStatic } from "../pipeline/static";
import type { ElectronReport, LabState, SeamWindow } from "./types";

export type { ElectronReport, LabState } from "./types";

interface CrustBridge {
	invoke: (...args: unknown[]) => Promise<unknown>;
	listen: (event: string, fn: (payload: { line?: string }) => void) => () => void;
}

const bridge = (): CrustBridge | undefined =>
	(window as unknown as { crust?: CrustBridge }).crust;

export function useLab() {
	const [state, setState] = useState<LabState>("idle");
	const [dragOver, setDragOver] = useState(false);
	const [dropError, setDropError] = useState<string | null>(null);
	const [logs, setLogs] = useState<string[]>([]);
	const [outPath, setOutPath] = useState<string | null>(null);
	const [warning, setWarning] = useState<string | null>(null);
	const [electronReport, setElectronReport] = useState<ElectronReport | null>(null);
	const [hasBridge, setHasBridge] = useState<boolean>(false);
	const [projectPicked] = useState<boolean>(false);
	const shellRef = useRef(createShellPort());
	const fsRef = useRef(createFsPort());
	const cancelledRef = useRef(false);

	useEffect(() => {
		const crust = bridge();
		if (!crust?.listen) {
			setHasBridge(false);
			return;
		}
		setHasBridge(true);
		const off = crust.listen("shell-output", (payload) => {
			if (payload?.line) setLogs((prev) => [...prev.slice(-199), payload.line as string]);
		});
		return () => off();
	}, []);

	useEffect(() => {
		if (!import.meta.env.DEV) return;
		const params = new URLSearchParams(window.location.search);
		const requested = params.get("state");
		if (
			requested === "idle" ||
			requested === "scanning" ||
			requested === "building" ||
			requested === "done" ||
			requested === "failed" ||
			requested === "unsupported"
		) {
			setState(requested);
			if (requested === "building") setLogs(["crust init .work/app", "bun install", "crust build"]);
			if (requested === "done") setOutPath(".out/hello-static");
		}
	}, []);

	const runFiles = useCallback(async (files: DropFile[], pkgText?: string) => {
		const detection = detectProject(files.map((f) => f.relPath), pkgText);
		const root = await projectRoot().catch(() => undefined);
		const work = root ? `${root}/.work` : ".work";
		const out = root ? `${root}/.out` : ".out";
		if (detection.kind === "electron") {
			setState("scanning");
			try {
				const report = await runElectron({
					work,
					files,
					ports: { fs: fsRef.current, shell: shellRef.current },
				});
				setElectronReport(report);
				setState("unsupported");
			} catch (error) {
				setLogs((prev) => [...prev, `electron scan failed: ${String(error)}`]);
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
		cancelledRef.current = false;
		try {
			const result = await runStatic({
				work,
				out,
				files,
				packageJsonText: pkgText,
				ports: { fs: fsRef.current, shell: shellRef.current },
				onStep: (step) => {
					if (step.detail.includes("no window")) setWarning("Built, but the app has no window.");
				},
			});
			setOutPath(result.outPath);
			setState("done");
		} catch (error) {
			setLogs((prev) => [...prev, `build failed: ${String(error)}`]);
			setState(cancelledRef.current ? "idle" : "failed");
		}
	}, []);

	/** One absolute path in, the same pipeline a drop ends in. */
	const runFromPath = useCallback(
		async (absPath: string) => {
			try {
				const tree = await readPathTree(absPath, fsRef.current);
				const pkg = tree.files.find((f) => f.relPath === "package.json");
				await runFiles(tree.files, pkg ? new TextDecoder().decode(pkg.bytes) : undefined);
			} catch (error) {
				setLogs((prev) => [...prev, `could not read ${absPath}: ${String(error)}`]);
				setState("failed");
			}
		},
		[runFiles],
	);

	useEffect(() => {
		if (!import.meta.env.DEV) return;
		const seam = window as SeamWindow;
		seam.__crustLabRun = runFromPath;
		return () => {
			delete seam.__crustLabRun;
		};
	}, [runFromPath]);

	const onDrop = useCallback(
		async (event: React.DragEvent) => {
			event.preventDefault();
			setDragOver(false);
			const entry = (event.dataTransfer.items?.[0] as unknown as { webkitGetAsEntry?: () => FsDirEntryLike & { isFile?: boolean } })
				?.webkitGetAsEntry?.();
			if (!entry || entry.isFile) {
				setDropError("Drop a folder, not a file");
				return;
			}
			setDropError(null);
			const result = await readDrop(entry as FsDirEntryLike);
			const pkg = result.files.find((f) => f.relPath === "package.json");
			await runFiles(result.files, pkg ? new TextDecoder().decode(pkg.bytes) : undefined);
		},
		[runFiles],
	);

	const chooseFolder = useCallback(async () => {
		const crust = bridge();
		if (!crust?.invoke) {
			setDropError("This build has no bridge — open it inside Crust.");
			return;
		}
		const answer = (await crust.invoke("dialog", "openPanel", { directory: true })) as
			| { paths?: string[] }
			| undefined;
		const paths = answer?.paths ?? [];
		if (paths.length === 0) return;
		await runFromPath(paths[0]);
	}, [runFromPath]);

	const cancel = useCallback(async () => {
		cancelledRef.current = true;
		const id = (shellRef.current as unknown as { lastId?: string }).lastId;
		if (id) await cancelRun(shellRef.current, id);
		setState("idle");
	}, []);

	const retry = useCallback(() => setState("idle"), []);

	return {
		state,
		dragOver,
		setDragOver,
		dropError,
		logs,
		outPath,
		warning,
		electronReport,
		hasBridge,
		projectPicked,
		onDrop,
		chooseFolder,
		cancel,
		retry,
		runFromPath,
	};
}

export type Lab = ReturnType<typeof useLab>;
