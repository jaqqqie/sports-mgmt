#!/usr/bin/env bash
# Builds the e2e Release app for the iPhone simulator (research S2: expo prebuild + xcodebuild, never `expo run:ios`).
#   build-ios.sh <simulator-udid>      prints the path of the built .app on its last stdout line
# Env: E2E_CACHE (default <repo>/.e2e), JAVA_HOME not needed. The Supabase status is read here and never printed
# (its stdout carries keys). Only public local values reach the bundle (EXPO_PUBLIC_*, research S1).
set -euo pipefail
UDID=${1:?usage: build-ios.sh <simulator-udid>}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CACHE=${E2E_CACHE:-$ROOT/.e2e}
MOBILE=$ROOT/apps/mobile
DERIVED=$CACHE/derived
mkdir -p "$CACHE"
cd "$MOBILE"

status_env=$(cd "$ROOT" && pnpm exec supabase status -o env 2>/dev/null) || { echo "build-ios: local Supabase is not running" >&2; exit 1; }
getv() { printf '%s\n' "$status_env" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
export APP_VARIANT=e2e
export EXPO_PUBLIC_SUPABASE_URL=$(getv API_URL)
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(getv PUBLISHABLE_KEY)
export EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8787
export EXPO_PUBLIC_LINKS_HOST=links.example.invalid
# The theme look (packages/theme `looks`); empty means the default. Set through E2E_LOOK for an A/B of failing flows
# against another look on the same build (023 retro; scripts/verify refuses it for the PR check).
export EXPO_PUBLIC_LOOK=${E2E_LOOK:-}
[[ -z $EXPO_PUBLIC_LOOK ]] || echo "build-ios: look $EXPO_PUBLIC_LOOK (E2E_LOOK), not the default" >&2
export EXPO_NO_TELEMETRY=1 CI=1 NODE_ENV=production
unset status_env
[[ -n $EXPO_PUBLIC_SUPABASE_URL && -n $EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ]] || { echo "build-ios: stack status lacks API_URL or PUBLISHABLE_KEY" >&2; exit 1; }

# Prebuild only when the native inputs changed (config, dependency lock).
stamp=$(cat app.config.ts package.json "$ROOT/pnpm-lock.yaml" | shasum | cut -d' ' -f1)
if [[ ! -d ios || "$(cat "$CACHE/prebuild.stamp" 2>/dev/null || true)" != "$stamp" ]]; then
  echo "build-ios: expo prebuild" >&2
  pnpm exec expo prebuild --platform ios --clean >&2
  echo "$stamp" > "$CACHE/prebuild.stamp"
fi

WS=$(ls -d ios/*.xcworkspace | head -1)
SCHEME=$(basename "$WS" .xcworkspace)
echo "build-ios: xcodebuild $SCHEME" >&2
# No CODE_SIGNING_ALLOWED=NO: an unsigned simulator app has no entitlements and Keychain access fails (-34018).
xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -sdk iphonesimulator \
  -destination "id=$UDID" -derivedDataPath "$DERIVED" -quiet \
  >"$CACHE/xcodebuild.log" 2>&1 || { tail -40 "$CACHE/xcodebuild.log" >&2; exit 1; }
APP=$(ls -d "$DERIVED"/Build/Products/Release-iphonesimulator/*.app | head -1)
echo "$APP"
