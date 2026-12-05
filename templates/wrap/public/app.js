// The chrome's controller for one wrapped origin: a tab strip over native surfaces.
//
// A surface is a native sibling view, not a DOM element, so the page reserves the region and the
// platform draws the embedded origin inside it. Geometry is `insets` — the header's measured height
// at the top, zero elsewhere — which the platform re-resolves on a window resize.
//
// One tab is one surface at one label: switching hides one and shows another (`browser.update`), so
// scroll position, form state and history survive. A closed tab is closed for good.

const WRAPPED_URL = "{{url_text}}";
/** The app's own window; the template config names it `main`. */
const WINDOW_LABEL = "main";
/** The page's no-DOM helper: tab model, keyboard intent, popup decision. */
const page = window.crustTabs;

const tabs = page.create();
let headerHeight = 0;
/** A newer state read supersedes an older one, so a stale reply cannot paint the chrome. */
let readToken = 0;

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

function insets() {
	return page.insetsFor(headerHeight);
}

/**
 * Read the header's height in the order the page paints it — after the strip shows the tab the
 * surface belongs to, never from the height of the strip before that row existed. The header a
 * person sees when the surface appears is the one it must be placed at.
 */
function place() {
	headerHeight = view.measure();
	return insets();
}

/** Open the wrapped origin in a new tab, place it below the chrome, and read its title. */
async function openTab(url) {
	const from = tabs.active();
	const tab = tabs.open({ url: url || WRAPPED_URL });
	// Draw the strip first: the new row is part of the header, so measuring before it exists
	// would place the surface tens of points too high until an observer caught up.
	view.render();
	const answer = await call("browser", "open", {
		label: tab.label,
		url: tab.url,
		insets: place(),
	});
	if (!ok(answer)) {
		tabs.close(tab.label);
		view.render();
		view.say(page.messageOf(answer, "browser.open refused"));
		return;
	}
	// The model activated the new tab on `open`; the surface it replaced must not stay on top.
	if (from && from !== tab.label) {
		await call("browser", "update", { label: from, visible: false });
	}
	view.render();
	await readState();
}

/** Show one tab and hide the outgoing one. Nothing is rebuilt, so nothing reloads. */
async function showTab(label) {
	const moved = tabs.activate(label);
	if (!moved.ok || moved.from === moved.to) return;
	// The address row now shows another tab, so a refusal about the old one is no longer true.
	view.clean();
	if (moved.from) await call("browser", "update", { label: moved.from, visible: false });
	await call("browser", "update", { label: moved.to, visible: true });
	view.render();
	await readState();
}

/** Close one tab's surface, then activate its neighbour; the last close leaves no surface. */
async function closeTab(label) {
	if (!tabs.has(label)) return;
	const wasActive = tabs.active() === label;
	const answer = await call("browser", "close", { label: label });
	const after = tabs.close(label);
	// The refusal was about the row's subject, and the strip just changed it: forget it here so
	// no path inherits a red border, or a sentence, for a tab that is no longer the row's page.
	view.clean();
	view.render();
	if (wasActive && after.active) {
		await call("browser", "update", { label: after.active, visible: true });
		await readState();
	} else if (!after.active) {
		view.empty();
		view.say("no tab open");
	}
	if (!ok(answer)) view.say(page.messageOf(answer, "close refused"));
}

/** The active surface's address, title and history flags: the title bar's only source. */
async function readState() {
	const label = tabs.active();
	if (!label) return;
	const token = ++readToken;
	const answer = await call("browser", "state", { label: label });
	// The tab may have been closed or switched away while the read was in flight.
	if (token !== readToken || !tabs.has(label) || tabs.active() !== label) return;
	if (!ok(answer)) {
		view.say(page.messageOf(answer, "no surface"));
		return;
	}
	tabs.setState(label, { url: answer.url, title: answer.title });
	view.state(answer);
	view.render();
	call("window", "setTitle", { label: WINDOW_LABEL, title: answer.title || "Untitled" });
}

/** Navigate the active surface. A refusal is named in the address row and changes no tab URL. */
async function navigateActive(text) {
	const target = String(text || "").trim();
	if (target.length === 0) return;
	const label = tabs.active();
	if (!label) {
		await openTab(target);
		return;
	}
	const answer = await call("browser", "navigate", { label: label, url: target });
	if (!ok(answer)) {
		view.refused(page.messageOf(answer, "navigate refused"));
		return;
	}
	view.clean();
	view.say("loading…");
	setTimeout(readState, 150);
}

/**
 * Push the header's height to every live surface. `force` re-applies it even when the number did
 * not change, which is what the banner needs: a row appearing or leaving is a deterministic
 * height change, not something to wait for an observer to notice.
 */
function layout(force) {
	const height = view.measure();
	if (!force && height === headerHeight) return;
	headerHeight = height;
	for (const tab of tabs.list()) {
		call("browser", "update", { label: tab.label, insets: insets() });
	}
}

function reload() {
	const label = tabs.active();
	const tab = label ? tabs.get(label) : undefined;
	if (tab) navigateActive(tab.url || WRAPPED_URL);
}

async function goHistory(command, refused) {
	const label = tabs.active();
	if (!label) return;
	const answer = await call("browser", command, { label: label });
	if (!answer.ok) { view.say(page.messageOf(answer, refused)); return; }
	setTimeout(readState, 150);
}
const goBack = () => goHistory("back", "back refused");
const goForward = () => goHistory("forward", "forward refused");
const view = window.crustChrome.mount(tabs, {
	newTab: () => { openTab(); },
	closeTab: (label) => { closeTab(label); },
	selectTab: (label) => { showTab(label); },
	navigate: (text) => { navigateActive(text); },
	reload: reload,
	back: goBack,
	forward: goForward,
	layout: () => { layout(false); },
	// The banner is a chrome row of its own, so its show or hide re-applies insets right now.
	relayout: () => { layout(true); },
	openExternal: (url) => call("opener", "openUrl", { url: url }),
});

(async function boot() {
	await window.crust.ready;
	// A refused popup arrives on the event stream. The listener decides what to show; the person
	// decides whether to open it, because remote content can raise this event with any URL.
	window.crust.listen("browser:popup", (event) => {
		const decision = page.decidePopup(event);
		if (decision.show) view.banner(decision);
	});
	await openTab(WRAPPED_URL);
	setInterval(readState, 1500);
})();
