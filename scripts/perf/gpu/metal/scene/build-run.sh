#!/bin/sh
# Build the Metal scene probe and hand every argument to the runner.
# Usage: ./build-run.sh [--frames 600] [--out scripts/perf/gpu/metal/scene/results.json]
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/build"
swiftc -O -o "$here/build/metal-scene" \
	"$here/main.swift" "$here/scene.swift" "$here/encode.swift" "$here/shaders.swift" \
	"$here/stats.swift" "$here/paced.swift"
exec bun "$here/runner.ts" --binary "$here/build/metal-scene" "$@"
