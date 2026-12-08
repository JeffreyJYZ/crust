/**
 * The preview panel's process-wide state, split from its native unit so the pump and a window
 * close can ask "is any panel up" without loading QuickLookUI. `preview-lifetime.ts` owns the
 * transitions, `preview.ts` shows and hides, and this module holds only the two facts both read:
 * whether a panel was ever shown, and which window one may float over.
 */

/** Whether any panel has been shown in this process, the pump's poll must cost nothing otherwise. */
let previewShown = false;

/** The live `NSWindow *` a panel would float over, chosen by the caller's label; 0 means none. */
let ownerResolver: (label?: string) => number = () => 0;

/** Called when a `show` succeeded, so the poll and both teardowns arm themselves. */
export function markPreviewShown(): void {
	previewShown = true;
}

/** Read by the adapter so a `hide` keeps the flag in step. */
export function previewIsShown(): boolean {
	return previewShown;
}

/** A quit or a hide through the adapter: the panel is gone, so the poll can stop loading it. */
export function clearPreviewShown(): void {
	previewShown = false;
}

/** The pump's cheap gate: false means the native half is never even required. */
export function previewPending(): boolean {
	return previewShown;
}

/** Registered by the platform at construction; only it owns the window registry. */
export function setPreviewOwnerResolver(resolver: (label?: string) => number): void {
	ownerResolver = resolver;
}

/** The owner window for a label, or 0 when neither exists. */
export function previewOwner(label?: string): number {
	return ownerResolver(label);
}
