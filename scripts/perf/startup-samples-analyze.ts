/** Read-only analysis of archived startup samples under docs/reviews/perf. No launches, no spawns, no harness imports. Run: bun scripts/perf/startup-samples-analyze.ts */
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
type Obj = Record<string, unknown>;
const root = resolve(import.meta.dir, "../..");
const perfDir = join(root, "docs/reviews/perf");
const DIRS = "startup startup-eval2 startup-loadissue pageinvoke interaction".split(" ");
const CH =
	`processStart firstLine cliParsed conditionsDone bridgeDone nativeReady windowCreated loadIssued firstRaf
processStart firstLine cliParsed conditionsDone nativeReady platformStarted bridgeReady windowCreated navAt readyAt firstRafAt
processStart firstLine conditionsDone entryRan readyEvent runReturned startAppReturned held
processStart entryFirstLine conditionsDone entryRan readyEvent runReturned occlusionDisabled windowOffActiveSpace
docServedAt navAt readyAt firstRafAt reportAt
shimLoaded appLoadEntered appLoadDone firstPumpEntered windowNewEntered windowCreated webviewConfigDone webviewCreated loadRequestEntered loadRequestBuilt loadRequestIssued menuInstallEntered menuInstalled firstFrameReportReceived`
		.split("\n")
		.map((l) => l.split(" "));
const [BARE, PAGE, APP0, SHIP0, PAGE_SUB, NATIVE] = CH as [
	string[],
	string[],
	string[],
	string[],
	string[],
	string[],
];
// Intervals read at analysis time: bare driver polls every 5 ms (startup-bare.ts awaiting sleep(5) in its poll loop); crust pump interval is 16 ms (PUMP_INTERVAL_MS in src/app-types.ts).
const barePollMs = 5,
	pumpMs = 16;
const nums = (v: unknown): Record<string, number> =>
	Object.fromEntries(
		Object.entries((v ?? {}) as Obj).filter(([, x]) => typeof x === "number"),
	) as Record<string, number>;
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const quant = (s: number[], p: number): number =>
	s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
function stats(vals: number[]): string {
	if (vals.length === 0) return "n=0";
	const s = [...vals].sort((a, b) => a - b);
	return `n=${s.length} min=${s[0]} p25=${quant(s, 0.25)} med=${quant(s, 0.5)} p75=${quant(s, 0.75)} max=${s[s.length - 1]} iqr=${quant(s, 0.75) - quant(s, 0.25)}`;
}
function hist(vals: number[], w: number): string {
	const bins = new Map<number, number>();
	for (const v of vals)
		bins.set(Math.floor(v / w) * w, (bins.get(Math.floor(v / w) * w) ?? 0) + 1);
	return [...bins]
		.sort((a, b) => a[0] - b[0])
		.map(([b, n]) => `${b}:${n}`)
		.join(" ");
}
const modHist = (vals: number[], m: number): string =>
	hist(
		vals.map((v) => ((v % m) + m) % m),
		1,
	);
const allFiles = [...new Bun.Glob("**/*").scanSync({ cwd: perfDir, onlyFiles: true })]
	.sort()
	.map((f) => join(perfDir, f));
const defects: string[] = [],
	records: [string, string, Obj][] = [];
const inv: Record<string, { files: number; json: number; lines: number }> = {};
const noCond: Record<string, number> = {},
	nonsample: Record<string, number> = {};
const bareVals: Record<string, number[]> = {},
	appNav: Record<string, number[]> = {};
const nativePost: number[] = [],
	pumpGap: number[] = [];
const segByKey: Record<string, Record<string, number[]>> = {};
for (const file of allFiles) {
	const rel = relative(perfDir, file);
	const dir = rel.split("/")[0] as string;
	if (!DIRS.includes(dir)) continue;
	const info = (inv[dir] ??= { files: 0, json: 0, lines: 0 });
	info.files++;
	if (file.endsWith(".json")) info.json++;
	if (file.endsWith(".jsonl")) {
		for (const _line of readFileSync(file, "utf8").split("\n").filter(Boolean)) info.lines++;
		continue;
	}
	if (!file.endsWith(".json") || dir === "startup-loadissue") continue;
	const j = JSON.parse(readFileSync(file, "utf8")) as Obj;
	if (dir === "interaction") {
		const a = nums(j.launchAnchors);
		if (a.readyAt === undefined || a.firstRafAt === undefined)
			defects.push(`INTERACTIONMISSING ${rel} ready=${a.readyAt} raf=${a.firstRafAt}`);
		else if (a.firstRafAt < a.readyAt)
			defects.push(`INTERACTIONNEG ${rel} diff=${a.firstRafAt - a.readyAt}`);
		continue;
	}
	if (Object.keys(nums(j.marks)).length === 0) {
		const kind = rel.includes("stamps") ? "stamps" : "summary";
		nonsample[`${dir}|${kind}`] = (nonsample[`${dir}|${kind}`] ?? 0) + 1;
		continue;
	}
	records.push([dir, rel, j]);
}
for (const [dir, rel, j] of records) {
	const arm = text(j.arm) || text(j.mode) || "(none)",
		mode = text(j.mode) || text(j.arm);
	const marks = nums(j.marks),
		segs = nums(j.segments),
		native = nums(j.nativeMarks);
	const total = typeof j.totalMs === "number" ? j.totalMs : undefined;
	const key = `${dir}|${arm}`,
		bare = arm.startsWith("bare"),
		endName = bare ? "firstRaf" : "firstRafAt";
	if (!j.conditions) noCond[key] = (noCond[key] ?? 0) + 1;
	if (marks[endName] === undefined)
		defects.push(`MISSINGENDPOINT ${rel} arm=${arm} timed=${marks.timedOut}`);
	const li = native.loadRequestIssued,
		fr = native.firstFrameReportReceived,
		fp = native.firstPumpEntered;
	if (li !== undefined && fr !== undefined) nativePost.push((fr - li) / 1e6);
	if (fp !== undefined && li !== undefined) pumpGap.push((li - fp) / 1e6);
	const chains = arm.startsWith("bare")
		? [BARE]
		: mode === "app-shipped"
			? [SHIP0, PAGE_SUB]
			: mode === "app"
				? [APP0, PAGE_SUB]
				: [PAGE];
	const skip = new Set([endName, "processStart", "held", "windowOffActiveSpace"]);
	for (const name of chains.flat())
		if (!skip.has(name) && marks[name] === undefined)
			defects.push(`MISSINGMARK ${rel} arm=${arm} ${name}`);
	const segMap = (segByKey[key] ??= {});
	const sets: [Record<string, number>, string[], number, string][] = [];
	for (const c of chains) sets.push([marks, c, 1, ""]);
	sets.push([native, NATIVE, 1e-6, "native:"]);
	for (const [ms, chain, scale, prefix] of sets) {
		for (let i = 1; i < chain.length; i++) {
			const aName = chain[i - 1] as string,
				bName = chain[i] as string;
			const a = ms[aName],
				b = ms[bName];
			if (a !== undefined && b !== undefined) {
				(segMap[`${prefix}${aName}->${bName}`] ??= []).push((b - a) * scale);
				if (b < a) defects.push(`OUTOFORDER ${rel} ${prefix}${aName}=${a} > ${bName}=${b}`);
			}
		}
	}
	const segSum = Object.values(segs).reduce((acc, v) => acc + v, 0);
	for (const [name, v] of Object.entries(segs))
		if (v < 0) defects.push(`NEGSEGMENT ${rel} ${name}=${v}`);
	if (total !== undefined && Object.keys(segs).length > 0 && Math.abs(total - segSum) > 0.51)
		defects.push(`TOTALSUM ${rel} total=${total} sum=${segSum}`);
	const fallback =
		!bare &&
		marks.navAt !== undefined &&
		marks.navAt === marks.windowCreated &&
		marks.readyAt === marks.navAt &&
		marks.firstRafAt === marks.navAt;
	if (fallback) defects.push(`FALLBACKANCHOR ${rel} arm=${arm} at=${marks.windowCreated}`);
	if (bare && marks.loadIssued !== undefined && marks.firstRaf !== undefined)
		(bareVals[arm] ??= []).push(marks.firstRaf - marks.loadIssued);
	if (
		!bare &&
		!fallback &&
		marks.navAt !== undefined &&
		marks.firstRafAt !== undefined &&
		(mode === "app" || mode === "app-shipped")
	)
		(appNav[mode] ??= []).push(marks.firstRafAt - marks.navAt);
}
console.log(`INTERVALS barePoll=${barePollMs} pump=${pumpMs}`);
for (const dir of DIRS) console.log(`INVENTORY ${dir} ${JSON.stringify(inv[dir] ?? {})}`);
console.log(
	`RECORDS ${records.length}+${inv.interaction?.json ?? 0}+${inv.pageinvoke?.lines ?? 0}`,
);
for (const [k, n] of Object.entries(nonsample).sort()) console.log(`NONSAMPLE ${k} n=${n}`);
const allBare = Object.values(bareVals).flat();
console.log(`BARE ALL ${stats(allBare)}`);
console.log(`BARE_HIST10 ${hist(allBare, 10)}`);
for (const [arm, vals] of Object.entries(bareVals).sort())
	console.log(`BARE ${arm} ${stats(vals)} ${hist(vals, 10)}`);
const allApp = Object.values(appNav).flat();
console.log(`APPNAV FIXTURE ${stats(allApp)} ${hist(allApp, 1)}`);
for (const [mode, vals] of Object.entries(appNav).sort())
	console.log(`APPNAV ${mode} ${stats(vals)} ${hist(vals, 1)}`);
console.log(`NATIVEPOST ${stats(nativePost)} ${hist(nativePost, 10)}`);
console.log(`NATIVEPOST_MOD${pumpMs} ${modHist(nativePost, pumpMs)}`);
console.log(`FIRSTPUMP ${stats(pumpGap)} before=${pumpGap.length}/${pumpGap.length}`);
const spread = (vals: number[], m: number): string => {
	const s = [...vals].sort((a, b) => a - b);
	return `iqrPer=${vals.length ? ((quant(s, 0.75) - quant(s, 0.25)) / m).toFixed(2) : "na"} widthPer=${vals.length ? (((s.at(-1) ?? 0) - (s[0] ?? 0)) / m).toFixed(2) : "na"}`;
};
console.log(`NORM ${spread(allBare, 5)} ${spread(allApp, 16)} ${spread(nativePost, 16)}`);
for (const [key, segs] of Object.entries(segByKey).sort(([a], [b]) => a.localeCompare(b)))
	for (const [seg, vals] of Object.entries(segs)) console.log(`SEG ${key} ${seg} ${stats(vals)}`);
for (const [k, n] of Object.entries(noCond).sort()) console.log(`MISSINGCOND ${k} n=${n}`);
const counts: Record<string, number> = {};
for (const d of defects)
	counts[d.split(" ")[0] as string] = (counts[d.split(" ")[0] as string] ?? 0) + 1;
for (const [cat, n] of Object.entries(counts).sort()) console.log(`DEFECTCOUNT ${cat} n=${n}`);
for (const d of [...defects].sort()) console.log(`DEFECT ${d}`);
console.log(`SUMMARY ${allBare.length} ${allApp.length} ${nativePost.length} ${defects.length}`);
