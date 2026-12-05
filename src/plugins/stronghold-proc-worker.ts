import { createStrongholdPlugin } from "@/plugins/stronghold";

const root = process.argv[2];
const password = process.argv[3];
const offset = Number(process.argv[4]);

const plugin = createStrongholdPlugin({ root });
const table = plugin.commands as unknown as Record<
	string,
	(args?: unknown) => Promise<unknown>
>;
const call = async (name: string, args?: unknown): Promise<unknown> => {
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return await handler(args);
};

await call("open", { password });
for (let i = 0; i < 50; i += 1) {
	const result = await call("set", { key: `k-${offset + i}`, value: "v" });
	if ((result as { ok?: boolean })?.ok !== true) {
		process.stderr.write(`${JSON.stringify(result)}\n`);
		process.exit(1);
	}
}
await call("close", {});