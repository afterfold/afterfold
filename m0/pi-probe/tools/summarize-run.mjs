#!/usr/bin/env node
// Prints one timeline for a drive.mjs run (not afterfold code): scenario marks, RPC compaction
// events, the probe's decisions, and the model requests that matter (Pi's own summaries,
// WHAT-DO-YOU-SEE reports, overflow errors). Usage: node summarize-run.mjs <out-dir>
import fs from "node:fs";
const dir = process.argv[2];
const read = (f) => fs.existsSync(`${dir}/${f}`) ? fs.readFileSync(`${dir}/${f}`, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const rpc = read("rpc.jsonl"), ev = read("pi-events.jsonl"), rq = read("stub-requests.jsonl");
const all = [
  ...rpc.map((r) => ({ ts: r.ts, src: "rpc", r })),
  ...ev.map((e) => ({ ts: e.ts, src: "probe", r: e })),
  ...rq.map((q) => ({ ts: q.ts, src: "model", r: q })),
].sort((a, b) => a.ts - b.ts);
const t0 = all[0]?.ts ?? 0;
const first = (s) => (s ?? "").split("\n")[0];
for (const { ts, src, r } of all) {
  const t = ((ts - t0) * 1000).toFixed(0).padStart(6) + "ms";
  if (src === "rpc") {
    const x = r.rec;
    if (r.dir === "mark") console.log(`\n${t} ==== ${x.label}`);
    else if (r.dir === "in" && ["compact", "abort", "fork", "bash"].includes(x.type)) console.log(`${t} -> ${x.type} ${x.customInstructions ?? x.command ?? x.entryId ?? ""}`);
    else if (r.dir === "in" && x.type === "prompt") console.log(`${t} -> prompt ${x.message.slice(0, 70)}`);
    else if (r.dir === "in" && x.type === "extension_ui_response") console.log(`${t} -> ui answer confirmed=${x.confirmed}`);
    else if (x.type === "response" && ["compact", "abort", "fork", "bash"].includes(x.command)) console.log(`${t} <- ${x.command} success=${x.success} ${x.error ?? ""} ${x.data ? JSON.stringify({ summary: first(x.data.summary), firstKept: x.data.firstKeptEntryId, tokensBefore: x.data.tokensBefore, estimatedTokensAfter: x.data.estimatedTokensAfter, usage: x.data.usage ? "yes" : undefined, details: x.data.details, text: x.data.text, cancelled: x.data.cancelled, output: x.data.output, exitCode: x.data.exitCode }) : ""}`);
    else if (x.type === "compaction_start") console.log(`${t} <- compaction_start reason=${x.reason}`);
    else if (x.type === "compaction_end") console.log(`${t} <- compaction_end reason=${x.reason} aborted=${x.aborted} willRetry=${x.willRetry} err=${x.errorMessage ?? ""} summary=${first(x.result?.summary)}`);
    else if (x.type === "extension_error") console.log(`${t} <- extension_error ${x.event}: ${x.error}`);
    else if (x.type === "extension_ui_request" && x.method === "confirm") console.log(`${t} <- ui confirm: ${x.title} / ${x.message}`);
    else if (x.type === "auto_retry_start" || x.type === "auto_retry_end") console.log(`${t} <- ${x.type} ${JSON.stringify(x)}`);
    else if (x.type === "message_end" && x.message?.role === "assistant" && x.message.stopReason === "error") console.log(`${t} <- assistant error: ${x.message.errorMessage}`);
  } else if (src === "probe") {
    if (r.event === "session_before_compact") console.log(`${t} [probe] before_compact reason=${r.reason} willRetry=${r.willRetry} prev=${first(r.preparation.previousSummary) || "none"} toSummarize=${r.preparation.messagesToSummarize.length} prefix=${r.preparation.turnPrefixMessages.length} split=${r.preparation.isSplitTurn} firstKept=${r.preparation.firstKeptEntryId} tokensBefore=${r.preparation.tokensBefore} branchEntries=${r.branchEntries.length}`);
    else if (r.event === "compact_decision") console.log(`${t} [probe] decision ${r.outcome} after ${r.elapsedMs}ms ${r.id ?? ""}`);
    else if (r.event === "signal_abort") console.log(`${t} [probe] signal aborted after ${r.afterMs}ms`);
    else if (r.event === "session_compact") console.log(`${t} [probe] session_compact fromExtension=${r.fromExtension} reason=${r.reason} willRetry=${r.willRetry} summary=${first(r.compactionEntry.summary)} firstKept=${r.compactionEntry.firstKeptEntryId}`);
    else if (r.event === "session_compact_failed") console.log(`${t} [probe] session_compact_failed ${JSON.stringify({ ...r, ts: undefined, pid: undefined, event: undefined })}`);
    else if (r.event === "tool_call") console.log(`${t} [probe] tool_call ${r.toolName} ${JSON.stringify(r.input)}`);
    else if (r.event === "tool_result") console.log(`${t} [probe] tool_result isError=${r.isError} ${JSON.stringify(r.content).slice(0, 160)}`);
    else if (r.event === "ask_answer") console.log(`${t} [probe] ask answer ok=${r.ok}`);
    else if (r.event === "session_start") console.log(`${t} [probe] session_start reason=${r.reason} mode=${r.mode} hasUI=${r.hasUI}`);
    else if (r.event === "probe_nav") console.log(`${t} [probe] nav -> ${r.target} leaf=${r.leafId}`);
  } else {
    const k = r.reply?.kind;
    if (k === "summarize" || k === "report" || k === "overflow-error") console.log(`${t} [model #${r.seq}] ${k}: ${first(r.reply.text) || ""} ${k === "summarize" ? "| " + r.reply.text.split("\n").slice(-2).join(" | ") : r.reply.text?.split("\n").slice(1).join(" ") ?? ""}`);
  }
}
