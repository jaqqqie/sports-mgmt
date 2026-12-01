# Release blockers

Work that must be done before the app goes to real users or the app stores. Each feature's wrap-up adds its
items here (the `/feature` skill, stage 8) and marks any it finished. Detail lives in the source given.

| # | Must happen before | What | Source | Status |
|---|---|---|---|---|
| 1 | first release to real users | Sign-in links stop using the custom scheme (`sportsmgmt://`), since another app can register it and catch a link that is a full session. Use https universal links for `/auth/confirm` or a PKCE sign-in flow. The API already refuses `LINKS_FORM=scheme` in production. | 001 spec, Out of Scope; security review 2026-11-30 | open |
| 2 | first release to real users | Manual screen-reader pass: VoiceOver on a physical iPhone, TalkBack on Android, Accessibility Inspector per screen (Principle XI). Deferred by the user 2026-11-30. | 001 spec, T070 | open |
| 3 | first release to real users | Real push: an Expo account `projectId` and APNs through the Apple Developer Program. Without them the "Notifications on this phone" switch can't register. | 001 quickstart §2, timings.md | open |
| 4 | first app-store release | In-app deletion of a child profile and an adult account (store requirement). | 001 spec, Out of Scope | open |
| 5 | first app-store release to Texas users | Texas SB 2420 app-store age signals. | 001 spec, Out of Scope; research 03 §3.2 | open |
| 6 | every release | `scripts/verify --e2e-all` green: every e2e flow on both phones, about 2 h (ADR 0006, amendment 2026-11-30). | ADR 0006 | each release |
