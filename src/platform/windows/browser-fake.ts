/**
 * The recording ports the Windows browser adapter's tests share. Kept out of the test file so that file
 * stays under the cap and reads as the assertions rather than as the fixture.
 */
import type { BrowserBounds, BrowserState } from "@/plugins/browser";
import type { WindowsBrowserPorts } from "./browser-ports";

/** One rectangle shared by the adapter suite and the open/cleanup suite. */
export const BOUNDS: BrowserBounds = { x: 10, y: 20, width: 640, height: 400 };

export const STATE: BrowserState = {
	url: "http://127.0.0.1:4321/",
	title: "Remote Title",
	loading: false,
	canGoBack: false,
	canGoForward: false,
};

/** Every native call, recorded in order so the adapter's sequence is the assertion. */
export class FakePorts implements WindowsBrowserPorts {
	calls: string[] = [];
	handle = 1;
	watchRefused = false;
	popupRefused = false;
	/** What the shim returns from a create. 0 is the bug: the app's own webview, not a surface. */
	surfaceHandle: number | undefined;

	shim(): never {
		throw new Error("a fake never hands out a real symbol table");
	}
	owner(label?: string) {
		return label === "missing" ? undefined : { label: label ?? "main", hwnd: 0x200 };
	}
	windowOpen(label: string): boolean {
		return label === "main";
	}
	child(parent: number, bounds: BrowserBounds) {
		this.calls.push(
			`child:${parent.toString(16)}:${bounds.x},${bounds.y},${bounds.width},${bounds.height}`,
		);
		return 0x300;
	}
	move(child: number, bounds: BrowserBounds) {
		this.calls.push(
			`move:${child.toString(16)}:${bounds.x},${bounds.y},${bounds.width},${bounds.height}`,
		);
		return 1;
	}
	insets(
		child: number,
		parent: number,
		insets: { top: number; right: number; bottom: number; left: number },
	) {
		this.calls.push(
			`insets:${child.toString(16)}:${parent.toString(16)}:${insets.top},${insets.right},${insets.bottom},${insets.left}`,
		);
		return 1;
	}
	visible(child: number, visible: boolean) {
		this.calls.push(`visible:${child.toString(16)}:${visible ? 1 : 0}`);
		return 1;
	}
	surface(child: number, url: string) {
		this.calls.push(`surface:${child.toString(16)}:${url}`);
		if (url.includes("refuse")) return -1;
		return this.surfaceHandle ?? this.handle;
	}
	navigate(handle: number, url: string) {
		this.calls.push(`navigate:${handle}:${url}`);
		return !url.includes("refuse");
	}
	webPointer(handle: number) {
		return 0x900 + handle;
	}
	watch(handle: number) {
		this.calls.push(`watch:${handle}`);
		return !this.watchRefused;
	}
	refusePopups(handle: number) {
		this.calls.push(`popups:${handle}`);
		return !this.popupRefused;
	}
	state() {
		return STATE;
	}
	goBack(handle: number) {
		this.calls.push(`go_back:${handle}`);
		return true;
	}
	goForward(handle: number) {
		this.calls.push(`go_forward:${handle}`);
		return true;
	}
	opener(url: string) {
		return {
			status: url.includes("bad") ? 2 : 0,
			reason: "ShellExecuteW refused",
		};
	}
	sink(pointer: number) {
		this.calls.push(`sink:${pointer > 0 ? "set" : "unset"}`);
	}
	popupUrl() {
		return "http://127.0.0.1:4321/popup";
	}
	/** The NavigationStarting URL the sink is deciding; set by a test to drive the native event. */
	navUrlValue = "";
	navUrl() {
		return this.navUrlValue;
	}
	release(child: number) {
		this.calls.push(`release:${child.toString(16)}`);
	}
}
