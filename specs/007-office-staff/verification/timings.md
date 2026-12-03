# 007 timings

## Full check (T047, T055)

`VERIFY_E2E=0 scripts/verify` on 2026-12-03, first full run, with no agent running tests beside it. Exit 4 means e2e was skipped; every other step passed.

| Step | Time |
|---|---|
| Static checks (Biome, flow validation: 88 flows) | seconds |
| typecheck, lint, test:unit, build (turbo, 13 of 18 tasks cached) | 9 m 22 s |
| pgTAP (47 files, 6697 tests) | 17 s |
| API integration (uncached) | 8 m 48 s |
| **Total** | **1156 s** |

006's recorded total was 543 s. It has no per-step split, so the difference can't be attributed step by step.

Run alone on the same machine, 007's added suites take:
- `apps/api` `office-staff-*.test.ts` (3 files, 38 tests): 66 s;
- `apps/mobile` `office-*` jest suites (8 suites, 270 tests): 15 s.

That is about 80 s. Most of the increase therefore isn't this slice's tests. Re-measuring `main` (aa47dda) on this machine would split it (about 19 minutes); not done.

## Final full check, after the review fixes

`VERIFY_E2E=0 scripts/verify` on 2026-12-03, on a quiet machine: exit 4 (e2e skipped), **603 s**.

| Step | Time |
|---|---|
| Static checks | 0.2 s |
| typecheck, lint, test:unit, build (mostly cached) | 16.8 s |
| pgTAP (47 files, 6714 tests) | 16 s |
| API integration (uncached, 50 files, 663 tests) | 8 m 54 s |

API integration is now most of an uncached run. The `office-staff-*` files build a full office world per test, and they hit Vitest's 5 s per-test default under heavy machine load (about 8) during the fix round. They pass on a quiet machine. Worth a shared world, or a longer timeout for those files, if CI runs under load.

## Device timings

SC-001 (invite a registrar in under 30 s) and SC-002 (three taps to Fall 2027 after the check) need a device. They are release blocker 21.
