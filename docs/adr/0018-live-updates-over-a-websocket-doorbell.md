# 0018. Live updates over a WebSocket "doorbell"

- Status: Accepted (2026-12-07, 012 plan gate)
- Date: 2026-12-07
- Feature: specs/012-team-chat
- Extends: [0001](0001-backend-shape-and-client-db-access.md) (the API is the only data path), [0002](0002-tenancy-and-authorization-model.md) (RLS on every read), [0004](0004-authentication.md) (sessions)

## Context

- 012 needs new posts, edits, removals and reactions to reach the people who have a room open "within a few seconds", and a typing indicator that is **never stored** (FR-014). Later slices (a season channel, direct messages, a live roster at the field) will want the same.
- The app talks only to our Hono API (0001). Supabase Realtime isn't run locally, and the hosted Data API is off.
- Every read runs as the caller inside one transaction with `role = authenticated` and the caller's claims, so RLS applies (0001, `asUser`). A long-lived connection has no per-request transaction.
- Hosting is undecided (0001). The API is one Node process today. The push dispatcher is already written for several instances (`skip locked`); the rate limiter is per process.
- Measured on 2026-12-07 (012 research F5–F7, spike in the scratchpad, local stack):
  - `@hono/node-server` 2.1.11's `upgradeWebSocket` with `ws` 8 upgrades a Hono route, and middleware before it (our `auth`) can refuse with 401;
  - postgres.js `sql.listen` receives a `pg_notify` only after its transaction commits, never on rollback, in 2–6 ms locally;
  - a payload of 8,000 bytes is refused.
- React Native 0.88.1's `WebSocket` accepts request headers (read in its source); RN has no `EventSource`.

## Decision

- **The socket is a doorbell, never a data channel.** The app opens `GET /v1/chat/live` (upgrade, `Authorization: Bearer`) while a room is on screen and the app is active.
  - The server sends only event names and ids: `ready`, `watching {teamId, canPost}`, `denied {teamId}`, `changed {teamId}`, `typing {teamId, adultId}`.
  - On `changed`, the app fetches what changed through an ordinary route (`GET …/changes?since=`), which runs under RLS like any read.
  - Names for typing come from the room's people list, also fetched under RLS.
  - The schemas are strict zod unions in `@sm/contracts`.
- **Database commands ring the bell.** Every chat command ends with `pg_notify('sm_chat', '{"k":"changed","teamId":…}')`. Typing is a definer function, `app.chat_typing(team)`, called as the user: it checks that they may post and notifies `{"k":"typing",…}`. Notifications leave on commit, so a rolled-back write rings nothing.
- **Every API instance listens.** One dedicated LISTEN connection per process (`DATABASE_LISTEN_URL`, defaulting to `DATABASE_URL`) relays each notification to that process's sockets watching the team, coalesced to one `changed` per 250 ms per socket. Any number of instances work without sticky routing, and nothing about typing is stored.
- **Access is re-checked, and the token bounds the socket.**
  - A watch is authorised by `app.chat_watch(team, viewer)` run as the user.
  - It is re-run every 15 s: a false answer sends `denied` and stops relaying, and a missing session closes the socket with 4001.
  - The socket also closes with 4001 at the JWT's `exp`; the app reconnects with a fresh token.
- **Presence for push suppression.** `chat_watch` keeps a row in `app.chat_viewer` (expiring 35 s after the last refresh). The push claim skips an adult who has the room open. It is the only stored trace of a live view, and it has no reader but the claim.
- **Fallback.** While the socket isn't `watching`, the app refetches `changes` every 5 s, which also refreshes presence. Typing isn't shown then. Correctness never depends on the socket.
- **Hosting.** LISTEN needs a session connection: a direct connection or a session-mode pooler (Supavisor on port 5432), not a transaction pooler. This is checked when hosting is chosen (release blocker 9).

## Alternatives considered

- **Short polling only** (every 3 s while a room is open; typing in an in-memory map): no new dependency and nothing to host. But typing works only with one instance or sticky routing (a table would store typing, against FR-014), it costs about 20 RLS transactions a minute per open room, and posts are up to 3 s late. It remains this design's fallback path and a valid smaller first step.
- **Server-sent events**: the same server work, plus a POST for typing and an EventSource library in the app; one direction only.
- **Supabase Realtime** (broadcast or Postgres changes): not run locally, a second data path from the app, and a second authorisation model (Realtime's) beside ours. Rejected by 0001.
- **Content on the socket**: saves one fetch per change. But the server would have to authorise every relayed row for every recipient outside a request transaction, which is exactly what RLS-per-request avoids.
- **In-memory presence or typing**: wrong as soon as there are two instances.

## Consequences

- The API holds long-lived connections and has a `live/` module. Integration tests start a real server on port 0 (the in-process `app.request()` can't upgrade).
- **Residual**: a member who loses access can keep receiving ids-only hints and typing adult ids for up to 15 s. Any fetch they make answers 404 at once.
- A new live feature reuses the same socket and channel: add an event name and a `pg_notify` in its commands; the content still goes through RLS routes.
- The per-process rate limiter counts the extra fetches a doorbell causes. A very busy room could approach 120 requests a minute per adult; revisit with real use.
- Revisit if hosting forces a transaction-only pooler, or if push-style live updates outside an open room are wanted (the socket is per open room today).

## Amendment (stage 7 review, 2026-12-07)

The decision stands (a WebSocket doorbell with ids only; content through RLS routes). The review of the built code changed these details:

- **Typing stops explicitly.** A new client message `{t:"typing_stop"}`; the server's typing message gains `typing?: boolean` (false means stopped). `unwatch` and close also send the stop.
- **Keep-alive.** The server pings every 20 s; a missed pong terminates the socket.
- **Presence is not renewed by the server's 15 s re-check.** Only the client's `watch` and `/changes` renew `chat_viewer`, so a dead socket stops suppressing pushes. This tightens the residual above: access is still re-checked every 15 s, but the re-check no longer keeps a push-suppressing presence alive.
- **Limits.** `maxPayload` about 1 KiB; at most 5 sockets per adult (a sixth closes the oldest with 1008); watch and unwatch are limited to 10 per 10 s, else close 4008.
- **LISTEN failures.** The listener retries with backoff from 1 s to 30 s and exposes `isListening()`; `watching` is withheld while not listening, so clients keep their 5 s polling.
