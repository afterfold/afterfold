#!/bin/sh
# run.sh <claude-binary> [claude args...]
#
# Runs one Claude Code binary in a throwaway scratch project with:
#   - a clean, terminal-like environment (no variables from the shell that called it),
#   - an isolated CLAUDE_CONFIG_DIR, so ~/.claude and its settings are never read or changed,
#   - the auto-updater off (an interactive run otherwise installs a newer version),
#   - this probe loaded with --plugin-dir (plus fixtures/other-plugin when OTHER_PLUGIN=1).
#
# Required: PROBE_SCRATCH, a folder holding project/ (the scratch project) and
# claude-config/ (the isolated config). Sign in once with:
#   CLAUDE_CONFIG_DIR="$PROBE_SCRATCH/claude-config" claude auth login
# Optional: PROBE_PROJECT_DIR runs in another project folder instead of $PROBE_SCRATCH/project
# (bench/retention/baseline uses one fresh project per run).
#
# Passed through: every PROBE_* variable (see hooks/probe.sh), CLAUDE_CODE_AUTO_COMPACT_WINDOW,
# CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, and TAP_URL, which becomes ANTHROPIC_BASE_URL (point it at
# tools/api-tap.py to record request bodies).
set -eu
: "${PROBE_SCRATCH:?set PROBE_SCRATCH to the scratch folder}"
here=$(cd "$(dirname "$0")" && pwd)
bin="$1"; shift
cd "${PROBE_PROJECT_DIR:-$PROBE_SCRATCH/project}"
if [ "${OTHER_PLUGIN-}" = 1 ]; then set -- --plugin-dir "$here/fixtures/other-plugin" "$@"; fi
set -- "$bin" --plugin-dir "$here" "$@"
for name in $(env | sed -n 's/^\(PROBE_[A-Z_]*\)=.*/\1/p'); do
  eval "val=\${$name}"
  set -- "$name=$val" "$@"
done
if [ -n "${TAP_URL-}" ]; then set -- "ANTHROPIC_BASE_URL=$TAP_URL" "$@"; fi
# Auto-compaction knobs, used to trigger auto-compaction cheaply in a small session:
# CLAUDE_CODE_AUTO_COMPACT_WINDOW (tokens, minimum 100000) and the undocumented
# CLAUDE_AUTOCOMPACT_PCT_OVERRIDE.
for name in CLAUDE_CODE_AUTO_COMPACT_WINDOW CLAUDE_AUTOCOMPACT_PCT_OVERRIDE; do
  eval "val=\${$name-}"
  if [ -n "$val" ]; then set -- "$name=$val" "$@"; fi
done
exec env -i HOME="$HOME" USER="${USER-}" LOGNAME="${LOGNAME-}" \
  PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" SHELL=/bin/sh TERM=xterm-256color \
  LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" CLAUDE_CONFIG_DIR="$PROBE_SCRATCH/claude-config" \
  DISABLE_AUTOUPDATER=1 "$@" </dev/null
