const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".next"]);

export function isSkipDir(name: string): boolean {
	return SKIP_DIRS.has(name);
}

export function escapeReason(rel: string): string | null {
	if (rel === "") return "empty name";
	if (rel.startsWith("/")) return "leading slash";
	if (rel.includes("\\")) return "backslash";
	if (/^[a-zA-Z]:/.test(rel)) return "windows drive prefix";
	const parts = rel.split("/");
	if (parts.includes("..")) return "..";
	if (parts.includes("")) return "empty segment";
	return null;
}

export function isSafeRelPath(rel: string): boolean {
	return escapeReason(rel) === null;
}