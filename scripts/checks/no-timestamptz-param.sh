#!/usr/bin/env bash
# 011 retro: postgres.js describes each statement first (prepare: false), sees a `${x}::timestamptz` parameter as
# type 1184 and sends it through a JS Date, which cuts microseconds. A keyset cursor then skips rows written in the
# same millisecond (011 review: league activity lost an entry). Send timestamps as text: `${x}::text::timestamptz`.
# A line that truly needs the typed parameter ends with `// timestamptz-param-ok: <reason>`.
# Usage: no-timestamptz-param.sh [root]
set -euo pipefail
root="${1:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$root"
[[ -d apps/api/src ]] || exit 0
hits=$(grep -rnE --include='*.ts' '\}::(timestamptz|timestamp)\b' apps/api/src | grep -v 'timestamptz-param-ok' || true)
if [[ -n "$hits" ]]; then
  echo "no-timestamptz-param: a \${…}::timestamptz parameter loses microseconds through postgres.js (011 retro)."
  echo "Write \${…}::text::timestamptz instead; if the typed parameter is truly needed, end the line with '// timestamptz-param-ok: <reason>'."
  echo "$hits"
  exit 1
fi
