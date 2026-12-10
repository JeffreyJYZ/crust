#!/bin/sh
# Build the bundled probe and hand every argument to the runner. Offscreen modes only unless the owner
# has approved a visible run; the runner refuses --visible without CRUST_SCENE_VISIBLE=1.
# Usage: ./build-run.sh [--frames 300] [--samples 200] [--out scripts/perf/gpu/metal/scene/results.json]
set -e
here=$(cd "$(dirname "$0")" && pwd)
binary=$(sh "$here/build-app.sh" | tail -1)
exec bun "$here/runner.ts" --binary "$binary" "$@"
