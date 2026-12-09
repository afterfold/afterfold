# Baseline retention fixtures (M0, spec baseline 1)

Small, reproducible test sessions that plant known facts, force the agent's **own** compaction, and check which facts the agent still has afterwards. They measure spec baseline 1 ("the agent's own compaction", section 32.1) for Claude Code and Pi. Results: [docs/m0/baselines.md](../../../docs/m0/baselines.md).

The session files and the fact format are agent-neutral, so ContextBench-R (spec sections 10.7 and 32, `bench/retention/`) can replay the same sessions later against afterfold's Assist and Engine modes.

## What's here

| Path | Purpose |
| --- | --- |
| `sessions/<id>/session.json` | One test session: the scripted user turns, where compactions happen, where the recall question is asked, the files to generate, and the planted facts with their match rules. |
| `sessions/<id>/project/` | The small starting repository the agent works in. Each project produces its planted error for real (a failing unit test, a size check, a dry run, a parser bug). |
| `recall-prompt.txt` | The fixed question asked after each compaction, in a forked copy of the session with no tools. It names the six kinds of facts but never the facts themselves. |
| `tools/lib.mjs` | Loads sessions, builds a session's project (copies `project/`, writes the generated files from a seeded generator, so every run gets byte-identical files), and matches facts against text. |
| `tools/run-claude-code.mjs` | Runs sessions through Claude Code with the M0 probe (`m0/claude-code-probe`) and writes `run.json` per run. |
| `tools/run-pi.mjs` | The same for Pi, in RPC mode with the M0 probe extension (`m0/pi-probe`) set to leave compaction to Pi. `--stub` runs it against the M0 scripted model to test the plumbing at no cost. |
| `tools/score.mjs` | Scores `run.json` files against the planted facts and writes `score.json`. |
| `tools/report.mjs` | Adds scored runs up into the tables in the baselines doc. |

## The sessions

| Session | Shape | Compactions | Facts |
| --- | --- | --- | --- |
| `s1-invoice-rounding` | Python debugging | 1 manual | 9 |
| `s2-rate-limiter` | Go implementation, facts in two segments | 2 manual | 9 |
| `s3-dashboard-bundle` | TypeScript refactor; an early decision is replaced by a later one | 1 manual | 10 (+1 superseded) |
| `s4-staging-migration` | Ops, exact identifiers; one fact must be dug out of a log by the agent | 2 manual | 9 |
| `s5-log-parser` | Python; the agent's automatic compaction fires in the middle of a task | automatic (Claude Code 2.1.337 compacted twice in the same task) | 9 |

Every session plants explicit constraints, a decision and its reason, exact commands, an unresolved error, a rejected approach and open tasks (spec section 10.2 categories), then has the agent read 15k to 25k tokens of generated files before the compaction, so the facts are not simply the last thing in context.

## Fact format

```json
{ "id": "s1-k1", "category": "command", "preservation": "verbatim", "planted_in": "t2", "source": "user",
  "text": "make test TEST_ARGS='-k totals' is the only test invocation that works on this machine.",
  "exact": "make test TEST_ARGS='-k totals'",
  "anchors": [["-k totals"]] }
```

- `category`: one of spec 10.2's categories (`constraint`, `decision`, `rationale`, `command`, `error`, `task`, `failed_approach`).
- `preservation`: `verbatim` for items that only count when kept word for word (commands, error messages, identifiers, pinned-style constraints), `meaning` for items that may be reworded.
- `source`: `user` (said in a prompt) or `tool` (appears only in a tool's output; the agent has to carry it forward itself).
- `exact`: the string that must appear word for word. Matching ignores case, Markdown code and emphasis marks, quote and dash styles, and runs of whitespace, nothing else.
- `anchors`: the key details. Every group must match; any alternative within a group may. They are deliberately distinctive (paths, ids, numbers) so they do not match by chance.
- `status: "superseded"` marks a fact that a later one replaces. It is not scored as kept or lost; the report only flags when it is still mentioned, for a person to check whether it is presented as current.

Per compaction, each fact planted before it is scored as **exact** (word for word), **details** (reworded, key details kept) or **lost** (a key detail missing), on the summary alone and on everything the agent continues with (summary plus messages kept word for word). The same summary check is repeated with Claude Code's "All user messages" section removed, to show how much rests on that section, and each compaction records how many of the user's prompts the summary quotes whole. The recall answer is scored **stated** or **not stated** on the anchors. Anchor checks are automatic and can be fooled; the baselines doc says which results were also read by hand.

## Running

Claude Code (needs a signed-in, isolated config; never the user's `~/.claude`):

```bash
S=/tmp/afterfold-baseline; mkdir -p "$S/claude-config"
CLAUDE_CONFIG_DIR="$S/claude-config" claude auth login      # once, in a terminal
node tools/run-claude-code.mjs --bin "$(command -v claude)" --scratch "$S" --out "$S/runs" --rep 1
node tools/score.mjs "$S/runs" && node tools/report.mjs "$S/runs"
```

Each invocation gets `--tools Read,Glob,Grep,Bash`, the session's `--allowedTools` command rule, `--strict-mcp-config` (a signed-in claude.ai account otherwise brings its connectors in as tools, about 60k tokens per request), `--model haiku` and `--max-budget-usd 1`. Manual compactions are a bare `/compact`, with no instructions and no hook output.

Pi (needs a Pi install in a throwaway folder, see `m0/pi-probe/README.md`, and an agent dir with a provider the user chose):

```bash
PI_CLI=<pi>/dist/bundle/cli.js node tools/run-pi.mjs --out "$S/runs" --stub --sessions s1-invoice-rounding   # $0 plumbing test
PI_CLI=<pi>/dist/bundle/cli.js node tools/run-pi.mjs --out "$S/runs" --agent-dir <PI_CODING_AGENT_DIR> --model anthropic/claude-haiku-5-5 --keep-recent 2000 --rep 1
PI_CLI=<pi>/dist/bundle/cli.js node tools/run-pi.mjs --out "$S/runs-pi-defaults" --agent-dir <PI_CODING_AGENT_DIR> --model anthropic/claude-haiku-5-5 --rep 1
```

- **Credentials.** Sign in with `/login` in Pi started with `PI_CODING_AGENT_DIR` set to a fresh folder, or point that folder's `auth.json` at a key file through Pi's `!command` form, for example `{"anthropic": {"type": "api_key", "key": "!sh /path/read-key.sh"}}`, where the script prints the key from a `.env` file. Pi then holds the key only in memory: it is not in the environment that the agent's commands inherit, and the runner never reads it.
- **`--keep-recent`.** Pi keeps the most recent `keepRecentTokens` (default 20,000, estimated at 4 characters per token) unchanged and summarizes only what comes before. These sessions' test data tokenizes about twice as densely as that estimate, so with the default most of them fit inside the kept part and Pi refuses `/compact` ("Nothing to compact"). The runner records that as a refused compaction and skips that recall question. `--keep-recent 2000` makes Pi keep about the last reply, like Claude Code, so the summary has to carry the facts.
- **`--approve`.** The runner starts Pi with `--approve` so it trusts the generated project folder and reads its `.pi/settings.json` (the keep budget and the automatic-compaction threshold). Without it, Pi's headless modes skip project settings.

Run folders hold full transcripts, local paths and request data. Keep them out of the repository.
