# M0: Pi custom compaction and tool-call checks (Engine mode)

Status: measured on 2026-12-09 with the probe in [`m0/pi-probe/`](../../m0/pi-probe/README.md). This answers the two Pi items in [M0](../milestones/M0.md) and spec v0.5 sections 9.2–9.3, 27 and 36.

## Summary

| # | Question | Answer | Versions |
| --- | --- | --- | --- |
| 1 | Does Pi use a custom result from `session_before_compact`? What does the model see? | **Yes.** Pi saves the result as the session's compaction entry, with `details` kept as returned, and from the next request on the model sees: the system prompt, one user message that wraps the summary in `<summary>` tags, then the kept messages from `firstKeptEntryId` on, unchanged. The summary survives a restart. | 1.7.0, 1.8.0; custom result also on 0.74.2 |
| 2 | Repeated compactions; does `previousSummary` carry the earlier custom summary? | **Yes, character for character** (3 of 3 checks). Each probe compaction found its parent's `details` id in `branchEntries`. Messages kept by one compaction are summarized again by the next. | 1.7.0, 1.8.0; 0.74.2 |
| 3 | Does it work on a branch? | **Yes.** `branchEntries` and `previousSummary` follow the active branch only, for branches inside one session file and for a forked session file. A branch started before any compaction gets no `previousSummary`. | 1.7.0, 1.8.0 |
| 4 | Do returning nothing, timing out and honoring `signal` fall back to Pi's own compaction? | **Returning nothing, throwing, and hitting our own time limit: yes**, Pi's own summarizer runs. **An abort does not fall back**: Pi cancels the compaction and writes nothing. **Pi has no time limit of its own**: it waited 3 s for a slow handler, and a handler that ignored the abort held the abort up for 2.5 s. | 1.7.0, 1.8.0; 0.74.2 except abort |
| 5 | Can `reason` be `manual`, `threshold` and `overflow`? | **All three were triggered.** `threshold` fires at the end of a turn and mid-task, between a tool result and the next model request. `overflow` fires from a provider "context too long" error (`willRetry: true`, and Pi retried the turn) and from reported usage above the window on a finished reply (`willRetry: false`). An overflow right after a compaction, with nothing new to compact, fails with no extension event at all. 0.74.2 has no `reason` or `willRetry`. | 1.7.0, 1.8.0 |
| 6 | Can Pi check or block a tool call before it runs? | **Yes.** The `tool_call` event runs before every model tool call and can **block** it (the model gets the reason as a tool error), **rewrite** its input, or **ask** the user (`ctx.ui.confirm`, in the TUI and RPC modes). `tool_result` can append a **warning**. Print mode has no UI, so ask must decide by itself. Commands the user types with `!` don't go through `tool_call`. **Constraint enforcement is possible in Engine mode.** | 1.7.0, 1.8.0, 0.74.2 |

Both Pi items are confirmed. What is still open is listed under each answer and gathered in [Still open](#still-open).

## Setup

| Version | Where it came from | Checked before running |
| --- | --- | --- |
| 1.8.0 (latest) | `@earendil-works/pi-coding-agent` from npm, installed with `--ignore-scripts` into a throwaway folder | Maintainers `badlogic` (Mario Zechner), `mitsuhiko` (Armin Ronacher), `rwachtler`. SLSA build provenance: built by GitHub Actions from `earendil-works/pi` tag `v1.8.0` (commit `867444a`). `npm audit signatures`: all 121 packages verified. |
| 1.7.0 | Same package, separate throwaway folder | Same publisher; SLSA provenance present; signatures verified. |
| 0.74.2 (`legacy-node20` tag) | Same package, separate throwaway folder | Published by `badlogic`; `gitHead` matches tag `v0.74.2` in `earendil-works/pi`. No build provenance on this version; registry signatures verified. |

The spec's older name, `@mariozechner/pi-coding-agent` (repo `badlogic/pi-mono`), stops at 0.73.1 (May 2026). The current package is `@earendil-works/pi-coding-agent`.

- **No real model was called.** Pi has no built-in model that works without a provider key or sign-in (`pi --help` with an empty config says "No models available. Use /login"). Instead, a local model server ([`stub-model.mjs`](../../m0/pi-probe/tools/stub-model.mjs)) speaks the OpenAI-compatible API that Pi supports for custom providers. Pi is an unmodified install, so sessions, compaction, extension events and tool execution are Pi's own; only the model's replies are scripted. **Cost: $0.** The server logs every request Pi sends, so "what the model sees" below is the exact request, not an inference.
- Each Pi process ran in RPC mode (`pi --mode rpc`, Pi's headless JSON protocol) with its own `PI_CODING_AGENT_DIR` and `HOME` inside a scratch folder, `PI_OFFLINE=1`, and only `PATH` and `TMPDIR` from the environment. `~/.pi` was never created, and no credentials on disk were used.
- The stub waits 25 ms before each reply, so turns take time as they would with a real model. With instant replies, runs of the same scenario sometimes took different paths; section 5 explains the timing edge in Pi behind that, which a real provider can also hit.
- The stub model has a 16,000-token window. Compaction settings were `reserveTokens` 4,000 (so `threshold` fires above 12,000 tokens) and `keepRecentTokens` 20, so small sessions have something to compact.
- The probe loads with `-e m0/pi-probe/extension/probe.ts`; Pi compiles TypeScript extensions itself.
- Entry ids, `afc-…` ids and timestamps below come from the 1.8.0 runs. The 1.7.0 timelines match them apart from random ids.

## 1. Pi uses the custom result

**Answer: yes.** The probe returned this for the first manual compaction:

```json
{"compaction":{"summary":"AFTERFOLD-PROBE-SUMMARY #1 (id=afc-d13f5bfd)\nreason=manual; willRetry=false\nPrevious summary seen: none\nCodewords carried forward: CODEWORD-ALPHA, CODEWORD-BRAVO\nSummarized 12 messages and 3 turn-prefix messages; split turn: true.",
  "firstKeptEntryId":"3f089c2b","tokensBefore":1806,
  "details":{"afterfoldCompactionId":"afc-d13f5bfd","n":1,"reason":"manual","parentCompactionId":null}}}
```

Pi wrote it to the session file as is, adding `fromHook: true` and a `systemMessage` (the prompt sections in force at that point, which Pi replays as the system prompt after compaction):

```json
{"type":"compaction","id":"0e89adfe","parentId":"05e6306b","timestamp":"2026-12-09T14:43:30.217Z","summary":"AFTERFOLD-PROBE-SUMMARY #1 (id=afc-d13f5bfd)\n…",
 "firstKeptEntryId":"3f089c2b","tokensBefore":1806,"details":{"afterfoldCompactionId":"afc-d13f5bfd","n":1,"reason":"manual","parentCompactionId":null},
 "fromHook":true,"systemMessage":{…}}
```

The RPC `compact` response, `compaction_end` and `session_compact` (`fromExtension: true`) all carried the same summary and `details`.

**What the model sees.** The next request Pi sent (trimmed):

```text
system:    You are a coding assistant running inside pi, a coding agent harness. …
user:      The conversation history before this point was compacted into the following summary:

           <summary>
           AFTERFOLD-PROBE-SUMMARY #1 (id=afc-d13f5bfd)
           reason=manual; willRetry=false
           …
           </summary>
assistant: STUB: tool result received: Successfully wrote to out.txt     ← first kept message (firstKeptEntryId)
user:      Note three: nothing else to do yet.
assistant: STUB-OK 9
user:      Step four. WHAT-DO-YOU-SEE                                     ← the new prompt
```

The summary text reaches the model word for word; Pi adds only the fixed sentence and the `<summary>` tags. Everything before `firstKeptEntryId` is gone from the request but stays in the session file.

**Restart.** A new Pi process started with `--continue` sent the same layout on its first request, with the latest custom summary, so the result is persistent, not held in memory.

**Pi doesn't check the result.** With `firstKeptEntryId` set to an id that doesn't exist, Pi accepted it, reported success, and the next request held only the system prompt, the summary and the new prompt: every recent message was dropped without a warning.

**What this means for afterfold:**
- The auditor can audit the returned `summary` as the exact text the agent will see. Unlike Claude Code (where only the `<summary>` block survives), nothing is stripped.
- The adapter must return Pi's `preparation.firstKeptEntryId`, as spec 27 already says, and should check that it is in `branchEntries` before returning; Pi won't catch a mistake.
- `details` is a reliable place for the afterfold compaction id: it is stored as returned and comes back in `branchEntries` on every later compaction on that branch.

## 2. Repeated compactions and `previousSummary`

**Answer: yes.** In the main-line run the second compaction received the first custom summary as `preparation.previousSummary`, identical to the stored summary. The same held for the branch and fork compactions in section 3 (3 of 3 checks). The probe chained its summaries (`n` and `parentCompactionId` taken from the last probe compaction in `branchEntries`), and the codewords from the first segment were still in the third summary.

The event payload of the second compaction (arrays shortened to their length):

```json
{"reason":"manual","willRetry":false,"signal":{"aborted":false},
 "preparation":{"firstKeptEntryId":"2a778db9","messagesToSummarize":"[5]","turnPrefixMessages":"[3]","isSplitTurn":true,"tokensBefore":1702,
   "previousSummary":"AFTERFOLD-PROBE-SUMMARY #1 (id=afc-d13f5bfd)\nreason=manual; willRetry=false\nPrevious summa…",
   "fileOps":{"read":[],"written":[],"edited":[]},"settings":{"enabled":true,"reserveTokens":4000,"keepRecentTokens":20}},
 "branchEntries":"[30]"}
```

- `customInstructions` is present only when `/compact` had arguments.
- `messagesToSummarize` and `turnPrefixMessages` are Pi agent messages (`role`, `content` blocks, and for assistant messages `api`, `provider`, `model`, `usage`, `stopReason`, `timestamp`).
- `branchEntries` is every session entry on the active path, including `model_change`, `thinking_level_change`, system-prompt `message` entries and earlier `compaction` entries with their `details`.
- `fileOps` holds `Set`s, so they need converting before JSON. It listed `notes.txt` (read) and `out.txt` (written) in the compaction whose messages contained those tool calls.

Details to plan for:
- **Kept messages are summarized again.** The second compaction's `messagesToSummarize` started at the first compaction's `firstKeptEntryId` (the message kept last time), as Pi's docs describe. The adapter must not count those items twice.
- **`isSplitTurn` was common.** With a small `keepRecentTokens`, most cuts fell inside a turn, and part of the summarized span came as `turnPrefixMessages`. The adapter needs both arrays.
- **File lists don't carry over.** In the next compaction `fileOps` held only the new span's files, and Pi's docs say it doesn't carry file lists from extension-made summaries. afterfold has to keep its own file history (in `details` or the ledger).
- **After a fallback, `previousSummary` is Pi's text.** When the handler returned nothing, Pi's summarizer got the custom summary inside `<previous-summary>` and rewrote it; the next custom compaction then received Pi's summary as `previousSummary`. Spec 21A's "parse previousSummary back into ledger references" will meet Pi-written text there, so reading the afterfold id from the last compaction entry's `details` in `branchEntries` is more robust, and an item carried word for word by afterfold may come back paraphrased after a fallback.

## 3. Branches

**Answer: yes.** One session, with compactions on three paths and a fork:

| Path | How it was made | `previousSummary` | Probe's chain | `branchEntries` contained |
| --- | --- | --- | --- | --- |
| Main line | Two compactions | #1 (main) | #1 → #2 | Main line only |
| Branch B | `ctx.navigateTree` back to the reply after compaction #1, then new prompts | #1 (main), identical | #1 → #2′ | Compaction #1 and branch B; not main-line #2 or its prompts |
| Branch C | `navigateTree` to a reply before any compaction | none | #1″ | No compaction at all; only branch C's prompts |
| Fork | RPC `fork` from the main line after compaction #2 (new session file) | #2 (main), identical | #1 → #2 → #3 | Both main-line compactions with their `details` |

Each "WHAT-DO-YOU-SEE" request (the model's view) also matched its branch: branch B's showed `CODEWORD-DELTA` (branch B) and never `CODEWORD-CHARLIE` (main line after compaction #1). Navigating with `/tree` also fires `session_before_tree`, a separate hook for branch summaries; it was logged but not used.

**What this means for afterfold:** spec section 21A's "ledger state is tracked per branch" can key on the entry ids in `branchEntries`. A forked session copies the compaction entries with their `details`, so afterfold ids appear in two session files and must not be treated as two different compactions.

## 4. Fallbacks, time limits and abort

**Answer:** Ten manual compactions in one session, with the probe told per compaction what to do: (times are from sending the RPC `compact` to its response; Pi's own summaries include two stub replies of 25 ms each)

| Probe behavior | Result | Compact time |
| --- | --- | --- |
| Custom result | Custom summary saved (`fromExtension: true`) | 2 ms |
| Returned nothing | **Pi's own summary** (`fromExtension: false`). Pi made 2 model calls: one with the previous custom summary as `<previous-summary>`, one for the split-turn prefix. | 59 ms |
| Custom, right after a Pi summary | Custom summary saved; `previousSummary` was Pi's summary | 1 ms |
| Threw an error | **Pi's own summary.** RPC clients got `extension_error` for `session_before_compact`. | 65 ms |
| Own time limit hit (work 3,000 ms, limit 500 ms), returned nothing | **Pi's own summary** | 566 ms |
| Slow (work 3,000 ms), no limit | Pi **waited** and saved the custom summary | 3,005 ms |
| Abort sent at 500 ms; probe honored `signal` and returned nothing | **Compaction cancelled**: no summary of any kind, nothing written, no model call. `session_compact_failed` with `aborted: true`. | 503 ms |
| Abort sent at 500 ms; probe ignored `signal` | Pi waited until the handler returned at about 3,000 ms, then **discarded the custom result** and cancelled (`aborted: true`, `fromExtension: true`) | 3,003 ms |
| Returned `{ cancel: true }` | Compaction cancelled, no fallback; reported as `aborted: true` | 3 ms |
| Invalid `firstKeptEntryId` | Accepted; all kept messages dropped (section 1) | 2 ms |

```json
{"type":"session_compact_failed","reason":"manual","aborted":true,"willRetry":false,"fromExtension":false}
```

From Pi's source (1.8.0, `agent-session.js` and `extensions/runner.js`): an extension that throws is logged and treated as returning nothing; when several extensions handle the event, the last result wins and any `cancel` stops it; there is no timeout around handlers.

**What this means for afterfold (spec 27 rules):**
- "On timeout or error, return nothing, so Pi uses its own compaction" works as the spec expects. The hard time limit has to be afterfold's own: Pi will wait for as long as the handler takes, and the agent is blocked while it waits.
- **An abort is the user cancelling, not a failure.** After an abort Pi runs no compaction at all, so afterfold should record it as aborted, not as a fallback. Honoring `signal` matters: a handler that ignores it holds the user's Esc up for as long as it keeps working, and its result is thrown away anyway.
- `cancel` stops compaction entirely, so the spec's "never return cancel unless configured" is right: it would leave a full context in place.

## 5. `reason` values

**Answer: all three can be triggered** (probe returning custom results unless noted):

| `reason` | How it was triggered | `willRetry` | What happened next |
| --- | --- | --- | --- |
| `manual` | RPC `compact` (the same code path as typing `/compact`) | `false` | — |
| `threshold` (end of turn) | A reply reported 13,000 prompt tokens, above 16,000 − 4,000 | `false` | Compacted after the turn, before the next prompt |
| `threshold` (mid-task) | The model read a 47 KB file with a tool | `false` | Compacted **between the tool result and the next model request** in the same turn. That request held the system prompt, the summary, the tool call and its result. Still above the threshold after the reply, Pi compacted a second time at the end of the turn. |
| `overflow` (provider error) | The model server answered 400 "This model's maximum context length is 16000 tokens…" | `true` | Compacted, then **re-sent the failed turn** with the compacted context and the same prompt |
| `overflow` (completed reply) | A finished reply reported 20,000 prompt tokens, above the 16,000 window | `false` | Compacted; no retry |

The same paths with the handler returning nothing ran Pi's own summarizer (`reasons-native`), so the fallback works on the automatic paths too. 0.74.2 passes neither `reason` nor `willRetry`; Pi's changelog adds them in 0.79.10.

The sequence above (three `threshold`, then `overflow` with and without retry) repeated in 8 of 8 runs on 1.8.0 and 1.7.0 with the final harness. Earlier repeats, before the harness had a plain turn ahead of the overflow step, showed two edge cases in Pi that change it:

- **A reply right after a compaction can be ignored.** Pi skips the compaction check for a reply that is older than the last compaction, comparing millisecond timestamps with `<=`. A reply's timestamp is taken when its request starts, and after a mid-task compaction Pi starts the next request at once (0–2 ms later in these runs). In 1 of 5 runs it started in the same millisecond, so Pi ignored that reply's usage and the end-of-turn `threshold` compaction happened one turn later. This doesn't depend on the scripted model, so it can happen with a real provider.
- **An overflow with nothing new to compact fails silently.** In that run the late compaction landed just before the overflow prompt. When the provider rejected the prompt as too long, Pi hid the failed reply from the context and tried to compact, but its preparation step found nothing to summarize and stopped before `compaction_start`. The extension got **no `session_before_compact` and no `session_compact_failed`**, and the turn ended with the provider's error. Pi's source confirms it: `_runAutoCompaction` returns early, before any event, when `prepareCompaction` returns nothing. That plain turn now gives the overflow step something new to compact, so the retry case runs every time.

**What this means for afterfold:** spec 27's "treat `overflow` as urgent" can key on `reason`, and `willRetry: true` marks the case where the user's turn is waiting on the compaction. Mid-task `threshold` compactions also run while a turn is in progress, so the hard time limit applies there as well. Two limits to plan for: afterfold is **not told about every overflow** (when Pi has nothing to compact it gives up before any event, so afterfold can't record or help with that failure), and an automatic compaction may come one turn later than the token count suggests.

## 6. Checking tool calls before they run

**Answer: yes.** Pi's `tool_call` event fires after the model asks for a tool and before it runs. With `PROBE_GUARD=1`, over RPC:

| Model's bash command | Probe action | Ran? | What the model got as the tool result |
| --- | --- | --- | --- |
| `echo PROBE_BLOCK one > blocked.txt` | `return { block: true, reason }` | **No**: file not created; `tool_result` not fired | `afterfold-probe REASON-BLOCK: constraint 'never run PROBE_BLOCK commands' (pinned)`, saved with `isError: true` |
| `echo PROBE_MUTATE two` | Rewrote `event.input.command` | The rewritten command | `MUTATED_BY_PROBE two` |
| `echo PROBE_ASK three` | `ctx.ui.confirm(…)`; the RPC client answered yes | Yes | `PROBE_ASK three` |
| `echo PROBE_ASK four > asked-no.txt` | Same; answered no → block | **No** | `afterfold-probe REASON-ASK: the user declined` (`isError: true`) |
| `echo PROBE_WARN five` | Let it run; `tool_result` appended a reminder | Yes | `PROBE_WARN five` followed by `afterfold-probe REMINDER-WARN: …` |
| `echo plain six` | Nothing | Yes | `plain six` |

- **Ask in RPC mode** becomes an `extension_ui_request` (`method: "confirm"`) that the client answers. In the TUI it is a dialog.
- **Print mode (`pi -p`) has no UI** (`ctx.hasUI` is `false`). The probe refused the call itself, and the model got `afterfold-probe REASON-ASK-NO-UI: no user to ask, so the call is refused`. Without a UI, Pi's `ctx.ui.confirm` simply returns `false` (Pi's source, `extensions/runner.js`), so afterfold should check `ctx.hasUI` and decide block or allow by its own rule rather than rely on that default.
- **Commands the user runs** (RPC `bash`, or `!` in the TUI) **skip `tool_call`.** `echo PROBE_BLOCK user-bash > user-bash.txt` ran and created the file. Pi has a separate `user_bash` event that can intercept them (from Pi's docs, not tested).
- Pi's docs also say: calls the model makes through other tools (for example code mode) carry `parentToolCallId` and go through `tool_call` too; parallel calls from one reply are checked one after another, then run together; and Pi doesn't re-validate input after a handler rewrites it. None of this was tested.

**What this means for afterfold:** spec 10.9's three actions map onto Pi directly: **block** = `{ block: true, reason }` with the constraint quoted, **ask** = `ctx.ui.confirm` when `ctx.hasUI`, **warn** = let it run and append a reminder in `tool_result`. The capability matrix row "Constraint enforcement before tool calls: To be confirmed in M0" for Engine mode can become **Yes (`tool_call`)**. As in Claude Code's `-p`, an ask with nobody present ends as a refusal by default, but in Pi that default comes from afterfold's own code path, so the spec should state it.

## Versions

| Version | Q1 custom result | Q2 repeated | Q3 branches | Q4 fallbacks | Q5 `reason` | Q6 `tool_call` |
| --- | --- | --- | --- | --- | --- | --- |
| 1.8.0 | Yes | Yes | Yes | Yes | All three | Yes |
| 1.7.0 | Yes | Yes | Yes | Yes | All three | Yes |
| 0.74.2 | Yes | Yes | Not run: the harness finds branch points with the RPC `get_entries` command, which 0.74.2 doesn't have | Returning nothing, throwing and the time limit fall back as on 1.8.0; `cancel` cancels. **An RPC `abort` never reached the handler**: `signal` didn't fire, the 30 s handler finished, and Pi saved its result. No `session_compact_failed` event. | All four automatic paths fired and overflow retried, but the event has **no `reason` or `willRetry`** | Yes, all six cases as on 1.8.0 |

From Pi's changelog (not tested): `reason` and `willRetry` arrived in 0.79.10, the RPC `get_entries` command in 0.80.3, and `session_compact_failed` in 0.84.3. afterfold needs at least 0.84.3 for the spec 27 rules to work as written; 1.7.0 and 1.8.0 are the versions tested in full.

## Usage spent

No model provider was called; every model request, in every run on all three versions including the repeats, went to the local server. **Total: $0.** A full run of the six scenarios on 1.8.0 makes 106 scripted model requests.

## Still open

- **A real model.** These runs show what Pi sends to the model and saves; they don't show how a real model uses an afterfold summary. That needs a provider key or a sign-in for Pi, so it was not done. The probe and harness work unchanged with a real provider (see the probe README).
- **Interactive TUI.** `/compact` and Esc in the TUI were not driven. RPC `compact` and `abort` call the same session methods (`compact()`, `abort()`), per Pi's source.
- **How often the silent overflow failure happens with normal settings.** It was seen with `keepRecentTokens` 20; with Pi's default (20,000) an overflow right after a compaction means the kept part alone is too big, which is plausible after a large tool result. Not measured.
- **Aborting an automatic compaction** (`threshold` or `overflow`) was not tried; only manual ones were aborted.
- **Custom branch summaries** (`session_before_tree` with `summarize`) were logged but not returned.
- **Two extensions both handling `session_before_compact`** (afterfold next to another compaction extension) was not tested; per Pi's source the last result wins.
- **`user_bash` interception, nested tool calls and MCP tools** going through `tool_call` are from Pi's docs only.
- **`tool_call` latency** was not measured against spec 10.9's 50 ms p95; the probe's handlers finished within a few milliseconds.
- **Pi versions between 0.74.2 and 1.7.0** were not run.
