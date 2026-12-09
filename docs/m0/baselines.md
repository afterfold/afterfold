# M0: Baseline information loss and token use (the agents' own compaction)

Status: **Claude Code measured** on 2026-12-10 (2.1.337, Haiku 5.5, 5 test sessions run 3 times each). **Pi not measured yet**: it is blocked on the user's choice of provider and key for Pi (see [Pi](#pi-not-measured-yet)). This answers the Claude Code half of the Baselines item in [M0](../milestones/M0.md) and measures spec v0.5 baseline 1 ("the agent's own compaction", section 32.1) with the metrics of sections 32.3 and 32.5. The test sessions, planted facts and tools are in [`bench/retention/baseline/`](../../bench/retention/baseline/README.md), so ContextBench-R can replay them later.

## Summary

| Measure (spec 32.3, 32.5) | Claude Code 2.1.337, Haiku 5.5 | Pi 1.8.0 |
| --- | --- | --- |
| Sample | 5 sessions × 3 runs = 15 runs, 25 compactions (18 manual, 7 automatic), 204 fact checks | Not run: waiting for the user's choice of provider and key |
| Facts lost (a key detail missing from the summary) | **0 of 204** | – |
| Exact retention: items that must be kept word for word that were | **89 of 93 (96%)**; per run 75%–100% | – |
| Items that may be reworded (decisions, reasons, rejected approaches, most tasks) with key details kept | 111 of 111, every one reworded | – |
| Recall: facts the agent stated correctly when asked after compaction | **159 of 159** (20 compactions with a question) | – |
| Tokens before compaction, median (range) | 48.6k (36.9k–93.8k) | – |
| Tokens after compaction, Claude Code's count, median (range) | 2.7k (2.3k–8.4k): **94% smaller** (89%–97%) | – |
| First request after compaction (adds the ~8.3k system prompt and tools), median (range) | 12.0k (11.5k–24.3k) | – |
| Cost of one manual compaction, median (range) | $0.0055 ($0.0023–$0.0070) | – |
| Runs the agent could not finish | **1 of 15**: Claude Code stopped S5 run 3 with "Autocompact is thrashing" | – |
| Model cost of these measurements | $0.55, plus a $0.11 pilot | $0 (plumbing test only) |

**Read these numbers as a floor check, not a verdict.** 15 runs of 5 short, scripted sessions on one model and one version is a small sample: it can show that something happens, not how often it happens in real use. Every run is listed below, with the spread across runs.

## What this means for afterfold

1. **On sessions like these, Claude Code's own compaction is a strong baseline.** No planted fact lost a key detail, and the agent stated every fact correctly when asked afterwards, across all 15 runs. The spec's targets were written before this measurement (section 33 says they are to be revised after it), and on these sessions some can't be shown:
   - Assist mode's "residual critical omission rate lower than the agent's own compaction" has nothing to improve on if a fact counts as present when its key details are; the baseline here is 0%.
   - Engine mode's "exact retention ≥ 95%" and "context reduction ≥ 30%" are already met by Claude Code's own compaction here (96% and 94%). Pi still has to be measured against the same bar.

   So afterfold's benefit has to be shown on **harder sessions** (many user messages, long sessions, many compactions, facts that exist only in tool output) and on **task outcomes** (spec 32.4), not on these.
2. **The residual omission rate's definition changes the baseline completely.** Spec 32.3 counts an item as present only if it is "preserved exactly in the native summary". Applied to every fact, Claude Code misses **115 of 204 (56%)**, because reworded counts as missing; applied only to items that must be kept word for word, it misses **4 of 93 (4%)**; counting kept key details, it misses **none**. Section 33 should say which one it means before the Assist mode target is used.
3. **Why it does well: Claude Code's summary quotes the user.** Its summary has a section "All user messages", and it quoted 79 of the 87 user messages it covered word for word (every one of them in 17 of 25 compactions). Constraints, commands and tasks the user typed therefore survive largely by quotation. With that section ignored, the rest of the summary still kept the key details of all but 3 fact checks, but exact retention fell from 96% to 88%. Quoting is usual, not guaranteed: in two of S5's three runs the summary paraphrased the user's first message, the one that held the rules. In sessions with many messages a section that quotes all of them can't stay small, which is where this baseline is most likely to start losing things.
4. **What gets reworded is the agent's own record of what happened.** Decisions, reasons and rejected approaches were reworded every time (they come back as the agent's paraphrase, with the key details), commands were kept word for word every time, and error messages, which appear only in tool output, were exact 21 of 31 times. The clearest miss: S1's test error `InvoiceTotalMismatch: invoice INV-2207 total 119.98 != expected 119.99 (EUR, ROUND_HALF_UP)` never came through as printed in any run. The summaries kept the invoice and the numbers and dropped or rebuilt the rest, and in one run the agent said, when asked, that it no longer had the raw output. That is the gap spec 10's exact-preservation items target.
5. **When a task needs more than survives compaction, the agent can loop and give up.** In S5 the task needed four log files at once. Each automatic compaction dropped the files' contents, so the agent read them again. Two runs finished correctly after 2 compactions and 8–9 file reads. In the third, the context refilled three times in a row, and after 3 compactions and 25 file reads Claude Code stopped the task with "Autocompact is thrashing" and no answer, at more than 3 times the cost of the other two runs. This happened with the window set to 100k tokens to force compaction; the same reads fit Claude Code's normal window. The pattern itself (compaction drops working data the task still needs, the agent fetches it again) is what spec 32.4's "repeated tool operations" counts, and it is a failure mode afterfold could help with.
6. **Token use.** A compaction took the conversation from a median of 48.6k tokens to 2.7k (Claude Code's own count, which leaves out the system prompt and tools), and the first request after it was a median of 12.0k tokens, of which about 8.3k is the fixed system prompt and tools. One manual compaction cost a median of $0.0055 on Haiku 5.5. When an automatic compaction happens in the middle of a task, Claude Code also keeps the latest tool call and its result unchanged, which doubled the next request in S5 (to about 24k).

## Setup

| Item | Value |
| --- | --- |
| Claude Code | 2.1.337, the binary bundled with the Claude desktop app, run through the M0 probe ([`m0/claude-code-probe/run.sh`](../../m0/claude-code-probe/run.sh)): clean environment, isolated `CLAUDE_CONFIG_DIR` signed in once for these runs (never `~/.claude`), auto-updater off. The probe's hooks only logged; none printed anything into the session. |
| Model | `--model haiku` (claude-haiku-5-5). The compaction itself ran on the same model: no other model appears in Claude Code's per-model usage. |
| Tools | `--tools Read,Glob,Grep,Bash`, with Bash limited to each session's commands through `--allowedTools` (for example `Bash(make test:*)`). |
| Connectors | `--strict-mcp-config`. Without it the signed-in claude.ai account brings its connectors in as tools, about 60k tokens on every request, which made a pilot run 6 times more expensive and would have hidden the compaction's own effect. |
| Limits | `--output-format json`, `--max-budget-usd 1` per call. |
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
- **Automatic (S5):** `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000` makes Claude Code treat the window as 100k tokens, so its own threshold fires inside a long task without a 200k-token session.

### What was recorded per compaction

From the session transcript Claude Code writes:

- **Tokens before and after:** `preTokens` and `postTokens` from the `compact_boundary` record. `preTokens` is the whole request before compaction, including the system prompt and tool definitions (about 8.3k tokens here). `postTokens` counts only the compacted conversation and leaves those out, so the two are not measured the same way. The **first request after compaction**, read from the next reply's usage, is the honest "after" size: system prompt, tools, summary and kept messages.
- **The summary the agent sees:** the `isCompactSummary` message. Claude Code's raw result also has an `<analysis>` block, which the agent never sees; it is checked separately and does not count as kept.
- **Messages kept word for word:** 2.1.337 keeps the most recent messages after the summary unchanged (`preservedMessages` in `compactMetadata`). They count as "everything the agent continues with", but not as part of the summary.
- **Cost** of the compaction call, as the difference in `total_cost_usd` (Claude Code reports a running total per session).

### Scoring

Per compaction, each fact planted before it is scored on the summary text:

- **Word for word:** the fact's exact text is in the summary. Matching ignores case, Markdown code and emphasis marks, quote and dash styles, and runs of whitespace, and nothing else.
- **Reworded:** not word for word, but every key detail is there. Key details are distinctive strings set per fact before any run (paths, ids, numbers, names), with alternatives where a detail can be put more than one way.
- **Lost:** a key detail is missing.

**Recall:** after each compaction, a fork of the session (`--resume <id> --fork-session`) with no tools at all is asked a fixed question ([`recall-prompt.txt`](../../bench/retention/baseline/recall-prompt.txt)) that names the six kinds of facts but none of the facts. A fact is **stated** when the answer has all its key details. The fork leaves the main session untouched, so asking does not change what is measured next. S5's automatic compactions happen in the middle of a task, so only the last one before the task ends gets the question.

Key-detail matching is automatic and can be fooled both ways (a detail mentioned in a different sense, or a correct paraphrase that misses the chosen string). The results marked "read by hand" below were checked by reading the summary.

## Results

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

## Pi: not measured yet

The same five sessions are ready to run on Pi 1.8.0 with [`tools/run-pi.mjs`](../../bench/retention/baseline/tools/run-pi.mjs): Pi in RPC mode with the M0 probe extension set to leave compaction to Pi, the same tools and command allow-list (a new `PROBE_BASH_ALLOW` switch in the probe, since Pi has no allow-list of its own), `/compact` with no instructions, and Pi's threshold set so that the automatic compaction in S5 fires at the same 100k-token point as Claude Code's. Recall uses `clone` and a fresh Pi with `--no-tools`. The runner was tested end to end against the M0 scripted model, at no cost; that checks the plumbing only, not Pi's summaries.

**It was not run against a real model**, because that needs a provider and key, which only the user can choose; credentials on disk were not used. The decision needed:

> **Which provider, model and key should Pi use?** The suggestion is Anthropic's Haiku 5.5 (`anthropic/claude-haiku-5-5`, the same model as the Claude Code runs, so the two agents can be compared), signed in or keyed in a fresh `PI_CODING_AGENT_DIR` used only for these runs. Estimated cost: one pass of the 5 sessions cost $0.15 to $0.25 on Claude Code. Pi's runs make the same turns, and Pi keeps more recent messages after each compaction, so about $0.10–0.30 per pass and **about $0.30–0.90 for 3 runs**. Sonnet 5.5 would cost about 20 times as much (roughly $6–18).

What to expect from Pi, from its source and the M0 Pi probe (not measured): Pi keeps the last 20,000 tokens of messages unchanged by default (`keepRecentTokens`), so much more is kept word for word than in Claude Code, and its summary prompt has fixed sections (Goal, Constraints & Preferences, Progress, Key Decisions, Next Steps, Critical Context) and asks it to keep exact file paths, function names and error messages. It has no section that quotes every user message.

## Usage spent

| Runs | `total_cost_usd` |
| --- | --- |
| Pilot: S1 once, before `--strict-mcp-config` (the account's connectors were loaded as tools) | $0.111 |
| Run 1: all 5 sessions | $0.150 |
| Run 2: all 5 sessions | $0.146 |
| Run 3: all 5 sessions | $0.250 (S5 alone $0.148, the run that thrashed) |
| Pi: runner tests against the M0 scripted model | $0 |
| **Total** | **$0.657** (claude.ai plan usage on the isolated sign-in, not a bill) |

Of the measured runs' cost, turns took 75% (including S5's automatic compactions), manual compactions 17% and the recall questions 8%. Every call had `--max-budget-usd 1`; none came near it.

## Still open

- **Pi.** Not run; waiting for the user's choice of provider, model and key (see [Pi](#pi-not-measured-yet)). Until then the M0 Baselines item stays open.
- **Harder sessions.** These sessions are short: a handful of user messages, one to three compactions, about 37k to 94k tokens before each. Claude Code quotes every user message in its summary, so the next things to try are the cases where that stops working: sessions with dozens of user messages, facts stated once early in a long session, many compactions in a row, and more facts that exist only in tool output. Spec 32.2's other dataset types (untrusted tool output, a memory tool installed) are not covered either.
- **Real sessions.** Shadow mode (spec 9.5) measures baseline 1 on the user's own sessions; scripted sessions can't say how often real ones lose facts.
- **Other models and versions.** Only Haiku 5.5 and Claude Code 2.1.337 were run. Sonnet and Opus write different summaries; Claude Code's compaction prompt and its kept-messages feature change between versions (the M0 hooks doc saw transcript changes between 2.1.91 and 2.1.335).
- **Task outcomes.** Retention and recall are measured, not whether the agent then does the right thing (ContextBench-T, spec 32.4). In particular, nothing checks that the agent obeys a kept constraint after compaction.
- **Wrong or invented details.** Scoring checks that planted facts survive, not that the summary adds nothing false. One S3 summary, for example, listed files from the generated build stats as "the three charts to port" (none of them exist in `src/charts/`), with a note that this was not verified. A check for this needs a person or a judging model.
- **Key-detail matching** is automatic; the hand checks above cover the superseded decision, the agent-found fact, the reworded error and the thrashing run, not every fact in every run.
- **The `postTokens` definition.** Claude Code's "after" count leaves out the system prompt and tools, which `preTokens` includes. The doc reports both it and the first request after compaction; afterfold's reports should say which one they use.
