#!/usr/bin/env node
// Scores run.json files (from any agent's runner) against the sessions' planted facts.
//
// Usage: node score.mjs <run.json | runs dir> [...]
// Writes score.json next to each run.json and prints one line per compaction.
//
// Per compaction, every fact planted before it (and not superseded) gets:
//   summary:  "exact"   the fact's exact text is in the summary word for word (formatting ignored)
//             "details" not word for word, but every key detail (anchor group) is there
//             "lost"    a key detail is missing from the summary
//   hidden_only: true when a fact lost from the summary is in text the agent never sees
//             (Claude Code's <analysis> block)
//   context:  the same check on everything the agent continues with (summary plus messages the
//             agent kept word for word, such as Pi's kept messages or Claude Code's preserved ones)
//   outside_user_quotes: the summary check again with Claude Code's "All user messages" section
//             removed (that section quotes every user prompt word for word); shows how much
//             retention rests on that one section. Same as summary when there is no such section.
//   recall:   "stated" when the agent's answer to the recall question has every key detail,
//             else "not stated"; null when no recall question followed this compaction
import fs from "node:fs";
import path from "node:path";
import { anchorsMatch, factState, loadSession, normalize } from "./lib.mjs";

const inputs = process.argv.slice(2);
if (!inputs.length) { console.error("usage: node score.mjs <run.json | runs dir> ..."); process.exit(2); }

for (const file of inputs.flatMap(findRuns)) {
  const run = JSON.parse(fs.readFileSync(file, "utf8"));
  const score = scoreRun(run);
  fs.writeFileSync(path.join(path.dirname(file), "score.json"), JSON.stringify(score, null, 2) + "\n");
  for (const c of score.compactions) {
    const t = c.totals;
    console.log(`${run.agent} ${run.agent_version} ${run.session} rep${run.rep} #${c.n} ${c.trigger}: ` +
      `exact ${t.exact}, details ${t.details}, lost ${t.lost} of ${t.facts}; recall ${t.recall_stated ?? "-"}/${t.facts}; ` +
      `tokens ${c.pre_tokens} -> ${c.post_tokens}`);
  }
}

function scoreRun(run) {
  const session = loadSession(run.session);
  const order = session.steps.map((s) => s.id);
  const active = session.facts.filter((f) => f.status !== "superseded");
  const superseded = session.facts.filter((f) => f.status === "superseded");
  // A fact is due at a compaction if it was planted before it. An automatic compaction happens
  // inside a turn, after that turn's prompt, so facts planted in that same turn count too.
  const before = (f, c) => (c.trigger === "auto" ? order.indexOf(f.planted_in) <= order.indexOf(c.step) : order.indexOf(f.planted_in) < order.indexOf(c.step));
  // A compaction the agent refused (Pi: "Nothing to compact") changed nothing; it is reported, not scored.
  const refused = run.compactions.filter((c) => c.refused).map((c) => ({ n: c.n, step: c.step, reason: c.refused }));
  const compactions = run.compactions.filter((c) => !c.refused).map((c) => {
    const at = order.indexOf(c.step);
    const due = active.filter((f) => before(f, c));
    const context = [c.summary, c.preserved_messages].filter(Boolean).join("\n");
    const noQuotes = withoutUserQuotes(c.summary);
    const facts = due.map((f) => {
      const summary = factState(f, c.summary);
      return {
        id: f.id,
        category: f.category,
        preservation: f.preservation,
        source: f.source ?? "user",
        compactions_survived_before: run.compactions.filter((p) => p.n < c.n && before(f, p)).length,
        summary,
        outside_user_quotes: factState(f, noQuotes),
        hidden_only: summary === "lost" && c.not_seen_by_agent ? anchorsMatch(f, c.not_seen_by_agent) : false,
        context: factState(f, context),
        recall: c.recall_answer == null ? null : anchorsMatch(f, c.recall_answer) ? "stated" : "not stated",
      };
    });
    const count = (pred) => facts.filter(pred).length;
    // User prompts sent before this compaction, and how many the summary quotes whole.
    const prompts = session.steps.filter((s, i) => s.type === "turn" && s.prompt && (c.trigger === "auto" ? i <= at : i < at));
    const normSummary = normalize(c.summary);
    const quoted = prompts.filter((s) => normSummary.includes(normalize(s.prompt))).length;
    return {
      n: c.n,
      step: c.step,
      trigger: c.trigger,
      pre_tokens: c.pre_tokens,
      post_tokens: c.post_tokens,
      fixed_request_tokens: c.fixed_request_tokens ?? null,
      next_request_input_tokens: c.next_request_input_tokens ?? null,
      recall_request_input_tokens: c.recall_request_input_tokens ?? null,
      summary_chars: c.summary_chars,
      user_prompts: prompts.length,
      user_prompts_quoted_whole: quoted,
      compaction_cost_usd: c.compaction_cost_usd ?? null,
      totals: {
        facts: facts.length,
        exact: count((f) => f.summary === "exact"),
        details: count((f) => f.summary === "details"),
        lost: count((f) => f.summary === "lost"),
        verbatim_items: count((f) => f.preservation === "verbatim"),
        verbatim_exact: count((f) => f.preservation === "verbatim" && f.summary === "exact"),
        hidden_only: count((f) => f.hidden_only),
        context_lost: count((f) => f.context === "lost"),
        lost_outside_user_quotes: count((f) => f.outside_user_quotes === "lost"),
        has_user_quote_section: noQuotes !== c.summary,
        recall_stated: c.recall_answer == null ? null : count((f) => f.recall === "stated"),
      },
      facts,
      // Superseded facts are not scored as kept or lost; this only flags that the old value is
      // still mentioned, which then needs a human to check whether it is presented as current.
      superseded_mentioned: superseded.filter((f) => before(f, c)).map((f) => ({ id: f.id, in_summary: anchorsMatch(f, c.summary) })),
    };
  });
  return { agent: run.agent, agent_version: run.agent_version, model: run.model, session: run.session, rep: run.rep, config: run.config ?? null, cost_usd: run.cost_usd, stopped_early: run.stopped_early ?? null, refused_compactions: refused, compactions };
}

// Claude Code's summary has a numbered section "All user messages:" (section 6 in 2.1.x).
function withoutUserQuotes(summary) {
  const text = String(summary ?? "");
  const m = text.match(/\n[ \t]*\d+\.[ \t]*All user messages:?[^\n]*\n/i);
  if (!m) return text;
  const start = m.index;
  const rest = text.slice(start + m[0].length);
  const next = rest.search(/\n[ \t]*\d+\.[ \t]+[A-Z][^\n]*:/);
  return text.slice(0, start) + (next >= 0 ? rest.slice(next) : "");
}

function findRuns(p) {
  if (fs.statSync(p).isFile()) return [p];
  const out = [];
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const q = path.join(p, e.name);
    if (e.isDirectory() && e.name !== "project") out.push(...findRuns(q));
    else if (e.name === "run.json") out.push(q);
  }
  return out.sort();
}
