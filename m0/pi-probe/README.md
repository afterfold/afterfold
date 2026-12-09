# Pi compaction probe (M0)

A throwaway Pi extension and test harness that record what Pi actually sends to `session_before_compact` and what Pi does with the result, so the M0 Engine-mode facts rest on real runs. It is not afterfold engine code. Findings: [docs/m0/pi-engine.md](../../docs/m0/pi-engine.md).

The runs use a **local scripted model server** instead of a real provider. Pi itself is real (an unmodified npm install), so its sessions, compaction code, extension loading and tool execution are real; only the model's replies are scripted. No key or sign-in is needed, nothing leaves the machine, and every request Pi sends to "the model" is logged, which is exactly what the model would see.

## What's here

| Path | Purpose |
| --- | --- |
| `extension/probe.ts` | The Pi extension. Logs `session_before_compact` (full `preparation`, `branchEntries`, `reason`, `willRetry`, `signal`, `customInstructions`), `session_compact`, `session_compact_failed`, `session_before_tree`, `session_tree`, `tool_call` and `tool_result` to JSONL. Returns `{ compaction: { summary, firstKeptEntryId, tokensBefore, details } }` with an `AFTERFOLD-PROBE-SUMMARY #n` marker in the summary and an `afc-…` id in `details`. Registers `/probe-nav <entryId> [summarize]` to move within the session tree. |
| `tools/stub-model.mjs` | Local model server speaking the OpenAI Chat Completions streaming API on `127.0.0.1`. Logs every request body. Replies are scripted by directives in the prompt (`RUN:`, `READ:`, `WRITE:`, `OVERFLOW-ONCE:`, `REPORT-TOKENS:`, `WHAT-DO-YOU-SEE`); Pi's own summarization requests get a `PI-NATIVE-SUMMARY #n` reply. Each reply waits `STUB_DELAY_MS` (default 25 ms), so turns take time as they would with a real model; with instant replies, repeated runs took different paths more often (see section 5 of `docs/m0/pi-engine.md`). |
| `tools/drive.mjs` | Runs one scenario: sets up an isolated folder, starts the stub and Pi in RPC mode with the probe, sends the scenario's prompts and commands, and records every RPC record. |
| `tools/summarize-run.mjs` | Prints one timeline per run from the three logs. |
| `fixtures/models.json`, `fixtures/settings.json` | Pi config for the run: the stub provider (16,000-token window) and compaction settings (`reserveTokens` 4,000, `keepRecentTokens` 20, so small sessions can compact). |
| `run.sh` | Runs all scenarios against one Pi build and writes `timeline.txt` for each. |

Requires Node 22.19 or later (the Pi 1.x requirement).

## Probe switches

Environment variables set the defaults. For manual compactions, the `/compact` instructions can override them per compaction, for example `/compact probe:mode=none` or `probe:work=3000 probe:limit=500`.

| Variable | Instruction | Effect |
| --- | --- | --- |
| `PROBE_LOG` | | Where the JSONL goes (default `<cwd>/.afterfold-probe/pi-events.jsonl`). |
| `PROBE_COMPACT` | `probe:mode=` | `custom` (default) returns the custom result; `none` returns nothing; `throw` throws; `cancel` returns `{ cancel: true }`; `bad-first-kept` returns a `firstKeptEntryId` that doesn't exist. |
| `PROBE_WORK_MS` | `probe:work=` | Simulated time to build the custom summary. |
| `PROBE_TIME_LIMIT_MS` | `probe:limit=` | The probe's own hard time limit. When it runs out first, the handler returns nothing. |
| `PROBE_SIGNAL` | `probe:signal=` | `honor` (default) stops working and returns nothing when `signal` aborts; `ignore` keeps working. |
| `PROBE_GUARD=1` | | `tool_call` blocks bash commands containing `PROBE_BLOCK`, rewrites `PROBE_MUTATE`, asks the user for `PROBE_ASK` (refuses when there is no UI), and `tool_result` appends a reminder for `PROBE_WARN`. |
| `PROBE_TREE_SUMMARY=1` | | `session_before_tree` returns a custom branch summary when the user asked for one. |
| `PROBE_BASH_ALLOW` | | Comma-separated command prefixes. Bash commands that start with none of them are refused, like a permission denial. Used by `bench/retention/baseline` to give Pi the same command allow-list as the Claude Code runs. |

## Running

Install Pi into a throwaway folder, never globally, and point `PI_CLI` at its CLI script:

```bash
mkdir -p /tmp/pi-m0/install && cd /tmp/pi-m0/install
echo '{"private":true}' > package.json
npm install --ignore-scripts @earendil-works/pi-coding-agent@1.8.0
npm audit signatures
```

```bash
PI_CLI=/tmp/pi-m0/install/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js \
  m0/pi-probe/run.sh /tmp/pi-m0/runs
```

Before Pi 1.0 the CLI script is `dist/cli.js`. One scenario: `run.sh <out> fallback`. Scenarios:

| Scenario | M0 question |
| --- | --- |
| `chain` | Custom result used; what the model sees; repeated compactions and `previousSummary`; two in-file branches (`/probe-nav`), an RPC `fork` into a new session file, and a restart that continues the forked session. |
| `fallback` | Ten manual compactions in one session: custom, returned nothing, custom after a Pi summary, handler threw, own time limit hit, slow handler with no limit, abort with the signal honored, abort with the signal ignored, `cancel`, invalid `firstKeptEntryId`. |
| `reasons` | `threshold` at the end of a turn and mid-task, `overflow` from a provider error (with retry) and from reported usage above the window (no retry). |
| `reasons-native` | `threshold` and `overflow` with the handler returning nothing, so Pi's own compaction runs on the automatic paths. |
| `guard` | `tool_call` block, rewrite, ask (approved and declined), warn, and a user `bash` command sent over RPC. |
| `guard-print` | `ask` in print mode (`-p`), where there is no UI. |

Each run folder holds `rpc.jsonl` (every RPC record in and out), `pi-events.jsonl` (the probe's log), `stub-requests.jsonl` (every model request), `timeline.txt`, and Pi's session files under `agent/sessions/`.

**Isolation.** Every Pi process gets `PI_CODING_AGENT_DIR` and `HOME` inside the run folder, `PI_OFFLINE=1`, and only `PATH` and `TMPDIR` from the parent environment, so no provider key from the shell is visible to it and `~/.pi` is never read or written. Keep run folders out of the repository; they contain local paths and full request bodies.

To run against a real model instead, put a provider in the run's `agent/models.json` or sign in with `pi auth` inside the isolated `PI_CODING_AGENT_DIR`; the probe itself is provider-agnostic. The stub's directives then do nothing, so use the probe log and `/compact` only.
