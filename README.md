# afterfold

**Context you can verify.**

afterfold is an open-source, local-first context reliability layer for AI coding agents. It keeps a ledger of what matters in a coding session, guides or replaces compaction, checks what survived, restores what didn't, and retrieves the original when needed.

> **Status: pre-release, milestone M0 (technical feasibility).** Nothing here is usable yet. The CLI prints its version and help, and every other command reports that it isn't implemented. See [docs/milestones/M0.md](docs/milestones/M0.md) for what M0 has to prove.

## Why

Coding agents summarize older conversation to free up their context window, and those summaries drop things later steps depend on: user constraints, rejected approaches, exact commands, decisions and the reasons for them. Nobody can check what survived.

afterfold treats context as structured information instead of one blob to summarize:

- **Store** the original session information outside the context window.
- **Compact** with different strategies for different kinds of information, or guide the agent's own compaction where it can't be replaced.
- **Audit** which tracked items survived compaction, and say how much of the session the audit covered.
- **Recover** what compaction dropped and still matters, within a fixed budget.
- **Recall** exact historical information on demand, with its source.
- **Guard** tool calls against constraints the user pinned (v0.2).
- **Evaluate** every approach with a reproducible benchmark (ContextBench).

Design rule: deterministic wherever possible, model-assisted where it measurably helps, verifiable throughout. The default profile makes no model calls, and every new install starts in shadow mode, which reports what afterfold would do without changing anything the agent sees.

## Planned integrations

| Agent | Mode | What afterfold does |
| --- | --- | --- |
| Claude Code | Assist | Guides native compaction, audits the summary, injects recovered context through hooks |
| Pi | Engine | Replaces compaction with its own, audited and repaired before Pi sees it |

## Repository layout

The layout follows the specification; directories appear as code lands in them.

```
cmd/afterfold/        CLI entry point
internal/             core engine: store, ledger, classification, compaction, audit,
                      recovery, recall, delivery, enforcement, intelligence, ...
adapters/claude-code/ hooks, skill and slash commands (Assist mode)
adapters/pi/          TypeScript extension (Engine mode)
bench/                ContextBench-R (retention) and ContextBench-T (task)
policies/             default compaction policies (TOML)
packaging/            distribution packages (npm, ...)
schemas/ fixtures/ tests/ docs/
```

## Building

Requires Go (see `go.mod` for the version).

```bash
go build ./cmd/afterfold
./afterfold version
```

## License

Apache License 2.0. See [LICENSE](LICENSE).
