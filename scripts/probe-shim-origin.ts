#!/usr/bin/env bun
/**
 * Print the shim route this process actually took, as one JSON line. No window,
 * no activation: importing the platform and loading the shim never create a view.
 * Run from the repo root; a file in dist/native changes the answer.
 */
import { shim } from "../src/platform/darwin/index.ts";
import { shimOrigin } from "../src/platform/darwin/shim-loader.ts";

const library = shim();
const symbols = Object.keys(library.symbols).length;
const route = shimOrigin();

const line =
	route.kind === "compiled"
		? { origin: route.kind, durationMs: route.durationMs, symbols }
		: {
				origin: route.kind,
				path: route.path,
				bytes: route.bytes,
				durationMs: route.durationMs,
				symbols,
			};

console.log(JSON.stringify(line));
