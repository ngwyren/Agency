#!/bin/sh
# Rebuild vendor/three-r188dev-webgpu.min.js from a three.js checkout, with the app's patches.
#
#   git clone https://github.com/mrdoob/three.js && git -C three.js checkout 92d35b8
#   sh app/vendor/build/build.sh three.js
#
# Applies vendor/patches/*.patch to the checkout (skipped when already applied), bundles entry.js with esbuild
# (one minified IIFE that sets window.THREE) and puts header.txt, the licence line, on top.
set -e
[ -d "$1/src" ] || { echo "usage: sh build.sh <three.js checkout>"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd); D=$(cd "$1" && pwd); OUT="$HERE/../three-r188dev-webgpu.min.js"
for p in "$HERE"/../patches/*.patch; do
  if patch -d "$D" -p1 -R --dry-run -s < "$p" >/dev/null 2>&1; then echo "already applied: $(basename "$p")"
  else patch -d "$D" -p1 -s < "$p"; echo "applied: $(basename "$p")"; fi
done
npx --yes esbuild@0.25.12 "$HERE/entry.js" --bundle --format=iife --minify --legal-comments=none \
  --alias:three/webgpu="$D/src/Three.WebGPU.js" --alias:three/tsl="$D/src/Three.TSL.js" \
  --alias:three/addons="$D/examples/jsm" --alias:three="$D/src/Three.js" --outfile="$HERE/out.js" --log-level=warning
{ cat "$HERE/header.txt"; echo; cat "$HERE/out.js"; } > "$OUT" && rm "$HERE/out.js"
echo "wrote $OUT ($(wc -c < "$OUT") bytes)"
