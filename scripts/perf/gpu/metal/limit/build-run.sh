#!/bin/sh
# Build the Metal limit probe and hand every argument to the runner.
# Usage: ./build-run.sh [--rounds 3] [--out scripts/perf/gpu/metal/limit/results.json]
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/build"
swiftc -O -o "$here/build/metal-limit" "$here/main.swift" "$here/ramps.swift" "$here/shaders.swift" "$here/stats.swift"
exec bun "$here/runner.ts" --binary "$here/build/metal-limit" "$@"
