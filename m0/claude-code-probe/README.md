# Claude Code hook probe (M0)

A throwaway Claude Code plugin that records what Claude Code actually sends to hooks, so the M0 hook facts rest on real runs. It is not afterfold engine code. Findings: [docs/m0/claude-code-hooks.md](../../docs/m0/claude-code-hooks.md).

## What's here

| Path | Purpose |
| --- | --- |
| `.claude-plugin/plugin.json` | Plugin manifest (`afterfold-m0-probe`). |
| `hooks/hooks.json` | Registers `probe.sh` for SessionStart (matcher `compact`, and separately `startup\|resume\|clear\|fork`), PreCompact, PostCompact, PreToolUse, PostToolUse, Stop and SessionEnd. |
| `hooks/probe.sh` | Appends one JSON line per hook call to `hooks.jsonl`: start and end timestamps, event, pid, a few env values, the *names* of `CLAUDE*`/`ANTHROPIC*`/`AFTERFOLD*` env vars (never their values), the full stdin payload, and what the hook printed. Prints nothing unless a `PROBE_*` variable asks it to. |
| `fixtures/other-plugin/` | Stand-in for a second plugin (for example a memory plugin) that injects its own context through PostToolUse and SessionStart:compact. |
| `tools/api-tap.py` | Local logging reverse proxy. With `ANTHROPIC_BASE_URL` pointed at it, it records each request's JSON body (never headers) and forwards it unchanged to `api.anthropic.com`. Used to see the exact compaction prompt and how hook context reaches the model. |
| `run.sh` | Runs a Claude Code binary in the scratch project with a clean env, an isolated `CLAUDE_CONFIG_DIR`, the auto-updater off, and this plugin loaded via `--plugin-dir`. |

Requires `sh`, `jq` and `perl` (all present on macOS), and `python3` for the API tap.

## Probe switches

| Variable | Effect |
| --- | --- |
| `PROBE_LOG_DIR` | Where `hooks.jsonl` goes (default `$CLAUDE_PROJECT_DIR/.afterfold-probe`). |
| `PROBE_PRECOMPACT_TEXT` | PreCompact prints this on stdout. |
| `PROBE_SESSIONSTART_CONTEXT` | SessionStart with `source: compact` returns it as `additionalContext`. |
| `PROBE_POSTTOOL_CONTEXT` | PostToolUse returns it as `additionalContext`, numbered `#1`, `#2`, ... |
| `PROBE_POSTTOOL_PAD_TO=<n>` | Pads that context to exactly `n` characters (ending in `LONGCTX-END`), to test the 10,000-character limit. |
| `PROBE_PRETOOL=1` | PreToolUse returns `deny`/`allow`/`ask`/`defer` when the tool input contains `PROBE_DENY`/`PROBE_ALLOW`/`PROBE_ASK`/`PROBE_DEFER`, each with a reason (`REASON-*`) and `additionalContext` (`PRECTX-*`). Other calls get context only (`PRECTX-NONE`). |
| `PROBE_STOP_SPAWN=1` | Stop starts a detached `AFTERFOLD_CHILD=1 $PROBE_CLAUDE_BIN -p ... --model ${PROBE_CHILD_MODEL:-haiku} --output-format json --plugin-dir <probe>` and returns at once. Add-ons: `PROBE_CHILD_LEAN=1` (`--tools "" --strict-mcp-config --json-schema <schema>`), `PROBE_CHILD_NO_PERSIST=1` (`--no-session-persistence`), `PROBE_CHILD_SYSTEM_PROMPT=1` (a one-line `--system-prompt`), `PROBE_CHILD_SCRUB_ENV=1` (clear the parent's `CLAUDECODE`/`CLAUDE_CODE_*`/... variables, keeping `CLAUDE_CONFIG_DIR`). |

With `AFTERFOLD_CHILD=1` set, the hook still logs (that is how M0 checks the child saw the flag) but prints and spawns nothing, like the recursion guard in spec section 26.4.

## Running the experiments

Never load the probe globally. Everything runs in a scratch folder with its own config:

```bash
export PROBE_SCRATCH=/tmp/afterfold-m0
mkdir -p "$PROBE_SCRATCH/project" "$PROBE_SCRATCH/claude-config"
printf 'alpha\nbeta\n' > "$PROBE_SCRATCH/project/notes.txt"
CLAUDE_CONFIG_DIR="$PROBE_SCRATCH/claude-config" claude auth login   # once, in a terminal
python3 -I tools/api-tap.py 18431 "$PROBE_SCRATCH/api-tap.jsonl" &       # optional
export TAP_URL=http://127.0.0.1:18431
B=$(command -v claude)   # or any other Claude Code binary to compare
```

1. Compaction (questions 1 to 3): seed a session, then compact it headlessly. `/compact` works with `-p` on 2.1.91 and later.

   ```bash
   ID=$(uuidgen | tr A-Z a-z)
   ./run.sh "$B" -p 'Remember: the deploy codeword is HARBOR-42. Read notes.txt, run `echo seed-done`, then reply in one sentence.' \
     --model haiku --session-id "$ID" --allowedTools 'Bash(echo:*)' Read --output-format json
   PROBE_PRECOMPACT_TEXT='include a section titled AFTERFOLD-PROBE-SECTION that lists the codeword HOOK-INSTR-17.' \
   PROBE_SESSIONSTART_CONTEXT='afterfold-probe phase-1 payload PHASE1CTX' OTHER_PLUGIN=1 \
     ./run.sh "$B" -p '/compact Also mention MANUAL-INSTR-9 in the summary.' --resume "$ID" --model haiku --output-format json
   ```

   Then compare the timestamps of `SessionStart` (`source: compact`) and `PostCompact` in `hooks.jsonl`, read `compact_summary`, and find `Additional Instructions:` in the compaction request in `api-tap.jsonl`. To follow up in the same process (needed on 2.1.91, which doesn't save hook context to the transcript), send `/compact` and a question as two lines with `--input-format stream-json --output-format stream-json --verbose`.

2. PostToolUse mid-task (question 4): `PROBE_POSTTOOL_CONTEXT='afterfold-probe phase-2 payload PHASE2CTX' OTHER_PLUGIN=1 ./run.sh "$B" -p '<run echo step-one, then echo step-two, one at a time>' --model haiku --allowedTools 'Bash(echo:*)'`. Check the second request in `api-tap.jsonl` and the session transcript for `hook_additional_context` records.

3. Stop and a headless child (question 5): `PROBE_STOP_SPAWN=1 PROBE_CHILD_LEAN=1 PROBE_CLAUDE_BIN="$B" ./run.sh "$B" -p 'Reply with just OK.' --model haiku --output-format json`. The child's result lands in `child-<time>.json`, and its hooks log with `"AFTERFOLD_CHILD":"1"`.

4. PreToolUse (question 6): `PROBE_PRETOOL=1 ./run.sh "$B" -p '<run: echo PROBE_DENY one; touch probe-allow.PROBE_ALLOW.txt; echo PROBE_ASK three; touch control-no-hook.txt; echo plain five, one at a time>' --model haiku --allowedTools 'Bash(echo:*)' --output-format json`. Check `permission_denials`, which files exist, and the tool results in `api-tap.jsonl`.

5. Auto-compaction: put a large file in the project (about 80 KB of numbered lines is enough), then run `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000 ./run.sh "$B" -p 'Read big.txt (the whole file). Then run `echo after-read`. Then reply DONE.' ...` with the compaction switches from step 1. 100,000 is the smallest window Claude Code accepts. Add `--debug-file <path>` to see Claude Code's own `autocompact:` decisions.

An interactive run (needed for the TUI data point) can be driven with `expect`. Pre-set `hasCompletedOnboarding` and the project's `hasTrustDialogAccepted` in `$PROBE_SCRATCH/claude-config/.claude.json`, and keep `DISABLE_AUTOUPDATER=1` set: an interactive run without it installs a newer Claude Code under `~/.local`.

Record each run's Claude Code version from the `version` field in its transcript, not from the binary path: the desktop app updates its bundled binary in place.

The logs contain local paths and, in `api-tap.jsonl`, the full request bodies (system prompt, account context). Keep them out of the repository; the findings doc quotes trimmed excerpts.
