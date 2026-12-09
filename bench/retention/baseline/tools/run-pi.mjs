#!/usr/bin/env node
// Runs baseline sessions through Pi's own compaction (Engine-mode baseline) and records, per
// compaction, what the agent continues with. Pi runs in RPC mode with the M0 probe extension
// (m0/pi-probe) set to return nothing (PROBE_COMPACT=none), so Pi's own summarizer always runs;
// the probe only logs session_before_compact and enforces the session's command allow-list.
//
// Usage:
//   PI_CLI=<pi dist/bundle/cli.js> node run-pi.mjs --out <runs dir> --agent-dir <dir> --model <provider/id>
//        [--sessions s1-invoice-rounding,...] [--rep 1] [--keep-recent <tokens>]
//   PI_CLI=... node run-pi.mjs --out <runs dir> --stub     # plumbing test against the M0 stub model, $0
//
// --agent-dir is a PI_CODING_AGENT_DIR the user has signed in to (auth.json) or configured
// (models.json). The runner never reads or copies credentials; Pi reads them itself. Sessions
// are written under each run's own folder (--session-dir), not into the agent dir.
// Compaction settings are Pi's defaults (keepRecentTokens 20000), except in the session step
// marked auto_compact, where reserveTokens is set so the threshold matches a 100k window
// (the same window as CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000 in the Claude Code runs).
// --keep-recent sets keepRecentTokens. Pi keeps that many (estimated, chars/4) tokens of recent
// messages unchanged and summarizes only what lies before them, so with the default a short
// session can have nothing to summarize: Pi then refuses /compact ("Nothing to compact"), which
// is recorded as a refused compaction and the session goes on without its recall question.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { baselineDir, listSessions, loadSession, makeProject } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const PI_CLI = process.env.PI_CLI;
const outRoot = path.resolve(args.out ?? "");
if (!PI_CLI || !args.out || (!args.stub && (!args["agent-dir"] || !args.model))) {
  console.error("usage: PI_CLI=<cli.js> node run-pi.mjs --out <dir> (--agent-dir <dir> --model <provider/id> | --stub)");
  process.exit(2);
}
const rep = Number(args.rep ?? 1);
const sessions = args.sessions ? args.sessions.split(",") : listSessions();
const probeDir = path.resolve(baselineDir, "../../../m0/pi-probe");
const recallPrompt = fs.readFileSync(path.join(baselineDir, "recall-prompt.txt"), "utf8").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AUTO_WINDOW = 100000;
const keepRecent = args["keep-recent"] != null ? Number(args["keep-recent"]) : null;
const config = keepRecent != null ? `keepRecentTokens ${keepRecent}` : "Pi defaults";

let stub = null, stubPort = 0;
if (args.stub) {
  stubPort = 19000 + Math.floor(Math.random() * 900);
  stub = spawn(process.execPath, [path.join(probeDir, "tools/stub-model.mjs"), String(stubPort), path.join(outRoot, "stub-requests.jsonl")], { stdio: "ignore" });
  fs.mkdirSync(outRoot, { recursive: true });
  await sleep(300);
}
try {
  for (const id of sessions) await runSession(loadSession(id));
} finally {
  stub?.kill();
}

async function runSession(session) {
  const dir = path.join(outRoot, "pi", session.id, `rep${rep}`);
  const project = path.join(dir, "project");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "home"), { recursive: true });
  makeProject(session, project);
  const agentDir = args.stub ? stubAgentDir(dir) : path.resolve(args["agent-dir"]);
  const model = args.stub ? "stub/stub-model" : args.model;
  const piCfg = session.agents.pi;
  const allow = (session.agents["claude-code"].allowedTools ?? []).map((t) => t.match(/^Bash\((.*?)(?::\*)?\)$/)?.[1]).filter(Boolean);
  const rpcLog = fs.createWriteStream(path.join(dir, "rpc.jsonl"));
  const common = { dir, project, agentDir, model, rpcLog, tools: piCfg.tools, allow };
  console.log(`== pi ${session.id} rep${rep}`);

  // Pre-flight (no model call): the model's context window, for the auto-compaction step.
  let pi = startPi(common, {});
  const state0 = (await pi.cmd({ type: "get_state" })).data;
  const window = state0.model?.contextWindow ?? null;
  // Project-level settings (<project>/.pi/settings.json). Pi compacts automatically above
  // contextWindow - reserveTokens.
  const compactionSettings = {};
  if (session.steps.some((s) => s.auto_compact) && window) compactionSettings.reserveTokens = window - (AUTO_WINDOW - 16384);
  if (keepRecent != null) compactionSettings.keepRecentTokens = keepRecent;
  if (Object.keys(compactionSettings).length) {
    fs.mkdirSync(path.join(project, ".pi"), { recursive: true });
    fs.writeFileSync(path.join(project, ".pi/settings.json"), JSON.stringify({ compaction: compactionSettings }, null, 2));
    await pi.close();
    pi = startPi(common, {});
  }
  let mainFile = (await pi.cmd({ type: "get_state" })).data.sessionFile;
  const compactions = [];
  const piVersion = state0.version ?? null;
  let failed = null;

  for (const step of session.steps) {
    const t0 = Date.now();
    try {
      if (step.type === "turn") {
        const before = await compactionIds(pi);
        await pi.prompt(step.prompt, 15 * 60 * 1000);
        mainFile = (await pi.cmd({ type: "get_state" })).data.sessionFile ?? mainFile;
        // An automatic compaction during the turn shows up as a new compaction entry.
        for (const e of (await pi.entries()).entries.filter((x) => x.type === "compaction" && !before.has(x.id))) {
          compactions.push(await describeCompaction(pi, e, step.id, "auto"));
        }
      } else if (step.type === "compact") {
        const before = await compactionIds(pi);
        try {
          await pi.cmd({ type: "compact" }, 15 * 60 * 1000);
        } catch (err) {
          if (!/Nothing to compact/.test(err.message)) throw err;
          compactions.push({ trigger: "manual", step: step.id, refused: err.message.replace(/^compact failed: /, "") });
          console.log(`  ${step.id} compact refused by Pi: ${compactions.at(-1).refused}`);
          continue;
        }
        const e = (await pi.entries()).entries.find((x) => x.type === "compaction" && !before.has(x.id));
        if (e) compactions.push(await describeCompaction(pi, e, step.id, "manual"));
      } else if (step.type === "recall") {
        if (!compactions.length || compactions.at(-1).refused) {
          console.log(`  ${step.id} recall skipped: no compaction happened before it`);
          continue;
        }
        // Fork the current leaf into its own session file and ask there, with no tools, so the
        // question never enters the main session (like Claude Code's --fork-session --tools "").
        await pi.cmd({ type: "clone" });
        const cloneFile = (await pi.cmd({ type: "get_state" })).data.sessionFile;
        await pi.close();
        const rp = startPi(common, { session: cloneFile, noTools: true });
        await rp.prompt(recallPrompt, 10 * 60 * 1000);
        const answer = (await rp.cmd({ type: "get_last_assistant_text" })).data.text;
        const msgs = (await rp.cmd({ type: "get_messages" })).data.messages;
        await rp.close();
        const last = [...msgs].reverse().find((m) => m.role === "assistant" && m.usage);
        const target = compactions.at(-1);
        if (target) {
          target.recall_step = step.id;
          target.recall_answer = answer;
          target.recall_request_input_tokens = last ? (last.usage.input ?? 0) + (last.usage.cacheRead ?? 0) + (last.usage.cacheWrite ?? 0) : null;
          target.recall_cost_usd = last?.usage?.cost?.total ?? null;
        }
        pi = startPi(common, { session: mainFile });
      }
      console.log(`  ${step.id} ${step.type} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    } catch (err) {
      failed = `${step.id}: ${err.message}`;
      console.log(`  stopping ${session.id}: ${failed}`);
      break;
    }
  }
  const finalEntries = (await pi.entries()).entries;
  await pi.close();
  // Size of the first model request after each compaction: the next assistant message in the
  // main session, or else the recall question's request (no tools, so a little smaller).
  const reqTokens = (u) => (u ? (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) : null);
  for (const c of compactions.filter((x) => !x.refused)) {
    const at = finalEntries.findIndex((e) => e.id === c.entry_id);
    const next = at >= 0 ? finalEntries.slice(at + 1).find((e) => e.type === "message" && e.message?.role === "assistant" && e.message?.usage) : null;
    c.next_request_input_tokens = next ? reqTokens(next.message.usage) : c.recall_request_input_tokens ?? null;
    c.next_request_source = next ? "main session" : c.recall_request_input_tokens != null ? "recall question (no tools)" : null;
  }
  rpcLog.end();

  const cost = finalEntries.reduce((a, e) => a + (e.message?.usage?.cost?.total ?? 0) + (e.type === "compaction" ? e.usage?.cost?.total ?? 0 : 0), 0) +
    compactions.reduce((a, c) => a + (c.recall_cost_usd ?? 0), 0);
  const run = {
    agent: "pi",
    agent_version: piVersion ?? readPiVersion(),
    model: args.stub ? "stub (scripted, not a real model)" : model,
    session: session.id,
    rep,
    ran_at: new Date().toISOString(),
    cost_usd: cost,
    failed,
    stopped_early: failed ? { step: failed.split(":")[0], error: failed.slice(failed.indexOf(":") + 2) } : null,
    config,
    settings: { keepRecentTokens: keepRecent ?? "Pi default (20000)", auto_compact_window: session.steps.some((s) => s.auto_compact) ? AUTO_WINDOW : null, model_context_window: window },
    compactions: compactions.map((c, i) => ({ ...c, n: i + 1 })),
  };
  fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(run, null, 2) + "\n");
  console.log(`  ${run.compactions.length} compaction(s); cost $${cost.toFixed(4)}`);
}

async function compactionIds(pi) {
  return new Set((await pi.entries()).entries.filter((e) => e.type === "compaction").map((e) => e.id));
}

// What the agent continues with after this compaction: Pi sends the summary (wrapped in
// <summary> tags) and then the kept messages from firstKeptEntryId on, word for word.
async function describeCompaction(pi, entry, stepId, trigger) {
  const msgs = (await pi.cmd({ type: "get_messages" })).data.messages;
  const kept = msgs.filter((m) => m.role !== "compactionSummary").map(messageText).filter(Boolean).join("\n");
  return {
    trigger,
    step: stepId,
    entry_id: entry.id,
    pre_tokens: entry.tokensBefore ?? null,
    // Pi's own estimate (chars/4) of the context right after compaction, from compaction_end.
    post_tokens: pi.compactionEnds.find((r) => r?.firstKeptEntryId === entry.firstKeptEntryId && r?.tokensBefore === entry.tokensBefore)?.estimatedTokensAfter ?? null,
    post_tokens_kind: "Pi estimate (chars/4)",
    summary: entry.summary ?? "",
    summary_source: "Pi compaction entry (sent to the model inside <summary> tags)",
    preserved_messages: kept,
    preserved_message_count: msgs.filter((m) => m.role !== "compactionSummary").length,
    not_seen_by_agent: "",
    summary_chars: (entry.summary ?? "").length,
    compaction_cost_usd: entry.usage?.cost?.total ?? null,
    compaction_usage: entry.usage ?? null,
    first_kept_entry_id: entry.firstKeptEntryId,
    timestamp: entry.timestamp ?? null,
  };
}

function messageText(m) {
  const c = m.content;
  if (typeof c === "string") return c;
  return (c ?? []).map((b) => b.text ?? (b.type === "toolCall" ? JSON.stringify(b.arguments ?? {}) : "")).join("\n");
}

function startPi({ dir, project, agentDir, model, rpcLog, tools, allow }, { session, noTools }) {
  const env = {
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR,
    HOME: path.join(dir, "home"),
    PI_CODING_AGENT_DIR: agentDir,
    PROBE_LOG: path.join(dir, "pi-events.jsonl"),
    PROBE_COMPACT: "none",
    PROBE_BASH_ALLOW: allow.join(","),
    ...(args.stub ? { PI_OFFLINE: "1" } : {}),
  };
  // --approve trusts the generated project folder, so Pi reads its .pi/settings.json (compaction
  // settings); without it, headless modes skip project settings.
  const argv = [PI_CLI, "--mode", "rpc", "--approve", "--model", model, "-e", path.join(probeDir, "extension/probe.ts"),
    "--no-mcp", "--no-skills", "--no-prompt-templates", "--no-context-files", "--session-dir", path.join(dir, "sessions"),
    ...(noTools ? ["--no-tools"] : ["--tools", tools.join(",")]), ...(session ? ["--session", session] : [])];
  const child = spawn(process.execPath, argv, { cwd: project, env, stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.pipe(fs.createWriteStream(path.join(dir, "pi-stderr.log"), { flags: "a" }));
  const listeners = new Set();
  let buf = "", n = 0;
  const log = (d, rec) => rpcLog.write(JSON.stringify({ ts: Date.now() / 1000, dir: d, rec }) + "\n");
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let rec;
      try { rec = JSON.parse(line); } catch { rec = { unparsed: line }; }
      log("out", rec);
      if (rec.type === "compaction_end" && rec.result) api.compactionEnds.push(rec.result);
      for (const l of [...listeners]) l(rec);
    }
  });
  const waitFor = (pred, ms) => new Promise((resolve, reject) => {
    const t = setTimeout(() => (listeners.delete(l), reject(new Error("timeout"))), ms);
    const l = (r) => { if (pred(r)) { clearTimeout(t); listeners.delete(l); resolve(r); } };
    listeners.add(l);
  });
  const api = {
    compactionEnds: [],
    async cmd(c, ms = 60000) {
      const id = `c${++n}`;
      const p = waitFor((r) => r.type === "response" && r.id === id, ms);
      log("in", { ...c, id });
      child.stdin.write(JSON.stringify({ ...c, id }) + "\n");
      const res = await p;
      if (!res.success) throw new Error(`${c.type} failed: ${res.error}`);
      return res;
    },
    async prompt(message, ms) {
      const settled = waitFor((r) => r.type === "agent_settled", ms);
      settled.catch(() => {});
      await api.cmd({ type: "prompt", message });
      await settled;
    },
    entries: () => api.cmd({ type: "get_entries" }).then((r) => r.data),
    close: () => new Promise((r) => {
      child.stdin.end();
      const t = setTimeout(() => (child.kill("SIGTERM"), r()), 8000);
      child.on("exit", () => (clearTimeout(t), r()));
    }),
  };
  return api;
}

function stubAgentDir(dir) {
  const a = path.join(dir, "agent");
  fs.mkdirSync(a, { recursive: true });
  fs.writeFileSync(path.join(a, "models.json"), fs.readFileSync(path.join(probeDir, "fixtures/models.json"), "utf8").replace("__PORT__", String(stubPort)));
  fs.copyFileSync(path.join(probeDir, "fixtures/settings.json"), path.join(a, "settings.json"));
  return a;
}
function readPiVersion() {
  try { return JSON.parse(fs.readFileSync(path.resolve(path.dirname(PI_CLI), "../../package.json"), "utf8")).version; } catch { return null; }
}
function parseArgs(list) {
  const o = {};
  for (let i = 0; i < list.length; i++) if (list[i].startsWith("--")) o[list[i].slice(2)] = !list[i + 1] || list[i + 1].startsWith("--") ? true : list[++i];
  return o;
}
