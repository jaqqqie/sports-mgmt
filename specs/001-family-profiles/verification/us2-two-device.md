# US2 independent test on two simulators (T056)

Run: 2026-11-29, `tsx e2e/runner/run.ts --two-device` (steps in `e2e/two-device/*.yaml`, driven by Maestro, one process per
step). Machine: Xcode 26.6, iOS 26.5, Release build of the `e2e` app variant, local Supabase, API with `PUSH_SENDER=fake`.
Both simulators were booted at once and each ran its own copy of the app with its own keychain.

| Simulator | Person | Steps |
|---|---|---|
| iPhone 15 | Alice Rivera, managing guardian of Sam Rivera (seeded through the API) | sign in with the e-mailed code; open Sam; **Invite a guardian** for "Carla Mendes" (grandparent); tap **Copy link** |
| iPhone SE (3rd generation) | Carla Mendes, a new user | the copied link (read with `simctl pbpaste`, rewritten to the custom scheme) is opened with `openLink`; sign-in screen first; e-mailed code; profile; accept screen says "Alice invited you to be Sam's grandparent"; **Accept**; "Waiting for Alice to confirm" |
| iPhone 15 | Alice | Activity tab shows the notice that Carla accepted; opening it shows the confirm screen naming Carla Mendes and her e-mail; **Confirm**; Sam's guardian list now shows Carla Mendes |
| iPhone SE | Carla | **Done** returns to Kids; Sam Rivera is listed; Activity shows a notice |

Checks made through the API between the steps (as Carla, with a session made by the admin API):

- before Alice confirmed: `GET /v1/children/{id}` answers **404** (no access after accepting);
- after Alice confirmed: **200**, and `can.invite` is `false` (a confirmed guardian is not the managing guardian).

Result: **pass**, 239 s in total (iPhone 15 invite 114 s, iPhone SE accept 85 s, iPhone 15 confirm 24 s, iPhone SE sees the
child 16 s; includes about 20 s of Maestro start-up per step).

Not covered by this run (cannot be driven on a simulator):

- The system share sheet is opened and closed, not driven. The link travels through the in-app **Copy link** and the
  simulator pasteboard, as the plan says (research S2).
- Push banners: with `PUSH_SENDER=fake` nothing is sent to a phone. The notice reaches Alice through the Activity list,
  which is what a tapped banner opens.
- The 7-day acceptance expiry and the "link opened on a computer" page (deferred, decision D1).
