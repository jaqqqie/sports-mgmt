# shellcheck shell=bash
# One user of the local database at a time. Sourced by scripts/verify and scripts/db, from the repo root.
# The Stop hook's pgTAP and an agent's `supabase db reset` broke each other six times (008b to 050): checking for a
# reset before pgTAP starts can't see one that begins halfway.

DB_LOCK=node_modules/.cache/verify-db.pid
# A full run and --flows own the database from start to end.
FULL_LOCK=node_modules/.cache/verify-full.pid
# Written by apps/api/test/integration/global-lock.ts while an API integration run uses the database (005 retro).
INTEG_LOCK=node_modules/.cache/verify-integration.pid

pid_alive() { [[ -s $1 ]] && kill -0 "$(cat "$1" 2>/dev/null)" 2>/dev/null; }
full_running() { pid_alive "$FULL_LOCK"; }
integration_running() { pid_alive "$INTEG_LOCK"; }

# Takes the lock if it is free or its owner is gone. noclobber makes the write atomic.
db_try_lock() {
  mkdir -p "$(dirname "$DB_LOCK")"
  [[ "$(cat "$DB_LOCK" 2>/dev/null)" == "$$" ]] && return 0
  if [[ -e $DB_LOCK ]] && ! pid_alive "$DB_LOCK"; then
    sleep 0.2   # the owner may be between creating the file and writing its pid
    pid_alive "$DB_LOCK" || rm -f "$DB_LOCK"
  fi
  ( set -o noclobber; echo "$$" > "$DB_LOCK" ) 2>/dev/null
}

# Waits for the lock, up to DB_LOCK_WAIT seconds (default 600).
db_lock() {
  local waited=0 max=${DB_LOCK_WAIT:-600}
  until db_try_lock; do
    if [[ $waited -eq 0 ]]; then
      echo "db: waiting for process $(cat "$DB_LOCK" 2>/dev/null), which is using the local database (usually under 2 min)" >&2
    fi
    if [[ $waited -ge $max ]]; then
      echo "db: still in use after ${max}s, giving up" >&2
      return 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
}

db_unlock() { if [[ "$(cat "$DB_LOCK" 2>/dev/null)" == "$$" ]]; then rm -f "$DB_LOCK"; fi; }

DB_CONTAINER=supabase_db_sports-mgmt
# Changes whenever the database container is restarted or replaced, which every `supabase db reset` does.
db_epoch() { docker inspect -f '{{.Id}} {{.State.StartedAt}}' "$DB_CONTAINER" 2>/dev/null || true; }
# One read-only value from the local database. Through the container: a machine without psql (Linux, 050) made the
# checks for leftover data and for other migrations find nothing, silently.
db_value() { docker exec "$DB_CONTAINER" psql -U postgres -d postgres -tAXc "$1" 2>/dev/null; }
