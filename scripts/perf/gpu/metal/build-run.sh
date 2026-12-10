#!/bin/sh
# Build the Metal first-frame probe and hand every argument to the runner.
# Usage: ./build-run.sh [--runs 21] [--out docs/reviews/perf/42-metal-first-frame.json]
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/build"
swiftc -O -o "$here/build/metal-first-frame" "$here/metal-first-frame.swift"
exec bun "$here/runner.ts" --binary "$here/build/metal-first-frame" "$@"
