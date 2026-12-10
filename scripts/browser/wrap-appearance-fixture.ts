/** Build the page HTML for the appearance proof. */
export function pageHtml(reportPort: number, bg: string): string {
	return `<!doctype html><html><head><meta charset="utf-8"><title>appearance</title>
<link rel="stylesheet" href="/extra.css" />
<style>body{background:${bg};margin:0;height:100vh}a{color:#ffffff}</style>
</head><body>
<h1>wrap appearance</h1>
<a id="story" href="/site/item?id=1">comments</a>
<script>
(async function () {
  try { await window.crust.ready; } catch (e) {}
  await new Promise(function (r) { setTimeout(r, 500); });
  var ss = document.styleSheets.length;
  var a = document.getElementById("story");
  var href = a ? a.getAttribute("href") : "";
  var resolved = a ? a.href : "";
  try { await window.crust.invoke("report", { styleSheets: ss, href: href, resolved: resolved }); } catch (e) {}
  try {
    var shot = await window.crust.invoke("window", "capture", { label: "main" });
    var png = String((shot && shot.png) || "");
    var step = 400000;
    for (var at = 0; at < png.length; at += step) {
      await window.crust.invoke("capture", { part: png.slice(at, at + step), done: at + step >= png.length });
    }
  } catch (e) {
    try { await window.crust.invoke("capture", { error: String((e && e.message) || e) }); } catch (ignored) {}
  }
})();
</script>
</body></html>`;
}

/** Build the app config. */
export function configSource(appId: string): string {
	return `import type { CrustConfig } from "crust";

export default {
  app: { id: ${JSON.stringify(appId)}, name: "Wrap appearance e2e", version: "0.1.0" },
  windows: [{ label: "main", url: "/", width: 900, height: 700, title: "Wrap appearance e2e" }],
  browser: { origins: ["self"] },
  testing: { activation: "none" },
  logging: { console: true },
} satisfies CrustConfig;
`;
}

/** Build the app entry. */
export function mainSource(capturePath: string, reportPort: number): string {
	return `import { app } from "crust";

const parts: string[] = [];
app.command("report", async (args) => {
  console.log("  page      report " + JSON.stringify(args || {}));
  return "ok";
});
app.command("capture", async (args) => {
  const problem = String((args && args.error) || "");
  if (problem.length > 0) {
    console.log("  page      capture-error " + problem);
    return "error";
  }
  parts.push(String((args && args.part) || ""));
  if (args && args.done) {
    const bytes = Buffer.from(parts.join(""), "base64");
    await Bun.write(${JSON.stringify(capturePath)}, bytes);
    console.log("  page      capture " + bytes.byteLength);
    parts.length = 0;
  }
  return "ok";
});

Bun.serve({
  hostname: "127.0.0.1",
  port: ${reportPort},
  async fetch(request) {
    if (new URL(request.url).pathname !== "/report") return new Response("not found", { status: 404 });
    const body = await request.text();
    console.log("  page      report " + body);
    return new Response("ok", { headers: { "access-control-allow-origin": "*" } });
  },
});

console.log("  page      pid " + process.pid);
app.on("window-all-closed", () => app.quit());
await app.run();
`;
}