/**
 * A PNG's pixel size from its IHDR chunk, or undefined when the bytes are not a PNG.
 *
 * This is the same read `packaging/icon.ts` does, and it matters here because
 * `pngToIcns` refuses a source below 1024x1024: writing `app.icon` for a 32px favicon
 * would produce a scaffold that fails `crust build` until the author edits the config,
 * which is exactly the hand edit `crust wrap` exists to avoid.
 *
 * Kept apart from `wrap-page.ts` so that file stays under the 200-line cap.
 */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
	const signature = [137, 80, 78, 71, 13, 10, 26, 10];
	if (bytes.byteLength < 24) return undefined;
	if (signature.some((byte, index) => bytes[index] !== byte)) return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
}
