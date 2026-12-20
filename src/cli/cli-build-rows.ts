/**
 * The build-flag contract rows: the stage flags, the AOT escape hatch, and the credentials
 * those stages refuse without. Split from `cli-contract-rows.ts` under the line cap, the same
 * shape as `cli-log-rows.ts`; the runner reads one table either way.
 */
import { bad, type Row } from "./cli-row-shape.ts";

export const BUILD_ROWS: Row[] = [
	...["sign", "notarize", "dmg"].map<Row>((flag) =>
		bad(
			`--${flag} on a non-build command is refused`,
			["init", `--${flag}`],
			[`--${flag} only applies to build`],
		),
	),
	bad(
		"--no-aot on a non-build command is refused",
		["init", "--no-aot"],
		["--no-aot only applies to build"],
	),
	bad(
		"build --notarize without --sign is refused by name",
		["build", "--notarize"],
		["notarize requires --sign", "ad-hoc"],
		{ env: { CRUST_SIGNING_IDENTITY: "" } },
	),
	bad(
		"build --sign with no identity is refused by name",
		["build", "--sign"],
		["sign requires CRUST_SIGNING_IDENTITY", "Developer ID Application: Name (TEAMID)"],
		{ env: { CRUST_SIGNING_IDENTITY: "" } },
	),
	bad(
		"build --sign --notarize with no credential is refused by name",
		["build", "--sign", "--notarize"],
		["notarize requires notarytool credentials", "appleId + password"],
		{
			env: {
				CRUST_SIGNING_IDENTITY: "Developer ID Application: Crust (ABCDE12345)",
				CRUST_NOTARY_PROFILE: "",
				CRUST_NOTARY_APPLE_ID: "",
				CRUST_NOTARY_PASSWORD: "",
				CRUST_NOTARY_TEAM_ID: "",
			},
		},
	),
];
