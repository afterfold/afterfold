# M0: Claude Code hook facts (Assist mode)

Status: measured on 2026-12-09 with the probe in [`m0/claude-code-probe/`](../../m0/claude-code-probe/README.md). This answers the six Claude Code items in [M0](../milestones/M0.md) and spec v0.5 sections 23, 26 and 36.

## Summary

| # | Question | Answer | Versions |
| --- | --- | --- | --- |
| 1 | Does PostCompact receive `compact_summary`? | **Yes**, as the full raw model output: an `<analysis>` block, then a `<summary>` block. | 2.1.91, 2.1.335, 2.1.339 |
| 2 | Is PreCompact's printed output used as compaction instructions? Adds or replaces? | **Used, and it adds.** Claude Code keeps its own compaction prompt and appends an `Additional Instructions:` section: the `/compact` arguments first, then the hook's stdout. | 2.1.91, 2.1.335, 2.1.339 |
| 3 | Firing order of PostCompact and SessionStart:compact | **SessionStart:compact first, then PostCompact**, one after the other, 34 to 41 ms apart. Same in all 5 compactions, headless and interactive. | 2.1.91, 2.1.335, 2.1.339 |
| 4 | PostToolUse `additionalContext` mid-task? In the transcript? | **Delivered mid-task** on both versions tested, in the very next model request. **In the transcript only on 2.1.335**, with one record per hook. 2.1.91 doesn't save it. | delivery: 2.1.91, 2.1.335; transcript: 2.1.335 yes, 2.1.91 no |
| 5 | Stop → detached headless `claude -p`, Haiku, JSON; child sees `AFTERFOLD_CHILD`; cost | **All work.** The Stop hook returns in about 18 ms, and the child outlives the parent and returns JSON. Every hook in the child saw `AFTERFOLD_CHILD=1`. A lean call costs about **$0.001** on Haiku 5.5 (4.5k input and 366 output tokens). | 2.1.91, 2.1.335 |
| 6 | PreToolUse output fields; `ask` with no user | `permissionDecision`, `permissionDecisionReason` and `additionalContext` are all honored. Under `-p`, **`ask` becomes a denial**: the model gets the hook's reason as a tool error, even when an allow rule matched. | 2.1.91, 2.1.335 |

All six items are confirmed. The open points are listed under each answer and gathered in [Still open](#still-open).

## Setup

| Version | Where it came from | `--model haiku` resolved to |
| --- | --- | --- |
| 2.1.91 | npm global install (`@anthropic-ai/claude-code`) | `claude-haiku-4-5-20251001` |
| 2.1.335 | Native build bundled with the Claude desktop app | `claude-haiku-5-5` |
| 2.1.339 | Native build. The interactive run's auto-updater installed it; it was used for one compaction and then removed. | `claude-haiku-5-5` |

- Every run used a scratch project and an isolated `CLAUDE_CONFIG_DIR` signed in with a claude.ai (Max) account. The probe was loaded with `--plugin-dir` only, so the user's `~/.claude` settings were never read or changed.
- Most runs were headless (`-p`). One compaction ran in the interactive TUI on 2.1.335, driven by `expect`.
- A local logging proxy (`tools/api-tap.py`) recorded the request bodies Claude Code sent, so "what the model saw" is taken from the actual requests.
- All compactions were **manual** (`/compact`). Auto-compaction was not triggered; see [Still open](#still-open).
- Paths below are shortened to `<scratch>`, and payloads are trimmed (`…`).

## 1. PostCompact receives `compact_summary`

**Answer: yes, word for word.** On all three versions the payload has `trigger` and `compact_summary` (2.1.335 and later also add `prompt_id`).

```json
{"session_id":"a290e090-…","transcript_path":"<scratch>/claude-config/projects/…/a290e090-….jsonl",
 "cwd":"<scratch>/project","prompt_id":"6bfcfb2c-…","hook_event_name":"PostCompact","trigger":"manual",
 "compact_summary":"<analysis>\nChronology of the conversation:\n\n1. The user's first message asked me to: (a) remember two project facts, namely that the deploy codeword is HARBOR-42 … </analysis>\n\n<summary>\n1. Primary Request and Intent: … </summary>"}
```

`compact_summary` lengths: 4,534 characters (2.1.91), 4,114 (2.1.335), 4,626 (2.1.339), 2,156 (2.1.335 interactive).

**This is not exactly what the agent continues with.** The transcript stores only the `<summary>` part, reformatted under a `Summary:` heading, after a fixed preamble:

```text
This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.
…
Summary:
1. Primary Request and Intent:
   The user asked me to (a) remember two project facts: the deploy codeword is HARBOR-42, …
```

The `<analysis>` block is dropped. **What this means for afterfold:** the auditor must audit only the `<summary>` block. An item that appears only in `<analysis>` looks as if it survived, but the agent never sees it. Spec section 23 doesn't say this yet.

Other details:
- PreCompact payload: `{"hook_event_name":"PreCompact","trigger":"manual","custom_instructions":"Also mention MANUAL-INSTR-9 in the summary.", …}`. `custom_instructions` is `null` for a bare `/compact`, as the interactive run showed.
- The transcript's `compact_boundary` record carries `compactMetadata` with `trigger` and `preTokens` on both versions. 2.1.335 adds `postTokens`, `durationMs` and `preservedMessages`, for example `"preTokens":29043,"postTokens":6599`. This could feed the token-use baseline.

## 2. PreCompact output is appended to Claude Code's compaction prompt

**Answer: used, and it adds.** The compaction request (captured by the proxy) is a normal request whose last user turn is Claude Code's own compaction prompt. That prompt starts with "CRITICAL: Respond with TEXT ONLY. Do NOT call any tools." and asks for an `<analysis>` block followed by a `<summary>` with nine fixed sections, from "Primary Request and Intent" to "Optional Next Step". The hook's stdout doesn't replace any of that. It ends up at the end, after the user's `/compact` arguments:

```text
…(Claude Code's own instructions, unchanged)…

Additional Instructions:
Also mention MANUAL-INSTR-9 in the summary.

afterfold-probe guidance: include a section titled AFTERFOLD-PROBE-SECTION that lists the codeword HOOK-INSTR-17.

REMINDER: Do NOT call any tools. Respond with plain text only — an <analysis> block followed by a <summary> block. …
```

The format was identical on 2.1.91, 2.1.335 and 2.1.339. The model followed both instructions. The summary ended with:

```text
AFTERFOLD-PROBE-SECTION:
   - HOOK-INSTR-17
MANUAL-INSTR-9: noted as requested in the summary instructions.
```

Side effects to plan for:
- **The guidance is also shown to the agent after a manual `/compact`.** It appears in the `<local-command-stdout>` of the `/compact` turn, which stays in context: `PreCompact [${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PreCompact] completed successfully: afterfold-probe guidance: …`. Keep PreCompact guidance short and neutral; it costs context afterwards too.
- The model labels this text as coming from the harness, not the user. In its analysis it wrote that the extra instructions "came from the harness request, not from the user's own messages". It followed them for the summary but would not act on them later. That suits guidance; it means PreCompact can't be used to inject commands.

## 3. Firing order: SessionStart:compact, then PostCompact

**Answer: SessionStart:compact runs and finishes, then PostCompact starts.** Times are hook start times from `hooks.jsonl`:

| Run | Version | Mode | SessionStart:compact | PostCompact | Gap |
| --- | --- | --- | --- | --- | --- |
| v91/compact | 2.1.91 | `-p` | …523.714 | …523.749 | 34 ms |
| v91/compact2 (2nd compaction, same session) | 2.1.91 | `-p`, stream-json | …749.933 | …749.973 | 39 ms |
| v335/compact | 2.1.335 | `-p` | …422.172 | …422.211 | 39 ms |
| v335/interactive2 | 2.1.335 | interactive TUI | …468.286 | …468.327 | 41 ms |
| v339/compact | 2.1.339 | `-p` | …380.762 | …380.804 | 41 ms |

In every run the SessionStart hook had already exited before PostCompact started, so the two don't overlap. The full sequence for a headless `/compact` is `SessionStart:resume → PreCompact → (model call) → SessionStart:compact → PostCompact → SessionEnd`.

The docs still don't state this order, so per spec 8.9 the design must not depend on it. The observed order fits the two-phase delivery in spec 23.2 as written:
- Phase 1 is computed at PreCompact, so it is ready when SessionStart:compact fires.
- Phase 2 is computed at PostCompact, which comes after SessionStart:compact, so it has to wait for the next PostToolUse or UserPromptSubmit.

**Versions:** three (2.1.91, 2.1.335, 2.1.339), but two of them are very close. To add other versions, install one into a throwaway prefix and pass that binary to `run.sh`, for example `npm install --prefix /tmp/cc-2.1.200 @anthropic-ai/claude-code@2.1.200` and then `/tmp/cc-2.1.200/node_modules/.bin/claude`.

## 4. PostToolUse `additionalContext`: delivered mid-task; transcript depends on version

**Answer: delivered mid-task on both versions.** The model was asked to run `echo step-one` and `echo step-two` one at a time, with the probe and the stand-in "other plugin" both injecting context after each tool. The request that produced step two already contained the context from step one, so the agent sees it within the same turn, without waiting for the user. The model then quoted `PHASE2CTX #1` for step one and `PHASE2CTX #2` for step two.

What the model received after `step-one` differs by version:

2.1.335, as a system-role message after the tool result:
```json
{"role":"system","content":[{"type":"text","text":"PostToolUse:Bash hook additional context: other-plugin memory note OTHERCTX-POSTTOOL\n\nPostToolUse:Bash hook additional context: afterfold-probe phase-2 payload PHASE2CTX #1\n\n…"}]}
```

2.1.91, as `<system-reminder>` blocks in the same user turn as the tool result:
```json
{"role":"user","content":[{"type":"tool_result","content":"step-one"},
 {"type":"text","text":"<system-reminder>\nPostToolUse:Bash hook additional context: other-plugin memory note OTHERCTX-POSTTOOL\n</system-reminder>\n"},
 {"type":"text","text":"<system-reminder>\nPostToolUse:Bash hook additional context: afterfold-probe phase-2 payload PHASE2CTX #1\n</system-reminder>"}]}
```

In both, the model sees only `<Event>:<Tool> hook additional context:`, never which plugin sent the text.

**Transcript: yes on 2.1.335, no on 2.1.91.**

- 2.1.335 writes, for each hook, a `hook_success` record holding the raw stdout, the hook's command and the `toolUseID`, then a `hook_additional_context` record. It also writes an `api-request-blob` record holding the system message exactly as sent:

  ```json
  {"type":"attachment","attachment":{"type":"hook_success","hookName":"PostToolUse:Bash","toolUseID":"toolu_01Jxt92g…","hookEvent":"PostToolUse","stdout":"{\"hookSpecificOutput\":{…\"additionalContext\":\"afterfold-probe phase-2 payload PHASE2CTX #1\"}}\n","exitCode":0,"command":"${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PostToolUse","durationMs":…}}
  {"type":"attachment","attachment":{"type":"hook_additional_context","hookName":"PostToolUse:Bash","toolUseID":"toolu_01Jxt92g…","hookEvent":"PostToolUse","content":["afterfold-probe phase-2 payload PHASE2CTX #1"]}}
  ```

  SessionStart:compact context is saved the same way, but as a single combined record for both plugins: `{"type":"hook_additional_context","hookName":"SessionStart","content":["other-plugin memory note OTHERCTX-SESSIONSTART","afterfold-probe phase-1 payload PHASE1CTX"]}`. 2.1.339 showed the same SessionStart record.
- 2.1.91 writes no hook records at all. The injected strings appear nowhere in its transcript, for PostToolUse or for SessionStart:compact, although the model received them. On 2.1.91, phase-1 context still reached the model when the next turn ran in the same process, but a later `--resume` from the transcript would not include it.

**What this decides for the spec (section 23.3):**
- `confirmed_present` from the transcript is possible on 2.1.335 and later. The `api-request-blob` record even shows the text as it was sent. On 2.1.91 it isn't possible; there the best state is `delivered`. Detect this per version, as section 26.3 already requires.
- Cross-plugin deduplication is possible on 2.1.335 by comparing other plugins' `hook_additional_context` strings with afterfold's. Attribution comes from the `command` field of the neighbouring `hook_success` record, which isn't expanded (`${CLAUDE_PLUGIN_ROOT}/…`) and doesn't name the plugin. Two plugins with the same script path would look the same.
- These record types (`attachment`, `hook_success`, `hook_additional_context`, `api-request-blob`) are an undocumented internal format. Relying on them is a capability that can disappear, not a documented extension point (spec 8.7), so afterfold should fall back to `delivered` when they're missing.

## 5. Stop hook → detached headless `claude -p` child

**Answer: works on both versions.** The probe's Stop hook starts the child in its own session (`setsid`) with all output redirected, then exits:

```sh
AFTERFOLD_CHILD=1 claude -p "<fixed classification prompt>" --model haiku --output-format json \
  --plugin-dir <probe> [--tools "" --strict-mcp-config --json-schema '<schema>']
```

Timeline on 2.1.335 (lean variant):

| Time | Event |
| --- | --- |
| …676.292 | Parent `Stop` hook starts; it returns 18 ms later after spawning the child |
| …676.336 | Parent `SessionEnd`; the parent `claude -p` exits (whole run 2.3 s) |
| …676.447 | Child `SessionStart:startup` with `AFTERFOLD_CHILD=1` |
| …679.017 | Child `PreToolUse` / `PostToolUse` for `StructuredOutput`, with `AFTERFOLD_CHILD=1` |
| …679.085 | Child `Stop`, then `SessionEnd`, both with `AFTERFOLD_CHILD=1`; the guard spawns nothing |

The child's result (trimmed):
```json
{"type":"result","subtype":"success","is_error":false,"duration_ms":2627,
 "result":"{\"items\":[{\"kind\":\"constraint\",\"text\":\"never edit files under migrations/\"},…]}",
 "structured_output":{"items":[{"kind":"constraint","text":"never edit files under migrations/"},{"kind":"command","text":"pnpm vitest run --pool=forks (passed)"},{"kind":"decision","text":"don't use redis after all"}]},
 "total_cost_usd":0.0010826,"usage":{"input_tokens":2,"cache_creation_input_tokens":4497,"cache_read_input_tokens":0,"output_tokens":366,…},
 "modelUsage":{"claude-haiku-5-5":{…}}}
```

- **The flag reaches the child's hooks.** Hooks inherit the environment of the `claude` process, and every hook the child ran logged `"AFTERFOLD_CHILD":"1"`. This held on both versions.
- **JSON output:** `--output-format json` gives the result envelope. `--json-schema` adds a validated `structured_output` field, produced through a `StructuredOutput` tool call. That call fires PreToolUse and PostToolUse in the child even with `--tools ""`.
- **Cost per call** (`total_cost_usd` is Claude Code's estimate at API prices; on a subscription it counts against plan limits instead):

  | Variant | Version / model | Input tokens (cache write + read) | Output | `total_cost_usd` | Time |
  | --- | --- | --- | --- | --- | --- |
  | Lean (`--tools ""`, `--strict-mcp-config`, `--json-schema`), cold cache | 2.1.335 / Haiku 5.5 | 4,497 + 0 | 366 | $0.00108 | 2.6 s |
  | Default flags, cache warmed by the parent | 2.1.335 / Haiku 5.5 | 8,108 + 14,432 | 365 | $0.00195 | 2.8 s |
  | Lean | 2.1.91 / Haiku 4.5 | 7,133 + 6,837 | 395 | $0.01159 | 3.9 s |

  Most of the input is Claude Code's own system prompt and tool definitions, not afterfold's prompt. With the default flags a call carries about 22k tokens. At about $0.001 per lean call, `max_calls_per_day` = 100 is about $0.10 a day at API prices.

Found along the way:
- **Child sessions are saved like normal sessions** (`<config>/projects/…/<child-id>.jsonl`), so they would show up in the user's `/resume` list. afterfold should pass `--no-session-persistence` (not tested here).
- **On 2.1.335 the hook environment carries the parent's Claude Code variables:** `CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN` and others (only names were logged). 2.1.91 sets none of these. The child started fine and got its own session id anyway. Clearing these before spawning is the safer choice; what they do in a child is not known.
- **Sign-in:** the child uses whatever sign-in the `claude` CLI has. Inside the Claude desktop app, `claude` run from the app's tool shell reported "Not logged in": the app's own sign-in isn't passed to it, and the standalone CLI was never signed in. Whether a hook running inside a desktop-app session can start a signed-in child was not tested. If it can't, the hybrid profile silently does nothing for desktop-app users, and afterfold must detect `is_error: true` with `"Not logged in"` and report it.

## 6. PreToolUse output fields and `ask` with no user present

Five Bash commands under `-p` with `--allowedTools 'Bash(echo:*)'`, so `echo` was pre-approved and `touch` was not:

| Command | Hook output | Result (same on 2.1.91 and 2.1.335) |
| --- | --- | --- |
| `echo PROBE_DENY one` | `deny` + reason + context | Blocked, even though an allow rule matched. Tool result `afterfold-probe reason REASON-DENY` with `is_error: true`. |
| `touch probe-allow.PROBE_ALLOW.txt` | `allow` + reason + context | **Ran**: the file was created although `touch` was never approved, so `allow` skips the permission check. |
| `echo PROBE_ASK three` | `ask` + reason + context | **Denied.** No one can answer, so `-p` denies it even though `echo` was pre-approved. The model gets `afterfold-probe reason REASON-ASK` as the tool error, and the call is listed in `permission_denials`. |
| `touch control-no-hook.txt` | context only | Denied by Claude Code's normal rules (the control case) |
| `echo plain five` | context only | Ran |

- `permissionDecisionReason` is honored for `deny` and `ask`, and the model receives it as the tool result. For `allow` it isn't shown to the model; the docs say it only goes to the debug log.
- `additionalContext` is honored with every decision, including `deny` and `ask`, and arrives next to the tool result: `PreToolUse:Bash hook additional context: afterfold-probe context PRECTX-DENY`. The format matches PostToolUse: a system message on 2.1.335, a `<system-reminder>` on 2.1.91.
- Version differences: on 2.1.91 a `deny` also adds `PreToolUse:Bash hook blocking error from command: "${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PreToolUse": afterfold-probe reason REASON-DENY`, and `permission_denials` leaves out hook denials (only `ask` and the control). 2.1.335 lists all three.
- **What this means for guarding constraints (v0.2):** in headless or CI runs, an `ask` is a hard block whose reason the agent reads. In an interactive session, `ask` prompts the user; that path was not tested.

The `PreToolUse` input has `tool_name`, `tool_input`, `tool_use_id` and `permission_mode` on both versions, plus `effort` and `prompt_id` on 2.1.335.

## Hook payload fields seen

| Event | 2.1.91 | 2.1.335 / 2.1.339 adds |
| --- | --- | --- |
| SessionStart | `session_id, transcript_path, cwd, hook_event_name, source` (+ `model` on `compact`) | `prompt_id`; on `resume`: `context_tokens, estimated_cache_write_usd, prompt_cache_likely_expired, seconds_since_last_response` |
| PreCompact | `trigger, custom_instructions` + common | `prompt_id` |
| PostCompact | `trigger, compact_summary` + common | `prompt_id` |
| PreToolUse | `tool_name, tool_input, tool_use_id, permission_mode` + common | `effort, prompt_id` |
| PostToolUse | as PreToolUse + `tool_response` | `duration_ms, effort, prompt_id` |
| Stop | `stop_hook_active, last_assistant_message, permission_mode` + common | `background_tasks, session_crons, effort, prompt_id` |
| SessionEnd | `reason` + common | `prompt_id` |

`scratchpad_dir` appeared in some 2.1.335 payloads and not others.

The probe's own hooks (shell + `jq` + `perl`) took 14 to 40 ms each. Starting a process alone uses a noticeable share of the 50 ms p95 capture budget in spec 26.3.

## Usage spent

| Runs | `total_cost_usd` |
| --- | --- |
| 2.1.335: seed, compaction, follow-up, PostToolUse, PreToolUse, Stop + 2 children, interactive | $0.047 |
| 2.1.339: seed, compaction | $0.012 |
| 2.1.91: seed, 2 compactions + follow-up, PostToolUse, PreToolUse, Stop + child | $0.266 |
| **Total** | **≈ $0.33** (claude.ai Max plan: plan usage, not a bill) |

Runs on 2.1.91 cost more mostly because Haiku 4.5 is priced higher and its larger system prompt was written to a 1-hour cache.

## Still open

- **Auto-compaction** (`trigger: "auto"`) wasn't triggered. All five compactions were manual. Both builds read an undocumented `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` variable (percent of the window) that could set off auto-compaction cheaply in a test. Checking that the order and the `Additional Instructions:` behavior are the same for `auto` is worth doing before M3.
- **`ask` in an interactive session** (where a user can answer) and the `defer` decision weren't tested.
- **Desktop-app sign-in for the child call** (see section 5).
- **`--no-session-persistence`** and clearing the inherited `CLAUDE_CODE_*` variables for the child are recommended but not yet tested.
- **The per-hook 10,000-character limit** and what happens to longer output weren't tested.
- **Wider version range:** 2.1.335 and 2.1.339 are four patch releases apart. Recording one more version from between 2.1.91 and 2.1.335 would show when transcript recording of hook context appeared.
