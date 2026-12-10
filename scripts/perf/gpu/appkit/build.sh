#!/bin/sh
# Build and optionally run the bare AppKit first-frame probe.
#   scripts/perf/gpu/appkit/build.sh          # build only
#   scripts/perf/gpu/appkit/build.sh --run    # build, then run the interleaved round
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/build"
swiftc -O "$here/appkit-first-frame.swift" -o "$here/build/appkit-ff" \
	-framework AppKit -framework QuartzCore
echo "built $here/build/appkit-ff"
if [ "${1:-}" = "--run" ]; then
	exec bun "$here/runner.ts" --rounds 20
fi
