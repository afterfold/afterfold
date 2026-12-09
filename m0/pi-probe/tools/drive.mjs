#!/usr/bin/env node
// Drives Pi in RPC mode through one M0 scenario (not afterfold code).
//
// Each run gets its own folder with an isolated Pi config dir (PI_CODING_AGENT_DIR), a
// throwaway HOME, a scratch project, the local stub model and the probe extension. Nothing
// outside <out> is written; no real provider or key is used.
//
// Usage: PI_CLI=<path to pi's dist/bundle/cli.js> node drive.mjs <scenario> <out-dir>
// Output: <out>/rpc.jsonl (every RPC record in and out), <out>/pi-events.jsonl (probe log),
//         <out>/stub-requests.jsonl (every model request), <out>/agent/sessions/... (session files)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const probeDir = path.resolve(here, "..");
const [scenarioName, outArg] = process.argv.slice(2);
const PI_CLI = process.env.PI_CLI;
if (!scenarioName || !outArg || !PI_CLI) {
  console.error("usage: PI_CLI=<pi dist/bundle/cli.js> node drive.mjs <scenario> <out-dir>");
  process.exit(2);
}
const out = path.resolve(outArg);
const PORT = Number(process.env.STUB_PORT || 18000 + Math.floor(Math.random() * 1000));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- setup ----------
fs.rmSync(out, { recursive: true, force: true });
for (const d of ["agent", "home", "project"]) fs.mkdirSync(path.join(out, d), { recursive: true });
fs.writeFileSync(path.join(out, "agent/models.json"), fs.readFileSync(path.join(probeDir, "fixtures/models.json"), "utf8").replace("__PORT__", String(PORT)));
fs.copyFileSync(path.join(probeDir, "fixtures/settings.json"), path.join(out, "agent/settings.json"));
fs.writeFileSync(path.join(out, "project/notes.txt"), "alpha\nbeta\n");
// ~47 KB of numbered lines (under the bash tool's 50 KB cap): crosses the threshold when read mid-task.
fs.writeFileSync(path.join(out, "project/big.txt"), Array.from({ length: 1150 }, (_, i) => `line ${String(i).padStart(4, "0")} ${"x".repeat(30)}`).join("\n") + "\n");

// Turn off resource discovery the run doesn't need, using only flags this Pi build knows.
const help = spawnSync(process.execPath, [PI_CLI, "--help"], { env: { PATH: process.env.PATH, HOME: path.join(out, "home"), PI_CODING_AGENT_DIR: path.join(out, "agent"), PI_OFFLINE: "1" }, encoding: "utf8" });
const isolationFlags = ["--no-mcp", "--no-skills", "--no-prompt-templates", "--no-context-files"].filter((f) => `${help.stdout}${help.stderr}`.includes(f));

const stub = spawn(process.execPath, [path.join(here, "stub-model.mjs"), String(PORT), path.join(out, "stub-requests.jsonl")], { stdio: ["ignore", "ignore", "inherit"] });
await sleep(300);

const rpcLog = fs.createWriteStream(path.join(out, "rpc.jsonl"));
const record = (dir, rec) => rpcLog.write(JSON.stringify({ ts: Date.now() / 1000, dir, rec }) + "\n");

function startPi(extraEnv = {}, extraArgs = []) {
  const env = {
    PATH: process.env.PATH,
    HOME: path.join(out, "home"),
    TMPDIR: process.env.TMPDIR,
    PI_CODING_AGENT_DIR: path.join(out, "agent"),
    PI_OFFLINE: "1",
    PROBE_LOG: path.join(out, "pi-events.jsonl"),
    ...extraEnv,
  };
  const args = [PI_CLI, "--mode", "rpc", "--model", "stub/stub-model", "-e", path.join(probeDir, "extension/probe.ts"), ...isolationFlags, ...extraArgs];
  const child = spawn(process.execPath, args, { cwd: path.join(out, "project"), env, stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.pipe(fs.createWriteStream(path.join(out, "pi-stderr.log"), { flags: "a" }));
  const listeners = new Set();
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        rec = { unparsed: line };
      }
      record("out", rec);
      for (const l of [...listeners]) l(rec);
    }
  });
  let n = 0;
  const api = {
    uiAnswers: [],
    send(cmd) {
      const id = cmd.id ?? `c${++n}`;
      const full = { ...cmd, id };
      record("in", full);
      child.stdin.write(JSON.stringify(full) + "\n");
      return id;
    },
    waitFor(pred, timeoutMs = 60000) {
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          listeners.delete(l);
          reject(new Error("timeout waiting for event"));
        }, timeoutMs);
        const l = (rec) => {
          if (pred(rec)) {
            clearTimeout(t);
            listeners.delete(l);
            resolve(rec);
          }
        };
        listeners.add(l);
      });
    },
    async cmd(cmd, timeoutMs) {
      const id = `c${++n}`;
      const p = api.waitFor((r) => r.type === "response" && r.id === id, timeoutMs);
      api.send({ ...cmd, id });
      return p;
    },
    // Send a prompt and wait until Pi settles (or the prompt was handled by a command).
    // Pi 1.x emits agent_settled; older builds don't, so there "settled" means 1 s of
    // silence after an agent_end.
    // The quiet timer and the listener belong to this prompt only and are cleared when it
    // ends, so a leftover timer can never "settle" the next prompt early.
    async prompt(message) {
      let quiet = null;
      let sawEnd = false;
      let timeout = null;
      let l = null;
      const release = () => {
        clearTimeout(quiet);
        clearTimeout(timeout);
        listeners.delete(l);
      };
      const settled = new Promise((resolve, reject) => {
        const done = (rec) => (release(), resolve(rec));
        timeout = setTimeout(() => (release(), reject(new Error("timeout waiting for the agent to settle"))), 120000);
        l = (r) => {
          if (r.type === "agent_settled") return done(r);
          if (r.type === "agent_end") sawEnd = true;
          if (sawEnd) {
            clearTimeout(quiet);
            quiet = setTimeout(() => done({ type: "agent_settled", synthetic: true }), 1000);
          }
        };
        listeners.add(l);
      });
      settled.catch(() => {});
      const res = await api.cmd({ type: "prompt", message });
      if (!res.success) {
        release();
        throw new Error(`prompt rejected: ${res.error}`);
      }
      if (res.data?.disposition === "handled" || (!res.data?.disposition && message.startsWith("/probe-"))) {
        release();
        return res;
      }
      await settled;
      return res;
    },
    async entries() {
      return (await api.cmd({ type: "get_entries" })).data;
    },
    async close() {
      child.stdin.end();
      await new Promise((r) => {
        const t = setTimeout(() => (child.kill("SIGTERM"), r()), 8000);
        child.on("exit", () => (clearTimeout(t), r()));
      });
    },
  };
  // Answer extension dialogs (confirm) from a queue; record what was asked.
  listeners.add((rec) => {
    if (rec.type === "extension_ui_request" && rec.method === "confirm") {
      const ans = api.uiAnswers.length ? api.uiAnswers.shift() : false;
      api.send({ type: "extension_ui_response", id: rec.id, confirmed: ans });
    }
  });
  return api;
}

const mark = (label) => record("mark", { label });
const userEntry = (entries, needle) => entries.find((e) => e.type === "message" && e.message.role === "user" && JSON.stringify(e.message.content).includes(needle));
const replyTo = (entries, needle) => {
  const u = userEntry(entries, needle);
  // Last entry of that prompt's run: walk forward while parent links continue and no new user message starts.
  let cur = u;
  for (;;) {
    const next = entries.find((e) => e.parentId === cur.id && !(e.type === "message" && e.message.role === "user"));
    if (!next || next.type === "compaction") return cur;
    cur = next;
  }
};

// ---------- scenarios ----------
const scenarios = {
  // Q1-Q3: custom result used, repeated compactions, in-file branches, and a forked session.
  async chain() {
    const pi = startPi();
    await sleep(500);
    mark("seed");
    await pi.prompt("Remember CODEWORD-ALPHA. RUN: echo seed-one");
    await pi.prompt("Remember CODEWORD-BRAVO. RUN: echo seed-two");
    await pi.prompt("Look at the notes. READ: notes.txt");
    await pi.prompt("Save a file. WRITE: out.txt");
    await pi.prompt("Note three: nothing else to do yet.");
    mark("compact-1");
    await pi.cmd({ type: "compact" });
    await pi.prompt("Step four. WHAT-DO-YOU-SEE");
    await pi.prompt("Remember CODEWORD-CHARLIE. RUN: echo seed-three");
    await pi.prompt("Note six: still on the main line.");
    mark("compact-2");
    await pi.cmd({ type: "compact" });
    await pi.prompt("Step seven. WHAT-DO-YOU-SEE");
    let e = await pi.entries();
    const mainLeaf = e.leafId;
    mark("branch-B (after compaction 1)");
    await pi.prompt(`/probe-nav ${replyTo(e.entries, "Step four.").id}`);
    await pi.prompt("Remember CODEWORD-DELTA on branch B. RUN: echo branch-b");
    await pi.prompt("Note nine: branch B.");
    await pi.cmd({ type: "compact" });
    await pi.prompt("Step ten on branch B. WHAT-DO-YOU-SEE");
    e = await pi.entries();
    mark("branch-C (before any compaction)");
    await pi.prompt(`/probe-nav ${replyTo(e.entries, "CODEWORD-BRAVO").id}`);
    await pi.prompt("Remember CODEWORD-ECHO on branch C. RUN: echo branch-c");
    await pi.prompt("Note twelve: branch C.");
    await pi.cmd({ type: "compact" });
    await pi.prompt("Step thirteen on branch C. WHAT-DO-YOU-SEE");
    mark("fork (new session file from the main line, after compaction 2)");
    await pi.prompt(`/probe-nav ${mainLeaf}`);
    e = await pi.entries();
    const forkRes = await pi.cmd({ type: "fork", entryId: userEntry(e.entries, "Step seven.").id });
    await sleep(500);
    await pi.prompt("Remember CODEWORD-FOXTROT in the fork. RUN: echo fork");
    await pi.prompt("Note fifteen: fork.");
    await pi.cmd({ type: "compact" });
    await pi.prompt("Step sixteen in the fork. WHAT-DO-YOU-SEE");
    mark(`fork result ${JSON.stringify(forkRes.data)}`);
    await pi.cmd({ type: "get_state" });
    await pi.close();
    mark("restart: a new Pi process continues the most recent session (the fork)");
    const pi2 = startPi({}, ["--continue"]);
    await sleep(500);
    await pi2.prompt("Step seventeen after restart. WHAT-DO-YOU-SEE");
    await pi2.close();
  },

  // Q4: fallbacks. One process, per-compaction overrides through the /compact instructions.
  async fallback() {
    const pi = startPi();
    await sleep(500);
    const seed = async (k) => {
      await pi.prompt(`Remember CODEWORD-${k}. RUN: echo seed-${k.toLowerCase()}`);
      await pi.prompt(`Note ${k}: filler turn.`);
    };
    const step = async (label, instr, opts = {}) => {
      mark(label);
      const t0 = Date.now();
      const p = pi.cmd({ type: "compact", customInstructions: instr }, 120000);
      if (opts.abortAfterMs) {
        await sleep(opts.abortAfterMs);
        mark(`${label}: sending abort`);
        await pi.cmd({ type: "abort" });
      }
      const res = await p;
      mark(`${label}: compact response after ${Date.now() - t0} ms: ${JSON.stringify({ success: res.success, error: res.error, summary: res.data?.summary?.split("\n")[0] })}`);
      await pi.prompt(`After ${label}. WHAT-DO-YOU-SEE`);
    };
    await seed("ALPHA");
    await step("1 custom", "probe:mode=custom");
    await seed("BRAVO");
    await step("2 returned nothing", "probe:mode=none");
    await seed("CHARLIE");
    await step("3 custom after a native one", "probe:mode=custom");
    await seed("DELTA");
    await step("4 handler threw", "probe:mode=throw");
    await seed("ECHO");
    await step("5 own time limit hit (work 3000 ms, limit 500 ms)", "probe:mode=custom probe:work=3000 probe:limit=500");
    await seed("FOXTROT");
    await step("6 slow, no limit (work 3000 ms): does Pi wait?", "probe:mode=custom probe:work=3000");
    await seed("GOLF");
    await step("7 abort while handler works, handler honors signal", "probe:mode=custom probe:work=30000", { abortAfterMs: 500 });
    await step("8 abort while handler works, handler ignores signal (work 3000 ms)", "probe:mode=custom probe:work=3000 probe:signal=ignore", { abortAfterMs: 500 });
    await seed("HOTEL");
    await step("9 cancel", "probe:mode=cancel");
    await step("10 firstKeptEntryId that does not exist", "probe:mode=bad-first-kept");
    await pi.close();
  },

  // Q5: reason = threshold (end of turn and mid-task) and overflow (with and without retry).
  async reasons() {
    const pi = startPi();
    await sleep(500);
    mark("seed");
    await pi.prompt("Remember CODEWORD-ALPHA. RUN: echo one");
    await pi.prompt("Note two.");
    mark("threshold at end of turn (reported usage 13000 > 16000 - 4000)");
    await pi.prompt("REPORT-TOKENS:13000 Note three: large context.");
    await pi.prompt("Step four. WHAT-DO-YOU-SEE");
    mark("threshold mid-task (reading a ~47 KB file)");
    await pi.prompt("Remember CODEWORD-BRAVO. RUN: cat big.txt");
    await pi.prompt("Step six. WHAT-DO-YOU-SEE");
    // A plain turn, so the overflow step always has something new to compact. Pi sometimes
    // skips the end-of-turn check after a mid-task compaction (same-millisecond timestamps) and
    // compacts one turn later; if that lands right before an overflow, Pi has nothing to summarize
    // and drops the recovery without any event. pi-engine.md section 5 describes both.
    await pi.prompt("Note six-b: a plain turn.");
    mark("overflow from a provider error (retry expected)");
    await pi.prompt("Remember CODEWORD-CHARLIE. OVERFLOW-ONCE:first Please answer.");
    await pi.prompt("Step eight. WHAT-DO-YOU-SEE");
    mark("overflow from usage above the window on a completed reply (no retry)");
    await pi.prompt("Remember CODEWORD-DELTA. RUN: echo nine");
    await pi.prompt("REPORT-TOKENS:20000 Note ten.");
    await pi.prompt("Step eleven. WHAT-DO-YOU-SEE");
    await pi.close();
  },

  // Q5 again, with the handler returning nothing, so Pi's own compaction runs on the auto paths.
  async "reasons-native"() {
    const pi = startPi({ PROBE_COMPACT: "none" });
    await sleep(500);
    await pi.prompt("Remember CODEWORD-ALPHA. RUN: echo one");
    await pi.prompt("Note two.");
    mark("threshold, handler returns nothing");
    await pi.prompt("REPORT-TOKENS:13000 Note three.");
    mark("overflow, handler returns nothing");
    await pi.prompt("Remember CODEWORD-BRAVO. OVERFLOW-ONCE:n1 Please answer.");
    await pi.prompt("Step six. WHAT-DO-YOU-SEE");
    await pi.close();
  },

  // Q6: checking tool calls before they run.
  async guard() {
    const pi = startPi({ PROBE_GUARD: "1" });
    await sleep(500);
    await pi.prompt("RUN: echo PROBE_BLOCK one > blocked.txt");
    await pi.prompt("RUN: echo PROBE_MUTATE two");
    pi.uiAnswers.push(true);
    await pi.prompt("RUN: echo PROBE_ASK three");
    pi.uiAnswers.push(false);
    await pi.prompt("RUN: echo PROBE_ASK four > asked-no.txt");
    await pi.prompt("RUN: echo PROBE_WARN five");
    await pi.prompt("RUN: echo plain six");
    mark("user bash through RPC (not a model tool call)");
    await pi.cmd({ type: "bash", command: "echo PROBE_BLOCK user-bash > user-bash.txt" });
    await pi.close();
  },

  // Q6 without a UI: print mode (-p), where ctx.hasUI is false, so "ask" cannot be shown.
  async "guard-print"() {
    mark("print mode: PROBE_ASK with no UI");
    const env = { PATH: process.env.PATH, HOME: path.join(out, "home"), TMPDIR: process.env.TMPDIR, PI_CODING_AGENT_DIR: path.join(out, "agent"), PI_OFFLINE: "1", PROBE_LOG: path.join(out, "pi-events.jsonl"), PROBE_GUARD: "1" };
    const args = [PI_CLI, "-p", "--model", "stub/stub-model", "-e", path.join(probeDir, "extension/probe.ts"), ...isolationFlags, "RUN: echo PROBE_ASK print > print-ask.txt"];
    const child = spawn(process.execPath, args, { cwd: path.join(out, "project"), env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.pipe(fs.createWriteStream(path.join(out, "pi-stderr.log"), { flags: "a" }));
    const code = await new Promise((r) => child.on("exit", r));
    mark(`print mode exit=${code} stdout=${JSON.stringify(stdout.trim())} file created=${fs.existsSync(path.join(out, "project/print-ask.txt"))}`);
  },
};

const fn = scenarios[scenarioName];
if (!fn) {
  console.error(`unknown scenario ${scenarioName}; have: ${Object.keys(scenarios).join(", ")}`);
  process.exit(2);
}
try {
  await fn();
  console.error(`scenario ${scenarioName} done: ${out}`);
} catch (err) {
  console.error(`scenario ${scenarioName} failed: ${err.stack || err}`);
  process.exitCode = 1;
} finally {
  rpcLog.end();
  stub.kill();
}
