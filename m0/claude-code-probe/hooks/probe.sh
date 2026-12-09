#!/bin/sh
# afterfold M0 probe hook. Not engine code: it only records what Claude Code sends.
#
# Usage (from hooks.json): probe.sh <EventName>
#
# Every call appends one JSON line to $PROBE_LOG_DIR/hooks.jsonl (default:
# $CLAUDE_PROJECT_DIR/.afterfold-probe/hooks.jsonl) holding a timestamp, the event
# name, a few environment values, the NAMES (never values) of CLAUDE*/ANTHROPIC*/
# AFTERFOLD* environment variables, the full stdin payload, and whatever the hook
# printed back.
#
# By default the hook prints nothing. Test outputs are opt-in through env vars:
#   PROBE_PRECOMPACT_TEXT       PreCompact prints this text on stdout.
#   PROBE_SESSIONSTART_CONTEXT  SessionStart(source=compact) returns it as additionalContext.
#   PROBE_POSTTOOL_CONTEXT      PostToolUse returns it as additionalContext ("#<n>" appended).
#   PROBE_POSTTOOL_PAD_TO=<n>   ...padded to exactly n characters (size-limit test).
#   PROBE_PRETOOL=1             PreToolUse returns allow/deny/ask/defer when the tool input
#                               contains PROBE_ALLOW / PROBE_DENY / PROBE_ASK / PROBE_DEFER,
#                               each with a reason and additionalContext; other calls get
#                               context only.
#   PROBE_STOP_SPAWN=1          Stop starts a detached headless child:
#                               AFTERFOLD_CHILD=1 $PROBE_CLAUDE_BIN -p ... --model $PROBE_CHILD_MODEL
#                               --output-format json --plugin-dir $CLAUDE_PLUGIN_ROOT
#                               Add-ons: PROBE_CHILD_LEAN, PROBE_CHILD_NO_PERSIST,
#                               PROBE_CHILD_SYSTEM_PROMPT, PROBE_CHILD_SCRUB_ENV (=1 each).
#
# Recursion guard (spec 26.4): when AFTERFOLD_CHILD=1 the hook still logs (so M0 can
# see that the child's hooks received the flag) but prints nothing and spawns nothing.

event="${1:-unknown}"
now() { perl -MTime::HiRes=time -e 'printf "%.6f", time'; }
start_ts=$(now)
input=$(cat)

log_dir="${PROBE_LOG_DIR:-${CLAUDE_PROJECT_DIR:-.}/.afterfold-probe}"
mkdir -p "$log_dir"
log="$log_dir/hooks.jsonl"

field() { printf '%s' "$input" | jq -r "$1 // empty" 2>/dev/null; }

response=""
note=""
if [ "${AFTERFOLD_CHILD-}" != "1" ]; then
  case "$event" in
    PreCompact)
      if [ -n "${PROBE_PRECOMPACT_TEXT-}" ]; then response="$PROBE_PRECOMPACT_TEXT"; fi
      ;;
    SessionStart)
      if [ "$(field .source)" = "compact" ] && [ -n "${PROBE_SESSIONSTART_CONTEXT-}" ]; then
        response=$(jq -nc --arg c "$PROBE_SESSIONSTART_CONTEXT" \
          '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $c}}')
      fi
      ;;
    PostToolUse)
      if [ -n "${PROBE_POSTTOOL_CONTEXT-}" ]; then
        c=$(grep -c '"event":"PostToolUse"' "$log" 2>/dev/null)
        n=$(( ${c:-0} + 1 ))
        text="$PROBE_POSTTOOL_CONTEXT #$n"
        # PROBE_POSTTOOL_PAD_TO=<n>: pad the text to n characters with numbered filler, ending in LONGCTX-END.
        if [ -n "${PROBE_POSTTOOL_PAD_TO-}" ]; then
          text=$(perl -e '($t,$n)=@ARGV; $t.=" "; $i=0; while (length($t) < $n-12) { $t .= sprintf("f%05d ", $i++) } print substr($t,0,$n-12)." LONGCTX-END"' "$text" "$PROBE_POSTTOOL_PAD_TO")
        fi
        response=$(jq -nc --arg c "$text" \
          '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $c}}')
      fi
      ;;
    PreToolUse)
      if [ "${PROBE_PRETOOL-}" = "1" ]; then
        subject=$(printf '%s' "$input" | jq -c '.tool_input // {}')
        decision=""
        case "$subject" in
          *PROBE_DENY*) decision=deny ;;
          *PROBE_ALLOW*) decision=allow ;;
          *PROBE_ASK*) decision=ask ;;
          *PROBE_DEFER*) decision=defer ;;
        esac
        if [ -n "$decision" ]; then
          response=$(jq -nc --arg d "$decision" '{hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: $d,
            permissionDecisionReason: ("afterfold-probe reason REASON-" + ($d|ascii_upcase)),
            additionalContext: ("afterfold-probe context PRECTX-" + ($d|ascii_upcase))}}')
        else
          response=$(jq -nc '{hookSpecificOutput: {hookEventName: "PreToolUse",
            additionalContext: "afterfold-probe context PRECTX-NONE"}}')
        fi
      fi
      ;;
    Stop)
      if [ "${PROBE_STOP_SPAWN-}" = "1" ]; then
        bin="${PROBE_CLAUDE_BIN:-claude}"
        model="${PROBE_CHILD_MODEL:-haiku}"
        stamp=$(date +%Y%m%dT%H%M%S)
        out="$log_dir/child-$stamp.json"
        prompt='You classify coding-session events. Events: (1) user: "never edit files under migrations/". (2) assistant ran "pnpm vitest run --pool=forks" and it passed. (3) user: "lets not use redis after all". Return only JSON: {"items":[{"kind":"constraint|command|decision","text":"..."}]}'
        set -- -p "$prompt" --model "$model" --output-format json --plugin-dir "${CLAUDE_PLUGIN_ROOT}"
        # Lean variant: no tools, and a JSON schema for structured output.
        if [ "${PROBE_CHILD_LEAN-}" = "1" ]; then
          set -- "$@" --tools "" --strict-mcp-config --json-schema \
            '{"type":"object","properties":{"items":{"type":"array","items":{"type":"object","properties":{"kind":{"type":"string","enum":["constraint","command","decision"]},"text":{"type":"string"}},"required":["kind","text"]}}},"required":["items"]}'
        fi
        if [ "${PROBE_CHILD_NO_PERSIST-}" = "1" ]; then set -- "$@" --no-session-persistence; fi
        if [ "${PROBE_CHILD_SYSTEM_PROMPT-}" = "1" ]; then
          set -- "$@" --system-prompt "You classify coding-session events. Reply with JSON only."
        fi
        # Optionally drop the parent's Claude Code session variables (keep config dir and base URL).
        set -- env AFTERFOLD_CHILD=1 "$bin" "$@"
        if [ "${PROBE_CHILD_SCRUB_ENV-}" = "1" ]; then
          for name in $(env | cut -d= -f1 | grep -E '^(CLAUDECODE|CLAUDE_CODE_[A-Z_]*|CLAUDE_AGENT_SDK_[A-Z_]*|CLAUDE_PID|CLAUDE_ENV_FILE|CLAUDE_PROJECT_DIR|CLAUDE_PLUGIN_[A-Z_]*|CLAUDE_EFFORT)$'); do
            set -- -u "$name" "$@"
          done
          set -- env "$@"
          # "env -u A -u B env AFTERFOLD_CHILD=1 bin ..." : the first env removes, the second sets.
        fi
        # Detach: new session via setsid, all fds redirected, backgrounded. The hook returns at once.
        perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die "exec: $!"' -- \
          "$@" </dev/null >"$out" 2>"$out.err" &
        note="spawned child pid $! -> $out (bin=$bin model=$model lean=${PROBE_CHILD_LEAN-0} no_persist=${PROBE_CHILD_NO_PERSIST-0} scrub=${PROBE_CHILD_SCRUB_ENV-0} sysprompt=${PROBE_CHILD_SYSTEM_PROMPT-0})"
      fi
      ;;
  esac
fi

env_names=$(env | cut -d= -f1 | grep -E '^(CLAUDE|ANTHROPIC|AFTERFOLD)' | sort | jq -R . | jq -sc .)
if printf '%s' "$input" | jq -e . >/dev/null 2>&1; then payload_flag=--argjson; else payload_flag=--arg; fi

jq -nc \
  --arg ts "$start_ts" --arg end_ts "$(now)" --arg event "$event" \
  --arg pid "$$" --arg ppid "$PPID" \
  --arg child "${AFTERFOLD_CHILD-}" --arg project "${CLAUDE_PROJECT_DIR-}" \
  --arg plugin_root "${CLAUDE_PLUGIN_ROOT-}" --arg entrypoint "${CLAUDE_CODE_ENTRYPOINT-}" \
  --argjson env_names "$env_names" \
  --arg response "$response" --arg note "$note" \
  $payload_flag payload "$input" \
  '{ts: ($ts|tonumber), end_ts: ($end_ts|tonumber), iso: ($ts|tonumber|floor|todate), event: $event,
    pid: ($pid|tonumber), ppid: ($ppid|tonumber),
    env: {AFTERFOLD_CHILD: $child, CLAUDE_PROJECT_DIR: $project, CLAUDE_PLUGIN_ROOT: $plugin_root,
          CLAUDE_CODE_ENTRYPOINT: $entrypoint},
    env_names: $env_names, response: $response, note: $note, payload: $payload}' |
  perl -e 'open(my $f, ">>", $ARGV[0]) or die; flock($f, 2); print $f <STDIN>; close($f)' "$log"

if [ -n "$response" ]; then printf '%s\n' "$response"; fi
exit 0
