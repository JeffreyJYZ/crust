/**
 * The scratch project the browser proof runs: a config that allow-lists only the probe's own server,
 * a backend whose only job is to print what the page reports, and a driver page that exercises every
 * command. Kept out of `e2e-browser.ts` so the run and its assertions read on their own.
 */

/**
 * The remote document the surface loads: a title to read, a capture request to deny, a popup. The
 * timings are generous because the driver opens two surfaces before it reads the first title.
 */
export const REMOTE_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Remote Title</title></head>
<body><h1>remote content</h1>
<script>
  setTimeout(() => {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(() => { document.title = "capture granted"; })
      .catch((error) => { document.title = "capture denied " + error.name; });
  }, 2500);
  setTimeout(() => { window.open("/popup", "_blank"); }, 4000);
  setTimeout(() => { window.open("https://not-allowed.test/refused", "_blank"); }, 5000);
</script></body></html>`;

export const POPUP_PAGE = `<!doctype html><html><head><title>Popup</title></head><body>popup</body></html>`;

export function configSource(origin: string): string {
	return `import type { CrustConfig } from "crust";

export default {
  app: { id: "land.jyz.e2e-browser", name: "Browser crust", version: "0.1.0" },
  windows: [{ label: "main", url: "/", width: 900, height: 640, title: "Browser crust" }],
  browser: { origins: [${JSON.stringify(origin)}] },
  security: {
    capabilities: [
      { name: "browser", actions: ["browser:*"] },
      { name: "window", actions: ["window:*"] },
      { name: "app", actions: ["app:report"] },
    ],
    grants: { main: ["browser", "window", "app"] },
  },
} satisfies CrustConfig;
`;
}

/** The backend is the probe's own log: one `  page      <line>` per answer the page reports. */
export const MAIN_SOURCE = `import { app } from "crust";

app.command("report", (args) => {
  console.log("  page      " + String(args.line ?? ""));
  return "printed";
});

app.on("window-all-closed", () => app.quit());
await app.run();
`;

/**
 * The driver page. It opens two tabs by insets, reads the first title, captures before and after a
 * taller header, hides and shows a surface, closes one label, resizes the window, then reads the
 * remaining surface again — so one run proves teardown-free switching and native inset resolution.
 */
export function pageSource(origin: string): string {
	return `<!doctype html>
<html><head><meta charset="utf-8"><title>Driver</title></head><body>
<script>
(async () => {
  const report = (line) => window.crust.invoke("report", { line });
  const invoke = (name, args) => window.crust.invoke("browser", name, args)
    .catch((error) => ({ ok: false, rejected: error.code || String(error) }));
  const win = (name, args) => window.crust.invoke("window", name, args)
    .catch((error) => ({ ok: false, rejected: error.code || String(error) }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const points = (shot) => {
    const scale = shot.scale || 1;
    return Math.round(shot.width / scale) + "x" + Math.round(shot.height / scale);
  };
  await window.crust.ready;
  const remote = ${JSON.stringify(origin)};
  const header = { top: 96, right: 24, bottom: 32, left: 24 };
  const taller = { top: 140, right: 24, bottom: 32, left: 24 };
  const popupEvents = [];
  window.crust.listen("browser:popup", (event) => {
    popupEvents.push(event);
    report("popup " + JSON.stringify(event));
  });

  const opened1 = await invoke("open", { label: "tab-1", url: remote + "/", insets: header });
  const opened2 = await invoke("open", { label: "tab-2", url: remote + "/", insets: header });
  report("open1 " + JSON.stringify(opened1));
  report("open2 " + JSON.stringify(opened2));

  let title = "";
  for (let i = 0; i < 60 && title !== "Remote Title"; i++) {
    const state = await invoke("state", { label: "tab-1" });
    if (state && state.title) title = state.title;
    if (title !== "Remote Title") await wait(100);
  }
  report("state " + title);

  const shot1 = await invoke("capture", { label: "tab-1" });
  report("shot first " + points(shot1));
  const first = await win("capture", { label: "main" });
  report("capture first " + points(first));

  // The strip wraps to a second row: the page re-applies a taller top inset.
  const raised = await invoke("update", { label: "tab-1", insets: taller });
  report("insets " + JSON.stringify(raised));
  await wait(300);
  const shot2 = await invoke("capture", { label: "tab-1" });
  report("shot second " + points(shot2));

  const hidden = await invoke("update", { label: "tab-1", visible: false });
  report("hide " + JSON.stringify(hidden));
  const shown = await invoke("update", { label: "tab-1", visible: true });
  report("show " + JSON.stringify(shown));

  const closed2 = await invoke("close", { label: "tab-2" });
  report("closed2 " + JSON.stringify(closed2));
  const gone2 = await invoke("state", { label: "tab-2" });
  report("gone2 " + JSON.stringify(gone2));
  const windows = await win("list");
  report("windows " + windows.labels.length);

  // A window resize needs no page work: the surface re-resolves its insets natively.
  const sized = await win("setSize", { label: "main", width: 740, height: 520 });
  report("resize " + JSON.stringify(sized));
  await wait(400);
  const second = await win("capture", { label: "main" });
  report("capture second " + points(second));
  const shot3 = await invoke("capture", { label: "tab-1" });
  report("shot third " + points(shot3));

  const refused = await invoke("open", { label: "evil", url: "https://not-allowed.test/", insets: header });
  report("refused " + JSON.stringify(refused));

  let capture = "";
  for (let i = 0; i < 60; i++) {
    const state = await invoke("state", { label: "tab-1" });
    if (state && state.title && state.title !== "Remote Title") { capture = state.title; break; }
    await wait(100);
  }
  report("capture-denied " + JSON.stringify(capture));

  await wait(6500);
  report("popups " + JSON.stringify(popupEvents));
  const closed = await invoke("close", { label: "tab-1" });
  report("close " + JSON.stringify(closed));
  report("done");
})();
</script></body></html>`;
}
