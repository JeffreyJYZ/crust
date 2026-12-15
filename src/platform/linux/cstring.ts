/**
 * A NUL-terminated UTF-8 buffer for an `FFIType.cstring` argument.
 * bun:ffi refuses a JavaScript string at that argument, `a JavaScript string is not valid here; return it from a 'cstring'-returning callback, or pass a pointer/TypedArray`, measured on `ubuntu-sandbox` against real `libgtk-3.so.0`, where the throw arrived as `FAIL step 3/6 createWindow`. The trailing NUL is part of the contract: the C side reads a C string, and a buffer without it over-reads.
 */
export function cstring(value: string): Uint8Array {
	// A C string ends at the first NUL. Without this check the rest of the text was dropped while
	// the native call still reported success, so refuse at the encoding boundary.
	if (value.includes("\0")) {
		throw new Error(
			"crust: a Linux string contains an embedded NUL; the C side would truncate it and " +
				"still report success, so the value was refused",
		);
	}
	return Buffer.from(`${value}\0`, "utf8");
}

/**
 * The text a `cstring` argument carried, without its terminator: the inverse of `cstring`, for a
 * fake that has to read back what the FFI layer was handed. A value that is not a byte buffer is an
 * error rather than a stringified surprise, because that is exactly the defect `cstring` exists for.
 */
export function uncstring(value: unknown): string {
	if (!(value instanceof Uint8Array)) throw new Error(`not a byte buffer: ${typeof value}`);
	return new TextDecoder().decode(value).replace(/\0$/, "");
}
