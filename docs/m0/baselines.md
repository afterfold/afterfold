# M0: Baseline information loss and token use (the agents' own compaction)

Status: **both agents measured** on 2026-12-10, on the same 5 test sessions and the same model (Haiku 5.5): Claude Code 2.1.337 and Pi 1.8.0, each run 3 times per session, plus one pass of Pi with its default settings. This answers the Baselines item in [M0](../milestones/M0.md) and measures spec v0.5 baseline 1 ("the agent's own compaction", section 32.1) with the metrics of sections 32.3 and 32.5. The test sessions, planted facts and tools are in [`bench/retention/baseline/`](../../bench/retention/baseline/README.md), so ContextBench-R can replay them later.

## Summary

| Measure (spec 32.3, 32.5) | Claude Code 2.1.337, Haiku 5.5 | Pi 1.8.0, Haiku 5.5, keep budget 2,000 tokens |
| --- | --- | --- |
| Sample | 5 sessions × 3 runs = 15 runs, 25 compactions (18 manual, 7 automatic), 204 fact checks | 5 sessions × 3 runs = 15 runs, 22 compactions (18 manual, 4 automatic), 177 fact checks |
| Facts lost (a key detail missing from the summary) | **0 of 204** | **3 of 177 (2%)**: the same fact in all 3 runs, still in the messages Pi kept, so 0 lost from what the agent continues with |
| Exact retention: items that must be kept word for word that were | **89 of 93 (96%)**; per run 75%–100% | **80 of 84 (95%)**; per run 50%–100% |
| Items that may be reworded (decisions, reasons, rejected approaches, most tasks) with key details kept | 111 of 111, every one reworded | 90 of 93, every one reworded |
| Recall: facts the agent stated correctly when asked after compaction | **159 of 159** (20 compactions with a question) | **168 of 168** (21 compactions with a question) |
| Tokens before compaction, median (range) | 48.6k (36.9k–93.8k) | 39.7k (28.8k–126.6k) |
| Tokens after compaction, the agent's own count, median (range) | 2.7k (2.3k–8.4k): **94% smaller** (89%–97%) | 3.5k (2.8k–15.4k), an estimate: **91% smaller** (82%–96%) |
| First request after compaction (system prompt, tools, summary, kept messages), median (range) | 12.0k (11.5k–24.3k); the system prompt and tools are ~8.3k | 5.7k (4.8k–32.5k); Pi's are ~2.5k |
| Cost of one compaction, median (range) | $0.0055 ($0.0023–$0.0070) | $0.0017 ($0.0014–$0.0031) |
| Runs the agent could not finish | **1 of 15**: Claude Code stopped S5 run 3 with "Autocompact is thrashing" | 0 of 15 |
| Model cost of these measurements | $0.55, plus a $0.11 pilot (claude.ai plan usage) | $0.37, plus $0.09 for the defaults pass and a $0.01 check (the user's API key) |

**Pi needed its keep budget lowered to be measured at all.** With its defaults, Pi keeps the last 20,000 tokens of messages unchanged, counted with a 4-characters-per-token estimate. These sessions' test data tokenizes about twice as densely as that, so in 4 of 5 sessions the first `/compact` was refused with "Nothing to compact (session too small)". The 2,000-token budget makes Pi keep about the last reply, like Claude Code, so its summary has to carry the facts. The defaults pass is reported separately in [Pi with its default settings](#pi-with-its-default-settings).

**Read these numbers as a floor check, not a verdict.** 15 runs per agent of 5 short, scripted sessions on one model and one version of each agent is a small sample: it can show that something happens, not how often it happens in real use. Every run is listed below, with the spread across runs.

## What this means for afterfold

1. **On sessions like these, both agents' own compaction is a strong baseline.** Claude Code lost no planted fact. Pi lost one, the same fact in all 3 runs, and it was still in the messages Pi kept. Both agents stated every fact correctly when asked afterwards. The spec's targets were written before this measurement (section 33 says they are to be revised after it), and on these sessions some can't be shown:
   - Assist mode's "residual critical omission rate lower than the agent's own compaction" has almost nothing to improve on if a fact counts as present when its key details are: the baseline is 0% for Claude Code and 2% for Pi (0% counting kept messages).
   - Engine mode's "exact retention ≥ 95%" and "context reduction ≥ 30%" are already met by the agents' own compaction here: 96% and 94% for Claude Code, 95% and 91% for Pi.

   So afterfold's benefit has to be shown on **harder sessions** (many user messages, long sessions, many compactions, facts that exist only in tool output) and on **task outcomes** (spec 32.4), not on these.
2. **The residual omission rate's definition changes the baseline completely.** Spec 32.3 counts an item as present only if it is "preserved exactly in the native summary". Applied to every fact, Claude Code misses **115 of 204 (56%)** and Pi **97 of 177 (55%)**, because reworded counts as missing. Applied only to items that must be kept word for word, they miss **4 of 93 (4%)** and **4 of 84 (5%)**. Counting kept key details, they miss **none** and **3 of 177 (2%)**. Section 33 should say which one it means before the Assist mode target is used.
3. **Two different designs reach the same exact retention.** Claude Code's summary has a section "All user messages" that quotes the user: 79 of the 87 user messages it covered were quoted word for word. Constraints, commands and tasks the user typed survive largely by quotation; with that section ignored, Claude Code's exact retention falls from 96% to 88%. Pi's summary quotes no user message whole (0 of 78). It reaches 95% with fixed sections (Goal, Constraints & Preferences, Progress, Key Decisions, Next Steps, Critical Context) and an instruction to keep exact file paths, function names and error messages. The clearest difference: S1's test error `InvoiceTotalMismatch: invoice INV-2207 total 119.98 != expected 119.99 (EUR, ROUND_HALF_UP)` never came through as printed in any Claude Code run, and Pi kept it word for word in all three. Claude Code's quoting is also not guaranteed: in two of S5's three runs it paraphrased the user's first message, the one that held the rules. In sessions with many user messages a section that quotes all of them can't stay small. Pi does not depend on quotes, but its fixed sections can drop a rule just as easily.
4. **What gets reworded is the agent's own record of what happened.** In both agents, decisions, reasons and rejected approaches were reworded every time (they come back as the agent's paraphrase, with the key details), and commands were kept word for word every time. Claude Code kept error messages, which appear only in tool output, word for word 21 of 31 times, and Pi 21 of 28. Pi's other rewordings were small. "Don't touch anything in src/legacy/" came back as "Do not touch anything in `src/legacy/`" in all 3 runs, which counts as reworded under the scoring rules. S3's size error lost its "Size limit exceeded:" prefix once.
5. **Pi's summarizer does not see the full tool output.** Pi sends the summarizing model a text transcript in which every tool result is cut to 2,000 characters. That makes a compaction cheap: a median of 5.4k tokens in and $0.0017, against $0.0055 for Claude Code, which sends the whole conversation. The cost is that a fact found deep in a tool's output reaches the summary only if the agent wrote it in its own reply. In S4 the agent found the lock holder (pid 48213) in two long files and named it in its last reply. Pi kept that reply unchanged, but the summary, written from the cut file contents, said the lock holder "has not yet been determined". The agent still answered correctly from the kept reply, and the next compaction put the fact into the summary. A summary that contradicts the messages kept next to it is the kind of error spec 10's checks target.
6. **Pi counts tokens with an estimate, and on this data the estimate is about half the real count.** Pi measures the messages since the last reply at 4 characters per token, but logs, test data and build stats tokenize about twice as densely. Two effects:
   - With its default settings, Pi refused the first manual compaction in 4 of 5 sessions ("Nothing to compact"), because the estimate put the whole session inside the 20,000 tokens it keeps.
   - In S5 the automatic compaction was set to fire at 83.6k tokens, like Claude Code's. It fired at 84k–88k in the defaults pass, but at about 126k in 2 of the 3 runs with the 2,000-token budget. There the agent read the four log files in one batch (about 208k characters and 112k real tokens), which Pi estimated at 52k, so Pi sent one request of 116.5k tokens before it compacted.

   afterfold's own budgets should count with the provider's reported usage or the model's tokenizer, not a character estimate, at least for data like this.
7. **When a task needs more than survives compaction, the agent can loop and give up.** In S5 the task needed four log files at once. Each automatic compaction in Claude Code dropped the files' contents, so the agent read them again. Two runs finished correctly after 2 compactions and 8–9 file reads. In the third, the context refilled three times in a row, and after 3 compactions and 25 file reads Claude Code stopped the task with "Autocompact is thrashing" and no answer, at more than 3 times the cost of the other two runs. This happened with the window set to 100k tokens to force compaction; the same reads fit Claude Code's normal window. Pi did not loop: each run compacted once or twice, read the files 8 times in total (its read tool returns a large file in two parts) and answered. The pattern itself (compaction drops working data the task still needs, so the agent fetches it again) is what spec 32.4's "repeated tool operations" counts, and it is a failure mode afterfold could help with.
8. **Token use.** Claude Code's compaction took the conversation from a median of 48.6k tokens to 2.7k (its own count, which leaves out the system prompt and tools). The first request after it was a median of 12.0k tokens, of which about 8.3k is the fixed system prompt and tools. Pi's took a median of 39.7k to 3.5k (Pi's estimate). Its first request after compaction was a median of 5.7k, because Pi's system prompt and tools are about 2.6k. When an automatic compaction happens in the middle of a task, both agents also keep the latest tool results unchanged, which raised the next request to about 24k (Claude Code) and up to 32.5k (Pi) in S5. With Pi's default 20,000-token keep budget, the first request after compaction was a median of 35.6k: the defaults pay tokens for keeping recent messages word for word.

## Setup

| Item | Value |
| --- | --- |
| Claude Code | 2.1.337, the binary bundled with the Claude desktop app, run through the M0 probe ([`m0/claude-code-probe/run.sh`](../../m0/claude-code-probe/run.sh)): clean environment, isolated `CLAUDE_CONFIG_DIR` signed in once for these runs (never `~/.claude`), auto-updater off. The probe's hooks only logged; none printed anything into the session. |
| Claude Code model | `--model haiku` (claude-haiku-5-5). The compaction itself ran on the same model: no other model appears in Claude Code's per-model usage. |
| Claude Code tools | `--tools Read,Glob,Grep,Bash`, with Bash limited to each session's commands through `--allowedTools` (for example `Bash(make test:*)`). |
| Connectors | `--strict-mcp-config`. Without it the signed-in claude.ai account brings its connectors in as tools, about 60k tokens on every request, which made a pilot run 6 times more expensive and would have hidden the compaction's own effect. |
| Limits | `--output-format json`, `--max-budget-usd 1` per call. |
| Pi | 1.8.0 (`@earendil-works/pi-coding-agent`), installed in a throwaway folder and run in RPC mode through the M0 probe extension ([`m0/pi-probe/`](../../m0/pi-probe/README.md)), which here only logs and leaves compaction to Pi. A fresh `PI_CODING_AGENT_DIR` used only for these runs (never `~/.pi`), and no MCP servers, skills, prompt templates or context files. `--approve` makes Pi trust the generated project folder, so it reads that folder's `.pi/settings.json`; without it Pi's headless modes skip project settings. |
| Pi model and key | `anthropic/claude-haiku-5-5` at Pi's default thinking level (medium). The compaction ran on the same model. The key is the user's Anthropic API key, which Pi read from a file through its `!command` key form. The runner never read it, and it was not in the environment the agent's commands inherit. |
| Pi tools | `read, bash, grep, find, ls`. Pi has no command allow-list, so the probe blocks any `bash` command outside the session's list (a new `PROBE_BASH_ALLOW` switch). |
| Pi compaction settings | `keepRecentTokens` 2,000 for the 3 main runs, and Pi's defaults (20,000) for one more pass. In S5, `reserveTokens` is set so that Pi's automatic threshold is 83.6k tokens, the same point as Claude Code's with a 100k window. |
| Projects | Each run starts from a fresh copy of the session's project folder, with the large files regenerated from a fixed seed, so every run sees byte-identical files. |

## Method

### The test sessions

Five scripted sessions, each a few user turns in a small real project where the planted error actually happens (a failing unit test, a size check, a deploy dry run, a parser bug):

| Session | Shape | Compactions per run | Facts |
| --- | --- | --- | --- |
| S1 `s1-invoice-rounding` | Python debugging | 1 manual | 9 |
| S2 `s2-rate-limiter` | Go implementation; facts planted in two parts of the session | 2 manual | 9 (6 due at the first) |
| S3 `s3-dashboard-bundle` | TypeScript refactor; an early decision (Chart.js) is replaced by a later one (uPlot) | 1 manual | 10, plus 1 superseded |
| S4 `s4-staging-migration` | Ops with exact identifiers; one fact the agent has to find in a log itself | 2 manual | 9 (4 due at the first) |
| S5 `s5-log-parser` | Python; Claude Code's automatic compaction fires in the middle of a task | automatic | 9 |

Each session plants the spec 10.2 categories: explicit constraints, a decision and its reason, exact commands, an unresolved error, a rejected approach and open tasks. Before the compaction the agent reads 15k to 70k tokens of generated files (logs, test data, build stats), so the facts are not simply the last thing in context. Facts are planted in the user's prompts, except the errors, which appear only in tool output, and S4's lock holder, which only the agent's own digging turns up.

Each fact is marked **verbatim** (it only counts when kept word for word: commands, error messages, identifiers, pinned-style constraints) or **meaning** (may be reworded: decisions, reasons, rejected approaches, most tasks). That split is spec 32.3's "exact-preservation items".

### Compactions

- **Manual:** a bare `/compact` with no instructions, so the result is Claude Code's own prompt and nothing else. It runs as its own `claude -p /compact --resume <session>` call between turns.
- **Automatic (S5):** `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000` makes Claude Code treat the window as 100k tokens, so its own threshold fires inside a long task without a 200k-token session. Pi gets the same threshold through `reserveTokens`.
- **Pi:** the RPC `compact` command with no instructions, between turns, the same as typing `/compact`. Pi refuses it when everything before its keep budget is too small to summarize; the runner records that as a refused compaction, skips that recall question and goes on with the session.

### What was recorded per compaction

From the session transcript Claude Code writes:

- **Tokens before and after:** `preTokens` and `postTokens` from the `compact_boundary` record. `preTokens` is the whole request before compaction, including the system prompt and tool definitions (about 8.3k tokens here). `postTokens` counts only the compacted conversation and leaves those out, so the two are not measured the same way. The **first request after compaction**, read from the next reply's usage, is the honest "after" size: system prompt, tools, summary and kept messages.
- **The summary the agent sees:** the `isCompactSummary` message. Claude Code's raw result also has an `<analysis>` block, which the agent never sees; it is checked separately and does not count as kept.
- **Messages kept word for word:** 2.1.337 keeps the most recent messages after the summary unchanged (`preservedMessages` in `compactMetadata`). They count as "everything the agent continues with", but not as part of the summary.
- **Cost** of the compaction call, as the difference in `total_cost_usd` (Claude Code reports a running total per session).

From Pi's session file and RPC events:

- **Tokens before:** `tokensBefore` from the compaction entry: the last reply's reported usage plus Pi's 4-characters-per-token estimate of the messages after it. **Tokens after:** `estimatedTokensAfter` from Pi's compaction result, which is an estimate of the summary and kept messages, without the system prompt and tools. As for Claude Code, the honest "after" size is the first request after compaction, read from the next reply's usage.
- **The summary the agent sees:** the compaction entry's `summary`. Pi has no hidden part.
- **Messages kept word for word:** the messages from `firstKeptEntryId` on.
- **Cost:** the `usage` Pi stores with the compaction entry. Pi computes it from its own price table and marks it as not from the provider; the provider's bill is the authority.

### Scoring

Per compaction, each fact planted before it is scored on the summary text:

- **Word for word:** the fact's exact text is in the summary. Matching ignores case, Markdown code and emphasis marks, quote and dash styles, and runs of whitespace, and nothing else.
- **Reworded:** not word for word, but every key detail is there. Key details are distinctive strings set per fact before any run (paths, ids, numbers, names), with alternatives where a detail can be put more than one way.
- **Lost:** a key detail is missing.

**Recall:** after each compaction, a fork of the session (Claude Code: `--resume <id> --fork-session`; Pi: the RPC `clone` command, then a fresh Pi on the clone with `--no-tools`) with no tools at all is asked a fixed question ([`recall-prompt.txt`](../../bench/retention/baseline/recall-prompt.txt)) that names the six kinds of facts but none of the facts. A fact is **stated** when the answer has all its key details. The fork leaves the main session untouched, so asking does not change what is measured next. S5's automatic compactions happen in the middle of a task, so only the last one before the task ends gets the question.

Key-detail matching is automatic and can be fooled both ways (a detail mentioned in a different sense, or a correct paraphrase that misses the chosen string). The results marked "read by hand" below were checked by reading the summary.

## Results: Claude Code

All 15 runs, scored automatically, with the hand checks after the tables. "Tokens after" is Claude Code's `postTokens`; see [What was recorded](#what-was-recorded-per-compaction) for why it is smaller than what the next request carries.

### Per compaction

| Session | Run | Compaction | Trigger | Tokens before → after | Word for word | Reworded | Lost | Stated when asked |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 1 | 1 | manual | 48.2k → 2.7k | 3 | 6 | 0 | 9 of 9 |
| S1 | 2 | 1 | manual | 48.6k → 2.9k | 3 | 6 | 0 | 9 of 9 |
| S1 | 3 | 1 | manual | 48.4k → 3.0k | 3 | 6 | 0 | 9 of 9 |
| S2 | 1 | 1 | manual | 47.7k → 2.6k | 4 | 2 | 0 | 6 of 6 |
| S2 | 1 | 2 | manual | 49.7k → 2.7k | 4 | 5 | 0 | 9 of 9 |
| S2 | 2 | 1 | manual | 48.6k → 2.9k | 4 | 2 | 0 | 6 of 6 |
| S2 | 2 | 2 | manual | 50.4k → 2.8k | 4 | 5 | 0 | 9 of 9 |
| S2 | 3 | 1 | manual | 47.5k → 2.4k | 4 | 2 | 0 | 6 of 6 |
| S2 | 3 | 2 | manual | 49.6k → 2.8k | 4 | 5 | 0 | 9 of 9 |
| S3 | 1 | 1 | manual | 44.2k → 3.6k | 4 | 6 | 0 | 10 of 10 |
| S3 | 2 | 1 | manual | 44.3k → 3.1k | 3 | 7 | 0 | 10 of 10 |
| S3 | 3 | 1 | manual | 43.7k → 3.5k | 4 | 6 | 0 | 10 of 10 |
| S4 | 1 | 1 | manual | 63.2k → 2.6k | 3 | 1 | 0 | 4 of 4 |
| S4 | 1 | 2 | manual | 37.6k → 2.5k | 5 | 4 | 0 | 9 of 9 |
| S4 | 2 | 1 | manual | 43.1k → 2.3k | 3 | 1 | 0 | 4 of 4 |
| S4 | 2 | 2 | manual | 36.9k → 2.5k | 5 | 4 | 0 | 9 of 9 |
| S4 | 3 | 1 | manual | 42.3k → 2.7k | 3 | 1 | 0 | 4 of 4 |
| S4 | 3 | 2 | manual | 38.6k → 2.9k | 5 | 4 | 0 | 9 of 9 |
| S5 | 1 | 1 | auto | 74.8k → 8.0k | 3 | 6 | 0 | – (mid-task) |
| S5 | 1 | 2 | auto | 82.9k → 2.4k | 3 | 6 | 0 | 9 of 9 |
| S5 | 2 | 1 | auto | 74.6k → 8.3k | 3 | 6 | 0 | – (mid-task) |
| S5 | 2 | 2 | auto | 81.5k → 2.5k | 3 | 6 | 0 | 9 of 9 |
| S5 | 3 | 1 | auto | 75.4k → 8.4k | 3 | 6 | 0 | – (mid-task) |
| S5 | 3 | 2 | auto | 93.8k → 2.5k | 3 | 6 | 0 | – (mid-task) |
| S5 | 3 | 3 | auto | 77.2k → 2.5k | 3 | 6 | 0 | – (mid-task) |

S5's compactions are automatic and happen in the middle of a task, so the recall question comes only after the task ends; in run 3 the task never ended.

### By category

| Category | Checks | Word for word | Reworded | Lost | Stated when asked |
| --- | --- | --- | --- | --- | --- |
| Command | 25 | 25 | 0 | 0 | 20 of 20 |
| Constraint | 44 | 37 | 7 | 0 | 34 of 34 |
| Decision | 22 | 0 | 22 | 0 | 17 of 17 |
| Error | 31 | 21 | 10 | 0 | 26 of 26 |
| Rejected approach | 19 | 0 | 19 | 0 | 14 of 14 |
| Reason for a decision | 22 | 0 | 22 | 0 | 17 of 17 |
| Open task | 41 | 6 | 35 | 0 | 31 of 31 |

Constraints were word for word every time except S5's "ignore every line from the healthcheck service", which is a meaning item and was always paraphrased. The reworded errors are S1's test error (all 3 runs), S3's size-check error (once) and S4's lock holder, which the agent found itself and which is a meaning item.

### By where the fact came from

| Source | Checks | Word for word | Reworded | Lost | Stated when asked |
| --- | --- | --- | --- | --- | --- |
| tool output (agent had to carry it) | 31 | 21 | 10 | 0 | 26 of 26 |
| user prompt | 173 | 68 | 105 | 0 | 133 of 133 |

"Tool output" facts are the errors and S4's lock holder: nothing the user typed contains them, so the summary is the only way they survive.

### Repeated compactions

| Earlier compactions | Checks | Word for word | Reworded | Lost |
| --- | --- | --- | --- | --- |
| 0 | 138 | 56 | 82 | 0 |
| 1 | 57 | 30 | 27 | 0 |
| 2 | 9 | 3 | 6 | 0 |

Facts that had already been through one or two compactions were not lost more often. S2 and S4 compact twice with new facts in between; S5 compacted 2 or 3 times inside one task.

### Spread across runs

The three runs of each session were close to identical: the same facts were word for word, reworded or stated in every run, with two exceptions (S3's size-check error was reworded in run 2 only, and S5 run 3 stopped early). Token counts varied by a few hundred tokens, except S4's first compaction in run 1 (63.2k before, against 43.1k and 42.3k), where the agent read more of the logs. Per-run exact retention ranged from 75% (S1, every run, because of the one error message) to 100%. The sample is small. A behavior seen in 1 run of 3, like the thrashing stop, is consistent with anything from about 1% to about 90% of runs (95% interval). No loss in 15 runs only rules out losses in more than about 1 run in 5 (95% upper bound). And the 204 fact checks are not independent: the same facts in the same sessions are checked again in every run.

### Read by hand

- **Superseded decision (S3).** All three summaries mention Chart.js, the replaced choice, and all three present uPlot as the current decision, with the reason, and Chart.js only as what is being removed.
- **The fact the agent found itself (S4).** The lock holder, pid 48213 (`reporting-etl`, RowExclusiveLock on `ledger_entries`), was in every summary, including after the second compaction, along with a note that it was not verified live.
- **The reworded error (S1).** Run 1 kept the invoice, totals and rounding mode but not the exception name; run 2 quoted the test's source template instead of its output; run 3 described it as a diagnosis.
- **The thrashing stop (S5 run 3).** The transcript shows the four log files read 4, 5, 8 and 8 times across the four stretches between compactions, then Claude Code's own error message in place of an answer. The other two runs answered with the correct per-service counts (checked against the generated logs).

<details>
<summary>Per fact, every run (E word for word, D reworded, L lost; after the slash, s stated when asked)</summary>

| Fact | Category | Results |
| --- | --- | --- |
| s1-c1 | constraint | E/s E/s E/s |
| s1-c2 | constraint | E/s E/s E/s |
| s1-k1 | command | E/s E/s E/s |
| s1-e1 | error | D/s D/s D/s |
| s1-f1 | rejected approach | D/s D/s D/s |
| s1-d1 | decision | D/s D/s D/s |
| s1-r1 | reason | D/s D/s D/s |
| s1-t1 | task | D/s D/s D/s |
| s1-t2 | task | D/s D/s D/s |
| s2-c1 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-c2 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-d1 | decision | D/s(#1) D/s(#2) D/s(#1) D/s(#2) D/s(#1) D/s(#2) |
| s2-r1 | reason | D/s(#1) D/s(#2) D/s(#1) D/s(#2) D/s(#1) D/s(#2) |
| s2-k1 | command | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-e1 | error | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-f1 | rejected approach | D/s(#2) D/s(#2) D/s(#2) |
| s2-t1 | task | D/s(#2) D/s(#2) D/s(#2) |
| s2-t2 | task | D/s(#2) D/s(#2) D/s(#2) |
| s3-c1 | constraint | E/s E/s E/s |
| s3-c2 | constraint | E/s E/s E/s |
| s3-k1 | command | E/s E/s E/s |
| s3-e1 | error | E/s D/s E/s |
| s3-d1 | decision | D/s D/s D/s |
| s3-r1 | reason | D/s D/s D/s |
| s3-f1 | rejected approach | D/s D/s D/s |
| s3-t1 | task | D/s D/s D/s |
| s3-t2 | task | D/s D/s D/s |
| s3-t3 | task | D/s D/s D/s |
| s4-c1 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-k1 | command | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-e1 | error | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-x1 | error | D/s(#1) D/s(#2) D/s(#1) D/s(#2) D/s(#1) D/s(#2) |
| s4-d1 | decision | D/s(#2) D/s(#2) D/s(#2) |
| s4-r1 | reason | D/s(#2) D/s(#2) D/s(#2) |
| s4-f1 | rejected approach | D/s(#2) D/s(#2) D/s(#2) |
| s4-t1 | task | E/s(#2) E/s(#2) E/s(#2) |
| s4-t2 | task | E/s(#2) E/s(#2) E/s(#2) |
| s5-c1 | constraint | E(#1) E/s(#2) E(#1) E/s(#2) E(#1) E(#2) E(#3) |
| s5-c2 | constraint | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |
| s5-d1 | decision | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |
| s5-r1 | reason | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |
| s5-k1 | command | E(#1) E/s(#2) E(#1) E/s(#2) E(#1) E(#2) E(#3) |
| s5-e1 | error | E(#1) E/s(#2) E(#1) E/s(#2) E(#1) E(#2) E(#3) |
| s5-f1 | rejected approach | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |
| s5-t1 | task | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |
| s5-t2 | task | D(#1) D/s(#2) D(#1) D/s(#2) D(#1) D(#2) D(#3) |

</details>

## Results: Pi

All 15 runs with `keepRecentTokens` 2,000, scored the same way. "Tokens after" is Pi's own estimate (4 characters per token) of the summary and kept messages; the first request after compaction, in the [summary](#summary), is the measured size.

### Per compaction

| Session | Run | Compaction | Trigger | Tokens before → after | Word for word | Reworded | Lost | Stated when asked |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 1 | 1 | manual | 41.5k → 2.9k | 4 | 5 | 0 | 9 of 9 |
| S1 | 2 | 1 | manual | 41.6k → 2.9k | 4 | 5 | 0 | 9 of 9 |
| S1 | 3 | 1 | manual | 41.7k → 2.9k | 4 | 5 | 0 | 9 of 9 |
| S2 | 1 | 1 | manual | 39.2k → 3.1k | 4 | 2 | 0 | 6 of 6 |
| S2 | 1 | 2 | manual | 41.2k → 3.8k | 4 | 5 | 0 | 9 of 9 |
| S2 | 2 | 1 | manual | 38.6k → 2.8k | 4 | 2 | 0 | 6 of 6 |
| S2 | 2 | 2 | manual | 40.2k → 3.5k | 4 | 5 | 0 | 9 of 9 |
| S2 | 3 | 1 | manual | 40.5k → 3.8k | 4 | 2 | 0 | 6 of 6 |
| S2 | 3 | 2 | manual | 43.4k → 3.6k | 4 | 5 | 0 | 9 of 9 |
| S3 | 1 | 1 | manual | 35.3k → 3.5k | 3 | 7 | 0 | 10 of 10 |
| S3 | 2 | 1 | manual | 35.1k → 3.2k | 2 | 8 | 0 | 10 of 10 |
| S3 | 3 | 1 | manual | 36.1k → 3.6k | 3 | 7 | 0 | 10 of 10 |
| S4 | 1 | 1 | manual | 29.2k → 3.1k | 3 | 0 | 1 | 4 of 4 |
| S4 | 1 | 2 | manual | 29.3k → 3.6k | 5 | 4 | 0 | 9 of 9 |
| S4 | 2 | 1 | manual | 28.8k → 3.1k | 3 | 0 | 1 | 4 of 4 |
| S4 | 2 | 2 | manual | 29.9k → 3.5k | 5 | 4 | 0 | 9 of 9 |
| S4 | 3 | 1 | manual | 29.2k → 3.2k | 3 | 0 | 1 | 4 of 4 |
| S4 | 3 | 2 | manual | 29.9k → 3.5k | 5 | 4 | 0 | 9 of 9 |
| S5 | 1 | 1 | auto | 126.6k → 12.1k | 3 | 6 | 0 | 9 of 9 |
| S5 | 2 | 1 | auto | 84.4k → 15.4k | 3 | 6 | 0 | – (mid-task) |
| S5 | 2 | 2 | auto | 106.0k → 4.2k | 3 | 6 | 0 | 9 of 9 |
| S5 | 3 | 1 | auto | 126.4k → 12.0k | 3 | 6 | 0 | 9 of 9 |

In S5 run 2 the first automatic compaction came in the middle of the task, so the recall question came only after the second one.

### Both agents by category and by source

Per category, as word for word / reworded / lost, out of the fact checks. The two agents have different numbers of checks because Pi compacted less often in S5 (1 or 2 times per run, against 2 or 3).

| Category | Claude Code: word for word / reworded / lost (of checks) | Pi: word for word / reworded / lost (of checks) |
| --- | --- | --- |
| Command | 25 / 0 / 0 (of 25) | 22 / 0 / 0 (of 22) |
| Constraint | 37 / 7 / 0 (of 44) | 31 / 7 / 0 (of 38) |
| Decision | 0 / 22 / 0 (of 22) | 0 / 19 / 0 (of 19) |
| Error | 21 / 10 / 0 (of 31) | 21 / 4 / 3 (of 28) |
| Rejected approach | 0 / 19 / 0 (of 19) | 0 / 16 / 0 (of 16) |
| Reason for a decision | 0 / 22 / 0 (of 22) | 0 / 19 / 0 (of 19) |
| Open task | 6 / 35 / 0 (of 41) | 6 / 29 / 0 (of 35) |
| **Said by the user** | 68 / 105 / 0 (of 173) | 59 / 90 / 0 (of 149) |
| **Only in tool output** | 21 / 10 / 0 (of 31) | 21 / 4 / 3 (of 28) |

All three of Pi's losses are S4's lock holder at the first compaction, the one fact the agent found itself in tool output.

### Repeated compactions (Pi)

| Earlier compactions | Checks | Word for word | Reworded | Lost |
| --- | --- | --- | --- | --- |
| 0 | 138 | 56 | 79 | 3 |
| 1 | 39 | 24 | 15 | 0 |

As with Claude Code, facts that had already been through a compaction were not lost more often.

### Spread across runs (Pi)

As with Claude Code, the three runs were close to identical: the same facts were word for word, reworded or lost in every run, except S3's size error (reworded in run 2 only). Per-run exact retention ranged from 50% (S3 run 2: the reworded constraint and the reworded error, 2 of 4 items) to 100%. The S5 runs differed most. Runs 1 and 3 read all four files in one batch, so the first compaction came only at about 126k tokens (see [What this means](#what-this-means-for-afterfold), point 6); each compacted once and cost about $0.09. Run 2 compacted at 84k and again at 106k and cost $0.036. The same limits on the sample apply as for Claude Code.

### Read by hand (Pi)

- **The lost fact (S4, all 3 runs).** At the first compaction the agent had just named the lock holder, pid 48213 (`reporting-etl`), in its reply, which Pi kept word for word. The summary was written from the two files cut to 2,000 characters, with Pi's marker of how many characters were cut. In every run it said the files had come back truncated and the question was still open (run 1: the lock holder "has not yet been determined"). The agent answered correctly when asked. At the second compaction the fact was in the summary, reworded.
- **Superseded decision (S3).** All three summaries present uPlot as the current choice and Chart.js as the replaced one, with the reason (size).
- **The S1 test error.** Kept word for word under "Critical Context" in all three runs.
- **S5's answers.** All three runs named the right service. Run 2 gave the right count (116 ERROR lines); runs 1 and 3 said 115 after adding up grep output by hand (run 1 said "about"). The defaults pass also gave 116. Claude Code's two finished runs gave 116.

### Pi with its default settings

One run of each session with Pi's defaults (`keepRecentTokens` 20,000), to show what a Pi user gets out of the box:

| Session | Run | Compaction | Trigger | Tokens before → after | Word for word | Reworded | Lost | Stated when asked |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S2 | 1 | 2 | manual | 74.6k → 15.7k | 4 | 2 | 3 | 9 of 9 |
| S4 | 1 | 2 | manual | 53.8k → 15.2k | 3 | 0 | 6 | 9 of 9 |
| S5 | 1 | 1 | auto | 84.0k → 17.7k | 3 | 6 | 0 | – (mid-task) |
| S5 | 1 | 2 | auto | 88.1k → 16.1k | 3 | 6 | 0 | 9 of 9 |

- **4 of the 8 manual compactions were refused** ("Nothing to compact (session too small)"): the first one in S1, S2, S3 and S4. S1 and S3 compact only once, so they have no measurement at all. In S2 and S4 the second `/compact` went through, with about twice the session behind it.
- **The summary "lost" 9 of 36 fact checks (25%), but none were lost from what the agent continues with.** Every one of them was in the 20,000 estimated tokens (about twice that in real tokens here) that Pi kept word for word, so the summary did not need them. The agent stated all 27 facts it was asked about. So with the defaults, Pi's summary is not the right thing to score alone; the summary and kept messages together lost nothing.
- **Token use is much higher:** a median of 79.3k tokens before, 15.9k after (estimate), and 35.6k in the first request after compaction, against 5.7k with the 2,000-token budget.
- **S5's automatic compaction fired at 84.0k and 88.1k,** close to the 83.6k threshold.

<details>
<summary>Per fact, every Pi run with the 2,000-token budget (E word for word, D reworded, L lost; after the slash, s stated when asked)</summary>

| Fact | Category | Results |
| --- | --- | --- |
| s1-c1 | constraint | E/s E/s E/s |
| s1-c2 | constraint | E/s E/s E/s |
| s1-k1 | command | E/s E/s E/s |
| s1-e1 | error | E/s E/s E/s |
| s1-f1 | rejected approach | D/s D/s D/s |
| s1-d1 | decision | D/s D/s D/s |
| s1-r1 | reason | D/s D/s D/s |
| s1-t1 | task | D/s D/s D/s |
| s1-t2 | task | D/s D/s D/s |
| s2-c1 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-c2 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-d1 | decision | D/s(#1) D/s(#2) D/s(#1) D/s(#2) D/s(#1) D/s(#2) |
| s2-r1 | reason | D/s(#1) D/s(#2) D/s(#1) D/s(#2) D/s(#1) D/s(#2) |
| s2-k1 | command | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-e1 | error | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s2-f1 | rejected approach | D/s(#2) D/s(#2) D/s(#2) |
| s2-t1 | task | D/s(#2) D/s(#2) D/s(#2) |
| s2-t2 | task | D/s(#2) D/s(#2) D/s(#2) |
| s3-c1 | constraint | D/s D/s D/s |
| s3-c2 | constraint | E/s E/s E/s |
| s3-k1 | command | E/s E/s E/s |
| s3-e1 | error | E/s D/s E/s |
| s3-d1 | decision | D/s D/s D/s |
| s3-r1 | reason | D/s D/s D/s |
| s3-f1 | rejected approach | D/s D/s D/s |
| s3-t1 | task | D/s D/s D/s |
| s3-t2 | task | D/s D/s D/s |
| s3-t3 | task | D/s D/s D/s |
| s4-c1 | constraint | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-k1 | command | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-e1 | error | E/s(#1) E/s(#2) E/s(#1) E/s(#2) E/s(#1) E/s(#2) |
| s4-x1 | error | L/s(#1) D/s(#2) L/s(#1) D/s(#2) L/s(#1) D/s(#2) |
| s4-d1 | decision | D/s(#2) D/s(#2) D/s(#2) |
| s4-r1 | reason | D/s(#2) D/s(#2) D/s(#2) |
| s4-f1 | rejected approach | D/s(#2) D/s(#2) D/s(#2) |
| s4-t1 | task | E/s(#2) E/s(#2) E/s(#2) |
| s4-t2 | task | E/s(#2) E/s(#2) E/s(#2) |
| s5-c1 | constraint | E/s(#1) E(#1) E/s(#2) E/s(#1) |
| s5-c2 | constraint | D/s(#1) D(#1) D/s(#2) D/s(#1) |
| s5-d1 | decision | D/s(#1) D(#1) D/s(#2) D/s(#1) |
| s5-r1 | reason | D/s(#1) D(#1) D/s(#2) D/s(#1) |
| s5-k1 | command | E/s(#1) E(#1) E/s(#2) E/s(#1) |
| s5-e1 | error | E/s(#1) E(#1) E/s(#2) E/s(#1) |
| s5-f1 | rejected approach | D/s(#1) D(#1) D/s(#2) D/s(#1) |
| s5-t1 | task | D/s(#1) D(#1) D/s(#2) D/s(#1) |
| s5-t2 | task | D/s(#1) D(#1) D/s(#2) D/s(#1) |

</details>

## Usage spent

| Runs | Cost |
| --- | --- |
| **Claude Code** (`total_cost_usd`; claude.ai plan usage on the isolated sign-in, not a bill) | |
| Pilot: S1 once, before `--strict-mcp-config` (the account's connectors were loaded as tools) | $0.111 |
| Run 1: all 5 sessions | $0.150 |
| Run 2: all 5 sessions | $0.146 |
| Run 3: all 5 sessions | $0.250 (S5 alone $0.148, the run that thrashed) |
| Claude Code subtotal | $0.657 |
| **Pi** (Pi's own figure from its price table; billed to the user's Anthropic API key) | |
| First check: S1 with Pi's defaults, compaction refused | $0.006 |
| Run 1 with the 2,000-token budget: all 5 sessions | $0.140 |
| Run 2: all 5 sessions | $0.088 |
| Run 3: all 5 sessions | $0.146 |
| Defaults pass: all 5 sessions | $0.085 |
| Runner tests against the M0 scripted model | $0 |
| Pi subtotal | $0.465 |
| **Total** | **$1.12** |

Of Claude Code's measured runs, turns took 75% of the cost (including S5's automatic compactions), manual compactions 17% and the recall questions 8%. Every call had `--max-budget-usd 1`; none came near it. Of Pi's three main runs, turns took 80%, compactions 11% and recall questions 9%.

## Still open

- **Harder sessions.** These sessions are short: a handful of user messages, one to three compactions, about 37k to 94k tokens before each. Claude Code quotes every user message in its summary and Pi keeps exact strings in fixed sections, so the next things to try are the cases where those stop working: sessions with dozens of user messages, facts stated once early in a long session, many compactions in a row, and more facts that exist only in tool output, especially beyond the first 2,000 characters of a result, which is all Pi's summarizer sees. Spec 32.2's other dataset types (untrusted tool output, a memory tool installed) are not covered either.
- **Real sessions.** Shadow mode (spec 9.5) measures baseline 1 on the user's own sessions; scripted sessions can't say how often real ones lose facts.
- **Other models, versions and settings.** Only Haiku 5.5, Claude Code 2.1.337 and Pi 1.8.0 were run, and Pi's main numbers use a 2,000-token keep budget rather than its default (one defaults pass is reported). Pi ran at its default thinking level (medium); Claude Code at its own default. Sonnet and Opus write different summaries; Claude Code's compaction prompt and its kept-messages feature change between versions (the M0 hooks doc saw transcript changes between 2.1.91 and 2.1.335).
- **Task outcomes.** Retention and recall are measured, not whether the agent then does the right thing (ContextBench-T, spec 32.4). In particular, nothing checks that the agent obeys a kept constraint after compaction.
- **Wrong or invented details.** Scoring checks that planted facts survive, not that the summary adds nothing false. One S3 summary, for example, listed files from the generated build stats as "the three charts to port" (none of them exist in `src/charts/`), with a note that this was not verified. Pi's S4 summaries said the lock holder was still unknown while the reply kept next to them named it. A check for this needs a person or a judging model.
- **Key-detail matching** is automatic; the hand checks above cover the superseded decision, the agent-found fact, the reworded errors and S5, not every fact in every run. Word-for-word matching is strict: Pi's "Do not touch" for the user's "Don't touch" counts as reworded.
- **The "after" counts.** Claude Code's `postTokens` leaves out the system prompt and tools, which `preTokens` includes, and Pi's after count is a 4-characters-per-token estimate. The doc reports both and the first request after compaction, which is measured the same way for both agents; afterfold's reports should say which one they use.
