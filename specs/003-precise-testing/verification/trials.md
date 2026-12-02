# Trials (feature 003)

## T007: `scripts/checks/no-e2e-in-release.sh` catches a planted fault (2026-12-01, lane A2)

Markers: `E2E_SESSION_LINK_v1`, `e2e/session`, `SOFT_AUTHENTICATOR_v1`, `webauthn.create`, `SoftAuthenticator`
(the first three do not exist at HEAD yet; lane A1 adds them, so this trial exercises the last two).

**Fault** (scratch worktree `git worktree add --detach ../sm-trial-a2 HEAD`, `pnpm install --frozen-lockfile` 2 s):
in `apps/mobile/metro.passkey-alias.js` the alias returns `software` for every variant (`/* TRIAL-FAULT */`).

```
$ scripts/checks/no-e2e-in-release.sh
no-e2e-in-release: 'webauthn.create' is in the release bundle
no-e2e-in-release: 'SoftAuthenticator' is in the release bundle
no-e2e-in-release: test-only code reached a non-e2e bundle
exit 1, 8.8 s
```

Worktree removed afterwards (`git worktree remove --force`); temp export dir removed by the script's trap.

## T008: real tree

```
$ scripts/checks/no-e2e-in-release.sh
no-e2e-in-release: release bundle is clean        exit 0, 8.2 s

$ turbo run @sm/mobile#check:release-bundle       8.7 s (uncached)
$ turbo run @sm/mobile#check:release-bundle       17 ms (FULL TURBO, cached)
```

`pnpm --filter @sm/e2e e2e:validate` on the unmodified tree: `51 flows checked, 0 problems`, 0.4 s.
Wired: `check:release-bundle` in full only; `e2e:validate` in `static_checks` (quick and full).

## After lane A1 landed (2026-12-01, orchestrator)

- Real tree, no variant: `scripts/checks/no-e2e-in-release.sh` → "release bundle is clean", exit 0, 7.6 s.
- Positive control, `APP_VARIANT=e2e expo export --platform ios`: each marker found once — `E2E_SESSION_LINK_v1` 1, `e2e/session` 1, `SOFT_AUTHENTICATOR_v1` 1, `webauthn.create` 1, `SoftAuthenticator` 1. So all five markers survive Hermes bytecode, and their absence from the release export is meaningful.

## T012: iPhone SE check (2026-12-01, lane A3a)

`light-se nav-03-child-back-to-kids`, single run, `--no-retry`: PASS in 38 s (baseline-002-core: 63 s, −40%).
The log (`.e2e/logs/light-se__nav-03-child-back-to-kids__a1.log`, 14:40) shows `openLink ${LINK}` completing,
then `kids-title` visible, with no "Open" confirmation step: iOS 26.5 on the SE shows no dialog for the e2e link.

Pilots on iPhone 15 for comparison: `admin-us2-01` 92 → 70 s (−24%), `nav-03` 77 → 43 s (−44%).
Per-flow seconds for the converted flows (A3b, A3c) are in the T016 run, `verification/sc-002.md`.

## Review fixes (T017): marker list

The security review found `e2e/session` can't match the handler: inside the regex literal it reads `e2e\/session`.
The single hit in the positive control above came from elsewhere in the bundle, so it proved nothing about the handler.
The fix drops that marker, gives `E2E_SESSION_LINK_v1` a real use in the handler, and makes the script run the
positive control itself on every run. The script now fails if any marker is missing from the e2e export.
