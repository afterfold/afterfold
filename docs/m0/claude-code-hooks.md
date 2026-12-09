# M0: Claude Code hook facts (Assist mode)

Status: measured on 2026-12-09 with the probe in [`m0/claude-code-probe/`](../../m0/claude-code-probe/README.md). This answers the six Claude Code items in [M0](../milestones/M0.md) and spec v0.5 sections 23, 26 and 36. A second round on the same day tested auto-compaction, `defer`, interactive `ask`, the 10,000-character limit, child-call settings, desktop-app sign-in and one more version.

## Summary

| # | Question | Answer | Versions |
| --- | --- | --- | --- |
| 1 | Does PostCompact receive `compact_summary`? | **Yes**, as the full raw model output: an `<analysis>` block, then a `<summary>` block. The agent continues with the `<summary>` part only. | 2.1.91, 2.1.200, 2.1.335, 2.1.337, 2.1.339 |
| 2 | Is PreCompact's printed output used as compaction instructions? Adds or replaces? | **Used, and it adds**, for both manual and auto compaction. Claude Code keeps its own compaction prompt and appends an `Additional Instructions:` section: the `/compact` arguments first (if any), then the hook's stdout. | manual: all five; auto: 2.1.91, 2.1.337 |
| 3 | Firing order of PostCompact and SessionStart:compact | **SessionStart:compact first, then PostCompact**, one after the other, 34 to 44 ms apart. Same in all 10 compactions, manual and auto, headless and interactive. | 2.1.91, 2.1.200, 2.1.335, 2.1.337, 2.1.339 |
| 4 | PostToolUse `additionalContext` mid-task? In the transcript? | **Delivered mid-task**, in the very next model request, including right after an auto-compaction. **Saved in the transcript from some version after 2.1.91**, by 2.1.200 at the latest, with one record per hook. 2.1.91 doesn't save it. Text over 10,000 characters is replaced by a file path and a 2 KB preview. | delivery: 2.1.91, 2.1.335, 2.1.337; transcript: 2.1.200 and later yes, 2.1.91 no |
| 5 | Stop → detached headless `claude -p`, Haiku, JSON; child sees `AFTERFOLD_CHILD`; cost | **All work when the `claude` CLI is signed in.** The Stop hook returns in about 18 ms, and the child outlives the parent and returns JSON. Every hook in the child saw `AFTERFOLD_CHILD=1`. A hardened lean call costs about **$0.0005** on Haiku 5.5 (1.6k input, 350 output tokens). **Inside a Claude desktop-app session the child could not sign in.** | 2.1.91, 2.1.335, 2.1.337 |
| 6 | PreToolUse output fields; `ask` with no user | `permissionDecision`, `permissionDecisionReason` and `additionalContext` are all honored. Under `-p`, **`ask` becomes a denial**: the model gets the hook's reason as a tool error, even when an allow rule matched. Interactively, `ask` shows a normal permission prompt with the reason and plugin name. `defer` ends a `-p` run with the call pending. | 2.1.91, 2.1.335, 2.1.337 |

All six items are confirmed. What is still open is listed under each answer and gathered in [Still open](#still-open).

## Setup

| Version | Where it came from | `--model haiku` resolved to |
| --- | --- | --- |
| 2.1.91 | npm global install (`@anthropic-ai/claude-code`) | `claude-haiku-4-5-20251001` |
| 2.1.200 | Downloaded from npm (`@anthropic-ai/claude-code-darwin-arm64`, signed by Anthropic) into a throwaway folder, run directly, then deleted | `claude-haiku-4-5-20251001` |
| 2.1.335 | Native build bundled with the Claude desktop app (first round) | `claude-haiku-5-5` |
| 2.1.337 | The same desktop-app path after the app updated it in place (second round) | `claude-haiku-5-5` |
| 2.1.339 | Native build. The interactive run's auto-updater installed it; it was used for one compaction and then removed. | `claude-haiku-5-5` |

- **Use the transcript to identify the version.** The desktop app replaced its bundled binary (2.1.335 → 2.1.337) at the same path between the two rounds. Each run's version was taken from the `version` field on every transcript record, not from the binary's path. afterfold's per-version capability detection (spec 26.3) can read the version the same way.
- Every run used a scratch project and an isolated `CLAUDE_CONFIG_DIR` signed in with a claude.ai (Max) account. The probe was loaded with `--plugin-dir` only, so the user's `~/.claude` settings were never read or changed. The exception is the desktop-app check (section 5), which by design ran as a normal desktop session in a scratch folder with project-level hooks.
- Most runs were headless (`-p`). The interactive TUI was driven with `expect` for one compaction and the `ask` prompt, both on 2.1.337, with `DISABLE_AUTOUPDATER=1`. An interactive run without that setting installs a newer Claude Code under `~/.local`.
- Auto-compaction was triggered in a small session by setting `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000` (the smallest allowed window), the variable behind the `/autocompact` setting, and reading a large file. The undocumented `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` did not trigger it on 2.1.337.
- A local logging proxy (`tools/api-tap.py`) recorded the request bodies Claude Code sent, so "what the model saw" is taken from the actual requests.
- Paths below are shortened to `<scratch>` or `<config>`, and payloads are trimmed (`…`).

## 1. PostCompact receives `compact_summary`

**Answer: yes, word for word.** On all five versions the payload has `trigger` (`manual` or `auto`) and `compact_summary` (2.1.335 and later also add `prompt_id`).

```json
{"session_id":"a290e090-…","transcript_path":"<scratch>/claude-config/projects/…/a290e090-….jsonl",
 "cwd":"<scratch>/project","prompt_id":"6bfcfb2c-…","hook_event_name":"PostCompact","trigger":"manual",
 "compact_summary":"<analysis>\nChronology of the conversation:\n\n1. The user's first message asked me to: (a) remember two project facts, namely that the deploy codeword is HARBOR-42 … </analysis>\n\n<summary>\n1. Primary Request and Intent: … </summary>"}
```

`compact_summary` was 2,156 to 7,852 characters across the ten compactions.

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
- PreCompact payload: `{"hook_event_name":"PreCompact","trigger":"manual","custom_instructions":"Also mention MANUAL-INSTR-9 in the summary.", …}`. `custom_instructions` is `null` for a bare `/compact` and for every auto-compaction.
- The transcript's `compact_boundary` record carries `compactMetadata` with `trigger` and `preTokens` on every version. 2.1.200 and later add `postTokens`, `durationMs` and `cumulativeDroppedTokens`, for example `"preTokens":29043,"postTokens":6599`. This could feed the token-use baseline.

## 2. PreCompact output is appended to Claude Code's compaction prompt

**Answer: used, and it adds.** The compaction request (captured by the proxy) is a normal request whose last user turn is Claude Code's own compaction prompt. That prompt starts with "CRITICAL: Respond with TEXT ONLY. Do NOT call any tools." and asks for an `<analysis>` block followed by a `<summary>` with nine fixed sections, from "Primary Request and Intent" to "Optional Next Step". The hook's stdout doesn't replace any of that. It ends up at the end, after the user's `/compact` arguments:

```text
…(Claude Code's own instructions, unchanged)…

Additional Instructions:
Also mention MANUAL-INSTR-9 in the summary.

afterfold-probe guidance: include a section titled AFTERFOLD-PROBE-SECTION that lists the codeword HOOK-INSTR-17.

REMINDER: Do NOT call any tools. Respond with plain text only — an <analysis> block followed by a <summary> block. …
```

The format was identical on all five versions. For **auto-compaction** (2.1.91 and 2.1.337) the section holds only the hook's text, because there are no `/compact` arguments. The model followed the instructions every time; the summary ended with:

```text
AFTERFOLD-PROBE-SECTION:
   - HOOK-INSTR-17
MANUAL-INSTR-9: noted as requested in the summary instructions.
```

Side effects to plan for:
- **The guidance is also shown to the agent after a manual `/compact`.** It appears in the `<local-command-stdout>` of the `/compact` turn, which stays in context: `PreCompact [${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PreCompact] completed successfully: afterfold-probe guidance: …`. Keep PreCompact guidance short and neutral; it costs context afterwards too.
- The model labels this text as coming from the harness, not the user. In its analysis it wrote that the extra instructions "came from the harness request, not from the user's own messages". It followed them for the summary but would not act on them later. That suits guidance; it means PreCompact can't be used to inject commands.

## 3. Firing order: SessionStart:compact, then PostCompact

**Answer: SessionStart:compact runs and finishes, then PostCompact starts.** Times are hook start times (seconds, last digits) from `hooks.jsonl`:

| Version | Trigger | Mode | SessionStart:compact | PostCompact | Gap |
| --- | --- | --- | --- | --- | --- |
| 2.1.91 | manual | `-p` | …523.714 | …523.749 | 34 ms |
| 2.1.91 | manual (2nd compaction, same session) | `-p`, stream-json | …749.933 | …749.972 | 39 ms |
| 2.1.91 | auto (×3 in one turn) | `-p` | …036.094 / …078.184 / …118.408 | …036.138 / …078.219 / …118.448 | 44 / 35 / 39 ms |
| 2.1.200 | manual | `-p` | …464.792 | …464.835 | 43 ms |
| 2.1.335 | manual | `-p` | …422.171 | …422.211 | 39 ms |
| 2.1.337 | manual | interactive TUI | …468.285 | …468.327 | 41 ms |
| 2.1.337 | auto (mid-task) | `-p` | …988.248 | …988.287 | 39 ms |
| 2.1.339 | manual | `-p` | …380.761 | …380.803 | 41 ms |

In every run the SessionStart hook had already exited before PostCompact started, so the two don't overlap. A headless `/compact` runs `SessionStart:resume → PreCompact → (model call) → SessionStart:compact → PostCompact → SessionEnd`. An auto-compaction mid-task runs `PostToolUse → PreCompact → (model call) → SessionStart:compact → PostCompact`, and then the turn carries on with the next tool call by itself.

The docs still don't state this order, so per spec 8.9 the design must not depend on it. The observed order fits the two-phase delivery in spec 23.2 as written:
- Phase 1 is computed at PreCompact, so it is ready when SessionStart:compact fires.
- Phase 2 is computed at PostCompact, which comes after SessionStart:compact, so it has to wait for the next PostToolUse or UserPromptSubmit. In the auto-compaction run, that next PostToolUse came about 3 seconds later, inside the same turn.

## 4. PostToolUse `additionalContext`: delivered mid-task; transcript depends on version

**Answer: delivered mid-task on every version tested.** The model was asked to run `echo step-one` and `echo step-two` one at a time, with the probe and the stand-in "other plugin" both injecting context after each tool. The request that produced step two already contained the context from step one, so the agent sees it within the same turn, without waiting for the user. The model then quoted `PHASE2CTX #1` for step one and `PHASE2CTX #2` for step two.

The same held around an auto-compaction (2.1.337):
- The context attached to the tool result that set off the compaction was carried into the first request after it.
- The context from the next tool call arrived one request later, next to the phase-1 SessionStart context.

What the model received after `step-one` differs by version:

2.1.335 and later, as a system-role message after the tool result:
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

**Size limit (2.1.337):** 9,900 characters arrived whole. 12,000 characters did not: Claude Code saved the text to a file and gave the model a notice with the file path and the first 2 KB:

```text
PostToolUse:Bash hook additional context: <persisted-output>
Output too large (11.7KB). Full output saved to: <config>/projects/…/hook-toolu_01GX…-PostToolUse-…-additionalContext.txt

Preview (first 2KB):
afterfold-probe LONGCTX-START #1 f00000 f00001 …
</persisted-output>
```

The agent would have to read the file to get the rest, so afterfold's payloads must stay under the limit. Spec 23.2's budgets (6,000 and 4,000 characters) do.

**Transcript: yes from 2.1.200 at the latest, no on 2.1.91.**

- 2.1.200 and later write two records for each hook:
  - a `hook_success` record holding the raw stdout, the hook's command and the `toolUseID`;
  - a `hook_additional_context` record holding the injected text.

  2.1.335 and later also write an `api-request-blob` record holding the system message exactly as sent. 2.1.200 doesn't.

  ```json
  {"type":"attachment","attachment":{"type":"hook_success","hookName":"PostToolUse:Bash","toolUseID":"toolu_01Jxt92g…","hookEvent":"PostToolUse","stdout":"{\"hookSpecificOutput\":{…\"additionalContext\":\"afterfold-probe phase-2 payload PHASE2CTX #1\"}}\n","exitCode":0,"command":"${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PostToolUse","durationMs":…}}
  {"type":"attachment","attachment":{"type":"hook_additional_context","hookName":"PostToolUse:Bash","toolUseID":"toolu_01Jxt92g…","hookEvent":"PostToolUse","content":["afterfold-probe phase-2 payload PHASE2CTX #1"]}}
  ```

  SessionStart:compact context is saved the same way, but as a single combined record for both plugins: `{"type":"hook_additional_context","hookName":"SessionStart","content":["other-plugin memory note OTHERCTX-SESSIONSTART","afterfold-probe phase-1 payload PHASE1CTX"]}`.
- 2.1.91 writes no hook records at all. The injected strings appear nowhere in its transcript, for PostToolUse or for SessionStart:compact, although the model received them. On 2.1.91, phase-1 context still reached the model when the next turn ran in the same process, but a later `--resume` from the transcript would not include it.

**What this decides for the spec (section 23.3):**
- `confirmed_present` from the transcript is possible on 2.1.200 and later. On 2.1.335 and later the `api-request-blob` record even shows the text as it was sent. On 2.1.91 it isn't possible; there the best state is `delivered`. Detect this per version, as section 26.3 already requires.
- Cross-plugin deduplication is possible on 2.1.200 and later by comparing other plugins' `hook_additional_context` strings with afterfold's. Attribution comes from the `command` field of the neighbouring `hook_success` record, which isn't expanded (`${CLAUDE_PLUGIN_ROOT}/…`) and doesn't name the plugin. Two plugins with the same script path would look the same.
- These record types (`attachment`, `hook_success`, `hook_additional_context`, `api-request-blob`) are an undocumented internal format. Relying on them is a capability that can disappear, not a documented extension point (spec 8.7), so afterfold should fall back to `delivered` when they're missing.

## 5. Stop hook → detached headless `claude -p` child

**Answer: works when the `claude` CLI is signed in.** The probe's Stop hook starts the child in its own session (`setsid`) with all output redirected, then exits:

```sh
AFTERFOLD_CHILD=1 claude -p "<fixed classification prompt>" --model haiku --output-format json \
  --plugin-dir <probe> --tools "" --strict-mcp-config --json-schema '<schema>' \
  [--no-session-persistence] [--system-prompt '<short prompt>']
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

- **The flag reaches the child's hooks.** Hooks inherit the environment of the `claude` process, and every hook the child ran logged `"AFTERFOLD_CHILD":"1"`. This held on every version tested.
- **JSON output:** `--output-format json` gives the result envelope. `--json-schema` adds a validated `structured_output` field, produced through a `StructuredOutput` tool call. That call fires PreToolUse and PostToolUse in the child even with `--tools ""`.
- **Cost per call** (`total_cost_usd` is Claude Code's estimate at API prices; on a subscription it counts against plan limits instead):

  | Variant | Version / model | Input tokens (cache write + read) | Output | `total_cost_usd` | Time |
  | --- | --- | --- | --- | --- | --- |
  | Hardened: lean + `--no-session-persistence` + short `--system-prompt` + parent variables cleared | 2.1.337 / Haiku 5.5 | 1,565 + 0 | 350 | $0.00049 | 2.5 s |
  | Lean (`--tools ""`, `--strict-mcp-config`, `--json-schema`), cold cache | 2.1.335 / Haiku 5.5 | 4,497 + 0 | 366 | $0.00108 | 2.6 s |
  | Default flags, cache warmed by the parent | 2.1.335 / Haiku 5.5 | 8,108 + 14,432 | 365 | $0.00195 | 2.8 s |
  | Lean | 2.1.91 / Haiku 4.5 | 7,133 + 6,837 | 395 | $0.01159 | 3.9 s |

  With the default flags, most of a call's input is Claude Code's own system prompt and tool definitions; replacing the system prompt cuts it to about 1.6k tokens. At about $0.0005 per hardened call, `max_calls_per_day` = 100 is about $0.05 a day at API prices.
- **Hardened flags work** (2.1.337):
  - `--no-session-persistence` keeps the child out of the session list: no transcript file was written, while its hooks still ran and saw the flag. Without it, child sessions are saved like normal sessions and show up in `/resume`.
  - Clearing the parent's Claude Code variables before spawning (`CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_AGENT_SDK_*`, `CLAUDE_PID`, `CLAUDE_ENV_FILE`, `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_*`, `CLAUDE_EFFORT`) caused no problems. On 2.1.335 and later the hook environment carries the parent session's variables, such as `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_MESSAGING_SOCKET`; 2.1.91 sets none of them. Clear them, but keep `CLAUDE_CONFIG_DIR`.

**Inside a Claude desktop-app session the child could not sign in (2.1.337).** A desktop Code session ran once in a scratch folder whose project hooks started two lean children from Stop:
- Both returned `{"is_error":true,"result":"Not logged in · Please run /login","total_cost_usd":0}` after 24 ms.
- The hook environment had no credential variable, only `CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH`. The app supplies its sign-in to its own Claude Code process directly, and child processes don't inherit it.
- `CLAUDE_CODE_EXECPATH` (the app's own binary) was not set in the hook environment, so both children used the `claude` on `PATH`, a separate CLI that wasn't signed in on this Mac.

**What this means for afterfold:**
- In the desktop app, the hybrid profile works only if the user also has a signed-in `claude` CLI on `PATH`. Spec 26.4's "no separate API key is needed" holds only then.
- afterfold must detect `is_error` with "Not logged in", or a missing `claude`, report that model-assisted classification is unavailable, and stay rule-based. Spec 26.4 should say so.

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
- `additionalContext` is honored with every decision, including `deny` and `ask`, and arrives next to the tool result: `PreToolUse:Bash hook additional context: afterfold-probe context PRECTX-DENY`. The format matches PostToolUse: a system message on 2.1.335 and later, a `<system-reminder>` on 2.1.91.
- Version differences: on 2.1.91 a `deny` also adds `PreToolUse:Bash hook blocking error from command: "${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh PreToolUse": afterfold-probe reason REASON-DENY`, and `permission_denials` leaves out hook denials (only `ask` and the control). 2.1.335 lists all three.
- **`ask` interactively (2.1.337):** the user gets a normal permission prompt that shows the hook's reason and names the plugin. Approving it ran the command, and PostToolUse fired as usual; answering No was not tried.

  ```text
  Hook PreToolUse:Bash requires confirmation for this command:
  afterfold-probe reason REASON-ASK [plugin:afterfold-m0-probe]
  Do you want to proceed?
  ❯ 1. Yes
    2. No
  ```
- **`defer` under `-p` (2.1.337):** the run ends at once with the call pending and no Stop hook. Resuming the session (`--resume <id> -p …`) sends the deferred call through PreToolUse again first, and it ran because the hook no longer deferred; then the model continued.

  ```json
  {"type":"result","subtype":"success","is_error":false,"result":"","stop_reason":"tool_deferred","terminal_reason":"tool_deferred",
   "deferred_tool_use":{"id":"toolu_01Nwe…","name":"Bash","input":{"command":"echo PROBE_DEFER one", …}}, …}
  ```
- **What this means for guarding constraints (v0.2):** in headless or CI runs, an `ask` is a hard block whose reason the agent reads. In an interactive session it is a normal prompt the user can approve. `defer` is a third option for headless callers that want to pause and resume.

The `PreToolUse` input has `tool_name`, `tool_input`, `tool_use_id` and `permission_mode` on both versions, plus `effort` and `prompt_id` on 2.1.335 and later.

## Hook payload fields seen

| Event | 2.1.91 | 2.1.335 / 2.1.337 / 2.1.339 adds |
| --- | --- | --- |
| SessionStart | `session_id, transcript_path, cwd, hook_event_name, source` (+ `model` on `compact`) | `prompt_id`; on `resume`: `context_tokens, estimated_cache_write_usd, prompt_cache_likely_expired, seconds_since_last_response` |
| PreCompact | `trigger, custom_instructions` + common | `prompt_id` |
| PostCompact | `trigger, compact_summary` + common | `prompt_id` |
| PreToolUse | `tool_name, tool_input, tool_use_id, permission_mode` + common | `effort, prompt_id` |
| PostToolUse | as PreToolUse + `tool_response` | `duration_ms, effort, prompt_id` |
| Stop | `stop_hook_active, last_assistant_message, permission_mode` + common | `background_tasks, session_crons, effort, prompt_id` |
| SessionEnd | `reason` + common | `prompt_id` |

`scratchpad_dir` appeared in some 2.1.335+ payloads and not others.

The probe's own hooks (shell + `jq` + `perl`) took 13 to 40 ms each. Starting a process alone uses a noticeable share of the 50 ms p95 capture budget in spec 26.3.

## Usage spent

| Runs | `total_cost_usd` |
| --- | --- |
| 2.1.91: seed, 2 manual compactions + follow-up, auto-compaction (3 compactions), PostToolUse, PreToolUse, Stop + child | $0.475 |
| 2.1.200: seed, compaction | $0.213 |
| 2.1.335: seed, compaction, follow-up, PostToolUse, PreToolUse, Stop + 2 children | $0.042 |
| 2.1.337: interactive compaction, 3 auto-compaction runs, `defer`, interactive `ask`, 2 size-limit runs, hardened Stop + child | $0.076 |
| 2.1.339: seed, compaction | $0.012 |
| Desktop-app session (2.1.337, Haiku, one-word reply) | not reported; the 2 child calls cost $0 |
| **Total** | **≈ $0.82** (claude.ai Max plan: plan usage, not a bill) |

Runs on 2.1.91 and 2.1.200 cost more mostly because they used Haiku 4.5, which is priced higher, and wrote a larger system prompt to a 1-hour cache. The three back-to-back auto-compactions on 2.1.91 alone cost $0.21.

## Still open

- **Exact version where transcripts started saving hook context:** after 2.1.91, by 2.1.200. `api-request-blob` records appeared after 2.1.200, by 2.1.335. afterfold's version matrix should test the boundary versions it supports.
- **How afterfold should authenticate in the desktop app** (section 5) is a design decision for spec 26.4. Options: rely on a separately signed-in CLI, or skip the hybrid profile there.
- **PreCompact output over 10,000 characters** was not tested; the docs say it is cut at the cap with a marker. Idle compaction, which the docs file under `auto`, was not triggered.
- **Answering No to an interactive `ask`** was not tried.
