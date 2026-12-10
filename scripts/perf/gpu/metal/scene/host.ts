// Host facts the scene runner needs: machine load, the frontmost app, and leftover probe processes.
export const load = async (): Promise<number> => {
	const text = await Bun.$`sysctl -n vm.loadavg`.text();
	const match = text.match(/\{ ([\d.]+) /);
	return match?.[1] ? Number(match[1]) : Number.NaN;
};

export const frontmost = (): string => {
	const found = Bun.spawnSync({
		cmd: [
			"osascript",
			"-e",
			'tell application "System Events" to get name of first process whose frontmost is true',
		],
	});
	return found.stdout.toString().trim() || "unknown";
};

export const survivors = (name = "metal-scene"): string[] =>
	Bun.spawnSync({ cmd: ["pgrep", "-x", name] })
		.stdout.toString()
		.split("\n")
		.filter(Boolean);

export const hostName = async (): Promise<string> =>
	(await Bun.$`sysctl -n machdep.cpu.brand_string`.text()).trim();
