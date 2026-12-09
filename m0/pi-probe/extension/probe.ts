// afterfold M0 probe extension for Pi (Engine mode). Not afterfold engine code.
//
// Records what Pi sends to `session_before_compact` and related events, returns a custom
// compaction result with recognizable markers, and has switches for the fallback, abort and
// tool-guard experiments. Load it only for a run: `pi -e m0/pi-probe/extension/probe.ts`.
// Findings: docs/m0/pi-engine.md. Switches are listed in m0/pi-probe/README.md.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const env = (k: string, d = "") => process.env[k] ?? d;
const MODE_DEFAULT = env("PROBE_COMPACT", "custom"); // custom | none | throw | cancel | bad-first-kept
const WORK_DEFAULT = Number(env("PROBE_WORK_MS", "0")); // simulated time to build our own summary
const LIMIT_DEFAULT = Number(env("PROBE_TIME_LIMIT_MS", "0")); // our hard time limit (0 = none)
const SIGNAL_DEFAULT = env("PROBE_SIGNAL", "honor"); // honor | ignore
const GUARD = env("PROBE_GUARD") === "1";
const TREE_SUMMARY = env("PROBE_TREE_SUMMARY") === "1";
// Comma-separated command prefixes; when set, other bash commands are refused. Lets a baseline
// run give Pi the same command allow-list as Claude Code's --allowedTools (Pi has none of its own).
const BASH_ALLOW = env("PROBE_BASH_ALLOW").split(",").map((x) => x.trim()).filter(Boolean);

let logPath = env("PROBE_LOG");

// Sets (fileOps) become arrays, AbortSignal becomes its state, functions are dropped.
function replacer(_k: string, v: unknown) {
  if (v instanceof Set) return [...v];
  if (v instanceof Map) return Object.fromEntries(v);
  if (typeof AbortSignal !== "undefined" && v instanceof AbortSignal) return { aborted: v.aborted, reason: v.reason === undefined ? undefined : String(v.reason) };
  if (typeof v === "function") return undefined;
  return v;
}

function log(event: string, data: Record<string, unknown>) {
  if (!logPath) return;
  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, JSON.stringify({ ts: Date.now() / 1000, pid: process.pid, event, ...data }, replacer) + "\n");
}

function textOf(m: any): string {
  const c = m?.content ?? m?.summary;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p: any) => (p?.type === "text" ? p.text : p?.type === "toolCall" ? JSON.stringify(p.arguments) : "")).join("\n");
  return "";
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<"done" | "aborted">((resolve) => {
    const t = setTimeout(() => resolve("done"), ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      resolve("aborted");
    });
  });

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (event, ctx) => {
    if (!logPath) logPath = join(ctx.cwd, ".afterfold-probe", "pi-events.jsonl");
    log("session_start", { reason: (event as any).reason, mode: ctx.mode, hasUI: ctx.hasUI, sessionFile: ctx.sessionManager.getSessionFile?.(), switches: { MODE_DEFAULT, WORK_DEFAULT, LIMIT_DEFAULT, SIGNAL_DEFAULT, GUARD, TREE_SUMMARY } });
  });

  pi.on("session_before_compact", async (event, ctx) => {
    const t0 = Date.now();
    const { preparation: p, branchEntries, reason, willRetry, signal, customInstructions } = event;
    log("session_before_compact", { reason, willRetry, customInstructions, signal, preparation: p, branchEntries, leafId: ctx.sessionManager.getLeafId?.() });
    signal.addEventListener("abort", () => log("signal_abort", { reason, afterMs: Date.now() - t0 }));

    // Per-compaction overrides for manual runs: `/compact probe:mode=none probe:work=3000 ...`.
    const opt = (k: string, d: string) => customInstructions?.match(new RegExp(`probe:${k}=(\\S+)`))?.[1] ?? d;
    const MODE = opt("mode", MODE_DEFAULT);
    const WORK_MS = Number(opt("work", String(WORK_DEFAULT)));
    const LIMIT_MS = Number(opt("limit", String(LIMIT_DEFAULT)));
    const SIGNAL = opt("signal", SIGNAL_DEFAULT);
    const decide = (outcome: string, extra: Record<string, unknown> = {}) =>
      log("compact_decision", { reason, mode: MODE, workMs: WORK_MS, limitMs: LIMIT_MS, signalPolicy: SIGNAL, outcome, elapsedMs: Date.now() - t0, ...extra });

    if (MODE === "none") return decide("returned-nothing"), undefined;
    if (MODE === "throw") {
      decide("threw");
      throw new Error("afterfold-probe: simulated adapter error");
    }
    if (MODE === "cancel") return decide("cancel"), { cancel: true };

    // Simulated work, bounded by our own hard time limit and the abort signal.
    if (WORK_MS > 0) {
      const watch = SIGNAL === "honor" ? signal : undefined;
      const work = sleep(WORK_MS, watch);
      const limit = LIMIT_MS > 0 ? sleep(LIMIT_MS).then(() => "timeout" as const) : new Promise<never>(() => {});
      const r = await Promise.race([work, limit]);
      if (r === "timeout") return decide("time-limit-hit-returned-nothing", { limitMs: LIMIT_MS }), undefined;
      if (r === "aborted") return decide("signal-aborted-returned-nothing"), undefined;
    }

    // Build the custom result: carry codewords word for word, chain to the previous probe summary.
    const priorProbe = branchEntries.filter((e: any) => e.type === "compaction" && e.details?.afterfoldCompactionId);
    const n = priorProbe.length + 1;
    const id = `afc-${randomBytes(4).toString("hex")}`;
    const sources = [p.previousSummary ?? "", ...p.messagesToSummarize.map(textOf), ...p.turnPrefixMessages.map(textOf)].join("\n");
    const codewords = [...new Set(sources.match(/CODEWORD-[A-Z0-9]+/g) ?? [])];
    const prevMarker = p.previousSummary?.match(/AFTERFOLD-PROBE-SUMMARY #\d+ \(id=afc-[0-9a-f]+\)|PI-NATIVE-SUMMARY #\d+/)?.[0] ?? "none";
    const summary = [
      `AFTERFOLD-PROBE-SUMMARY #${n} (id=${id})`,
      `reason=${reason}; willRetry=${willRetry}`,
      `Previous summary seen: ${prevMarker}`,
      `Codewords carried forward: ${codewords.join(", ") || "none"}`,
      `Summarized ${p.messagesToSummarize.length} messages and ${p.turnPrefixMessages.length} turn-prefix messages; split turn: ${p.isSplitTurn}.`,
    ].join("\n");
    const firstKeptEntryId = MODE === "bad-first-kept" ? "no-such-entry" : p.firstKeptEntryId;
    const details = { afterfoldCompactionId: id, n, reason, parentCompactionId: (priorProbe.at(-1) as any)?.details?.afterfoldCompactionId ?? null };
    decide("custom", { id, firstKeptEntryId });
    return { compaction: { summary, firstKeptEntryId, tokensBefore: p.tokensBefore, details } };
  });

  pi.on("session_compact", (event) => log("session_compact", { compactionEntry: event.compactionEntry, fromExtension: event.fromExtension, reason: event.reason, willRetry: event.willRetry }));
  pi.on("session_compact_failed", (event) => log("session_compact_failed", { ...event }));

  pi.on("session_before_tree", (event) => {
    log("session_before_tree", { preparation: event.preparation });
    if (TREE_SUMMARY && event.preparation.userWantsSummary) {
      return { summary: { summary: "AFTERFOLD-PROBE-BRANCH-SUMMARY (custom branch summary)", details: { afterfoldBranchSummaryId: `afb-${randomBytes(4).toString("hex")}` } } };
    }
  });
  pi.on("session_tree", (event) => log("session_tree", { ...event }));

  // /probe-nav <entryId> [summarize]: move to another point of the session tree (in-file branch).
  pi.registerCommand("probe-nav", {
    description: "afterfold probe: navigate the session tree",
    handler: async (args, ctx) => {
      const [target, flag] = args.trim().split(/\s+/);
      await ctx.waitForIdle();
      const r = await ctx.navigateTree(target, { summarize: flag === "summarize" });
      log("probe_nav", { target, summarize: flag === "summarize", result: r, leafId: ctx.sessionManager.getLeafId?.() });
    },
  });

  // Tool-call checks (PROBE_GUARD=1): block, rewrite, ask, or warn, keyed on markers in bash commands.
  pi.on("tool_call", async (event, ctx) => {
    const cmd = event.toolName === "bash" ? String((event.input as any).command ?? "") : "";
    log("tool_call", { toolName: event.toolName, toolCallId: event.toolCallId, input: event.input, mode: ctx.mode, hasUI: ctx.hasUI });
    if (BASH_ALLOW.length && event.toolName === "bash" && !BASH_ALLOW.some((p) => cmd.trim().startsWith(p))) {
      return { block: true, reason: `Permission denied: only these commands are allowed in this run: ${BASH_ALLOW.join(", ")}` };
    }
    if (!GUARD) return;
    if (cmd.includes("PROBE_BLOCK")) return { block: true, reason: "afterfold-probe REASON-BLOCK: constraint 'never run PROBE_BLOCK commands' (pinned)" };
    if (cmd.includes("PROBE_MUTATE")) {
      (event.input as any).command = cmd.replace("PROBE_MUTATE", "MUTATED_BY_PROBE");
      return;
    }
    if (cmd.includes("PROBE_ASK")) {
      if (!ctx.hasUI) return { block: true, reason: "afterfold-probe REASON-ASK-NO-UI: no user to ask, so the call is refused" };
      const ok = await ctx.ui.confirm("afterfold-probe", "REASON-ASK: constraint 'ask before PROBE_ASK commands'. Allow?");
      log("ask_answer", { toolCallId: event.toolCallId, ok });
      if (!ok) return { block: true, reason: "afterfold-probe REASON-ASK: the user declined" };
    }
  });

  pi.on("tool_result", (event) => {
    log("tool_result", { toolName: event.toolName, toolCallId: event.toolCallId, input: event.input, isError: event.isError, content: event.content });
    const cmd = event.toolName === "bash" ? String((event.input as any).command ?? "") : "";
    if (GUARD && cmd.includes("PROBE_WARN")) {
      return { content: [...event.content, { type: "text" as const, text: "afterfold-probe REMINDER-WARN: constraint 'PROBE_WARN commands need a follow-up check' applies." }] };
    }
  });
}
