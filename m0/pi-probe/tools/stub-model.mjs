#!/usr/bin/env node
// Local scripted model server for M0 evidence (not afterfold code).
//
// Speaks the OpenAI Chat Completions streaming API on 127.0.0.1, so Pi can use it as a
// custom provider ("api": "openai-completions" in models.json). It makes no network calls,
// needs no key and costs nothing. Every request body is appended to <log.jsonl>, which is
// the exact context Pi sends to "the model".
//
// Replies are scripted from directives in the last user message:
//   RUN: <command>        reply with one `bash` tool call running <command>
//   READ: <path>          reply with one `read` tool call; WRITE: <path> one `write` call
//   OVERFLOW-ONCE:<tag>   the first request carrying <tag> fails with an OpenAI-style
//                         "maximum context length" 400 error; later ones succeed
//   REPORT-TOKENS:<n>     report <n> prompt tokens in usage (simulates a large context)
//   WHAT-DO-YOU-SEE       reply with the probe markers found anywhere in the request
// A request whose system prompt is Pi's summarization prompt gets a reply starting with
// "PI-NATIVE-SUMMARY #<n>", so Pi's own compaction is easy to spot in the session.
// After a tool result the reply is plain text. Usage is estimated as request-chars / 4.
// Each reply waits STUB_DELAY_MS (default 25 ms), so turns take time as with a real model.
// With instant replies, repeated runs took different paths more often (Pi's same-millisecond
// check after a compaction; see docs/m0/pi-engine.md section 5).
//
// Usage: node stub-model.mjs <port> <log.jsonl>
import http from "node:http";
import fs from "node:fs";

const PORT = Number(process.argv[2] || 18432);
const DELAY_MS = Number(process.env.STUB_DELAY_MS ?? 25);
const LOG = process.argv[3] || "stub-requests.jsonl";
let seq = 0;
let nativeSummaries = 0;
const overflowTags = new Set();

const MARKERS = /AFTERFOLD-PROBE-SUMMARY #\d+|PI-NATIVE-SUMMARY #\d+|CODEWORD-[A-Z0-9]+|afc-[0-9a-f]{8}/g;

function text(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : p.text ?? "")).join("\n");
  return "";
}

function sse(res, chunks) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

function reply(body, n) {
  const msgs = body.messages ?? [];
  const system = msgs.filter((m) => m.role === "system" || m.role === "developer").map((m) => text(m.content)).join("\n");
  const last = msgs[msgs.length - 1] ?? {};
  const lastText = text(last.content);
  const all = JSON.stringify(msgs);

  if (system.includes("context summarization assistant")) {
    nativeSummaries += 1;
    const prev = lastText.includes("<previous-summary>");
    const seen = [...new Set(all.match(MARKERS) ?? [])];
    return {
      kind: "summarize",
      text:
        `PI-NATIVE-SUMMARY #${nativeSummaries}\n## Goal\nStub summary written by the local model server.\n` +
        `## Critical Context\n- previous-summary block present: ${prev ? "yes" : "no"}\n- markers in the summarization request: ${seen.join(", ") || "none"}`,
    };
  }
  if (last.role === "tool") {
    return { kind: "after-tool", text: `STUB: tool result received: ${lastText.slice(0, 80).replace(/\s+/g, " ")}` };
  }
  const run = lastText.match(/RUN: (.+)/);
  if (run) return { kind: "tool-call", tool: { name: "bash", args: { command: run[1].trim() } } };
  const read = lastText.match(/READ: (\S+)/);
  if (read) return { kind: "tool-call", tool: { name: "read", args: { path: read[1] } } };
  const write = lastText.match(/WRITE: (\S+)/);
  if (write) return { kind: "tool-call", tool: { name: "write", args: { path: write[1], content: "written by the stub model\n" } } };
  if (lastText.includes("WHAT-DO-YOU-SEE")) {
    const seen = [...new Set(all.match(MARKERS) ?? [])];
    return { kind: "report", text: `STUB-SEES: ${seen.join(", ") || "no markers"}` };
  }
  return { kind: "text", text: `STUB-OK ${n}` };
}

const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => setTimeout(() => handle(req, res, raw), req.method === "GET" ? 0 : DELAY_MS));
});

function handle(req, res, raw) {
  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "stub", object: "model" }] }));
    return;
  }
  const n = ++seq;
  let body = {};
  try {
    body = JSON.parse(raw || "{}");
  } catch {}
  const msgs = body.messages ?? [];
  const lastText = text(msgs[msgs.length - 1]?.content);
  const rec = { ts: Date.now() / 1000, seq: n, path: req.url, body };

  const ovf = lastText.match(/OVERFLOW-ONCE:(\S+)/);
  if (ovf && msgs[msgs.length - 1]?.role === "user" && !overflowTags.has(ovf[1])) {
    overflowTags.add(ovf[1]);
    rec.reply = { kind: "overflow-error" };
    fs.appendFileSync(LOG, JSON.stringify(rec) + "\n");
    res.writeHead(400, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: {
          message: "This model's maximum context length is 16000 tokens. However, your messages resulted in 99999 tokens.",
          type: "invalid_request_error",
          code: "context_length_exceeded",
        },
      }),
    );
    return;
  }

  const r = reply(body, n);
  const reported = lastText.match(/REPORT-TOKENS:(\d+)/);
  const promptTokens = reported && msgs[msgs.length - 1]?.role === "user" ? Number(reported[1]) : Math.ceil(raw.length / 4);
  rec.reply = r;
  rec.promptTokens = promptTokens;
  fs.appendFileSync(LOG, JSON.stringify(rec) + "\n");

  const base = { id: `chatcmpl-stub-${n}`, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: body.model };
  const out = r.text ?? JSON.stringify(r.tool);
  const usage = { prompt_tokens: promptTokens, completion_tokens: Math.ceil(out.length / 4), total_tokens: promptTokens + Math.ceil(out.length / 4) };
  const chunks = [];
  if (r.tool) {
    chunks.push({
      ...base,
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_stub_${n}`, type: "function", function: { name: r.tool.name, arguments: JSON.stringify(r.tool.args) } }] },
          finish_reason: null,
        },
      ],
    });
    chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
  } else {
    chunks.push({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: r.text }, finish_reason: null }] });
    chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  }
  chunks.push({ ...base, choices: [], usage });
  sse(res, chunks);
}

server.listen(PORT, "127.0.0.1", () => process.stderr.write(`stub-model listening on 127.0.0.1:${PORT}, logging to ${LOG}\n`));
