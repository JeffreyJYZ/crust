/** The scratch project's config and backend, both written by `sandbox.ts`. */
import { APP_NAME, ARM_ENV } from "../constants.ts";

/**
 * `testing.activation: "none"` is the whole precondition: the app never activates, so any rAF
 * progress is a result of the hold, not of a window the human brought forward. The one window's
 * label is also the hold's registry key, which is why the driver cannot invent a second label.
 */
export const CONFIG_SOURCE = `import type { CrustConfig } from "crust";

export default {
	app: {
		id: "land.jyz.e2e-occlusion",
		name: ${JSON.stringify(APP_NAME)},
		version: "0.1.0",
		activate: "never",
	},
	windows: [
		{ label: "main", url: "/", width: 640, height: 480, title: ${JSON.stringify(APP_NAME)} },
	],
	testing: { activation: "none" },
} satisfies CrustConfig;
`;

/**
 * The backend only relays the page's report to stdout and names the arm the page should run.
 * `console.log` on stdout is the observation the harness reads; `invoke` is page-to-bridge, so it
 * keeps working even when WebKit has suspended the display link.
 */
export const MAIN_SOURCE = `import { app } from "crust";

app.command("arm", () => process.env[${JSON.stringify(ARM_ENV)}] || "A");

app.command("report", (args) => {
	const line = typeof args.line === "string" ? args.line : "";
	console.log("  occlusion " + line);
	return "printed";
});

app.on("window-all-closed", () => {
	console.log("  occlusion all-closed");
});

await app.run();
`;
