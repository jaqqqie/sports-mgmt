#!/usr/bin/env bash
# COPY of hooks/guard.sh from the leanflow plugin (github.com/jaqqqie/leanflow), unchanged below this note.
# Cursor can't load the plugin, so .cursor/hooks/guard.sh feeds it Cursor's input. To update: copy the plugin's
# file over this one and keep this note. Don't edit the rules here; change them in the plugin.
# PreToolUse guard. Blocks (exit 2, reason on stderr → shown to Claude):
#   - reading/writing secret files (.env*, *.pem, *.key, ssh keys) — .env.example etc. allowed
#   - destructive shell commands that lose work or rewrite shared history
# Anything blocked here needs the user to run it (`! <cmd>`) or explicitly approve a workaround.

input=$(cat)
tool=$(jq -r '.tool_name // empty' <<<"$input")

block() { echo "BLOCKED by the leanflow guard: $1" >&2; exit 2; }

is_secret_path() {
  local base
  base=$(basename "$1")
  case "$base" in
    .env.example|.env.sample|.env.template) return 1 ;;
    .env|.env.*|*.pem|*.key|id_rsa*|id_ed25519*) return 0 ;;
  esac
  return 1
}

case "$tool" in
  Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob)
    while IFS= read -r p; do
      [[ -n "$p" ]] && is_secret_path "$p" && block "'$p' is a secret file. Ask the user for the specific value you need instead of reading it."
    done < <(jq -r '.tool_input | .file_path, .notebook_path, .path | select(. != null)' <<<"$input")
    ;;

  Bash)
    cmd=$(jq -r '.tool_input.command // empty' <<<"$input")

    # Secret files referenced from the shell (cat .env, source .env.local, cp .env ...). A name
    # right after `?` or `\` is code or a pattern, not a file: `process?.env?.X`, `grep '\.env'`
    #. `$(pwd)/.env` is still a file.
    for tok in $(grep -oE '(^|[^A-Za-z0-9_./?\\-])[A-Za-z0-9_./-]*\.env[A-Za-z0-9_.-]*' <<<"$cmd" |
      sed -E 's/^[^A-Za-z0-9_./-]//'); do
      is_secret_path "$tok" && block "command references secret file '$tok'."
    done
    # Key files: only a path that exists, a redirect target, or a variable-built path. Text such as
    # `row.key` in code or a grep pattern is not a file.
    cwd=$(jq -r '.cwd // empty' <<<"$input")
    [[ -n "$cwd" ]] || cwd=$PWD
    grep -qE '(>|\$\{?[A-Za-z_]+\}?/)[[:space:]]*[A-Za-z0-9_./~-]*\.(pem|key)([^A-Za-z0-9_]|$)' <<<"$cmd" &&
      block "command writes or builds a path to a key file."
    for tok in $(grep -oE '[A-Za-z0-9_./~-]+\.(pem|key)([^A-Za-z0-9_]|$)' <<<"$cmd" | sed -E 's/[^A-Za-z0-9_]$//'); do
      path=${tok/#\~/$HOME}
      [[ "$path" == /* ]] || path="$cwd/$path"
      [[ -e "$path" ]] && block "command references key file '$tok'."
    done

    # Recursive rm of root/home/cwd/everything. Each rm's own arguments are checked (up to the
    # next ; & | or newline), so a `*` elsewhere in the command (e.g. SQL) doesn't trip it.
    while IFS= read -r seg; do
      if grep -qE '^rm[[:space:]]+(.*[[:space:]])?-([a-zA-Z]*[rR]|-recursive)' <<<"$seg" &&
         grep -qE '[[:space:]](/|/\*|~|~/|\$HOME|\$\{HOME\}|\.|\./|\.\.|\*)([[:space:]]|$)' <<<"$seg"; then
        block "recursive rm of /, ~, ., .. or * — too broad. Delete specific paths."
      fi
    done < <(tr ';&|' '\n\n\n' <<<"$cmd" | grep -oE '(^|[[:space:]])rm[[:space:]].*' | sed -E 's/^[[:space:]]+//')

    # Git operations that discard work, rewrite shared history, or skip verification
    grep -qE 'git[[:space:]]+push([[:space:]].*)?[[:space:]](--force|-f)([[:space:]]|$)' <<<"$cmd" &&
      block "force push. Use --force-with-lease, and only if the user asked."
    grep -qE 'git[[:space:]]+reset([[:space:]].*)?[[:space:]]--hard' <<<"$cmd" &&
      block "git reset --hard discards uncommitted work. Ask the user first."
    grep -qE 'git[[:space:]]+clean([[:space:]].*)?[[:space:]]-[a-zA-Z]*f' <<<"$cmd" &&
      block "git clean -f deletes untracked files. Ask the user first."
    grep -qE 'git[[:space:]]+(checkout|restore)([[:space:]].*)?[[:space:]](--[[:space:]]+)?\.([[:space:]]|$)' <<<"$cmd" &&
      block "discarding all working-tree changes. Ask the user first."
    grep -qE 'git[[:space:]]+stash([[:space:]]*$|[[:space:]]*[;&|]|[[:space:]]+[^ls[:space:]])' <<<"$cmd" &&
      block "git stash moves other agents' uncommitted work out from under them. Commit, or ask the user."
    grep -qE -- '--no-verify' <<<"$cmd" &&
      block "--no-verify skips the repo's checks. Fix the failure instead."

    # A wait loop on `pgrep -f <pattern>` matches its own command line (which contains the pattern),
    # so it never ends; only the user can kill it.
    # A bracketed pattern (`[s]cripts/verify`) doesn't match itself, so it is allowed.
    unquoted=$(tr -d "\"'" <<<"$cmd")
    # Only `pgrep` as the loop's own condition (`until ! pgrep -f x; do`), so prose that mentions both words passes.
    grep -qE '(^|[;&|({[:space:]])(until|while)[[:space:]]+(![[:space:]]+)?pgrep([[:space:]]+-[a-zA-Z]+)*[[:space:]]+-[a-zA-Z]*f[a-zA-Z]*([[:space:]]+-[a-zA-Z]+)*[[:space:]]+[^[[:space:]-]' <<<"$unquoted" &&
      block "wait loop on 'pgrep -f <pattern>' matches itself and never ends. Use a bracketed pattern ('[s]cripts/verify'), wait on a PID (while kill -0 PID), or run the command in the background and wait for its completion notice."
    ;;
esac

exit 0
