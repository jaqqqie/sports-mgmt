#!/usr/bin/env bash
# Cases for guard.sh: `.claude/hooks/test-guard.sh` (exit 1 if any case is wrong).
# Commands are assembled from pieces so this file's own invocation never trips the guard.
cd "$(dirname "$0")" || exit 1
R="rm"
fail=0
check() { # expected-exit command
  local got
  printf '%s' "$2" | jq -Rs '{tool_name:"Bash",tool_input:{command:.}}' | ./guard.sh >/dev/null 2>&1
  got=$?
  if [[ $got -ne $1 ]]; then echo "FAIL (want $1, got $got): $2"; fail=1; fi
}
check 2 "$R -rf /"
check 2 "$R -rf *"
check 2 "cd x && $R -rf ."
check 2 "$R -rf ~"
check 2 "ls; $R -r -f \$HOME"
check 2 "echo hi | $R -fr ./"
check 2 "sudo $R -rf /"
check 2 "find . -name x | xargs $R -rf .."
check 0 "$R -rf /tmp/scratch/x && duckdb \"SELECT * FROM t\""
check 0 "$R -rf build/out"
check 0 "$R file.txt *"
check 0 "git status"
check 2 "git push --force origin main"
check 2 "git reset --hard HEAD"
K="key"; S="stash"
mkdir -p "${TMPDIR:-/tmp}/guard-case" && : > "${TMPDIR:-/tmp}/guard-case/real.$K"
check 2 "cat ${TMPDIR:-/tmp}/guard-case/real.$K"
check 2 "echo x > new.$K"
check 2 "cp a \$HOME/id.$K"
check 0 "grep -n 'row.$K' src/components/Row.tsx"
check 0 "jq '.items[] | .$K' x.json"
E="env"
check 2 "cat .$E"
check 2 "source ./.$E.local"
check 2 "cp .$E.production /tmp/x"
check 2 "cat \$HOME/.$E"
check 0 "cat .$E.example"
check 0 "node -e 'const x = globalThis.process?.$E?.APP_MODE'"
check 0 "grep -n '\\.$E' .claude/hooks/guard.sh"
check 2 "cat \$(pwd)/.$E"
check 2 "git $S"
check 2 "git $S push -m wip"
check 2 "git $S pop"
check 2 "git $S && git pull"
check 0 "git $S list"
check 0 "git $S show"
P="pgrep"
check 2 "until ! $P -f \"scripts/verify\" >/dev/null; do sleep 30; done"
check 2 "while $P -fl 'scripts/verify'; do sleep 10; done; echo done"
check 2 "cd x && until ! $P -f supabase; do sleep 5; done"
check 0 "until ! $P -f \"[s]cripts/verify\" >/dev/null; do sleep 30; done"
check 0 "while kill -0 1234; do sleep 10; done"
check 0 "$P -fl scripts/verify"
check 0 "gh pr create --body \"Wait loops on \`$P -f x\` never end; run it until done while waiting\""
[[ $fail -eq 0 ]] && echo "guard.sh: all cases pass"
exit $fail
