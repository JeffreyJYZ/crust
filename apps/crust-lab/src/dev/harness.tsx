/**
 * Dev-only controls the driven test reaches through real DOM events.
 * The shipped testing surface has no eval verb, so a page function is called
 * by clicking a button here; production never renders this and never defines
 * the seam.
 */
export function DevHarness({ onRun }: { onRun: (path: string) => void }) {
	if (!import.meta.env.DEV) return null;
	const pathOf = (): string => {
		const input = document.getElementById("__crustLabPath") as HTMLInputElement | null;
		return input?.value ?? "";
	};
	return (
		<div
			id="__crust-lab-harness"
			style={{ position: "fixed", left: 4, top: 4, zIndex: 0, opacity: 0.01 }}
		>
			<input id="__crustLabPath" aria-label="fixture path" />
			<button
				id="__crustLabDrag"
				type="button"
				onClick={() => {
					document
						.getElementById("drop-zone")
						?.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true }));
				}}
			>
				drag
			</button>
			<button id="__crustLabRun" type="button" onClick={() => onRun(pathOf())}>
				run
			</button>
		</div>
	);
}
