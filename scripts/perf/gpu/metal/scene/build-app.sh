#!/bin/sh
# Build the scene probe as a minimal .app bundle. A bare binary is a non-bundled process, so WindowServer
# never composites its window and any "visible" number is fake; the bundle is what lets it present.
# The executable is launched directly, never through `open`, so LaunchServices and Gatekeeper are out of
# the path. Prints the executable path on the last line.
set -e
here=$(cd "$(dirname "$0")" && pwd)
app="$here/build/MetalScene.app"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$here/Info.plist" "$app/Contents/Info.plist"

swiftc -O -o "$app/Contents/MacOS/MetalScene" \
	"$here/main.swift" "$here/scene.swift" "$here/encode.swift" "$here/shaders.swift" \
	"$here/stats.swift" "$here/display.swift" "$here/visible.swift" "$here/front.swift"

# Ad-hoc signing: an arm64 executable must carry a valid signature to run, and signing the bundle makes
# the identity explicit. No Developer ID, no notarisation, and nothing here is quarantined.
codesign --force --sign - "$app/Contents/MacOS/MetalScene" >/dev/null 2>&1 || true
codesign --force --sign - "$app" >/dev/null 2>&1 || true

echo "$app/Contents/MacOS/MetalScene"
