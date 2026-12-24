#!/usr/bin/env bash
# Cases for the Cursor guard (guard.sh + guard-rules.sh), fed in Cursor's input format.
# Run by `scripts/verify --quick` (static checks). Exit 1 if any case is wrong.
# Commands are assembled from pieces so this file's own text never trips a guard.
cd "$(dirname "$0")" || exit 1
command -v jq >/dev/null 2>&1 || { echo "cursor guard test: jq is not installed (the guard needs it)"; exit 1; }
fail=0
shell() { # expected-permission command
  local got
  got=$(printf '%s' "$2" | jq -Rs '{command: ., cwd: "/tmp"}' | ./guard.sh | jq -r '.permission')
  if [[ "$got" != "$1" ]]; then echo "FAIL shell (want $1, got $got): $2"; fail=1; fi
}
reads() { # expected-permission path
  local got
  got=$(jq -n --arg p "$2" '{file_path: $p, content: ""}' | ./guard.sh | jq -r '.permission')
  if [[ "$got" != "$1" ]]; then echo "FAIL read (want $1, got $got): $2"; fail=1; fi
}
R="rm"; E="env"; S="stash"; K="key"; G="git"; F="--force"; H="--hard"; N="--no-verify"
shell deny "$R -rf /"
shell deny "cd x && $R -rf ."
shell allow "$R -rf build/out"
shell allow "$G status"
shell deny "$G push $F origin main"
shell deny "$G reset $H HEAD"
shell deny "$G clean -fd"
shell deny "$G checkout -- ."
shell deny "$G $S"
shell allow "$G $S list"
shell deny "$G commit $N -m x"
shell deny "cat .$E"
shell deny "source ./.$E.local"
shell allow "cat .$E.example"
shell allow "scripts/verify --quick"
reads deny "/repo/.$E"
reads deny "/repo/apps/api/.$E.local"
reads deny "/repo/certs/server.pem"
reads deny "/repo/AuthKey.$K"
reads allow "/repo/apps/api/.$E.example"
reads allow "/repo/apps/mobile/src/ui/Button.tsx"
# an input that is neither a command nor a file is let through
got=$(echo '{}' | ./guard.sh | jq -r '.permission')
[[ "$got" == "allow" ]] || { echo "FAIL empty input (got $got)"; fail=1; }
# input that isn't JSON is refused, not waved through
got=$(echo 'not json' | ./guard.sh | jq -r '.permission')
[[ "$got" == "deny" ]] || { echo "FAIL bad input (got $got)"; fail=1; }
# the block message reaches the agent
msg=$(jq -n --arg c "$G push $F" '{command: $c, cwd: "/tmp"}' | ./guard.sh | jq -r '.agent_message')
[[ "$msg" == *"force push"* ]] || { echo "FAIL message: $msg"; fail=1; }
[[ $fail -eq 0 ]] && echo "cursor guard: all cases pass"
exit $fail
