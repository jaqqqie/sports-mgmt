#!/usr/bin/env bash
# Cursor hook (beforeShellExecution, beforeReadFile): the leanflow guard for Cursor agents.
# Turns Cursor's input into the shape guard-rules.sh expects and answers in Cursor's format:
# {"permission":"deny", ...} when a rule blocks, {"permission":"allow"} otherwise.
# The rules themselves live in guard-rules.sh (a copy of the leanflow plugin's guard).

here=$(cd "$(dirname "$0")" && pwd)
input=$(cat)

# Without jq, or with input that isn't JSON, nothing can be checked: refuse rather than wave it through.
refuse() { printf '{"permission":"deny","user_message":"%s","agent_message":"%s"}\n' "$1" "$1"; exit 0; }
command -v jq >/dev/null 2>&1 || refuse "The leanflow guard needs jq and it is not installed. Tell the owner."
jq -e 'type == "object"' <<<"$input" >/dev/null 2>&1 || refuse "The leanflow guard could not read this request. Tell the owner."

if jq -e 'has("command")' <<<"$input" >/dev/null 2>&1; then
  converted=$(jq '{tool_name: "Bash", tool_input: {command: .command}, cwd: (.cwd // "")}' <<<"$input")
elif jq -e 'has("file_path")' <<<"$input" >/dev/null 2>&1; then
  converted=$(jq '{tool_name: "Read", tool_input: {file_path: .file_path}}' <<<"$input")
else
  echo '{"permission":"allow"}'
  exit 0
fi

reason=$("$here/guard-rules.sh" <<<"$converted" 2>&1 >/dev/null)
if [[ $? -eq 2 ]]; then
  jq -n --arg r "$reason Ask the owner (jaqqqie); don't try another way." \
    '{permission: "deny", user_message: $r, agent_message: $r}'
else
  echo '{"permission":"allow"}'
fi
exit 0
