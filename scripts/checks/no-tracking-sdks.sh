#!/usr/bin/env bash
# FR-029: no analytics, tracking or error-reporting SDK in the app or API (children's data; Principle II).
# Fails when a package.json under apps/ or packages/ depends on a known one. Usage: no-tracking-sdks.sh [root]
set -euo pipefail
root="${1:-$(cd "$(dirname "$0")/../.." && pwd)}"

deny='^(@sentry/.+|sentry-expo|@bugsnag/.+|bugsnag-.+|@datadog/.+|dd-trace|@react-native-firebase/(analytics|crashlytics|perf)|firebase|@segment/.+|analytics-react-native|mixpanel.*|react-native-mixpanel|@amplitude/.+|amplitude-js|posthog.*|expo-insights|newrelic|@newrelic/.+|newrelic-.+|logrocket.*|@logrocket/.+|appcenter.*|react-native-appcenter.*|@microsoft/applicationinsights.+|@honeycombio/.+|@vercel/analytics|react-native-google-analytics.*|expo-firebase-analytics|heap-.+|react-native-heap|@raygun.+|raygun.+|rollbar.*|@rollbar/.+|@appsignal/.+|@highlight-run/.+|smartlook.*|react-native-smartlook.*|@clarity.*|clarity-.+)$'

shopt -s nullglob
manifests=("$root"/apps/*/package.json "$root"/packages/*/package.json)
found=0
for f in "${manifests[@]}"; do
  names=$(node -e '
    const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const out = new Set();
    for (const k of ["dependencies","devDependencies","peerDependencies","optionalDependencies"])
      for (const n of Object.keys(p[k] ?? {})) out.add(n);
    console.log([...out].join("\n"));
  ' "$f")
  while IFS= read -r n; do
    [[ -n "$n" ]] || continue
    if [[ "$n" =~ $deny ]]; then
      echo "no-tracking-sdks: ${f#"$root"/} depends on '$n' (analytics / error-reporting SDKs are not allowed, FR-029)" >&2
      found=1
    fi
  done <<<"$names"
done
exit "$found"
