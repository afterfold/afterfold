#!/usr/bin/env node
// Runs baseline sessions through Claude Code's own compaction and records, per compaction,
// what the agent continues with. Uses the M0 probe (m0/claude-code-probe) to capture
// PostCompact's compact_summary, and its run.sh for a clean env and an isolated config.
//
// Usage:
//   node run-claude-code.mjs --bin <claude binary> --scratch <dir> --out <runs dir>
//        [--sessions s1-invoice-rounding,...] [--rep 1] [--model haiku] [--max-budget-usd 1]
//   node run-claude-code.mjs --reextract <run folder>   # rebuild run.json from a run's saved files
//
// <scratch> must hold claude-config/, a CLAUDE_CONFIG_DIR that is already signed in:
//   CLAUDE_CONFIG_DIR=<scratch>/claude-config claude auth login
//
// Output per session: <out>/claude-code/<session>/rep<N>/
//   project/          the generated scratch project the agent worked in
//   steps.jsonl       one record per claude invocation: step, args, exit code, JSON result
//   hooks.jsonl       the probe's hook log (PreCompact, PostCompact with compact_summary, ...)
//   transcript.jsonl  the session transcript; recall-<step>.jsonl for each forked recall question
//   run.json          normalized compactions (the input to score.mjs)
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { baselineDir, listSessions, loadSession, makeProject, splitCompactSummary } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
if (args.reextract) {
  const dir = path.resolve(args.reextract);
  const steps = readJsonl(path.join(dir, "steps.jsonl"));
  const sessionName = path.basename(path.dirname(dir));
  const recalls = steps.filter((s) => s.type === "recall" && s.result).map((s) => ({
    step: s.step, sessionId: s.result.session_id, answer: s.result.result,
    transcript: fs.existsSync(path.join(dir, `recall-${s.step}.jsonl`)) ? path.join(dir, `recall-${s.step}.jsonl`) : null,
  }));
  const transcript = path.join(dir, "transcript.jsonl");
  const sid = readJsonl(transcript).find((r) => r.sessionId)?.sessionId;
  const run = extract(loadSession(sessionName), dir, transcript, recalls, sid, Number(path.basename(dir).replace("rep", "")));
  fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(run, null, 2) + "\n");
  console.log(`re-extracted ${dir}: ${run.compactions.length} compaction(s)`);
  process.exit(0);
}
const bin = need(args.bin, "--bin");
const scratch = path.resolve(need(args.scratch, "--scratch"));
const outRoot = path.resolve(need(args.out, "--out"));
const model = args.model ?? "haiku";
const rep = Number(args.rep ?? 1);
const budget = args["max-budget-usd"] ?? "1";
const sessions = args.sessions ? args.sessions.split(",") : listSessions();
const probeDir = path.resolve(baselineDir, "../../../m0/claude-code-probe");
const configDir = path.join(scratch, "claude-config");
const recallPrompt = fs.readFileSync(path.join(baselineDir, "recall-prompt.txt"), "utf8").trim();

for (const id of sessions) await runSession(loadSession(id));

async function runSession(session) {
  const cc = session.agents["claude-code"];
  const dir = path.join(outRoot, "claude-code", session.id, `rep${rep}`);
  const project = path.join(dir, "project");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  makeProject(session, project);
  const sessionId = crypto.randomUUID();
  const stepsLog = path.join(dir, "steps.jsonl");
  const toolArgs = ["--tools", cc.tools.join(","), "--allowedTools", ...cc.allowedTools];
  const recalls = [];
  let started = false;
  console.log(`== ${session.id} rep${rep} session ${sessionId}`);

  for (const step of session.steps) {
    let argv;
    const env = {};
    if (step.type === "turn") {
      argv = ["-p", step.prompt, ...(started ? ["--resume", sessionId] : ["--session-id", sessionId]), ...toolArgs];
      if (step.auto_compact) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "100000";
      started = true;
    } else if (step.type === "compact") {
      argv = ["-p", "/compact", "--resume", sessionId, ...toolArgs];
    } else if (step.type === "recall") {
      // Forked, so the question and answer never enter the main session's later compactions.
      argv = ["-p", recallPrompt, "--resume", sessionId, "--fork-session", "--tools", ""];
    } else throw new Error(`unknown step type ${step.type}`);
    // --strict-mcp-config: no MCP servers, so a signed-in account's claude.ai connectors are not loaded as tools.
    argv.push("--strict-mcp-config", "--model", model, "--output-format", "json", "--max-budget-usd", budget);

    const t0 = Date.now();
    const r = spawnSync(path.join(probeDir, "run.sh"), [bin, ...argv], {
      env: { ...minimalEnv(), PROBE_SCRATCH: scratch, PROBE_PROJECT_DIR: project, PROBE_LOG_DIR: dir, ...env },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15 * 60 * 1000,
    });
    let result = null;
    try { result = JSON.parse(r.stdout); } catch { /* recorded raw below */ }
    const rec = { step: step.id, type: step.type, env, argv: redactPrompt(argv), exit: r.status, ms: Date.now() - t0, result, stdout: result ? undefined : r.stdout, stderr: r.stderr?.slice(-4000) };
    fs.appendFileSync(stepsLog, JSON.stringify(rec) + "\n");
    const cost = result?.total_cost_usd;
    console.log(`  ${step.id} ${step.type} exit=${r.status} ${(rec.ms / 1000).toFixed(1)}s cost=${cost ?? "?"}${result?.is_error ? " ERROR: " + String(result.result).slice(0, 200) : ""}`);
    if (r.status !== 0 || !result || result.is_error) {
      console.log(`  stopping ${session.id}: step ${step.id} failed`);
      break;
    }
    if (step.type === "recall") recalls.push({ step: step.id, sessionId: result.session_id, answer: result.result });
  }

  // Collect transcripts from the isolated config.
  const copyTranscript = (sid, name) => {
    const found = findFile(path.join(configDir, "projects"), `${sid}.jsonl`);
    if (found) fs.copyFileSync(found, path.join(dir, name));
    return found ? path.join(dir, name) : null;
  };
  const transcript = copyTranscript(sessionId, "transcript.jsonl");
  for (const rc of recalls) rc.transcript = copyTranscript(rc.sessionId, `recall-${rc.step}.jsonl`);

  const run = extract(session, dir, transcript, recalls, sessionId, rep);
  fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(run, null, 2) + "\n");
  console.log(`  ${run.compactions.length} compaction(s); version ${run.agent_version}; model ${run.model}; cost $${run.cost_usd.toFixed(4)}`);
}

// Builds the agent-neutral run record from the transcript, the probe log and the step log.
function extract(session, dir, transcriptPath, recalls, sessionId, rep) {
  const records = transcriptPath ? readJsonl(transcriptPath) : [];
  const hooks = readJsonl(path.join(dir, "hooks.jsonl")).filter((h) => h.payload?.session_id === sessionId);
  const steps = readJsonl(path.join(dir, "steps.jsonl"));
  // Claude Code reports cost and modelUsage cumulatively for a resumed session (a fork starts
  // from its parent's totals), so each step's own share is the difference to the step before.
  let prevCost = 0, prevUsage = {};
  for (const s of steps) {
    const cost = s.result?.total_cost_usd ?? prevCost;
    const usage = sumModelUsage(s.result?.modelUsage);
    s.cost_delta_usd = cost - prevCost;
    s.usage_delta = Object.fromEntries(Object.entries(usage).map(([k, v]) => [k, v - (prevUsage[k] ?? 0)]));
    if (s.type !== "recall") { prevCost = cost; prevUsage = usage; }
  }
  const version = records.find((r) => r.version)?.version ?? null;
  // "<synthetic>" marks messages Claude Code writes itself (errors such as "Autocompact is thrashing").
  const models = new Set(records.filter((r) => r.type === "assistant" && r.message?.model && r.message.model !== "<synthetic>").map((r) => r.message.model));
  const postCompacts = hooks.filter((h) => h.event === "PostCompact");
  // Fixed part of every request (system prompt, tool definitions, first prompt): the size of the
  // session's first model request. postTokens leaves it out, preTokens includes it.
  const firstUsage = records.find((r) => r.type === "assistant" && r.message?.usage)?.message?.usage;
  const baseTokens = firstUsage ? (firstUsage.input_tokens ?? 0) + (firstUsage.cache_creation_input_tokens ?? 0) + (firstUsage.cache_read_input_tokens ?? 0) : null;

  const compactions = [];
  records.forEach((r, idx) => {
    if (!(r.type === "system" && r.subtype === "compact_boundary")) return;
    const n = compactions.length + 1;
    const meta = r.compactMetadata ?? {};
    // The message the agent continues with: the summary record written right after the boundary.
    const summaryRec = records.slice(idx + 1).find((x) => x.isCompactSummary);
    const continued = summaryRec ? contentText(summaryRec.message?.content) : "";
    // 2.1.3xx keeps the last few messages word for word after the summary (preservedMessages).
    const keep = new Set(meta.preservedMessages?.allUuids ?? []);
    const preserved = records.slice(0, idx).filter((x) => keep.has(x.uuid)).map((x) => contentText(x.message?.content)).filter(Boolean).join("\n");
    const raw = postCompacts[n - 1]?.payload?.compact_summary ?? "";
    const parts = splitCompactSummary(raw);
    // Context size of the first model request after the compaction, if the main session made one.
    const nextAssistant = records.slice(idx + 1).find((x) => x.type === "assistant" && x.message?.usage);
    const u = nextAssistant?.message?.usage;
    compactions.push({
      n,
      trigger: meta.trigger ?? postCompacts[n - 1]?.payload?.trigger ?? null,
      pre_tokens: meta.preTokens ?? null,
      post_tokens: meta.postTokens ?? null,
      fixed_request_tokens: baseTokens,
      next_request_input_tokens: u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null,
      summary: continued || parts.summary,
      summary_source: continued ? "transcript compact summary message" : "PostCompact <summary> block",
      preserved_messages: preserved,
      preserved_message_count: keep.size,
      not_seen_by_agent: parts.analysis,
      raw_chars: raw.length,
      summary_chars: (continued || parts.summary).length,
      timestamp: r.timestamp ?? null,
    });
  });

  // Attribute compactions and recall questions to steps: a manual compaction is its own step;
  // an automatic one happens inside the turn that was running.
  const compactSteps = steps.filter((s) => s.type === "compact");
  let manualIdx = 0;
  for (const c of compactions) {
    if (c.trigger === "manual") {
      const s = compactSteps[manualIdx++];
      c.step = s?.step ?? null;
      c.compaction_cost_usd = s?.cost_delta_usd ?? null;
      c.compaction_usage = s?.usage_delta ?? null;
    } else {
      const auto = session.steps.find((s) => s.auto_compact);
      c.step = auto?.id ?? null;
    }
  }
  const order = session.steps.map((s) => s.id);
  for (const rc of recalls) {
    const at = order.indexOf(rc.step);
    const target = [...compactions].reverse().find((c) => order.indexOf(c.step) < at);
    if (target) {
      target.recall_step = rc.step;
      target.recall_answer = rc.answer;
      const fork = rc.transcript ? readJsonl(rc.transcript) : [];
      const fu = fork.filter((x) => x.type === "assistant" && x.message?.usage).at(-1)?.message?.usage;
      target.recall_request_input_tokens = fu ? (fu.input_tokens ?? 0) + (fu.cache_creation_input_tokens ?? 0) + (fu.cache_read_input_tokens ?? 0) : null;
    }
  }

  return {
    agent: "claude-code",
    agent_version: version,
    model: [...models].join(",") || null,
    session: session.id,
    rep,
    ran_at: new Date().toISOString(),
    cost_usd: steps.reduce((a, s) => a + (s.cost_delta_usd ?? 0), 0),
    step_costs: Object.fromEntries(steps.map((s) => [s.step, { cost_usd: s.cost_delta_usd, ...s.usage_delta }])),
    steps_completed: steps.map((s) => s.step),
    // The step that ended the run early, with the agent's error (for example Claude Code stopping
    // a task with "Autocompact is thrashing"), or null when every step ran.
    stopped_early: (() => {
      const bad = steps.find((s) => s.exit !== 0 || !s.result || s.result.is_error);
      return bad ? { step: bad.step, error: String(bad.result?.result ?? bad.stderr ?? "").slice(0, 300) } : null;
    })(),
    compactions,
  };
}

// ---------- helpers ----------
function sumModelUsage(mu) {
  const t = { input: 0, cache_write: 0, cache_read: 0, output: 0 };
  for (const v of Object.values(mu ?? {})) {
    t.input += v.inputTokens ?? 0; t.cache_write += v.cacheCreationInputTokens ?? 0;
    t.cache_read += v.cacheReadInputTokens ?? 0; t.output += v.outputTokens ?? 0;
  }
  return t;
}
// Text of a message as the model reads it: text blocks, tool call inputs and tool results
// (kept messages after an automatic compaction are often a tool call and its result).
function contentText(content) {
  if (typeof content === "string") return content;
  return (content ?? []).map((b) => {
    if (typeof b === "string") return b;
    if (b.type === "tool_use") return JSON.stringify(b.input ?? {});
    if (b.type === "tool_result") return contentText(b.content);
    return b.text ?? "";
  }).join("\n");
}
function readJsonl(file) {
  if (!file || !fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
function findFile(root, name) {
  if (!fs.existsSync(root)) return null;
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
    else if (e.name === name) return p;
  }
  return null;
}
function minimalEnv() {
  // run.sh rebuilds a clean env itself; pass only what it reads.
  const keep = ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR"];
  return Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
}
function redactPrompt(argv) {
  // Prompts are in session.json; keep the log short.
  return argv.map((a, i) => (argv[i - 1] === "-p" && a.length > 60 ? a.slice(0, 60) + "…" : a));
}
function parseArgs(list) {
  const o = {};
  for (let i = 0; i < list.length; i++) if (list[i].startsWith("--")) o[list[i].slice(2)] = list[i + 1]?.startsWith("--") ? true : list[++i];
  return o;
}
function need(v, name) {
  if (!v) { console.error(`missing ${name}; see the usage at the top of this file`); process.exit(2); }
  return v;
}
