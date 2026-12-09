#!/usr/bin/env node
// Adds up scored runs into the tables used in docs/m0/baselines.md.
//
// Usage: node report.mjs <runs dir> [--json out.json]
// Reads every score.json under <runs dir> (run score.mjs first) and prints Markdown.
import fs from "node:fs";
import path from "node:path";

const root = process.argv[2];
if (!root) { console.error("usage: node report.mjs <runs dir> [--json out.json]"); process.exit(2); }
const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;

const scores = find(root).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
const groups = new Map();
for (const s of scores) {
  const key = `${s.agent} ${s.agent_version} (${s.model})${s.config ? `, ${s.config}` : ""}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(s);
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); if (!v.length) return null; const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const range = (xs) => { const v = xs.filter((x) => x != null); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
const k = (n) => (n == null ? "–" : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const out = [];
const json = {};

for (const [key, runs] of groups) {
  const comps = runs.flatMap((r) => r.compactions.map((c) => ({ ...c, session: r.session, rep: r.rep })));
  const facts = comps.flatMap((c) => c.facts.map((f) => ({ ...f, session: c.session, rep: c.rep, n: c.n })));
  const tally = (list) => ({
    checks: list.length,
    exact: list.filter((f) => f.summary === "exact").length,
    details: list.filter((f) => f.summary === "details").length,
    lost: list.filter((f) => f.summary === "lost").length,
    hidden_only: list.filter((f) => f.hidden_only).length,
    context_lost: list.filter((f) => f.context === "lost").length,
    lost_outside_quotes: list.filter((f) => f.outside_user_quotes === "lost").length,
    meaning: list.filter((f) => f.preservation === "meaning").length,
    meaning_kept: list.filter((f) => f.preservation === "meaning" && f.summary !== "lost").length,
    verbatim_details: list.filter((f) => f.preservation === "verbatim" && f.summary === "details").length,
    verbatim: list.filter((f) => f.preservation === "verbatim").length,
    verbatim_exact: list.filter((f) => f.preservation === "verbatim" && f.summary === "exact").length,
    verbatim_exact_outside_quotes: list.filter((f) => f.preservation === "verbatim" && f.outside_user_quotes === "exact").length,
    recall_asked: list.filter((f) => f.recall != null).length,
    recall_stated: list.filter((f) => f.recall === "stated").length,
  });
  const t = tally(facts);
  const pre = comps.map((c) => c.pre_tokens), post = comps.map((c) => c.post_tokens);
  const reduction = comps.filter((c) => c.pre_tokens && c.post_tokens).map((c) => 1 - c.post_tokens / c.pre_tokens);
  const perRunLost = runs.map((r) => { const f = r.compactions.flatMap((c) => c.facts); return f.length ? f.filter((x) => x.summary === "lost").length / f.length : null; });
  const perRunExact = runs.map((r) => { const f = r.compactions.flatMap((c) => c.facts).filter((x) => x.preservation === "verbatim"); return f.length ? f.filter((x) => x.summary === "exact").length / f.length : null; });
  const cost = runs.reduce((a, r) => a + (r.cost_usd ?? 0), 0);

  out.push(`## ${key}`, "");
  out.push(`${new Set(runs.map((r) => r.session)).size} sessions, ${runs.length} runs, ${comps.length} compactions (${comps.filter((c) => c.trigger === "manual").length} manual, ${comps.filter((c) => c.trigger === "auto").length} auto), ${t.checks} fact checks. Total cost $${cost.toFixed(3)}.`, "");
  out.push("| Measure | Result |", "| --- | --- |");
  out.push(`| Facts lost from the summary (key detail missing) | ${t.lost} of ${t.checks} (${pct(t.lost, t.checks)}) |`);
  out.push(`| ...of those, still in text the agent never sees | ${t.hidden_only} |`);
  out.push(`| Facts lost from everything the agent continues with | ${t.context_lost} of ${t.checks} (${pct(t.context_lost, t.checks)}) |`);
  out.push(`| Exact retention: verbatim items kept word for word | ${t.verbatim_exact} of ${t.verbatim} (${pct(t.verbatim_exact, t.verbatim)}) |`);
  out.push(`| Verbatim items kept only reworded | ${t.verbatim_details} of ${t.verbatim} |`);
  out.push(`| Meaning items (decisions, reasons, rejected approaches, tasks) with key details kept | ${t.meaning_kept} of ${t.meaning} (${pct(t.meaning_kept, t.meaning)}) |`);
  out.push(`| Facts lost if the quoted "All user messages" section is ignored | ${t.lost_outside_quotes} of ${t.checks} (${pct(t.lost_outside_quotes, t.checks)}) |`);
  out.push(`| Verbatim items word for word if that section is ignored | ${t.verbatim_exact_outside_quotes} of ${t.verbatim} (${pct(t.verbatim_exact_outside_quotes, t.verbatim)}) |`);
  const allQuoted = comps.filter((c) => c.user_prompts && c.user_prompts_quoted_whole === c.user_prompts).length;
  out.push(`| Compactions whose summary quotes every user message whole | ${allQuoted} of ${comps.length} (prompts quoted: ${comps.reduce((a, c) => a + (c.user_prompts_quoted_whole ?? 0), 0)} of ${comps.reduce((a, c) => a + (c.user_prompts ?? 0), 0)}) |`);
  out.push(`| Stated correctly when asked after compaction | ${t.recall_stated} of ${t.recall_asked} (${pct(t.recall_stated, t.recall_asked)}) |`);
  out.push(`| Tokens before compaction, median (range) | ${k(med(pre))} (${range(pre)?.map(k).join("–")}) |`);
  out.push(`| Tokens after compaction, median (range) | ${k(med(post))} (${range(post)?.map(k).join("–")}) |`);
  out.push(`| Context reduction, median (range) | ${pct(med(reduction), 1)} (${range(reduction)?.map((x) => pct(x, 1)).join("–")}) |`);
  const nextReq = comps.map((c) => c.next_request_input_tokens), compCost = comps.map((c) => c.compaction_cost_usd);
  out.push(`| First request after compaction (system prompt, tools, summary, kept messages), median (range) | ${k(med(nextReq))} (${range(nextReq)?.map(k).join("–")}) |`);
  out.push(`| Cost of one compaction, median (range) | $${med(compCost)?.toFixed(4)} ($${range(compCost)?.map((x) => x.toFixed(4)).join("–$")}) |`);
  out.push(`| Share lost per run, range | ${range(perRunLost)?.map((x) => pct(x, 1)).join("–")} |`);
  out.push(`| Exact retention per run, range | ${range(perRunExact)?.map((x) => pct(x, 1)).join("–")} |`);
  const refusedAll = runs.flatMap((r) => (r.refused_compactions ?? []).map((x) => `${r.session} run ${r.rep} at ${x.step}`));
  if (refusedAll.length) out.push(`| Compactions the agent refused ("Nothing to compact") | ${refusedAll.length}: ${refusedAll.join("; ")} |`);
  const stopped = runs.filter((r) => r.stopped_early);
  out.push(`| Runs the agent stopped early | ${stopped.length} of ${runs.length}${stopped.map((r) => `; ${r.session} run ${r.rep} at ${r.stopped_early.step}: "${r.stopped_early.error.split(/[.:]/)[0]}"`).join("")} |`);
  out.push("");

  out.push("Per compaction:", "", "| Session | Run | # | Trigger | Tokens before → after | Word for word | Reworded | Lost | Stated when asked |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const c of comps.sort((a, b) => a.session.localeCompare(b.session) || a.rep - b.rep || a.n - b.n)) {
    out.push(`| ${c.session} | ${c.rep} | ${c.n} | ${c.trigger} | ${k(c.pre_tokens)} → ${k(c.post_tokens)} | ${c.totals.exact} | ${c.totals.details} | ${c.totals.lost} | ${c.totals.recall_stated ?? "–"} of ${c.totals.facts} |`);
  }
  out.push("");

  out.push("By category:", "", "| Category | Checks | Word for word | Reworded | Lost | Stated when asked |", "| --- | --- | --- | --- | --- | --- |");
  const cats = [...new Set(facts.map((f) => f.category))].sort();
  for (const cat of cats) {
    const c = tally(facts.filter((f) => f.category === cat));
    out.push(`| ${cat} | ${c.checks} | ${c.exact} | ${c.details} | ${c.lost} | ${c.recall_stated} of ${c.recall_asked} |`);
  }
  out.push("");

  out.push("By where the fact came from:", "", "| Source | Checks | Word for word | Reworded | Lost | Stated when asked |", "| --- | --- | --- | --- | --- | --- |");
  for (const src of [...new Set(facts.map((f) => f.source ?? "user"))].sort()) {
    const c = tally(facts.filter((f) => (f.source ?? "user") === src));
    out.push(`| ${src === "tool" ? "tool output (agent had to carry it)" : "user prompt"} | ${c.checks} | ${c.exact} | ${c.details} | ${c.lost} | ${c.recall_stated} of ${c.recall_asked} |`);
  }
  out.push("");

  out.push("By number of compactions the fact had already been through:", "", "| Earlier compactions | Checks | Word for word | Reworded | Lost |", "| --- | --- | --- | --- | --- |");
  for (const d of [...new Set(facts.map((f) => f.compactions_survived_before))].sort()) {
    const c = tally(facts.filter((f) => f.compactions_survived_before === d));
    out.push(`| ${d} | ${c.checks} | ${c.exact} | ${c.details} | ${c.lost} |`);
  }
  out.push("");

  // Per fact across runs: E = word for word, D = key details reworded, L = lost; the letter after
  // the slash is the recall answer (s = stated, n = not stated).
  out.push("Per fact (one letter per run and compaction: E word for word, D reworded, L lost; recall after the slash: s stated, n not):", "", "| Fact | Category | Results |", "| --- | --- | --- |");
  const ids = [...new Set(facts.map((f) => `${f.session}|${f.id}`))];
  for (const id of ids) {
    const [session, fid] = id.split("|");
    const list = facts.filter((f) => f.session === session && f.id === fid).sort((a, b) => a.rep - b.rep || a.n - b.n);
    const cells = list.map((f) => `${f.summary[0].toUpperCase()}${f.recall ? "/" + (f.recall === "stated" ? "s" : "n") : ""}${f.n > 1 || list.some((x) => x.n > 1) ? `(#${f.n})` : ""}`);
    out.push(`| ${fid} | ${list[0].category} | ${cells.join(" ")} |`);
  }
  out.push("");
  json[key] = { totals: t, runs: runs.length, compactions: comps.length, cost_usd: cost, tokens_before: { median: med(pre), range: range(pre) }, tokens_after: { median: med(post), range: range(post) } };
}

console.log(out.join("\n"));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(json, null, 2) + "\n");

function find(p) {
  const res = [];
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const q = path.join(p, e.name);
    if (e.isDirectory() && e.name !== "project") res.push(...find(q));
    else if (e.name === "score.json") res.push(q);
  }
  return res.sort();
}
