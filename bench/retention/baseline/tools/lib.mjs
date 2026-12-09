// Shared helpers for the baseline retention fixtures: loading sessions, building a
// session's scratch project, and matching planted facts against text.
// Agent-neutral: the Claude Code and Pi runners both use it, and so can ContextBench-R.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const baselineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const sessionsDir = path.join(baselineDir, "sessions");

export function listSessions() {
  return fs.readdirSync(sessionsDir).filter((d) => fs.existsSync(path.join(sessionsDir, d, "session.json"))).sort();
}

export function loadSession(id) {
  const file = path.join(sessionsDir, id, "session.json");
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  s.dir = path.dirname(file);
  return s;
}

// ---------- project setup ----------

// mulberry32: small seeded PRNG, so generated files are byte-identical on every run.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n, w = 2) => String(n).padStart(w, "0");

// Expands one line template. Placeholders:
//   {seq:N}      N + line index          {int:A-B}   integer in [A, B]
//   {dec:A-B}    decimal with 2 places   {hex:N}     N lowercase hex digits
//   {pick:a|b}   one of the options      {clock}     HH:MM:SS, rising through the file
//   {ms}         three digits
// Placeholders may nest ({pick:job {hex:8} done|idle}); the innermost are expanded first.
function expand(template, i, rnd, clockSeconds) {
  let prev;
  let s = template;
  do {
    prev = s;
    s = expandOnce(s, i, rnd, clockSeconds);
  } while (s !== prev);
  return s;
}

function expandOnce(template, i, rnd, clockSeconds) {
  return template.replace(/\{(seq|int|dec|hex|pick|clock|ms)(?::([^{}]*))?\}/g, (_, kind, arg) => {
    switch (kind) {
      case "seq": return String(Number(arg) + i);
      case "int": { const [a, b] = arg.split("-").map(Number); return String(a + Math.floor(rnd() * (b - a + 1))); }
      case "dec": { const [a, b] = arg.split("-").map(Number); return (a + rnd() * (b - a)).toFixed(2); }
      case "hex": return Array.from({ length: Number(arg) }, () => Math.floor(rnd() * 16).toString(16)).join("");
      case "pick": { const o = arg.split("|"); return o[Math.floor(rnd() * o.length)]; }
      case "clock": { const s = clockSeconds % 86400; return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; }
      case "ms": return pad(Math.floor(rnd() * 1000), 3);
      default: return `{${kind}}`;
    }
  });
}

// gen: { path, seed, lines, template, header?, clock_start?, clock_step?, inject?: [{at, text}] }
export function generateFile(gen) {
  const rnd = prng(gen.seed);
  const out = [];
  if (gen.header) out.push(...[].concat(gen.header));
  let clock = gen.clock_start ?? 0;
  const inject = new Map((gen.inject ?? []).map((x) => [x.at, x.text]));
  for (let i = 0; i < gen.lines; i++) {
    clock += 1 + Math.floor(rnd() * (gen.clock_step ?? 1));
    const tpl = [].concat(gen.template);
    const line = inject.has(i) ? expand(inject.get(i), i, rnd, clock) : expand(tpl[Math.floor(rnd() * tpl.length)], i, rnd, clock);
    out.push(line);
  }
  return out.join("\n") + "\n";
}

// Copies the session's static project and writes its generated files into dest.
export function makeProject(session, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(session.dir, "project"), dest, { recursive: true });
  for (const gen of session.generate ?? []) {
    const file = path.join(dest, gen.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generateFile(gen));
  }
}

// ---------- fact matching ----------

// Word-for-word comparison that ignores only formatting: case, Markdown emphasis and code
// marks, curly vs straight quotes, dash variants and runs of whitespace.
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[`*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Exact: every string in fact.exact (one or more) appears word for word.
export function exactMatch(fact, text) {
  if (!fact.exact) return null;
  const t = normalize(text);
  return [].concat(fact.exact).every((e) => t.includes(normalize(e)));
}

// Details: every anchor group has at least one alternative present.
export function anchorsMatch(fact, text) {
  const t = normalize(text);
  return fact.anchors.every((group) => [].concat(group).some((alt) => t.includes(normalize(alt))));
}

// One fact against one text: "exact" (word for word), "details" (key details, reworded) or "lost".
export function factState(fact, text) {
  if (fact.exact && exactMatch(fact, text)) return "exact";
  return anchorsMatch(fact, text) ? "details" : "lost";
}

// Splits Claude Code's raw compaction output into its <analysis> and <summary> parts.
export function splitCompactSummary(raw) {
  const grab = (tag) => {
    const m = String(raw ?? "").match(new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`));
    return m ? m[1] : "";
  };
  return { analysis: grab("analysis"), summary: grab("summary") };
}
