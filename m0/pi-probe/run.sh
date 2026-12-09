#!/bin/sh
# Runs the M0 Pi scenarios against one Pi build (not afterfold code).
# Usage: PI_CLI=<path to pi's dist/bundle/cli.js> ./run.sh <out-root> [scenario ...]
# Default scenarios: chain fallback reasons reasons-native guard guard-print
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: PI_CLI=... ./run.sh <out-root> [scenario ...]}
shift
[ $# -gt 0 ] || set -- chain fallback reasons reasons-native guard guard-print
: "${PI_CLI:?set PI_CLI to the Pi CLI script: dist/bundle/cli.js, or dist/cli.js before 1.0}"
mkdir -p "$out/version-agent"
echo "Pi version: $(PI_CODING_AGENT_DIR="$out/version-agent" HOME="$out/version-agent" PI_OFFLINE=1 node "$PI_CLI" --version 2>/dev/null)" | tee "$out/pi-version.txt"
for s in "$@"; do
  node "$here/tools/drive.mjs" "$s" "$out/$s"
  node "$here/tools/summarize-run.mjs" "$out/$s" > "$out/$s/timeline.txt"
done
echo "timelines: $out/*/timeline.txt"
