/**
 * What a `crust:power` refusal names, per platform. Split from the plugin so the command surface stays
 * under the line cap; the docstring on each entry is the measured reason it names that API.
 */

/**
 * Each OS reads power from its own API, and only darwin has an adapter in-tree. Sources for the
 * names: `IOPSCopyPowerSourcesInfo` is bound in `src/platform/darwin/shim/power.c`;
 * `RegisterPowerSettingNotification` is a User32.dll export on Microsoft Learn's winuser.h page
 * (Powrprof.dll exports the distinct `PowerSettingRegisterNotification`); `org.freedesktop.UPower`
 * is UPower's D-Bus service per upower.freedesktop.org/docs/UPower.html.
 */
const REQUIRES: Record<string, string> = {
	darwin: "IOPSCopyPowerSourcesInfo",
	win32: "RegisterPowerSettingNotification in User32.dll",
	linux: "UPower on D-Bus (org.freedesktop.UPower)",
};

/** The API a refusal names for `platform`, or the generic phrase a platform with none gets. */
export function powerRequires(platform: string): string {
	return REQUIRES[platform] ?? "a platform power source";
}
