// The chrome's controller for one wrapped origin: one title bar over one native surface.
//
// A surface is a native sibling view, not a DOM element, so the page reserves the region and the
// platform draws the embedded origin inside it. Geometry is `insets`: the header's measured height
// at the top, zero elsewhere, re-applied whenever the notice row appears or leaves.
//
// Plain script on purpose: the bridge serves the page with no bundler.

/** The one wrapped page. */
const WRAPPED_URL = "{{url_text}}";
/** The app's own window, named by the template config. */
const WINDOW_LABEL = "main";
/** The one browser surface, under the one window. */
const SURFACE_LABEL = "main";
/** What the bar reads until `app.info` names the app, and when the config names none. */
const DEFAULT_NAME = "crust";

const bar = document.getElementById("bar");
const title = document.getElementById("title");

/** The header height every surface is placed at, and the surface's current URL. */
let headerHeight = 0;
let current = "";

/** One bridge call, with a refusal as a value: a rejected invoke is a message, never a throw. */
async function call(plugin, command, args) {
	try {
		return await window.crust.invoke(plugin, command, args);
	} catch (error) {
		return { ok: false, message: String((error && error.message) || error) };
	}
}

function ok(answer) {
	return answer && answer.ok !== false;
}

/** A refusal's own words, so the page never invents a reason for one. */
function messageOf(answer, fallback) {
	const text = answer && answer.message;
	return typeof text === "string" && text.length > 0 ? text : fallback;
}

/** The four margins every surface carries: the header's height at the top only. */
function insets() {
	return { top: headerHeight, right: 0, bottom: 0, left: 0 };
}

/** The notice row's height in points, zero while it is hidden. */
function noticeHeight() {
	const row = document.getElementById("notice");
	return row.hidden ? 0 : Math.ceil(row.getBoundingClientRect().height);
}

/** The header's height in points: the bar, plus the notice row while it is showing. */
function measure() {
	return Math.ceil(bar.getBoundingClientRect().height) + noticeHeight();
}

/** Measure once, before the surface is created, and answer the geometry it is opened with. */
function place() {
	headerHeight = measure();
	return insets();
}

/** Push a changed height to the live surface. A notice row appearing is a deliberate re-apply. */
async function relayout() {
	const height = measure();
	if (height === headerHeight) return;
	headerHeight = height;
	await call("browser", "update", { label: SURFACE_LABEL, insets: insets() });
}

/** The bar's label: the config's app name, or the default when the app names none. */
async function label() {
	const answer = await call("app", "info");
	const name = ok(answer) && typeof answer.name === "string" ? answer.name.trim() : "";
	title.textContent = name.length > 0 ? name : DEFAULT_NAME;
}

/** Open the wrapped page in the one surface, placed below the measured header. */
async function open() {
	const answer = await call("browser", "open", {
		label: SURFACE_LABEL,
		url: WRAPPED_URL,
		insets: place(),
	});
	if (!ok(answer)) {
		await notice.say(messageOf(answer, "browser.open refused"));
		return;
	}
	current = WRAPPED_URL;
	await readState();
}

/** The surface's address and title: the window title's only source. */
async function readState() {
	const answer = await call("browser", "state", { label: SURFACE_LABEL });
	if (!ok(answer)) return;
	if (typeof answer.url === "string" && answer.url.length > 0) current = answer.url;
	const name = title.textContent || DEFAULT_NAME;
	await call("window", "setTitle", { label: WINDOW_LABEL, title: answer.title || name });
}

/** Reload by navigating to the URL the surface reports; nothing else re-issues a load. */
async function reload() {
	if (current.length === 0) return;
	const answer = await call("browser", "navigate", { label: SURFACE_LABEL, url: current });
	if (!ok(answer)) await notice.say(messageOf(answer, "reload refused"));
	setTimeout(readState, 150);
}

/** Step the surface through its own history; either end is a quiet refusal, not a crash. */
async function go(command) {
	const answer = await call("browser", command, { label: SURFACE_LABEL });
	if (!ok(answer)) await notice.say(messageOf(answer, command + " refused"));
	else setTimeout(readState, 150);
}

/** Close the window, which is the app: the runtime quits when no window is left. */
async function end() {
	const answer = await call("window", "close", { label: WINDOW_LABEL });
	if (!ok(answer)) await notice.say(messageOf(answer, "close refused"));
}

/** The keyboard: the only visible controls are gone, so every action is a shortcut. */
async function keydown(event) {
	if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
	const key = String(event.key || "");
	const back = key === "[" || key === "ArrowLeft";
	const forward = key === "]" || key === "ArrowRight";
	if (back || forward) {
		event.preventDefault();
		await go(back ? "back" : "forward");
		return;
	}
	const chord = key.toLowerCase();
	if (chord !== "r" && chord !== "w") return;
	event.preventDefault();
	if (chord === "r") await reload();
	else await end();
}

/** The notice row, mounted on the nodes the page owns, sharing this controller's bridge helper. */
const notice = window.crustNotice.create({
	call: call,
	ok: ok,
	messageOf: messageOf,
	relayout: relayout,
});

document.addEventListener("keydown", (event) => {
	keydown(event);
});

(async function boot() {
	await window.crust.ready;
	// A refused popup arrives on the event stream. The listener decides what to show; the person
	// decides whether to open it, because remote content can raise this event with any URL.
	window.crust.listen("browser:popup", (event) => {
		const decision = window.crustNotice.decidePopup(event);
		if (decision.show) notice.banner(decision);
	});
	await label();
	await open();
	// A settled page re-reads its title, so the window title follows the page the person is on.
	setInterval(readState, 1500);
})();
